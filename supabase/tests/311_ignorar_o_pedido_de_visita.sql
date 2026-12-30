-- =====================================================================
-- pgTAP — "Ignorar" no aviso de pedido de visita (migração 20261230180000, Imova)
--
-- Prova:
--   1. só admin ignora; pedido que não existe;
--   2. o pedido some da lista de todos os admins, com quem ignorou e quando;
--   3. nada mais acontece: nenhuma mensagem ao cliente, nada na Agenda, a IA como estava,
--      nenhum push nem cobrança do pedido ignorado;
--   4. o primeiro admin vale;
--   5. o ignorado não volta sozinho, nem quando o cliente falou de novo em visita com o
--      aviso ainda aberto; se ele falar DEPOIS do "Ignorar", nasce pedido novo;
--   6. o retorno prometido deixa de ser cobrado, como 'dispensada';
--   7. ignorar não solta a retomada (a IA não escreve sozinha por causa disso) nem a
--      conclusão automática do Corretor; as duas voltam ao normal se o cliente escrever;
--   8. só quem entrou executa a função.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 311 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(31);

insert into public.allowed_users (email, role, note) values
  ('a311@teste.local', 'admin', 'pgTAP 311'), ('b311@teste.local', 'admin', 'pgTAP 311'),
  ('g311@teste.local', 'gestor', 'pgTAP 311');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000031101'::uuid, 'a311@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000031102'::uuid, 'b311@teste.local', '{"full_name":"Beto Admin"}'),
  ('a0000000-0000-4000-8000-000000031103'::uuid, 'g311@teste.local', '{"full_name":"Gil Gestor"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031101'::uuid $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031102'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031103'::uuid $$;
create function pg_temp.entrar(p_quem uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_quem, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b3110000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c3110000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558492311' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ana()
  from generate_series(1, 4) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499931100', '+558492311' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ana()
  from generate_series(1, 4) n;
-- Uma mensagem já no passado, sem passar pelas portas do CRM.
create function pg_temp.msg(n int, p_autor text, p_texto text, p_em timestamptz) returns uuid language plpgsql as $$
declare v uuid; v_in boolean := p_autor = 'cliente'; v_role text := current_setting('session_replication_role');
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin, created_at, sent_at)
  values (pg_temp.c(n), pg_temp.o(n), case when v_in then 'in' else 'out' end::app.msg_direction, 'text',
          case when v_in then 'received' else 'sent' end::app.msg_status, p_texto,
          case when v_in then 'system' else p_autor end, 'crm', p_em, case when not v_in then p_em end)
  returning id into v;
  update public.conversations c
     set last_message_at = greatest(coalesce(c.last_message_at, p_em), p_em),
         last_inbound_at = case when v_in then greatest(coalesce(c.last_inbound_at, p_em), p_em) else c.last_inbound_at end,
         window_expires_at = case when v_in then greatest(coalesce(c.last_inbound_at, p_em), p_em) + interval '24 hours' else c.window_expires_at end
   where c.id = pg_temp.c(n);
  if v_role <> 'replica' then set local session_replication_role = origin; end if;
  return v;
end $$;
delete from app.push_fila;

-- 1: pediu, o pedido nasceu há 3 horas, e ele falou de novo em visita há 1 hora, com o
--    aviso ainda aberto. 2: o de comparação, que ninguém ignora.
-- 3: a IA tinha prometido um retorno. O 2 e o 3 nasceram agora: o push do pedido novo sai a
--    qualquer hora, e o do parado só no expediente.
select pg_temp.msg(n, 'cliente', 'Podemos marcar uma visita?', now() - interval '3 hours') from generate_series(1, 3) n;
insert into public.visita_pedidos (id, conversation_id, organization_id, como_disse, criado_em, ai_run_id)
select pg_temp.o(700 + n), pg_temp.c(n), pg_temp.o(n), 'amanhã depois das 16h', case n when 1 then now() - interval '3 hours' else now() end, 311000 + n
  from generate_series(1, 3) n;
select pg_temp.msg(n, 'cliente', 'E aí, quando posso visitar o terreno?', now() - interval '1 hour') from generate_series(1, 2) n;
insert into public.ai_runs (id, purpose, model, prompt_version) values (311003, 'draft_reply', 'claude-haiku-5-5', 'atendente-imova@v21');
insert into public.ia_respostas (conversation_id, message_id, acao, corpo, criada_em, ai_run_id, prompt_version)
select pg_temp.c(3), pg_temp.msg(3, 'bot_ai', 'Vou verificar com a equipe e te retorno.', now() - interval '3 hours'),
       'respondeu', 'Vou verificar com a equipe e te retorno.', now() - interval '3 hours', 311003, 'atendente-imova@v21';

create function pg_temp.p(n int) returns public.visita_pedidos language sql stable as $$
  select * from public.visita_pedidos where id = pg_temp.o(700 + n) $$;
create function pg_temp.pendentes(n int) returns int language sql stable as $$
  select count(*)::int from public.visita_pedidos where conversation_id = pg_temp.c(n) and situacao = 'pendente' $$;
create temp table antes as
select (select count(*) from public.messages where direction = 'out'::app.msg_direction) as saidas,
       (select count(*) from public.tasks) as tarefas,
       app.ia_atende(pg_temp.c(1)) as ia;

select is((select count(*)::int from app.retornos_da_ia(now() - interval '1 day', now(), pg_temp.c(3)) where pago_em is null), 1,
          'antes: o retorno prometido ao cliente 3 está em aberto');

-- ---------- 1. quem ignora ----------
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.visita_pedido_ignorar(pg_temp.o(701)) ->> 'motivo', 'sem_permissao', 'o gestor não ignora');
select pg_temp.sair();
select is((pg_temp.p(1)).situacao, 'pendente', 'e o pedido continua aberto');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.visita_pedido_ignorar(gen_random_uuid()) ->> 'motivo', 'nao_existe', 'pedido que não existe');

-- ---------- 2. o aviso some ----------
select is(public.visita_pedido_ignorar(pg_temp.o(701)), '{"ok": true}'::jsonb, 'o admin ignora');
select is(public.visita_pedido_ignorar(pg_temp.o(703)), '{"ok": true}'::jsonb, 'e o do cliente 3 também');
select pg_temp.sair();
select is((select (x).situacao || '|' || ((x).decidido_por = pg_temp.ana()) || '|' || ((x).decidido_em is not null) from (select pg_temp.p(1) as x) y),
          'ignorada|true|true', 'fica ignorado, com quem e quando');
select ok((select (x).task_id is null and (x).mensagem_id is null and (x).marcada_para is null from (select pg_temp.p(1) as x) y),
          'sem visita, sem mensagem, sem horário');
select pg_temp.entrar(pg_temp.beto(), 'admin');
select is((select string_agg(x ->> 'id', ',') from jsonb_array_elements(public.visita_pedidos_abertos()) x),
          pg_temp.o(702)::text, 'para o outro admin também some, e o que ninguém ignorou fica');

-- ---------- 4. o primeiro vale ----------
select is(public.visita_pedido_ignorar(pg_temp.o(701)) - 'ok', '{"motivo": "ja_decidido", "situacao": "ignorada", "por": "Ana Admin"}'::jsonb,
          'ignorar de novo: já decidido, e por quem');
select is(public.visita_pedido_decidir(pg_temp.o(701), 'recusada', null, null) ->> 'motivo', 'ja_decidido', 'decidir depois de ignorado: já decidido');
select pg_temp.sair();

-- ---------- 3. nada mais acontece ----------
select is((select count(*) from public.messages where direction = 'out'::app.msg_direction), (select saidas from antes), 'nenhuma mensagem ao cliente');
select is((select count(*) from public.tasks), (select tarefas from antes), 'nada na Agenda');
select is(app.ia_atende(pg_temp.c(1)), (select ia from antes), 'a IA fica como estava');
do $$ begin perform app.avisos_push_varrer_visitas(); end $$;
select is((select count(*)::int from app.push_fila where tipo = 'visita_pedida' and conversa_id in (pg_temp.c(1), pg_temp.c(3))), 0,
          'nem push nem cobrança do ignorado');
select ok((select count(*) > 0 from app.push_fila where tipo = 'visita_pedida' and conversa_id = pg_temp.c(2)), 'e o aberto continua avisando');

-- ---------- 5. não volta sozinho ----------
select is((select count(*)::int from app.visita_sem_dia(pg_temp.c(1))), 0, 'o que ele disse antes do "Ignorar" não conta mais');
do $$ begin perform app.visita_pedidos_completar(); end $$;
select is(pg_temp.pendentes(1), 0, 'a rodada de 1 minuto não abre outro, mesmo ele tendo falado de novo com o aviso aberto');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select ok(public.para_decidir()::text not like '%' || pg_temp.c(1) || '%', 'nem aparece no "Para decidir"');
select pg_temp.sair();
-- Ignorado ontem; hoje ele falou em visita de novo.
set local session_replication_role = replica;
update public.visita_pedidos set decidido_em = now() - interval '2 hours' where id = pg_temp.o(701);
set local session_replication_role = origin;
select is((select count(*)::int from app.visita_sem_dia(pg_temp.c(1))), 1, 'falou em visitar depois do "Ignorar": volta a contar');
do $$ begin perform app.visita_pedidos_completar(); end $$;
select is(pg_temp.pendentes(1), 1, 'e nasce um pedido novo');
select is((pg_temp.p(1)).situacao, 'ignorada', 'sem reabrir o antigo');

-- ---------- 6. o retorno prometido ----------
select is((select string_agg(distinct como, ',') from app.retornos_da_ia(now() - interval '1 day', now() + interval '1 second', pg_temp.c(3))), 'dispensada',
          'o retorno que a IA prometeu fecha como dispensado, não como visita respondida');

-- ---------- 7. ignorar não solta nenhuma automação ----------
insert into public.app_settings (key, value, description) values
  ('ia.atendente', '{"ligada": true, "modo": "clientes"}', 'pgTAP 311'),
  ('ia.retomada', '{"ligada": true, "ligada_em": "2026-01-01T00:00:00-03:00"}', 'pgTAP 311')
on conflict (key) do update set value = public.app_settings.value || excluded.value;
select pg_temp.msg(4, 'cliente', 'Qual o tamanho do terreno?', now() - interval '5 hours');
create temp table fala4 as select pg_temp.msg(4, 'bot_ai', 'São 450 metros quadrados.', now() - interval '4 hours 50 minutes') as id;
insert into public.ia_respostas (conversation_id, message_id, acao, corpo, criada_em, prompt_version)
select pg_temp.c(4), id, 'respondeu', 'São 450 metros quadrados.', now() - interval '4 hours 50 minutes', 'atendente-imova@v21' from fala4;
select is(app.ia_retomada_impedimento(pg_temp.c(4)), null, 'sem pedido, a IA poderia retomar esta conversa');
insert into public.visita_pedidos (id, conversation_id, organization_id, como_disse) values (pg_temp.o(704), pg_temp.c(4), pg_temp.o(4), 'sábado');
select is(app.ia_retomada_impedimento(pg_temp.c(4)) || '|' || app.corretor_trava(pg_temp.c(4), (select id from fala4)),
          'esperando_visita|pedido_de_visita', 'com o pedido aberto, a retomada e o Corretor esperam');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.visita_pedido_ignorar(pg_temp.o(704)), '{"ok": true}'::jsonb, 'o admin ignora');
select pg_temp.sair();
select is(app.ia_retomada_impedimento(pg_temp.c(4)) || '|' || app.corretor_trava(pg_temp.c(4), (select id from fala4)),
          'esperando_visita|pedido_de_visita', 'ignorado, os dois continuam esperando: nada muda');
-- O cliente escreveu depois do "Ignorar": a conversa segue o caminho de sempre.
set local session_replication_role = replica;
update public.visita_pedidos set decidido_em = now() - interval '6 hours', criado_em = now() - interval '7 hours' where id = pg_temp.o(704);
set local session_replication_role = origin;
select is(app.ia_retomada_impedimento(pg_temp.c(4)), null, 'se ele escrever depois, a retomada volta ao normal');
select isnt(app.corretor_trava(pg_temp.c(4), (select id from fala4)), 'pedido_de_visita', 'e o Corretor também');

-- ---------- 8. privilégios ----------
select ok(not has_function_privilege('anon', 'public.visita_pedido_ignorar(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.visita_pedido_ignorar(uuid)', 'execute'), 'só quem entrou executa');
select throws_ok($$ insert into public.visita_pedidos (conversation_id, situacao) values (pg_temp.c(4), 'qualquer') $$, '23514', null,
                 'a situação continua conferida');

select * from finish();
rollback;
