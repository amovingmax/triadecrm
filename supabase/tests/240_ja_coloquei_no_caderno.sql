-- =====================================================================
-- pgTAP — "Já coloquei no caderno" no aviso de decisão
-- (migração 20261208150000, Imova)
--
-- Prova:
--   1. só admin usa, só no aviso de pergunta; o primeiro admin vale;
--   2. o aviso fecha (respondida, escolha caderno, sem texto: sem sugestão de
--      nota) e a resposta da IA entra na fila com do_caderno;
--   3. a IA responde com o caderno uma vez só, sem outra mensagem antes;
--   4. alguém da equipe já escreveu: só fecha, nada na fila;
--   5. o cliente escreveu depois do clique: a resposta com o caderno não sai;
--   6. o caderno não tinha a resposta: o aviso volta (voltou_de, mesma
--      pergunta, espera herdada), sem mensagem ao cliente, uma vez só;
--   7. só parte: a IA responde a parte e o aviso volta com o resto;
--   8. com a IA desligada: só fecha.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 240 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(37);

insert into public.allowed_users (email, role, note) values
  ('a240@teste.local', 'admin', 'pgTAP 240'),
  ('b240@teste.local', 'admin', 'pgTAP 240'),
  ('g240@teste.local', 'gestor', 'pgTAP 240');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024001'::uuid, 'a240@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000024002'::uuid, 'b240@teste.local', '{"full_name":"Beto Admin"}'),
  ('a0000000-0000-4000-8000-000000024003'::uuid, 'g240@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000024001'::uuid $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000024002'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000024003'::uuid $$;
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

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999924000"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
insert into public.app_settings (key, value, description)
values ('ia.atendente', '{"ligada": true, "modo": "clientes"}'::jsonb, 'pgTAP 240')
on conflict (key) do update set value = excluded.value;

create temp table t240(chave text primary key, valor uuid);
grant select on t240 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t240 where chave = p_chave
$$;

-- A sala de teste no Brisa Mall.
insert into public.anuncios (codigo, titulo, tipo, bairro, cidade, area_total)
values ('PGT240', 'Sala comercial no Brisa Mall', 'sala_comercial', 'Ponta Negra', 'Natal', 19);

-- Cliente com ficha, conversa, a pergunta (há 1 hora), o "Vou verificar" da IA e o aviso aberto.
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
  values ('whatsapp'::app.channel, '+5584999924000', p_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos', now())
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Teria uma base do valor do condomínio?', 'system', 'crm', now() - interval '1 hour')
  returning id into v_msg;
  v_r := public.ia_atendente_pedir_decisao(v_conv, v_msg, p_tipo, 'Teria uma base do valor do condomínio?',
           'PGT240', case when p_tipo = 'proposta' then 1500 end,
           '[{"rotulo": "Informar o condomínio", "resposta": "O condomínio fica em média R$ 188."}]'::jsonb,
           'Vou verificar e te retorno.', 7, 'atendente-imova@v12');
  -- A pergunta foi feita há 1 hora (as mensagens da transação nascem todas em now()).
  update public.ia_decisoes set criado_em = now() - interval '1 hour', espera_em = now() - interval '30 minutes'
   where id = (v_r ->> 'decisao_id')::uuid;
  insert into t240 values ('conversa_' || p_chave, v_conv), ('msg_' || p_chave, v_msg),
                          ('d_' || p_chave, (v_r ->> 'decisao_id')::uuid);
end $$;
select pg_temp.cliente('keli', 'Keliane Teste', '+5584988824001');
select pg_temp.cliente('time', 'Tiago Teste', '+5584988824002');
select pg_temp.cliente('nova', 'Nora Teste', '+5584988824003');
select pg_temp.cliente('volta', 'Vera Teste', '+5584988824004');
select pg_temp.cliente('parte', 'Paulo Teste', '+5584988824005');
select pg_temp.cliente('parada', 'Pedro Teste', '+5584988824006');
select pg_temp.cliente('prop', 'Priscila Teste', '+5584988824007', 'proposta');

create function pg_temp.saidas(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.messages
   where conversation_id = pg_temp.id('conversa_' || p_chave) and direction = 'out'::app.msg_direction
$$;
create function pg_temp.na_fila(p_chave text) returns boolean language sql stable as $$
  select exists (select 1 from public.ingest_dedup
                  where queue = 'ai_jobs' and idempotency_key = 'draft_reply:caderno:' || pg_temp.id('d_' || p_chave))
$$;
create function pg_temp.d(p_chave text) returns public.ia_decisoes language sql stable as $$
  select * from public.ia_decisoes where id = pg_temp.id('d_' || p_chave)
$$;

-- ---------------------------------------------------------------------
-- 1. Quem usa e onde
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_keli')) ->> 'motivo', 'sem_permissao',
          'o gestor não usa');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_prop')) ->> 'motivo', 'so_pergunta',
          'na proposta de valor não há "Já coloquei no caderno"');
select is(public.ia_decisao_no_caderno(gen_random_uuid()) ->> 'motivo', 'nao_existe', 'aviso que não existe');

-- ---------------------------------------------------------------------
-- 2. O clique: fecha e põe a IA na fila
-- ---------------------------------------------------------------------
select is(public.ia_decisao_no_caderno(pg_temp.id('d_keli')) ->> 'ia_responde', 'true',
          'a IA vai responder com o caderno');
select is((select row(situacao, escolha, decidido_por, texto_decidido, caderno_resultado)::text
             from public.ia_decisoes where id = pg_temp.id('d_keli')),
          row('respondida', 'caderno', pg_temp.ana(), null::text, null::text)::text,
          'o aviso fecha, com quem clicou e sem texto');
select ok(pg_temp.na_fila('keli'), 'a resposta da IA está na fila');
select ok(not exists (select 1 from public.ingest_dedup
                       where queue = 'ai_jobs' and idempotency_key = 'sugerir_nota:' || pg_temp.id('d_keli')),
          'sem a sugestão "Guardar para os próximos clientes?"');
select ok(not exists (select 1 from jsonb_array_elements(public.ia_decisoes_abertas()) x
                       where x ->> 'id' = pg_temp.id('d_keli')::text),
          'o aviso some da tela');
select is(pg_temp.saidas('keli'), 0::bigint, 'nada sai ao cliente no clique');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.beto(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_keli')) ->> 'motivo', 'ja_decidido',
          'o segundo admin chega tarde');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 3. A resposta com o caderno
-- ---------------------------------------------------------------------
select is((select row(x ->> 'escolha', x ->> 'time_escreveu', x ->> 'cliente_escreveu', x ->> 'pergunta')::text
             from public.ia_decisao_do_caderno_entrada(pg_temp.id('d_keli')) x),
          row('caderno', 'false', 'false', 'Teria uma base do valor do condomínio?')::text,
          'o worker lê a pergunta e as travas');
select is(public.ia_atendente_responder_do_caderno(pg_temp.id('d_keli'),
            'O condomínio desta sala fica em média R$ 188 por mês.', false, '{}'::jsonb, null, 'atendente-imova@v12') ->> 'ok',
          'true', 'a resposta com o caderno sai');
select ok(exists (select 1 from public.messages
                   where conversation_id = pg_temp.id('conversa_keli') and direction = 'out'::app.msg_direction
                     and author_kind = 'bot_ai'
                     and body = '*Imova:*' || E'\n' || 'O condomínio desta sala fica em média R$ 188 por mês.'),
          'como fala da IA, assinada Imova');
select is((select row(d.caderno_resultado, d.mensagem_id is not null)::text from pg_temp.d('keli') d),
          row('respondeu', true)::text, 'o aviso guarda que a IA respondeu e a mensagem');
select is((select r.detalhes ->> 'do_caderno' from public.ia_respostas r
            where r.conversation_id = pg_temp.id('conversa_keli') and r.message_id is not null),
          pg_temp.id('d_keli')::text, 'a resposta fica ligada ao aviso');
select is(public.ia_atendente_responder_do_caderno(pg_temp.id('d_keli'), 'De novo.') ->> 'motivo',
          'ja_resolvida', 'uma vez só');
select is(public.ia_atendente_pedir_decisao_de_novo(pg_temp.id('d_keli')) ->> 'motivo', 'ja_resolvida',
          'respondida, o aviso não volta');
select is(public.ia_atendente_responder_do_caderno(pg_temp.id('d_prop'), 'Oi.') ->> 'motivo',
          'nao_e_do_caderno', 'só aviso fechado pelo caderno');

-- ---------------------------------------------------------------------
-- 4. A equipe já respondeu: só fecha
-- ---------------------------------------------------------------------
insert into public.messages (conversation_id, direction, type, status, body, author_kind, sent_by, origin, created_at)
values (pg_temp.id('conversa_time'), 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
        '*Ana:*' || E'\n' || 'O condomínio fica em torno de R$ 188.', 'human', pg_temp.ana(), 'crm',
        now() - interval '10 minutes');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_time')) ->> 'motivo', 'time_ja_respondeu',
          'alguém da equipe já escreveu: só fecha');
select pg_temp.sair();
select is((select row(situacao, escolha, caderno_resultado)::text from pg_temp.d('time')),
          row('respondida', 'caderno', 'time_ja_respondeu')::text, 'e fica anotado');
select ok(not pg_temp.na_fila('time'), 'a IA não entra na fila');

-- ---------------------------------------------------------------------
-- 5. O cliente escreveu depois do clique
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_nova')) ->> 'ia_responde', 'true', 'clique da Nora');
select pg_temp.sair();
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.id('conversa_nova'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'E o IPTU?', 'system', 'crm', now() + interval '1 second');
select is(public.ia_atendente_responder_do_caderno(pg_temp.id('d_nova'), 'O condomínio fica em média R$ 188.') ->> 'motivo',
          'chegou_mensagem_nova', 'a mensagem nova é que responde');
select is((select caderno_resultado from pg_temp.d('nova')), 'chegou_mensagem_nova', 'e fica anotado');

-- ---------------------------------------------------------------------
-- 6. O caderno não tinha a resposta: o aviso volta
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_volta')) ->> 'ia_responde', 'true', 'clique da Vera');
select pg_temp.sair();
select is(public.ia_atendente_pedir_decisao_de_novo(pg_temp.id('d_volta'), null, null,
            '[{"rotulo": "Informar", "resposta": "O condomínio fica em média R$ 188."}]'::jsonb,
            false, 10, 'atendente-imova@v12') ->> 'ok', 'true', 'o aviso volta');
insert into t240 select 'd_volta2', d.id from public.ia_decisoes d where d.voltou_de = pg_temp.id('d_volta');
select is((select row(n.situacao, n.pergunta, n.em_resposta_a, n.resposta_da_ia, n.espera_em is not null)::text
             from pg_temp.d('volta2') n),
          row('aberta', 'Teria uma base do valor do condomínio?', pg_temp.id('msg_volta'),
              'Vou verificar e te retorno.', true)::text,
          'com a mesma pergunta, a mesma mensagem, a mesma fala e a espera já dada');
select is((select caderno_resultado from pg_temp.d('volta')), 'voltou', 'o de antes diz que voltou');
select is(pg_temp.saidas('volta'), 0::bigint, 'o cliente não recebe outro "Vou verificar"');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is((select row(x ->> 'voltou_do_caderno', x ->> 'voltou_com_parte')::text
             from jsonb_array_elements(public.ia_decisoes_abertas()) x
            where x ->> 'id' = pg_temp.id('d_volta2')::text),
          row('true', 'false')::text, 'a tela sabe que voltou do caderno');
select pg_temp.sair();
select is(public.ia_atendente_pedir_decisao_de_novo(pg_temp.id('d_volta')) ->> 'motivo', 'ja_voltou',
          'volta uma vez só');

-- ---------------------------------------------------------------------
-- 7. Só parte estava no caderno
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_parte')) ->> 'ia_responde', 'true', 'clique do Paulo');
select pg_temp.sair();
select is(public.ia_atendente_responder_do_caderno(pg_temp.id('d_parte'),
            'O condomínio fica em média R$ 188 por mês. Sobre as fotos, vou verificar.', true) ->> 'ok',
          'true', 'a parte que o caderno responde sai');
select is(public.ia_atendente_pedir_decisao_de_novo(pg_temp.id('d_parte'), 'Teria imagens do local?', null,
            '[]'::jsonb, true) ->> 'ok', 'true', 'e o aviso volta com o resto');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is((select row(x ->> 'pergunta', x ->> 'voltou_com_parte')::text
             from jsonb_array_elements(public.ia_decisoes_abertas()) x
            where x ->> 'conversa_id' = pg_temp.id('conversa_parte')::text),
          row('Teria imagens do local?', 'true')::text, 'só com o que falta, dizendo que a IA já respondeu uma parte');

-- ---------------------------------------------------------------------
-- 8. A IA desligada: só fecha
-- ---------------------------------------------------------------------
select pg_temp.sair();
update public.app_settings set value = '{"ligada": false, "modo": "clientes"}'::jsonb where key = 'ia.atendente';
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_parada')) ->> 'motivo', 'ia_parada',
          'com a IA parada, só fecha');
select pg_temp.sair();
select ok(not pg_temp.na_fila('parada'), 'e nada entra na fila');

select * from finish();
rollback;
