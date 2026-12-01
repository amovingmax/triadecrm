-- =====================================================================
-- pgTAP — Os leads antigos não são chamados, nem pelo botão
-- (migração 20261201130000, Imova)
--
-- Prova:
--   1. a tela recebe a hora de corte (admin, gestor e SDR; leitura, nulo);
--   2. o lead com clique antes do corte: a prévia diz "lead_antigo" e o botão é
--      recusado, sem mensagem;
--   3. o lead depois do corte continua com o botão;
--   4. o antigo com conversa continua dizendo "já tem conversa";
--   5. a IA sozinha segue com "antes_de_ligar" para o antigo.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 219 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(10);

insert into public.allowed_users (email, role, note) values
  ('s219@teste.local', 'sdr', 'pgTAP 219'),
  ('l219@teste.local', 'leitura', 'pgTAP 219');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021902'::uuid, 's219@teste.local', '{"full_name":"Sara SDR"}'),
  ('a0000000-0000-4000-8000-000000021903'::uuid, 'l219@teste.local', '{"full_name":"Lia Leitura"}');
create function pg_temp.entrar(p_id uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999921900"')
 where key = 'whatsapp.envio';
update public.message_templates set meta_status = 'approved' where template_code = 'IMV-LEAD-PORTAL';
-- O corte: a IA chama sozinha desde ontem.
update public.app_settings set value = value || jsonb_build_object('desde', now() - interval '1 day')
 where key = 'ia.chamar_sozinha';
-- A janela aberta o tempo todo (o teste não depende da hora).
create or replace function app.janela_do_canal(p_channel app.channel, p_at timestamptz default now(),
                                               p_respondeu boolean default false)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('aberta', true, 'motivo', null, 'abre_em', null, 'fecha_em', null)
$$;

create temp table t219(chave text primary key, valor uuid);
grant select on t219 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t219 where chave = p_chave
$$;
with a as (
  insert into public.anuncios (tipo, negocio, titulo, bairro, cidade, area_total, preco_venda)
  values ('terreno', 'venda', 'Terreno à venda com 3.000 m² em Capim Macio', 'Capim Macio', 'Natal', 3000, 5500000)
  returning id)
insert into t219 select 'terreno', id from a;
create function pg_temp.lead(p_chave text, p_ha interval, p_tel text) returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.portal_leads (origem, origin_lead_id, tipos, anuncio_id, transacao, situacao,
                                   recebido_em, recebido_no_portal_em)
  values ('grupo_olx', 'pgtap-219-' || p_chave, '{PHONE_VIEW}', pg_temp.id('terreno'), 'SELL', 'novo',
          now() - p_ha, now() - p_ha)
  returning id into v;
  insert into public.portal_lead_contatos (lead_id, nome, telefone_e164, email)
  values (v, 'Pessoa ' || p_chave, p_tel, p_chave || '@teste.local');
  insert into t219 values (p_chave, v);
end $$;
select pg_temp.lead('antigo', interval '3 days', '+5584988219001');
select pg_temp.lead('novo', interval '2 hours', '+5584988219002');
select pg_temp.lead('antigo_com_conversa', interval '3 days', '+5584988219003');
insert into public.conversations (channel, business_number, peer_phone_e164, status)
values ('whatsapp'::app.channel, '+5584999921900', '+5584988219003', 'aguardando_parceiro');
update public.portal_leads
   set conversation_id = (select c.id from public.conversations c where c.peer_phone_e164 = '+5584988219003')
 where id = pg_temp.id('antigo_com_conversa');

-- 1. A hora de corte.
select pg_temp.entrar('a0000000-0000-4000-8000-000000021902'::uuid, 'sdr');
select is(public.chamar_com_ia_desde(),
          (select (value ->> 'desde')::timestamptz from public.app_settings where key = 'ia.chamar_sozinha'),
          'o SDR recebe a hora de corte');
select pg_temp.sair();
select pg_temp.entrar('a0000000-0000-4000-8000-000000021903'::uuid, 'leitura');
select is(public.chamar_com_ia_desde(), null, 'leitura recebe nulo');
select pg_temp.sair();

-- 2. O antigo.
select pg_temp.entrar('a0000000-0000-4000-8000-000000021902'::uuid, 'sdr');
select is(public.portal_lead_chamar_previa(pg_temp.id('antigo')) ->> 'motivo', 'lead_antigo',
          'a prévia do antigo diz por quê');
select is((public.portal_lead_chamar_previa(pg_temp.id('antigo')) ->> 'pode')::boolean, false,
          'e não pode');
select is(public.portal_lead_chamar(pg_temp.id('antigo'), 'Pessoa', 'no terreno de Capim Macio') ->> 'motivo',
          'lead_antigo', 'o botão do antigo é recusado');
select pg_temp.sair();
select is((select count(*)::int from public.conversations where peer_phone_e164 = '+5584988219001'), 0,
          'nada saiu para o antigo');

-- 3. O novo.
select pg_temp.entrar('a0000000-0000-4000-8000-000000021902'::uuid, 'sdr');
select is((public.portal_lead_chamar_previa(pg_temp.id('novo')) ->> 'pode')::boolean, true,
          'o novo continua podendo pelo botão');
select is(public.portal_lead_chamar(pg_temp.id('novo'), 'Pessoa', 'no terreno de Capim Macio') ->> 'ok',
          'true', 'e o botão do novo manda');

-- 4. O antigo com conversa.
select is(public.portal_lead_chamar_previa(pg_temp.id('antigo_com_conversa')) ->> 'motivo', 'ja_tem_conversa',
          'o antigo com conversa continua dizendo "já tem conversa"');
select pg_temp.sair();

-- 5. A IA sozinha.
select is(app.chamar_sozinha_impedimento(pg_temp.id('antigo')), 'antes_de_ligar',
          'a IA sozinha continua deixando o antigo de fora pelo mesmo corte');

select * from finish();
rollback;
