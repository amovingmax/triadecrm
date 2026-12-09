-- =====================================================================
-- pgTAP — A resposta da IA conta como resposta nos leads dos portais
-- (migração 20261209240000, Imova)
--
-- Prova:
--   1. a automática fixa (modelo de chamar) não conta;
--   2. a primeira mensagem da IA depois da do cliente conta: "respondido",
--      com a hora dela e "IA" como quem respondeu, sem mexer na situação gravada;
--   3. se a equipe respondeu antes da IA, vale a equipe (com o nome);
--   4. a mensagem da IA que falhou não conta.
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

select plan(7);

insert into public.allowed_users (email, role, note) values ('g250@teste.local', 'gestor', 'pgTAP 250');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025001'::uuid, 'g250@teste.local', '{"full_name":"Gil Gestor"}');

create temp table t250(chave text primary key, valor uuid);
grant select on t250 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t250 where chave = p_chave
$$;
-- Um aviso do chat de 30 min atrás, ligado à conversa do mesmo telefone, com a
-- primeira mensagem do cliente há 20 min.
create function pg_temp.caso(p_chave text, p_tel text) returns void language plpgsql as $$
declare v_lead uuid; v_conv uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, status)
  values ('whatsapp'::app.channel, '+5584999925000', p_tel, 'aguardando_parceiro')
  returning id into v_conv;
  insert into public.portal_leads (origem, origin_lead_id, tipos, transacao, situacao,
                                   recebido_em, recebido_no_portal_em, conversation_id)
  values ('grupo_olx', 'pgtap-250-' || p_chave, '{CONTACT_CHAT}', 'RENT', 'em_atendimento',
          now() - interval '30 minutes', now() - interval '30 minutes', v_conv)
  returning id into v_lead;
  insert into public.portal_lead_contatos (lead_id, nome, telefone_e164, email)
  values (v_lead, 'Cliente ' || p_chave, p_tel, p_chave || '@teste.local');
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               wa_message_id, created_at, sent_at)
  values (v_conv, 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
          'Olá! Aqui é da Imova.', 'bot_fixed', 'echo', 'wamid.PGTAP250.' || gen_random_uuid(),
          now() - interval '25 minutes', now() - interval '25 minutes');
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'A sala fica de frente para a rua?', 'system', 'crm', now() - interval '20 minutes');
  insert into t250 values (p_chave, v_lead), (p_chave || '_conv', v_conv);
end $$;
create function pg_temp.nossa(p_conv uuid, p_ha interval, p_autor text, p_status text default 'sent',
                              p_quem uuid default null) returns void language plpgsql as $$
begin
  -- Como nos testes 134 e 147: a mensagem da IA já enviada, sem a porteira.
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               sent_by, wa_message_id, created_at, sent_at, error_code, error_detail)
  values (p_conv, 'out'::app.msg_direction, 'text'::app.msg_type, p_status::app.msg_status,
          'pgtap250', p_autor, 'crm', p_quem, 'wamid.PGTAP250.' || gen_random_uuid(), now() - p_ha, now() - p_ha,
          case when p_status = 'failed' then '131026' end,
          case when p_status = 'failed' then 'pgTAP 250' end);
  set local session_replication_role = origin;
end $$;
create function pg_temp.na_lista(p_chave text) returns public.portal_leads_na_lista language sql stable as $$
  select * from public.portal_leads_na_lista where id = pg_temp.id(p_chave)
$$;
grant execute on function pg_temp.na_lista(text) to authenticated;
create function pg_temp.gestor() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-000000025001', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'gestor'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

select pg_temp.caso('ia', '+5584988250001');
select pg_temp.caso('equipe', '+5584988250002');
select pg_temp.caso('falhou', '+5584988250003');

-- 1. Só a automática fixa: sem resposta.
select pg_temp.gestor();
select ok((pg_temp.na_lista('ia')).respondido_em is null and (pg_temp.na_lista('ia')).situacao = 'em_atendimento',
          'o modelo de chamar (automática fixa) não conta como resposta');
select pg_temp.sair();

-- 2. A IA responde 1 min depois do cliente.
select pg_temp.nossa(pg_temp.id('ia_conv'), interval '19 minutes', 'bot_ai');
-- 3. A equipe responde antes da IA.
select pg_temp.nossa(pg_temp.id('equipe_conv'), interval '19 minutes', 'human', 'sent',
                     'a0000000-0000-4000-8000-000000025001'::uuid);
select pg_temp.nossa(pg_temp.id('equipe_conv'), interval '18 minutes', 'bot_ai');
-- 4. A mensagem da IA falhou.
select pg_temp.nossa(pg_temp.id('falhou_conv'), interval '19 minutes', 'bot_ai', 'failed');

select pg_temp.gestor();
select is((select situacao || ' · ' || respondido_por_nome || ' · ' || situacao_registrada from pg_temp.na_lista('ia')),
          'respondido · IA · em_atendimento', 'a resposta da IA vira "respondido", com "IA" como quem respondeu');
select is((pg_temp.na_lista('ia')).respondido_em, now() - interval '19 minutes', 'com a hora da resposta da IA');
select is((select respondido_por_nome from pg_temp.na_lista('equipe')), 'Gil Gestor',
          'quando a equipe respondeu antes, vale a equipe');
select is((pg_temp.na_lista('equipe')).respondido_em, now() - interval '19 minutes', 'com a hora da equipe');
select ok((pg_temp.na_lista('falhou')).respondido_em is null, 'a mensagem da IA que falhou não conta');
select pg_temp.sair();

select is((select situacao from public.portal_leads where id = pg_temp.id('ia')), 'em_atendimento',
          'a situação gravada não muda');

select * from finish();
rollback;
