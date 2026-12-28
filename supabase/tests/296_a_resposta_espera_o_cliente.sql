-- =====================================================================
-- pgTAP — A resposta espera o cliente: o aviso de decisão com a janela de
-- 24 h fechada (migração 20261228190000, Imova)
--
-- Prova:
--   1. a lista diz até quando vai a janela;
--   2. fechada, a resposta escrita, a sugerida e as da proposta ficam guardadas:
--      nada é mandado; a fila entregando de novo não guarda duas vezes;
--   3. "consultar" vale, sem dizer que o cliente foi avisado; "já coloquei no
--      caderno" recusa sem gastar a IA;
--   4. o cliente escreve: a guardada sai uma vez. Só cumprimento: a IA não fala em
--      cima. Com assunto: a IA também responde a mensagem nova;
--   5. não sai: pediu para sair, passou de 7 dias, a equipe já respondeu, um admin
--      cancelou, mensagem antiga (histórico). O "Boa tarde!" da equipe não conta
--      como resposta;
--   6. a segunda mensagem do cliente não cancela a guardada no meio;
--   7. com a IA parada, sai em nome de quem decidiu;
--   8. janela aberta: tudo como antes;
--   9. quem vê e quem cancela; quem executa cada função.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 296 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(55);

insert into public.allowed_users (email, role, note) values
  ('a296@teste.local', 'admin', 'pgTAP 296'),
  ('g296@teste.local', 'gestor', 'pgTAP 296');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029601'::uuid, 'a296@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000029603'::uuid, 'g296@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029601'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029603'::uuid $$;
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

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999929600"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
insert into public.app_settings (key, value, description)
values ('ia.atendente', '{"ligada": true, "modo": "clientes", "assinatura": "Imova"}'::jsonb, 'pgTAP 296')
on conflict (key) do update set value = excluded.value;
-- O relógio não decide o teste (23/12/2026): o envio está sempre no horário.
update public.message_templates set meta_status = 'approved', meta_template_name = lower(template_code)
 where template_code like 'GEN-ABR-OLA-%';
create or replace function app.janela_do_canal(p_channel app.channel, p_at timestamptz default now(),
                                               p_respondeu boolean default false)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('aberta', true, 'motivo', null, 'abre_em', null,
                            'fecha_em', now() + interval '4 hours')
$$;

create temp table t296(chave text primary key, valor uuid);
grant select on t296 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t296 where chave = p_chave
$$;

insert into public.anuncios (codigo, titulo, tipo, bairro, cidade, preco_venda, area_total)
values ('PGT296', 'Terreno em Capim Macio', 'terreno', 'Capim Macio', 'Natal', 4500000, 3000);

-- Cliente com ficha, conversa, a pergunta de ontem (a janela fechou há 3 horas) e o aviso.
create function pg_temp.cliente(p_chave text, p_nome text, p_tel text, p_tipo text default 'pergunta')
returns void language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_conv uuid;
  v_msg  uuid;
  v_r    jsonb;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, p_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999929600', p_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos',
          now() - interval '27 hours')
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Pode colocar adesivo na fachada?', 'system', 'crm', now() - interval '27 hours')
  returning id into v_msg;
  v_r := public.ia_atendente_pedir_decisao(v_conv, v_msg, p_tipo, 'Pode colocar adesivo na fachada?',
           'PGT296', case when p_tipo = 'proposta' then 4000000 end,
           '[{"rotulo": "Não pode", "resposta": "Nas janelas de frente para a rua não é permitido."}]'::jsonb,
           'Vou verificar e te retorno.', 7, 'atendente-imova@v21');
  update public.ia_decisoes set criado_em = now() - interval '26 hours', espera_em = now() - interval '4 hours'
   where id = (v_r ->> 'decisao_id')::uuid;
  insert into t296 values ('conversa_' || p_chave, v_conv), ('msg_' || p_chave, v_msg),
                          ('d_' || p_chave, (v_r ->> 'decisao_id')::uuid);
end $$;
select pg_temp.cliente('oi',       'Clara Teste',   '+5584988829601');
select pg_temp.cliente('assunto',  'Artur Teste',   '+5584988829602');
select pg_temp.cliente('sair',     'Saulo Teste',   '+5584988829603');
select pg_temp.cliente('velha',    'Vera Teste',    '+5584988829604');
select pg_temp.cliente('equipe',   'Elis Teste',    '+5584988829605');
select pg_temp.cliente('cancela',  'Caio Teste',    '+5584988829606');
select pg_temp.cliente('parada',   'Pedro Teste',   '+5584988829607');
select pg_temp.cliente('caderno',  'Dora Teste',    '+5584988829608');
select pg_temp.cliente('aceita',   'Paula Teste',   '+5584988829609', 'proposta');
select pg_temp.cliente('consulta', 'Rita Teste',    '+5584988829610', 'proposta');
select pg_temp.cliente('aberta',   'Bia Teste',     '+5584988829611');

create function pg_temp.d(p_chave text) returns public.ia_decisoes language sql stable as $$
  select * from public.ia_decisoes where id = pg_temp.id('d_' || p_chave)
$$;
create function pg_temp.saidas(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.messages
   where conversation_id = pg_temp.id('conversa_' || p_chave) and direction = 'out'::app.msg_direction
     and type <> 'template'::app.msg_type
$$;
create function pg_temp.saiu(p_chave text, p_texto text) returns boolean language sql stable as $$
  select exists (select 1 from public.messages
                  where conversation_id = pg_temp.id('conversa_' || p_chave)
                    and direction = 'out'::app.msg_direction and status = 'queued'::app.msg_status
                    and body = '*Imova:*' || E'\n' || p_texto)
$$;
-- O cliente escreve (agora, ou há p_ha).
create function pg_temp.escreve(p_chave text, p_texto text, p_ha interval default '1 minute') returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (pg_temp.id('conversa_' || p_chave), 'in'::app.msg_direction, 'text'::app.msg_type,
          'received'::app.msg_status, p_texto, 'system', 'crm', now() - p_ha)
  returning id into v_id;
  return v_id;
end $$;
create function pg_temp.ia_vai_responder(p_msg uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.ingest_dedup
                  where queue = 'ai_jobs' and idempotency_key = 'draft_reply:atender:' || p_msg)
$$;

-- ---------------------------------------------------------------------
-- 1 e 2. A lista diz da janela; fechada, a resposta fica guardada
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select ok((select (x ->> 'janela_ate')::timestamptz = now() - interval '3 hours'
             from jsonb_array_elements(public.ia_decisoes_abertas()) x
            where x ->> 'id' = pg_temp.id('d_oi')::text),
          'a lista diz até quando ia a janela');
select is((select row(x ->> 'ok', x ->> 'ia_escreve', x ->> 'guardada', x ->> 'janela_fechada')::text
             from public.ia_decisao_decidir(pg_temp.id('d_oi'), 'escrita', null, 'não pode adesivo') x),
          row('true', 'true', 'true', 'true')::text,
          'escrita com a janela fechada: a tela sabe que vai ficar guardada');
select is((select row(x ->> 'ok', x ->> 'guardada', x ->> 'mensagem_saiu')::text
             from public.ia_decisao_decidir(pg_temp.id('d_assunto'), 'sugestao', null, null, 0) x),
          row('true', 'true', 'false')::text, 'sugerida com a janela fechada: guardada, e não "saiu"');
select is(public.ia_decisao_decidir(pg_temp.id('d_aceita'), 'aceitar') ->> 'guardada', 'true',
          'o aceite da proposta também fica guardado');
select pg_temp.sair();

select is((select row(x ->> 'ok', x ->> 'motivo')::text
             from public.ia_decisao_dizer(pg_temp.id('d_oi'), 'Não é permitido adesivo na fachada.', 9, 'v2') x),
          row('false', 'guardada')::text, 'o worker devolve o texto e o banco guarda');
select is(public.ia_decisao_dizer(pg_temp.id('d_oi'), 'Outro texto.', 9, 'v2') ->> 'motivo', 'ja_guardada',
          'a fila entregando de novo não guarda por cima');
select is((pg_temp.d('oi')).guardada_texto, 'Não é permitido adesivo na fachada.', 'com o tom já ajustado');
select is((pg_temp.d('assunto')).guardada_texto, 'Nas janelas de frente para a rua não é permitido.',
          'a sugerida fica como foi aprovada');
select matches((pg_temp.d('aceita')).guardada_texto, '^Boa notícia, Paula: o proprietário aceitou',
          'o aceite fica com o texto da prévia');
select is((select row((d).situacao, (d).escolha, (d).decidido_por, (d).motivo, (d).guardada_fim)::text
             from pg_temp.d('assunto') d),
          row('respondida', 'sugestao', pg_temp.ana(), null::text, null::text)::text,
          'a decisão vale, de quem decidiu, sem motivo de recusa');
select is(pg_temp.saidas('oi') + pg_temp.saidas('assunto') + pg_temp.saidas('aceita'), 0::bigint,
          'nada foi mandado');
select is((select count(*) from public.ia_respostas r
            where r.conversation_id in (pg_temp.id('conversa_oi'), pg_temp.id('conversa_assunto'))), 0::bigint,
          'nem tentado: não fica recusa no registro da IA');

-- ---------------------------------------------------------------------
-- 3. Consultar e o caderno
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is((select row(x ->> 'ok', x ->> 'mensagem_saiu', x ->> 'janela_fechada', x ->> 'guardada')::text
             from public.ia_decisao_decidir(pg_temp.id('d_consulta'), 'consultar') x),
          row('true', 'false', 'true', 'false')::text, 'consultar vale; o cliente não foi avisado');
select is((select row(x ->> 'situacao', x ->> 'cliente_avisado')::text
             from jsonb_array_elements(public.ia_decisoes_abertas()) x
            where x ->> 'id' = pg_temp.id('d_consulta')::text),
          row('consultando', 'false')::text, 'e a lista diz isso');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_caderno')) ->> 'motivo', 'janela_fechada',
          '"já coloquei no caderno" recusa com a janela fechada');
select pg_temp.sair();
select is((pg_temp.d('caderno')).situacao, 'aberta', 'e o aviso continua aberto');
select ok(not exists (select 1 from public.ingest_dedup where queue = 'ai_jobs'
                       and idempotency_key = 'draft_reply:caderno:' || pg_temp.id('d_caderno')),
          'sem gastar a IA');

-- ---------------------------------------------------------------------
-- 4. O cliente escreve
-- ---------------------------------------------------------------------
-- Antes, a equipe mandou o "Boa tarde!" (modelo): não conta como resposta.
insert into public.messages (conversation_id, direction, type, status, template_id, body, author_kind, sent_by, origin,
                             created_at)
select pg_temp.id('conversa_oi'), 'out'::app.msg_direction, 'template'::app.msg_type, 'queued'::app.msg_status,
       t.id, t.body, 'human', pg_temp.ana(), 'crm', now()
  from public.message_templates t where t.template_code = 'GEN-ABR-OLA-TARDE';
update public.messages set created_at = now() - interval '2 minutes'
 where conversation_id = pg_temp.id('conversa_oi') and type = 'template'::app.msg_type;
update public.ia_decisoes set guardada_em = now() - interval '10 minutes' where guardada_em is not null;
select is((select count(*) from public.messages where conversation_id = pg_temp.id('conversa_oi')
            and type = 'template'::app.msg_type), 1::bigint, '(o "Boa tarde!" da equipe saiu)');

insert into t296 values ('resp_oi', pg_temp.escreve('oi', 'Boa tarde!'));
select ok(pg_temp.saiu('oi', 'Não é permitido adesivo na fachada.'), 'respondeu ao cumprimento: a guardada sai na hora');
select is((select row((d).guardada_fim, (d).mensagem_id is not null)::text from pg_temp.d('oi') d),
          row('enviada', true)::text, 'e o registro diz que saiu');
select ok((select p.enviar_em <= now() + interval '4 seconds' from public.ia_ritmo p
            where p.message_id = (pg_temp.d('oi')).mensagem_id),
          'o texto já estava pronto: sai em até 4 segundos');
select lives_ok($$ select app.ia_atendente_enfileirar(50) $$, '(a rodada da IA)');
select ok(not pg_temp.ia_vai_responder(pg_temp.id('resp_oi')), 'só cumprimento: a IA não fala em cima');
select ok(exists (select 1 from public.messages where id = (pg_temp.d('oi')).mensagem_id
                   and author_kind = 'bot_ai' and origin = 'crm'), 'sai como fala da IA, pela porteira');

insert into t296 values ('resp_assunto', pg_temp.escreve('assunto', 'Oi, e tem ar-condicionado?'));
select ok(pg_temp.saiu('assunto', 'Nas janelas de frente para a rua não é permitido.'),
          'trouxe assunto: a guardada sai também');
select is((select r.em_resposta_a from public.ia_respostas r where r.message_id = (pg_temp.d('assunto')).mensagem_id),
          pg_temp.id('msg_assunto'), 'respondendo à pergunta de antes');
select lives_ok($$ select app.ia_atendente_enfileirar(50) $$, '(a rodada da IA)');
select ok(pg_temp.ia_vai_responder(pg_temp.id('resp_assunto')), 'e a IA responde a pergunta nova');

-- 6. A segunda mensagem do cliente não cancela a guardada no meio.
select pg_temp.escreve('oi', 'Tudo certo por aí?', '30 seconds');
select ok(pg_temp.saiu('oi', 'Não é permitido adesivo na fachada.'), 'a segunda mensagem não cancela a guardada');
select is(pg_temp.saidas('oi'), 1::bigint, 'nem a manda de novo');

select pg_temp.escreve('aceita', 'Bom dia');
select is(pg_temp.saidas('aceita'), 1::bigint, 'o aceite sai quando ela escreve, uma mensagem');
select ok((select m.body like '%o proprietário aceitou sua proposta de R$ 4.000.000%'
             from public.messages m where m.id = (pg_temp.d('aceita')).mensagem_id),
          'com o valor aceito (e o link, quando a agenda está ligada)');

-- ---------------------------------------------------------------------
-- 5 e 7. Quando não sai, e a IA parada
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is((select count(*) from unnest(array['sair', 'velha', 'equipe', 'cancela', 'parada']) c
            where public.ia_decisao_decidir(pg_temp.id('d_' || c), 'sugestao', null, null, 0) ->> 'guardada' = 'true'),
          5::bigint, '(mais cinco guardadas)');
select pg_temp.sair();
update public.ia_decisoes set guardada_em = now() - interval '10 minutes'
 where guardada_em is not null and guardada_fim is null;

select pg_temp.escreve('velha', 'Mensagem antiga do histórico', '3 days');
select is((pg_temp.d('velha')).guardada_fim, null, 'mensagem antiga não solta a resposta');
update public.ia_decisoes set guardada_em = now() - interval '8 days' where id = pg_temp.id('d_velha');
select pg_temp.escreve('velha', 'Oi');
select is(row((pg_temp.d('velha')).guardada_fim, pg_temp.saidas('velha'))::text, row('venceu', 0)::text,
          'depois de 7 dias não sai mais');

select pg_temp.escreve('sair', 'sair');
select is(row((pg_temp.d('sair')).guardada_fim, pg_temp.saidas('sair'))::text, row('pediu_para_sair', 0)::text,
          'quem pede para sair não recebe');

-- A equipe respondeu por conta própria enquanto a guardada esperava.
update public.conversations set last_inbound_at = now() - interval '6 minutes' where id = pg_temp.id('conversa_equipe');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, sent_by, origin, created_at)
values (pg_temp.id('conversa_equipe'), 'out'::app.msg_direction, 'text'::app.msg_type, 'queued'::app.msg_status,
        'Não pode, viu?', 'human', pg_temp.ana(), 'crm', now() - interval '5 minutes');
select pg_temp.escreve('equipe', 'Entendi');
select is(row((pg_temp.d('equipe')).guardada_fim, pg_temp.saidas('equipe'))::text, row('time_ja_respondeu', 1)::text,
          'a equipe já respondeu: não repete');

-- Quem vê e quem cancela.
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is((select row(jsonb_array_length(x), x -> 0 ->> 'texto', x -> 0 ->> 'por', x -> 0 ->> 'pode_cancelar')::text
             from public.ia_decisao_guardada(pg_temp.id('conversa_cancela')) x),
          row(1, 'Nas janelas de frente para a rua não é permitido.', 'Ana Admin', 'false')::text,
          'o gestor vê a guardada na conversa, sem cancelar');
select is(public.ia_decisao_guardada_cancelar(pg_temp.id('d_cancela')) ->> 'motivo', 'sem_permissao',
          'e a função também recusa');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_guardada(pg_temp.id('conversa_cancela')) -> 0 ->> 'pode_cancelar', 'true', 'o admin pode');
select is(public.ia_decisao_guardada(pg_temp.id('conversa_oi')), '[]'::jsonb, 'a que já saiu não aparece');
select is(public.ia_decisao_guardada_cancelar(pg_temp.id('d_cancela')) ->> 'ok', 'true', 'cancela');
select is(public.ia_decisao_guardada_cancelar(pg_temp.id('d_cancela')) ->> 'motivo', 'ja_saiu', 'uma vez só');
select is(public.ia_decisao_guardada_cancelar(pg_temp.id('d_aberta')) ->> 'motivo', 'nao_existe',
          'a que não está guardada não se cancela');
select pg_temp.sair();
select pg_temp.escreve('cancela', 'Oi');
select is(pg_temp.saidas('cancela'), 0::bigint, 'cancelada não sai');

-- A IA parada pelo ícone: sai em nome de quem decidiu.
insert into public.ia_atendimento (conversation_id, estado, mudou_por, mudou_em)
values (pg_temp.id('conversa_parada'), 'parada', pg_temp.ana(), now() - interval '1 hour')
on conflict (conversation_id) do update set estado = 'parada', mudou_por = excluded.mudou_por;
select pg_temp.escreve('parada', 'Oi');
select is((select row(m.author_kind, m.sent_by)::text from public.messages m
            where m.id = (pg_temp.d('parada')).mensagem_id),
          row('human', pg_temp.ana())::text, 'com a IA parada, sai em nome de quem decidiu');

-- ---------------------------------------------------------------------
-- 8. Janela aberta: como antes
-- ---------------------------------------------------------------------
select pg_temp.escreve('aberta', 'E então?', '2 hours');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is((select row(x ->> 'mensagem_saiu', x ->> 'como', x ->> 'guardada')::text
             from public.ia_decisao_decidir(pg_temp.id('d_aberta'), 'sugestao', null, null, 0) x),
          row('true', 'ia', 'false')::text, 'aberta: a resposta sai na hora');
select pg_temp.sair();
select is((pg_temp.d('aberta')).guardada_em, null, 'e nada fica guardado');
select pg_temp.escreve('aberta', 'Aguardo', '1 second');
select ok(pg_temp.saiu('aberta', 'Nas janelas de frente para a rua não é permitido.'),
          'o cliente escreveu em cima: a resposta do admin não é cancelada');
-- O caderno, com a janela aberta e depois do "Boa tarde!" da equipe.
select pg_temp.escreve('caderno', 'Boa tarde', '1 minute');
insert into public.messages (conversation_id, direction, type, status, template_id, body, author_kind, sent_by, origin)
select pg_temp.id('conversa_caderno'), 'out'::app.msg_direction, 'template'::app.msg_type, 'queued'::app.msg_status,
       t.id, t.body, 'human', pg_temp.ana(), 'crm'
  from public.message_templates t where t.template_code = 'GEN-ABR-OLA-TARDE';
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_caderno')) ->> 'ia_responde', 'true',
          'o "Boa tarde!" da equipe não vale como "alguém já respondeu"');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 9. Quem executa, e a ordem dos gatilhos
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.ia_decisao_guardada(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.ia_decisao_guardada_cancelar(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.ia_decisao_guardada(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.ia_decisao_guardada_cancelar(uuid)', 'execute'),
          'a tela só com quem entrou');
select ok(not has_function_privilege('authenticated', 'app.ia_decisao_soltar(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.ia_decisao_guardar(uuid, text)', 'execute')
          and not has_function_privilege('anon', 'app.ia_decisao_janela_aberta(uuid)', 'execute'),
          'ninguém de fora solta nem guarda');
select ok(not has_function_privilege('authenticated', 'public.ia_decisao_dizer(uuid, text, bigint, text)', 'execute')
          and has_function_privilege('service_role', 'public.ia_decisao_dizer(uuid, text, bigint, text)', 'execute'),
          'a porta do worker continua só dele');
select ok('messages_resposta_guardada' > 'messages_after_write'
          and exists (select 1 from pg_trigger where tgname = 'messages_resposta_guardada'
                         and tgrelid = 'public.messages'::regclass and tgenabled = 'O'),
          'o gatilho existe e roda depois do que abre a janela');
select is((select count(*) from public.ia_decisoes where guardada_em is not null and guardada_fim is null), 0::bigint,
          'nenhuma ficou esquecida');

select * from finish();
rollback;
