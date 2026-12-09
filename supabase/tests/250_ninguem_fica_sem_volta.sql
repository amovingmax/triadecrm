-- =====================================================================
-- pgTAP — Ninguém fica sem volta (migração 20261209230000, Imova)
--
-- Prova:
--   1. a lista do Meu dia (`app.conversas_esperando_gente`) mostra quem ouviu da
--      IA "vou verificar" ao passar a conversa; quem foi respondido pela equipe ou
--      pela IA, não;
--   2. o "Precisa de você" do painel: todo cliente que espera, mesmo depois de 7
--      dias, o mais antigo primeiro, com o motivo da passagem; a tarefa da
--      passagem de quem espera não aparece duas vezes;
--   3. a tarefa "A IA passou o cliente para você" fecha quando alguém responde;
--      a de quem ainda espera e as outras tarefas ficam;
--   4. o aviso no celular repete a cada 4 h de expediente depois da 1ª hora, uma
--      vez por rodada, com "desde"; sem a chave, não repete;
--   5. o computador recebe a rodada; o cabeçalho pergunta ao banco; privilégios
--      e relógio.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 250 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(33);

insert into public.allowed_users (email, role, note) values
  ('a249@teste.local', 'admin', 'pgTAP 249'),
  ('g249@teste.local', 'gestor', 'pgTAP 249');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024901'::uuid, 'a249@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000024902'::uuid, 'g249@teste.local', '{"full_name":"Gil Gestor"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000024901'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000024902'::uuid $$;
create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.ana(), 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'admin'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

-- Só as esperas deste teste, e os tempos padrão com a repetição de 4 h.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.tasks set status = 'cancelled' where status in ('todo', 'doing');
update public.app_settings
   set value = '{"alvo_min": 15, "gestao_min": 60, "expediente_inicio": "08:00", "expediente_fim": "18:00", "repetir_min": 240}'::jsonb
 where key = 'primeira_resposta';
delete from public.holidays where date between '2026-11-25' and '2026-12-10';

create temp table t249(chave text primary key, valor uuid);
grant select on t249 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t249 where chave = p_chave
$$;
create function pg_temp.org(p_chave text) returns uuid language sql stable as $$
  select organization_id from public.conversations where id = pg_temp.id(p_chave)
$$;
create function pg_temp.msg(p_chave text, p_dir text, p_autor text, p_texto text, p_em timestamptz) returns uuid
language plpgsql as $$
declare v uuid;
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin,
                               sent_by, created_at, sent_at)
  values (pg_temp.id(p_chave), pg_temp.org(p_chave), p_dir::app.msg_direction, 'text'::app.msg_type,
          (case when p_dir = 'in' then 'received' else 'sent' end)::app.msg_status, p_texto, p_autor, 'crm',
          case when p_autor = 'human' then pg_temp.ana() end, p_em, case when p_dir = 'out' then p_em end)
  returning id into v;
  update public.conversations c
     set last_inbound_at  = case when p_dir = 'in'  then greatest(coalesce(c.last_inbound_at, p_em), p_em) else c.last_inbound_at end,
         last_outbound_at = case when p_dir = 'out' then greatest(coalesce(c.last_outbound_at, p_em), p_em) else c.last_outbound_at end,
         last_message_at  = greatest(coalesce(c.last_message_at, p_em), p_em)
   where c.id = pg_temp.id(p_chave);
  set local session_replication_role = origin;
  return v;
end $$;
-- A fala da IA ao passar: a mensagem e a linha `passou_para_pessoa`, com o motivo.
create function pg_temp.passou(p_chave text, p_motivo text, p_em timestamptz) returns void
language plpgsql as $$
declare v uuid;
begin
  v := pg_temp.msg(p_chave, 'out', 'bot_ai', 'Vou verificar e já te retorno.', p_em);
  insert into public.ia_respostas (conversation_id, message_id, corpo, acao, detalhes, criada_em)
  values (pg_temp.id(p_chave), v, 'Vou verificar e já te retorno.', 'passou_para_pessoa',
          jsonb_build_object('motivo', p_motivo), p_em);
end $$;
create function pg_temp.respondeu_ia(p_chave text, p_em timestamptz) returns void
language plpgsql as $$
declare v uuid;
begin
  v := pg_temp.msg(p_chave, 'out', 'bot_ai', 'O terreno tem 12 por 30.', p_em);
  insert into public.ia_respostas (conversation_id, message_id, corpo, acao, criada_em)
  values (pg_temp.id(p_chave), v, 'O terreno tem 12 por 30.', 'respondeu', p_em);
end $$;
create function pg_temp.cliente(p_chave text, p_nome text, p_n int) returns void
language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_tel  text := '+55849888249' || lpad(p_n::text, 2, '0');
  v_conv uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, v_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status)
  values ('whatsapp'::app.channel, '+5584999924900', v_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos')
  returning id into v_conv;
  insert into t249 values (p_chave, v_conv);
end $$;
-- Cliente novo, sem ficha: a conversa e a tarefa da passagem nascem sem organização.
create function pg_temp.sem_ficha(p_chave text, p_nome text, p_n int) returns void
language plpgsql as $$
declare v_conv uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, status)
  values ('whatsapp'::app.channel, '+5584999924900', '+55849888249' || lpad(p_n::text, 2, '0'), p_nome,
          'aguardando_nos')
  returning id into v_conv;
  insert into t249 values (p_chave, v_conv);
end $$;
create function pg_temp.tarefa(p_chave text, p_titulo text, p_origem text, p_em timestamptz) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.tasks (title, kind, priority, due_at, assignee_id, organization_id, origin, created_at)
  values (p_titulo, 'message'::app.task_kind, 1, p_em, pg_temp.ana(), pg_temp.org(p_chave), p_origem, p_em)
  returning id into v;
  insert into t249 values ('t_' || p_chave || '_' || p_origem, v);
  return v;
end $$;

-- Ana Maria: há 8 dias perguntou; a IA passou e ninguém respondeu.
select pg_temp.cliente('anamaria', 'Ana Maria', 1);
select pg_temp.msg('anamaria', 'in', 'system', 'Quais as medidas do terreno?', now() - interval '8 days');
select pg_temp.passou('anamaria', 'Pergunta as medidas do TE0006', now() - interval '8 days' + interval '30 seconds');
select pg_temp.tarefa('anamaria', 'A IA passou o cliente para você: Ana Maria', 'system', now() - interval '8 days' + interval '30 seconds');
-- Beto: a IA passou e a equipe respondeu depois.
select pg_temp.cliente('beto', 'Beto', 2);
select pg_temp.msg('beto', 'in', 'system', 'Aceita permuta?', now() - interval '2 days');
select pg_temp.passou('beto', 'Pergunta sobre permuta', now() - interval '2 days' + interval '30 seconds');
select pg_temp.tarefa('beto', 'A IA passou o cliente para você: Beto', 'system', now() - interval '2 days' + interval '30 seconds');
select pg_temp.tarefa('beto', 'Ligar para o Beto', 'manual', now() - interval '2 days');
select pg_temp.msg('beto', 'out', 'human', 'Aceitamos, sim. Qual imóvel?', now() - interval '1 day');
-- Caio: a IA passou e, depois da resposta dos admins, a própria IA respondeu.
select pg_temp.cliente('caio', 'Caio', 3);
select pg_temp.msg('caio', 'in', 'system', 'Qual a largura?', now() - interval '3 days');
select pg_temp.passou('caio', 'Pergunta a largura', now() - interval '3 days' + interval '30 seconds');
select pg_temp.tarefa('caio', 'A IA passou o cliente para você: Caio', 'system', now() - interval '3 days' + interval '30 seconds');
select pg_temp.respondeu_ia('caio', now() - interval '3 days' + interval '2 hours');
-- Fábio: sem ficha; a IA passou e a equipe respondeu.
select pg_temp.sem_ficha('fabio', 'Fábio', 6);
select pg_temp.msg('fabio', 'in', 'system', 'Tem vaga de garagem?', now() - interval '4 days');
select pg_temp.passou('fabio', 'Pergunta a vaga', now() - interval '4 days' + interval '30 seconds');
select pg_temp.tarefa('fabio', 'A IA passou o cliente para você: Fábio', 'system', now() - interval '4 days' + interval '30 seconds');
select pg_temp.msg('fabio', 'out', 'human', 'Tem duas vagas.', now() - interval '4 days' + interval '1 hour');
-- Gabi: outra conversa na ficha da Ana Maria (outro telefone, outra pessoa), respondida.
insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id, status)
values ('whatsapp'::app.channel, '+5584999924900', '+5584988824907', 'Gabi', pg_temp.org('anamaria'), 'aguardando_nos')
returning id as gabi \gset
insert into t249 values ('gabi', :'gabi');
select pg_temp.msg('gabi', 'in', 'system', 'Oi', now() - interval '6 days');
select pg_temp.msg('gabi', 'out', 'human', 'Oi, Gabi!', now() - interval '6 days' + interval '5 minutes');
-- Dora: escreveu ontem e ninguém respondeu (sem passagem).
select pg_temp.cliente('dora', 'Dora', 4);
select pg_temp.msg('dora', 'in', 'system', 'Oi, ainda está à venda?', now() - interval '1 day');

-- ---------------------------------------------------------------------
-- 1. A lista do Meu dia
-- ---------------------------------------------------------------------
select ok(exists (select 1 from app.conversas_esperando_gente() g where g.conversation_id = pg_temp.id('anamaria')),
          'a lista do Meu dia mostra quem ouviu "vou verificar" da IA ao passar');
select ok(not exists (select 1 from app.conversas_esperando_gente() g where g.conversation_id = pg_temp.id('beto')),
          'quem a equipe respondeu depois da passagem sai da lista');
select ok(not exists (select 1 from app.conversas_esperando_gente() g where g.conversation_id = pg_temp.id('caio')),
          'quem a IA respondeu depois da passagem sai da lista');
select ok(exists (select 1 from app.conversas_esperando_gente() g where g.conversation_id = pg_temp.id('dora')),
          'quem escreveu e não teve resposta continua na lista');

-- ---------------------------------------------------------------------
-- 3. A tarefa da passagem fecha quando alguém responde (antes do painel)
-- ---------------------------------------------------------------------
select is(app.passagens_respondidas_fechar(), 3, 'fecha as 3 tarefas de passagem respondidas (Beto, Caio e Fábio)');
select is((select status::text from public.tasks where id = pg_temp.id('t_fabio_system')), 'done',
          'a passagem do Fábio, sem ficha, fecha pela conversa da passagem');
select is((select status::text from public.tasks where id = pg_temp.id('t_beto_system')), 'done',
          'a passagem do Beto, respondido pela equipe, fechou');
select isnt((select completed_at from public.tasks where id = pg_temp.id('t_beto_system')), null,
          'com a hora em que fechou');
select is((select status::text from public.tasks where id = pg_temp.id('t_caio_system')), 'done',
          'a passagem do Caio, respondido pela IA, fechou');
select is((select status::text from public.tasks where id = pg_temp.id('t_anamaria_system')), 'todo',
          'a passagem da Ana Maria, que ainda espera, fica aberta');
select ok(exists (select 1 from app.esperas_de_resposta() e where e.conversation_id = pg_temp.id('anamaria')),
          'mesmo com outra conversa da mesma ficha respondida depois (a resposta à Gabi não responde a Ana Maria)');
select ok(not exists (select 1 from app.esperas_de_resposta() e where e.conversation_id = pg_temp.id('fabio')),
          'o Fábio respondido não espera');
select is((select status::text from public.tasks where id = pg_temp.id('t_beto_manual')), 'todo',
          'a tarefa criada por pessoa não é mexida');
select is(app.passagens_respondidas_fechar(), 0, 'rodar de novo não fecha mais nada');

-- ---------------------------------------------------------------------
-- 2. O "Precisa de você" do painel
-- ---------------------------------------------------------------------
select pg_temp.entrar();
create temp table p249 as select public.meu_dia_painel('hoje') -> 'precisa' as j;
select pg_temp.sair();
select is((select j -> 'itens' -> 0 ->> 'titulo' from p249), 'Ana Maria',
          'a Ana Maria, que espera há 8 dias, vem primeiro (sem o corte de 7 dias)');
select is((select j -> 'itens' -> 0 ->> 'tipo' from p249), 'espera', 'como cliente esperando');
select is((select j -> 'itens' -> 0 ->> 'detalhe' from p249), 'Pergunta as medidas do TE0006',
          'com o motivo da passagem');
select is((select j -> 'itens' -> 0 ->> 'acao' from p249), 'responder', 'e o botão Responder');
select is((select j -> 'itens' -> 1 ->> 'titulo' from p249), 'Dora', 'a Dora, que espera desde ontem, vem depois');
select is((select j -> 'itens' -> 1 ->> 'detalhe' from p249), null, 'sem passagem, sem motivo');
select is((select count(*)::int from p249, jsonb_array_elements(j -> 'itens') i where i ->> 'titulo' in ('Beto', 'Caio')),
          0, 'quem foi respondido não aparece');
select is((select count(*)::int from p249, jsonb_array_elements(j -> 'itens') i
            where i ->> 'titulo' like 'A IA passou o cliente para você%'), 0,
          'a tarefa da passagem de quem espera não aparece de novo');
select is((select count(*)::int from p249, jsonb_array_elements(j -> 'itens') i where i ->> 'titulo' = 'Ligar para o Beto'),
          1, 'a tarefa de pessoa, vencida, continua depois das esperas');

-- ---------------------------------------------------------------------
-- 4. O aviso no celular repete
-- ---------------------------------------------------------------------
-- Eva: ter 01/12 às 9h, a IA passou e ninguém respondeu.
select pg_temp.cliente('eva', 'Eva', 5);
select pg_temp.msg('eva', 'in', 'system', 'Tem foto da frente?', '2026-12-01 09:00:00-03');
select pg_temp.passou('eva', 'Pede foto da frente', '2026-12-01 09:00:30-03');
create function pg_temp.avisos_eva(p_like text) returns bigint language sql stable as $$
  select count(*) from app.push_fila where conversa_id = pg_temp.id('eva') and chave like p_like
$$;
select app.avisos_push_varrer_espera('2026-12-01 10:05:00-03');
select is(pg_temp.avisos_eva('espera_gestao:%'), 2::bigint, 'com 1 h, o degrau da gestão avisa admin e gestor (como antes)');
select app.avisos_push_varrer_espera('2026-12-01 14:05:00-03');
select is(pg_temp.avisos_eva('espera_gestao:%:r1'), 2::bigint, 'com 5 h (1 h + 4 h), a 1ª repetição sai para os dois');
select ok((select bool_and(corpo like 'Eva ainda espera resposta, desde 01/12 às 09h00 · %')
             from app.push_fila where conversa_id = pg_temp.id('eva') and chave like '%:r1'),
          'a repetição diz desde quando');
select app.avisos_push_varrer_espera('2026-12-01 14:10:00-03');
select is(pg_temp.avisos_eva('espera_gestao:%:r1'), 2::bigint, 'na mesma rodada, não repete');
select app.avisos_push_varrer_espera('2026-12-01 14:30:00-03');
select is(pg_temp.avisos_eva('%'), 4::bigint, 'entre as rodadas, nada sai');
select app.avisos_push_varrer_espera('2026-12-02 08:05:00-03');
select is(pg_temp.avisos_eva('espera_gestao:%:r2'), 2::bigint,
          'a 2ª repetição sai no dia seguinte, no começo do expediente (a noite não conta)');
update public.app_settings set value = value - 'repetir_min' where key = 'primeira_resposta';
select app.avisos_push_varrer_espera('2026-12-02 12:05:00-03');
select is(pg_temp.avisos_eva('%:r3'), 0::bigint, 'sem a chave repetir_min, não repete (era assim até 09/12)');
update public.app_settings set value = value || '{"repetir_min": 240}'::jsonb where key = 'primeira_resposta';

-- ---------------------------------------------------------------------
-- 5. O computador, o cabeçalho e os privilégios
-- ---------------------------------------------------------------------
select is((select rodada from app.esperas_da_pessoa(pg_temp.ana(), '2026-12-01 14:05:00-03')
            where conversa_id = pg_temp.id('eva') and degrau = 'espera_gestao'), 1,
          'o computador recebe a rodada da espera');
select pg_temp.entrar();
select ok((select public.conversa_esperando_desde(pg_temp.id('anamaria'))) is not null
          and (select public.conversa_esperando_desde(pg_temp.id('beto'))) is null,
          'o cabeçalho: a Ana Maria espera, o Beto não');
select pg_temp.sair();
select ok(not has_function_privilege('anon', 'public.conversa_esperando_desde(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.passagens_respondidas_fechar()', 'execute')
          and has_function_privilege('authenticated', 'public.esperas_para_avisar()', 'execute'),
          'privilégios: anônimo não pergunta; ninguém de fora fecha tarefas; o computador lê as esperas');

select * from finish();
rollback;
