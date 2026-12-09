-- =====================================================================
-- pgTAP — O aviso repetido da mesma pessoa entra no atendimento
-- (migração 20261209220000, Imova)
--
-- Prova:
--   1. quando a IA desiste com ja_fala_com_esse_numero, o aviso em "novo" vai
--      para a conversa do mesmo telefone e fica "em atendimento", sem pessoa
--      como responsável, com registro no audit_log; a lista mostra assim;
--   2. não mexe: aviso que a equipe já pegou, outra desistência, conversa
--      sem mensagem nas 24 h antes do clique;
--   3. a função não é chamável de fora.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 249 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(10);

insert into public.allowed_users (email, role, note) values ('s249@teste.local', 'sdr', 'pgTAP 249');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024901'::uuid, 's249@teste.local', '{"full_name":"Sara SDR"}');

create temp table t249(chave text primary key, valor uuid);
grant select on t249 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t249 where chave = p_chave
$$;
create function pg_temp.lead(p_chave text, p_tipos text[], p_tel text, p_ha interval,
                             p_situacao text default 'novo')
returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.portal_leads (origem, origin_lead_id, tipos, transacao, situacao,
                                   recebido_em, recebido_no_portal_em)
  values ('grupo_olx', 'pgtap-249-' || p_chave, p_tipos, 'RENT', p_situacao, now() - p_ha, now() - p_ha)
  returning id into v;
  insert into public.portal_lead_contatos (lead_id, nome, telefone_e164, email)
  values (v, 'Raissa ' || p_chave, p_tel, p_chave || '@teste.local');
  insert into t249 values (p_chave, v);
end $$;
create function pg_temp.conversa(p_chave text, p_tel text, p_msg_ha interval) returns void
language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, status)
  values ('whatsapp'::app.channel, '+5584999924900', p_tel, 'aguardando_parceiro')
  returning id into v;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
  values (v, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status, 'Boa tarde',
          'system', now() - p_msg_ha);
  insert into t249 values (p_chave, v);
end $$;
create function pg_temp.desistiu(p_lead uuid, p_motivo text) returns void language sql as $$
  insert into public.portal_lead_chamadas_sozinhas (lead_id, situacao, motivo, tentativas, proxima_em)
  values (p_lead, 'desistiu', p_motivo, 0, null)
$$;

-- A Raissa: "ver telefone" chamado pela IA (em atendimento) e o chat, um minuto depois.
select pg_temp.conversa('conv_raissa', '+5584988249001', interval '2 minutes');
select pg_temp.lead('telefone', '{PHONE_VIEW}', '+5584988249001', interval '12 minutes', 'em_atendimento');
update public.portal_leads set conversation_id = pg_temp.id('conv_raissa') where id = pg_temp.id('telefone');
select pg_temp.lead('chat', '{CONTACT_CHAT}', '+5584988249001', interval '11 minutes');
-- A equipe já descartou um aviso do mesmo número.
select pg_temp.lead('descartado', '{CONTACT_CHAT}', '+5584988249001', interval '11 minutes', 'descartado');
-- Outra desistência (par do WhatsApp) no mesmo número.
select pg_temp.lead('par', '{PHONE_VIEW}', '+5584988249001', interval '11 minutes');
-- Número com conversa velha (mensagem há 3 dias, clique há 11 min).
select pg_temp.conversa('conv_velha', '+5584988249002', interval '3 days');
select pg_temp.lead('velho', '{CONTACT_CHAT}', '+5584988249002', interval '11 minutes');

select pg_temp.desistiu(pg_temp.id('chat'), 'ja_fala_com_esse_numero');
select pg_temp.desistiu(pg_temp.id('descartado'), 'ja_fala_com_esse_numero');
select pg_temp.desistiu(pg_temp.id('par'), 'provavel_mesmo_contato');
select pg_temp.desistiu(pg_temp.id('velho'), 'ja_fala_com_esse_numero');

-- 1. O aviso do chat entra no atendimento
select is((select jsonb_build_array(situacao, conversation_id = pg_temp.id('conv_raissa'),
                                    situacao_em is not null, situacao_por, responsavel_id)
             from public.portal_leads where id = pg_temp.id('chat')),
          '["em_atendimento", true, true, null, null]'::jsonb,
          'o aviso do chat vai para a conversa e fica em atendimento, sem pessoa');
select is((select new_data ->> 'aviso_repetido_no_atendimento' from public.audit_log
            where table_name = 'portal_leads' and row_id = pg_temp.id('chat')::text
            order by id desc limit 1),
          'true', 'fica no audit_log');
select is((select situacao || ':' || motivo from public.portal_lead_chamadas_sozinhas
            where lead_id = pg_temp.id('chat')),
          'desistiu:ja_fala_com_esse_numero', 'o registro da IA continua o mesmo (não chama duas vezes)');

select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000024901', 'role', 'authenticated',
                    'app_metadata', json_build_object('app_role', 'sdr'))::text, true);
set local role authenticated;
select isnt((select situacao from public.portal_leads_na_lista where id = pg_temp.id('chat')), 'novo',
            'a lista não mostra mais o aviso como "Sem resposta" (novo)');
reset role;
select set_config('request.jwt.claims', '', true);

-- 2. O que não muda
select is((select situacao from public.portal_leads where id = pg_temp.id('descartado')), 'descartado',
          'o aviso que a equipe descartou continua descartado');
select is((select jsonb_build_array(situacao, conversation_id) from public.portal_leads where id = pg_temp.id('par')),
          '["novo", null]'::jsonb, 'outra desistência não liga o aviso');
select is((select jsonb_build_array(situacao, conversation_id) from public.portal_leads where id = pg_temp.id('velho')),
          '["novo", null]'::jsonb, 'conversa sem mensagem nas 24 h antes do clique não liga');
select is(app.aviso_repetido_ligar(pg_temp.id('chat')), null, 'chamar de novo não faz nada');

-- 3. De fora, não
select ok(not has_function_privilege('authenticated', 'app.aviso_repetido_ligar(uuid)', 'execute'),
          'quem entra no site não chama a função');
select ok(exists (select 1 from pg_trigger where tgname = 'portal_lead_chamadas_sozinhas_aviso_repetido'),
          'o gatilho está na tabela da IA que chama sozinha');

select * from finish();
rollback;
