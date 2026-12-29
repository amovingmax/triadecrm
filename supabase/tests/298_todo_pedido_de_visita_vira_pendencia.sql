-- =====================================================================
-- pgTAP — Todo pedido de visita vira pendência, com horário livre sugerido
-- (migração 20261229160000, Imova)
--
-- Prova:
--   1. os horários sugeridos: dia útil, livre na agenda de quem decide, com 3 horas de
--      antecedência; o que o cliente pediu vem primeiro, depois o dia que já tem visita
--      ao mesmo imóvel;
--   2. quem falou em visitar e não disse o dia ganha um pedido em 10 minutos, um só; não
--      ganha quem a equipe já respondeu, quem já tem visita nem quem não tem interesse; o
--      "Boa tarde!" da equipe não conta como resposta;
--   3. o aviso da tela traz as sugestões, e o do celular diz a primeira;
--   4. sem decisão em 30 minutos de expediente, uma cobrança; com a conversa para fechar,
--      vale o lembrete;
--   5. aprovar outro horário tira a visita anterior ao mesmo anúncio, e só ela;
--   6. "Preciso remarcar" abre um pedido; nada sai ao cliente sem o toque; privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 298 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(26);

insert into public.allowed_users (email, role, note) values
  ('a298@teste.local', 'admin', 'pgTAP 298'), ('b298@teste.local', 'admin', 'pgTAP 298'),
  ('s298@teste.local', 'sdr', 'pgTAP 298');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029801'::uuid, 'a298@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000029802'::uuid, 'b298@teste.local', '{"full_name":"Bia Admin"}'),
  ('a0000000-0000-4000-8000-000000029803'::uuid, 's298@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029801'::uuid $$;
create function pg_temp.bia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029802'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029803'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2980000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2980000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558492980' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 8) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499929800', '+558492980' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
  from generate_series(1, 8) n;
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
delete from public.holidays where date between '2027-03-01' and '2027-03-20';
insert into public.holidays (date, name) values ('2027-03-04', 'pgTAP 298');
insert into public.anuncios (id, codigo, titulo, tipo, bairro, cidade, endereco) values
  (pg_temp.o(900), 'PGT298', 'Terreno em Pipa', 'terreno', 'Pipa', 'Tibau do Sul', 'Rua do Céu'),
  (pg_temp.o(901), 'PGU298', 'Casa em Pipa', 'casa', 'Pipa', 'Tibau do Sul', 'Rua da Lua');
create function pg_temp.sug(p_data date default null, p_periodo text default null, p_hora time default null,
                            p_agora timestamptz default '2027-03-02 09:00-03', p_anuncio uuid default null, k int default 3)
returns text language sql as $$
  select string_agg(to_char((x ->> 'inicio')::timestamptz at time zone 'America/Fortaleza', 'DD/MM HH24:MI')
                    || case when (x ->> 'junto')::boolean then ' junto' else '' end, ', ' order by o)
    from jsonb_array_elements(app.visita_sugestoes(pg_temp.ari(), p_anuncio, p_data, p_periodo, p_hora, p_agora, k)) with ordinality y(x, o) $$;

-- ---------- 1. os horários (terça, 02/03/2027; quinta é feriado) ----------
select is(pg_temp.sug(), '02/03 15:00, 03/03 10:00, 03/03 15:00', 'às 9h de terça: hoje à tarde e amanhã; 3 horas de antecedência');
select is(pg_temp.sug(p_agora => '2027-03-03 17:00-03'), '05/03 10:00, 05/03 15:00, 08/03 10:00', 'pula o feriado e o fim de semana');
select is(pg_temp.sug('2027-03-08', 'tarde', '15:30'), '08/03 15:30, 09/03 15:00, 10/03 15:00', 'o horário que ele pediu vem primeiro, e só à tarde');
select is(pg_temp.sug('2027-03-06'), '08/03 10:00, 08/03 15:00, 09/03 10:00', 'pediu sábado: o dia útil seguinte');
insert into public.tasks (id, title, kind, status, due_at, assignee_id, organization_id)
values (pg_temp.o(800), 'Visita: outro', 'visit', 'todo', '2027-03-05 10:00-03', pg_temp.ari(), pg_temp.o(8));
insert into public.visita_imoveis (task_id, anuncio_id, codigo, endereco, origem) values (pg_temp.o(800), pg_temp.o(900), 'PGT298', 'Rua do Céu', 'crm');
select is(pg_temp.sug(p_anuncio => pg_temp.o(900)), '05/03 09:00 junto, 05/03 15:00 junto, 02/03 15:00',
          'já há visita a esse imóvel na sexta: sexta primeiro, no horário que sobra');
select is(jsonb_array_length(app.visita_sugestoes(pg_temp.ari(), null, null, null, null, '2027-03-02 09:00-03', 1)), 1, 'para o celular, uma só');

-- ---------- 2. o pedido nasce ----------
select pg_temp.msg(1, 'cliente', 'Podemos marcar uma visita?', now() - interval '15 minutes');
select pg_temp.msg(2, 'cliente', 'Podemos marcar uma visita?', now() - interval '15 minutes'),
       pg_temp.msg(2, 'human', 'Boa tarde!', now() - interval '5 minutes');
select pg_temp.msg(3, 'cliente', 'Podemos marcar uma visita?', now() - interval '15 minutes'),
       pg_temp.msg(3, 'human', 'Claro! Pode ser quinta às 10h?', now() - interval '5 minutes');
select pg_temp.msg(4, 'cliente', 'Podemos marcar uma visita?', now() - interval '15 minutes');
insert into public.tasks (title, kind, status, due_at, assignee_id, organization_id)
values ('Visita: Cliente4', 'visit', 'todo', now() + interval '3 days', pg_temp.bia(), pg_temp.o(4));
select pg_temp.msg(5, 'cliente', 'Podemos marcar uma visita?', now() - interval '15 minutes');
insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde) values (pg_temp.c(5), 'frio', 0, '{sem_interesse}', now());
select pg_temp.msg(6, 'cliente', 'Podemos marcar uma visita?', now() - interval '4 minutes');
select is(app.visita_pedidos_completar(), 2, 'dois pedidos: quem ninguém respondeu e quem só ouviu "Boa tarde!"');
select is((select string_agg(right(conversation_id::text, 1), ',' order by conversation_id) from public.visita_pedidos where prompt_version = 'regra: visita sem dia'),
          '1,2', 'fora: a equipe já propôs, já tem visita, sem interesse, e o de 4 minutos ainda pode dizer o dia');
select is((select como_disse || '|' || situacao || '|' || (data is null) from public.visita_pedidos where conversation_id = pg_temp.c(1)),
          'Podemos marcar uma visita?|pendente|true', 'com as palavras dele, sem dia, para decidir');
select is(app.visita_pedidos_completar(), 0, 'e não se repete');
select is(app.visita_pedidos_completar(now() + interval '7 minutes'), 1, 'passados 10 minutos, o do cliente 6 também');
select is((select count(*)::int from public.messages where conversation_id in (pg_temp.c(1), pg_temp.c(2), pg_temp.c(6)) and direction = 'out' and author_kind <> 'human'), 0,
          'nenhuma mensagem saiu');

-- ---------- 3. o aviso ----------
select pg_temp.entrar(pg_temp.ari(), 'admin');
create temp table lista as select x from jsonb_array_elements(public.visita_pedidos_abertos()) x;
select pg_temp.sair();
select is((select count(*)::int from lista where x ->> 'conversa_id' = pg_temp.c(1)::text and jsonb_array_length(x -> 'sugestoes') = 3), 1, 'na tela, com três horários');
do $$ begin perform app.avisos_push_varrer_visitas(); end $$;
select is((select count(*)::int from app.push_fila where chave like 'visita_pedida:%' and conversa_id = pg_temp.c(1) and pessoa_id in (pg_temp.ari(), pg_temp.bia())), 2, 'os dois admins recebem');
select ok((select corpo like '% · Podemos marcar uma visita? · livre: %-feira, %' from app.push_fila where chave like 'visita_pedida:%' and conversa_id = pg_temp.c(1) and pessoa_id = pg_temp.ari()),
          'com o horário livre no fim');

-- ---------- 4. a cobrança ----------
create function pg_temp.expediente() returns boolean language sql stable as $$
  select app.minutos_no_expediente(now() - interval '1 minute', now()) > 0 $$;
create function pg_temp.cobrancas(n int) returns int language sql as $$
  select count(*)::int from app.push_fila where chave like 'visita_cobranca:%' and conversa_id = pg_temp.c(n) and pessoa_id = pg_temp.ari() $$;
select is(pg_temp.cobrancas(1), 0, 'recém-aberto, sem cobrança');
set local session_replication_role = replica;
update public.visita_pedidos set criado_em = now() - interval '3 days' where conversation_id = pg_temp.c(1);
update public.visita_pedidos set criado_em = now() - interval '3 days' where conversation_id = pg_temp.c(2);
update public.conversations set window_expires_at = now() + interval '20 hours' where id = pg_temp.c(1);
update public.conversations set window_expires_at = now() + interval '2 hours' where id = pg_temp.c(2);
set local session_replication_role = origin;
do $$ begin perform app.avisos_push_varrer_visitas(); perform app.avisos_push_varrer_visitas(); end $$;
select is(pg_temp.cobrancas(1), case when pg_temp.expediente() then 1 else 0 end, 'parado, cobra uma vez (no expediente)');
select is(pg_temp.cobrancas(2), 0, 'com a conversa para fechar em 2 h, quem fala é o lembrete');

-- ---------- 5. uma visita por imóvel ----------
create function pg_temp.dia(k int) returns timestamptz language sql stable as $$
  select (d::date + time '10:00') at time zone 'America/Fortaleza' from (
    select g.d, row_number() over (order by g.d) n from generate_series(((now() at time zone 'America/Fortaleza')::date + 20)::timestamp, ((now() at time zone 'America/Fortaleza')::date + 50)::timestamp, interval '1 day') g(d)
     where app.eh_dia_util(g.d::date)) x where n = k $$;
update public.visita_pedidos set situacao = 'recusada', decidido_em = now(), decidido_por = pg_temp.ari() where situacao = 'pendente';
insert into public.visita_pedidos (id, conversation_id, organization_id, anuncio_id, imovel_codigo) values
  (pg_temp.o(701), pg_temp.c(7), pg_temp.o(7), pg_temp.o(900), 'PGT298');
create function pg_temp.decidir(p_id uuid, p_dec text, p_quando timestamptz) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(pg_temp.ari(), 'admin');
  v := public.visita_pedido_decidir(p_id, p_dec, p_quando, null);
  perform pg_temp.sair();
  return v;
end $$;
select is(pg_temp.decidir(pg_temp.o(701), 'aprovada', pg_temp.dia(1)) ->> 'tirou_anteriores', '0', 'a primeira visita não tira nada');
insert into public.visita_pedidos (id, conversation_id, organization_id, anuncio_id, imovel_codigo) values
  (pg_temp.o(702), pg_temp.c(7), pg_temp.o(7), pg_temp.o(901), 'PGU298');
select is(pg_temp.decidir(pg_temp.o(702), 'aprovada', pg_temp.dia(2)) ->> 'tirou_anteriores', '0', 'a de outro imóvel fica junto');
insert into public.visita_pedidos (id, conversation_id, organization_id, anuncio_id, imovel_codigo) values
  (pg_temp.o(703), pg_temp.c(7), pg_temp.o(7), pg_temp.o(900), 'PGT298');
select is(pg_temp.decidir(pg_temp.o(703), 'aprovada', pg_temp.dia(3)) ->> 'tirou_anteriores', '1', 'outro horário para o mesmo imóvel tira o anterior');
select is((select string_agg(v.id::text || ' ' || t.status, ', ' order by v.id) from public.visita_pedidos v join public.tasks t on t.id = v.task_id where v.conversation_id = pg_temp.c(7)),
          pg_temp.o(701) || ' cancelled, ' || pg_temp.o(702) || ' todo, ' || pg_temp.o(703) || ' todo', 'só ela');
select is((select count(*)::int from public.audit_log where action = 'VISITA_SUBSTITUIDA' and row_id = (select task_id::text from public.visita_pedidos where id = pg_temp.o(701))), 1, 'e fica o registro');

-- ---------- 6. remarcar ----------
insert into public.visita_lembretes (task_id, organization_id, conversation_id, marcada_para, situacao, enviado_em, template_id)
select task_id, pg_temp.o(7), pg_temp.c(7), pg_temp.dia(3), 'enviado', now() - interval '10 minutes',
       (select id from public.message_templates where template_code = 'IMV-VIS-LEMBRETE')
  from public.visita_pedidos where id = pg_temp.o(703);
insert into public.messages (id, conversation_id, organization_id, direction, type, status, body, author_kind, origin)
values (pg_temp.o(601), pg_temp.c(7), pg_temp.o(7), 'in', 'text', 'received', 'Preciso remarcar', 'system', 'crm');
select is((select count(*)::int from public.visita_pedidos where conversation_id = pg_temp.c(7) and situacao = 'pendente' and prompt_version = 'regra: remarcar' and anuncio_id = pg_temp.o(900)), 1,
          '"Preciso remarcar" abre um pedido do mesmo imóvel');
select is(pg_temp.decidir((select id from public.visita_pedidos where conversation_id = pg_temp.c(7) and situacao = 'pendente'), 'aprovada', pg_temp.dia(4)) ->> 'tirou_anteriores', '1',
          'e o horário novo tira o velho');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('visita_sugestoes', 'visita_pedidos_completar', 'visita_tirar_anteriores')
            and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'só o banco chama');

select * from finish();
rollback;
