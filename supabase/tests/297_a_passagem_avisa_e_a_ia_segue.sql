-- =====================================================================
-- pgTAP — A passagem avisa a equipe, cobra, e a IA segue atendendo
-- (migração 20261229150000, Imova)
-- 
-- Prova:
--   1. depois de passar, a IA continua atendendo; quem a parou pelo ícone, quem pediu
--      uma pessoa e o orçamento acabado continuam calando; sem a chave, como antes;
--   2. o aviso na hora vai para todos os admins, com o motivo, um só a cada 30 minutos
--      por conversa, e não vai no pedido de visita, que tem o dele;
--   3. a cobrança: aos 30 minutos de expediente, uma vez, e some com a resposta de
--      verdade da equipe (o "Boa tarde!" não conta);
--   4. a IA falar de outra coisa não paga a passagem;
--   5. uma tarefa por cliente, sem levar a de quem tem o nome parecido;
--   6. a retomada não chama quem espera a equipe; ninguém de fora chama as funções.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 297 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(23);

insert into public.allowed_users (email, role, note) values
  ('a297@teste.local', 'admin', 'pgTAP 297'), ('b297@teste.local', 'admin', 'pgTAP 297'),
  ('s297@teste.local', 'sdr', 'pgTAP 297');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029701'::uuid, 'a297@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000029702'::uuid, 'b297@teste.local', '{"full_name":"Bia Admin"}'),
  ('a0000000-0000-4000-8000-000000029703'::uuid, 's297@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029701'::uuid $$;
create function pg_temp.bia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029702'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029703'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2970000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2970000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558492970' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 6) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499929700', '+558492970' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
  from generate_series(1, 6) n;
-- Uma mensagem já no passado, sem passar pelas portas do CRM.
create function pg_temp.msg(n int, p_autor text, p_texto text, p_em timestamptz) returns uuid language plpgsql as $$
declare v uuid; v_in boolean := p_autor = 'cliente'; v_role text := current_setting('session_replication_role');
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin, sent_by, created_at, sent_at)
  values (pg_temp.c(n), pg_temp.o(n), case when v_in then 'in' else 'out' end::app.msg_direction, 'text',
          case when v_in then 'received' else 'sent' end::app.msg_status, p_texto,
          case when v_in then 'system' else p_autor end, 'crm', case when p_autor = 'human' then pg_temp.ari() end,
          p_em, case when not v_in then p_em end)
  returning id into v;
  update public.conversations c
     set last_message_at = greatest(coalesce(c.last_message_at, p_em), p_em),
         last_inbound_at = case when v_in then greatest(coalesce(c.last_inbound_at, p_em), p_em) else c.last_inbound_at end,
         window_expires_at = case when v_in then greatest(coalesce(c.last_inbound_at, p_em), p_em) + interval '24 hours' else c.window_expires_at end
   where c.id = pg_temp.c(n);
  if v_role <> 'replica' then set local session_replication_role = origin; end if;
  return v;
end $$;
delete from public.ia_respostas;
delete from app.push_fila;
delete from public.holidays where date between '2026-11-25' and '2026-12-20';
update public.app_settings set value = value || '{"ligada": true, "modo": "clientes", "segue_apos_passar": true, "segue_desde": "2026-12-01T00:00:00-03:00"}'
 where key = 'ia.atendente';
create function pg_temp.passou(n int, p_motivo text, p_em timestamptz) returns uuid language plpgsql as $$
declare v uuid; v_m uuid;
begin
  v_m := pg_temp.msg(n, 'bot_ai', 'Vou passar para a equipe.', p_em);
  set local session_replication_role = replica;
  insert into public.ia_respostas (conversation_id, message_id, corpo, acao, detalhes, criada_em)
  values (pg_temp.c(n), v_m, 'Vou passar para a equipe.', 'passou_para_pessoa', jsonb_build_object('motivo', p_motivo), p_em) returning id into v;
  insert into public.ia_atendimento (conversation_id, estado, motivo, mudou_em) values (pg_temp.c(n), 'parada', p_motivo, p_em)
  on conflict (conversation_id) do update set estado = 'parada', motivo = excluded.motivo, mudou_em = excluded.mudou_em, mudou_por = null;
  set local session_replication_role = origin;
  return v;
end $$;
create function pg_temp.avisos(p_prefixo text, n int) returns int language sql as $$
  select count(*)::int from app.push_fila where chave like p_prefixo || ':%' and conversa_id = pg_temp.c(n) $$;

-- Uma quarta-feira útil, 09/12/2026.
-- ---------- 1. a IA segue ----------
select pg_temp.msg(1, 'cliente', 'Quero comprar os 6 lotes', '2026-12-09 10:00-03');
select pg_temp.passou(1, 'quer comprar os 6 lotes à vista', '2026-12-09 10:01-03');
select ok(app.ia_atende(pg_temp.c(1)), 'depois de passar, a IA continua atendendo');
select pg_temp.msg(2, 'cliente', 'Quero falar com um corretor', '2026-12-09 10:00-03');
select pg_temp.passou(2, 'O cliente pediu para falar com um corretor', '2026-12-09 10:01-03');
update public.ia_atendimento set mudou_em = now() where conversation_id = pg_temp.c(2);
select ok(not app.ia_atende(pg_temp.c(2)), 'quem pediu uma pessoa não é respondido por ela');
select ok(app.ia_passagem_cala('O orçamento de IA do mês acabou') and not app.ia_passagem_cala('quer desconto') and not app.ia_passagem_cala(null),
          'nem com o orçamento de IA acabado; desconto não cala');
update public.ia_atendimento set mudou_por = pg_temp.ari() where conversation_id = pg_temp.c(1);
select ok(not app.ia_atende(pg_temp.c(1)), 'parada pelo ícone continua parada');
update public.ia_atendimento set mudou_por = null, mudou_em = now() where conversation_id = pg_temp.c(1);
update public.app_settings set value = value - 'segue_apos_passar' where key = 'ia.atendente';
select ok(not app.ia_atende(pg_temp.c(1)), 'sem a chave, ela cala, como antes');
update public.app_settings set value = value || '{"segue_apos_passar": true}' where key = 'ia.atendente';

-- ---------- 2. o aviso na hora ----------
select is(app.avisos_push_varrer_passagens('2026-12-09 10:01:30-03') >= 4, true, 'os dois admins recebem os dois avisos');
select is((select count(*)::int from app.push_fila where conversa_id = pg_temp.c(1) and pessoa_id in (pg_temp.ari(), pg_temp.bia())), 2, 'um para cada admin');
select is((select count(*)::int from app.push_fila where pessoa_id = pg_temp.sol()), 0, 'quem só vende não recebe');
select is((select corpo from app.push_fila where conversa_id = pg_temp.c(1) and pessoa_id = pg_temp.ari()),
          'Precisa de você · Cliente1 Teste: quer comprar os 6 lotes à vista', 'diz quem é e o que ele quer');
select is(app.avisos_push_varrer_passagens('2026-12-09 10:01:40-03'), 0, 'a rodada seguinte não repete');
select pg_temp.passou(1, 'quer saber da escritura', '2026-12-09 10:12-03');
update app.push_fila set criado_em = '2026-12-09 10:01:30-03';
select is(app.avisos_push_varrer_passagens('2026-12-09 10:12:30-03'), 0, 'outra passagem em 11 minutos não toca de novo');
select pg_temp.msg(3, 'cliente', 'Posso visitar?', '2026-12-09 10:00-03');
select pg_temp.passou(3, 'visita: TE0007', '2026-12-09 10:12-03');
select is(app.avisos_push_varrer_passagens('2026-12-09 10:12:30-03'), 0, 'o pedido de visita tem o aviso dele');

-- ---------- 3. a cobrança ----------
select is((select round(d.minutos)::int from app.passagens_devidas('2026-12-09 10:21-03') d where d.conversation_id = pg_temp.c(1)), 20, 'vinte minutos de expediente desde a primeira');
do $$ begin perform app.avisos_push_varrer_passagens('2026-12-09 10:30-03'); end $$;
select is(pg_temp.avisos('passagem_cobranca', 1), 0, 'antes dos 30, não cobra');
do $$ begin perform app.avisos_push_varrer_passagens('2026-12-09 10:32-03'); perform app.avisos_push_varrer_passagens('2026-12-09 12:00-03'); end $$;
select is(pg_temp.avisos('passagem_cobranca', 1), 2, 'aos 30, cobra os dois admins, uma vez só');
select pg_temp.msg(4, 'cliente', 'Faz por menos?', '2026-12-09 14:00-03');
select pg_temp.passou(4, 'quer desconto', '2026-12-09 14:01-03');
select pg_temp.msg(4, 'human', 'Boa tarde!', '2026-12-09 14:05-03');
select ok(exists (select 1 from app.passagens_devidas('2026-12-09 14:40-03') d where d.conversation_id = pg_temp.c(4)), 'o "Boa tarde!" não é resposta');

-- ---------- 4. a IA falar de outra coisa não paga ----------
select pg_temp.msg(4, 'bot_ai', 'O condomínio é R$ 188 por mês.', '2026-12-09 14:20-03');
select ok(exists (select 1 from app.passagens_devidas('2026-12-09 14:40-03') d where d.conversation_id = pg_temp.c(4)), 'nem a IA responder outra coisa');
select pg_temp.msg(4, 'human', 'Consigo R$ 5.000 a menos à vista.', '2026-12-09 14:30-03');
select ok(not exists (select 1 from app.passagens_devidas('2026-12-09 14:40-03') d where d.conversation_id = pg_temp.c(4)), 'a resposta da equipe encerra');

-- ---------- 5. uma tarefa por cliente ----------
update public.organizations set name = 'Ana' where id = pg_temp.o(5);
update public.organizations set name = 'Ana Paula' where id = pg_temp.o(6);
do $$ begin
  perform app.ia_atendente_entregar(pg_temp.c(6), 'quer desconto');
  perform app.ia_atendente_entregar(pg_temp.c(5), 'quer desconto');
  perform app.ia_atendente_entregar(pg_temp.c(5), 'quer a escritura');
end $$;
select is((select string_agg(title, ' | ' order by title) from public.tasks where organization_id = pg_temp.o(5) and status in ('todo', 'doing')),
          'A IA passou o cliente para você: Ana — quer a escritura', 'fica só a mais nova');
select is((select count(*)::int from public.tasks where organization_id = pg_temp.o(6) and status in ('todo', 'doing')), 1, 'e a de outra pessoa não some');

-- ---------- 6. a retomada e os privilégios ----------
select pg_temp.msg(3, 'human', 'Pode ser quinta às 10h.', now() - interval '30 hours');
select pg_temp.msg(5, 'cliente', 'Aceita proposta?', now() - interval '20 hours');
select pg_temp.passou(5, 'quer desconto', now() - interval '20 hours' + interval '1 minute');
insert into public.app_settings (key, value, description) values ('ia.retomada', '{"ligada": true, "ligada_em": "2026-01-01T00:00:00-03:00"}', 'pgTAP 297')
on conflict (key) do update set value = excluded.value;
select is(app.ia_retomada_impedimento(pg_temp.c(5)), 'esperando_a_equipe', 'quem espera a equipe não é chamado de volta');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('ia_passagem_cala', 'passagens_devidas', 'avisos_push_varrer_passagens')
            and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'só o banco chama');
select ok(exists (select 1 from app.avisos_catalogo() where tipo = 'passagem'), 'e cada um pode desligar o aviso');

select * from finish();
rollback;
