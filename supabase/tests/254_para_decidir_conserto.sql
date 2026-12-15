-- =====================================================================
-- pgTAP — Para decidir: o conserto da revisão (migração 20261209280000, Imova)
--
-- Prova:
--   1. o endereço de quem tem ficha é `?org=`; de quem não tem, `?cliente=`;
--   2. cada conversa vira um item com o seu endereço (até 10), e `pessoas`
--      conta conversas;
--   3. cada grupo só para quem pode decidi-lo (pergunta da IA só admin; régua e
--      vantagens admin e gestor; etapa também o SDR);
--   4. o que a tela não mostra não conta: vantagem vencida, nota com mais de 30
--      dias, lote de imóvel fora do ar, terreno rascunho ou já olhado.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 254 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(16);

insert into public.allowed_users (email, role, note) values ('g254@teste.local', 'gestor', 'pgTAP 254');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025401'::uuid, 'g254@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.entrar(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-000000025401', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.grupo(p_papel text, p_tipo text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(p_papel);
  select g into v from jsonb_array_elements(public.para_decidir() -> 'grupos') g where g ->> 'tipo' = p_tipo;
  perform pg_temp.sair();
  return coalesce(v, '{"n": 0, "pessoas": 0, "itens": []}'::jsonb);
end $$;
create function pg_temp.n(p_papel text, p_tipo text) returns int language sql as $$
  select (pg_temp.grupo(p_papel, p_tipo) ->> 'n')::int
$$;
-- O item de uma conversa no grupo (pelo endereço).
create function pg_temp.item(p_tipo text, p_link text) returns jsonb language sql as $$
  select i from jsonb_array_elements(pg_temp.grupo('admin', p_tipo) -> 'itens') i where i ->> 'link' = p_link
$$;

-- O que já existe no banco de prévia entra na conta: o teste mede o que muda.
create temp table antes as
select t, pg_temp.n('admin', t) as n
  from unnest(array['vantagens', 'notas', 'lotes', 'construtoras']) t;
create function pg_temp.mais(p_tipo text) returns int language sql as $$
  select pg_temp.n('admin', p_tipo) - (select n from antes where t = p_tipo)
$$;

-- Ana tem ficha; Bia não (conversa fora da base).
insert into public.organizations (id, kind, name, phone_e164, source_id)
values ('b0000000-0000-4000-8000-000000025401', 'produtor', 'Ana Prado', '+5584900254001',
        (select id from public.sources where slug = 'captura_campo'));
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome) values
  ('c0000000-0000-4000-8000-000000025401', 'whatsapp', '+5584999925400', '+5584900254001',
   'b0000000-0000-4000-8000-000000025401', 'Ana Prado'),
  ('c0000000-0000-4000-8000-000000025402', 'whatsapp', '+5584999925400', '+5584900254002', null, 'Bia Souza');

set local session_replication_role = replica;

-- Uma pergunta da IA na conversa da Ana (uma aberta por conversa), uma na da Bia.
insert into public.ia_decisoes (id, conversation_id, tipo, pergunta, situacao, criado_em) values
  ('e0000000-0000-4000-8000-000000025401', 'c0000000-0000-4000-8000-000000025401', 'pergunta', 'Aceita permuta?', 'aberta', now() - interval '3 hours'),
  ('e0000000-0000-4000-8000-000000025402', 'c0000000-0000-4000-8000-000000025402', 'pergunta', 'Tem vaga?', 'aberta', now() - interval '1 hour');

-- Uma régua aberta.
-- Só uma régua aberta por vez (índice único): se o banco de prévia já tem uma, ela serve.
insert into public.funil_regua_sugestoes (de, para, quentes, certos, situacao)
select 6, 7, 5, 1, 'aberta' where not exists (select 1 from public.funil_regua_sugestoes where situacao = 'aberta');

-- Vantagens: uma válida, uma vencida.
insert into public.mercado_argumentos (imovel_codigo, chave, regra, eixo, forca, molde, texto, fonte_texto,
                                       data_dado, coletado_em, valido_ate, hash_dados, motor_versao, status)
values ('PGT254A', 'k254a', 'P1', 'preco', 'A', 'P1', 'Dos 30 terrenos de tamanho parecido, 28 pedem mais pelo m².', 'pelos anúncios da região', current_date - 1, now(),
        current_date + 10, 'hash-pgtap-254', 'teste', 'proposto'),
       ('PGT254B', 'k254b', 'P1', 'preco', 'A', 'P1', 'Dos 30 terrenos de tamanho parecido, 28 pedem mais pelo m².', 'pelos anúncios da região', current_date - 40, now() - interval '40 days',
        current_date - 1, 'hash-pgtap-254', 'teste', 'proposto');

-- Notas sugeridas: uma nova, uma de 40 dias.
insert into public.ia_notas_sugeridas (decisao_id, origem, pergunta, resposta, escopo_sugerido, texto_geral, situacao, criado_em) values
  ('e0000000-0000-4000-8000-000000025401', 'resposta', 'P?', 'R.', 'geral', 'Nota nova.', 'sugerida', now()),
  ('e0000000-0000-4000-8000-000000025402', 'resposta', 'P?', 'R.', 'geral', 'Nota velha.', 'sugerida', now() - interval '40 days');

-- Anúncios: dois terrenos grandes no ar, um rascunho, e um pausado.
create temp table t254 (chave text primary key, id uuid);
create function pg_temp.anuncio(p_chave text, p_situacao text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.anuncios (codigo, titulo, tipo, negocio, situacao, preco_venda, area_total, bairro, cidade, descricao)
  values ('PGT254' || upper(p_chave), 'Terreno ' || p_chave, 'terreno', 'venda', p_situacao, 5500000, 3000,
          'Capim Macio', 'Natal', 'Terreno plano.')
  returning id into v;
  insert into t254 values (p_chave, v);
  return v;
end $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t254 where chave = p $$;
select pg_temp.anuncio('t1', 'no_ar'), pg_temp.anuncio('t2', 'no_ar'),
       pg_temp.anuncio('rasc', 'rascunho'), pg_temp.anuncio('paus', 'pausado');
insert into public.terreno_roteiro (anuncio_id, situacao, chave, feito_em) values
  (pg_temp.id('t1'), 'pronto', 'r1', now()), (pg_temp.id('t2'), 'pronto', 'r2', now()),
  (pg_temp.id('rasc'), 'pronto', 'r3', now());

-- Lotes da Prospecção: um de imóvel no ar, um de imóvel pausado.
insert into public.lotes_de_clientes (nome, feito_por, anuncio_id) values
  ('PGT254T1 · público', 'prospeccao', pg_temp.id('t1')),
  ('PGT254PAUS · público', 'prospeccao', pg_temp.id('paus'));

set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 1 e 2. Endereço certo, um item por conversa
-- ---------------------------------------------------------------------
select ok(pg_temp.item('pergunta_ia', '/conversas?org=b0000000-0000-4000-8000-000000025401&conversa=c0000000-0000-4000-8000-000000025401') is not null,
          'quem tem ficha abre pela ficha, no número dela (?org=…&conversa=)');
select ok(pg_temp.item('pergunta_ia', '/conversas?cliente=c0000000-0000-4000-8000-000000025402') is not null,
          'quem não tem ficha abre pela conversa (?cliente=)');
select is(jsonb_array_length(pg_temp.grupo('admin', 'pergunta_ia') -> 'itens'),
          least((pg_temp.grupo('admin', 'pergunta_ia') ->> 'pessoas')::int, 10),
          'um item por conversa, até 10');
select is((pg_temp.grupo('admin', 'pergunta_ia') ->> 'pessoas')::int,
          (pg_temp.grupo('admin', 'pergunta_ia') ->> 'n')::int,
          'pessoas: uma por conversa (uma pergunta aberta por conversa)');
select is(pg_temp.item('pergunta_ia', '/conversas?org=b0000000-0000-4000-8000-000000025401&conversa=c0000000-0000-4000-8000-000000025401') ->> 'nome', 'Ana',
          'o item traz o primeiro nome');

-- ---------------------------------------------------------------------
-- 3. Cada grupo para quem pode decidir
-- ---------------------------------------------------------------------
select is(pg_temp.n('gestor', 'pergunta_ia'), 0, 'o gestor não vê a pergunta da IA (só admin responde)');
select ok(pg_temp.n('admin', 'regua') >= 1 and pg_temp.n('gestor', 'regua') >= 1,
          'admin e gestor veem a régua');
select is(pg_temp.n('sdr', 'regua'), 0, 'o SDR não vê a régua (a tela é de admin e gestor)');
select is(pg_temp.n('sdr', 'vantagens'), 0, 'o SDR não vê as vantagens (a tela é de admin e gestor)');

-- ---------------------------------------------------------------------
-- 4. Só o que a tela mostra
-- ---------------------------------------------------------------------
select is(pg_temp.mais('vantagens'), 1, 'vantagem vencida não conta');
select is(pg_temp.mais('notas'), 1, 'nota sugerida há mais de 30 dias não conta');
select is(pg_temp.mais('lotes'), 1, 'lote de imóvel fora do ar não conta');
select ok(pg_temp.item('lotes', '/ligar?lote=' || (select id from public.lotes_de_clientes where nome = 'PGT254T1 · público')) is not null,
          'o lote abre direto nele');
select is(pg_temp.mais('construtoras'), 2, 'terreno rascunho não conta');

insert into public.terreno_compradoras (anuncio_id, grupo, situacao) values (pg_temp.id('t1'), 'g1', 'nao_serve');
select is(pg_temp.mais('construtoras'), 1, 'a equipe olhou o terreno (até "não serve"): sai da lista');

-- ---------------------------------------------------------------------
-- Total
-- ---------------------------------------------------------------------
select pg_temp.entrar('admin');
select is((public.para_decidir() ->> 'total')::int,
          (select sum((g ->> 'n')::int)::int from jsonb_array_elements(public.para_decidir() -> 'grupos') g),
          'o total é a soma dos grupos');
select pg_temp.sair();

select * from finish();
rollback;
