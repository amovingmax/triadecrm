-- =====================================================================
-- pgTAP — Leads: correções da revisão (migração 20261210180000), Leads da Imova
--
-- Prova: o lead antigo cuja pessoa escreveu depois da hora de corte espera
-- resposta ("novo", não "sem_retorno"); o antigo que só escreveu antes continua
-- sem retorno; o funil que andou DEPOIS que o lead chegou deixa o lead como
-- respondido (antigo ou recente), e o negócio que fechou ANTES (a pessoa que
-- volta) não muda nada; o lead com o número da conversa de treino não aparece,
-- mesmo sem a conversa gravada; uma hora de corte digitada errado não quebra a
-- lista. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(12);

insert into public.allowed_users (email, role, note) values
  ('p259.g@teste.local', 'gestor', 'pgTAP 259'),
  ('p259.s@teste.local', 'sdr', 'pgTAP 259');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025901'::uuid, 'p259.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000025902'::uuid, 'p259.s@teste.local', '{"full_name":"Sol SDR"}');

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
           'originLeadId', p_chave, 'originListingId', '2920025900', 'clientListingId', 'SA0259_IMOVA',
           'temperature', 'Baixa', 'transactionType', 'RENT',
           'name', 'Pessoa ' || p_chave, 'email', p_chave || '@teste.local',
           'ddd', left(p_ddd_tel, 2), 'phone', substr(p_ddd_tel, 3),
           'message', 'Olá [MENSAGEM DO CHAT] Ainda está disponível?',
           'extraData', jsonb_build_object('leadType', 'CONTACT_CHAT')));
  execute 'reset role';
  return (v ->> 'lead_id')::uuid;
end $$;

create temp table t259(chave text primary key, valor uuid);
grant select on t259 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t259 where chave = p_chave
$$;
grant execute on function pg_temp.id(text) to authenticated;
create function pg_temp.na_lista(p_id uuid) returns public.portal_leads_na_lista language sql stable as $$
  select * from public.portal_leads_na_lista where id = p_id
$$;
grant execute on function pg_temp.na_lista(uuid) to authenticated;
create function pg_temp.gestor() returns void language sql as $$
  select pg_temp.entrar('a0000000-0000-4000-8000-000000025901'::uuid, 'gestor')
$$;
-- Uma conversa de WhatsApp com a mensagem do cliente e, se p_resposta, a resposta da equipe.
create function pg_temp.conversa(p_tel text, p_resposta boolean) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, status)
  values ('whatsapp'::app.channel, '+5584999925900', p_tel, 'aguardando_nos') returning id into v;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v, 'in', 'text', 'received', 'Oi, ainda está disponível?', 'system', 'crm', now() - interval '9 days');
  if p_resposta then
    -- A porteira de envio não é o assunto aqui: a resposta entra como se já tivesse saído.
    set local session_replication_role = replica;
    insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, sent_by, created_at)
    values (v, 'out', 'text', 'sent', 'Está sim!', 'human', 'crm', 'a0000000-0000-4000-8000-000000025901',
            now() - interval '9 days' + interval '1 minute');
    set local session_replication_role = origin;
  end if;
  return v;
end $$;

select pg_temp.virar('imova');
-- A IA passou a chamar sozinha há 5 dias: o que veio antes é antigo.
insert into public.app_settings (key, value, description)
values ('ia.chamar_sozinha', jsonb_build_object('desde', now() - interval '5 days'), 'pgTAP 259')
on conflict (key) do update set value = public.app_settings.value || jsonb_build_object('desde', now() - interval '5 days');

-- Uma conversa de WhatsApp só com mensagens do cliente, há p_ha.
create function pg_temp.so_cliente(p_tel text, p_ha interval) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, status)
  values ('whatsapp'::app.channel, '+5584999925900', p_tel, 'aguardando_nos') returning id into v;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v, 'in', 'text', 'received', 'Oi, ainda está disponível?', 'system', 'crm', now() - p_ha);
  return v;
end $$;
-- Uma ficha com o negócio do funil de Clientes na etapa p_etapa.
create function pg_temp.ficha(p_nome text, p_tel text, p_etapa text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.organizations (name, phone_e164, source_id)
  values (p_nome, p_tel, (select min(id) from public.sources)) returning id into v;
  insert into public.deals (organization_id, pipeline_id, stage_id, next_action_at, lost_reason_id)
  select v, p.id, s.id, now() + interval '1 day',
         case when p_etapa = 'perdido' then (select id from public.lost_reasons where is_active order by position, id limit 1) end
    from public.pipelines p join public.stages s on s.pipeline_id = p.id and s.slug = p_etapa
   where p.slug = 'produtor';
  return v;
end $$;

select pg_temp.virar('imova');
insert into public.app_settings (key, value, description)
values ('ia.chamar_sozinha', jsonb_build_object('desde', now() - interval '5 days'), 'pgTAP 259')
on conflict (key) do update set value = public.app_settings.value || jsonb_build_object('desde', now() - interval '5 days');

-- =====================================================================
-- 1. Quem escreveu depois da hora de corte espera resposta
-- =====================================================================
insert into t259 values ('voltou', pg_temp.receber('p259-voltou', '84981990201', now() - interval '10 days'));
insert into t259 values ('conv_voltou', pg_temp.so_cliente('+5584981990201', interval '1 hour'));
insert into t259 values ('calado', pg_temp.receber('p259-calado', '84981990202', now() - interval '10 days'));
insert into t259 values ('conv_calado', pg_temp.so_cliente('+5584981990202', interval '9 days'));

select pg_temp.gestor();
select is((pg_temp.na_lista(pg_temp.id('voltou'))).situacao, 'novo',
          'o antigo que escreveu hoje no WhatsApp espera resposta');
select is((pg_temp.na_lista(pg_temp.id('voltou'))).sem_retorno_motivo, null, 'sem o motivo de sem retorno');
select is((pg_temp.na_lista(pg_temp.id('calado'))).situacao, 'sem_retorno',
          'o antigo que só escreveu antes da hora de corte continua sem retorno');
select pg_temp.sair();

-- =====================================================================
-- 2. O funil que andou depois que o lead chegou
-- =====================================================================
insert into t259 values ('ficha_antiga', pg_temp.ficha('Ana Antiga 259', '+5584981990211', 'demonstracao_marcada'));
insert into t259 values ('ficha_recente', pg_temp.ficha('Rui Recente 259', '+5584981990212', 'demonstracao_marcada'));
insert into t259 values ('ficha_volta', pg_temp.ficha('Vó Volta 259', '+5584981990213', 'perdido'));
-- O "Não quis" foi há 3 dias; a pessoa escreve de novo há 1 hora.
update public.deals set entered_stage_at = now() - interval '3 days', lost_at = now() - interval '3 days'
 where organization_id = pg_temp.id('ficha_volta');
insert into t259 values ('antiga', pg_temp.receber('p259-antiga', '84981990211', now() - interval '10 days'));
insert into t259 values ('recente', pg_temp.receber('p259-recente', '84981990212', now() - interval '1 hour'));
insert into t259 values ('volta', pg_temp.receber('p259-volta', '84981990213', now() - interval '1 hour'));
update public.portal_leads set organization_id = pg_temp.id('ficha_antiga') where id = pg_temp.id('antiga');
update public.portal_leads set organization_id = pg_temp.id('ficha_recente') where id = pg_temp.id('recente');
update public.portal_leads set organization_id = pg_temp.id('ficha_volta') where id = pg_temp.id('volta');

select pg_temp.gestor();
select is((pg_temp.na_lista(pg_temp.id('antiga'))).situacao, 'respondido',
          'o antigo com visita marcada depois dele não fica sem retorno');
select is((pg_temp.na_lista(pg_temp.id('antiga'))).etapa_nome, 'Visita marcada', 'e diz a etapa');
select is((pg_temp.na_lista(pg_temp.id('recente'))).situacao, 'respondido',
          'o recente com visita marcada depois dele não fica sem resposta');
select is((pg_temp.na_lista(pg_temp.id('recente'))).situacao_registrada, 'novo', 'e nada gravado muda');
select is((pg_temp.na_lista(pg_temp.id('volta'))).situacao, 'novo',
          'quem volta depois de um "Não quis" espera resposta');
select is((pg_temp.na_lista(pg_temp.id('volta'))).negocio_status, 'lost', 'com o funil de antes na lista');
select pg_temp.sair();

-- =====================================================================
-- 3. O número da conversa de treino, mesmo sem a conversa gravada
-- =====================================================================
insert into t259 values ('conv_treino', pg_temp.so_cliente('+5584981990221', interval '2 hours'));
insert into public.app_settings (key, value, description)
values ('ia.atendente', jsonb_build_object('conversa_de_treino', pg_temp.id('conv_treino')), 'pgTAP 259')
on conflict (key) do update set value = public.app_settings.value || jsonb_build_object('conversa_de_treino', pg_temp.id('conv_treino'));
insert into t259 values ('treino', pg_temp.receber('p259-treino', '84981990221', now() - interval '1 hour'));
update public.portal_leads set conversation_id = null where id = pg_temp.id('treino');

select pg_temp.gestor();
select is((select count(*)::int from public.portal_leads_na_lista where id = pg_temp.id('treino')), 0,
          'o lead com o número da conversa de treino não aparece, mesmo sem a conversa gravada');
select pg_temp.sair();

-- =====================================================================
-- 4. A hora de corte digitada errado não quebra a lista
-- =====================================================================
update public.app_settings set value = value || '{"desde": "em breve"}'::jsonb where key = 'ia.chamar_sozinha';
select pg_temp.gestor();
select lives_ok($$ select count(*) from public.portal_leads_na_lista $$,
                'com "em breve" no lugar da data, a lista abre');
select is((pg_temp.na_lista(pg_temp.id('calado'))).situacao, 'novo',
          'e, sem hora de corte, ninguém fica sem retorno');
select pg_temp.sair();

select * from finish();
rollback;
