-- =====================================================================
-- pgTAP — "Não é possível" não reabre o pedido de visita (migração 20261230190000, Imova)
--
-- Prova:
--   1. o cliente falou de novo em visita com o aviso aberto; depois do "Não é possível" a
--      rodada de 1 minuto não abre outro, nem o "Para decidir" mostra;
--   2. se ele falar em visita DEPOIS, nasce pedido novo, e o antigo fica como estava;
--   3. o "Ignorar" continua igual, e quem ninguém decidiu continua aberto;
--   4. a decisão guarda o motivo e nada sai ao cliente.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 312 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(12);

insert into public.allowed_users (email, role, note) values
  ('a312@teste.local', 'admin', 'pgTAP 312'), ('b312@teste.local', 'admin', 'pgTAP 312'),
  ('g312@teste.local', 'gestor', 'pgTAP 312');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000031201'::uuid, 'a312@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000031202'::uuid, 'b312@teste.local', '{"full_name":"Beto Admin"}'),
  ('a0000000-0000-4000-8000-000000031203'::uuid, 'g312@teste.local', '{"full_name":"Gil Gestor"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031201'::uuid $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031202'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031203'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b3120000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c3120000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558492312' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ana()
  from generate_series(1, 3) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499931200', '+558492312' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ana()
  from generate_series(1, 3) n;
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

-- Os três pediram há 3 horas e falaram de novo em visita há 1 hora, com o aviso aberto.
-- 1: "Não é possível". 2: "Ignorar". 3: ninguém decide.
select pg_temp.msg(n, 'cliente', 'Podemos marcar uma visita?', now() - interval '3 hours') from generate_series(1, 3) n;
insert into public.visita_pedidos (id, conversation_id, organization_id, como_disse, criado_em)
select pg_temp.o(700 + n), pg_temp.c(n), pg_temp.o(n), 'sábado de manhã', now() - interval '3 hours' from generate_series(1, 3) n;
select pg_temp.msg(n, 'cliente', 'E aí, quando posso visitar o terreno?', now() - interval '1 hour') from generate_series(1, 3) n;
create function pg_temp.pendentes(n int) returns int language sql stable as $$
  select count(*)::int from public.visita_pedidos where conversation_id = pg_temp.c(n) and situacao = 'pendente' $$;
create function pg_temp.rodada() returns void language plpgsql as $$ begin perform app.visita_pedidos_completar(); end $$;

-- ---------- 1. não volta ----------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.visita_pedido_decidir(pg_temp.o(701), 'recusada', null, 'Ninguém disponível nesse dia') ->> 'ok', 'true', '"Não é possível"');
select is(public.visita_pedido_ignorar(pg_temp.o(702)) ->> 'ok', 'true', 'e o do cliente 2, "Ignorar"');
select pg_temp.sair();
select is((select count(*)::int from app.visita_sem_dia(pg_temp.c(1))), 0, 'o que ele disse antes da decisão não conta mais');
do $$ begin perform pg_temp.rodada(); end $$;
select is(pg_temp.pendentes(1), 0, 'a rodada de 1 minuto não abre outro');
select is(pg_temp.pendentes(2), 0, 'nem o do ignorado');
select is(pg_temp.pendentes(3), 1, 'e o que ninguém decidiu continua um só, aberto');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select ok(public.para_decidir()::text not like '%' || pg_temp.c(1) || '%', 'não aparece no "Para decidir"');
select pg_temp.sair();

-- ---------- 4. a decisão ----------
select is((select situacao || '|' || motivo || '|' || (decidido_por = pg_temp.ana()) from public.visita_pedidos where id = pg_temp.o(701)),
          'recusada|Ninguém disponível nesse dia|true', 'com o motivo e quem decidiu');
select is((select count(*)::int from public.messages where conversation_id = pg_temp.c(1) and direction = 'out'::app.msg_direction), 0, 'nada sai ao cliente');

-- ---------- 2. falou depois ----------
set local session_replication_role = replica;
update public.visita_pedidos set decidido_em = now() - interval '2 hours' where id = pg_temp.o(701);
set local session_replication_role = origin;
select is((select count(*)::int from app.visita_sem_dia(pg_temp.c(1))), 1, 'falou em visitar depois do "Não é possível": volta a contar');
do $$ begin perform pg_temp.rodada(); end $$;
select is(pg_temp.pendentes(1), 1, 'e nasce um pedido novo');
select is((select situacao from public.visita_pedidos where id = pg_temp.o(701)), 'recusada', 'sem reabrir o antigo');

select * from finish();
rollback;
