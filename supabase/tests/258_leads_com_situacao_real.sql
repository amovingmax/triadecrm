-- =====================================================================
-- pgTAP — Leads com situação real (migração 20261210160000), Leads da Imova
--
-- Prova: o lead antigo (antes da hora de corte da IA) que ninguém respondeu nem
-- assumiu aparece como "sem_retorno", com o motivo, sem gravar nada; o recente,
-- o assumido, o descartado e o respondido ficam como estavam; a lista traz a
-- etapa, o status e o motivo da perda do negócio da pessoa no funil de Clientes;
-- o lead da conversa de treino da IA não aparece; o número do menu não conta o
-- antigo. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(16);

insert into public.allowed_users (email, role, note) values
  ('p258.g@teste.local', 'gestor', 'pgTAP 258'),
  ('p258.s@teste.local', 'sdr', 'pgTAP 258');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025801'::uuid, 'p258.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000025802'::uuid, 'p258.s@teste.local', '{"full_name":"Sol SDR"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';

create function pg_temp.entrar(p_uid uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.virar(p_empresa text) returns void language plpgsql as $$
begin
  alter table app.identidade disable trigger identidade_imutavel;
  alter table app.identidade disable trigger identidade_imutavel_truncate;
  delete from app.identidade;
  insert into app.identidade (empresa) values (p_empresa);
  alter table app.identidade enable trigger identidade_imutavel;
  alter table app.identidade enable trigger identidade_imutavel_truncate;
end $$;

-- Um aviso de chat do webhook do Grupo OLX, com o clique em p_clique.
create function pg_temp.receber(p_chave text, p_ddd_tel text, p_clique timestamptz) returns uuid language plpgsql as $$
declare
  v jsonb;
begin
  execute 'set local role service_role';
  v := public.grupozap_lead_receber(p_chave,
         jsonb_build_object(
           'leadOrigin', 'Grupo OLX',
           'timestamp', to_char(p_clique at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"'),
           'originLeadId', p_chave, 'originListingId', '2920025800', 'clientListingId', 'SA0258_IMOVA',
           'temperature', 'Baixa', 'transactionType', 'RENT',
           'name', 'Pessoa ' || p_chave, 'email', p_chave || '@teste.local',
           'ddd', left(p_ddd_tel, 2), 'phone', substr(p_ddd_tel, 3),
           'message', 'Olá [MENSAGEM DO CHAT] Ainda está disponível?',
           'extraData', jsonb_build_object('leadType', 'CONTACT_CHAT')));
  execute 'reset role';
  return (v ->> 'lead_id')::uuid;
end $$;

create temp table t258(chave text primary key, valor uuid);
grant select on t258 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t258 where chave = p_chave
$$;
grant execute on function pg_temp.id(text) to authenticated;
create function pg_temp.na_lista(p_id uuid) returns public.portal_leads_na_lista language sql stable as $$
  select * from public.portal_leads_na_lista where id = p_id
$$;
grant execute on function pg_temp.na_lista(uuid) to authenticated;
create function pg_temp.gestor() returns void language sql as $$
  select pg_temp.entrar('a0000000-0000-4000-8000-000000025801'::uuid, 'gestor')
$$;
-- Uma conversa de WhatsApp com a mensagem do cliente e, se p_resposta, a resposta da equipe.
create function pg_temp.conversa(p_tel text, p_resposta boolean) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, status)
  values ('whatsapp'::app.channel, '+5584999925800', p_tel, 'aguardando_nos') returning id into v;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v, 'in', 'text', 'received', 'Oi, ainda está disponível?', 'system', 'crm', now() - interval '9 days');
  if p_resposta then
    -- A porteira de envio não é o assunto aqui: a resposta entra como se já tivesse saído.
    set local session_replication_role = replica;
    insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, sent_by, created_at)
    values (v, 'out', 'text', 'sent', 'Está sim!', 'human', 'crm', 'a0000000-0000-4000-8000-000000025801',
            now() - interval '9 days' + interval '1 minute');
    set local session_replication_role = origin;
  end if;
  return v;
end $$;

select pg_temp.virar('imova');
-- A IA passou a chamar sozinha há 5 dias: o que veio antes é antigo.
insert into public.app_settings (key, value, description)
values ('ia.chamar_sozinha', jsonb_build_object('desde', now() - interval '5 days'), 'pgTAP 258')
on conflict (key) do update set value = public.app_settings.value || jsonb_build_object('desde', now() - interval '5 days');

-- =====================================================================
-- 1. "Novo" só para quem ainda espera a primeira volta
-- =====================================================================
insert into t258 values ('antigo', pg_temp.receber('p258-antigo', '84981990101', now() - interval '10 days'));
insert into t258 values ('recente', pg_temp.receber('p258-recente', '84981990102', now() - interval '1 hour'));
insert into t258 values ('assumido', pg_temp.receber('p258-assumido', '84981990103', now() - interval '10 days'));
insert into t258 values ('descartado', pg_temp.receber('p258-descartado', '84981990104', now() - interval '10 days'));
insert into t258 values ('respondido', pg_temp.receber('p258-respondido', '84981990105', now() - interval '10 days'));
update public.portal_leads set situacao = 'em_atendimento', responsavel_id = 'a0000000-0000-4000-8000-000000025801'
 where id = pg_temp.id('assumido');
update public.portal_leads set situacao = 'descartado', motivo_descarte = 'pgTAP' where id = pg_temp.id('descartado');
update public.portal_leads set conversation_id = pg_temp.conversa('+5584981990105', true) where id = pg_temp.id('respondido');

select pg_temp.gestor();
select is((pg_temp.na_lista(pg_temp.id('antigo'))).situacao, 'sem_retorno', 'o antigo que ninguém respondeu fica Sem retorno');
select is((pg_temp.na_lista(pg_temp.id('antigo'))).sem_retorno_motivo, 'antigo', 'com o motivo');
select is((pg_temp.na_lista(pg_temp.id('antigo'))).situacao_registrada, 'novo', 'e nada gravado muda');
select is((pg_temp.na_lista(pg_temp.id('recente'))).situacao, 'novo', 'o que chegou depois continua Novo');
select is((pg_temp.na_lista(pg_temp.id('recente'))).sem_retorno_motivo, null, 'sem motivo');
select is((pg_temp.na_lista(pg_temp.id('assumido'))).situacao, 'em_atendimento', 'o antigo que alguém assumiu fica com quem assumiu');
select is((pg_temp.na_lista(pg_temp.id('descartado'))).situacao, 'descartado', 'o descartado continua descartado');
select is((pg_temp.na_lista(pg_temp.id('respondido'))).situacao, 'respondido', 'o antigo respondido continua respondido');
select pg_temp.sair();

-- =====================================================================
-- 2. Onde a pessoa está no funil de Clientes
-- =====================================================================
with o as (insert into public.organizations (name, phone_e164, source_id)
           values ('Vera Visita 258', '+5584981990111', (select min(id) from public.sources)) returning id)
insert into t258 select 'ficha_visita', id from o;
with o as (insert into public.organizations (name, phone_e164, source_id)
           values ('Nara Não Quis 258', '+5584981990112', (select min(id) from public.sources)) returning id)
insert into t258 select 'ficha_perdeu', id from o;
insert into public.deals (organization_id, pipeline_id, stage_id, next_action_at)
select pg_temp.id('ficha_visita'), p.id, s.id, now() + interval '1 day'
  from public.pipelines p join public.stages s on s.pipeline_id = p.id and s.slug = 'demonstracao_marcada'
 where p.slug = 'produtor';
insert into public.deals (organization_id, pipeline_id, stage_id, lost_reason_id)
select pg_temp.id('ficha_perdeu'), p.id, s.id, (select id from public.lost_reasons where is_active order by position, id limit 1)
  from public.pipelines p join public.stages s on s.pipeline_id = p.id and s.slug = 'perdido'
 where p.slug = 'produtor';
insert into t258 values ('visita', pg_temp.receber('p258-visita', '84981990111', now() - interval '1 hour'));
insert into t258 values ('perdeu', pg_temp.receber('p258-perdeu', '84981990112', now() - interval '1 hour'));
update public.portal_leads set organization_id = pg_temp.id('ficha_visita') where id = pg_temp.id('visita');
update public.portal_leads set organization_id = pg_temp.id('ficha_perdeu') where id = pg_temp.id('perdeu');

select pg_temp.gestor();
select is((pg_temp.na_lista(pg_temp.id('visita'))).etapa_nome, 'Visita marcada', 'a lista sabe que a visita foi marcada');
select is((pg_temp.na_lista(pg_temp.id('visita'))).negocio_status, 'open', 'com o negócio aberto');
select is((pg_temp.na_lista(pg_temp.id('perdeu'))).negocio_status, 'lost', 'e que a outra pessoa não quis');
select is((pg_temp.na_lista(pg_temp.id('perdeu'))).motivo_perda,
          (select name from public.lost_reasons where is_active order by position, id limit 1), 'com o motivo');
select is((pg_temp.na_lista(pg_temp.id('recente'))).etapa_slug, 'identificado', 'quem acabou de chegar está em Identificado');
select pg_temp.sair();

-- =====================================================================
-- 3. A conversa de treino da IA não é lead
-- =====================================================================
insert into t258 values ('treino', pg_temp.receber('p258-treino', '84981990121', now() - interval '1 hour'));
insert into t258 values ('conv_treino', pg_temp.conversa('+5584981990121', false));
update public.portal_leads set conversation_id = pg_temp.id('conv_treino') where id = pg_temp.id('treino');
insert into public.app_settings (key, value, description)
values ('ia.atendente', jsonb_build_object('conversa_de_treino', pg_temp.id('conv_treino')), 'pgTAP 258')
on conflict (key) do update set value = public.app_settings.value || jsonb_build_object('conversa_de_treino', pg_temp.id('conv_treino'));

select pg_temp.gestor();
select is((select count(*)::int from public.portal_leads_na_lista where id = pg_temp.id('treino')), 0,
          'o lead da conversa de treino da IA não aparece');
select is((select count(*)::int from public.portal_leads_na_lista where id = pg_temp.id('recente')), 1,
          'e o lead sem conversa continua aparecendo');
select is((select count(*)::int from public.portal_leads_na_lista
            where id in (pg_temp.id('antigo'), pg_temp.id('recente')) and situacao = 'novo'), 1,
          'o número do menu (os "novo") não conta o antigo');
select pg_temp.sair();

select * from finish();
rollback;
