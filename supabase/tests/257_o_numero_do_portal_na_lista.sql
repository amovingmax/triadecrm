-- =====================================================================
-- pgTAP — O número que a pessoa deu no portal, na lista de leads (migração
-- 20261208210000, que entrou na 20261210160000), Leads da Imova
--
-- O caso da Bia (07/12/2026): o aviso do chat chegou, mas a ficha dela tinha
-- outro número, e a lista só mostrava o da ficha. Este arquivo prova:
--   0. A lista tem as colunas de antes, na mesma ordem, e `telefone_no_portal`
--      no fim;
--   1. Com ficha de outro número, a gestão vê os dois: o da ficha
--      (`phone_e164`) e o do portal (`telefone_no_portal`);
--   2. O SDR vê o do portal mascarado, como o da ficha;
--   3. Contato apagado (90 dias): a coluna fica vazia;
--   4. Nada gravado muda.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(8);

insert into public.allowed_users (email, role, note) values
  ('p244.g@teste.local', 'gestor', 'pgTAP 257'),
  ('p244.s@teste.local', 'sdr', 'pgTAP 257');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024401'::uuid, 'p244.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000024402'::uuid, 'p244.s@teste.local', '{"full_name":"Sol SDR"}');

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

-- Um aviso de chat do webhook do Grupo OLX.
create function pg_temp.receber(p_chave text, p_ddd_tel text) returns uuid language plpgsql as $$
declare
  v jsonb;
begin
  execute 'set local role service_role';
  v := public.grupozap_lead_receber(p_chave,
         jsonb_build_object(
           'leadOrigin', 'Grupo OLX',
           'timestamp', to_char((now() - interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"'),
           'originLeadId', p_chave, 'originListingId', '2920024400', 'clientListingId', 'SA0244_IMOVA',
           'temperature', 'Baixa', 'transactionType', 'RENT',
           'name', 'Bia', 'email', 'bia.p244@teste.local',
           'ddd', left(p_ddd_tel, 2), 'phone', substr(p_ddd_tel, 3),
           'message', 'Olá, gostaria de ter mais informações [MENSAGEM DO CHAT] Ainda está disponível?',
           'extraData', jsonb_build_object('leadType', 'CONTACT_CHAT')));
  execute 'reset role';
  return (v ->> 'lead_id')::uuid;
end $$;

create temp table t244(chave text primary key, valor uuid);
grant select on t244 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t244 where chave = p_chave
$$;
grant execute on function pg_temp.id(text) to authenticated;
create function pg_temp.na_lista(p_id uuid) returns public.portal_leads_na_lista language sql stable as $$
  select * from public.portal_leads_na_lista where id = p_id
$$;
grant execute on function pg_temp.na_lista(uuid) to authenticated;

select pg_temp.virar('imova');

-- =====================================================================
-- 0. As colunas de antes, e a nova no fim
-- =====================================================================
select is((select string_agg(attname, ',' order by attnum) from pg_attribute
            where attrelid = 'public.portal_leads_na_lista'::regclass and attnum > 0 and not attisdropped),
  'id,origem,origem_no_portal,origin_lead_id,client_listing_id,origin_listing_id,anuncio_id,anuncio_no_canal_pro_id,organization_id,tipos,temperatura,transacao,lead_certo,mcmv,mensagem,link_historico,recebido_no_portal_em,recebido_em,situacao,responsavel_id,motivo_descarte,situacao_em,situacao_por,suprimido,ficha_nome,phone_e164,phone_is_masked,email,anuncio_codigo,anuncio_titulo,conversation_id,responsavel_nome,situacao_registrada,nome_no_portal,grupo,chegou_por,chegou_em,primeira_mensagem,primeira_mensagem_tipo,respondido_em,respondido_por_nome,contato_apagado_em,portal,telefone_no_portal,sem_retorno_motivo,etapa_slug,etapa_nome,negocio_status,motivo_perda',
  'a lista tem as colunas de antes, na mesma ordem, e o número do portal no fim');

-- =====================================================================
-- 1. Ficha com outro número: a gestão vê os dois
-- =====================================================================
insert into t244 values ('chat', pg_temp.receber('p244-chat', '84981990001'));
-- A ficha da pessoa é outra, com outro número (a Bia caiu na ficha de outro nome).
with o as (insert into public.organizations (name, phone_e164, source_id)
           values ('Keliane Teste 244', '+5584981990009', (select min(id) from public.sources)) returning id)
insert into t244 select 'ficha', id from o;
update public.portal_leads set organization_id = pg_temp.id('ficha') where id = pg_temp.id('chat');

select pg_temp.entrar('a0000000-0000-4000-8000-000000024401'::uuid, 'gestor');
select is((pg_temp.na_lista(pg_temp.id('chat'))).phone_e164, '+5584981990009',
  'o telefone da linha continua sendo o da ficha');
select is((pg_temp.na_lista(pg_temp.id('chat'))).telefone_no_portal, '+5584981990001',
  'e o número que a pessoa deu no portal vem à parte');
select is((pg_temp.na_lista(pg_temp.id('chat'))).nome_no_portal, 'Bia',
  'com o nome que ela deu no portal');
select pg_temp.sair();

-- =====================================================================
-- 2. O SDR vê o do portal mascarado
-- =====================================================================
select pg_temp.entrar('a0000000-0000-4000-8000-000000024402'::uuid, 'sdr');
select is((pg_temp.na_lista(pg_temp.id('chat'))).telefone_no_portal, app.mask_phone('+5584981990001'),
  'o SDR vê o número do portal mascarado');
select isnt((pg_temp.na_lista(pg_temp.id('chat'))).telefone_no_portal, '+5584981990001',
  'e não o número inteiro');
select pg_temp.sair();

-- =====================================================================
-- 3. Contato apagado: a coluna fica vazia
-- =====================================================================
delete from public.portal_lead_contatos where lead_id = pg_temp.id('chat');
select pg_temp.entrar('a0000000-0000-4000-8000-000000024401'::uuid, 'gestor');
select is((pg_temp.na_lista(pg_temp.id('chat'))).telefone_no_portal, null,
  'sem o contato do portal, sem número do portal');
select pg_temp.sair();

-- =====================================================================
-- 4. Nada gravado muda
-- =====================================================================
select is((select count(*)::int from information_schema.columns
            where table_schema = 'public' and table_name = 'portal_leads' and column_name = 'telefone_no_portal'),
  0, 'a tabela dos leads não ganhou coluna: o número é só da lista');

select * from finish();
rollback;
