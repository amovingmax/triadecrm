-- =====================================================================
-- pgTAP — Os anúncios da Meta com quem veio por eles (migração 20261207200000)
--
-- Aprovado pelo dono em 07/12/2026 ("pode construir"): o CRM como "pixel" dos
-- anúncios patrocinados da Meta. Este arquivo prova:
--
--   1. O ANÚNCIO SE CADASTRA SOZINHO na primeira pessoa (título, texto, link,
--      tipo, 1ª e última chegada), sem dizer se é da Imova;
--   2. CADA PESSOA fica registrada no anúncio, com o código do clique; quem
--      toca de novo soma um clique e troca o código; outra pessoa entra ao lado;
--   3. NÃO ENTRA: mensagem sem id de anúncio, id estranho, mensagem que sai e a
--      conversa do treino; e o gatilho nunca derruba a mensagem;
--   4. O BLOCO DA ABA traz nome, número inteiro, chegada, temperatura,
--      situação e quem atende; os da Imova vêm primeiro;
--   5. QUEM VÊ: admin, gestor e SDR leem; só admin e gestor marcam; sem login
--      e embaixador, nada; ninguém escreve direto nas tabelas.
--
-- Só na Imova. Os ids de anúncio são do pgTAP e o relatório é filtrado por
-- eles (o bloco é de todos os anúncios, desde o começo). Roda em transação e
-- desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 238 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(33);

insert into public.allowed_users (email, role, note) values
  ('h238.g@teste.local', 'gestor', 'pgTAP 238'),
  ('h238.s@teste.local', 'sdr', 'pgTAP 238'),
  ('h238.e@teste.local', 'embaixador', 'pgTAP 238');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023801'::uuid, 'h238.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000023802'::uuid, 'h238.s@teste.local', '{"full_name":"Sara Sdr"}'),
  ('a0000000-0000-4000-8000-000000023803'::uuid, 'h238.e@teste.local', '{"full_name":"Eva Embaixadora"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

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

create temp table t238(chave text primary key, valor uuid);
grant all on t238 to authenticated;
create temp table t238_r(r jsonb);
grant all on t238_r to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t238 where chave = p_chave
$$;

-- Uma conversa de cliente, atendida pelo gestor.
create function pg_temp.conversa(p_chave text, p_tel text, p_nome text) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status)
  values ('whatsapp'::app.channel, '+5584999923800', p_tel, p_nome,
          'a0000000-0000-4000-8000-000000023801'::uuid, 'aguardando_nos')
  returning id into v;
  insert into t238 values (p_chave, v);
  return v;
end $$;

-- Uma mensagem que chega, com o `conteudo` que o wa-webhook grava.
create function pg_temp.chega(p_chave text, p_conteudo jsonb, p_quando timestamptz) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, conteudo, created_at)
  values (pg_temp.id(p_chave), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Tenho interesse', 'system', 'crm', p_conteudo, p_quando)
  returning id into v;
  return v;
end $$;

create function pg_temp.anuncio(p_id text, p_titulo text, p_clique text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('anuncio', jsonb_strip_nulls(jsonb_build_object(
    'id', p_id, 'titulo', p_titulo, 'corpo', 'Lotes perto da mata', 'url', 'https://fb.me/' || p_id,
    'tipo', 'ad', 'clique', p_clique)))
$$;

-- =====================================================================
-- 1 e 2. A primeira pessoa cadastra o anúncio; cada pessoa fica nele
-- =====================================================================
select pg_temp.conversa('marcos', '+5584990002231', 'Marcos Vieira');
select pg_temp.conversa('patricia', '+5583990007710', 'Patrícia Souza');
insert into t238 values ('marcos.msg1',
  pg_temp.chega('marcos', pg_temp.anuncio('9990238001', 'Terrenos na Mata', 'CLQ-1'), now() - interval '3 days'));

select is((select da_imova from public.anuncios_da_meta where anuncio_id = '9990238001'), null,
  'o anúncio novo se cadastra sozinho, sem dizer se é da Imova');
select is((select titulo || ' · ' || corpo || ' · ' || link || ' · ' || tipo
             from public.anuncios_da_meta where anuncio_id = '9990238001'),
  'Terrenos na Mata · Lotes perto da mata · https://fb.me/9990238001 · ad',
  'guarda o título, o texto, o link e o tipo');
select is((select clique from public.anuncio_da_meta_pessoas
            where anuncio_id = '9990238001' and conversation_id = pg_temp.id('marcos')),
  'CLQ-1', 'a pessoa fica no anúncio com o código do clique');
select is((select message_id from public.anuncio_da_meta_pessoas
            where anuncio_id = '9990238001' and conversation_id = pg_temp.id('marcos')),
  pg_temp.id('marcos.msg1'), 'e com a mensagem da primeira vez');

-- Marcos toca de novo, com o título mudado na Meta.
select pg_temp.chega('marcos', pg_temp.anuncio('9990238001', 'Terrenos na Mata da Pipa', 'CLQ-2'), now() - interval '1 day');
select is((select cliques from public.anuncio_da_meta_pessoas
            where anuncio_id = '9990238001' and conversation_id = pg_temp.id('marcos')),
  2, 'quem toca de novo soma um clique');
select is((select clique from public.anuncio_da_meta_pessoas
            where anuncio_id = '9990238001' and conversation_id = pg_temp.id('marcos')),
  'CLQ-2', 'e fica o código do último clique');
select is((select titulo from public.anuncios_da_meta where anuncio_id = '9990238001'),
  'Terrenos na Mata da Pipa', 'o título acompanha o último clique');
select ok((select primeira_em < ultima_em from public.anuncios_da_meta where anuncio_id = '9990238001'),
  'a 1ª e a última chegada do anúncio ficam separadas');

-- Patrícia chega pelo mesmo anúncio, sem código de clique (mensagem antiga).
select pg_temp.chega('patricia', pg_temp.anuncio('9990238001', null, null), now() - interval '2 days');
select is((select count(*)::int from public.anuncio_da_meta_pessoas where anuncio_id = '9990238001'),
  2, 'outra pessoa entra ao lado');
select is((select titulo from public.anuncios_da_meta where anuncio_id = '9990238001'),
  'Terrenos na Mata da Pipa', 'clique sem título não apaga o título');
select is((select clique from public.anuncio_da_meta_pessoas
            where anuncio_id = '9990238001' and conversation_id = pg_temp.id('patricia')),
  null, 'sem código de clique, fica sem');

-- Clique antigo que chega depois (carga fora de ordem) não troca o código novo.
select pg_temp.chega('marcos', pg_temp.anuncio('9990238001', 'Título velho', 'CLQ-0'), now() - interval '5 days');
select is((select clique || ' · ' || cliques from public.anuncio_da_meta_pessoas
            where anuncio_id = '9990238001' and conversation_id = pg_temp.id('marcos')),
  'CLQ-2 · 3', 'clique mais velho conta, mas não troca o código do último');
select is((select titulo from public.anuncios_da_meta where anuncio_id = '9990238001'),
  'Terrenos na Mata da Pipa', 'nem o título');
select is((select message_id from public.anuncio_da_meta_pessoas
            where anuncio_id = '9990238001' and conversation_id = pg_temp.id('marcos')),
  (select id from public.messages where conversation_id = pg_temp.id('marcos')
    order by created_at limit 1), 'a primeira vez passa a ser a mais velha');

-- =====================================================================
-- 3. O que não entra
-- =====================================================================
select pg_temp.conversa('outros', '+5584990000458', 'Lu');
select pg_temp.chega('outros', '{"anuncio": {"titulo": "Sem id", "tipo": "ad"}}'::jsonb, now());
select lives_ok($$select pg_temp.chega('outros', '{"anuncio": {"id": "id com espaço; drop", "tipo": "ad"}}'::jsonb, now())$$,
  'id estranho não derruba a mensagem');
select lives_ok($$select pg_temp.chega('outros', '{"anuncio": "texto solto"}'::jsonb, now())$$,
  'anúncio fora de forma não derruba a mensagem');
select is((select count(*)::int from public.anuncio_da_meta_pessoas where conversation_id = pg_temp.id('outros')),
  0, 'sem id de anúncio válido, a pessoa não entra');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, conteudo,
                             sent_by, wa_message_id, created_at, sent_at)
values (pg_temp.id('outros'), 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
        'pgtap238', 'human', 'echo', '{"anuncio": {"id": "9990238099", "tipo": "ad"}}'::jsonb,
        'a0000000-0000-4000-8000-000000023801'::uuid,
        'wamid.PGTAP238.' || gen_random_uuid(), now(), now());
select is((select count(*)::int from public.anuncios_da_meta where anuncio_id = '9990238099'), 0,
  'mensagem que sai não cadastra anúncio');
select is((select count(*)::int from public.anuncio_da_meta_pessoas
            where conversation_id is not distinct from app.ia_conversa_de_treino()), 0,
  'a conversa do treino nunca entra');

-- =====================================================================
-- 4. O bloco da aba
-- =====================================================================
insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde)
values (pg_temp.id('marcos'), 'quente', 9, array['pediu_visita'], now());
update public.conversations set arquivada_em = now() where id = pg_temp.id('patricia');
-- Um segundo anúncio, que vai ser marcado como da Imova.
select pg_temp.conversa('roberto', '+5511990009013', 'Roberto Lima');
select pg_temp.chega('roberto', pg_temp.anuncio('9990238002', 'Lote de 2.000 m²', 'CLQ-9'), now() - interval '4 days');

select throws_ok($$select public.relatorio_imova_anuncios_da_meta()$$, '42501', null, 'sem login, nada');
select pg_temp.entrar('a0000000-0000-4000-8000-000000023803'::uuid, 'embaixador');
select throws_ok($$select public.relatorio_imova_anuncios_da_meta()$$, '42501', null, 'o embaixador não vê');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000023802'::uuid, 'sdr');
select throws_ok($$select public.anuncio_da_meta_marcar('9990238002', true)$$, '42501', null,
  'o SDR não diz de quem é o anúncio');
insert into t238_r select public.relatorio_imova_anuncios_da_meta();
select is((select r ->> 'pode_marcar' from t238_r), 'false', 'o SDR lê o bloco, sem o botão de marcar');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000023801'::uuid, 'gestor');
select lives_ok($$select public.anuncio_da_meta_marcar('9990238002', true)$$,
  'o gestor marca o anúncio cadastrado sozinho como da Imova');
delete from t238_r;
insert into t238_r select public.relatorio_imova_anuncios_da_meta();
select pg_temp.sair();

create function pg_temp.anuncio_do_bloco(p_id text) returns jsonb language sql stable as $$
  select a from t238_r, jsonb_array_elements(r -> 'anuncios') a where a ->> 'id' = p_id
$$;
create function pg_temp.pessoa_do_bloco(p_id text, p_chave text) returns jsonb language sql stable as $$
  select p from jsonb_array_elements(pg_temp.anuncio_do_bloco(p_id) -> 'pessoas') p
   where (p ->> 'conversation_id')::uuid = pg_temp.id(p_chave)
$$;

select is((select r ->> 'pode_marcar' from t238_r), 'true', 'o gestor tem o botão de marcar');
select ok((select (select array_agg(a ->> 'id') from jsonb_array_elements(r -> 'anuncios') a
                     where a ->> 'id' like '9990238%')
             from t238_r) = array['9990238002', '9990238001'],
  'o da Imova vem antes do que ninguém marcou');
select is(jsonb_array_length(pg_temp.anuncio_do_bloco('9990238001') -> 'pessoas'), 2,
  'cada anúncio traz quem veio por ele');
select is(pg_temp.pessoa_do_bloco('9990238001', 'marcos') ->> 'telefone', '+5584990002231',
  'o número vem inteiro');
select is(pg_temp.pessoa_do_bloco('9990238001', 'marcos') ->> 'nome', 'Marcos Vieira', 'com o nome');
select is((pg_temp.pessoa_do_bloco('9990238001', 'marcos') ->> 'temperatura')
          || ' · ' || (pg_temp.pessoa_do_bloco('9990238001', 'marcos') -> 'motivos' ->> 0)
          || ' · ' || (pg_temp.pessoa_do_bloco('9990238001', 'marcos') ->> 'cliques'),
  'quente · pediu_visita · 3', 'a temperatura do Funil, o motivo e quantas vezes tocou');
select is((pg_temp.pessoa_do_bloco('9990238001', 'patricia') ->> 'concluida')
          || ' · ' || coalesce(pg_temp.pessoa_do_bloco('9990238001', 'patricia') ->> 'esperando', 'nulo')
          || ' · ' || (pg_temp.pessoa_do_bloco('9990238001', 'marcos') ->> 'esperando')
          || ' · ' || (pg_temp.pessoa_do_bloco('9990238001', 'marcos') ->> 'responsavel'),
  'true · nulo · gente · Gil Gestor', 'a situação (concluída ou esperando a gente) e quem atende');

-- =====================================================================
-- 5. Ninguém escreve direto
-- =====================================================================
select ok(not has_table_privilege('authenticated', 'public.anuncio_da_meta_pessoas', 'insert')
          and not has_table_privilege('authenticated', 'public.anuncio_da_meta_pessoas', 'update')
          and not has_table_privilege('authenticated', 'public.anuncios_da_meta', 'insert'),
  'a equipe não escreve nas tabelas: só o gatilho e o botão de marcar');
select ok(not has_function_privilege('authenticated', 'app.anuncio_da_meta_registrar(uuid)', 'execute'),
  'nem chama o registro do gatilho');

select * from finish();
rollback;
