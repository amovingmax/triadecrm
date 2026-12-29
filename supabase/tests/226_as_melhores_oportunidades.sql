-- =====================================================================
-- pgTAP — Oportunidades: a aba "As melhores" (migração 20261201233000, Imova)
--
-- Prova:
--   1. a conta do mesmo tamanho (`app.oportunidade_prova`): só os de área de
--      0,8x a 1,25x, mesma região, tipo refinado e modo, no ar (estado ok) e
--      representantes do grupo de quase gêmeos;
--   2. a regra: pelo menos 4 do mesmo tamanho, m² até 0,65 da mediana deles e
--      no máximo um outro desse tamanho pedindo tão pouco (até 20% acima);
--      o bolsão (três pedindo o mesmo) fica fora, a dupla entra, o barato só
--      contra os de outro tamanho fica fora, e com 3 para comparar também;
--   3. o cartão leva `perto` e `melhor`; a lista continua só da gestão;
--   4. o aviso: diz quantas novas estão entre as melhores, cita a melhor de
--      fato com os do mesmo tamanho e abre a aba; sem nenhuma, como antes.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 226 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(37);

-- 29/12/2026: a lista fica guardada sem avisar (`oportunidades.aviso`). Aqui se prova o
-- aviso ligado; o desligado está no 303.
update public.app_settings set value = '{"ligado": true}' where key = 'oportunidades.aviso';

insert into public.allowed_users (email, role, note) values
  ('a226@teste.local', 'admin', 'pgTAP 226'),
  ('g226@teste.local', 'gestor', 'pgTAP 226'),
  ('e226@teste.local', 'embaixador', 'pgTAP 226');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022601'::uuid, 'a226@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000022602'::uuid, 'g226@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000022603'::uuid, 'e226@teste.local', '{"full_name":"Eva Embaixadora"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022601'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022602'::uuid $$;
create function pg_temp.eva() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022603'::uuid $$;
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

-- O mercado do teste: só os anúncios daqui contam.
delete from public.mercado_oportunidades;
set local session_replication_role = replica;
update public.mercado_anuncios set estado = 'vencido' where estado = 'ok';
insert into public.mercado_coletas (fonte, coletor_versao, situacao, fim)
values ('chavesnamao-mcp', 'pgtap226', 'ok', now());
create temp table t226 (chave text primary key, id uuid);
grant select on t226 to authenticated;
create function pg_temp.an(p_chave text, p_preco bigint, p_area numeric, p_regiao text, p_bairro text,
                           p_extra jsonb default '{}')
returns uuid language plpgsql as $$
declare v uuid; c bigint := (select max(id) from public.mercado_coletas where coletor_versao = 'pgtap226');
begin
  insert into public.mercado_anuncios (fonte, id_externo, url, modo, tipo, sub, titulo, preco, area_total,
                                       bairro, cidade, regiao_id, primeira_coleta_id, ultima_coleta_id, estado)
  values ('chavesnamao-mcp', 'pgtap226-' || p_chave, 'https://exemplo-permitido.com.br/imovel/' || p_chave,
          coalesce(p_extra ->> 'modo', 'venda'), 'terreno', coalesce(p_extra ->> 'sub', 'terreno'),
          'Terreno à venda ' || p_chave, p_preco, p_area, p_bairro, split_part(p_regiao, '-', 1),
          p_regiao, c, c, coalesce(p_extra ->> 'estado', 'ok'))
  returning id into v;
  insert into t226 values (p_chave, v);
  return v;
end $$;

-- Parque das Nações: dez de 360 m², de R$ 650 a R$ 740 o m². O "solo" (mais abaixo) entra
-- depois. As armadilhas pedem tão pouco quanto ele, mas não contam como do mesmo tamanho:
-- vencidos, quase gêmeos, lote em condomínio, aluguel e áreas fora de 0,8x a 1,25x.
select pg_temp.an('a-base-' || g, (640 + 10 * g) * 360, 360, 'parnamirim-parque-das-nacoes', 'Parque das Nações')
  from generate_series(1, 10) g;
select pg_temp.an('a-vencido-' || g, 108000, 360, 'parnamirim-parque-das-nacoes', 'Parque das Nações', '{"estado": "vencido"}')
  from generate_series(1, 2) g;
select pg_temp.an('a-gemeo-' || g, 109000 + g, 360, 'parnamirim-parque-das-nacoes', 'Parque das Nações')
  from generate_series(1, 2) g;
update public.mercado_anuncios set grupo_dup = (select id from t226 where chave = 'a-base-1')
 where id in (select id from t226 where chave like 'a-gemeo-%');
select pg_temp.an('a-cond-' || g, 108000 + g, 360, 'parnamirim-parque-das-nacoes', 'Parque das Nações', '{"sub": "terreno_condominio"}')
  from generate_series(1, 2) g;
select pg_temp.an('a-aluguel-' || g, 1000 + g, 360, 'parnamirim-parque-das-nacoes', 'Parque das Nações', '{"modo": "aluguel"}')
  from generate_series(1, 2) g;
select pg_temp.an('a-pequeno', 67500, 270, 'parnamirim-parque-das-nacoes', 'Parque das Nações');   -- 0,75x, R$ 250/m²
select pg_temp.an('a-grande', 117000, 468, 'parnamirim-parque-das-nacoes', 'Parque das Nações');   -- 1,3x, R$ 250/m²

-- Ponta Negra: dez de 400 m², de R$ 1.010 a R$ 1.100, e um bolsão de três pedindo uns R$ 510.
select pg_temp.an('b-base-' || g, (1000 + 10 * g) * 400, 400, 'natal-ponta-negra', 'Ponta Negra') from generate_series(1, 10) g;
select pg_temp.an('bolsao-1', 200000, 400, 'natal-ponta-negra', 'Ponta Negra');   -- R$ 500/m²
select pg_temp.an('bolsao-2', 205000, 400, 'natal-ponta-negra', 'Ponta Negra');   -- R$ 512,50/m²
select pg_temp.an('bolsao-3', 210000, 400, 'natal-ponta-negra', 'Ponta Negra');   -- R$ 525/m²

-- Candelária: três de 500 m² (R$ 950 a R$ 970), três menores de 300 m², e uma dupla barata.
select pg_temp.an('c-base-' || g, (940 + 10 * g) * 500, 500, 'natal-candelaria', 'Candelária') from generate_series(1, 3) g;
select pg_temp.an('c-menor-' || g, 300000, 300, 'natal-candelaria', 'Candelária') from generate_series(1, 3) g;
select pg_temp.an('dupla-a', 225000, 500, 'natal-candelaria', 'Candelária');   -- R$ 450/m²
select pg_temp.an('dupla-b', 240000, 500, 'natal-candelaria', 'Candelária');   -- R$ 480/m²

-- Cotovelo: seis pequenos caros (200 m², R$ 900) e quatro do mesmo tamanho (360 m², R$ 700).
select pg_temp.an('d-pequeno-' || g, 180000, 200, 'parnamirim-cotovelo', 'Cotovelo') from generate_series(1, 6) g;
select pg_temp.an('d-igual-' || g, 252000, 360, 'parnamirim-cotovelo', 'Cotovelo') from generate_series(1, 4) g;
select pg_temp.an('tamanho', 172800, 360, 'parnamirim-cotovelo', 'Cotovelo');   -- R$ 480/m²

-- Lagoa Nova: quatro pequenos e só três do mesmo tamanho, todos a R$ 800.
select pg_temp.an('e-pequeno-' || g, 160000, 200, 'natal-lagoa-nova', 'Lagoa Nova') from generate_series(1, 4) g;
select pg_temp.an('e-igual-' || g, 288000, 360, 'natal-lagoa-nova', 'Lagoa Nova') from generate_series(1, 3) g;
select pg_temp.an('poucos', 126000, 360, 'natal-lagoa-nova', 'Lagoa Nova');   -- R$ 350/m²: a mais abaixo dos parecidos
set local session_replication_role = origin;

create function pg_temp.aid(p_chave text) returns uuid language sql stable as $$
  select id from t226 where chave = p_chave
$$;
create function pg_temp.op(p_chave text) returns uuid language sql stable as $$
  select o.id from public.mercado_oportunidades o where o.anuncio_id = pg_temp.aid(p_chave)
$$;
create function pg_temp.vale_todas() returns integer language plpgsql as $$
declare r record; n integer := 0;
begin
  for r in select id from public.mercado_oportunidades where situacao = 'na_fila' loop
    perform public.oportunidade_gravar(r.id, true, null, 'Pede bem menos que os parecidos.');
    n := n + 1;
  end loop;
  return n;
end $$;
create function pg_temp.prova(p_chave text) returns jsonb language sql stable as $$
  select app.oportunidade_prova(pg_temp.aid(p_chave))
$$;

-- ---------------------------------------------------------------------
-- 1 e 2. A conta do mesmo tamanho e a regra
-- ---------------------------------------------------------------------
select is(app.oportunidades_rodar(), 7, 'sete candidatas: o bolsão, a dupla, a do tamanho e a de poucos');
select is(pg_temp.vale_todas(), 7, '(e a IA diz que todas valem)');

select is(pg_temp.prova('dupla-a'), '{"n": 4, "mediana": 955, "razao": 0.47, "iguais": 1, "melhor": true}'::jsonb,
          'a dupla: 4 do mesmo tamanho, 53% abaixo, e só a outra da dupla pede tão pouco');
select is((pg_temp.prova('dupla-b') ->> 'melhor')::boolean, true, 'as duas da dupla entram');
select is(pg_temp.prova('bolsao-1') ->> 'iguais', '2', 'no bolsão, outros dois pedem tão pouco...');
select is((pg_temp.prova('bolsao-1') ->> 'razao')::numeric, 0.48, '(ainda que 52% abaixo)');
select is((select count(*) from t226 where chave like 'bolsao-%' and (pg_temp.prova(chave) ->> 'melhor')::boolean), 0::bigint,
          '... e nenhuma das três entra: é o preço do lugar');
select is(pg_temp.prova('tamanho'), '{"n": 4, "mediana": 700, "razao": 0.69, "iguais": 0, "melhor": false}'::jsonb,
          'barata contra os parecidos, mas só 31% abaixo dos do mesmo tamanho: fica fora');
select is((select razao from public.mercado_oportunidades where id = pg_temp.op('tamanho')), 0.53,
          '(contra os parecidos de metade ao dobro, 47% abaixo)');
select is(pg_temp.prova('poucos'), '{"n": 3, "mediana": 800, "razao": 0.44, "iguais": 0, "melhor": false}'::jsonb,
          'com só 3 do mesmo tamanho para comparar, fica fora');

-- ---------------------------------------------------------------------
-- 3. O cartão e a lista
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.eva(), 'embaixador');
select is(public.oportunidades_lista(), '{"abertas": [], "em_andamento": []}'::jsonb, 'embaixador continua sem ver');
select pg_temp.sair();

select pg_temp.entrar(pg_temp.gil(), 'gestor');
create temp table t_lista as select public.oportunidades_lista() as l;
select is((select jsonb_array_length(l -> 'abertas') from t_lista), 7, 'a gestão vê as sete');
select is((select count(*) from t_lista, jsonb_array_elements(l -> 'abertas') c where (c ->> 'melhor')::boolean), 2::bigint,
          'duas marcadas como das melhores');
select is((select c -> 'perto' from t_lista, jsonb_array_elements(l -> 'abertas') c where c ->> 'id' = pg_temp.op('dupla-a')::text),
          '{"n": 4, "mediana": 955, "razao": 0.47, "iguais": 1}'::jsonb, 'o cartão leva a conta do mesmo tamanho');
select is((select (c ->> 'melhor')::boolean from t_lista, jsonb_array_elements(l -> 'abertas') c
            where c ->> 'id' = pg_temp.op('bolsao-2')::text), false, 'o do bolsão vai marcado como fora');
select ok((select bool_and(c ? 'razao' and c ? 'parecidos' and c ? 'porque') from t_lista, jsonb_array_elements(l -> 'abertas') c),
          'e o resto do cartão continua igual');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 4. O aviso
-- ---------------------------------------------------------------------
select ok(app.oportunidades_avisar() >= 1, 'o aviso sai para os admins');
select is((select p.corpo from app.push_fila p where p.pessoa_id = pg_temp.ana() and p.tipo = 'oportunidade'),
          '7 oportunidades de captação novas, 2 entre as melhores. A melhor: terreno de 500 m² em Candelária, R$ 450/m² (os do mesmo tamanho pedem R$ 955/m²).',
          'diz quantas estão entre as melhores e cita a melhor de fato, com os do mesmo tamanho');
select is((select p.caminho from app.push_fila p where p.pessoa_id = pg_temp.ana() and p.tipo = 'oportunidade'),
          '/anuncios/oportunidades?aba=melhores', 'e o toque abre a aba das melhores');

-- O "solo", sozinho no preço, numa coleta seguinte.
set local session_replication_role = replica;
select pg_temp.an('solo', 110000, 360, 'parnamirim-parque-das-nacoes', 'Parque das Nações');   -- R$ 305,56/m²
set local session_replication_role = origin;
select is(app.oportunidades_rodar(), 1, 'a coleta seguinte traz o solo');
select is(pg_temp.vale_todas(), 1, '(e a IA diz que vale)');
select is(pg_temp.prova('solo'), '{"n": 10, "mediana": 695, "razao": 0.44, "iguais": 0, "melhor": true}'::jsonb,
          'o solo: só os dez de 360 m² contam (nem vencido, nem gêmeo, nem condomínio, nem aluguel, nem outro tamanho)');
select ok(app.oportunidades_avisar(now() + interval '3 days') >= 1, 'o aviso dela sai');
select is((select p.corpo from app.push_fila p where p.pessoa_id = pg_temp.ana() and p.tipo = 'oportunidade'
            order by p.chave desc limit 1),
          'Oportunidade de captação, entre as melhores: terreno de 360 m² em Parque das Nações, R$ 306/m² (os do mesmo tamanho pedem R$ 695/m²).',
          'uma só, entre as melhores');

-- Uma nova que não está entre as melhores: o aviso é o de antes.
set local session_replication_role = replica;
select pg_temp.an('tamanho-b', 176400, 360, 'parnamirim-cotovelo', 'Cotovelo');   -- R$ 490/m²
set local session_replication_role = origin;
select is(app.oportunidades_rodar(), 1, 'mais uma em Cotovelo');
select is(pg_temp.vale_todas(), 1, '(e a IA diz que vale)');
select is((pg_temp.prova('tamanho-b') ->> 'melhor')::boolean, false, 'que não está entre as melhores');
select ok(app.oportunidades_avisar(now() + interval '6 days') >= 1, 'o aviso sai');
select is((select p.corpo from app.push_fila p where p.pessoa_id = pg_temp.ana() and p.tipo = 'oportunidade'
            order by p.chave desc limit 1),
          'Oportunidade de captação: terreno de 360 m² em Cotovelo, R$ 490/m² (os parecidos pedem R$ 900/m²).',
          'como antes, com os parecidos');
select is((select p.caminho from app.push_fila p where p.pessoa_id = pg_temp.ana() and p.tipo = 'oportunidade'
            order by p.chave desc limit 1),
          '/anuncios/oportunidades', 'e abre a lista toda');
select is(app.oportunidades_avisar(now() + interval '9 days'), 0, 'sem novas, sem aviso');

-- O que foi decidido sai das melhores junto com a lista (a regra é do cartão aberto).
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.oportunidade_decidir(pg_temp.op('dupla-a'), 'vamos_atras') ->> 'situacao', 'vamos_atras', '"Vamos atrás" na dupla');
select is((select count(*) from jsonb_array_elements(public.oportunidades_lista() -> 'abertas') c where (c ->> 'melhor')::boolean),
          2::bigint, 'as melhores abertas: a outra da dupla e o solo');
select is((select (c ->> 'melhor')::boolean from jsonb_array_elements(public.oportunidades_lista() -> 'em_andamento') c), true,
          'e a que foi atrás leva a marca em andamento');
select pg_temp.sair();

-- Permissões
select ok(not has_function_privilege('authenticated', 'app.oportunidade_prova(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.oportunidade_perto(uuid)', 'execute'),
          'a conta não é chamada pela tela, só pelo cartão');
select ok(not has_function_privilege('authenticated', 'app.oportunidade_cartao(uuid)', 'execute'),
          'nem o cartão');
select ok(not has_function_privilege('authenticated', 'app.oportunidades_avisar(timestamptz)', 'execute'),
          'nem o aviso');

select * from finish();
rollback;
