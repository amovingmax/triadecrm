-- =====================================================================
-- pgTAP — A retomada grátis sai de segunda a sábado, das 8h às 20h
-- (migração 20261229180000, Imova)
--
-- Prova, com datas fixas (semana de terça, 01/12/2026):
--   1. de 20 a 23 horas depois, como antes, agora com o sábado inteiro e até as 20h;
--   2. quando isso cai no domingo, no feriado ou de madrugada, sai no último horário
--      permitido antes, com 4 horas da resposta da IA; sem isso, não sai;
--   3. vale para frio, morno e quem não está no Funil;
--   4. a rodada põe na fila na hora do plano, uma vez;
--   5. o texto sai fora do horário dos modelos, e não sai no domingo.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 300 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(17);

insert into public.allowed_users (email, role, note) values
  ('a300@teste.local', 'admin', 'pgTAP 300'), ('b300@teste.local', 'admin', 'pgTAP 300'),
  ('s300@teste.local', 'sdr', 'pgTAP 300');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000030001'::uuid, 'a300@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000030002'::uuid, 'b300@teste.local', '{"full_name":"Bia Admin"}'),
  ('a0000000-0000-4000-8000-000000030003'::uuid, 's300@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030001'::uuid $$;
create function pg_temp.bia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030002'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030003'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b3000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c3000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558493000' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 9) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499930000', '+558493000' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
  from generate_series(1, 9) n;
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
delete from public.holidays where date between '2026-11-25' and '2026-12-20';
insert into public.holidays (date, name) values ('2026-12-09', 'pgTAP 300');
delete from public.channel_windows where channel = 'whatsapp'::app.channel;
insert into public.channel_windows (channel, dow, de, ate, requires_reply, "position")
select 'whatsapp'::app.channel, d, 8, 19, false, 1 from generate_series(1, 5) d
union all select 'whatsapp'::app.channel, 6, 10, 12, true, 1;
update public.app_settings set value = value || '{"ligada": true, "modo": "clientes"}' where key = 'ia.atendente';
insert into public.app_settings (key, value, description) values ('ia.retomada', '{"ligada": true, "ligada_em": "2026-01-01T00:00:00-03:00"}', 'pgTAP 300')
on conflict (key) do update set value = excluded.value;
-- O cliente escreve em `p_em`; a IA responde um minuto depois, e ele some.
create function pg_temp.sumiu(n int, p_em timestamptz) returns void language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.msg(n, 'cliente', 'Oi, tem terreno em Pipa?', p_em);
  v := pg_temp.msg(n, 'bot_ai', 'Temos! Qual tamanho te atende?', p_em + interval '1 minute');
  set local session_replication_role = replica;
  insert into public.ia_respostas (conversation_id, message_id, corpo, acao, criada_em) values (pg_temp.c(n), v, 'Temos!', 'respondeu', p_em + interval '1 minute');
  set local session_replication_role = origin;
end $$;
create function pg_temp.p(n int, p_agora timestamptz) returns text language sql as $$
  select concat_ws(' ', x.p ->> 'situacao', to_char((x.p ->> 'quando')::timestamptz at time zone 'America/Fortaleza', 'DD/MM HH24:MI'),
                   (select string_agg(y ->> 'motivo', ',') from jsonb_array_elements(x.p -> 'pular') y))
    from (select app.ia_retomada_plano(pg_temp.c(n), p_agora) as p) x $$;

-- ---------- 1. a hora de sempre, com mais espaço ----------
select pg_temp.sumiu(1, '2026-12-01 15:00-03');
select is(pg_temp.p(1, '2026-12-01 16:00-03'), 'aguardando 02/12 11:01', 'terça às 15h: quarta às 11h01, como antes');
select pg_temp.sumiu(2, '2026-12-01 23:30-03');
select is(pg_temp.p(2, '2026-12-02 09:00-03'), 'aguardando 02/12 19:31', 'terça às 23h30: quarta às 19h31 (antes, nunca)');
select pg_temp.sumiu(3, '2026-12-04 18:00-03');
select is(pg_temp.p(3, '2026-12-04 19:00-03'), 'aguardando 05/12 14:01', 'sexta às 18h: sábado às 14h01 (antes, nunca)');

-- ---------- 2. domingo, feriado e madrugada ----------
select pg_temp.sumiu(4, '2026-12-05 10:00-03');
select is(pg_temp.p(4, '2026-12-05 12:00-03'), 'aguardando 05/12 19:30', 'sábado às 10h: cairia no domingo, então sai no sábado às 19h30');
select is(pg_temp.p(4, '2026-12-05 19:40-03'), 'devida 05/12 19:40', 'às 19h40 ainda dá');
select is(pg_temp.p(4, '2026-12-06 08:00-03'), 'acabou sem_horario_permitido_nas_24_horas', 'no domingo, não mais');
select pg_temp.sumiu(5, '2026-12-05 18:00-03');
select is(pg_temp.p(5, '2026-12-05 19:00-03'), 'acabou', 'sábado às 18h: não há 4 horas até as 20h, e domingo não sai');
select pg_temp.sumiu(6, '2026-12-08 11:00-03');
select is(pg_temp.p(6, '2026-12-08 12:00-03'), 'aguardando 08/12 19:30', 'véspera de feriado: no próprio dia');
select pg_temp.sumiu(7, '2026-12-03 01:00-03');
select is(pg_temp.p(7, '2026-12-03 09:00-03'), 'aguardando 03/12 19:30', 'de madrugada: 20 horas depois seria 21h, então sai às 19h30');

-- ---------- 3. a temperatura não muda nada ----------
insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde) values
  (pg_temp.c(3), 'frio', 0, '{}', '2026-11-20'), (pg_temp.c(4), 'morno', 4, '{}', '2026-11-20');
select is(pg_temp.p(3, '2026-12-04 19:00-03') || ' | ' || pg_temp.p(4, '2026-12-05 12:00-03'), 'aguardando 05/12 14:01 | aguardando 05/12 19:30', 'frio e morno também');

-- ---------- 4. a rodada ----------
select is(app.ia_retomadas_rodar('2026-12-05 14:00-03'), 0, 'às 14h de sábado, ninguém ainda');
select is(app.ia_retomadas_rodar('2026-12-05 14:05-03'), 1, 'às 14h05, o de sexta');
select is(app.ia_retomadas_rodar('2026-12-05 19:35-03'), 1, 'às 19h35, o de sábado de manhã');
select is((select string_agg(k || ' ' || n, ', ' order by k) from (select right(conversation_id::text, 1) as k, count(*) as n from public.ia_retomadas
            where tipo = 'texto' and motivo is distinct from 'sem_horario_permitido_nas_24_horas' group by 1) x where k in ('3', '4', '5')), '3 1, 4 1', 'cada um uma vez; o de sábado à noite, não');

-- ---------- 5. o texto sai ----------
create function pg_temp.dizer(n int, p_hora boolean) returns text language plpgsql as $$
declare v_id uuid; v jsonb;
begin
  execute format('create or replace function app.hora_de_falar(p_em timestamptz default now()) returns boolean language sql stable set search_path = %L as $x$ select %L::boolean $x$', '', p_hora);
  perform pg_temp.sumiu(n, now() - interval '20 hours 30 minutes');
  insert into public.ia_retomadas (conversation_id, ancora_em, etapa, dias, tipo, situacao)
  select id, last_inbound_at, 1, 1, 'texto', 'na_fila' from public.conversations where id = pg_temp.c(n) returning id into v_id;
  v := public.ia_retomada_dizer(v_id, 'Oi! Ainda está procurando terreno em Pipa?');
  return coalesce(v ->> 'motivo', 'saiu');
end $$;
create or replace function app.janela_do_canal(p_channel app.channel, p_at timestamptz default now(), p_respondeu boolean default false)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('aberta', false, 'motivo', 'depois_do_fechamento', 'abre_em', p_at + interval '13 hours', 'fecha_em', null) $$;
select is(pg_temp.dizer(8, true), 'saiu', 'fora do horário dos modelos, o texto sai: a conversa está aberta');
select is(pg_temp.dizer(9, false), 'fora_do_horario_permitido', 'no domingo, não');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('janela_de_falar', 'ultima_hora_de_falar')
            and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'só o banco chama');

select * from finish();
rollback;
