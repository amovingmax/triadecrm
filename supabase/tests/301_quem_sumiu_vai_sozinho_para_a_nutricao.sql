-- =====================================================================
-- pgTAP — Quem sumiu vai sozinho para a Nutrição, e volta quando escreve
-- (migração 20261229190000, Imova)
--
-- Prova:
--   1. 28 dias sem escrever: o Funil move para Nutrição, com o motivo no histórico e a
--      próxima ação; o de 20 dias e o que espera resposta nossa ficam; nada sai ao cliente;
--   2. a sugestão que já estava aberta é aplicada na primeira rodada;
--   3. o "Desfazer" vale, e o que a equipe desfaz não volta sozinho;
--   4. quem escreve de novo sai da Nutrição para Respondeu;
--   5. sem interesse (Perdido) continua com a equipe.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 301 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(11);

insert into public.allowed_users (email, role, note) values
  ('a301@teste.local', 'admin', 'pgTAP 301'), ('b301@teste.local', 'admin', 'pgTAP 301'),
  ('s301@teste.local', 'sdr', 'pgTAP 301');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000030101'::uuid, 'a301@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000030102'::uuid, 'b301@teste.local', '{"full_name":"Bia Admin"}'),
  ('a0000000-0000-4000-8000-000000030103'::uuid, 's301@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030101'::uuid $$;
create function pg_temp.bia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030102'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030103'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b3010000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c3010000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558493010' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 7) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499930100', '+558493010' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
  from generate_series(1, 7) n;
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
delete from public.funil_clientes; delete from public.funil_sugestoes;
update public.app_settings set value = '{"ligado": true}' where key = 'funil.muda_etapa';
create function pg_temp.d(n int) returns uuid language sql immutable as $$ select ('d3010000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.et(p_slug text) returns int language sql stable as $$
  select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = 'produtor' and s.slug = p_slug $$;
create function pg_temp.etapa(n int) returns text language sql as $$ select s.slug::text from public.deals d join public.stages s on s.id = d.stage_id where d.id = pg_temp.d(n) $$;
set local session_replication_role = replica;
insert into public.deals (id, organization_id, pipeline_id, stage_id, entered_stage_at, updated_at, created_at)
select pg_temp.d(n), pg_temp.o(n), (select id from public.pipelines where slug = 'produtor'), pg_temp.et('respondeu'), now() - interval '50 days', now() - interval '1 day', now() - interval '50 days'
  from generate_series(1, 6) n;
insert into public.deal_stage_history (deal_id, to_stage_id, changed_at) select pg_temp.d(n), pg_temp.et('respondeu'), now() - interval '50 days' from generate_series(1, 6) n;
insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde) select pg_temp.c(n), 'frio', 0, '{}', now() - interval '10 days' from generate_series(1, 6) n;
set local session_replication_role = origin;
-- 1 sumiu há 40 dias; 2 há 20; 3 há 40, e ninguém respondeu; 4 há 40, com a sugestão já aberta; 5 sem interesse; 6 sumiu há 35.
select pg_temp.msg(1, 'cliente', 'Obrigado', now() - interval '40 days'), pg_temp.msg(1, 'bot_ai', 'Por nada!', now() - interval '39 days'),
       pg_temp.msg(2, 'cliente', 'Obrigado', now() - interval '20 days'), pg_temp.msg(2, 'bot_ai', 'Por nada!', now() - interval '19 days'),
       pg_temp.msg(3, 'cliente', 'Tem escritura?', now() - interval '40 days'),
       pg_temp.msg(4, 'cliente', 'Obrigado', now() - interval '40 days'), pg_temp.msg(4, 'bot_ai', 'Por nada!', now() - interval '39 days'),
       pg_temp.msg(6, 'cliente', 'Obrigado', now() - interval '35 days'), pg_temp.msg(6, 'bot_ai', 'Por nada!', now() - interval '34 days');
insert into public.funil_sugestoes (deal_id, conversation_id, de_etapa, para_etapa, motivo, texto, fato_em, quando, criada_em)
values (pg_temp.d(4), pg_temp.c(4), pg_temp.et('respondeu'), pg_temp.et('nutricao'), 'parou_de_escrever', 'O cliente não escreve.', now() - interval '12 days', now() - interval '40 days', now() - interval '10 days');
create temp table antes as select count(*) as n from public.messages;
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is(pg_temp.etapa(1) || ' ' || pg_temp.etapa(2) || ' ' || pg_temp.etapa(3), 'nutricao respondeu respondeu', 'sumiu há 40 dias: Nutrição; há 20, não; esperando resposta nossa, não');
select is(pg_temp.etapa(4) || ' ' || (select situacao from public.funil_sugestoes where deal_id = pg_temp.d(4)), 'nutricao mudada', 'a sugestão que esperava a equipe é aplicada');
select ok((select h.changed_by is null and h.reason like 'Mudado pelo Funil: O cliente não escreve desde %' from public.deal_stage_history h where h.deal_id = pg_temp.d(1) order by h.id desc limit 1), 'com o motivo, em nome do Funil');
select is((select next_action from public.deals where id = pg_temp.d(1)), 'Reativar com uma novidade', 'e a próxima ação');
select is((select count(*) from public.messages), (select n from antes), 'nada sai ao cliente');
select pg_temp.entrar(pg_temp.sol(), 'sdr');
select is(public.funil_mudanca_desfazer((select max(id) from public.funil_sugestoes where deal_id = pg_temp.d(6))) ->> 'ok', 'true', 'a equipe desfaz');
select pg_temp.sair();
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is(pg_temp.etapa(6), 'respondeu', 'e a rodada seguinte não refaz');
-- Na mesma transação tudo tem a mesma hora: a mudança fica 5 minutos antes da mensagem.
update public.deals set entered_stage_at = now() - interval '5 minutes' where id = pg_temp.d(1);
select pg_temp.msg(1, 'cliente', 'Oi, ainda tem o terreno?', now() - interval '1 minute');
do $$ begin perform app.fichas_automaticas_rodar(); end $$;
select is(pg_temp.etapa(1), 'respondeu', 'quem escreve de novo volta para Respondeu');
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is(pg_temp.etapa(1), 'respondeu', 'e fica lá');
select ok(not app.funil_muda_sozinho('sem_interesse') and not app.funil_muda_sozinho('fechou_com_outro') and not app.funil_muda_sozinho('visita_combinada')
          and not app.funil_muda_sozinho(null), 'Perdido e o que só foi lido na conversa continuam com a equipe');
select ok(not has_function_privilege('authenticated', 'app.funil_muda_sozinho(text)', 'execute'), 'só o banco pergunta');

select * from finish();
rollback;
