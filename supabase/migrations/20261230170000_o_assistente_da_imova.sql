-- =====================================================================
-- O Assistente Imova: o chat de comandos dentro do CRM, 1ª parte (30/12/2026)
-- =====================================================================
-- O pedido do dono (30/12): "quando eu quero que a IA que atende mande alguma mensagem
-- ou faça alguma coisa, eu preciso ir ao VS Code. Quero um campo dentro do sistema, muito
-- semelhante com o que fazemos aqui". Decisões dele: toda mensagem mostra o texto e o
-- destinatário e só sai no toque em Enviar; botão no topo, em qualquer tela; só admins.
--
-- ESTA PARTE: perguntas sobre os leads e a mensagem a UM lead. Lotes, caderno, preço,
-- visitas e funil ficam para as próximas.
--
-- O QUE MUDA:
--   * três tabelas: `assistente_conversas`, `assistente_itens` (o que aparece no chat) e
--     `assistente_mensagens` (o rascunho que espera o toque do admin);
--   * a fila `assistente_jobs` (worker `ai`), separada de `ai_jobs`: um pedido do admin não
--     entra na frente nem atrás de cliente esperando resposta;
--   * o site: `assistente_pedir`, `assistente_conversas`, `assistente_abrir`,
--     `assistente_mensagem_enviar`, `assistente_mensagem_cancelar` (só admin, só o que é dele);
--   * o worker: `assistente_pedido`, `assistente_ferramenta` (só leitura),
--     `assistente_responder`, `assistente_falhar`;
--   * a mensagem guardada (janela de 24 h fechada) sai quando o cliente escrever
--     (`app.assistente_soltar`, no molde de `app.ia_decisao_soltar`);
--   * `app.ia_ritmo_parar`: a fala pedida pelo admin sai inteira mesmo que o cliente escreva
--     em cima, como já era com a resposta de decisão.
--
-- O QUE NÃO MUDA (WhatsApp intocável): nenhuma porta nova de envio. Com a janela aberta, a
-- fala sai por `app.ia_decisao_falar` (a IA que atende, com o ritmo dela; se alguém assumiu
-- a conversa, sai no nome do admin). Com a janela fechada, só o cumprimento já aprovado, por
-- `app.lote_mandar_modelo`. A porteira (`messages_guard`) vale igual para tudo.
--
-- AS TRAVAS:
--   * o modelo de IA nunca envia: quem envia é o admin, com a sessão dele;
--   * chegou mensagem do cliente depois do rascunho: a tela mostra e pede para confirmar;
--   * cliente que pediu para não receber, bloqueado ou excluído: não sai;
--   * o gasto conta em `ai_runs` como `assistant`, que para na linha de alerta do
--     orçamento, ANTES da IA que atende.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop trigger messages_resposta_do_assistente on public.messages;
--   drop function das listadas acima (public.assistente_*, app.assistente_*,
--   app.messages_resposta_do_assistente); drop table assistente_mensagens, assistente_itens,
--   assistente_conversas; delete das duas linhas de ingest_queues e pgmq.drop_queue das
--   duas filas; em `app.ia_ritmo_parar`, tirar 'assistente' da lista.
-- =====================================================================

do $imova$
declare
  v_def text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O assistente é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. As tabelas
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.assistente_conversas (
  id        uuid primary key default gen_random_uuid(),
  dono      uuid not null references public.profiles(id) on delete cascade,
  titulo    text not null check (char_length(titulo) between 1 and 80),
  criada_em timestamptz not null default now(),
  mexida_em timestamptz not null default now()
);
create index if not exists assistente_conversas_do_dono
  on public.assistente_conversas (dono, mexida_em desc);

create table if not exists public.assistente_itens (
  id           bigint generated always as identity primary key,
  conversa_id  uuid not null references public.assistente_conversas(id) on delete cascade,
  tipo         text not null check (tipo in ('pedido', 'fala', 'escolha', 'lista', 'mensagem')),
  texto        text check (char_length(texto) <= 4000),
  dados        jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  -- A conversa de cliente que estava aberta na tela quando o admin pediu.
  aberta_id    uuid references public.conversations(id) on delete set null,
  -- Só o pedido tem situação: é ele que espera resposta.
  situacao     text check (situacao in ('na_fila', 'pensando', 'pronto', 'falhou')),
  motivo       text,
  pensando_em  timestamptz,
  em_resposta_a bigint references public.assistente_itens(id) on delete cascade,
  ai_run_id    bigint,
  prompt_version text,
  criado_em    timestamptz not null default now(),
  check ((tipo = 'pedido') = (situacao is not null))
);
create index if not exists assistente_itens_da_conversa on public.assistente_itens (conversa_id, id);
create index if not exists assistente_itens_da_aberta on public.assistente_itens (aberta_id)
  where aberta_id is not null;
create index if not exists assistente_itens_da_resposta on public.assistente_itens (em_resposta_a)
  where em_resposta_a is not null;

create table if not exists public.assistente_mensagens (
  id              uuid primary key default gen_random_uuid(),
  item_id         bigint not null unique references public.assistente_itens(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  texto           text not null check (char_length(btrim(texto)) between 1 and 1000),
  texto_da_ia     text not null,
  situacao        text not null default 'rascunho'
                  check (situacao in ('rascunho', 'enviada', 'guardada', 'cancelada',
                                      'pediu_para_sair', 'time_ja_respondeu', 'venceu')),
  -- Até quando a IA tinha lido a conversa ao escrever. Mensagem do cliente depois disso
  -- faz a tela pedir confirmação.
  viu_ate         timestamptz not null default now(),
  -- Quem falou: a IA que atende ou o admin (quando alguém assumiu a conversa).
  como            text check (como in ('ia', 'admin')),
  modelo_msg      uuid references public.messages(id) on delete set null,
  modelo_em       timestamptz,
  guardada_em     timestamptz,
  message_id      uuid references public.messages(id) on delete set null,
  decidida_por    uuid references public.profiles(id) on delete set null,
  decidida_em     timestamptz,
  motivo          text,
  criada_em       timestamptz not null default now()
);
create index if not exists assistente_mensagens_da_conversa
  on public.assistente_mensagens (conversation_id);
-- Uma mensagem guardada por cliente: duas sairiam juntas quando ele escrevesse.
create unique index if not exists assistente_mensagens_guardada
  on public.assistente_mensagens (conversation_id) where situacao = 'guardada';

alter table public.assistente_conversas enable row level security;
alter table public.assistente_itens     enable row level security;
alter table public.assistente_mensagens enable row level security;

revoke all on public.assistente_conversas, public.assistente_itens, public.assistente_mensagens
  from public, anon, authenticated;
grant select on public.assistente_conversas, public.assistente_itens, public.assistente_mensagens
  to authenticated;

-- Cada admin vê o próprio chat. Escrever, só pelas funções abaixo.
drop policy if exists assistente_conversas_do_dono on public.assistente_conversas;
create policy assistente_conversas_do_dono on public.assistente_conversas
  for select to authenticated using (dono = auth.uid() and app.is_admin());
drop policy if exists assistente_itens_do_dono on public.assistente_itens;
create policy assistente_itens_do_dono on public.assistente_itens
  for select to authenticated using (exists (
    select 1 from public.assistente_conversas k
     where k.id = conversa_id and k.dono = auth.uid() and app.is_admin()));
drop policy if exists assistente_mensagens_do_dono on public.assistente_mensagens;
create policy assistente_mensagens_do_dono on public.assistente_mensagens
  for select to authenticated using (exists (
    select 1 from public.assistente_itens i join public.assistente_conversas k on k.id = i.conversa_id
     where i.id = item_id and k.dono = auth.uid() and app.is_admin()));

-- O que foi mandado, por quem e com que texto fica na auditoria.
drop trigger if exists audit_assistente_mensagens on public.assistente_mensagens;
create trigger audit_assistente_mensagens
  after insert or update or delete on public.assistente_mensagens
  for each row execute function app.audit();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A fila
  -- -------------------------------------------------------------------
  execute $ddl$
insert into public.ingest_queues (name, worker, visibility_seconds, max_attempts, dlq, description) values
  ('assistente_dlq', 'ai', 3600, 1, null,
   'Dead-letter do Assistente Imova: pedido que falhou além do teto. Ninguém consome automaticamente.')
on conflict (name) do update
  set worker = excluded.worker, visibility_seconds = excluded.visibility_seconds,
      max_attempts = excluded.max_attempts, dlq = excluded.dlq, description = excluded.description;
insert into public.ingest_queues (name, worker, visibility_seconds, max_attempts, dlq, description) values
  ('assistente_jobs', 'ai', 180, 2, 'assistente_dlq',
   'Um pedido do admin no Assistente Imova ({"pedido": 123, "chave": "pedido:123"}). Fila própria: não disputa lugar com o cliente que espera resposta.')
on conflict (name) do update
  set worker = excluded.worker, visibility_seconds = excluded.visibility_seconds,
      max_attempts = excluded.max_attempts, dlq = excluded.dlq, description = excluded.description;
  $ddl$;
  if not exists (select 1 from pgmq.list_queues() q where q.queue_name = 'assistente_dlq') then
    perform pgmq.create('assistente_dlq');
  end if;
  if not exists (select 1 from pgmq.list_queues() q where q.queue_name = 'assistente_jobs') then
    perform pgmq.create('assistente_jobs');
  end if;

  -- -------------------------------------------------------------------
  -- 3. Peças pequenas
  -- -------------------------------------------------------------------
  execute $ddl$
-- O apelido do lead para o modelo: "lead-3fa29c". Nunca o uuid nem o telefone.
create or replace function app.assistente_ref(p_conversa uuid)
returns text language sql immutable set search_path = '' as $fn$
  select 'lead-' || left(replace(p_conversa::text, '-', ''), 6)
$fn$;

-- O caminho de volta. Dois leads com o mesmo começo: não adivinha, devolve nulo.
create or replace function app.assistente_do_ref(p_ref text)
returns uuid language sql stable security definer set search_path = '' as $fn$
  select case when count(*) = 1 then (array_agg(c.id))[1] end
    from public.conversations c
   where lower(btrim(coalesce(p_ref, ''))) ~ '^lead-[0-9a-f]{6}$'
     and c.channel = 'whatsapp'::app.channel
     and left(c.id::text, 6) = substr(lower(btrim(p_ref)), 6)
$fn$;

create or replace function app.assistente_nome_inteiro(p_conversa uuid)
returns text language sql stable security definer set search_path = '' as $fn$
  select coalesce(nullif(btrim(o.name), ''), nullif(btrim(c.peer_nome), ''),
                  app.telefone_legivel(c.peer_phone_e164))
    from public.conversations c
    left join public.organizations o on o.id = c.organization_id
   where c.id = p_conversa
$fn$;

-- "Marina C.": o que o modelo lê. Sem nome de gente (telefone, sigla): "sem nome".
create or replace function app.assistente_nome_curto(p_nome text)
returns text language sql immutable set search_path = '' as $fn$
  select case
           when p_nome is null or p_nome ~ '\d' or btrim(p_nome) = '' then 'sem nome'
           when array_length(p, 1) = 1 then p[1]
           else p[1] || ' ' || upper(left(p[array_length(p, 1)], 1)) || '.'
         end
    from (select regexp_split_to_array(btrim(coalesce(p_nome, '')), '\s+') as p) s
$fn$;

create or replace function app.assistente_limpo(p_texto text)
returns text language sql stable set search_path = '' as $fn$
  select lower(extensions.unaccent(btrim(coalesce(p_texto, ''))))
$fn$;

-- Todas as palavras do pedido aparecem no texto? (sem acento, sem maiúscula)
create or replace function app.assistente_tem_palavras(p_texto text, p_busca text)
returns boolean language sql stable set search_path = '' as $fn$
  select coalesce(bool_and(position(w in app.assistente_limpo(p_texto)) > 0), false)
    from regexp_split_to_table(app.assistente_limpo(p_busca), '[^a-z0-9]+') w
   where char_length(w) >= 2
$fn$;

-- "24 dez 2026 às 12h06". Com o mês em número, dia, ano e hora somavam dez dígitos, e a
-- trava de dados pessoais lia um telefone e barrava a busca inteira.
create or replace function app.assistente_quando(p timestamptz)
returns text language sql stable set search_path = '' as $fn$
  select to_char(l, 'FMDD') || ' '
         || (array['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'])[extract(month from l)::int]
         || to_char(l, ' YYYY "às" HH24"h"MI')
    from (select p at time zone 'America/Fortaleza' as l) s
$fn$;

-- O lead do jeito que o cartão mostra ao admin (nome inteiro e telefone: ele é admin).
create or replace function app.assistente_lead(p_conversa uuid)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
           'id', c.id,
           'nome', app.assistente_nome_inteiro(c.id),
           'telefone', app.telefone_legivel(c.peer_phone_e164),
           'temperatura', (select case when f.temperatura in ('quente', 'morno', 'frio') then f.temperatura end
                             from public.funil_clientes f where f.conversation_id = c.id),
           'imovel', (select coalesce(nullif(btrim(a.titulo), ''), i.codigo)
                        from public.interesse_no_imovel i
                        left join public.anuncios a on a.codigo = i.codigo and a.excluido_em is null
                       where i.conversation_id = c.id
                       order by case i.nivel when 'muito' then 0 when 'interessado' then 1 else 2 end,
                                i.atualizado_em desc limit 1),
           'janela_ate', case when c.window_expires_at > now() then c.window_expires_at end,
           'ultima_do_cliente', c.last_inbound_at,
           'ultima_nossa', c.last_outbound_at,
           'ia_atende', app.ia_atende(c.id),
           'nao_pode', case when c.bloqueada_em is not null then 'bloqueado'
                            else app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) end,
           -- Já mandamos mensagem nas últimas 72 h e ele não respondeu: o cumprimento espera.
           'ja_chamado', app.lote_cortesia(c.id))
    from public.conversations c where c.id = p_conversa
$fn$;

-- O cumprimento aprovado na Meta para este momento do dia, ou nulo.
create or replace function app.assistente_cumprimento()
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('id', t.id, 'texto', t.body)
    from public.message_templates b
    join public.message_templates t on t.id = app.modelo_da_hora(b.id)
   where b.template_code = 'GEN-ABR-OLA-MANHA'
     and t.is_active and t.channel = 'whatsapp'::app.channel
     and coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false)
$fn$;

revoke all on function app.assistente_ref(uuid), app.assistente_do_ref(text),
  app.assistente_nome_inteiro(uuid), app.assistente_nome_curto(text), app.assistente_limpo(text),
  app.assistente_tem_palavras(text, text), app.assistente_quando(timestamptz),
  app.assistente_lead(uuid), app.assistente_cumprimento() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O site: pedir, listar, abrir
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.assistente_pedir(p_conversa uuid, p_texto text, p_aberta uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_uid   uuid := auth.uid();
  v_texto text := btrim(coalesce(p_texto, ''));
  v_id    uuid := p_conversa;
  v_item  bigint;
  v_freio jsonb;
begin
  if v_uid is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;
  if char_length(v_texto) > 2000 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_longo_demais');
  end if;
  if v_id is not null and not exists (
       select 1 from public.assistente_conversas k where k.id = v_id and k.dono = v_uid) then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_nao_existe');
  end if;
  -- Dois toques seguidos não viram dois pedidos pagos.
  perform pg_advisory_xact_lock(hashtextextended('assistente:' || v_uid::text, 0));
  if v_id is not null and exists (
       select 1 from public.assistente_itens i
        where i.conversa_id = v_id and i.situacao in ('na_fila', 'pensando')
          and i.criado_em > now() - interval '3 minutes') then
    return jsonb_build_object('ok', false, 'motivo', 'ainda_pensando');
  end if;
  if (select count(*) from public.assistente_itens i
        join public.assistente_conversas k on k.id = i.conversa_id
       where k.dono = v_uid and i.tipo = 'pedido' and i.criado_em > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('ok', false, 'motivo', 'muitos_pedidos');
  end if;
  v_freio := app.ia_pode_gastar('assistant');
  if not coalesce((v_freio ->> 'pode')::boolean, false) then
    return jsonb_build_object('ok', false, 'motivo', 'orcamento');
  end if;

  if v_id is null then
    insert into public.assistente_conversas (dono, titulo)
    values (v_uid, case when char_length(regexp_replace(v_texto, '\s+', ' ', 'g')) > 60
                        then btrim(left(regexp_replace(v_texto, '\s+', ' ', 'g'), 59)) || '…'
                        else regexp_replace(v_texto, '\s+', ' ', 'g') end)
    returning id into v_id;
  else
    update public.assistente_conversas set mexida_em = now() where id = v_id;
  end if;

  insert into public.assistente_itens (conversa_id, tipo, texto, situacao, aberta_id)
  values (v_id, 'pedido', v_texto, 'na_fila',
          (select c.id from public.conversations c where c.id = p_aberta and c.channel = 'whatsapp'::app.channel))
  returning id into v_item;
  perform app.esteira_enfileirar('assistente_jobs',
            jsonb_build_object('pedido', v_item, 'chave', 'pedido:' || v_item), 'pedido:' || v_item);
  return jsonb_build_object('ok', true, 'conversa', v_id, 'pedido', v_item);
end $fn$;

create or replace function public.assistente_conversas()
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  return jsonb_build_object('ok', true, 'conversas', (
    select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'titulo', k.titulo, 'mexida_em', k.mexida_em)
                              order by k.mexida_em desc), '[]'::jsonb)
      from (select * from public.assistente_conversas where dono = auth.uid()
             order by mexida_em desc limit 40) k));
end $fn$;

create or replace function public.assistente_abrir(p_conversa uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  k public.assistente_conversas%rowtype;
  v_itens jsonb;
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into k from public.assistente_conversas where id = p_conversa and dono = auth.uid();
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_nao_existe');
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object('id', i.id, 'tipo', i.tipo, 'texto', i.texto, 'criado_em', i.criado_em)
           || case
                when i.tipo = 'pedido' then
                  jsonb_build_object('situacao', i.situacao, 'motivo', i.motivo)
                when i.tipo in ('escolha', 'lista') then
                  jsonb_build_object('leads', (
                    select coalesce(jsonb_agg(app.assistente_lead((l.x ->> 'id')::uuid)
                                              || jsonb_build_object('porque', l.x ->> 'porque')
                                              order by l.n), '[]'::jsonb)
                      from jsonb_array_elements(coalesce(i.dados -> 'leads', '[]'::jsonb))
                             with ordinality l(x, n)
                     where exists (select 1 from public.conversations c where c.id = (l.x ->> 'id')::uuid)))
                when i.tipo = 'mensagem' then
                  jsonb_build_object('avisos', coalesce(i.dados -> 'avisos', '[]'::jsonb), 'mensagem', (
                    select jsonb_build_object(
                             'id', m.id, 'texto', m.texto,
                             'situacao', case when m.situacao = 'guardada'
                                                   and m.guardada_em <= now() - interval '7 days'
                                              then 'venceu' else m.situacao end,
                             'como', m.como, 'decidida_em', m.decidida_em, 'modelo_em', m.modelo_em,
                             'motivo', m.motivo,
                             'lead', app.assistente_lead(m.conversation_id),
                             -- O que ele escreveu depois que a IA leu a conversa.
                             'nova', case when m.situacao = 'rascunho' then (
                               select coalesce(nullif(btrim(x.body), ''), nullif(btrim(x.transcript), ''),
                                               'Mandou um arquivo')
                                 from public.messages x
                                where x.conversation_id = m.conversation_id
                                  and x.direction = 'in'::app.msg_direction
                                  and x.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                  and x.created_at > m.viu_ate
                                order by x.created_at desc limit 1) end)
                      from public.assistente_mensagens m where m.item_id = i.id))
                else '{}'::jsonb end
           order by i.id), '[]'::jsonb)
    into v_itens
    from (select * from public.assistente_itens where conversa_id = k.id order by id desc limit 200) i
   -- Rascunho de conversa que foi excluída some junto com ela.
   where i.tipo <> 'mensagem'
      or exists (select 1 from public.assistente_mensagens m where m.item_id = i.id);

  return jsonb_build_object('ok', true, 'id', k.id, 'titulo', k.titulo, 'itens', v_itens,
                            'cumprimento', app.assistente_cumprimento() ->> 'texto');
end $fn$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O site: mandar, guardar, cancelar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.assistente_mensagem_enviar(
  p_id uuid, p_texto text, p_jeito text default 'agora', p_confirmo boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_uid    uuid := auth.uid();
  m        public.assistente_mensagens%rowtype;
  c        public.conversations%rowtype;
  v_texto  text := btrim(coalesce(p_texto, ''));
  v_janela boolean;
  v_r      jsonb;
  v_modelo jsonb;
  v_msg    uuid;
begin
  if v_uid is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if p_jeito is null or p_jeito not in ('agora', 'guardar', 'modelo') then
    return jsonb_build_object('ok', false, 'motivo', 'jeito_desconhecido');
  end if;
  select x.* into m from public.assistente_mensagens x
    join public.assistente_itens i on i.id = x.item_id
    join public.assistente_conversas k on k.id = i.conversa_id
   where x.id = p_id and k.dono = v_uid
     for update of x;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if m.situacao <> 'rascunho' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', m.situacao);
  end if;
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;
  if char_length(v_texto) > 1000 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_longo_demais');
  end if;

  select * into c from public.conversations where id = m.conversation_id for update;
  if c.bloqueada_em is not null
     or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null then
    return jsonb_build_object('ok', false, 'motivo', 'nao_pode_receber');
  end if;
  v_janela := app.ia_decisao_janela_aberta(c.id);
  v_texto := app.lote_texto_para(v_texto, c.id);
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;

  -- O cliente escreveu depois do rascunho: o admin lê antes de mandar.
  if not coalesce(p_confirmo, false) and exists (
       select 1 from public.messages x
        where x.conversation_id = c.id and x.direction = 'in'::app.msg_direction
          and x.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
          and x.created_at > m.viu_ate) then
    return jsonb_build_object('ok', false, 'motivo', 'chegou_mensagem_nova');
  end if;

  if p_jeito = 'agora' then
    if not v_janela then
      return jsonb_build_object('ok', false, 'motivo', 'janela_fechada');
    end if;
    v_r := app.ia_decisao_falar(c.id, v_texto, v_uid,
                                jsonb_build_object('assistente', m.id, 'pedido_por', v_uid),
                                null, 'assistente-imova');
    if not coalesce((v_r ->> 'ok')::boolean, false) then
      update public.assistente_mensagens
         set texto = v_texto, motivo = left(coalesce(v_r ->> 'erro', v_r ->> 'motivo'), 300)
       where id = m.id;
      return jsonb_build_object('ok', false, 'motivo', coalesce(v_r ->> 'motivo', 'recusada'));
    end if;
    update public.assistente_mensagens
       set situacao = 'enviada', texto = v_texto, como = v_r ->> 'como',
           message_id = (v_r ->> 'message_id')::uuid, decidida_por = v_uid, decidida_em = now(), motivo = null
     where id = m.id;
    -- Na conversa fica escrito quem aprovou, e não "respondeu sozinha".
    update public.messages set approved_by = v_uid
     where id = (v_r ->> 'message_id')::uuid and author_kind = 'bot_ai';
    return jsonb_build_object('ok', true, 'situacao', 'enviada', 'como', v_r ->> 'como');
  end if;

  -- Guardar e chamar só fazem sentido com a janela fechada.
  if v_janela then
    return jsonb_build_object('ok', false, 'motivo', 'janela_aberta');
  end if;
  if exists (select 1 from public.assistente_mensagens g
              where g.conversation_id = c.id and g.situacao = 'guardada'
                and g.guardada_em > now() - interval '7 days') then
    return jsonb_build_object('ok', false, 'motivo', 'ja_tem_guardada');
  end if;
  -- A que venceu dá o lugar.
  update public.assistente_mensagens set situacao = 'venceu'
   where conversation_id = c.id and situacao = 'guardada';

  if p_jeito = 'modelo' then
    if app.lote_cortesia(c.id) then
      return jsonb_build_object('ok', false, 'motivo', 'ja_chamado');
    end if;
    v_modelo := app.assistente_cumprimento();
    if v_modelo is null then
      return jsonb_build_object('ok', false, 'motivo', 'sem_cumprimento');
    end if;
    begin
      v_msg := app.lote_mandar_modelo(c.id, (v_modelo ->> 'id')::integer, v_uid);
    exception when others then
      update public.assistente_mensagens set motivo = left(sqlerrm, 300) where id = m.id;
      return jsonb_build_object('ok', false, 'motivo', 'porteira');
    end;
  end if;
  update public.assistente_mensagens
     set situacao = 'guardada', texto = v_texto, guardada_em = now(),
         modelo_msg = v_msg, modelo_em = case when v_msg is not null then now() end,
         decidida_por = v_uid, decidida_em = now(), motivo = null
   where id = m.id;
  return jsonb_build_object('ok', true, 'situacao', 'guardada', 'chamou', v_msg is not null);
end $fn$;

create or replace function public.assistente_mensagem_cancelar(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_n integer;
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update public.assistente_mensagens m
     set situacao = 'cancelada', decidida_por = auth.uid(), decidida_em = now()
    from public.assistente_itens i join public.assistente_conversas k on k.id = i.conversa_id
   where m.id = p_id and i.id = m.item_id and k.dono = auth.uid()
     and m.situacao in ('rascunho', 'guardada');
  get diagnostics v_n = row_count;
  return case when v_n = 1 then jsonb_build_object('ok', true)
              else jsonb_build_object('ok', false, 'motivo', 'ja_decidida') end;
end $fn$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O worker: ler o pedido e responder
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.assistente_pedido(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  i public.assistente_itens%rowtype;
  p public.profiles%rowtype;
begin
  select * into i from public.assistente_itens where id = p_id and tipo = 'pedido' for update;
  if not found then
    return jsonb_build_object('existe', false);
  end if;
  if i.situacao <> 'na_fila' then
    -- 'pensando': o robô caiu no meio. Não se paga a mesma chamada duas vezes.
    return jsonb_build_object('existe', true, 'situacao', i.situacao, 'ler', false);
  end if;
  select pr.* into p from public.assistente_conversas k join public.profiles pr on pr.id = k.dono
   where k.id = i.conversa_id;
  if not p.is_active or p.role <> 'admin'::app.user_role then
    update public.assistente_itens set situacao = 'falhou', motivo = 'sem_permissao' where id = i.id;
    return jsonb_build_object('existe', true, 'situacao', 'falhou', 'ler', false);
  end if;
  update public.assistente_itens set situacao = 'pensando', pensando_em = now() where id = i.id;

  return jsonb_build_object(
    'existe', true, 'ler', true, 'situacao', 'pensando',
    'pedido', i.texto,
    'admin', split_part(btrim(p.full_name), ' ', 1),
    'agora', app.assistente_quando(now()),
    'aberta', (select jsonb_build_object('lead', app.assistente_ref(c.id),
                                         'nome', app.assistente_nome_curto(app.assistente_nome_inteiro(c.id)))
                 from public.conversations c where c.id = i.aberta_id),
    -- As últimas falas do chat, da mais antiga para a mais nova. O cartão entra pelo que ele é.
    'historico', (
      select coalesce(jsonb_agg(h.x order by h.id), '[]'::jsonb) from (
        select a.id, jsonb_build_object(
                 'quem', case when a.tipo = 'pedido' then 'admin' else 'assistente' end,
                 'texto', left(case a.tipo
                   when 'mensagem' then (
                     select '[cartão: mensagem para ' || app.assistente_ref(m.conversation_id) || ' ('
                            || app.assistente_nome_curto(app.assistente_nome_inteiro(m.conversation_id))
                            || '), ' || m.situacao || '] ' || m.texto
                       from public.assistente_mensagens m where m.item_id = a.id)
                   when 'fala' then a.texto
                   when 'pedido' then a.texto
                   else '[cartão: ' || case a.tipo when 'escolha' then 'qual deles?' else 'lista de leads' end || '] '
                        || coalesce((select string_agg(app.assistente_ref((l.x ->> 'id')::uuid) || ' ('
                                      || app.assistente_nome_curto(app.assistente_nome_inteiro((l.x ->> 'id')::uuid))
                                      || ')', ', ' order by l.n)
                             from jsonb_array_elements(a.dados -> 'leads') with ordinality l(x, n)
                            where l.n <= 10), '')
                   end, 1200)) as x
          from public.assistente_itens a
         where a.conversa_id = i.conversa_id and a.id < i.id
         order by a.id desc limit 14) h
       where h.x ->> 'texto' is not null));
end $fn$;

create or replace function public.assistente_responder(
  p_pedido bigint, p_saida jsonb, p_ai_run_id bigint default null, p_prompt_version text default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  i        public.assistente_itens%rowtype;
  v_fala   text := nullif(btrim(coalesce(p_saida ->> 'fala', '')), '');
  v_cartao text := coalesce(p_saida ->> 'cartao', 'nenhum');
  v_lead   uuid;
  v_leads  jsonb;
  v_item   bigint;
  v_texto  text;
begin
  select * into i from public.assistente_itens where id = p_pedido and tipo = 'pedido' for update;
  if not found or i.situacao <> 'pensando' then
    return jsonb_build_object('ok', false, 'motivo', 'pedido_ja_respondido');
  end if;

  if v_cartao = 'mensagem' then
    v_lead := app.assistente_do_ref(p_saida ->> 'lead');
    v_texto := app.lote_texto_para(btrim(coalesce(p_saida ->> 'mensagem', '')), v_lead);
    if v_lead is null then
      return jsonb_build_object('ok', false, 'motivo', 'lead_desconhecido');
    end if;
    if coalesce(v_texto, '') = '' or char_length(v_texto) > 1000 then
      return jsonb_build_object('ok', false, 'motivo', 'mensagem_invalida');
    end if;
  elsif v_cartao in ('escolha', 'lista') then
    select jsonb_agg(jsonb_build_object('id', s.id, 'porque', s.porque) order by s.n) into v_leads
      from (select distinct on (app.assistente_do_ref(l.x ->> 'lead'))
                   app.assistente_do_ref(l.x ->> 'lead') as id,
                   nullif(left(btrim(coalesce(l.x ->> 'porque', '')), 160), '') as porque, l.n
              from jsonb_array_elements(coalesce(p_saida -> 'leads', '[]'::jsonb)) with ordinality l(x, n)
             where app.assistente_do_ref(l.x ->> 'lead') is not null
             order by app.assistente_do_ref(l.x ->> 'lead'), l.n) s;
    if v_leads is null then
      return jsonb_build_object('ok', false, 'motivo', 'lead_desconhecido');
    end if;
  elsif v_cartao <> 'nenhum' then
    return jsonb_build_object('ok', false, 'motivo', 'cartao_desconhecido');
  end if;
  if v_fala is null and v_cartao = 'nenhum' then
    return jsonb_build_object('ok', false, 'motivo', 'sem_resposta');
  end if;

  if v_fala is not null then
    insert into public.assistente_itens (conversa_id, tipo, texto, em_resposta_a, ai_run_id, prompt_version)
    values (i.conversa_id, 'fala', left(v_fala, 4000), i.id, p_ai_run_id, p_prompt_version);
  end if;
  if v_cartao <> 'nenhum' then
    insert into public.assistente_itens (conversa_id, tipo, dados, em_resposta_a, ai_run_id, prompt_version)
    values (i.conversa_id, v_cartao,
            case when v_cartao = 'mensagem'
                 then jsonb_build_object('avisos', coalesce(p_saida -> 'avisos', '[]'::jsonb))
                 else jsonb_build_object('leads', v_leads) end,
            i.id, p_ai_run_id, p_prompt_version)
    returning id into v_item;
    if v_cartao = 'mensagem' then
      insert into public.assistente_mensagens (item_id, conversation_id, texto, texto_da_ia, viu_ate)
      values (v_item, v_lead, v_texto, v_texto, coalesce(i.pensando_em, i.criado_em));
    end if;
  end if;
  update public.assistente_itens set situacao = 'pronto', motivo = null where id = i.id;
  update public.assistente_conversas set mexida_em = now() where id = i.conversa_id;
  return jsonb_build_object('ok', true);
end $fn$;

create or replace function public.assistente_falhar(p_pedido bigint, p_motivo text)
returns boolean language plpgsql security definer set search_path = '' as $fn$
begin
  update public.assistente_itens set situacao = 'falhou', motivo = left(coalesce(p_motivo, 'erro'), 80)
   where id = p_pedido and tipo = 'pedido' and situacao in ('na_fila', 'pensando');
  return found;
end $fn$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. As ferramentas do modelo: só leitura, com os olhos do admin que pediu
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.assistente_buscar_leads(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  with q as (
    select nullif(btrim(p ->> 'nome'), '') as nome,
           nullif(regexp_replace(coalesce(p ->> 'nome', ''), '\D', '', 'g'), '') as numero,
           nullif(p ->> 'temperatura', '') as temperatura,
           nullif(btrim(p ->> 'imovel'), '') as imovel,
           nullif(p ->> 'espera', '') as espera,
           case when p ->> 'falou_nos_ultimos_dias' ~ '^\d{1,3}$' then (p ->> 'falou_nos_ultimos_dias')::int end as falou,
           case when p ->> 'parado_ha_dias' ~ '^\d{1,3}$' then (p ->> 'parado_ha_dias')::int end as parado,
           case when p ->> 'chegou_nos_ultimos_dias' ~ '^\d{1,3}$' then (p ->> 'chegou_nos_ultimos_dias')::int end as chegou,
           least(greatest(case when p ->> 'limite' ~ '^\d{1,2}$' then (p ->> 'limite')::int else 10 end, 1), 25) as limite
  ),
  base as (
    select c.id, c.created_at, c.last_inbound_at, c.last_outbound_at, c.window_expires_at,
           app.assistente_nome_inteiro(c.id) as nome, c.peer_phone_e164,
           (select case when f.temperatura in ('quente', 'morno', 'frio') then f.temperatura end
              from public.funil_clientes f where f.conversation_id = c.id) as temperatura,
           im.nomes as imoveis, im.busca as imoveis_busca,
           fc.resumo, fc.proxima_acao,
           (c.bloqueada_em is not null
            or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null) as nao_pode
      from public.conversations c
      left join public.ficha_da_conversa fc on fc.conversation_id = c.id
      left join lateral (
        select string_agg(coalesce(nullif(btrim(a.titulo), ''), 'imóvel sem título'), '; '
                          order by i.atualizado_em desc) as nomes,
               string_agg(concat_ws(' ', i.codigo, a.titulo, a.bairro, a.cidade, a.tipo), ' ') as busca
          from public.interesse_no_imovel i
          left join public.anuncios a on a.codigo = i.codigo and a.excluido_em is null
         where i.conversation_id = c.id) im on true
     where c.channel = 'whatsapp'::app.channel
       and not exists (select 1 from public.organizations o where o.id = c.organization_id and o.deleted_at is not null)
  ),
  achados as (
    select b.*, count(*) over () as total,
           row_number() over (order by case b.temperatura when 'quente' then 0 when 'morno' then 1 when 'frio' then 2 else 3 end,
                                       b.last_inbound_at desc nulls last, b.id) as n
      from base b, q
     where (q.nome is null
            or app.assistente_tem_palavras(b.nome, q.nome)
            or (char_length(q.numero) >= 8 and position(q.numero in regexp_replace(b.peer_phone_e164, '\D', '', 'g')) > 0))
       and (q.temperatura is null or b.temperatura = q.temperatura)
       and (q.imovel is null or app.assistente_tem_palavras(concat_ws(' ', b.imoveis_busca, b.resumo), q.imovel))
       and (q.espera is null
            or (q.espera = 'nossa_resposta' and b.last_inbound_at > coalesce(b.last_outbound_at, '-infinity'))
            or (q.espera = 'resposta_do_cliente' and b.last_outbound_at > coalesce(b.last_inbound_at, '-infinity')))
       and (q.falou is null or b.last_inbound_at > now() - make_interval(days => q.falou))
       and (q.parado is null or coalesce(b.last_inbound_at, b.created_at) < now() - make_interval(days => q.parado))
       and (q.chegou is null or b.created_at > now() - make_interval(days => q.chegou))
  )
  select jsonb_build_object(
           'total', coalesce(max(a.total), 0),
           'leads', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'lead', app.assistente_ref(a.id),
             'nome', app.assistente_nome_curto(a.nome),
             'temperatura', a.temperatura,
             'imoveis', left(a.imoveis, 200),
             'resumo', left(a.resumo, 400),
             'proxima_acao', left(a.proxima_acao, 200),
             'ultima_do_cliente', app.assistente_quando(a.last_inbound_at),
             'ultima_nossa', app.assistente_quando(a.last_outbound_at),
             'espera', case when a.last_inbound_at > coalesce(a.last_outbound_at, '-infinity') then 'nossa resposta'
                            when a.last_outbound_at is not null then 'resposta do cliente' end,
             'janela_aberta', coalesce(a.window_expires_at > now(), false),
             'nao_pode_receber_mensagem', case when a.nao_pode then true end))
             order by a.n) filter (where a.n <= (select limite from q)), '[]'::jsonb))
    from achados a
$fn$;

create or replace function app.assistente_ler_conversa(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  v_id uuid := app.assistente_do_ref(p ->> 'lead');
  v_n  int := least(greatest(case when p ->> 'quantas' ~ '^\d{1,2}$' then (p ->> 'quantas')::int else 20 end, 1), 40);
begin
  if v_id is null then
    return jsonb_build_object('erro', 'lead não encontrado: use o código "lead-..." que buscar_leads devolveu');
  end if;
  return (
    select jsonb_strip_nulls(jsonb_build_object(
             'lead', app.assistente_ref(c.id),
             'nome', app.assistente_nome_curto(app.assistente_nome_inteiro(c.id)),
             'temperatura', f.temperatura,
             'imoveis', (select jsonb_agg(coalesce(nullif(btrim(a.titulo), ''), 'imóvel sem título')
                                          order by i.atualizado_em desc)
                           from public.interesse_no_imovel i
                           left join public.anuncios a on a.codigo = i.codigo and a.excluido_em is null
                          where i.conversation_id = c.id),
             'resumo', fc.resumo, 'proxima_acao', fc.proxima_acao, 'objecoes', to_jsonb(fc.objecoes),
             'janela_aberta', coalesce(c.window_expires_at > now(), false),
             'quem_atende', case when app.ia_atende(c.id) then 'a IA' else 'a equipe' end,
             'nao_pode_receber_mensagem', case when c.bloqueada_em is not null
               or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null then true end,
             'mensagens', (
               select coalesce(jsonb_agg(jsonb_build_object('quem', u.quem, 'quando', app.assistente_quando(u.em),
                                                            'texto', u.texto) order by u.em), '[]'::jsonb)
                 from (select m.created_at as em,
                              case when m.direction = 'in'::app.msg_direction then 'cliente'
                                   when m.author_kind = 'human' then 'equipe' else 'IA' end as quem,
                              left(coalesce(nullif(btrim(m.body), ''), nullif(btrim(m.transcript), ''),
                                            '[' || case m.type when 'audio'::app.msg_type then 'áudio'
                                                    when 'image'::app.msg_type then 'foto'
                                                    when 'video'::app.msg_type then 'vídeo'
                                                    when 'document'::app.msg_type then 'documento'
                                                    else 'sem texto' end || ']'), 600) as texto
                         from public.messages m
                        where m.conversation_id = c.id
                          and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                          and m.status <> 'failed'::app.msg_status and m.apagada_em is null
                        order by m.created_at desc, m.id desc limit v_n) u)))
      from public.conversations c
      left join public.funil_clientes f on f.conversation_id = c.id
      left join public.ficha_da_conversa fc on fc.conversation_id = c.id
     where c.id = v_id);
end $fn$;

create or replace function app.assistente_procurar_imovel(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  with achados as (
    select a.*, count(*) over () as total,
           row_number() over (order by (a.situacao = 'no_ar') desc, a.updated_at desc) as n
      from public.anuncios a
     where a.excluido_em is null
       and (nullif(btrim(p ->> 'texto'), '') is null
            or app.assistente_tem_palavras(concat_ws(' ', a.codigo, a.titulo, a.tipo, a.bairro, a.cidade,
                                                     left(a.descricao, 1500)), p ->> 'texto'))
  )
  -- Sem o código: ele nunca é dito ao cliente (17/12/2026).
  select jsonb_build_object('total', coalesce(max(x.total), 0), 'imoveis', coalesce(jsonb_agg(jsonb_strip_nulls(
           jsonb_build_object(
             'titulo', x.titulo, 'tipo', x.tipo, 'negocio', x.negocio,
             'situacao', case when x.vendido_em is not null then 'vendido ou alugado'
                              when x.situacao = 'no_ar' then 'anunciado' else 'fora do ar' end,
             'bairro', x.bairro, 'cidade', x.cidade,
             'preco_venda_reais', x.preco_venda, 'preco_aluguel_reais', x.preco_aluguel,
             'condominio_reais', x.condominio, 'iptu_reais', x.iptu,
             'area_util_m2', x.area_util, 'area_total_m2', x.area_total,
             'quartos', x.quartos, 'banheiros', x.banheiros, 'vagas', x.vagas,
             'ficha', nullif(x.ficha, '{}'::jsonb), 'descricao', left(x.descricao, 900)))
           order by x.n) filter (where x.n <= 5), '[]'::jsonb))
    from achados x
$fn$;

create or replace function app.assistente_ler_caderno(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  -- Vale a nota que tem mais palavras do assunto; nenhuma palavra, nenhuma nota.
  with palavras as (
    select distinct w from regexp_split_to_table(app.assistente_limpo(p ->> 'assunto'), '[^a-z0-9]+') w
     where char_length(w) >= 3
  ),
  achadas as (
    select k.id, k.texto, (select count(*) from palavras w
                            where position(w.w in app.assistente_limpo(k.texto)) > 0) as pontos
      from public.ia_caderno k where k.ativo
  )
  select jsonb_build_object('notas', coalesce(jsonb_agg(left(a.texto, 900) order by a.pontos desc, a.id desc), '[]'::jsonb))
    from (select * from achadas where pontos > 0 order by pontos desc, id desc limit 6) a
$fn$;

create or replace function public.assistente_ferramenta(p_pedido bigint, p_nome text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_dono  uuid;
  v_papel text;
  v_args  jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
begin
  select k.dono, pr.role::text into v_dono, v_papel
    from public.assistente_itens i
    join public.assistente_conversas k on k.id = i.conversa_id
    join public.profiles pr on pr.id = k.dono and pr.is_active
   where i.id = p_pedido and i.tipo = 'pedido' and i.situacao = 'pensando';
  if v_dono is null or v_papel <> 'admin' then
    return jsonb_build_object('erro', 'este pedido não está em andamento');
  end if;
  -- Lê com os olhos de quem pediu, e não com os do robô.
  perform app.api_agir_como(v_dono, v_papel);
  return case p_nome
           when 'buscar_leads'     then app.assistente_buscar_leads(v_args)
           when 'ler_conversa'     then app.assistente_ler_conversa(v_args)
           when 'procurar_imovel'  then app.assistente_procurar_imovel(v_args)
           when 'ler_caderno'      then app.assistente_ler_caderno(v_args)
           else jsonb_build_object('erro', 'ferramenta desconhecida')
         end;
end $fn$;

revoke all on function app.assistente_buscar_leads(jsonb), app.assistente_ler_conversa(jsonb),
  app.assistente_procurar_imovel(jsonb), app.assistente_ler_caderno(jsonb) from public, anon, authenticated;

revoke all on function public.assistente_pedir(uuid, text, uuid), public.assistente_conversas(),
  public.assistente_abrir(uuid), public.assistente_mensagem_enviar(uuid, text, text, boolean),
  public.assistente_mensagem_cancelar(uuid) from public, anon, authenticated, service_role;
grant execute on function public.assistente_pedir(uuid, text, uuid), public.assistente_conversas(),
  public.assistente_abrir(uuid), public.assistente_mensagem_enviar(uuid, text, text, boolean),
  public.assistente_mensagem_cancelar(uuid) to authenticated;

revoke all on function public.assistente_pedido(bigint), public.assistente_ferramenta(bigint, text, jsonb),
  public.assistente_responder(bigint, jsonb, bigint, text), public.assistente_falhar(bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function public.assistente_pedido(bigint), public.assistente_ferramenta(bigint, text, jsonb),
  public.assistente_responder(bigint, jsonb, bigint, text), public.assistente_falhar(bigint, text)
  to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 8. A mensagem guardada sai quando o cliente escreve
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.assistente_soltar(p_message_id uuid)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare
  m        public.messages%rowtype;
  g        public.assistente_mensagens%rowtype;
  v_cumpr  boolean;
  v_fim    text;
  v_r      jsonb;
  v_resp   uuid;
  v_desvio interval;
  v_n      integer := 0;
begin
  select * into m from public.messages where id = p_message_id;
  if not found or m.direction <> 'in'::app.msg_direction
     or m.type in ('reaction'::app.msg_type, 'system'::app.msg_type) then
    return 0;
  end if;
  if not app.ia_decisao_janela_aberta(m.conversation_id) then
    return 0;
  end if;
  v_cumpr := m.type = 'text'::app.msg_type and app.ia_so_cumprimento(m.body);

  for g in
    select x.* from public.assistente_mensagens x
     where x.conversation_id = m.conversation_id and x.situacao = 'guardada'
     order by x.guardada_em, x.id
       for update skip locked
  loop
    v_fim := case
      when g.guardada_em <= now() - interval '7 days' then 'venceu'
      when m.type = 'text'::app.msg_type and app.wa_parece_optout(m.body) then 'pediu_para_sair'
      -- Alguém da equipe já falou com ele; o cumprimento (modelo) não é resposta.
      when exists (select 1 from public.messages h
                    where h.conversation_id = g.conversation_id
                      and h.direction = 'out'::app.msg_direction and h.author_kind = 'human'
                      and h.type not in ('template'::app.msg_type, 'reaction'::app.msg_type)
                      and h.status <> 'failed'::app.msg_status
                      and h.created_at > g.guardada_em) then 'time_ja_respondeu'
    end;
    if v_fim is not null then
      update public.assistente_mensagens set situacao = v_fim, decidida_em = now() where id = g.id;
      continue;
    end if;

    v_r := app.ia_decisao_falar(g.conversation_id, g.texto, g.decidida_por,
                                jsonb_build_object('assistente', g.id, 'pedido_por', g.decidida_por,
                                                   'guardada', true),
                                null, 'assistente-imova');
    if not coalesce((v_r ->> 'ok')::boolean, false) then
      -- A porteira recusou: continua guardada para a próxima mensagem dele.
      update public.assistente_mensagens
         set motivo = left(coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada'), 300)
       where id = g.id;
      continue;
    end if;
    update public.assistente_mensagens
       set situacao = 'enviada', como = v_r ->> 'como', message_id = (v_r ->> 'message_id')::uuid,
           decidida_em = now(), motivo = null
     where id = g.id;
    update public.messages set approved_by = g.decidida_por
     where id = (v_r ->> 'message_id')::uuid and author_kind = 'bot_ai';
    v_n := v_n + 1;

    -- Só cumprimento: a guardada é a resposta, e a IA não fala em cima. Trouxe assunto: a
    -- guardada responde à de antes, e a IA ainda responde ao assunto novo.
    update public.ia_respostas r
       set em_resposta_a = case when v_cumpr then m.id
                                else (select a.id from public.messages a
                                       where a.conversation_id = m.conversation_id
                                         and a.direction = 'in'::app.msg_direction
                                         and a.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                         and a.created_at < m.created_at
                                       order by a.created_at desc, a.id desc limit 1) end
     where r.message_id = (v_r ->> 'message_id')::uuid
    returning r.id into v_resp;
    select min(p.enviar_em) - (now() + interval '4 seconds') into v_desvio
      from public.ia_ritmo p where p.resposta_id = v_resp;
    if v_desvio > interval '0' then
      update public.ia_ritmo set enviar_em = enviar_em - v_desvio where resposta_id = v_resp;
    end if;
  end loop;
  return v_n;
end $fn$;

create or replace function app.messages_resposta_do_assistente()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  -- Barato quando não há nada guardado: o índice parcial responde.
  if exists (select 1 from public.assistente_mensagens x
              where x.conversation_id = new.conversation_id and x.situacao = 'guardada') then
    begin
      perform app.assistente_soltar(new.id);
    exception when others then
      -- A mensagem que chegou vale mais que a guardada.
      raise warning 'assistente_soltar(%): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $fn$;

revoke all on function app.assistente_soltar(uuid), app.messages_resposta_do_assistente()
  from public, anon, authenticated;

drop trigger if exists messages_resposta_do_assistente on public.messages;
create trigger messages_resposta_do_assistente
  after insert on public.messages for each row
  when (new.direction = 'in'::app.msg_direction)
  execute function app.messages_resposta_do_assistente();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 9. A fala pedida pelo admin não é cancelada pelo cliente que escreve em cima
  -- -------------------------------------------------------------------
  v_def := pg_get_functiondef('app.ia_ritmo_parar()'::regprocedure);
  if position('''assistente''' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, '''foto_pedida'', ''decisao'']', '')))
         <> length('''foto_pedida'', ''decisao'']') then
      raise exception 'app.ia_ritmo_parar mudou: a lista das falas que saem inteiras não está onde se esperava';
    end if;
    execute replace(v_def, '''foto_pedida'', ''decisao'']', '''foto_pedida'', ''decisao'', ''assistente'']');
  end if;
end $imova$;
