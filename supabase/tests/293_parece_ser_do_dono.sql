-- =====================================================================
-- pgTAP — "Parece ser do dono" (migração 20261223200000, Imova)
--
-- Prova:
--   1. o marcado `anunciante_unico` entra na lista como provável, sem IA, com a frase
--      que diz que é suspeita e pede para conferir; o confirmado continua confirmado;
--   2. fora das 18 regiões também entra (o do portal e o provável), sem conta de preço,
--      com a cidade na tarefa; o repasse avisa das parcelas e não compara preço;
--   3. ele não suja o mercado: sem região, não vira parecido de ninguém;
--   4. provável que o portal confirma vira confirmado; o que deixou de parecer sai, mas só
--      quando o estado foi lido inteiro; o que entrou pelo preço só perde o selo;
--   5. a ordem da lista, o aviso no celular e o que fica fechado.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 293 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(41);

-- 29/12/2026: a lista fica guardada sem avisar (`oportunidades.aviso`). Aqui se prova o
-- aviso ligado; o desligado está no 303.
update public.app_settings set value = '{"ligado": true}' where key = 'oportunidades.aviso';

insert into public.allowed_users (email, role, note) values ('a293@teste.local', 'admin', 'pgTAP 293');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029301'::uuid, 'a293@teste.local', '{"full_name":"Ana Admin"}');
create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-000000029301', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'admin'))::text, true);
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
insert into public.mercado_coletas (fonte, coletor_versao, situacao, fim, detalhes) values
  ('chavesnamao-mcp', 'pgtap293-a', 'ok', now(), '{"estado_lido_inteiro": true}'),
  ('chavesnamao-mcp', 'pgtap293-inteira', 'ok', now(), '{"estado_lido_inteiro": true}'),
  ('chavesnamao-mcp', 'pgtap293-metade', 'ok', now(), '{"estado_lido_inteiro": false}');
create temp table t293 (chave text primary key, id uuid);
grant select on t293 to authenticated;
create function pg_temp.coleta(p text) returns bigint language sql stable as $$
  select max(id) from public.mercado_coletas where coletor_versao = 'pgtap293-' || p $$;
create function pg_temp.an(p_chave text, p_conta text, p_marcas text[], p_preco bigint, p_area numeric,
                           p_regiao text default 'parnamirim-parque-das-nacoes',
                           p_bairro text default 'Parque das Nações', p_cidade text default 'Parnamirim')
returns uuid language plpgsql as $$
declare v uuid; c bigint := pg_temp.coleta('a');
begin
  insert into public.mercado_anuncios (fonte, id_externo, url, modo, tipo, sub, titulo, preco, area_total,
                                       bairro, cidade, regiao_id, primeira_coleta_id, ultima_coleta_id, estado,
                                       marcas_do_coletor, bruto)
  values ('chavesnamao-mcp', 'pgtap293-' || p_chave, 'https://exemplo-permitido.com.br/imovel/' || p_chave,
          'venda', 'terreno', 'terreno', 'Terreno ' || p_chave, p_preco, p_area,
          p_bairro, p_cidade, p_regiao, c, c, 'ok', p_marcas,
          jsonb_build_object('imageUrl', p_conta || '/123/foto-1.jpg'))
  returning id into v;
  insert into t293 values (p_chave, v);
  return v;
end $$;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$ select id from t293 where chave = p_chave $$;
create function pg_temp.op(p_chave text) returns public.mercado_oportunidades language sql stable as $$
  select o.* from public.mercado_oportunidades o join t293 t on t.id = o.anuncio_id where t.chave = p_chave $$;

-- Oito parecidos de imobiliária (conta 900), de 360 m²: mediana R$ 685 o m².
select pg_temp.an('base-' || g, '900', '{}', (640 + 10 * g) * 360, 360) from generate_series(1, 8) g;
select pg_temp.an('unico_na_faixa', '601', '{anunciante_unico}', 300000, 440);
select pg_temp.an('unico_barato', '602', '{anunciante_unico}', 150000, 340);
select pg_temp.an('unico_em_imob', '603', '{anunciante_unico}', 260000, 400);
select pg_temp.an('gemeo_da_imob', '900', '{}', 262000, 400);
update public.mercado_anuncios set grupo_dup = pg_temp.id('unico_em_imob')
 where id in (pg_temp.id('unico_em_imob'), pg_temp.id('gemeo_da_imob'));
select pg_temp.an('confirmado', '604', '{direto_com_dono}', 330000, 480);
select pg_temp.an('longe', '605', '{anunciante_unico}', 320000, 432, null, 'Centro', 'São Bento do Norte');
select pg_temp.an('longe_repasse', '606', '{anunciante_unico,repasse}', 60000, 200, null, null, 'Baía Formosa');
select pg_temp.an('longe_confirmado', '607', '{direto_com_dono}', 90000, 300, null, 'Mossoró', 'Mossoró');
-- O mesmo terreno anunciado duas vezes na mesma cidade, fora das regiões; e um igual em outra cidade.
select pg_temp.an('longe_dobrado', '608', '{anunciante_unico}', 90000, 300, null, 'Centro', 'Mossoró');
select pg_temp.an('longe_outra_cidade', '609', '{anunciante_unico}', 90000, 300, null, 'Centro', 'Caicó');
select pg_temp.an('imob_barato', '610', '{}', 120000, 365);
set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 1. A rodada
-- ---------------------------------------------------------------------
select lives_ok($$ select app.oportunidades_rodar(now()) $$, 'a rodada passa');
select is((pg_temp.op('unico_na_faixa')).situacao, 'aberta', 'o de anunciante único entra na lista');
select ok((pg_temp.op('unico_na_faixa')).do_dono and (pg_temp.op('unico_na_faixa')).dono_provavel,
  'pela via do dono, e como provável');
select ok((pg_temp.op('unico_na_faixa')).porque like '%parece ser do dono%na faixa dos%', 'diz que parece, e o preço');
select ok((pg_temp.op('unico_na_faixa')).conferir like 'Abrir o anúncio e ver quem anuncia%', 'e pede para conferir');
select ok((pg_temp.op('unico_barato')).porque ~ 'Pede 3[0-9]% menos por m²', 'o barato diz quanto menos pede');
select is((pg_temp.op('unico_em_imob')).descarte, 'ja_com_imobiliaria', 'o que já está com imobiliária não chega à equipe');
select ok((pg_temp.op('confirmado')).do_dono and not (pg_temp.op('confirmado')).dono_provavel,
  'o que o portal confirma continua confirmado');
select is((select count(*)::int from public.mercado_oportunidades
            where do_dono and (enfileirado_em is not null or ai_run_id is not null)), 0, 'nenhum deles foi à IA');
select is((pg_temp.op('imob_barato')).situacao, 'na_fila', 'o barato sem marca segue indo à IA');
select throws_ok($$ update public.mercado_oportunidades set dono_provavel = true where not do_dono $$, '23514', null,
  'provável só existe na via do dono');

-- ---------------------------------------------------------------------
-- 2. O RN inteiro
-- ---------------------------------------------------------------------
select is((pg_temp.op('longe')).situacao, 'aberta', 'fora das regiões também entra');
select ok((pg_temp.op('longe')).mediana_parecidos is null and (pg_temp.op('longe')).razao is null, 'sem inventar conta');
select ok((pg_temp.op('longe')).porque like '%fora das regiões que acompanhamos%', 'e diz por quê');
select ok((pg_temp.op('longe_repasse')).porque like '%há parcelas a assumir%', 'o repasse avisa das parcelas');
select ok((pg_temp.op('longe_confirmado')).do_dono and not (pg_temp.op('longe_confirmado')).dono_provavel,
  'o confirmado de fora das regiões também entra, como confirmado');
select is((pg_temp.op('longe_dobrado')).id, null, 'o mesmo terreno na mesma cidade entra uma vez só, e fica o confirmado');
select is((pg_temp.op('longe_outra_cidade')).situacao, 'aberta', 'igual em outra cidade é outro terreno');
select is((select p.n::int from app.oportunidade_parecidos(pg_temp.id('longe')) p), 0,
  'terreno sem região não se compara com ninguém');
select is(app.oportunidades_do_dono(now()), 0, 'rodar de novo não repete ninguém');

-- ---------------------------------------------------------------------
-- 3. A tela, a tarefa e o aviso
-- ---------------------------------------------------------------------
select pg_temp.entrar();
select is((select string_agg(case when (x ->> 'dono_provavel')::boolean then 'p' else 'c' end, '' order by n)
             from jsonb_array_elements(public.oportunidades_lista() -> 'abertas') with ordinality l(x, n)
            where (x ->> 'do_dono')::boolean), 'ccppppp', 'os confirmados primeiro, os prováveis depois');
select is(public.oportunidade_decidir((pg_temp.op('longe')).id, 'vamos_atras') ->> 'ok', 'true', 'a equipe pode ir atrás');
select ok((select t.title from public.tasks t where t.id = (pg_temp.op('longe')).task_id)
          like 'Captação: conferir se é do dono o terreno de 432 m² em Centro, São Bento do Norte, pedem%',
  'e a tarefa é conferir, com a cidade');
select pg_temp.sair();
select is(app.oportunidade_onde(pg_temp.id('longe_repasse')), 'Baía Formosa', 'sem bairro, vale a cidade');
select is(app.oportunidade_onde(pg_temp.id('longe_confirmado')), 'Mossoró', 'bairro igual à cidade não se repete');
select is(app.oportunidade_onde(pg_temp.id('unico_barato')), 'Parque das Nações', 'nas regiões, como antes');

update public.mercado_oportunidades set avisado_em = now() where not dono_provavel;
select ok(app.oportunidades_avisar(now()) >= 1, 'o aviso sai');
select ok((select f.corpo from app.push_fila f where f.tipo = 'oportunidade'
            and f.pessoa_id = 'a0000000-0000-4000-8000-000000029301' order by f.id desc limit 1)
          like '4 terrenos que parecem ser do dono. O primeiro: %', 'e diz que parecem, não que são');
select is((select f.caminho from app.push_fila f where f.tipo = 'oportunidade'
            and f.pessoa_id = 'a0000000-0000-4000-8000-000000029301' order by f.id desc limit 1),
  '/anuncios/oportunidades?aba=dono', 'e abre a aba deles');

-- ---------------------------------------------------------------------
-- 4. A rodada seguinte: o que muda
-- ---------------------------------------------------------------------
set local session_replication_role = replica;
-- O portal confirmou um; outro ficou sem a marca com o estado lido inteiro; outro, com leitura pela metade.
update public.mercado_anuncios set marcas_do_coletor = '{direto_com_dono}' where id = pg_temp.id('unico_na_faixa');
update public.mercado_anuncios set marcas_do_coletor = '{}', ultima_coleta_id = pg_temp.coleta('inteira')
 where id in (pg_temp.id('unico_barato'), pg_temp.id('longe'));
update public.mercado_anuncios set marcas_do_coletor = '{}', ultima_coleta_id = pg_temp.coleta('metade')
 where id = pg_temp.id('longe_repasse');
-- O barato que foi à IA e já está na lista passa a ser de anunciante único.
update public.mercado_oportunidades set situacao = 'aberta', porque = 'Texto da IA.' where anuncio_id = pg_temp.id('imob_barato');
update public.mercado_anuncios set marcas_do_coletor = '{anunciante_unico}' where id = pg_temp.id('imob_barato');
set local session_replication_role = origin;
select app.oportunidades_do_dono(now());
select ok(not (pg_temp.op('unico_na_faixa')).dono_provavel and (pg_temp.op('unico_na_faixa')).porque like 'Anunciado pelo próprio dono. O preço%'
          and (pg_temp.op('unico_na_faixa')).conferir like 'Perguntar primeiro%', 'o confirmado pelo portal muda de grupo e de texto');
select is((pg_temp.op('unico_barato')).descarte, 'anunciante_com_outros', 'o que deixou de parecer do dono sai da lista');
select is((pg_temp.op('longe')).situacao, 'vamos_atras', 'o que alguém já foi atrás não é mexido');
select is((pg_temp.op('longe_repasse')).situacao, 'aberta', 'com a leitura pela metade, ninguém sai');
select ok((pg_temp.op('imob_barato')).dono_provavel and (pg_temp.op('imob_barato')).porque = 'Texto da IA.',
  'o barato que já estava na lista ganha o selo e fica com o texto da IA');
update public.mercado_anuncios set marcas_do_coletor = '{}', ultima_coleta_id = pg_temp.coleta('inteira')
 where id = pg_temp.id('imob_barato');
select app.oportunidades_do_dono(now());
select ok((pg_temp.op('imob_barato')).situacao = 'aberta' and not (pg_temp.op('imob_barato')).do_dono,
  'e, se deixa de parecer, só perde o selo: continua barato');

-- ---------------------------------------------------------------------
-- 5. A porta do coletor aceita o terreno sem região
-- ---------------------------------------------------------------------
update public.app_settings set value = value || '{"ligado": true}'::jsonb where key = 'mercado';
create temp table c293 as
  select (public.mercado_coleta_abrir('chavesnamao-mcp', null, 'auto', 'pgtap293-porta') ->> 'coleta_id')::bigint as id;
select is((public.mercado_anuncios_registrar((select id from c293), jsonb_build_array(jsonb_build_object(
    'id_externo', 'pgtap293-porta', 'url', 'https://exemplo-permitido.com.br/imovel/porta', 'modo', 'venda',
    'tipo', 'terreno', 'titulo', 'Terreno à venda', 'preco', 100000, 'area_total', 250,
    'bairro', 'Centro', 'cidade', 'Baía Formosa', 'marcas', jsonb_build_array('anunciante_unico'),
    'bruto', jsonb_build_object('imageUrl', '611/123/foto.jpg')))) ->> 'ok'), 'true', 'a porta recebe o terreno sem região');
select lives_ok($$ select public.mercado_coleta_fechar((select id from c293),
                     p_detalhes => '{"estado_lido_inteiro": true}'::jsonb) $$, 'a coleta fecha');
select lives_ok($$ select app.mercado_verificar() $$, 'a conferência de veracidade passa');
select is((select a.estado || ':' || coalesce(a.regiao_id, 'sem região') from public.mercado_anuncios a
            where a.id_externo = 'pgtap293-porta'), 'ok:sem região', 'e ele é aprovado, sem região');
select app.oportunidades_do_dono(now());
select ok((select o.dono_provavel and o.situacao = 'aberta' from public.mercado_oportunidades o
             join public.mercado_anuncios a on a.id = o.anuncio_id where a.id_externo = 'pgtap293-porta'),
  'e chega à lista como "parece ser do dono"');
select ok(not has_function_privilege('authenticated', 'app.oportunidades_do_dono(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.oportunidade_onde(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.mercado_deixou_de_parecer_do_dono(uuid)', 'execute')
          and not has_function_privilege('anon', 'app.oportunidade_porque_do_dono(boolean, boolean, boolean, integer, numeric)', 'execute'),
  'as peças de dentro ficam fechadas');

select * from finish();
rollback;
