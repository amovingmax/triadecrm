-- =====================================================================
-- pgTAP — O robô parado avisa em 5 minutos
-- (migração 20261229200000, Imova)
--
-- Prova: 5 minutos sem ponto avisam os admins, uma vez; 1 hora depois, de novo; a volta
-- também; o mercado tem 60 minutos; duas máquinas do mesmo robô valem pela que bate; o
-- aviso pode ser desligado por pessoa; ninguém de fora chama.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 302 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(14);

insert into public.allowed_users (email, role, note) values
  ('a302@teste.local', 'admin', 'pgTAP 302'), ('b302@teste.local', 'admin', 'pgTAP 302'),
  ('s302@teste.local', 'sdr', 'pgTAP 302');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000030201'::uuid, 'a302@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000030202'::uuid, 'b302@teste.local', '{"full_name":"Bia Admin"}'),
  ('a0000000-0000-4000-8000-000000030203'::uuid, 's302@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030201'::uuid $$;
create function pg_temp.bia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030202'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030203'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b3020000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c3020000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558493020' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 1) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499930200', '+558493020' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
  from generate_series(1, 1) n;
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
delete from app.push_fila; delete from public.worker_heartbeats; delete from app.robo_paradas;
create function pg_temp.bate(p_worker text, p_em timestamptz, p_maquina text default 'a') returns void language sql as $$
  insert into public.worker_heartbeats (worker, instance, last_beat_at) values (p_worker, p_maquina, p_em)
  on conflict (worker, instance) do update set last_beat_at = excluded.last_beat_at $$;
create function pg_temp.textos() returns text language sql as $$
  select string_agg(corpo, ' | ' order by id) from app.push_fila where tipo = 'robo_parado' and pessoa_id = pg_temp.ari() $$;
select pg_temp.bate('wa', '2027-03-02 10:00-03'), pg_temp.bate('ai', '2027-03-02 10:00-03'), pg_temp.bate('mercado', '2027-03-02 10:00-03');
select is(app.robos_vigiar('2027-03-02 10:04-03'), 0, 'aos 4 minutos, nada');
select pg_temp.bate('ai', '2027-03-02 10:05-03');
do $$ begin perform app.robos_vigiar('2027-03-02 10:06-03'); end $$;
select is(pg_temp.textos(), 'O robô do WhatsApp parou às 10h00. As mensagens ficam na fila até ele voltar.', 'passados 5, avisa o que parou, desde quando e o que acontece');
select is((select count(*)::int from app.push_fila where tipo = 'robo_parado' and pessoa_id in (pg_temp.ari(), pg_temp.bia(), pg_temp.sol())), 2, 'os dois admins, e mais ninguém');
select is(app.robos_vigiar('2027-03-02 10:07-03'), 0, 'não repete a cada minuto');
select pg_temp.bate('ai', '2027-03-02 11:06-03'), pg_temp.bate('mercado', '2027-03-02 11:00-03');
do $$ begin perform app.robos_vigiar('2027-03-02 11:07-03'); end $$;
select is(pg_temp.textos(), 'O robô do WhatsApp parou às 10h00. As mensagens ficam na fila até ele voltar. | O robô do WhatsApp continua fora do ar desde 10h00. As mensagens ficam na fila até ele voltar.', 'uma hora depois, de novo');
select is(app.robos_vigiar('2027-03-02 11:08-03'), 0, 'e só mais uma vez');
select pg_temp.bate('wa', '2027-03-02 11:20-03', 'b'), pg_temp.bate('ai', '2027-03-02 11:20-03');
do $$ begin perform app.robos_vigiar('2027-03-02 11:20:30-03'); end $$;
select ok(pg_temp.textos() like '% | O robô do WhatsApp voltou, depois de 80 minutos.', 'voltou (noutra máquina): avisa');
select is(app.robos_vigiar('2027-03-02 11:21-03'), 0, 'uma vez');
select is((select count(*)::int from app.robo_paradas where voltou_em is not null), 1, 'a parada fica guardada');
select is(app.robos_vigiar('2027-03-02 11:24-03'), 0, 'a coleta do mercado, há 24 minutos, ainda não conta');
do $$ begin delete from app.push_fila; perform pg_temp.bate('wa', '2027-03-02 12:05-03'); perform app.robos_vigiar('2027-03-02 12:06-03'); end $$;
select is(pg_temp.textos(), 'A IA parou às 11h20. Os clientes ficam sem resposta automática: responda pelo CRM. | A coleta do mercado parou às 11h00. Os clientes não são afetados.', 'cada robô com o seu limite e o seu recado');
select ok(exists (select 1 from app.avisos_catalogo() where tipo = 'robo_parado'), 'cada um pode desligar o aviso');
update public.app_settings set value = '{}' where key = 'robos.vigia';
select is(app.robos_vigiar('2027-03-02 18:00-03'), 0, 'sem a chave, não vigia');
select ok(not has_function_privilege('authenticated', 'app.robos_vigiar(timestamptz)', 'execute') and not has_table_privilege('authenticated', 'app.robo_paradas', 'select'), 'só o banco');

select * from finish();
rollback;
