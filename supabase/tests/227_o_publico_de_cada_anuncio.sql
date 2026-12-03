-- =====================================================================
-- pgTAP — Prospecção, Etapa 1: o público de cada anúncio
-- (migração 20261202100000, Imova)
--
-- Prova:
--   1. o relógio: anúncio no ar ou em rascunho vai à IA uma vez; sem mudança,
--      não volta; mudou (o preço), volta; o pausado não vai; o que ficou na
--      fila volta até três vezes;
--   2. a entrada: o anúncio, os parecidos do mercado, a procura (quem
--      perguntou dele) e a base, sem fora do assunto, bloqueado, quem não
--      quer contato, quem não tem perfil nem quem perguntou deste; o Parceiro
--      entra com a marca;
--   3. a gravação: finalidade fora da lista sai; só entra quem está na base;
--      uma vez por fila; o erro deixa o público anterior;
--   4. a tela: só a gestão vê; "Não combina" não volta; quem a IA deixou de
--      sugerir e ninguém chamou sai; o chamado fica;
--   5. o acerto: mensagem da equipe depois da sugestão e resposta em até 7 dias;
--   6. o diário, as permissões e o relógio.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 227 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(59);

insert into public.allowed_users (email, role, note) values
  ('a227@teste.local', 'admin', 'pgTAP 227'),
  ('g227@teste.local', 'gestor', 'pgTAP 227'),
  ('e227@teste.local', 'embaixador', 'pgTAP 227');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022701'::uuid, 'a227@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000022702'::uuid, 'g227@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000022703'::uuid, 'e227@teste.local', '{"full_name":"Eva Embaixadora"}');

create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022702'::uuid $$;
create function pg_temp.eva() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022703'::uuid $$;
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

-- O cenário do teste: só os anúncios, conversas e parecidos daqui contam.
set local session_replication_role = replica;
update public.anuncios set excluido_em = now() where excluido_em is null;
update public.conversations set bloqueada_em = now() where bloqueada_em is null;
update public.mercado_anuncios set estado = 'vencido' where estado = 'ok';
delete from public.anuncio_publico;
create temp table t227 (chave text primary key, id uuid);
grant select on t227 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$ select id from t227 where chave = p_chave $$;

-- Os anúncios: um lote em Pipa no ar, um apartamento em rascunho e um pausado.
create function pg_temp.anuncio(p_chave text, p_codigo text, p_tipo text, p_situacao text, p_preco numeric,
                                p_area numeric, p_bairro text, p_cidade text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.anuncios (codigo, titulo, tipo, negocio, situacao, preco_venda, area_total, area_util, bairro, cidade, descricao)
  values (p_codigo, 'Anúncio ' || p_codigo, p_tipo, 'venda', p_situacao, p_preco,
          case when p_tipo = 'terreno' then p_area end, case when p_tipo <> 'terreno' then p_area end,
          p_bairro, p_cidade, 'Descrição de teste do ' || p_codigo)
  returning id into v;
  insert into t227 values (p_chave, v);
  return v;
end $$;
select pg_temp.anuncio('lote', 'PGT227L', 'terreno', 'no_ar', 334500, 446, 'Pipa', 'Tibau do Sul');
select pg_temp.anuncio('apto', 'PGT227A', 'apartamento', 'rascunho', 160000, 52, 'Lagoa Nova', 'Natal');
select pg_temp.anuncio('pausado', 'PGT227P', 'casa', 'pausado', 120000, 60, 'Ponta Negra', 'Natal');

-- Dez parecidos do lote em Pipa (de R$ 700 a R$ 790 o m²); um vencido e um quase gêmeo não contam.
insert into public.mercado_coletas (fonte, coletor_versao, situacao, fim) values ('chavesnamao-mcp', 'pgtap227', 'ok', now());
create function pg_temp.parecido(p_chave text, p_preco bigint, p_area numeric, p_estado text default 'ok')
returns uuid language plpgsql as $$
declare v uuid; c bigint := (select max(id) from public.mercado_coletas where coletor_versao = 'pgtap227');
begin
  insert into public.mercado_anuncios (fonte, id_externo, url, modo, tipo, sub, titulo, preco, area_total,
                                       bairro, cidade, regiao_id, primeira_coleta_id, ultima_coleta_id, estado)
  values ('chavesnamao-mcp', 'pgtap227-' || p_chave, 'https://exemplo-permitido.com.br/imovel/' || p_chave,
          'venda', 'terreno', 'terreno', 'Terreno ' || p_chave, p_preco, p_area, 'Pipa', 'Tibau do Sul',
          'tibau-do-sul-pipa', c, c, p_estado)
  returning id into v;
  insert into t227 values (p_chave, v);
  return v;
end $$;
select pg_temp.parecido('m' || g, (690 + 10 * g) * 450, 450) from generate_series(1, 10) g;
select pg_temp.parecido('m-vencido', 1000, 450, 'vencido');
select pg_temp.parecido('m-gemeo', 1000, 450);
update public.mercado_anuncios set grupo_dup = pg_temp.id('m1') where id = pg_temp.id('m-gemeo');

-- Os clientes. Cada um com ficha, perfil e uma mensagem; alguns fora da base.
create function pg_temp.cliente(p_chave text, p_perfil jsonb, p_extra jsonb default '{}') returns uuid
language plpgsql as $$
declare v_org uuid := gen_random_uuid(); v_conv uuid; v_tel text := '+558490227' || lpad((select count(*) + 10 from t227)::text, 4, '0');
begin
  set local session_replication_role = origin;
  insert into public.organizations (id, name, phone_e164, source_id, do_not_contact)
  values (v_org, 'Org ' || p_chave, v_tel, (select id from public.sources where slug = 'captura_campo'),
          coalesce((p_extra ->> 'nao_quer')::boolean, false));
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id, status,
                                    last_inbound_at, bloqueada_em)
  values ('whatsapp'::app.channel, '+5584999922700', v_tel, 'Cliente ' || p_chave, v_org, 'aguardando_nos',
          now() - interval '2 days', case when (p_extra ->> 'bloqueada')::boolean then now() end)
  returning id into v_conv;
  set local session_replication_role = replica;
  insert into public.ficha_da_conversa (conversation_id, organization_id, dados_extraidos)
  values (v_conv, v_org, p_perfil);
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
  values (v_conv, 'in', 'text', 'received', 'Olá', 'system', now() - interval '2 days');
  if (p_extra ->> 'parceiro')::boolean then
    insert into public.consultoria (organization_id) values (v_org);
  end if;
  if p_extra ? 'temperatura' then
    insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde, atualizada_em)
    values (v_conv, p_extra ->> 'temperatura', 0, '{}'::text[], now(), now());
  end if;
  if p_extra ? 'perguntou' then
    insert into public.interesse_no_imovel (conversation_id, codigo, nivel, perguntas, primeiro_em, atualizado_em)
    values (v_conv, p_extra ->> 'perguntou', 'interessado', array['escritura', 'aceita FGTS'], now(), now());
  end if;
  insert into t227 values (p_chave, v_conv);
  return v_conv;
end $$;
create function pg_temp.perfil(variadic p text[]) returns jsonb language sql immutable as $$
  select jsonb_object_agg(p[i], jsonb_build_object('valor', p[i + 1])) from generate_series(1, array_length(p, 1), 2) i
$$;
select pg_temp.cliente('pipa', pg_temp.perfil('tipo_imovel', 'terreno', 'bairros', 'Pipa'), '{"temperatura": "morno"}');
select pg_temp.cliente('parceiro', pg_temp.perfil('finalidade', 'compra para investimento', 'tipo_imovel', 'apartamento'), '{"parceiro": true}');
select pg_temp.cliente('fora', pg_temp.perfil('tipo_imovel', 'terreno'), '{"temperatura": "fora"}');
select pg_temp.cliente('perguntou', pg_temp.perfil('finalidade', 'compra', 'forma_pagamento', 'FGTS'), '{"perguntou": "PGT227L"}');
select pg_temp.cliente('bloqueada', pg_temp.perfil('tipo_imovel', 'terreno'), '{"bloqueada": true}');
select pg_temp.cliente('nao_quer', pg_temp.perfil('tipo_imovel', 'terreno'), '{"nao_quer": true}');
select pg_temp.cliente('sem_perfil', '{}'::jsonb);
set local session_replication_role = origin;

create function pg_temp.na_fila(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.ingest_dedup d
   where d.queue = 'ai_jobs' and d.idempotency_key like 'montar_publico:' || pg_temp.id(p_chave) || ':%'
$$;
create function pg_temp.pub(p_chave text) returns public.anuncio_publico language sql stable as $$
  select * from public.anuncio_publico where anuncio_id = pg_temp.id(p_chave)
$$;
create function pg_temp.base_de(p_chave text) returns text language sql stable as $$
  select string_agg(t.chave, ',' order by t.chave)
    from jsonb_array_elements(public.publico_entrada(pg_temp.id(p_chave)) -> 'base') b
    join t227 t on t.id = (b ->> 'conversation_id')::uuid
$$;
create function pg_temp.gravar(p_chave text, p_combina text[]) returns jsonb language sql as $$
  select public.publico_gravar(pg_temp.id(p_chave), public.publico_entrada(pg_temp.id(p_chave)) ->> 'chave',
           'Quem quer construir casa de praia em Pipa.', array['construir', 'especular', 'investir'],
           array['a_vista', 'fiado'], 'Pede perto dos parecidos.', 'Escritura.', 'Portais.',
           coalesce((select jsonb_agg(jsonb_build_object('conversation_id', pg_temp.id(c), 'porque', 'Procura parecido.'))
                       from unnest(p_combina) c), '[]'::jsonb),
           null, 'publico-do-anuncio@v1')
$$;

-- ---------------------------------------------------------------------
-- 1. O relógio
-- ---------------------------------------------------------------------
select is(app.publico_rodar(), 2, 'o lote no ar e o apartamento em rascunho vão à IA');
select is(pg_temp.na_fila('lote'), 1::bigint, 'uma chave na fila para o lote');
select is((select q.message ->> 'purpose' from pgmq.q_ai_jobs q where q.message ->> 'anuncio_id' = pg_temp.id('lote')::text),
          'montar_publico', 'o trabalho é montar_publico');
select is(pg_temp.na_fila('pausado'), 0::bigint, 'o pausado não vai');
select is(app.publico_rodar(), 0, 'rodar de novo, sem mudança, não repete');

-- ---------------------------------------------------------------------
-- 2. A entrada
-- ---------------------------------------------------------------------
create temp table t_ent as select public.publico_entrada(pg_temp.id('lote')) as e;
select is((select e ->> 'situacao' from t_ent), 'na_fila', 'na fila');
select is((select e ->> 'chave' from t_ent), (pg_temp.pub('lote')).chave, 'a chave é o md5 do que a IA lê');
select is((select e -> 'anuncio' ->> 'codigo' from t_ent), 'PGT227L', 'o anúncio');
select is((select (e -> 'mercado' ->> 'n')::int from t_ent), 10, 'os dez parecidos (nem o vencido nem o quase gêmeo)');
select is((select (e -> 'mercado' ->> 'mediana_m2')::int from t_ent), 745, 'a mediana do m²');
select is((select e -> 'mercado' ->> 'regiao' from t_ent), (select nome from public.mercado_regioes where id = 'tibau-do-sul-pipa'),
          'o nome da região');
select is((select (e -> 'procura' ->> 'conversas')::int from t_ent), 1, 'quem perguntou deste anúncio');
select ok((select e -> 'procura' -> 'perguntas' ? 'aceita FGTS' from t_ent), 'o que perguntaram');
select is((select e -> 'procura' -> 'perfis' ->> 0 from t_ent), 'finalidade: compra; pagamento: FGTS; códigos: PGT227L',
          'o que se sabe de quem perguntou, numa linha');
select is(pg_temp.base_de('lote'), 'parceiro,pipa',
          'a base do lote: sem fora do assunto, bloqueado, quem não quer contato, sem perfil e quem perguntou dele');
select is((select b ->> 'resumo' from t_ent, jsonb_array_elements(e -> 'base') b
            where (b ->> 'conversation_id')::uuid = pg_temp.id('parceiro')),
          'já é Parceiro da Imova (fechou algo antes); finalidade: compra para investimento; tipo: apartamento',
          'o Parceiro entra, com a marca');
select is(pg_temp.base_de('apto'), 'parceiro,perguntou,pipa', 'quem perguntou do lote entra na base do apartamento');
select ok((select not (e::text like '%+55849%' or e::text like '%Org %' or e::text like '%Cliente %') from t_ent),
          'nem telefone nem nome vão à IA');
select is(public.publico_entrada(gen_random_uuid()) -> 'existe', 'false'::jsonb, 'anúncio que não existe');

-- ---------------------------------------------------------------------
-- 3. A gravação
-- ---------------------------------------------------------------------
select is(pg_temp.gravar('lote', array['pipa', 'fora']) ->> 'combina', '1', 'só entra quem está na base (o fora do assunto, não)');
select is((pg_temp.pub('lote')).situacao, 'pronto', 'pronto');
select is((pg_temp.pub('lote')).finalidades, array['construir', 'investir'], 'finalidade fora da lista sai');
select is((pg_temp.pub('lote')).pagamentos, array['a_vista'], 'pagamento fora da lista sai');
select is(pg_temp.gravar('lote', array['pipa']) ->> 'motivo', 'ja_feito', 'uma vez por fila');
update public.anuncio_publico set situacao = 'na_fila' where anuncio_id = pg_temp.id('lote');
select is(public.publico_gravar(pg_temp.id('lote'), 'x', p_erro => 'erro_do_modelo') ->> 'situacao', 'pronto',
          'o erro com público anterior...');
select is((pg_temp.pub('lote')).quem_compra, 'Quem quer construir casa de praia em Pipa.', '... deixa o público anterior à vista');
select is(public.publico_gravar(pg_temp.id('apto'), 'x', p_erro => 'erro_do_modelo') ->> 'situacao', 'erro',
          'o erro sem público anterior fica como erro');
select is((pg_temp.pub('apto')).situacao, 'erro', '(erro)');

-- ---------------------------------------------------------------------
-- 4. A tela
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.eva(), 'embaixador');
select is(public.publico_do_anuncio(pg_temp.id('lote')), null, 'embaixador não vê');
select is((select count(*) from public.anuncio_publico), 0::bigint, 'nem a tabela');
select is(public.publico_nao_combina(gen_random_uuid()) ->> 'motivo', 'sem_permissao', 'nem tira ninguém');
select pg_temp.sair();

select pg_temp.entrar(pg_temp.gil(), 'gestor');
create temp table t_tela as select public.publico_do_anuncio(pg_temp.id('lote')) as t;
select is((select t ->> 'quem_compra' from t_tela), 'Quem quer construir casa de praia em Pipa.', 'a gestão vê o público');
select is((select jsonb_array_length(t -> 'combina') from t_tela), 1, 'e quem combina');
select is((select t -> 'combina' -> 0 ->> 'nome' from t_tela), 'Cliente pipa', 'com o nome da conversa');
select is((select t -> 'combina' -> 0 ->> 'temperatura' from t_tela), 'morno', 'a temperatura do Funil');
select is((select t -> 'combina' -> 0 ->> 'contato_em' from t_tela), null, 'ninguém chamou ainda');
select is(public.publico_do_anuncio(pg_temp.id('pausado')) ->> 'situacao', 'ainda_nao', 'anúncio sem público ainda');
select is(public.publico_nao_combina((select (t -> 'combina' -> 0 ->> 'id')::uuid from t_tela)) ->> 'ok', 'true', '"Não combina"');
select is(jsonb_array_length(public.publico_do_anuncio(pg_temp.id('lote')) -> 'combina'), 0, 'sai da lista');
select pg_temp.sair();

-- O lote muda de preço: volta à IA; quem a equipe tirou não volta.
update public.anuncios set preco_venda = 320000 where id = pg_temp.id('lote');
select is(app.publico_rodar(), 1, 'mudou o preço: o lote volta à IA (o apartamento com erro e sem mudança, não)');
select is(pg_temp.gravar('lote', array['pipa']) ->> 'ok', 'true', 'a IA sugere a mesma pessoa');
select is((select situacao from public.anuncio_publico_combina where anuncio_id = pg_temp.id('lote')), 'nao_combina',
          '"Não combina" não volta');

-- ---------------------------------------------------------------------
-- 5. O acerto
-- ---------------------------------------------------------------------
update public.anuncio_publico set situacao = 'na_fila' where anuncio_id = pg_temp.id('apto');
select is(pg_temp.gravar('apto', array['pipa', 'perguntou']) ->> 'combina', '2', 'o apartamento: dois combinam');
update public.anuncio_publico_combina set criado_em = now() - interval '20 days' where anuncio_id = pg_temp.id('apto');
set local session_replication_role = replica;
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at) values
  (pg_temp.id('pipa'), 'out', 'text', 'sent', 'Temos um apartamento que pode te interessar.', 'human', now() - interval '9 days'),
  (pg_temp.id('pipa'), 'in', 'text', 'received', 'Me conta mais!', 'system', now() - interval '8 days'),
  (pg_temp.id('perguntou'), 'out', 'text', 'sent', 'Temos um apartamento.', 'bot_ai', now() - interval '9 days');
set local session_replication_role = origin;
select is(app.publico_rodar(), 0, 'o relógio atualiza o acerto (sem nada novo para a IA)');
select ok((select contato_em is not null and respondeu_em is not null from public.anuncio_publico_combina
            where anuncio_id = pg_temp.id('apto') and conversation_id = pg_temp.id('pipa')),
          'a equipe chamou e ele respondeu no dia seguinte: acerto');
select ok((select contato_em is null from public.anuncio_publico_combina
            where anuncio_id = pg_temp.id('apto') and conversation_id = pg_temp.id('perguntou')),
          'mensagem da IA não conta como contato da equipe');
-- A IA deixa de sugerir os dois: quem foi chamado fica, o outro sai.
update public.anuncio_publico set situacao = 'na_fila' where anuncio_id = pg_temp.id('apto');
select is(pg_temp.gravar('apto', array[]::text[]) ->> 'combina', '0', 'a IA não sugere ninguém agora');
select is((select string_agg(t.chave || '=' || k.situacao, ',' order by t.chave) from public.anuncio_publico_combina k
             join t227 t on t.id = k.conversation_id where k.anuncio_id = pg_temp.id('apto')),
          'perguntou=saiu,pipa=aberta', 'quem foi chamado fica; quem não foi sai');
-- Resposta mais de 7 dias depois do contato não conta.
set local session_replication_role = replica;
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at) values
  (pg_temp.id('perguntou'), 'out', 'text', 'sent', 'Oi, temos um apartamento.', 'human', now() - interval '12 days'),
  (pg_temp.id('perguntou'), 'in', 'text', 'received', 'Desculpe a demora.', 'system', now() - interval '1 day');
set local session_replication_role = origin;
select is((select respondeu_em from app.publico_acerto((select id from public.anuncio_publico_combina
            where anuncio_id = pg_temp.id('apto') and conversation_id = pg_temp.id('perguntou')))), null,
          'resposta mais de 7 dias depois do contato não é acerto');
-- Chamado depois da última rodada do relógio: na hora de gravar, conta.
update public.anuncio_publico_combina set situacao = 'aberta', contato_em = null
 where anuncio_id = pg_temp.id('apto') and conversation_id = pg_temp.id('perguntou');
update public.anuncio_publico set situacao = 'na_fila' where anuncio_id = pg_temp.id('apto');
select is(pg_temp.gravar('apto', array[]::text[]) ->> 'ok', 'true', 'a IA de novo não sugere ninguém');
select is((select situacao from public.anuncio_publico_combina
            where anuncio_id = pg_temp.id('apto') and conversation_id = pg_temp.id('perguntou')), 'aberta',
          'quem a equipe já chamou não sai, mesmo antes de o relógio anotar');

-- O que ficou na fila volta, até três vezes.
update public.anuncio_publico set situacao = 'na_fila', tentativas = 1, enfileirado_em = now() - interval '21 hours'
 where anuncio_id = pg_temp.id('lote');
select is(app.publico_rodar(), 1, 'parado na fila há mais de 20 horas: volta');
select is((pg_temp.pub('lote')).tentativas, 2::smallint, 'a segunda tentativa');
update public.anuncio_publico set tentativas = 3, enfileirado_em = now() - interval '21 hours' where anuncio_id = pg_temp.id('lote');
select is(app.publico_rodar(), 0, 'na terceira, não volta...');
select is((pg_temp.pub('lote')).situacao || '/' || (pg_temp.pub('lote')).quem_compra, 'pronto/Quem quer construir casa de praia em Pipa.',
          '... e o público anterior continua');

-- ---------------------------------------------------------------------
-- 6. O diário, as permissões e o relógio
-- ---------------------------------------------------------------------
select is((select agente || '/' || tarefa from app.diario_tarefa('montar_publico')), 'prospeccao/montar_publico',
          'no diário, a tarefa é da Prospecção');
select is((select agente || '/' || tarefa from app.diario_tarefa('avaliar_oportunidade')), 'oportunidades/avaliar_oportunidade',
          'e as outras continuam');
select ok(not has_function_privilege('authenticated', 'public.publico_entrada(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.publico_gravar(uuid, text, text, text[], text[], text, text, text, jsonb, bigint, text, text)', 'execute')
          and not has_function_privilege('authenticated', 'app.publico_rodar(timestamptz)', 'execute'),
          'as portas do worker e o relógio não são da tela');
select ok(not exists (select 1 from cron.job where jobname = 'publico_rodar')
          and (select schedule from cron.job where jobname = 'diretor_rodar') = '* * * * *',
          'sem horário marcado: o Diretor passa quando a coleta acaba ou o anúncio muda (20261203150000)');

select * from finish();
rollback;
