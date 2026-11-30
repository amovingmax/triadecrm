-- =====================================================================
-- O diário dos agentes (Imova, 30/11/2026)
-- =====================================================================
-- A aba Agentes vai mostrar o que cada IA está fazendo. `ai_runs` não serve
-- para isso: a linha só nasce quando a chamada ao modelo TERMINA, e uma tarefa
-- pode ter várias chamadas (ou nenhuma). O diário tem uma linha por TAREFA,
-- aberta quando ela começa e fechada quando termina.
--
-- QUEM ESCREVE: só o worker de IA, na porta por onde passa toda tarefa
-- (`tratarTrabalho`), por `diario_comecar` e `diario_terminar`. Uma falha aqui
-- nunca segura nem derruba a tarefa. Nada chama o modelo, então não há custo
-- de IA. A coleta e o estudo de imóveis do Cientista já são anotados em
-- `mercado_coletas` e `mercado_motor_execucoes`, e a leitura junta os três.
--
-- O QUE NÃO ENTRA: nome, telefone, texto de conversa ou de erro. A linha tem
-- só ids e códigos curtos; o primeiro nome é lido da conversa na hora.
--
-- O RESULTADO é calculado na leitura, a partir do que já está no banco, sem
-- gatilho em `messages` (um gatilho com defeito ali pararia o atendimento).
-- Vale para as mensagens do Corretor ao cliente, e conta o que aconteceu
-- DEPOIS que a tarefa terminou, até o fim da próxima mensagem dele, até alguém
-- da equipe escrever, até sair uma mensagem que a IA não escreveu (a de espera,
-- a resposta do admin num botão ou um texto fixo) ou por 7 dias, o que vier
-- primeiro. O que o cliente já trouxe na primeira mensagem, ou o que a equipe
-- conseguiu, não é mérito da IA.
--   pequeno: cliente_respondeu, pediu_visita
--   grande:  visita_marcada, fez_proposta
-- "Esquentou" fica de fora: o CRM não guarda o histórico da temperatura.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: voltar o worker (sem ele, ninguém escreve); tirar
-- `agentes_diario` da publicação `supabase_realtime`; drop das funções
-- `public.agentes_diario_ver`, `public.agentes_diario_resumo`,
-- `public.diario_*`, `app.diario_*` e da tabela `public.agentes_diario`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O diário dos agentes é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A tabela
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.agentes_diario (
  id              bigint generated always as identity primary key,
  agente          text not null check (agente in ('corretor', 'cientista', 'avaliadora',
                                                  'funil', 'oportunidades', 'prospeccao')),
  tarefa          text not null check (tarefa ~ '^[a-z_]{3,40}$'),
  -- nada_a_fazer: a tarefa saiu da fila e não havia o que fazer (não aparece na tela).
  -- parou: recomeçou antes de terminar (a fila devolveu a mesma tarefa).
  situacao        text not null default 'fazendo'
                    check (situacao in ('fazendo', 'feito', 'nada_a_fazer', 'erro', 'parou')),
  comecou_em      timestamptz not null default clock_timestamp(),
  terminou_em     timestamptz,
  conversation_id uuid references public.conversations (id) on delete set null,
  imovel_codigo   text check (char_length(imovel_codigo) between 1 and 80),
  -- A chave da tarefa na fila: é por ela que a repetição é reconhecida.
  chave           text check (char_length(chave) between 1 and 220),
  -- Código curto, nunca texto livre (app.diario_codigo).
  motivo          text check (motivo ~ '^[a-z0-9_]{1,60}$'),
  ai_run_id       bigint references public.ai_runs (id) on delete set null,
  origem          text not null default 'worker' check (origem in ('worker', 'historico')),
  constraint agentes_diario_fim_da_tarefa check ((situacao = 'fazendo') = (terminou_em is null)),
  constraint agentes_diario_fim_depois check (terminou_em is null or terminou_em >= comecou_em)
);
create index if not exists agentes_diario_comeco_idx on public.agentes_diario (comecou_em desc);
create index if not exists agentes_diario_conversa_idx
  on public.agentes_diario (conversation_id, terminou_em) where conversation_id is not null;
create index if not exists agentes_diario_abertas_idx on public.agentes_diario (chave) where situacao = 'fazendo';
create unique index if not exists agentes_diario_historico_idx
  on public.agentes_diario (chave) where origem = 'historico';

comment on table public.agentes_diario is
  'O diário dos agentes (Imova, 30/11/2026): uma linha por tarefa de IA, aberta no começo e fechada no fim. Só ids e códigos, sem nome, telefone nem texto. Gravado só por public.diario_comecar e public.diario_terminar (worker de IA) e por app.diario_trazer_historico.';

alter table public.agentes_diario enable row level security;
drop policy if exists agentes_diario_select on public.agentes_diario;
create policy agentes_diario_select on public.agentes_diario
  for select to authenticated using ((select app.is_manager()));
revoke all on public.agentes_diario from anon, authenticated, service_role;
grant select on public.agentes_diario to authenticated, service_role;
  $ddl$;

  -- A tela escuta esta tabela, como já escuta as mensagens (20260917150000).
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public'
                        and tablename = 'agentes_diario') then
    execute 'alter publication supabase_realtime add table public.agentes_diario';
  end if;

  -- -------------------------------------------------------------------
  -- 2. As peças
  -- -------------------------------------------------------------------
  execute $ddl$
-- De quem é cada tarefa da fila. Agente novo ou tarefa nova entra aqui; o que
-- não está na lista não vai para o diário.
create or replace function app.diario_tarefa(p_purpose text)
returns table (agente text, tarefa text)
language sql
immutable
set search_path = ''
as $$
  select v.agente, v.tarefa
    from (values
      ('draft_reply',         'corretor',   'responder'),
      ('retomar_conversa',    'corretor',   'retomar'),
      ('responder_decisao',   'corretor',   'responder_decisao'),
      ('analisar_conversa',   'corretor',   'ler_conversa'),
      ('resumir_passagem',    'corretor',   'resumir_passagem'),
      ('identificar_canal',   'corretor',   'descobrir_chegada'),
      ('sugerir_nota',        'corretor',   'sugerir_nota'),
      ('aconselhar_vendas',   'corretor',   'sugerir_passo'),
      ('avaliar_atendimento', 'avaliadora', 'avaliar_atendimento')
    ) v (purpose, agente, tarefa)
   where v.purpose = p_purpose
$$;
revoke all on function app.diario_tarefa(text) from public, anon, authenticated;

-- "passou_para_pessoa: o cliente disse ..." vira "passou_para_pessoa": só o
-- código, nunca o texto que vem depois dos dois-pontos.
create or replace function app.diario_codigo(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(btrim(regexp_replace(lower(split_part(coalesce(p_texto, ''), ':', 1)),
                                          '[^a-z0-9]+', '_', 'g'), '_'), 60), '')
$$;
revoke all on function app.diario_codigo(text) from public, anon, authenticated;

-- O que a tarefa do Corretor mandou ao cliente: 'silencio' (nada), 'passagem'
-- (entregou a conversa à equipe, e quem conversa dali em diante é ela; o pedido
-- de visita também passa a conversa), 'equipe' (saiu o que o admin escreveu, sem
-- o texto da IA) ou 'conversa'. Os nomes são os que o worker
-- dá (`feita`, em ia/atendente.ts) e os de `ia_respostas.acao`, no histórico.
create or replace function app.diario_fala(p_motivo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when p_motivo in ('nao_responder', 'nao_respondeu', 'anotou') then 'silencio'
           when p_motivo in ('passar_para_corretor', 'passou_para_pessoa', 'passou_a_visita', 'pediu_a_visita') then 'passagem'
           when p_motivo = 'saiu_como_o_admin_escreveu' then 'equipe'
           else 'conversa'
         end
$$;
revoke all on function app.diario_fala(text) from public, anon, authenticated;

-- A fala que sai na voz da IA sem ela ter trabalhado: a mensagem de espera
-- (20261130140000) e a resposta que o admin escolheu num botão (20261125200000).
-- A que o admin escreveu ('escrita') passa pelo worker: essa é tarefa.
create or replace function app.diario_automatica(p_prompt_version text, p_detalhes jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_prompt_version, '') in ('espera-da-decisao', 'aviso-de-decisao')
         and coalesce(p_detalhes ->> 'escolha', '') <> 'escrita'
$$;
revoke all on function app.diario_automatica(text, jsonb) from public, anon, authenticated;

-- Com quem é a conversa: a do treino e as de teste não contam como cliente, e
-- o Colaborador (a equipe está marcada assim) também não.
create or replace function app.diario_com_quem(p_conversation_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when c.id = app.ia_conversa_de_treino() or app.ia_conversa_de_teste(c.id) then 'teste'
           when exists (select 1 from public.consultoria k
                         where k.organization_id = c.organization_id and k.tipo = 'colaborador') then 'colaborador'
           when exists (select 1 from public.consultoria k
                         where k.organization_id = c.organization_id) then 'parceiro'
           else 'cliente'
         end
    from public.conversations c
   where c.id = p_conversation_id
$$;
revoke all on function app.diario_com_quem(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. Começar e terminar (só o worker)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.diario_comecar(p_purpose text, p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agente   text;
  v_tarefa   text;
  v_conversa uuid := app.uuid_seguro(p_payload ->> 'conversation_id');
  v_chave    text := nullif(left(btrim(coalesce(p_payload ->> 'chave', '')), 220), '');
  v_id       bigint;
begin
  select t.agente, t.tarefa into v_agente, v_tarefa from app.diario_tarefa(p_purpose) t;
  if v_agente is null then
    return null;
  end if;

  -- A nota sugerida só traz a decisão; a conversa é a dela.
  if v_conversa is null then
    select d.conversation_id into v_conversa
      from public.ia_decisoes d where d.id = app.uuid_seguro(p_payload ->> 'decisao_id');
  end if;

  -- A fila devolveu a mesma tarefa: a tentativa anterior não terminou.
  if v_chave is not null then
    update public.agentes_diario d
       set situacao = 'parou', terminou_em = greatest(clock_timestamp(), d.comecou_em), motivo = 'recomecou'
     where d.chave = v_chave and d.situacao = 'fazendo';
  end if;

  insert into public.agentes_diario (agente, tarefa, conversation_id, imovel_codigo, chave)
  values (v_agente, v_tarefa,
          (select c.id from public.conversations c where c.id = v_conversa),
          nullif(left(btrim(coalesce(p_payload ->> 'codigo', '')), 80), ''),
          v_chave)
  returning id into v_id;
  return v_id;
end $$;
comment on function public.diario_comecar(text, jsonb) is
  'O worker de IA começou uma tarefa (diário dos agentes, Imova). Devolve o id para public.diario_terminar, ou nulo quando a tarefa não entra no diário.';
revoke all on function public.diario_comecar(text, jsonb) from public, anon, authenticated;
grant execute on function public.diario_comecar(text, jsonb) to service_role;

create or replace function public.diario_terminar(p_id bigint, p_situacao text, p_motivo text default null,
                                                  p_ai_run_id bigint default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_situacao is null or p_situacao not in ('feito', 'nada_a_fazer', 'erro') then
    raise exception 'situação que o worker não pode dar: %', p_situacao using errcode = '22023';
  end if;
  update public.agentes_diario d
     set situacao = p_situacao,
         terminou_em = greatest(clock_timestamp(), d.comecou_em),
         motivo = app.diario_codigo(p_motivo),
         ai_run_id = (select r.id from public.ai_runs r where r.id = p_ai_run_id)
   where d.id = p_id and d.situacao = 'fazendo';
  return found;
end $$;
comment on function public.diario_terminar(bigint, text, text, bigint) is
  'O worker de IA terminou a tarefa aberta por public.diario_comecar: feito, nada_a_fazer ou erro. Só fecha o que ainda está aberto.';
revoke all on function public.diario_terminar(bigint, text, text, bigint) from public, anon, authenticated;
grant execute on function public.diario_terminar(bigint, text, text, bigint) to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O resultado de uma mensagem do Corretor
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diario_resultados(p_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select x.*
      from public.agentes_diario x
     where x.id = p_id
       and x.agente = 'corretor'
       and x.tarefa in ('responder', 'retomar', 'responder_decisao')
       and x.situacao = 'feito'
       and app.diario_fala(x.motivo) = 'conversa'
       and x.conversation_id is not null
  ), janela as (
    select d.conversation_id, d.terminou_em as de,
           least(
             d.terminou_em + interval '7 days',
             -- Até o fim da próxima mensagem do Corretor nesta conversa...
             coalesce((select min(coalesce(p.terminou_em, clock_timestamp()))
                         from public.agentes_diario p
                        where p.conversation_id = d.conversation_id
                          and p.id <> d.id
                          and p.agente = 'corretor'
                          and p.tarefa in ('responder', 'retomar', 'responder_decisao')
                          and p.situacao in ('feito', 'fazendo')
                          and app.diario_fala(p.motivo) <> 'silencio'
                          and (coalesce(p.terminou_em, clock_timestamp()), p.id) > (d.terminou_em, d.id)),
                      'infinity'::timestamptz),
             -- ...ou até alguém da equipe escrever (dali em diante, o mérito é dela)
             -- ou sair uma mensagem que a IA não escreveu.
             coalesce((select min(m.created_at)
                         from public.messages m
                        where m.conversation_id = d.conversation_id
                          and m.direction = 'out' and m.author_kind in ('human', 'bot_fixed')
                          and m.created_at > d.terminou_em),
                      'infinity'::timestamptz),
             coalesce((select min(r.criada_em)
                         from public.ia_respostas r
                        where r.conversation_id = d.conversation_id
                          and r.criada_em > d.terminou_em
                          and app.diario_automatica(r.prompt_version, r.detalhes)),
                      'infinity'::timestamptz)) as ate,
           (select c.organization_id from public.conversations c where c.id = d.conversation_id) as organization_id
      from d
  ), achados as (
    select 'cliente_respondeu' as tipo, 'pequeno' as tamanho, min(m.created_at) as em
      from janela j
      join public.messages m on m.conversation_id = j.conversation_id
                            and m.direction = 'in'
                            and m.created_at > j.de and m.created_at <= j.ate
    union all
    select 'pediu_visita', 'pequeno', min(v.criado_em)
      from janela j
      join public.visita_pedidos v on v.conversation_id = j.conversation_id
                                  and v.criado_em > j.de and v.criado_em <= j.ate
    union all
    select 'visita_marcada', 'grande', min(x.em)
      from janela j
      cross join lateral (
        select v.decidido_em as em
          from public.visita_pedidos v
         where v.conversation_id = j.conversation_id and v.situacao = 'aprovada'
           and v.criado_em > j.de and v.criado_em <= j.ate
        union all
        -- Marcou sozinho pelo link da agenda: o agendamento é da ficha.
        select a.recebido_em
          from public.calendly_agendamentos a
         where j.organization_id is not null and a.organization_id = j.organization_id
           and a.situacao = 'agendado'
           and a.recebido_em > j.de and a.recebido_em <= j.ate
      ) x
    union all
    select 'fez_proposta', 'grande', min(p.criado_em)
      from janela j
      join public.ia_decisoes p on p.conversation_id = j.conversation_id
                               and p.tipo = 'proposta'
                               and p.criado_em > j.de and p.criado_em <= j.ate
  )
  select coalesce(jsonb_agg(jsonb_build_object('tipo', a.tipo, 'tamanho', a.tamanho, 'em', a.em)
                            order by a.em, a.tipo), '[]'::jsonb)
    from achados a
   where a.em is not null
$$;
revoke all on function app.diario_resultados(bigint) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A leitura: o diário e o resumo por agente
  -- -------------------------------------------------------------------
  execute $ddl$
-- O diário inteiro, dos três lugares, sem resultado nem nome (as contas usam).
create or replace function app.diario_tudo(p_desde timestamptz, p_ate timestamptz)
returns table (id text, diario_id bigint, agente text, tarefa text, situacao text, comecou_em timestamptz,
               terminou_em timestamptz, conversation_id uuid, imovel_codigo text, motivo text,
               com_quem text, numeros jsonb, origem text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'tarefa:' || d.id, d.id, d.agente, d.tarefa,
         -- A tarefa que passou de 10 minutos sem fim foi interrompida (o worker caiu no meio).
         case when d.situacao = 'fazendo' and d.comecou_em < clock_timestamp() - interval '10 minutes'
              then 'parou' else d.situacao end,
         d.comecou_em, d.terminou_em, d.conversation_id, d.imovel_codigo, d.motivo,
         case when d.conversation_id is null then null else app.diario_com_quem(d.conversation_id) end,
         '{}'::jsonb, d.origem
    from public.agentes_diario d
   where d.situacao <> 'nada_a_fazer' and d.comecou_em >= p_desde and d.comecou_em < p_ate
  union all
  select 'coleta:' || c.id, null, 'cientista', 'coletar',
         case c.situacao when 'ok' then 'feito' when 'erro' then 'erro'
              else case when c.inicio < clock_timestamp() - interval '2 hours' then 'parou' else 'fazendo' end end,
         c.inicio, c.fim, null, null, null, null,
         jsonb_build_object('fonte', c.fonte, 'anuncios', coalesce(c.quantos, 0), 'novos', coalesce(c.novos, 0)),
         'mercado'
    from public.mercado_coletas c
   where c.inicio >= p_desde and c.inicio < p_ate
  union all
  select 'estudo:' || m.id, null, 'cientista', 'estudar_imovel', 'feito',
         m.executado_em, m.executado_em, null, m.imovel_codigo, null, null,
         jsonb_build_object('vantagens', coalesce(m.n_argumentos, 0)), 'mercado'
    from public.mercado_motor_execucoes m
   where m.executado_em >= p_desde and m.executado_em < p_ate
$$;
revoke all on function app.diario_tudo(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.agentes_diario_ver(p_desde timestamptz default null, p_ate timestamptz default null,
                                                     p_agente text default null,
                                                     p_so_clientes boolean default false,
                                                     p_limite int default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ate   timestamptz := coalesce(p_ate, 'infinity'::timestamptz);
  v_desde timestamptz := coalesce(p_desde, clock_timestamp() - interval '7 days');
begin
  if auth.uid() is null or not app.is_manager() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', l.id, 'agente', l.agente, 'tarefa', l.tarefa, 'situacao', l.situacao,
             'comecou_em', l.comecou_em, 'terminou_em', l.terminou_em,
             'conversation_id', l.conversation_id,
             'cliente', (select app.chamado_primeiro_nome(c.peer_nome)
                           from public.conversations c where c.id = l.conversation_id),
             'com_quem', l.com_quem, 'imovel_codigo', l.imovel_codigo, 'motivo', l.motivo,
             'numeros', l.numeros, 'origem', l.origem,
             'resultados', case when l.diario_id is null then '[]'::jsonb else app.diario_resultados(l.diario_id) end
           ) order by l.comecou_em desc, l.id desc)
      from (select t.* from app.diario_tudo(v_desde, v_ate) t
             where (p_agente is null or t.agente = p_agente)
               -- "Só clientes" tira as conversas da equipe e de parceiros; o trabalho sem conversa fica.
               and (not coalesce(p_so_clientes, false) or t.com_quem is null or t.com_quem = 'cliente')
             order by t.comecou_em desc, t.id desc
             limit least(greatest(coalesce(p_limite, 100), 1), 300)) l
  ), '[]'::jsonb);
end $$;
comment on function public.agentes_diario_ver(timestamptz, timestamptz, text, boolean, int) is
  'O diário dos agentes (Imova): as tarefas de IA, as coletas e os estudos de imóvel, do mais novo para o mais antigo, com o resultado de cada mensagem do Corretor. Padrão: os últimos 7 dias, 100 linhas (até 300).';
revoke all on function public.agentes_diario_ver(timestamptz, timestamptz, text, boolean, int) from public, anon;
grant execute on function public.agentes_diario_ver(timestamptz, timestamptz, text, boolean, int) to authenticated;

create or replace function public.agentes_diario_resumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje timestamptz := date_trunc('day', clock_timestamp() at time zone 'America/Fortaleza')
                          at time zone 'America/Fortaleza';
begin
  if auth.uid() is null or not app.is_manager() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    with t as (
      -- Teste e treino não contam como trabalho; com Colaborador, só o total separado.
      select x.* from app.diario_tudo(least(clock_timestamp() - interval '7 days', v_hoje), 'infinity') x
       where x.com_quem is distinct from 'teste'
    )
    select jsonb_agg(jsonb_build_object(
             'agente', a.agente,
             'agora', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'tarefa', f.tarefa,
                                         'comecou_em', f.comecou_em) order by f.comecou_em)
                                  from t f where f.agente = a.agente and f.situacao = 'fazendo'), '[]'::jsonb),
             'ultima', (select jsonb_build_object('id', u.id, 'tarefa', u.tarefa, 'situacao', u.situacao,
                                                  'terminou_em', u.terminou_em)
                          from t u where u.agente = a.agente and u.terminou_em is not null
                         order by u.terminou_em desc, u.id desc limit 1),
             'hoje', (select jsonb_build_object('feitas', count(*) filter (where h.situacao = 'feito'),
                                                'erros', count(*) filter (where h.situacao in ('erro', 'parou')))
                        from t h where h.agente = a.agente and h.comecou_em >= v_hoje
                                   and (h.com_quem is null or h.com_quem in ('cliente', 'parceiro'))),
             'semana', (select jsonb_build_object('feitas', count(*) filter (where s.situacao = 'feito'),
                                                  'erros', count(*) filter (where s.situacao in ('erro', 'parou')))
                          from t s where s.agente = a.agente and s.comecou_em >= clock_timestamp() - interval '7 days'
                                     and (s.com_quem is null or s.com_quem in ('cliente', 'parceiro'))),
             'semana_com_a_equipe', (select count(*) from t e
                                      where e.agente = a.agente and e.com_quem = 'colaborador' and e.situacao = 'feito'
                                        and e.comecou_em >= clock_timestamp() - interval '7 days')
           ) order by a.ordem)
      from (values ('corretor', 1), ('cientista', 2), ('avaliadora', 3)) a (agente, ordem)
  ), '[]'::jsonb);
end $$;
comment on function public.agentes_diario_resumo() is
  'Por agente que já trabalha (Imova): o que faz agora, a última tarefa e quantas fez e quantas deram erro hoje e nos últimos 7 dias. Sem as conversas de teste; as do Colaborador vêm separadas.';
revoke all on function public.agentes_diario_resumo() from public, anon;
grant execute on function public.agentes_diario_resumo() to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O que já estava anotado antes do diário
  -- -------------------------------------------------------------------
  execute $ddl$
-- As mensagens do Corretor vêm de `ia_respostas` (uma por resposta; `ai_runs`
-- tem várias chamadas por resposta e os ensaios). As outras tarefas vêm de
-- `ai_runs` com conversa. Pode rodar de novo: cada origem entra uma vez só, e
-- nada depois da primeira linha do worker é trazido.
create or replace function app.diario_trazer_historico()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ate timestamptz := coalesce((select min(d.comecou_em) from public.agentes_diario d where d.origem = 'worker'),
                                clock_timestamp());
  v_n   int;
  v_m   int;
begin
  insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                     conversation_id, chave, motivo, ai_run_id, origem)
  select 'corretor', x.tarefa, x.situacao, x.fim - make_interval(secs => x.ms / 1000.0), x.fim,
         x.conversation_id, x.chave, x.motivo, x.ai_run_id, 'historico'
    from (
      select case when exists (select 1 from public.ia_retomadas t where t.ia_resposta_id = r.id)
                    or r.acao = 'retomou' then 'retomar'
                  when r.detalhes ->> 'escolha' = 'escrita' then 'responder_decisao'
                  else 'responder' end as tarefa,
             'feito' as situacao, r.criada_em as fim, coalesce(a.latency_ms, 0) as ms,
             r.conversation_id, 'historico:resposta:' || r.id as chave,
             case when r.detalhes ->> 'escolha' = 'escrita' and r.detalhes ->> 'reescrita' = 'false'
                  then 'saiu_como_o_admin_escreveu'
                  else app.diario_codigo(r.acao) end as motivo, a.id as ai_run_id
        from public.ia_respostas r
        left join public.ai_runs a on a.id = r.ai_run_id
       where r.acao <> 'nao_respondeu'
         -- A foto é a segunda mensagem da mesma resposta.
         and not (r.detalhes ? 'foto')
         and not app.diario_automatica(r.prompt_version, r.detalhes)
         and r.criada_em < v_ate
    ) x
  on conflict (chave) where origem = 'historico' do nothing;
  get diagnostics v_n = row_count;

  insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                     conversation_id, chave, ai_run_id, origem)
  select m.agente, m.tarefa, case when a.status = 'ok' then 'feito' else 'erro' end,
         a.created_at - make_interval(secs => coalesce(a.latency_ms, 0) / 1000.0), a.created_at,
         c.id, 'historico:chamada:' || a.id, a.id, 'historico'
    from public.ai_runs a
    join public.conversations c on c.id = a.conversation_id
    join (values
      ('leitura-do-cliente',        'corretor',   'ler_conversa'),
      ('resumo-da-passagem',        'corretor',   'resumir_passagem'),
      ('canal-de-chegada',          'corretor',   'descobrir_chegada'),
      ('conselheiro-do-lead',       'corretor',   'sugerir_passo'),
      ('avaliacao-do-atendimento',  'avaliadora', 'avaliar_atendimento')
    ) m (prompt, agente, tarefa) on m.prompt = split_part(a.prompt_version, '@', 1)
   where a.created_at < v_ate
  on conflict (chave) where origem = 'historico' do nothing;
  get diagnostics v_m = row_count;
  return v_n + v_m;
end $$;
comment on function app.diario_trazer_historico() is
  'Traz para o diário dos agentes o que o sistema já tinha anotado antes dele. Pode rodar de novo sem repetir.';
revoke all on function app.diario_trazer_historico() from public, anon, authenticated;
  $ddl$;

  execute 'select app.diario_trazer_historico()';
end $imova$;
