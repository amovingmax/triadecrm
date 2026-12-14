-- =====================================================================
-- pgTAP — A aba Agentes, versão 3: cada processo passo a passo
-- (migração 20261214160000, Imova)
--
-- Prova:
--   1. quem vê: admin e gestor; SDR e quem não entrou recebem nulo nas quatro;
--   2. a lista: a conversa do cliente entra com os agentes na ordem em que
--      apareceram; teste e Colaborador ficam de fora; o dia do mercado entra;
--   3. o processo: as mensagens, a tarefa com o conteúdo de `ai_runs.output`,
--      a passagem do Diretor e a mudança de temperatura; conversa de teste é nula;
--   4. o dia do mercado: a coleta e a tarefa sem conversa;
--   5. por agente: só o que foi feito, com o conteúdo, sem teste;
--   6. só leitura: as funções são `stable` e anon não chama.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 262 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(26);

insert into public.allowed_users (email, role, note) values
  ('a262@teste.local', 'admin', 'pgTAP 262'),
  ('g262@teste.local', 'gestor', 'pgTAP 262'),
  ('s262@teste.local', 'sdr', 'pgTAP 262');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026101'::uuid, 'a262@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000026102'::uuid, 'g262@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000026103'::uuid, 's262@teste.local', '{"full_name":"Sid SDR"}');

create function pg_temp.entrar(p_id uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.gestor() returns void language sql as $$
  select pg_temp.entrar('a0000000-0000-4000-8000-000000026102', 'gestor')
$$;

-- O cenário: só o que está aqui.
set local session_replication_role = replica;
delete from public.agentes_diario;
delete from public.diretor_passagens;
delete from public.mercado_coletas;
delete from public.mercado_motor_execucoes;
delete from public.funil_sugestoes;
delete from public.funil_mudancas;
delete from public.funil_clientes;
delete from public.ia_decisoes;
delete from public.corretor_conclusoes;

create temp table t261 (chave text primary key, id uuid);
grant select on t261 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$ select id from t261 where chave = p_chave $$;

create function pg_temp.conversa(p_chave text, p_nome text, p_colaborador boolean default false) returns uuid
language plpgsql as $$
declare v_org uuid := gen_random_uuid(); v_conv uuid;
        v_tel text := '+558490261' || lpad((select count(*) + 10 from t261)::text, 4, '0');
begin
  set local session_replication_role = origin;
  insert into public.organizations (id, name, phone_e164, source_id)
  values (v_org, 'Org ' || p_chave, v_tel, (select id from public.sources where slug = 'captura_campo'));
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id, status)
  values ('whatsapp'::app.channel, '+5584999926100', v_tel, p_nome, v_org, 'aguardando_nos')
  returning id into v_conv;
  set local session_replication_role = replica;
  if p_colaborador then
    insert into public.consultoria (organization_id, tipo) values (v_org, 'colaborador');
  end if;
  insert into t261 values (p_chave, v_conv);
  return v_conv;
end $$;
select pg_temp.conversa('maria', 'Maria Souza');
select pg_temp.conversa('luyz', 'Luyz', true);
select pg_temp.conversa('teste', 'Teste');
delete from public.app_settings where key = 'ia.atendente';
insert into public.app_settings (key, value, description)
values ('ia.atendente', jsonb_build_object('ligada', true, 'modo', 'clientes',
                                           'conversas_de_teste', jsonb_build_array(pg_temp.id('teste'))), 'pgTAP 262');

-- A Maria escreveu; o Diretor passou ao Corretor; o Corretor respondeu (com o conteúdo
-- em `ai_runs`); o Funil leu a conversa e esquentou a temperatura.
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.id('maria'), 'in', 'text', 'received', 'Quero ver o terreno', 'system', now() - interval '3 hours'),
       (pg_temp.id('maria'), 'out', 'text', 'sent', 'Claro! Qual dia fica bom?', 'bot_ai', now() - interval '179 minutes');
insert into public.diretor_passagens (em, para, tarefa, porque, conversation_id)
values (now() - interval '3 hours', 'corretor', 'responder', 'cliente_escreveu', pg_temp.id('maria'));
insert into public.ai_runs (id, purpose, model, prompt_version, output)
values (926101, 'draft_reply', 'm', 'teste-261@v1', '{"acao":"responder","mensagem":"Claro! Qual dia fica bom?","motivo":"Quer visitar."}'),
       (926102, 'analisar_conversa', 'm', 'teste-261@v1', '{"intencao":"PEDIU_VISITA","motivo":"Quer ver o terreno."}'),
       (926103, 'draft_reply', 'm', 'teste-261@v1', '{"mensagem":"teste"}');
insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em, conversation_id, ai_run_id, motivo)
values ('corretor', 'responder', 'feito', now() - interval '179 minutes', now() - interval '178 minutes', pg_temp.id('maria'), 926101, null),
       ('funil', 'ler_conversa', 'feito', now() - interval '170 minutes', now() - interval '169 minutes', pg_temp.id('maria'), 926102, null),
       ('funil', 'ler_conversa', 'nada_a_fazer', now() - interval '100 minutes', now() - interval '100 minutes', pg_temp.id('maria'), null, 'sem_mensagem_nova'),
       ('corretor', 'responder', 'feito', now() - interval '2 hours', now() - interval '2 hours', pg_temp.id('teste'), 926103, null),
       ('corretor', 'responder', 'feito', now() - interval '2 hours', now() - interval '2 hours', pg_temp.id('luyz'), null, null),
       -- Fora dos 7 dias: não entra.
       ('corretor', 'responder', 'feito', now() - interval '9 days', now() - interval '9 days', pg_temp.id('maria'), null, null),
       -- Sem conversa: é do mercado.
       ('prospeccao', 'aconselhar_imovel', 'feito', now() - interval '1 hour', now() - interval '1 hour', null, null, null);
insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
values (pg_temp.id('maria'), 'quente', 9, now());
insert into public.funil_mudancas (conversation_id, de, para, pontos, em)
values (pg_temp.id('maria'), 'frio', 'quente', 9, now() - interval '160 minutes');
insert into public.mercado_coletas (fonte, coletor_versao, inicio, fim, situacao, quantos, novos)
values ('olx', 'v1', now() - interval '1 hour', now() - interval '55 minutes', 'ok', 120, 7);
set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 1. Quem vê
-- ---------------------------------------------------------------------
select is(public.agentes_processos(), null, 'sem entrar: a lista é nula');
select is(public.agentes_processo(pg_temp.id('maria')), null, 'sem entrar: o processo é nulo');
select pg_temp.entrar('a0000000-0000-4000-8000-000000026103', 'sdr');
select is(public.agentes_processos(), null, 'SDR: a lista é nula');
select is(public.agentes_processo(pg_temp.id('maria')), null, 'SDR: o processo é nulo');
select is(public.agentes_mercado_do_dia(current_date), null, 'SDR: o mercado é nulo');
select is(public.agentes_do_agente('corretor'), null, 'SDR: por agente é nulo');
select pg_temp.sair();
select pg_temp.entrar('a0000000-0000-4000-8000-000000026101', 'admin');
select isnt(public.agentes_processos(), null, 'admin lê a lista');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 2. A lista
-- ---------------------------------------------------------------------
select pg_temp.gestor();
create temp table l261 as select public.agentes_processos() as v;
select pg_temp.sair();
select is((select jsonb_array_length(v->'clientes') from l261), 1, 'só a Maria: teste e Colaborador ficam de fora');
select is((select v->'clientes'->0->>'conversation_id' from l261), pg_temp.id('maria')::text, 'é a conversa da Maria');
select is((select v->'clientes'->0->'agentes' from l261), '["diretor", "corretor", "funil"]'::jsonb,
          'os agentes na ordem em que apareceram');
select is((select v->'clientes'->0->>'temperatura' from l261), 'quente', 'com a temperatura de agora');
select is((select v->'clientes'->0->>'nome' from l261), 'Maria', 'com o primeiro nome');
select ok((select jsonb_array_length(v->'mercado') from l261) >= 1, 'o dia do mercado entra');
select is((select (v->'mercado'->0->>'coleta')::boolean from l261), true, 'e diz que teve coleta');

-- ---------------------------------------------------------------------
-- 3. O processo
-- ---------------------------------------------------------------------
select pg_temp.gestor();
create temp table p261 as select public.agentes_processo(pg_temp.id('maria')) as v;
create temp table pt261 as select public.agentes_processo(pg_temp.id('teste')) as v;
select pg_temp.sair();
select is((select jsonb_array_length(v->'mensagens') from p261), 2, 'as duas mensagens');
select is((select jsonb_array_length(v->'tarefas') from p261), 3, 'as três tarefas da semana (a de 9 dias fica de fora)');
select is((select t->'saida'->>'mensagem' from p261, jsonb_array_elements(v->'tarefas') t
            where t->>'agente' = 'corretor'),
          'Claro! Qual dia fica bom?', 'a tarefa traz o que o Corretor escreveu');
select is((select jsonb_array_length(v->'passagens') from p261), 1, 'a passagem do Diretor');
select is((select v->'mudancas'->0->>'para' from p261), 'quente', 'a mudança de temperatura');
select is((select v from pt261), null, 'conversa de teste: nulo');

-- ---------------------------------------------------------------------
-- 4. O dia do mercado
-- ---------------------------------------------------------------------
select pg_temp.gestor();
create temp table m261 as select public.agentes_mercado_do_dia((now() at time zone 'America/Fortaleza')::date) as v;
select pg_temp.sair();
select is((select jsonb_array_length(v->'coletas') from m261), 1, 'a coleta do dia');
select is((select v->'tarefas'->0->>'tarefa' from m261), 'aconselhar_imovel', 'a tarefa sem conversa');

-- ---------------------------------------------------------------------
-- 5. Por agente
-- ---------------------------------------------------------------------
select pg_temp.gestor();
create temp table a261 as select public.agentes_do_agente('corretor') as v;
select pg_temp.sair();
select is((select jsonb_array_length(v->'tarefas') from a261), 1,
          'só a resposta à Maria (teste, Colaborador e fora da semana não entram)');
select is((select v->'tarefas'->0->>'nome' from a261), 'Maria', 'com o nome do cliente');

-- ---------------------------------------------------------------------
-- 6. Só leitura
-- ---------------------------------------------------------------------
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and p.proname in ('agentes_processos', 'agentes_processo', 'agentes_mercado_do_dia', 'agentes_do_agente')
              and p.provolatile = 's'), 4, 'as quatro funções são stable');
select ok(not has_function_privilege('anon', 'public.agentes_processos(timestamptz, timestamptz)', 'execute'),
          'anon não chama a lista');

select * from finish();
rollback;
