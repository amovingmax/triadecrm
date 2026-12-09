-- =====================================================================
-- pgTAP — Tarefa só do que é preciso fazer (migração 20261209250000, Imova)
--
-- Prova:
--   1. o recálculo da temperatura não cria "Reengajar" com a chave desligada, e
--      cria com ela ligada (o comportamento de antes);
--   2. aviso técnico (guardrail de PII, robô parou) nasce cancelado; tarefa de
--      pessoa e outras tarefas automáticas nascem abertas;
--   3. "Follow-up D+3": feita quando o parceiro responde; a repetida da mesma
--      ficha sai e fica a mais antiga; sem resposta, fica;
--   4. a rotina também fecha a passagem respondida; privilégios e relógio.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 251 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(16);

insert into public.allowed_users (email, role, note) values ('a251@teste.local', 'admin', 'pgTAP 251');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025101'::uuid, 'a251@teste.local', '{"full_name":"Ana Admin"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000025101'::uuid $$;

update public.tasks set status = 'cancelled' where status in ('todo', 'doing');

create temp table t251(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t251 where chave = p_chave
$$;
create function pg_temp.ficha(p_chave text, p_nome text, p_n int) returns void
language plpgsql as $$
declare v_org uuid := gen_random_uuid(); v_conv uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, '+55849888251' || lpad(p_n::text, 2, '0'),
          (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status)
  values ('whatsapp'::app.channel, '+5584999925100', '+55849888251' || lpad(p_n::text, 2, '0'), p_nome, v_org,
          pg_temp.ana(), 'aguardando_nos')
  returning id into v_conv;
  insert into t251 values (p_chave, v_org), (p_chave || '.conv', v_conv);
end $$;
create function pg_temp.tarefa(p_chave text, p_org text, p_titulo text, p_origem text, p_em timestamptz)
returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.tasks (title, kind, due_at, assignee_id, organization_id, origin, created_at)
  values (p_titulo, 'follow_up'::app.task_kind, p_em + interval '3 days', pg_temp.ana(), pg_temp.id(p_org),
          p_origem, p_em)
  returning id into v;
  insert into t251 values (p_chave, v);
end $$;
create function pg_temp.entrada(p_conv text, p_em timestamptz) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (pg_temp.id(p_conv), 'in', 'text', 'received', 'Oi, recebi sim.', 'system', 'crm', p_em);
  set local session_replication_role = origin;
end $$;
create function pg_temp.situacao(p_chave text) returns text language sql stable as $$
  select status::text from public.tasks where id = pg_temp.id(p_chave)
$$;

-- ---------------------------------------------------------------------
-- 1. O Reengajar
-- ---------------------------------------------------------------------
select pg_temp.ficha('morno', 'Cliente Morno', 1);
insert into public.deals (organization_id, pipeline_id, stage_id, status, owner_id, last_activity_at, created_at)
select pg_temp.id('morno'), s.pipeline_id, s.id, 'open', pg_temp.ana(), now() - interval '20 days', now() - interval '30 days'
  from public.stages s join public.pipelines p on p.id = s.pipeline_id
 where p.slug = 'fornecedor' and s.slug = 'reuniao_marcada' and s.retired_at is null
 limit 1;
-- Etapa quente parada há 20 dias, fora do funil Clientes: o recálculo a deixa
-- morna e pedindo atenção, que é o que dispara o Reengajar.
create function pg_temp.reengajar() returns bigint language sql stable as $$
  select count(*) from public.tasks where organization_id = pg_temp.id('morno') and title like 'Reengajar%'
                                      and status = 'todo'
$$;
select is(app.reengajar_ligado(), false, 'na Imova, o Reengajar nasce desligado');
select app.recompute_temperatures();
select ok((select temperature = 'morno' and needs_attention from public.deals
            where organization_id = pg_temp.id('morno'))
          and pg_temp.reengajar() = 0,
          'desligado: o negócio fica morno pedindo atenção, e o recálculo não cria "Reengajar"');
update public.app_settings set value = '{"reengajar": true}' where key = 'tarefas.automaticas';
select app.recompute_temperatures();
select is(pg_temp.reengajar(), 1::bigint, 'religado, o recálculo cria o "Reengajar" como antes');
update public.app_settings set value = '{"reengajar": false}' where key = 'tarefas.automaticas';
update public.tasks set status = 'cancelled' where organization_id = pg_temp.id('morno');

-- ---------------------------------------------------------------------
-- 2. Aviso técnico nasce fechado
-- ---------------------------------------------------------------------
select pg_temp.tarefa('guard', 'morno', 'IA bloqueada pelo guardrail de PII em leitura-do-cliente (ai_run 1): A chamada…', 'ai', now());
select pg_temp.tarefa('robo', 'morno', 'O robô parou nesta conversa (repeticao) — responda à mão', 'system', now());
select pg_temp.tarefa('pessoa', 'morno', 'IA bloqueada pelo guardrail de PII — conferir com o cliente', 'manual', now());
select pg_temp.tarefa('orcamento', 'morno', 'Orçamento de IA: o ritmo do mês projeta estouro', 'system', now());
select is(pg_temp.situacao('guard'), 'cancelled', 'o aviso do guardrail de PII nasce cancelado');
select is(pg_temp.situacao('robo'), 'cancelled', 'o aviso do robô parado nasce cancelado');
select is(pg_temp.situacao('pessoa'), 'todo', 'a tarefa de pessoa, mesmo com título parecido, nasce aberta');
select is(pg_temp.situacao('orcamento'), 'todo', 'o aviso de orçamento continua nascendo aberto');

-- ---------------------------------------------------------------------
-- 3. Follow-up D+3
-- ---------------------------------------------------------------------
select pg_temp.ficha('neil', 'Neil', 2);
select pg_temp.tarefa('neil1', 'neil', 'Follow-up D+3', 'system', now() - interval '8 days 3 minutes');
select pg_temp.tarefa('neil2', 'neil', 'Follow-up D+3', 'system', now() - interval '8 days 2 minutes');
select pg_temp.tarefa('neil3', 'neil', 'Follow-up D+3', 'system', now() - interval '8 days');
select pg_temp.ficha('ronaldo', 'Ronaldo', 3);
select pg_temp.tarefa('ronaldo1', 'ronaldo', 'Follow-up D+3', 'system', now() - interval '8 days');
select pg_temp.entrada('ronaldo.conv', now() - interval '7 days');
select pg_temp.ficha('caio', 'Caio', 4);
select pg_temp.entrada('caio.conv', now() - interval '9 days');
select pg_temp.tarefa('caio1', 'caio', 'Follow-up D+3', 'system', now() - interval '8 days');
select pg_temp.tarefa('manual', 'neil', 'Ligar para o Neil', 'manual', now() - interval '8 days');

select is(app.tarefas_automaticas_fechar(), 3, 'fecha 3: o Ronaldo respondeu e 2 repetidas do Neil');
select is(pg_temp.situacao('ronaldo1'), 'done', 'o parceiro respondeu: a tarefa está feita');
select is(pg_temp.situacao('neil1'), 'todo', 'sem resposta, a mais antiga do Neil fica');
select ok(pg_temp.situacao('neil2') = 'cancelled' and pg_temp.situacao('neil3') = 'cancelled',
          'as repetidas da mesma ficha saem');
select is(pg_temp.situacao('caio1'), 'todo', 'mensagem de antes da tarefa não é resposta');
select is(pg_temp.situacao('manual'), 'todo', 'a tarefa de pessoa da mesma ficha não é mexida');
select is(app.tarefas_automaticas_fechar(), 0, 'rodar de novo não fecha mais nada');

-- ---------------------------------------------------------------------
-- 4. Relógio e privilégios
-- ---------------------------------------------------------------------
select ok(exists (select 1 from cron.job where jobname = 'tarefas_automaticas_fechar' and schedule = '*/5 * * * *')
          and not exists (select 1 from cron.job where jobname = 'passagens_respondidas_fechar'),
          'uma rotina só, a cada 5 minutos, no lugar da da passagem');
select ok(not has_function_privilege('authenticated', 'app.tarefas_automaticas_fechar()', 'execute')
          and not has_function_privilege('authenticated', 'app.reengajar_ligado()', 'execute'),
          'ninguém de fora roda a rotina nem lê a chave pela API');

select * from finish();
rollback;
