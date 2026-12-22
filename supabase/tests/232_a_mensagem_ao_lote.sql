-- =====================================================================
-- pgTAP — Mensagem ao lote (migração 20261203170000, Imova, 03/12/2026)
--
-- Prova:
--   1. quem não é da equipe não manda; texto vazio e modelo do sistema são recusados;
--   2. o envio separa quem está dentro das 24 h (texto) de quem está fora
--      (modelo), deixa de fora quem pediu para não receber, quem recebeu sem
--      responder em 72 h e quem foi tirado à mão, e põe nome e imóvel no texto;
--   3. uma mensagem ao lote por vez;
--   4. o relógio manda o texto de quem está nas 24 h, como mensagem da pessoa, e
--      "a equipe responde" para a IA nessa conversa;
--   5. quem recebeu o modelo e responde recebe o texto na hora; quem responde
--      "sair" não recebe;
--   6. cancelar tira da fila quem falta; ninguém escreve direto nas tabelas.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(20);

insert into public.allowed_users (email, role, note) values
  ('h231.g@teste.local', 'gestor', 'pgTAP 231'),
  ('h231.l@teste.local', 'leitura', 'pgTAP 231');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023101'::uuid, 'h231.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000023103'::uuid, 'h231.l@teste.local', '{"full_name":"Leo Leitura"}');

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

create temp table t231(chave text primary key, valor uuid);
grant select, insert, update on t231 to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select valor from t231 where chave = p $$;
grant execute on function pg_temp.id(text) to authenticated;

update public.message_templates set meta_status = 'approved', meta_template_name = lower(template_code)
 where template_code like 'GEN-ABR-OLA-%';
-- O número da casa: num banco novo ele não está gravado, e conversa sem número é recusada.
update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999231000"')
 where key = 'whatsapp.envio';

-- Seis clientes quentes.
create function pg_temp.cliente(p_chave text, p_nome text, p_tel text, p_horas int) returns uuid
language plpgsql as $$
declare v_org uuid; v_conv uuid;
begin
  insert into public.organizations (kind, name, phone_e164, source_id, collector, is_natural_person)
  values ('produtor', p_nome, p_tel, 1, 'pgTAP 231', true) returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, last_inbound_at, window_expires_at)
  values ('whatsapp'::app.channel, app.wa_numero_padrao(), p_tel, p_nome, v_org,
          'a0000000-0000-4000-8000-000000023101'::uuid, now() - make_interval(hours => p_horas),
          now() - make_interval(hours => p_horas) + interval '24 hours')
  returning id into v_conv;
  insert into public.funil_clientes (conversation_id, temperatura, pontos, desde) values (v_conv, 'quente', 80, now());
  insert into t231 values (p_chave, v_conv), ('org_' || p_chave, v_org);
  return v_conv;
end $$;

do $$
begin
  insert into public.anuncios (codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade)
  values ('TST231', 'no_ar', 'Casa 231', 'casa', 'venda', 900000, 450, 'Bairro 231', 'Natal');
  perform pg_temp.cliente('ana', 'Ana Teste', '+5584999231001', 2);       -- nas 24 h
  perform pg_temp.cliente('bruno', 'Bruno Teste', '+5584999231002', 72);  -- fora das 24 h
  perform pg_temp.cliente('caio', 'Caio Teste', '+5584999231003', 72);    -- cortesia
  perform pg_temp.cliente('dora', 'Dora Teste', '+5584999231004', 72);    -- pediu para não receber
  perform pg_temp.cliente('eva', 'Eva Teste', '+5584999231005', 2);       -- tirada à mão
  perform pg_temp.cliente('fred', 'Fred Teste', '+5584999231006', 72);    -- vai responder "sair"
  insert into public.interesse_no_imovel (conversation_id, codigo, nivel)
  values (pg_temp.id('ana'), 'TST231', 'muito');
  update public.organizations set do_not_contact = true where id = pg_temp.id('org_dora');
end $$;

-- Caio recebeu mensagem nossa há 10 h e não respondeu (a cortesia de 72 h).
insert into public.messages (conversation_id, direction, type, status, body, author_kind, sent_by, origin, wa_message_id, created_at, sent_at)
values (pg_temp.id('caio'), 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
        'Oi, Caio!', 'human', 'a0000000-0000-4000-8000-000000023101'::uuid, 'echo', 'wamid.teste231',
        now() - interval '10 hours', now() - interval '10 hours');

select pg_temp.entrar('a0000000-0000-4000-8000-000000023101'::uuid, 'gestor');
insert into t231
select 'lote', (public.lote_de_clientes_salvar(null, 'Quentes 231', '[{"campo":"temp","valores":["quente"]}]',
                                               array[pg_temp.id('eva')]) ->> 'id')::uuid;
select pg_temp.sair();

-- 1. Quem pode e o que é recusado
select pg_temp.entrar('a0000000-0000-4000-8000-000000023103'::uuid, 'leitura');
select is(public.lote_de_clientes_mandar(pg_temp.id('lote'), array[pg_temp.id('ana')], 'Oi') ->> 'motivo',
          'sem_permissao', 'leitura não manda mensagem ao lote');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000023101'::uuid, 'gestor');
select is(public.lote_de_clientes_mandar(pg_temp.id('lote'), array[pg_temp.id('ana')], '   ') ->> 'motivo',
          'texto_invalido', 'texto vazio não sai');
select is(public.lote_de_clientes_mandar(pg_temp.id('lote'), array[pg_temp.id('ana')], 'Oi',
          (select id from public.message_templates where template_code like 'GEN-SYS-%' limit 1)) ->> 'motivo',
          'modelo_inexistente', 'modelo do sistema não serve');

-- 2. O envio
insert into t231
select 'envio', (r ->> 'id')::uuid from (
  select public.lote_de_clientes_mandar(
           pg_temp.id('lote'),
           array[pg_temp.id('ana'), pg_temp.id('bruno'), pg_temp.id('caio'), pg_temp.id('dora'),
                 pg_temp.id('eva'), pg_temp.id('fred')],
           'Oi, {nome}! Sobre {imóvel}: ainda tem interesse?',
           (select id from public.message_templates where template_code = 'GEN-ABR-OLA-MANHA'),
           'equipe') r) x;
select isnt(pg_temp.id('envio'), null, 'o envio nasce');
select is((select string_agg(o.name || ':' || x.jeito, ',' order by o.name)
             from public.lotes_de_clientes_envios_itens x
             join public.conversations c on c.id = x.conversation_id
             join public.organizations o on o.id = c.organization_id
            where x.envio_id = pg_temp.id('envio')),
          'Ana Teste:texto,Bruno Teste:modelo,Fred Teste:modelo',
          'nas 24 h recebe texto, fora recebe modelo; cortesia, "não contatar" e tirada à mão ficam de fora');
select is((select texto from public.lotes_de_clientes_envios_itens
            where envio_id = pg_temp.id('envio') and conversation_id = pg_temp.id('ana')),
          'Oi, Ana! Sobre Casa 231: ainda tem interesse?', 'o texto leva o nome e o imóvel de cada um');
select is((select texto from public.lotes_de_clientes_envios_itens
            where envio_id = pg_temp.id('envio') and conversation_id = pg_temp.id('bruno')),
          'Oi, Bruno! Sobre o imóvel: ainda tem interesse?', 'sem imóvel, "o imóvel"');

-- 3. Um por vez
select is(public.lote_de_clientes_mandar(pg_temp.id('lote'), array[pg_temp.id('ana')], 'De novo') ->> 'motivo',
          'envio_em_andamento', 'uma mensagem ao lote por vez');
select throws_ok($$ insert into public.lotes_de_clientes_envios (lote_id, texto, depois, criado_por)
                    values (pg_temp.id('lote'), 'x', 'ia', auth.uid()) $$,
                 '42501', null, 'ninguém escreve direto na tabela');
select pg_temp.sair();

-- 4. O relógio manda o texto da Ana
select ok(app.lotes_de_clientes_rodar() >= 1, 'o relógio manda');
select is((select x.status || '|' || m.body || '|' || m.author_kind || '|' || m.sent_by::text
             from public.lotes_de_clientes_envios_itens x join public.messages m on m.id = x.texto_msg
            where x.envio_id = pg_temp.id('envio') and x.conversation_id = pg_temp.id('ana')),
          E'enviada|*Gil:*\nOi, Ana! Sobre Casa 231: ainda tem interesse?|human|a0000000-0000-4000-8000-000000023101',
          'o texto sai como mensagem de quem montou o envio, com a assinatura dele');
select is((select estado from public.ia_atendimento where conversation_id = pg_temp.id('ana')),
          'parada', '"a equipe responde" para a IA na conversa');
select is((select count(*)::int from public.lotes_de_clientes_envios_itens
            where envio_id = pg_temp.id('envio') and status = 'pendente'),
          2, 'uma por volta: os outros esperam');

-- O modelo do Bruno e do Fred: no horário sai na volta; fora dele, o envio espera.
update public.lotes_de_clientes_envios set proximo_em = now() where id = pg_temp.id('envio');
select app.lotes_de_clientes_rodar();
update public.lotes_de_clientes_envios set proximo_em = now() where id = pg_temp.id('envio');
select app.lotes_de_clientes_rodar();
select is((select string_agg(x.status, ',' order by x.posicao) from public.lotes_de_clientes_envios_itens x
            where x.envio_id = pg_temp.id('envio') and x.jeito = 'modelo'),
          case when (app.janela_do_canal('whatsapp'::app.channel, now(), false) ->> 'aberta')::boolean
               then 'esperando,esperando' else 'pendente,pendente' end,
          'o modelo sai no horário e espera a resposta (fora do horário, espera a janela)');
select ok((select bool_and(m.type = 'template'::app.msg_type) from public.lotes_de_clientes_envios_itens x
             join public.messages m on m.id = x.modelo_msg
            where x.envio_id = pg_temp.id('envio') and x.jeito = 'modelo') is not false,
          'o que sai para quem está fora das 24 h é o modelo');

-- 5. As respostas. (Na mesma transação now() não anda: o modelo "saiu" há 5 min.)
update public.lotes_de_clientes_envios_itens
   set status = 'esperando', modelo_em = now() - interval '5 minutes'
 where envio_id = pg_temp.id('envio') and jeito = 'modelo';
update public.conversations set window_expires_at = now() + interval '24 hours'
 where id in (pg_temp.id('bruno'), pg_temp.id('fred'));
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin)
values (pg_temp.id('bruno'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'Bom dia! Quem fala?', 'system', 'crm');
select is((select x.status || '|' || m.body from public.lotes_de_clientes_envios_itens x
             join public.messages m on m.id = x.texto_msg
            where x.envio_id = pg_temp.id('envio') and x.conversation_id = pg_temp.id('bruno')),
          E'enviada|*Gil:*\nOi, Bruno! Sobre o imóvel: ainda tem interesse?', 'respondeu ao modelo: o texto sai na hora');
select is((select m.direction::text from public.messages m where m.conversation_id = pg_temp.id('bruno')
            order by m.created_at desc, (m.direction = 'out') desc limit 1),
          'out', 'a última mensagem da conversa é a do lote: a IA não responde em cima');

insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin)
values (pg_temp.id('fred'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'sair', 'system', 'crm');
select is((select status || '|' || motivo from public.lotes_de_clientes_envios_itens
            where envio_id = pg_temp.id('envio') and conversation_id = pg_temp.id('fred')),
          'pulada|pediu_para_sair', 'quem responde "sair" não recebe o texto');

-- 6. A leitura e o cancelar
select pg_temp.entrar('a0000000-0000-4000-8000-000000023101'::uuid, 'gestor');
select is((select jsonb_array_length(e -> 'itens')
             from jsonb_array_elements(public.lote_de_clientes_envios(pg_temp.id('lote')) -> 'envios') e),
          3, 'a tela lê o envio com cada cliente');
select is(public.lote_de_clientes_envio_mudar(pg_temp.id('envio'), 'cancelar') ->> 'ok', 'true', 'cancela');
select pg_temp.sair();

select * from finish();
rollback;
