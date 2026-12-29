-- =====================================================================
-- pgTAP — "A IA encerra" no aviso de decisão (migração 20261229230000, Imova)
--
-- Prova:
--   1. a prévia é o texto que sai, com o nome e o assunto; sem assunto certo,
--      "a sua pergunta"; e nenhuma das duas promete retorno;
--   2. só admin; aviso que não existe; proposta não se encerra;
--   3. encerrou: UMA mensagem da IA ao cliente, com o texto da prévia; o aviso
--      some, a IA segue na conversa, nada na fila da IA (nem a sugestão de nota)
--      e o retorno prometido conta como dado;
--   4. o primeiro admin vale;
--   5. com alguém na conversa, sai em nome do admin;
--   6. janela fechada: não manda, não guarda, o aviso continua aberto;
--   7. a equipe já respondeu: só fecha, sem mensagem;
--   8. a porteira recusou (pediu para sair): o aviso continua aberto;
--   9. só quem entrou executa.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 304 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select no_plan();

insert into public.allowed_users (email, role, note) values
  ('a304@teste.local', 'admin', 'pgTAP 304'),
  ('b304@teste.local', 'admin', 'pgTAP 304'),
  ('g304@teste.local', 'gestor', 'pgTAP 304');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000030401'::uuid, 'a304@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000030402'::uuid, 'b304@teste.local', '{"full_name":"Beto Admin"}'),
  ('a0000000-0000-4000-8000-000000030403'::uuid, 'g304@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030401'::uuid $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030402'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030403'::uuid $$;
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

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999930400"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
insert into public.app_settings (key, value, description)
values ('ia.atendente', '{"ligada": true, "modo": "clientes"}'::jsonb, 'pgTAP 304')
on conflict (key) do update set value = excluded.value;

create temp table t304(chave text primary key, valor uuid);
grant select on t304 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t304 where chave = p_chave
$$;

insert into public.anuncios (codigo, titulo, tipo, bairro, cidade, area_total)
values ('PGT304', 'Terreno em Pipa', 'terreno', 'Pipa', 'Tibau do Sul', 1072);

-- Cliente com ficha, conversa, a pergunta há 2 horas e o aviso aberto há 1 hora.
create function pg_temp.cliente(p_chave text, p_nome text, p_tel text, p_pergunta text,
                                p_tipo text default 'pergunta')
returns void language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_conv uuid;
  v_msg  uuid;
  v_r    jsonb;
  v_f    jsonb;
  v_run  bigint;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, p_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999930400', p_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos',
          now() - interval '2 hours')
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          p_pergunta, 'system', 'crm', now() - interval '2 hours')
  returning id into v_msg;
  insert into public.ai_runs (purpose, model, prompt_version)
  values ('draft_reply', 'claude-sonnet-5-5', 'atendente-imova@v21')
  returning id into v_run;
  v_r := public.ia_atendente_pedir_decisao(v_conv, v_msg, p_tipo, p_pergunta,
           'PGT304', case when p_tipo = 'proposta' then 250000 end, '[]'::jsonb,
           'Vou verificar e te retorno.', v_run, 'atendente-imova@v21');
  update public.ia_decisoes set criado_em = now() - interval '1 hour' where id = (v_r ->> 'decisao_id')::uuid;
  -- A fala que prometeu, da mesma leitura que pediu a decisão, também há 1 hora.
  v_f := app.ia_atendente_dizer(v_conv, v_msg, 'Vou verificar e te retorno.', 'respondeu', '{}'::jsonb, v_run,
                                'atendente-imova@v21');
  update public.messages set created_at = now() - interval '1 hour' where id = (v_f ->> 'message_id')::uuid;
  update public.ia_respostas set criada_em = now() - interval '1 hour' where id = (v_f ->> 'resposta_id')::uuid;
  insert into t304 values ('conversa_' || p_chave, v_conv), ('d_' || p_chave, (v_r ->> 'decisao_id')::uuid);
end $$;
select pg_temp.cliente('paula', 'Paula Teste', '+5584988830401', 'Tem algum desconto?');
select pg_temp.cliente('sigla', 'MCF', '+5584988830402', 'Pode pintar a fachada?');
select pg_temp.cliente('prop', 'Priscila Teste', '+5584988830403', 'Aceita 250 mil?', 'proposta');
select pg_temp.cliente('humano', 'Hugo Teste', '+5584988830404', 'Tem algum desconto?');
select pg_temp.cliente('fechada', 'Fabia Teste', '+5584988830405', 'Tem algum desconto?');
select pg_temp.cliente('time', 'Tania Teste', '+5584988830406', 'Tem algum desconto?');
select pg_temp.cliente('saiu', 'Saulo Teste', '+5584988830407', 'Tem algum desconto?');

create function pg_temp.d(p_chave text) returns public.ia_decisoes language sql stable as $$
  select * from public.ia_decisoes where id = pg_temp.id('d_' || p_chave)
$$;
create function pg_temp.saidas(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.messages
   where conversation_id = pg_temp.id('conversa_' || p_chave) and direction = 'out'::app.msg_direction
$$;
create temp table antes304 as
select c.chave, pg_temp.saidas(c.chave) as saidas
  from (values ('paula'), ('sigla'), ('prop'), ('humano'), ('fechada'), ('time'), ('saiu')) c(chave);
create function pg_temp.novas(p_chave text) returns bigint language sql stable as $$
  select pg_temp.saidas(p_chave) - (select saidas from antes304 where chave = p_chave)
$$;
create temp table fila304 as select count(*) as n from public.ingest_dedup where queue = 'ai_jobs';

-- ---------------------------------------------------------------------
-- 1. A prévia
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_encerrar_previa(pg_temp.id('d_paula')),
          'Paula, sobre o desconto: não consegui confirmar isso para você. Se tiver outra dúvida, é só me dizer, que sigo te ajudando por aqui.',
          'a prévia tem o nome e o assunto');
select is(public.ia_decisao_encerrar_previa(pg_temp.id('d_sigla')),
          'Sobre a sua pergunta: não consegui confirmar isso para você. Se tiver outra dúvida, é só me dizer, que sigo te ajudando por aqui.',
          'sem nome de gente e sem assunto certo, não arrisca nenhum dos dois');
select ok(public.ia_decisao_encerrar_previa(pg_temp.id('d_prop')) is null, 'proposta não tem prévia de encerrar');
select pg_temp.sair();
select ok(not app.ia_texto_promete(app.ia_decisao_texto_de_encerrar('Paula', 'Tem algum desconto?')),
          'a frase não promete outro retorno');

-- ---------------------------------------------------------------------
-- 2. Quem encerra, e o quê
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.ia_decisao_encerrar(pg_temp.id('d_paula')) ->> 'motivo', 'sem_permissao', 'o gestor não encerra');
select ok(public.ia_decisao_encerrar_previa(pg_temp.id('d_paula')) is null, 'nem lê a prévia');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_encerrar(gen_random_uuid()) ->> 'motivo', 'nao_existe', 'aviso que não existe');
select is(public.ia_decisao_encerrar(pg_temp.id('d_prop')) ->> 'motivo', 'so_pergunta', 'proposta se recusa, não se encerra');
select pg_temp.sair();
select is((pg_temp.d('prop')).situacao, 'aberta', 'e a proposta continua aberta');
select is(pg_temp.novas('prop'), 0::bigint, 'sem mensagem');

-- ---------------------------------------------------------------------
-- 3. Encerrou
-- ---------------------------------------------------------------------
select ok(exists (select 1 from app.retornos_da_ia(now() - interval '1 day', now() + interval '1 minute',
                                                   pg_temp.id('conversa_paula')) r where r.pago_em is null),
          'antes, há um retorno devido');
select pg_temp.entrar(pg_temp.ana(), 'admin');
create temp table r304 as select public.ia_decisao_encerrar(pg_temp.id('d_paula')) as r;
select ok((select (r ->> 'ok')::boolean and (r ->> 'mensagem_saiu')::boolean from r304), 'o admin encerra e a mensagem sai');
select is((select r ->> 'como' from r304), 'ia', 'na voz da IA');
select pg_temp.sair();
select is(pg_temp.novas('paula'), 1::bigint, 'uma mensagem só ao cliente');
select ok((select m.body like '%Paula, sobre o desconto: não consegui confirmar isso para você.%'
             and m.type = 'text'::app.msg_type and m.author_kind = 'bot_ai'
             from public.messages m where m.id = (pg_temp.d('paula')).mensagem_id),
          'com o texto da prévia, texto livre (nunca modelo)');
select is((pg_temp.d('paula')).situacao || '/' || (pg_temp.d('paula')).escolha, 'respondida/encerrar', 'o aviso fecha');
select ok((pg_temp.d('paula')).decidido_por = pg_temp.ana() and (pg_temp.d('paula')).decidido_em is not null,
          'com quem e quando');
select ok((pg_temp.d('paula')).texto_decidido is null and (pg_temp.d('paula')).guardada_em is null,
          'sem texto decidido nem resposta guardada');
select ok(app.ia_atende(pg_temp.id('conversa_paula')), 'a IA segue na conversa');
select is((select count(*) from public.ingest_dedup where queue = 'ai_jobs'), (select n from fila304),
          'nada na fila da IA: nenhum gasto e nenhuma nota sugerida');
select ok(not exists (select 1 from app.retornos_da_ia(now() - interval '1 day', now() + interval '1 minute',
                                                       pg_temp.id('conversa_paula')) r where r.pago_em is null),
          'o retorno prometido conta como dado');
select is((select r.como from app.retornos_da_ia(now() - interval '1 day', now() + interval '1 minute',
                                                 pg_temp.id('conversa_paula')) r limit 1),
          'decisao', 'pela decisão do admin, não como dispensada');

-- ---------------------------------------------------------------------
-- 4. O primeiro vale
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.beto(), 'admin');
select is(public.ia_decisao_encerrar(pg_temp.id('d_paula')) ->> 'motivo', 'ja_decidido', 'encerrar de novo: já decidido');
select is(public.ia_decisao_ignorar(pg_temp.id('d_paula')) ->> 'por', 'Ana Admin', 'e diz quem encerrou');
select ok(not exists (select 1 from jsonb_array_elements(public.ia_decisoes_abertas()) x
                       where x ->> 'id' = pg_temp.id('d_paula')::text), 'sai da lista de todos os admins');
select pg_temp.sair();
select is(pg_temp.novas('paula'), 1::bigint, 'o cliente não recebe duas vezes');

-- ---------------------------------------------------------------------
-- 5. Alguém assumiu a conversa: sai em nome do admin
-- ---------------------------------------------------------------------
insert into public.ia_atendimento (conversation_id, estado, mudou_em, mudou_por)
values (pg_temp.id('conversa_humano'), 'parada', now(), pg_temp.beto())
on conflict (conversation_id) do update set estado = 'parada', mudou_em = now(), mudou_por = excluded.mudou_por;
select ok(not app.ia_atende(pg_temp.id('conversa_humano')), '(a IA está parada nesta conversa)');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_encerrar(pg_temp.id('d_humano')) ->> 'como', 'admin', 'sai em nome de quem encerrou');
select pg_temp.sair();
select is((select m.sent_by from public.messages m where m.id = (pg_temp.d('humano')).mensagem_id), pg_temp.ana(),
          'com o nome do admin na mensagem');

-- ---------------------------------------------------------------------
-- 6. A janela fechou
-- ---------------------------------------------------------------------
update public.messages set created_at = now() - interval '30 hours'
 where conversation_id = pg_temp.id('conversa_fechada') and direction = 'in'::app.msg_direction;
update public.conversations set last_inbound_at = now() - interval '30 hours'
 where id = pg_temp.id('conversa_fechada');
select ok(not app.ia_decisao_janela_aberta(pg_temp.id('conversa_fechada')), '(a janela desta conversa está fechada)');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_encerrar(pg_temp.id('d_fechada')) ->> 'motivo', 'janela_fechada', 'janela fechada: não encerra');
select pg_temp.sair();
select ok((pg_temp.d('fechada')).situacao = 'aberta' and (pg_temp.d('fechada')).guardada_em is null,
          'o aviso continua aberto e nada fica guardado');
select is(pg_temp.novas('fechada'), 0::bigint, 'sem mensagem nem modelo');

-- ---------------------------------------------------------------------
-- 7. A equipe já respondeu
-- ---------------------------------------------------------------------
insert into public.messages (conversation_id, direction, type, status, body, author_kind, sent_by, origin)
values (pg_temp.id('conversa_time'), 'out'::app.msg_direction, 'text'::app.msg_type, 'queued'::app.msg_status,
        'Tem, sim: 5% à vista.', 'human', pg_temp.beto(), 'crm');
select pg_temp.entrar(pg_temp.ana(), 'admin');
create temp table r304t as select public.ia_decisao_encerrar(pg_temp.id('d_time')) as r;
select pg_temp.sair();
select ok((select (r ->> 'ok')::boolean and not (r ->> 'mensagem_saiu')::boolean and r ->> 'motivo' = 'time_ja_respondeu'
             from r304t), 'a equipe já respondeu: só fecha');
select is(pg_temp.novas('time'), 1::bigint, 'a única mensagem é a da equipe');
select is((pg_temp.d('time')).situacao, 'ignorada', 'e o aviso some');

-- ---------------------------------------------------------------------
-- 8. A porteira recusou
-- ---------------------------------------------------------------------
update public.organizations set do_not_contact = true
 where id = (select organization_id from public.conversations where id = pg_temp.id('conversa_saiu'));
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_encerrar(pg_temp.id('d_saiu')) ->> 'motivo', 'nao_saiu', 'pediu para sair: a mensagem não sai');
select pg_temp.sair();
select is((pg_temp.d('saiu')).situacao, 'aberta', 'e o aviso continua aberto');
select is(pg_temp.novas('saiu'), 0::bigint, 'sem mensagem ao cliente');

-- ---------------------------------------------------------------------
-- 9. Quem executa
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.ia_decisao_encerrar(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.ia_decisao_encerrar(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.ia_decisao_encerrar_previa(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.ia_decisao_texto_de_encerrar(text,text)', 'execute'),
          'só quem entrou executa');

select * from finish();
rollback;
