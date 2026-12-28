-- =====================================================================
-- pgTAP — A tela escuta o banco (migração 20260917150000)
--
-- Publicação no Realtime é daquelas coisas que ninguém percebe quando some: a
-- tela simplesmente volta a parecer "meio lenta", e o culpado procurado é o
-- JavaScript. Uma migração futura que recrie `messages` sem readicioná-la à
-- publicação passa despercebida — menos aqui.
--
-- O que este arquivo prova:
--   1. As três tabelas da conversa estão publicadas.
--   2. O que não precisa continua fora: publicar tabela que ninguém escuta é
--      WAL a mais sem leitor.
--   3. Todas têm RLS ligada — é ELA que decide quem recebe cada evento. Sem
--      RLS, publicar no Realtime seria transmitir conversa alheia por socket.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(12);

select ok(exists (select 1 from pg_publication where pubname = 'supabase_realtime'),
  'a publicação do Realtime existe');

select ok(exists (
  select 1 from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'),
  'MESSAGES está publicada: é a resposta do parceiro chegando');
select ok(exists (
  select 1 from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'),
  'CONVERSATIONS está publicada: a janela de 24 h reabrindo e o "por ler"');
select ok(exists (
  select 1 from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_drafts'),
  'MESSAGE_DRAFTS está publicada: a fila de aprovação do ADR-05 crescendo');

select ok(exists (
  select 1 from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ficha_da_conversa'),
  'FICHA_DA_CONVERSA está publicada: a leitura da IA fica pronta 30-60 s depois da resposta');

-- A lista inteira, pelo nome: quem publicar mais uma passa por aqui. Entraram os grupos
-- (27/10/2026), a ligação pelo WhatsApp (30/10/2026) e, só na Imova, o diário dos agentes
-- (30/11/2026), o que o Diretor passou (03/12/2026) e o direct do Instagram (28/12/2026).
select is((select string_agg(tablename::text, ', ' order by tablename::text) from pg_publication_tables
            where pubname = 'supabase_realtime' and schemaname = 'public'
              and tablename not in ('agentes_diario', 'diretor_passagens', 'ig_conversas', 'ig_mensagens')),
  'conversations, ficha_da_conversa, message_drafts, messages, wa_chamadas, wa_grupo_mensagens, wa_grupos, wa_permissoes_de_ligar',
  'e são SÓ essas: activities, deals e organizations mudam por ação de quem está na tela');
select is((select count(*)::int from pg_publication_tables
            where pubname = 'supabase_realtime' and schemaname = 'public'
              and tablename in ('agentes_diario', 'diretor_passagens')),
  case when public.empresa_do_banco() = 'imova' then 2 else 0 end,
  'mais as duas dos agentes de IA, que só a Imova tem');

-- A RLS é a fechadura do evento, não um detalhe de outra camada.
select ok((select relrowsecurity from pg_class where oid = 'public.messages'::regclass),
  'messages tem RLS: quem não enxerga a conversa não recebe o evento dela');
select ok((select relrowsecurity from pg_class where oid = 'public.conversations'::regclass),
  'conversations tem RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.message_drafts'::regclass),
  'message_drafts tem RLS');
select is((select string_agg(t.tablename::text, ', ') from pg_publication_tables t
             join pg_class c on c.oid = format('%I.%I', t.schemaname, t.tablename)::regclass
            where t.pubname = 'supabase_realtime' and not c.relrowsecurity), null,
  'e nenhuma tabela publicada está sem RLS');

-- `replica identity` default (a chave primária) é decisão: o evento diz "mudou
-- algo nesta conversa" e quem busca o conteúdo é a tela, sob RLS. `full`
-- dobraria o WAL de cada mensagem para alimentar um `old_record` sem leitor.
select is((select relreplident from pg_class where oid = 'public.messages'::regclass), 'd',
  'messages fica na replica identity padrão: o evento avisa, ele não entrega o conteúdo');

rollback;
