-- =====================================================================
-- pgTAP — WhatsApp de outros países
--         (migração 20261201220000_whatsapp_de_outros_paises.sql)
--
-- O que este arquivo prova:
--   A. O cadastro rápido aceita o número de outro país escrito com "+" e o
--      código do país, guarda em E.164 e não deixa cadastrar o mesmo número duas
--      vezes. Sem o "+", o número continua sendo lido como do Brasil.
--   B. A ficha, a pessoa ligada ao parceiro e a busca aceitam o mesmo número.
--   C. A mensagem sai: o modelo enviado pela ficha abre a conversa com o número
--      de fora e entra na fila do WhatsApp.
--   D. O número do Brasil não mudou.
--
-- Escopo pelos ids e telefones deste arquivo. Roda em transação e desfaz.
-- =====================================================================
begin;
select plan(17);

update public.app_settings
   set value = value || '{"lead_automatico": false, "distribuicao_automatica": false, "ausencia_ativa": false}'::jsonb
 where key = 'atendimento';

create function pg_temp.entrar(p_uid uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.entrar_como_worker() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.gestor() returns uuid language sql as $$
  select 'a0000000-0000-4000-8000-00000000f224'::uuid
$$;
create function pg_temp.categoria() returns int language sql as $$
  select id from public.categories where is_active order by id limit 1
$$;
create function pg_temp.fonte() returns int language sql as $$
  select id from public.sources where slug = 'captura_campo'
$$;
create table pg_temp.r (chave text primary key, valor jsonb);
grant select, insert on pg_temp.r to authenticated, service_role;
create function pg_temp.v(p_chave text) returns jsonb language sql as $$
  select valor from pg_temp.r where chave = p_chave
$$;
create function pg_temp.org_id(p_chave text) returns uuid language sql as $$
  select (valor ->> 'organization_id')::uuid from pg_temp.r where chave = p_chave
$$;

-- A janela do canal fica aberta: o teste prova o número, não o relógio.
create or replace function app.janela_do_canal(p_channel app.channel,
                                               p_at timestamptz default now(),
                                               p_respondeu boolean default false)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('aberta', true, 'motivo', null, 'abre_em', null,
                            'fecha_em', now() + interval '4 hours')
$$;

insert into public.allowed_users (email, role, note) values
  ('w224.gestor@teste.local', 'gestor', 'pgTAP outros países');
insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.gestor(), 'w224.gestor@teste.local', '{"full_name":"Gestor W224"}');

update public.message_templates set meta_status = 'approved', meta_template_name = 'aeb_abr_a_v1', is_active = true
 where template_code = 'AEB-ABR-A';
update public.app_settings set value = jsonb_set(value, '{inicio}', '"2026-09-04"') where key = 'cadencia.tetos';
select pg_temp.entrar_como_worker();
select public.wa_numero_configurar('+5584999994600', '109876', '554433', 'Komune', 'GREEN');
select pg_temp.sair();


-- =====================================================================
-- A · O cadastro rápido
-- =====================================================================
select pg_temp.entrar(pg_temp.gestor(), 'gestor');
insert into pg_temp.r values ('franca',
  public.quick_create_organization('W224 Neusa LOJA 1', pg_temp.categoria(), '+33 6 95 38 68 29', pg_temp.fonte()));
insert into pg_temp.r values ('franca_de_novo',
  public.quick_create_organization('W224 Neusa repetida', pg_temp.categoria(), '+33695386829', pg_temp.fonte()));
insert into pg_temp.r values ('sem_mais',
  public.quick_create_organization('W224 Sem o mais', pg_temp.categoria(), '33 6 95 38 68 29', pg_temp.fonte()));
insert into pg_temp.r values ('curto',
  public.quick_create_organization('W224 Curto', pg_temp.categoria(), '+33 6 95', pg_temp.fonte()));
select pg_temp.sair();

select is(pg_temp.v('franca') ->> 'created', 'true', 'A: número da França com + cria a ficha');
select is((select phone_e164 from public.organizations where id = pg_temp.org_id('franca')),
  '+33695386829', 'A: guardado em E.164, sem espaço');
select is(pg_temp.v('franca_de_novo') ->> 'reason', 'telefone_ja_cadastrado',
  'A: o mesmo número de fora, escrito de outro jeito, não vira segunda ficha');
select is(pg_temp.v('franca_de_novo') ->> 'existing_id', pg_temp.v('franca') ->> 'organization_id',
  'A: e a recusa aponta para a ficha da Neusa');
select is(pg_temp.v('sem_mais') ->> 'reason', 'telefone_invalido',
  'A: sem o +, o número é lido como do Brasil (DDD 33) e não fecha');
select is(pg_temp.v('curto') ->> 'reason', 'telefone_invalido',
  'A: número de fora curto demais é recusado');


-- =====================================================================
-- B · A ficha, a pessoa ligada e a busca
-- =====================================================================
insert into public.organizations (id, name, phone_e164, source_id) values
  ('c0000000-0000-4000-8000-00000000f224', 'W224 Portugal', '+351 912 345 678', pg_temp.fonte());
select is((select phone_e164 from public.organizations where id = 'c0000000-0000-4000-8000-00000000f224'),
  '+351912345678', 'B: a ficha grava o número de Portugal em E.164');

insert into public.contacts (id, full_name, phone_e164) values
  ('c1000000-0000-4000-8000-00000000f224', 'W224 Pessoa dos EUA', '+1 (415) 555-0100');
select is((select phone_e164 from public.contacts where id = 'c1000000-0000-4000-8000-00000000f224'),
  '+14155550100', 'B: a pessoa ligada ao parceiro também aceita número de fora');

select throws_ok($$
  insert into public.organizations (name, phone_e164, source_id)
  values ('W224 Sem o mais', '351 912 345 678', (select id from public.sources where slug = 'captura_campo')) $$,
  '23514', NULL, 'B: sem o +, número de fora continua recusado pela ficha');

select pg_temp.entrar(pg_temp.gestor(), 'gestor');
select ok(exists (select 1 from public.search_organizations(q => '+33 6 95 38 68 29', p_limit => 5) s
                   where s.id = pg_temp.org_id('franca')),
  'B: a busca acha a ficha pelo número de fora, digitado com espaços');
select pg_temp.sair();


-- =====================================================================
-- C · A mensagem sai para o número de fora
-- =====================================================================
select pg_temp.entrar(pg_temp.gestor(), 'gestor');
insert into pg_temp.r values ('envio', public.wa_enviar_modelo(pg_temp.org_id('franca'),
  (select id from public.message_templates where template_code = 'AEB-ABR-A'),
  '{"nome":"Neusa","empresa":"LOJA 1","origem":"Contato pessoal","detalhe":"loja"}'));
select pg_temp.sair();

select ok(pg_temp.v('envio') ->> 'conversation_id' is not null, 'C: o modelo pela ficha abre a conversa');
select is((select peer_phone_e164 from public.conversations
            where id = (pg_temp.v('envio') ->> 'conversation_id')::uuid),
  '+33695386829', 'C: a conversa é com o número da França');
select is((select organization_id from public.conversations
            where id = (pg_temp.v('envio') ->> 'conversation_id')::uuid),
  pg_temp.org_id('franca'), 'C: e fica ligada à ficha da Neusa');
select is((select status::text from public.messages
            where conversation_id = (pg_temp.v('envio') ->> 'conversation_id')::uuid
              and direction = 'out' order by created_at desc limit 1),
  'queued', 'C: a mensagem entra na fila do WhatsApp');


-- =====================================================================
-- D · O Brasil não mudou
-- =====================================================================
select is(app.normalize_phone_br('+55 84 99999-1234'), '+5584999991234', 'D: com +55 segue a regra do Brasil');
select is(app.normalize_phone_br('(84) 99999-1234'), '+5584999991234', 'D: sem o +, DDD e número, como sempre');
select is(app.normalize_phone_br('+55 84 89999-1234'), null, 'D: +55 com número que não fecha continua recusado');

select * from finish();
rollback;
