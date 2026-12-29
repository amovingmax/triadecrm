-- =====================================================================
-- pgTAP — A lista de terrenos baratos fica guardada, sem avisar
-- (migração 20261229210000, Imova)
--
-- Prova: desligada, ela não entra no Para decidir, não toca o celular, sai da lista de
-- avisos e o que a coleta acha fica marcado; as oportunidades continuam abertas para a
-- aba; religada, tudo volta, sem despejar o que já estava lá.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 303 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(10);

insert into public.allowed_users (email, role, note) values
  ('a303@teste.local', 'admin', 'pgTAP 303'), ('b303@teste.local', 'admin', 'pgTAP 303'),
  ('s303@teste.local', 'sdr', 'pgTAP 303');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000030301'::uuid, 'a303@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000030302'::uuid, 'b303@teste.local', '{"full_name":"Bia Admin"}'),
  ('a0000000-0000-4000-8000-000000030303'::uuid, 's303@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030301'::uuid $$;
create function pg_temp.bia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030302'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030303'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b3030000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c3030000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558493030' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 1) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499930300', '+558493030' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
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
delete from app.push_fila;
set local session_replication_role = replica;
update public.mercado_oportunidades set situacao = 'nao_serve' where situacao = 'aberta';
insert into public.mercado_anuncios (id, fonte, id_externo, url, tipo, primeira_coleta_id, ultima_coleta_id, preco)
values (pg_temp.o(1), 'olx', 't303', 'https://exemplo.invalid/t303', 'terreno', 1, 1, 90000);
insert into public.mercado_oportunidades (id, anuncio_id, preco, area_ref, m2, n_parecidos, mediana_parecidos, razao, situacao, enfileirado_em)
values (pg_temp.o(2), pg_temp.o(1), 90000, 300, 300, 5, 700, 0.43, 'aberta', now());
set local session_replication_role = origin;
-- A prova da "melhor" não é o assunto daqui.
create or replace function app.oportunidade_prova(p_anuncio uuid) returns jsonb language sql stable set search_path = '' as $$
  select '{"n": 5, "mediana": 700, "razao": 0.43, "iguais": 1, "melhor": true}'::jsonb $$;
create function pg_temp.no_para_decidir() returns int language plpgsql as $$
declare v int;
begin
  perform pg_temp.entrar(pg_temp.ari(), 'admin');
  select coalesce(sum((g ->> 'n')::int), 0) into v from jsonb_array_elements(public.para_decidir() -> 'grupos') g where g ->> 'tipo' = 'oportunidades';
  perform pg_temp.sair();
  return v;
end $$;
select ok(not app.oportunidades_avisam(), 'nasce desligada');
select is(pg_temp.no_para_decidir(), 0, 'fora do Para decidir');
select is(app.oportunidades_avisar(), 0, 'sem aviso');
select is((select count(*)::int from app.push_fila), 0, 'nada na fila do celular');
select is((select situacao || ' ' || (avisado_em is not null) from public.mercado_oportunidades where id = pg_temp.o(2)), 'aberta true', 'continua aberta na aba, marcada como avisada');
select ok(not exists (select 1 from app.avisos_catalogo() where tipo = 'oportunidade'), 'e sai da lista de avisos de cada um');
update public.app_settings set value = '{"ligado": true}' where key = 'oportunidades.aviso';
select is(pg_temp.no_para_decidir(), 1, 'religada, volta ao Para decidir');
select is(app.oportunidades_avisar(), 0, 'sem despejar o que já estava lá');
select ok(exists (select 1 from app.avisos_catalogo() where tipo = 'oportunidade'), 'e volta à lista de avisos');
select ok(not has_function_privilege('authenticated', 'app.oportunidades_avisam()', 'execute'), 'só o banco pergunta');

select * from finish();
rollback;
