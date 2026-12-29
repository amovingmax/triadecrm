-- =====================================================================
-- pgTAP — O Funil muda a etapa quando é fato (migração 20261207210000, Imova)
--
-- Prova:
--   1. só a rotina muda sozinha, e só a equipe desfaz;
--   2. visita na agenda, visita feita e proposta mudam a etapa, com "Mudado pelo
--      Funil" no histórico e o próximo passo da etapa nova, sem mensagem nem aviso;
--   3. o que o Funil só leu na conversa e Perdido continuam sugestão (Nutrição muda
--      sozinha desde 29/12/2026, migração 20261229190000);
--   4. o "Agora não" e a pessoa que mexeu depois do fato vencem;
--   5. a sugestão que já estava aberta é a que muda; se a mudança falha, ela fica
--      aberta para a equipe;
--   6. o diário diz "Mudou a etapa";
--   7. desfazer volta a etapa em nome de quem clicou, e o mesmo fato não muda de
--      novo; um fato mais novo muda;
--   8. desligada a chave, o Funil só sugere;
--   9. o "Mudar etapa" da equipe continua igual.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 237 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(46);

insert into public.allowed_users (email, role, note) values ('g237@teste.local', 'gestor', 'pgTAP 237');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023701'::uuid, 'g237@teste.local', '{"full_name":"Gil Gestor"}');
insert into public.app_settings (key, value, description) values ('ficha_automatica', '{"ligada": true}', 'pgTAP 237')
on conflict (key) do update set value = public.app_settings.value || excluded.value;

create function pg_temp.eu() returns uuid language sql immutable as
  $$ select 'a0000000-0000-4000-8000-000000023701'::uuid $$;
create function pg_temp.papel(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.eu(), 'role', 'authenticated', 'app_metadata', json_build_object('app_role', p))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.etapa_id(p text) returns int language sql stable as
  $$ select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = 'produtor' and s.slug = $1 $$;
create function pg_temp.ligar(p boolean) returns void language sql as $$
  update public.app_settings set value = jsonb_set(value, '{ligado}', to_jsonb(p)) where key = 'funil.muda_etapa'
$$;

-- Um cliente por caso: ficha, conversa e negócio em Respondeu, posto lá pelo CRM.
create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002370' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002370' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.d(n int) returns uuid language sql immutable as
  $$ select ('d0000000-0000-4000-8000-0000002370' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente ' || n, '+55849002370' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 20) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999923700', '+55849002370' || lpad(n::text, 2, '0'),
       pg_temp.o(n), 'Fulano ' || n
  from generate_series(1, 20) n;

-- Os dados de prova não passam pelas portas do CRM.
set local session_replication_role = replica;
insert into public.deals (id, organization_id, pipeline_id, stage_id, entered_stage_at, updated_at, created_at)
select pg_temp.d(n), pg_temp.o(n), (select id from public.pipelines where slug = 'produtor'), pg_temp.etapa_id('respondeu'),
       now() - interval '50 days', now() - interval '1 day', now() - interval '50 days'
  from generate_series(1, 20) n;
insert into public.deal_stage_history (deal_id, to_stage_id, changed_at)
select pg_temp.d(n), pg_temp.etapa_id('respondeu'), now() - interval '50 days' from generate_series(1, 20) n;
delete from public.funil_clientes;
delete from public.funil_sugestoes;

-- A conversa entra na conta do Funil.
create function pg_temp.no_funil(n int) returns void language sql as $$
  insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde)
  values (pg_temp.c(n), 'frio', 0, '{}', now() - interval '2 days')
$$;
create function pg_temp.fala(n int, p_ha interval) returns void language plpgsql as $$
begin
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(n), 'in', 'text', 'segredo do cliente', 'received', 'system', now() - p_ha);
  update public.conversations set last_inbound_at = greatest(last_inbound_at, now() - p_ha) where id = pg_temp.c(n);
end $$;
create function pg_temp.nossa(n int, p_ha interval) returns void language sql as $$
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(n), 'out', 'text', 'oi', 'sent', 'bot_ai', now() - p_ha)
$$;
-- Uma leitura guardada, com a etapa que ela leu na conversa.
create function pg_temp.lida(n int, p_ha interval, p_intencao text, p_etapa text default null) returns void
language plpgsql as $$
declare v_run bigint;
begin
  insert into public.ai_runs (purpose, model, prompt_version, status, conversation_id, output, created_at)
  values ('summarize_deal', 'claude-haiku-5-5', 'leitura-do-cliente@v3', 'ok', pg_temp.c(n),
          jsonb_build_object('intencao', p_intencao, 'etapaSugerida', p_etapa, 'confianca', 0.9), now() - p_ha)
  returning id into v_run;
  insert into public.funil_leituras (conversation_id, ai_run_id, lida_em, intencao)
  values (pg_temp.c(n), v_run, now() - p_ha, p_intencao);
end $$;
create function pg_temp.visita(n int, p_em interval, p_status text default 'todo', p_criada interval default '1 hour')
returns uuid language sql as $$
  insert into public.tasks (title, kind, status, due_at, organization_id, assignee_id, created_at, completed_at)
  values ('Visita: Cliente ' || n, 'visit', p_status::app.task_status, now() + p_em, pg_temp.o(n), pg_temp.eu(),
          now() - p_criada, case when p_status = 'done' then now() - interval '10 minutes' end)
  returning id
$$;
create function pg_temp.proposta(n int, p_ha interval) returns void language sql as $$
  insert into public.ia_decisoes (conversation_id, tipo, criado_em, imovel_codigo, valor_anunciado, valor_proposto,
                                  pergunta, resposta_da_ia, situacao)
  values (pg_temp.c(n), 'proposta', now() - p_ha, 'TE0004', 520000, 480000, 'Faz por 480?', 'Vou verificar.', 'aberta')
$$;
create function pg_temp.mover(n int, p_etapa text, p_por uuid default null) returns void language plpgsql as $$
begin
  insert into public.deal_stage_history (deal_id, from_stage_id, to_stage_id, changed_by, changed_at)
  select x.id, x.stage_id, pg_temp.etapa_id(p_etapa), p_por, now() from public.deals x where x.id = pg_temp.d(n);
  update public.deals set stage_id = pg_temp.etapa_id(p_etapa), entered_stage_at = now() where id = pg_temp.d(n);
end $$;
-- A etapa do negócio, e as linhas do Funil da conversa, na ordem.
create function pg_temp.etapa(n int) returns text language sql as $$
  select s.slug from public.deals d join public.stages s on s.id = d.stage_id where d.id = pg_temp.d(n)
$$;
create function pg_temp.g(n int) returns text language sql as $$
  select coalesce(string_agg(s.slug || ' ' || x.situacao, ', ' order by x.id), 'nada')
    from public.funil_sugestoes x join public.stages s on s.id = x.para_etapa where x.conversation_id = pg_temp.c(n)
$$;
create function pg_temp.linha(n int, p_situacao text) returns bigint language sql security definer as
  $$ select max(x.id) from public.funil_sugestoes x where x.conversation_id = pg_temp.c(n) and x.situacao = p_situacao $$;
create function pg_temp.historico(n int) returns text language sql as $$
  select coalesce(h.changed_by::text, 'funil') || ' | ' || coalesce(h.reason, '')
    from public.deal_stage_history h where h.deal_id = pg_temp.d(n) order by h.id desc limit 1
$$;

-- ---------------------------------------------------------------------
-- 1. Quem pode o quê
-- ---------------------------------------------------------------------
select is((select (value ->> 'ligado')::boolean from public.app_settings where key = 'funil.muda_etapa'), true,
          'a chave nasce ligada');
select is(has_function_privilege('authenticated', 'app.funil_etapa_aplicar(bigint, uuid)', 'execute'), false,
          'a tela não muda a etapa em nome do Funil');
select is(has_function_privilege('anon', 'public.funil_mudanca_desfazer(bigint)', 'execute'), false,
          'sem login, ninguém desfaz');
select is(has_function_privilege('authenticated', 'public.funil_mudanca_desfazer(bigint)', 'execute'), true,
          'a equipe desfaz');
select is((select string_agg(m, ' ' order by m) from unnest(array['visita_na_agenda', 'visita_feita', 'fez_proposta',
             'visita_combinada', 'visita_contada', 'proposta_na_conversa', 'sem_interesse', 'fechou_com_outro',
             'parou_de_escrever']) m where app.funil_muda_sozinho(m)),
          'fez_proposta parou_de_escrever visita_feita visita_na_agenda',
          'só os três fatos do CRM e, desde 29/12, quem parou de escrever');

-- ---------------------------------------------------------------------
-- 2. Antes de ligar: uma sugestão aberta e um "Agora não"
-- ---------------------------------------------------------------------
select pg_temp.ligar(false);
select pg_temp.no_funil(9), pg_temp.fala(9, '2 hours'), pg_temp.visita(9, '2 days');
select pg_temp.no_funil(10), pg_temp.fala(10, '2 hours'), pg_temp.visita(10, '3 days');
select is(app.funil_sugerir_etapas(), 2, 'desligado, as duas visitas viram sugestão');
select is(pg_temp.etapa(9) || ' ' || pg_temp.etapa(10), 'respondeu respondeu', 'e nenhuma etapa muda');
create temp table t_aberta as select pg_temp.linha(10, 'aberta') as id;
select pg_temp.papel('sdr');
select is(public.funil_sugestao_recusar(pg_temp.linha(9, 'aberta')) ->> 'ok', 'true', 'a equipe diz "Agora não" à 9');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 3. Ligado: cada fato
-- ---------------------------------------------------------------------
select pg_temp.ligar(true);
set local session_replication_role = replica;
-- 1 visita na agenda; 2 visita feita; 3 proposta; 4 visita só combinada na conversa;
-- 5 sem interesse; 6 parou de escrever; 7 proposta só na conversa; 8 visita só contada;
-- 11 uma pessoa pôs o negócio em Respondeu depois da visita marcada; 12 a mudança falha.
select pg_temp.no_funil(n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 11, 12]) n;
select pg_temp.fala(1, '2 hours'), pg_temp.visita(1, '2 days');
select pg_temp.fala(2, '3 days'), pg_temp.nossa(2, '2 days'), pg_temp.visita(2, '-1 day', 'done', '4 days');
select pg_temp.fala(3, '2 hours'), pg_temp.nossa(3, '90 minutes'), pg_temp.proposta(3, '1 hour');
select pg_temp.fala(4, '2 hours'), pg_temp.lida(4, '100 minutes', 'CONFIRMOU_VISITA', 'Visita marcada');
select pg_temp.fala(5, '5 hours'), pg_temp.lida(5, '4 hours', 'SEM_INTERESSE');
select pg_temp.fala(6, '40 days'), pg_temp.nossa(6, '35 days');
select pg_temp.fala(7, '2 hours'), pg_temp.lida(7, '100 minutes', 'AMBIGUO', 'Proposta');
select pg_temp.fala(8, '2 hours'), pg_temp.lida(8, '100 minutes', 'AMBIGUO', 'Visita realizada');
select pg_temp.fala(11, '2 hours'), pg_temp.visita(11, '2 days', 'todo', '3 hours');
select pg_temp.mover(11, 'respondeu', pg_temp.eu());
select pg_temp.fala(12, '2 hours'), pg_temp.visita(12, '2 days');
-- O negócio 12 recusa qualquer mudança (um problema qualquer no meio).
create function public.t237_falha() returns trigger language plpgsql as $$
begin
  if new.id = 'd0000000-0000-4000-8000-000000237012'::uuid then raise exception 'problema de teste'; end if;
  return new;
end $$;
create trigger t237_falha before update on public.deals for each row execute function public.t237_falha();
update public.deals set next_action = null, next_action_at = null where id = any (array(select pg_temp.d(n) from generate_series(1, 20) n));
-- Daqui em diante valem os gatilhos de verdade dos negócios.
set local session_replication_role = origin;
create temp table t_antes as
  select (select count(*) from public.messages) as mensagens, (select count(*) from app.push_fila) as avisos,
         (select count(*) from public.tasks) as tarefas;

set local client_min_messages = error;
select is(app.funil_sugerir_etapas(), 9, 'uma linha nova para cada fato novo (a 10 já tinha a dela)');
set local client_min_messages = notice;

select is((select string_agg(n || ' ' || pg_temp.etapa(n), ', ' order by n) from generate_series(1, 12) n),
          '1 demonstracao_marcada, 2 demonstracao_realizada, 3 parceria_aceita, 4 respondeu, 5 respondeu, 6 nutricao, '
          || '7 respondeu, 8 respondeu, 9 respondeu, 10 demonstracao_marcada, 11 respondeu, 12 respondeu',
          'mudam só a visita na agenda, a visita feita, a proposta e, desde 29/12, quem parou de escrever');
select is(pg_temp.g(1) || ' | ' || pg_temp.g(2) || ' | ' || pg_temp.g(3),
          'demonstracao_marcada mudada | demonstracao_realizada mudada | parceria_aceita mudada',
          'a linha de cada uma fica "mudada"');
select is(pg_temp.g(4) || ' | ' || pg_temp.g(5) || ' | ' || pg_temp.g(6) || ' | ' || pg_temp.g(7) || ' | ' || pg_temp.g(8),
          'demonstracao_marcada aberta | perdido aberta | nutricao mudada | parceria_aceita aberta | demonstracao_realizada aberta',
          'o que só foi lido na conversa e Perdido continuam sugestão');
select is(pg_temp.g(9), 'demonstracao_marcada recusada', 'o "Agora não" vence: a etapa fica');
select is(pg_temp.g(11), 'nada', 'uma pessoa mexeu depois do fato: o Funil não insiste');
select is(pg_temp.g(10) || ' ' || (pg_temp.linha(10, 'mudada') = (select id from t_aberta)),
          'demonstracao_marcada mudada true', 'a sugestão que já estava aberta é a que muda');
select is(pg_temp.g(12) || ' ' || pg_temp.etapa(12), 'demonstracao_marcada aberta respondeu',
          'se a mudança falha, a sugestão fica aberta para a equipe');

select results_eq(
  $$select x.decidida_por, x.decidida_em is not null, d.owner_id, d.next_action, d.next_action_at = now() + interval '2 days',
           d.entered_stage_at = now()
      from public.funil_sugestoes x join public.deals d on d.id = x.deal_id
     where x.id = pg_temp.linha(1, 'mudada')$$,
  $$select null::uuid, true, null::uuid, 'Fazer a visita'::text, true, true$$,
  'em nome do Funil, sem dono novo, e a visita vira a próxima ação');
select is(pg_temp.historico(1),
          'funil | Mudado pelo Funil: A visita está na agenda para '
          || to_char((now() + interval '2 days') at time zone 'America/Fortaleza', 'DD/MM') || ', às '
          || to_char((now() + interval '2 days') at time zone 'America/Fortaleza', 'FMHH24') || 'h'
          || coalesce(nullif(to_char((now() + interval '2 days') at time zone 'America/Fortaleza', 'MI'), '00'), '') || '.',
          'o histórico diz "Mudado pelo Funil", com o fato');
select is((select string_agg(d.next_action, ', ' order by d.id) from public.deals d where d.id in (pg_temp.d(2), pg_temp.d(3))),
          'Enviar a proposta, Acompanhar a proposta', 'o próximo passo é o da etapa nova');
select is((select (select count(*) from public.messages) = mensagens and (select count(*) from app.push_fila) = avisos
                  and (select count(*) from public.tasks) = tarefas from t_antes), true,
          'nenhuma mensagem, nenhum aviso no celular, nenhum compromisso novo');
select is((select count(*)::int from public.funil_sugestoes x where x::text like '%segredo%' or x::text like '%480%'), 0,
          'sem texto nem valor do cliente');

set local client_min_messages = error;
select is(app.funil_sugerir_etapas(), 0, 'rodar de novo não repete');
set local client_min_messages = notice;
drop trigger t237_falha on public.deals;

-- O relógio do Funil faz o mesmo.
set local session_replication_role = replica;
select pg_temp.no_funil(13), pg_temp.fala(13, '2 hours'), pg_temp.visita(13, '4 days');
set local session_replication_role = origin;
set local client_min_messages = error;
select is((app.funil_rodar() ->> 'erros')::int, 0, 'a rodada do Funil termina sem erro');
set local client_min_messages = notice;
select is(pg_temp.etapa(13) || ' ' || pg_temp.etapa(12), 'demonstracao_marcada demonstracao_marcada',
          'e muda a etapa, inclusive a que tinha falhado');

-- ---------------------------------------------------------------------
-- 4. O diário
-- ---------------------------------------------------------------------
select pg_temp.papel('gestor');
select is((select string_agg(x ->> 'tarefa', ' ') from jsonb_array_elements(public.agentes_diario_ver(p_agente => 'funil')) x
            where x ->> 'conversation_id' = pg_temp.c(1)::text), 'mudar_etapa',
          'no diário do Funil: "Mudou a etapa", e não "Sugeriu"');
select is((select string_agg(x ->> 'tarefa', ' ') from jsonb_array_elements(public.agentes_diario_ver(p_agente => 'funil')) x
            where x ->> 'conversation_id' = pg_temp.c(4)::text), 'sugerir_etapa',
          'a sugestão continua "Sugeriu mudar a etapa"');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 5. Desfazer
-- ---------------------------------------------------------------------
select pg_temp.papel('embaixador');
select is(public.funil_mudanca_desfazer(pg_temp.linha(1, 'mudada')) ->> 'motivo', 'sem_permissao',
          'quem não é da gestão não desfaz');
select pg_temp.sair();
select pg_temp.papel('sdr');
select is(public.funil_mudanca_desfazer(pg_temp.linha(4, 'aberta')) ->> 'motivo', 'nao_foi_o_funil',
          'só desfaz o que o Funil mudou');
create temp table t_desfeita as select pg_temp.linha(1, 'mudada') as id;
grant select on t_desfeita to authenticated;
select is(public.funil_mudanca_desfazer((select id from t_desfeita)), '{"ok": true, "para": "Respondeu"}'::jsonb,
          'a equipe desfaz');
select is(public.funil_mudanca_desfazer((select id from t_desfeita)) ->> 'motivo', 'ja_desfeita', 'uma vez só');
select pg_temp.sair();
select is(pg_temp.etapa(1), 'respondeu', 'o negócio volta à etapa de antes');
select is(pg_temp.historico(1), pg_temp.eu()::text || ' | Desfeito pela equipe: o Funil tinha mudado para Visita marcada.',
          'em nome de quem clicou, com o motivo no histórico');
select is((select x.situacao || ' ' || (x.desfeita_por = pg_temp.eu()) || ' ' || (x.decidida_por is null)
             from public.funil_sugestoes x where x.id = (select id from t_desfeita)),
          'desfeita true true', 'a linha fica "desfeita", com quem desfez');
select is((select d.next_action from public.deals d where d.id = pg_temp.d(1)), 'Fazer a visita',
          'a próxima ação continua sendo a visita, que segue na agenda');

set local client_min_messages = error;
do $$ begin perform app.funil_sugerir_etapas(); end $$;
set local client_min_messages = notice;
select is(pg_temp.etapa(1) || ' | ' || pg_temp.g(1), 'respondeu | demonstracao_marcada desfeita',
          'o mesmo fato não muda de novo, nem vira sugestão');
-- Mesmo depois de o CRM sozinho mexer no negócio (a régua de quem respondeu), o
-- desfazer da equipe segura o mesmo fato.
set local session_replication_role = replica;
select pg_temp.mover(1, 'respondeu');
set local session_replication_role = origin;
set local client_min_messages = error;
do $$ begin perform app.funil_sugerir_etapas(); end $$;
set local client_min_messages = notice;
select is(pg_temp.etapa(1) || ' | ' || pg_temp.g(1), 'respondeu | demonstracao_marcada desfeita',
          'e continua segurando depois de o CRM mexer no negócio');

-- Um fato mais novo: a visita foi remarcada como outra.
set local session_replication_role = replica;
update public.tasks set status = 'cancelled' where organization_id = pg_temp.o(1);
select pg_temp.visita(1, '5 days', 'todo', '0 seconds');
set local session_replication_role = origin;
set local client_min_messages = error;
do $$ begin perform app.funil_sugerir_etapas(); end $$;
set local client_min_messages = notice;
select is(pg_temp.etapa(1) || ' | ' || pg_temp.g(1),
          'demonstracao_marcada | demonstracao_marcada desfeita, demonstracao_marcada mudada',
          'uma visita nova muda de novo');

-- A etapa mudou por outro caminho antes do clique.
select pg_temp.mover(10, 'demonstracao_realizada', pg_temp.eu());
select pg_temp.papel('sdr');
select is(public.funil_mudanca_desfazer(pg_temp.linha(10, 'mudada')) ->> 'motivo', 'etapa_mudou',
          'se a etapa já mudou, desfazer não mexe');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 6. O "Mudar etapa" da equipe continua igual
-- ---------------------------------------------------------------------
select pg_temp.papel('sdr');
select is(public.funil_sugestao_confirmar(pg_temp.linha(7, 'aberta')), '{"ok": true, "para": "Proposta"}'::jsonb,
          'a equipe confirma a proposta lida na conversa');
select is(public.funil_sugestao_confirmar(pg_temp.linha(4, 'aberta')) ->> 'motivo', 'precisa_da_folha',
          'a visita só combinada continua pedindo a data');
select pg_temp.sair();
select is(pg_temp.historico(7) || ' | ' || pg_temp.g(7) || ' | ' || (select d.owner_id = pg_temp.eu() from public.deals d where d.id = pg_temp.d(7)),
          pg_temp.eu()::text || ' | Sugestão do Funil: Pela conversa, a proposta foi enviada ('
          || to_char((now() - interval '100 minutes') at time zone 'America/Fortaleza', 'DD/MM') || '). | parceria_aceita aceita | true',
          'em nome de quem clicou, como antes');

-- ---------------------------------------------------------------------
-- 7. Desligado: só sugere
-- ---------------------------------------------------------------------
select pg_temp.ligar(false);
set local session_replication_role = replica;
select pg_temp.no_funil(14), pg_temp.fala(14, '2 hours'), pg_temp.visita(14, '2 days');
select pg_temp.no_funil(15), pg_temp.fala(15, '2 hours'), pg_temp.proposta(15, '1 hour');
set local session_replication_role = origin;
set local client_min_messages = error;
do $$ begin perform app.funil_sugerir_etapas(); end $$;
set local client_min_messages = notice;
select is(pg_temp.etapa(14) || ' ' || pg_temp.etapa(15) || ' | ' || pg_temp.g(14) || ' | ' || pg_temp.g(15),
          'respondeu respondeu | demonstracao_marcada aberta | parceria_aceita aberta',
          'desligado, a visita e a proposta só viram sugestão');
select is((select app.funil_etapa_aplicar(pg_temp.linha(14, 'aberta'), null) ->> 'motivo'), 'fica_com_a_equipe',
          'e o núcleo também se recusa a mudar sozinho');
select pg_temp.ligar(true);
select is((select app.funil_etapa_aplicar(pg_temp.linha(4, 'aberta'), null) ->> 'motivo'), 'fica_com_a_equipe',
          'ligado, o que só foi lido na conversa continua com a equipe');
select is((select count(*)::int from pg_trigger t join pg_proc p on p.oid = t.tgfoid where p.proname like 'funil\_%'), 0,
          'nenhum gatilho do Funil em tabela nenhuma');
select is(pg_temp.etapa(5) || ' ' || pg_temp.etapa(6), 'respondeu nutricao', 'Perdido nunca muda sozinho; Nutrição, desde 29/12, sim');

select * from finish();
rollback;
