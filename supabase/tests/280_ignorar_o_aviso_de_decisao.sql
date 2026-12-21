-- =====================================================================
-- pgTAP — "Ignorar" no aviso de decisão (migração 20261221190000, Imova)
--
-- Prova:
--   1. só admin ignora; aviso que não existe;
--   2. o aviso some (ignorada, de quem ignorou, sem escolha nem texto) e sai da
--      lista de abertos;
--   3. nada mais acontece: nenhuma mensagem ao cliente, a IA fica como estava,
--      nada na fila da IA (nem a sugestão de nota), nenhum push do aviso;
--   4. o primeiro admin vale: depois de ignorado, ignorar ou responder dá
--      'ja_decidido' com o nome de quem ignorou;
--   5. a proposta e a que está consultando o proprietário também se ignoram;
--   6. só quem entrou executa a função.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 280 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(22);

insert into public.allowed_users (email, role, note) values
  ('a280@teste.local', 'admin', 'pgTAP 280'),
  ('b280@teste.local', 'admin', 'pgTAP 280'),
  ('g280@teste.local', 'gestor', 'pgTAP 280');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028001'::uuid, 'a280@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000028002'::uuid, 'b280@teste.local', '{"full_name":"Beto Admin"}'),
  ('a0000000-0000-4000-8000-000000028003'::uuid, 'g280@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028001'::uuid $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028002'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028003'::uuid $$;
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

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999928000"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
insert into public.app_settings (key, value, description)
values ('ia.atendente', '{"ligada": true, "modo": "clientes"}'::jsonb, 'pgTAP 280')
on conflict (key) do update set value = excluded.value;

create temp table t280(chave text primary key, valor uuid);
grant select on t280 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t280 where chave = p_chave
$$;

insert into public.anuncios (codigo, titulo, tipo, bairro, cidade, area_total)
values ('PGT280', 'Terreno em Pipa', 'terreno', 'Pipa', 'Tibau do Sul', 1072);

-- Cliente com ficha, conversa, a pergunta, o "Vou verificar" da IA e o aviso aberto (agora).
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
  values ('whatsapp'::app.channel, '+5584999928000', p_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos', now())
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Dá para ver no mapa onde fica cada lote?', 'system', 'crm')
  returning id into v_msg;
  v_r := public.ia_atendente_pedir_decisao(v_conv, v_msg, p_tipo, 'Dá para ver no mapa onde fica cada lote?',
           'PGT280', case when p_tipo = 'proposta' then 250000 end,
           '[{"rotulo": "Só no local", "resposta": "A divisão de cada lote a gente mostra no terreno."}]'::jsonb,
           'Vou verificar e te retorno.', 7, 'atendente-imova@v12');
  insert into t280 values ('conversa_' || p_chave, v_conv), ('d_' || p_chave, (v_r ->> 'decisao_id')::uuid);
end $$;
select pg_temp.cliente('arthur', 'Arthur Teste', '+5584988828001');
select pg_temp.cliente('prop', 'Priscila Teste', '+5584988828002', 'proposta');
select pg_temp.cliente('consulta', 'Carla Teste', '+5584988828003', 'proposta');

create function pg_temp.d(p_chave text) returns public.ia_decisoes language sql stable as $$
  select * from public.ia_decisoes where id = pg_temp.id('d_' || p_chave)
$$;
create function pg_temp.saidas(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.messages
   where conversation_id = pg_temp.id('conversa_' || p_chave) and direction = 'out'::app.msg_direction
$$;
create temp table antes280 as
select (select pg_temp.saidas('arthur')) as saidas,
       (select app.ia_atende(pg_temp.id('conversa_arthur'))) as ia,
       (select count(*) from public.ingest_dedup where queue = 'ai_jobs') as fila;

-- ---------------------------------------------------------------------
-- 1. Quem ignora
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.ia_decisao_ignorar(pg_temp.id('d_arthur')) ->> 'motivo', 'sem_permissao',
          'o gestor não ignora');
select pg_temp.sair();
select is((pg_temp.d('arthur')).situacao, 'aberta', 'o aviso continua aberto depois da recusa');

select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.ia_decisao_ignorar(gen_random_uuid()) ->> 'motivo', 'nao_existe', 'aviso que não existe');

-- ---------------------------------------------------------------------
-- 2. O aviso some
-- ---------------------------------------------------------------------
select ok((public.ia_decisao_ignorar(pg_temp.id('d_arthur')) ->> 'ok')::boolean, 'o admin ignora');
select pg_temp.sair();
select is((pg_temp.d('arthur')).situacao, 'ignorada', 'o aviso fica ignorado');
select is((pg_temp.d('arthur')).decidido_por, pg_temp.ana(), 'com quem ignorou');
select ok((pg_temp.d('arthur')).decidido_em is not null, 'e quando');
select ok((pg_temp.d('arthur')).escolha is null and (pg_temp.d('arthur')).texto_decidido is null,
          'sem escolha nem texto');

select pg_temp.entrar(pg_temp.beto(), 'admin');
select ok(not exists (select 1 from jsonb_array_elements(public.ia_decisoes_abertas()) x
                       where x ->> 'id' = pg_temp.id('d_arthur')::text),
          'sai da lista de avisos abertos de todos os admins');

-- ---------------------------------------------------------------------
-- 4. O primeiro vale
-- ---------------------------------------------------------------------
select is(public.ia_decisao_ignorar(pg_temp.id('d_arthur')) ->> 'motivo', 'ja_decidido',
          'ignorar de novo: já decidido');
select is(public.ia_decisao_ignorar(pg_temp.id('d_arthur')) ->> 'por', 'Ana Admin', 'diz quem ignorou');
select is(public.ia_decisao_decidir(pg_temp.id('d_arthur'), 'sugestao', null, null, 0) ->> 'motivo',
          'ja_decidido', 'responder depois de ignorado: já decidido');
select is(public.ia_decisao_no_caderno(pg_temp.id('d_arthur')) ->> 'motivo', 'ja_decidido',
          '"Já coloquei no caderno" depois de ignorado: já decidido');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 3. Nada mais acontece
-- ---------------------------------------------------------------------
select is(pg_temp.saidas('arthur'), (select saidas from antes280), 'nenhuma mensagem ao cliente');
select is(app.ia_atende(pg_temp.id('conversa_arthur')), (select ia from antes280),
          'a IA fica como estava na conversa');
select is((select count(*) from public.ingest_dedup where queue = 'ai_jobs'), (select fila from antes280),
          'nada na fila da IA (nem a sugestão de nota)');
select app.avisos_push_varrer_decisoes();
select ok(not exists (select 1 from app.push_fila where chave like 'decisao_pedida:' || pg_temp.id('d_arthur') || ':%'),
          'a rodada dos avisos não manda push do aviso ignorado');
select ok(exists (select 1 from app.push_fila where chave like 'decisao_pedida:' || pg_temp.id('d_prop') || ':%'),
          'e o aviso aberto continua mandando');

-- ---------------------------------------------------------------------
-- 5. Proposta e consultando
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.beto(), 'admin');
select ok((public.ia_decisao_ignorar(pg_temp.id('d_prop')) ->> 'ok')::boolean, 'a proposta de valor se ignora');
select pg_temp.sair();
update public.ia_decisoes set situacao = 'consultando', consultando_por = pg_temp.beto(), consultando_em = now()
 where id = pg_temp.id('d_consulta');
select pg_temp.entrar(pg_temp.beto(), 'admin');
select ok((public.ia_decisao_ignorar(pg_temp.id('d_consulta')) ->> 'ok')::boolean,
          'a que está consultando o proprietário também');
select pg_temp.sair();
select is((pg_temp.d('consulta')).situacao, 'ignorada', 'e fica ignorada');

-- ---------------------------------------------------------------------
-- 6. Quem executa
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.ia_decisao_ignorar(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.ia_decisao_ignorar(uuid)', 'execute'),
          'só quem entrou executa');

select * from finish();
rollback;
