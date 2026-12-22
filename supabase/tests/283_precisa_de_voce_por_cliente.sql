-- =====================================================================
-- pgTAP — "Precisa de você": uma linha por cliente, a janela que fecha antes sobe
-- (migração 20261222160000, Imova)
--
-- Prova: quem espera com a janela fechando em 4 h vem primeiro; o resto segue do mais
-- antigo ao mais novo; o cliente com espera e tarefas ocupa uma linha só, com a conta
-- das outras; o total conta clientes; tarefas de clientes diferentes não se juntam.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 283 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(9);

insert into public.allowed_users (email, role, note) values ('a283@teste.local', 'admin', 'pgTAP 283');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028301'::uuid, 'a283@teste.local', '{"full_name":"Ana Admin"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028301'::uuid $$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2830000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2830000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', (array['Antiga', 'Urgente', 'Nova', 'Sotarefa'])[n], '+558490028300' || n,
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ana()
  from generate_series(1, 4) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+5584999928300', '+558490028300' || n, pg_temp.o(n),
       (array['Antiga', 'Urgente', 'Nova', 'Sotarefa'])[n], pg_temp.ana()
  from generate_series(1, 4) n;

set local session_replication_role = replica;
-- O que já existe no banco sai da conta: outras conversas e tarefas não entram no teste.
update public.conversations set last_inbound_at = null where id not in (select pg_temp.c(n) from generate_series(1, 4) n);
-- Antiga: escreveu há 3 dias (janela fechada). Urgente: há 22 h (fecha em 2 h). Nova: há 1 h.
update public.conversations c
   set last_inbound_at = now() - h.ha, last_message_at = now() - h.ha, window_expires_at = now() - h.ha + interval '24 hours'
  from (values (1, interval '3 days'), (2, interval '22 hours'), (3, interval '1 hour')) h(n, ha)
 where c.id = pg_temp.c(h.n);
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
select pg_temp.c(h.n), 'in', 'text', 'received', 'Qual o valor do terreno?', 'system', now() - h.ha
  from (values (1, interval '3 days'), (2, interval '22 hours'), (3, interval '1 hour')) h(n, ha);
insert into public.tasks (title, kind, status, due_at, assignee_id, organization_id, created_by, origin, created_at) values
  ('Mandar a planta', 'follow_up', 'todo', now() - interval '5 days', pg_temp.ana(), pg_temp.o(3), pg_temp.ana(), 'manual', now() - interval '6 days'),
  ('Ligar para a Nova', 'call', 'todo', now() - interval '4 days', pg_temp.ana(), pg_temp.o(3), pg_temp.ana(), 'manual', now() - interval '6 days'),
  ('Ligar para quem só tem tarefa', 'call', 'todo', now() - interval '2 days', pg_temp.ana(), pg_temp.o(4), pg_temp.ana(), 'manual', now() - interval '6 days'),
  ('Mandar proposta', 'follow_up', 'todo', now() - interval '1 day', pg_temp.ana(), pg_temp.o(4), pg_temp.ana(), 'manual', now() - interval '6 days'),
  ('Comprar café', 'other', 'todo', now() - interval '1 day', pg_temp.ana(), null, pg_temp.ana(), 'manual', now() - interval '6 days'),
  ('Trocar a placa', 'other', 'todo', now() - interval '3 hours', pg_temp.ana(), null, pg_temp.ana(), 'manual', now() - interval '6 days');
set local session_replication_role = origin;

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.ana(), 'role', 'authenticated',
         'app_metadata', json_build_object('app_role', 'admin'))::text, true) into temp entrou;
create temp table p283 as select public.meu_dia_painel('hoje') -> 'precisa' as p;
create function pg_temp.i(n int) returns jsonb language sql as $$ select p -> 'itens' -> n from p283 $$;

select is((select (p ->> 'total')::int from p283), 6, 'o total conta clientes (4) e tarefas sem cliente (2), não linhas repetidas');
select is(pg_temp.i(0) ->> 'titulo', 'Urgente', 'a janela que fecha em 2 h vem primeiro');
select is(pg_temp.i(1) ->> 'titulo', 'Antiga', 'depois, quem espera há mais tempo');
select is(pg_temp.i(2) ->> 'titulo', 'Nova', 'a de 1 hora atrás, com a janela longe de fechar, espera a vez dela');
select is((pg_temp.i(2) ->> 'outros')::int, 2, 'com as duas tarefas dela na mesma linha');
select ok((pg_temp.i(0) ->> 'janela_ate')::timestamptz between now() + interval '119 minutes' and now() + interval '121 minutes',
          'a linha diz até quando dá para responder');
select is(pg_temp.i(1) ->> 'janela_ate', null, 'e nada diz quando a janela já fechou');
select is(pg_temp.i(3) ->> 'titulo', 'Ligar para quem só tem tarefa', 'quem só tem tarefa vencida vem depois, pela mais antiga');
select is((pg_temp.i(3) ->> 'outros')::int, 1, 'também numa linha só');

select * from finish();
rollback;
