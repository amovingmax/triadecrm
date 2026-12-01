-- =====================================================================
-- pgTAP — A IA chama sozinha quem pediu contato no portal e não escreveu
-- (migração 20261201120000, Imova)
--
-- Prova:
--   1. a chave nasce ligada, com a espera, o teto e as frases certas, e o
--      relógio está no pg_cron;
--   2. o botão não mudou: a permissão e o "ja_tem_conversa" continuam, e a
--      prévia usa a frase certa do anúncio;
--   3. fora do horário, a IA espera o horário abrir e nem cria a ficha;
--   4. no horário, chama sozinha: o modelo vai para a fila como mensagem
--      automática, com o primeiro nome e o trecho do imóvel; o lead fica ligado
--      à conversa, em atendimento, sem pessoa como responsável; a ficha ganha
--      "A IA chamou sozinha"; a IA atende a resposta;
--   5. o teto do dia segura o resto para depois;
--   6. não chama: antes da espera, antes da chave, a equipe já mexeu, quem já
--      conversa com esse número, o par do WhatsApp com outro número depois de
--      "Ligar", Parceiro, sem nome, suprimido; nem duas vezes;
--   7. desligada, não faz nada;
--   8. só admin, gestor e SDR leem o registro.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 218 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(43);

insert into public.allowed_users (email, role, note) values
  ('a218@teste.local', 'admin', 'pgTAP 218'),
  ('s218@teste.local', 'sdr', 'pgTAP 218'),
  ('l218@teste.local', 'leitura', 'pgTAP 218');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021801'::uuid, 'a218@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000021802'::uuid, 's218@teste.local', '{"full_name":"Sara SDR"}'),
  ('a0000000-0000-4000-8000-000000021803'::uuid, 'l218@teste.local', '{"full_name":"Lia Leitura"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000021801'::uuid $$;
create function pg_temp.sara() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000021802'::uuid $$;
create function pg_temp.lia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000021803'::uuid $$;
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

-- ---------------------------------------------------------------------
-- 1. A chave e o relógio
-- ---------------------------------------------------------------------
select is((select jsonb_build_array(value -> 'ligada', value -> 'espera_min', value -> 'dias_maximos',
                                    value -> 'maximo_por_dia', (value ->> 'desde') is not null)
             from public.app_settings where key = 'ia.chamar_sozinha'),
          '[true, 10, 4, 20, true]'::jsonb,
          'a chave nasce ligada: 10 min de espera, até 4 dias, 20 por dia, com a hora de ligar');
select is((select value -> 'frases' ->> 'PT0001_IMOVA' from public.app_settings where key = 'ia.chamar_sozinha'),
          'no repasse da loja de plantas em Ponta Negra', 'o PT0001 tem a frase certa');
select is((select count(*)::int from cron.job where jobname = 'chamar_sozinha' and schedule = '* * * * *'), 1,
          'o relógio roda a cada minuto');

-- O WhatsApp configurado, sem as automáticas, a IA ligada com os clientes e o
-- modelo aprovado.
update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999921800"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
insert into public.app_settings (key, value) values ('ia.atendente', '{"ligada": true, "modo": "clientes"}')
on conflict (key) do update set value = public.app_settings.value || '{"ligada": true, "modo": "clientes"}';
update public.message_templates set meta_status = 'approved', category = 'marketing'
 where template_code = 'IMV-LEAD-PORTAL';
-- A chave ligada há dois dias (a migração liga "agora", o começo desta transação).
update public.app_settings set value = value || jsonb_build_object('desde', now() - interval '2 days')
 where key = 'ia.chamar_sozinha';

-- A janela do canal: fechada primeiro (a noite), depois aberta. Só nesta transação.
create or replace function app.janela_do_canal(p_channel app.channel, p_at timestamptz default now(),
                                               p_respondeu boolean default false)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('aberta', false, 'motivo', 'depois_do_fechamento',
                            'abre_em', '2030-01-07 08:00:00-03'::timestamptz, 'fecha_em', null)
$$;

create temp table t218(chave text primary key, valor uuid);
grant select on t218 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t218 where chave = p_chave
$$;

-- Os anúncios: o terreno de Capim Macio, a sala de aluguel e o repasse (casa no CRM).
with a as (
  insert into public.anuncios (tipo, negocio, titulo, bairro, cidade, area_total, preco_venda)
  values ('terreno', 'venda', 'Terreno à venda com 3.000 m² em Capim Macio', 'Capim Macio', 'Natal', 3000, 5500000)
  returning id)
insert into t218 select 'terreno', id from a;
with a as (
  insert into public.anuncios (tipo, negocio, titulo, bairro, cidade, area_util, preco_aluguel)
  values ('sala_comercial', 'aluguel', 'Sala comercial 19m² no Brisa Mall', 'Ponta Negra', 'Natal', 19, 1600)
  returning id)
insert into t218 select 'sala', id from a;
with a as (
  insert into public.anuncios (tipo, negocio, titulo, bairro, cidade, quartos, preco_venda)
  values ('casa', 'venda', 'Repasse Loja de Plantas + Casa Anexa', 'Ponta Negra', 'Natal', 2, 120000)
  returning id)
insert into t218 select 'repasse', id from a;
update public.app_settings
   set value = jsonb_set(value, array['frases', (select codigo from public.anuncios where id = pg_temp.id('repasse'))],
                         '"no repasse da loja de plantas em Ponta Negra"')
 where key = 'ia.chamar_sozinha';

create function pg_temp.lead(p_chave text, p_tipos text[], p_portal text, p_anuncio uuid, p_nome text,
                             p_tel text, p_ha interval default interval '15 minutes',
                             p_situacao text default 'novo')
returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.portal_leads (origem, origin_lead_id, tipos, portal, anuncio_id, transacao, situacao,
                                   recebido_em, recebido_no_portal_em)
  values ('grupo_olx', 'pgtap-218-' || p_chave, p_tipos, p_portal, p_anuncio, 'SELL', p_situacao,
          now() - p_ha, now() - p_ha)
  returning id into v;
  insert into public.portal_lead_contatos (lead_id, nome, telefone_e164, email)
  values (v, p_nome, p_tel, p_chave || '@teste.local');
  insert into t218 values (p_chave, v);
end $$;

-- Os que a IA deve chamar.
select pg_temp.lead('maria', '{PHONE_VIEW}', 'zap', pg_temp.id('terreno'), 'MARIA CLARA', '+5584988218001');
select pg_temp.lead('joao', '{CONTACT_CHAT}', null, pg_temp.id('repasse'), 'joão pedro', '+5584988218002',
                    interval '20 minutes');
-- Os que ela não deve chamar.
select pg_temp.lead('cedo', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Caio', '+5584988218003',
                    interval '3 minutes');
select pg_temp.lead('antes', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Bia', '+5584988218004',
                    interval '3 days');
select pg_temp.lead('mexido', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Rita', '+5584988218005',
                    interval '15 minutes', 'em_atendimento');
select pg_temp.lead('jafala', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Davi', '+5584988218006');
select pg_temp.lead('ligou', '{PHONE_VIEW}', 'olx', pg_temp.id('sala'), 'Iara', '+5584988218007');
select pg_temp.lead('parceiro', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Janio', '+5584988218009');
select pg_temp.lead('semnome', '{PHONE_VIEW}', null, pg_temp.id('terreno'), '1234', '+5584988218010');
select pg_temp.lead('suprimido', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Sofia', '+5584988218011');

-- Davi já conversa com a Imova pelo mesmo número (escreveu há 5 min).
insert into public.conversations (channel, business_number, peer_phone_e164, status)
values ('whatsapp'::app.channel, '+5584999921800', '+5584988218006', 'aguardando_parceiro');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
select c.id, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status, 'Oi, vi o terreno',
       'system', now() - interval '5 minutes'
  from public.conversations c where c.peer_phone_e164 = '+5584988218006';
-- Iara tocou em "Ligar" e escreveu no WhatsApp de outro número, no mesmo minuto.
insert into public.conversations (channel, business_number, peer_phone_e164, status)
values ('whatsapp'::app.channel, '+5584999921800', '+5584988218008', 'aguardando_parceiro');
insert into public.portal_leads (origem, origin_lead_id, tipos, anuncio_id, situacao, recebido_em, conversation_id)
values ('whatsapp', 'pgtap-218-par', '{WHATSAPP_DO_PORTAL}', pg_temp.id('sala'), 'novo', now() - interval '14 minutes',
        (select c.id from public.conversations c where c.peer_phone_e164 = '+5584988218008'));
-- Janio é Parceiro Colaborador: a ficha pelo telefone (o lead não está ligado a ela).
select app.portal_lead_ligar_ficha(pg_temp.id('parceiro'), '+5584988218009', null, 'Janio', 'SELL', 'pgTAP 218');
insert into public.consultoria (organization_id, tipo)
select organization_id, 'colaborador' from public.portal_leads where id = pg_temp.id('parceiro');
update public.portal_leads set organization_id = null where id = pg_temp.id('parceiro');
-- Sofia pediu para não ser contatada.
insert into public.suppression_list (hash, kind, reason)
values (app.sha256_hex(app.normalize_phone_br('+5584988218011')), 'phone', 'pgTAP 218');

-- ---------------------------------------------------------------------
-- 2. O botão continua o mesmo, e a prévia usa a frase certa
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.lia(), 'leitura');
select is(public.portal_lead_chamar(pg_temp.id('maria'), 'Maria', 'no terreno') ->> 'motivo', 'sem_permissao',
          'o botão continua só de admin, gestor e SDR');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.sara(), 'sdr');
select is(public.portal_lead_chamar_previa(pg_temp.id('joao')) ->> 'imovel_visto',
          'no repasse da loja de plantas em Ponta Negra, no OLX',
          'a prévia do botão usa a frase certa do anúncio (e a OLX do chat)');
select is(public.portal_lead_chamar_previa(pg_temp.id('maria')) ->> 'imovel_visto',
          'no terreno de 3.000 m² em Capim Macio, no ZAP Imóveis',
          'sem frase certa, o trecho de sempre');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 3. Fora do horário: espera
-- ---------------------------------------------------------------------
create temp table r218 as select app.chamar_sozinha_rodar() as r;
select is((select r ->> 'enviados' from r218), '0', 'à noite nada sai');
select is((select jsonb_build_array(s.situacao, s.motivo, s.proxima_em = '2030-01-07 08:00:00-03'::timestamptz)
             from public.portal_lead_chamadas_sozinhas s where s.lead_id = pg_temp.id('maria')),
          '["esperando", "fora_do_horario", true]'::jsonb,
          'quem pode ser chamado espera o horário abrir');
select is((select organization_id from public.portal_leads where id = pg_temp.id('maria')), null,
          'e a ficha nem nasce antes da hora');

-- ---------------------------------------------------------------------
-- 6. Quem não é chamado (decidido já na primeira rodada)
-- ---------------------------------------------------------------------
select is((select count(*)::int from public.portal_lead_chamadas_sozinhas
            where lead_id in (pg_temp.id('cedo'), pg_temp.id('antes'), pg_temp.id('mexido'))), 0,
          'antes dos 10 min, antes da chave e com a equipe já mexendo: nem entra na conta');
select is(app.chamar_sozinha_impedimento(pg_temp.id('antes')), 'antes_de_ligar', 'o lead de antes da chave fica com o botão');
select is(app.chamar_sozinha_impedimento(pg_temp.id('mexido')), 'equipe_ja_mexeu', 'o lead que a equipe já pegou não é chamado');
select is((select jsonb_object_agg(t.chave, s.situacao || ':' || s.motivo)
             from public.portal_lead_chamadas_sozinhas s join t218 t on t.valor = s.lead_id
            where t.chave in ('jafala', 'ligou', 'parceiro', 'semnome', 'suprimido')),
          jsonb_build_object('jafala', 'desistiu:ja_fala_com_esse_numero',
                             'ligou', 'desistiu:provavel_mesmo_contato',
                             'parceiro', 'desistiu:e_parceiro',
                             'semnome', 'desistiu:sem_nome',
                             'suprimido', 'desistiu:suprimido'),
          'já conversa, par do WhatsApp depois de "Ligar", Parceiro, sem nome e suprimido ficam com a equipe');
select is((select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
            where c.peer_phone_e164 like '+55849882180%' and m.direction = 'out'::app.msg_direction), 0,
          'nada saiu');

-- ---------------------------------------------------------------------
-- 4 e 5. No horário, com o teto do dia em 1
-- ---------------------------------------------------------------------
create or replace function app.janela_do_canal(p_channel app.channel, p_at timestamptz default now(),
                                               p_respondeu boolean default false)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('aberta', true, 'motivo', null, 'abre_em', null, 'fecha_em', null)
$$;
-- O horário abriu.
update public.portal_lead_chamadas_sozinhas set proxima_em = now() - interval '1 minute'
 where situacao = 'esperando';
update public.app_settings set value = value || '{"maximo_por_dia": 1}' where key = 'ia.chamar_sozinha';

create temp table r218b as select app.chamar_sozinha_rodar() as r;
select is((select jsonb_build_array(r -> 'enviados', r -> 'esperando', r -> 'erros') from r218b),
          '[1, 1, 0]'::jsonb, 'com o teto em 1: uma sai, a outra espera, nenhum erro');
select is((select jsonb_build_array(s.situacao, s.motivo, s.proxima_em > now())
             from public.portal_lead_chamadas_sozinhas s where s.lead_id = pg_temp.id('maria')),
          '["esperando", "teto_do_dia", true]'::jsonb,
          'a mais recente fica para depois do teto (a mais antiga vai primeiro)');

create temp table m218 as
select s.lead_id, s.message_id, s.conversation_id, m.body, m.type::text as tipo, m.status::text as status,
       m.author_kind::text as autor, m.template_params
  from public.portal_lead_chamadas_sozinhas s
  join public.messages m on m.id = s.message_id
 where s.situacao = 'enviado';
select is((select body from m218 where lead_id = pg_temp.id('joao')),
          'Olá, João! Aqui é da Imova. Vimos seu interesse no repasse da loja de plantas em Ponta Negra, no OLX. Posso te passar mais informações?',
          'o João recebe o modelo com o primeiro nome e a frase certa do repasse');
select is((select jsonb_build_array(tipo, status, autor) from m218 where lead_id = pg_temp.id('joao')),
          '["template", "queued", "bot_fixed"]'::jsonb, 'o modelo vai para a fila como mensagem automática');
select is((select template_params from m218 where lead_id = pg_temp.id('joao')),
          '{"nome": "João", "imovel_visto": "no repasse da loja de plantas em Ponta Negra, no OLX"}'::jsonb,
          'as duas variáveis do modelo');
select is((select c.peer_phone_e164 from public.conversations c
            where c.id = (select conversation_id from m218 where lead_id = pg_temp.id('joao'))),
          '+5584988218002', 'a conversa é com o telefone do portal');
select is((select jsonb_build_array(l.conversation_id = (select conversation_id from m218 where lead_id = pg_temp.id('joao')),
                                    l.situacao, l.responsavel_id is null, l.situacao_por is null,
                                    l.organization_id is not null)
             from public.portal_leads l where l.id = pg_temp.id('joao')),
          '[true, "em_atendimento", true, true, true]'::jsonb,
          'o lead fica ligado à conversa, em atendimento, com ficha e sem pessoa como responsável');
select is((select a.body from public.activities a
            where a.metadata ->> 'portal_lead_id' = pg_temp.id('joao')::text
              and a.metadata ->> 'origin' = 'ia_chamou_sozinha'),
          'A IA chamou sozinha o lead do portal: "Olá, João! Aqui é da Imova. Vimos seu interesse no repasse da loja de plantas em Ponta Negra, no OLX. Posso te passar mais informações?"',
          'a ficha conta que a IA chamou sozinha');
select is((select jsonb_build_array(actor_id is null, actor_role, new_data ? 'chamado_sozinho_pela_ia')
             from public.audit_log where table_name = 'portal_leads' and row_id = pg_temp.id('joao')::text
              and new_data ? 'chamado_sozinho_pela_ia'),
          '[true, "system", true]'::jsonb, 'a auditoria registra o sistema, não uma pessoa');
select is(app.ia_atende((select conversation_id from m218 where lead_id = pg_temp.id('joao'))), true,
          'quando o cliente responder, a IA atende');
select is((select (r ->> 'ligada')::boolean from r218b), true, 'a rodada diz que está ligada');

-- A rodada seguinte, com o teto de volta e a hora da Maria chegando.
update public.app_settings set value = value || '{"maximo_por_dia": 20}' where key = 'ia.chamar_sozinha';
select is((app.chamar_sozinha_rodar() ->> 'enviados'), '0', 'antes da hora marcada, a Maria ainda espera');
update public.portal_lead_chamadas_sozinhas set proxima_em = now() - interval '1 minute'
 where lead_id = pg_temp.id('maria');
select is((app.chamar_sozinha_rodar() ->> 'enviados'), '1', 'na hora marcada, a Maria é chamada');
select is((select m.body from public.messages m
            where m.id = (select s.message_id from public.portal_lead_chamadas_sozinhas s where s.lead_id = pg_temp.id('maria'))),
          'Olá, Maria! Aqui é da Imova. Vimos seu interesse no terreno de 3.000 m² em Capim Macio, no ZAP Imóveis. Posso te passar mais informações?',
          'com o trecho de sempre do terreno e o portal do aviso');
select is((select jsonb_build_array(situacao, tentativas)
             from public.portal_lead_chamadas_sozinhas where lead_id = pg_temp.id('maria')),
          '["enviado", 1]'::jsonb, 'o registro conta uma tentativa de envio (esperar o horário e o teto não conta)');

-- Nem duas vezes.
select is((app.chamar_sozinha_rodar() ->> 'enviados'), '0', 'a rodada seguinte não manda de novo');
select is((select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
            where c.peer_phone_e164 in ('+5584988218001', '+5584988218002') and m.direction = 'out'::app.msg_direction), 2,
          'uma mensagem para cada um');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.portal_lead_chamar(pg_temp.id('maria'), 'Maria', 'no terreno de Capim Macio') ->> 'motivo',
          'ja_tem_conversa', 'depois da IA, o botão encontra a conversa');
select pg_temp.sair();

-- O que ainda não deu 10 min é chamado quando der.
update public.portal_leads set recebido_em = now() - interval '11 minutes',
                               recebido_no_portal_em = now() - interval '11 minutes'
 where id = pg_temp.id('cedo');
select is((app.chamar_sozinha_rodar() ->> 'enviados'), '1', 'passados os 10 min, quem chegou depois também é chamado');
select is((select count(*)::int from public.portal_lead_chamadas_sozinhas
            where lead_id in (pg_temp.id('antes'), pg_temp.id('mexido'))), 0,
          'o de antes da chave e o da equipe continuam fora');

-- A falha passageira da porteira: tenta de novo; a terceira desiste.
select pg_temp.lead('falha', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Lia', '+5584988218012');
update public.message_templates set meta_status = 'pending' where template_code = 'IMV-LEAD-PORTAL';
select is((app.chamar_sozinha_rodar() ->> 'esperando'), '1', 'modelo em revisão na Meta: espera e tenta de novo');
select is((select jsonb_build_array(situacao, motivo, tentativas)
             from public.portal_lead_chamadas_sozinhas where lead_id = pg_temp.id('falha')),
          '["esperando", "modelo_pending", 1]'::jsonb, 'com o motivo e a tentativa');
update public.portal_lead_chamadas_sozinhas set proxima_em = now() - interval '1 minute' where lead_id = pg_temp.id('falha');
select app.chamar_sozinha_rodar();
update public.portal_lead_chamadas_sozinhas set proxima_em = now() - interval '1 minute' where lead_id = pg_temp.id('falha');
select app.chamar_sozinha_rodar();
select is((select jsonb_build_array(situacao, motivo, tentativas)
             from public.portal_lead_chamadas_sozinhas where lead_id = pg_temp.id('falha')),
          '["desistiu", "modelo_pending", 3]'::jsonb, 'na terceira, fica com a equipe');
update public.message_templates set meta_status = 'approved' where template_code = 'IMV-LEAD-PORTAL';

-- ---------------------------------------------------------------------
-- 7. Desligada
-- ---------------------------------------------------------------------
update public.app_settings set value = value || '{"ligada": false}' where key = 'ia.chamar_sozinha';
select pg_temp.lead('desligada', '{PHONE_VIEW}', null, pg_temp.id('terreno'), 'Otto', '+5584988218013');
select is(app.chamar_sozinha_rodar(), '{"ligada": false}'::jsonb, 'desligada, a rodada não faz nada');
select is((select count(*)::int from public.portal_lead_chamadas_sozinhas where lead_id = pg_temp.id('desligada')), 0,
          'e o lead fica com o botão');

-- ---------------------------------------------------------------------
-- 8. Quem lê o registro
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.sara(), 'sdr');
select ok((select count(*) from public.portal_lead_chamadas_sozinhas) >= 9, 'o SDR lê o registro');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.lia(), 'leitura');
select is((select count(*)::int from public.portal_lead_chamadas_sozinhas), 0, 'leitura não lê');
select pg_temp.sair();
select is(has_function_privilege('authenticated', 'app.chamar_sozinha_rodar()', 'execute'), false,
          'ninguém de fora roda o relógio');
select is(has_function_privilege('authenticated', 'app.portal_lead_chamar_como(uuid, text, text, uuid, boolean)', 'execute'),
          false, 'nem chama em nome de outro');

select * from finish();
rollback;
