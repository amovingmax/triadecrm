-- =====================================================================
-- pgTAP — Terreno direto com o dono (migração 20261223150000, Imova)
--
-- Prova:
--   1. a rodada: todo terreno à venda marcado `direto_com_dono` entra, barato ou
--      não, com ou sem parecidos, uma vez só, e NADA dele vai à IA;
--   2. o que já está com imobiliária (o mesmo terreno em outra conta) é
--      descartado, na entrada e depois; o só parecido fica, com o alerta;
--   3. a outra conta do MESMO dono não conta como imobiliária;
--   4. quem não é do dono segue como antes, com a conta obrigatória;
--   5. a tela: do dono primeiro, com `do_dono` e o que há em imobiliária; a
--      tarefa diz "falar com o dono"; só a gestão vê;
--   6. o aviso no celular fala do terreno do dono e abre a aba dele.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 292 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(34);

-- 29/12/2026: a lista fica guardada sem avisar (`oportunidades.aviso`). Aqui se prova o
-- aviso ligado; o desligado está no 303.
update public.app_settings set value = '{"ligado": true}' where key = 'oportunidades.aviso';

insert into public.allowed_users (email, role, note) values
  ('a292@teste.local', 'admin', 'pgTAP 292'),
  ('e292@teste.local', 'embaixador', 'pgTAP 292');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029201'::uuid, 'a292@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000029202'::uuid, 'e292@teste.local', '{"full_name":"Eva Embaixadora"}');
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
values ('chavesnamao-mcp', 'pgtap292', 'ok', now());
create temp table t292 (chave text primary key, id uuid);
grant select on t292 to authenticated;
create function pg_temp.an(p_chave text, p_conta text, p_dono boolean, p_preco bigint, p_area numeric,
                           p_regiao text default 'parnamirim-parque-das-nacoes', p_tipo text default 'terreno')
returns uuid language plpgsql as $$
declare v uuid; c bigint := (select max(id) from public.mercado_coletas where coletor_versao = 'pgtap292');
begin
  insert into public.mercado_anuncios (fonte, id_externo, url, modo, tipo, sub, titulo, preco, area_total,
                                       bairro, cidade, regiao_id, primeira_coleta_id, ultima_coleta_id, estado,
                                       marcas_do_coletor, bruto)
  values ('chavesnamao-mcp', 'pgtap292-' || p_chave, 'https://exemplo-permitido.com.br/imovel/' || p_chave,
          'venda', p_tipo, p_tipo, 'Terreno ' || p_chave, p_preco, p_area,
          'Parque das Nações', 'Parnamirim', p_regiao, c, c, 'ok',
          case when p_dono then array['direto_com_dono'] else '{}'::text[] end,
          jsonb_build_object('imageUrl', p_conta || '/123/foto-1.jpg'))
  returning id into v;
  insert into t292 values (p_chave, v);
  return v;
end $$;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$ select id from t292 where chave = p_chave $$;
create function pg_temp.op(p_chave text) returns public.mercado_oportunidades language sql stable as $$
  select o.* from public.mercado_oportunidades o join t292 t on t.id = o.anuncio_id where t.chave = p_chave $$;

-- Oito parecidos de imobiliária (conta 900), de 360 m², de R$ 650 a R$ 720 o m²: mediana R$ 685.
select pg_temp.an('base-' || g, '900', false, (640 + 10 * g) * 360, 360) from generate_series(1, 8) g;
select pg_temp.an('imob_barato', '900', false, 120000, 365);                       -- de imobiliária: vai à IA
select pg_temp.an('dono_barato', '501', true, 150000, 340);                        -- R$ 441/m²
select pg_temp.an('dono_na_faixa', '502', true, 300000, 440);                      -- R$ 682/m²
select pg_temp.an('dono_caro', '503', true, 500000, 500);                          -- R$ 1.000/m²
select pg_temp.an('dono_sem_par', '504', true, 90000, 200, 'natal-candelaria');    -- ninguém para comparar
select pg_temp.an('dono_em_imob', '505', true, 260000, 400);
select pg_temp.an('gemeo_da_imob', '900', false, 262000, 400);
update public.mercado_anuncios set grupo_dup = pg_temp.id('dono_em_imob')
 where id in (pg_temp.id('dono_em_imob'), pg_temp.id('gemeo_da_imob'));
-- O mesmo dono (conta 506) anunciou o mesmo terreno duas vezes; um deles sem a marca do filtro.
select pg_temp.an('dono_duplo', '506', true, 210000, 300);
select pg_temp.an('dono_duplo_sem_marca', '506', false, 210000, 300);
update public.mercado_anuncios set grupo_dup = pg_temp.id('dono_duplo')
 where id in (pg_temp.id('dono_duplo'), pg_temp.id('dono_duplo_sem_marca'));
select pg_temp.an('dono_repetido', '507', true, 210000, 300);
select pg_temp.an('dono_casa', '508', true, 210000, 300, 'parnamirim-parque-das-nacoes', 'casa');
set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 1. A conta do anunciante
-- ---------------------------------------------------------------------
select is(app.mercado_conta_do_anunciante('{"imageUrl":"256558/50027341/rn-extremoz.jpg"}'), '256558',
  'a conta é o primeiro número do caminho da foto');
select is(app.mercado_conta_do_anunciante('{"imageUrl":"https://img.exemplo.com/imoveis/256558/50027341/a.jpg"}'),
  '256558', 'também com o endereço inteiro');
select is(app.mercado_conta_do_anunciante('{"titulo":"sem foto"}'), null, 'sem foto, sem conta');

-- ---------------------------------------------------------------------
-- 2. A rodada
-- ---------------------------------------------------------------------
select lives_ok($$ select app.oportunidades_rodar(now()) $$, 'a rodada passa');
select is((pg_temp.op('dono_barato')).situacao, 'aberta', 'o barato do dono vai direto à equipe');
select ok((pg_temp.op('dono_barato')).do_dono, 'com a marca do dono');
select ok((pg_temp.op('dono_barato')).porque like '%36% menos por m²%', 'e diz quanto menos pede');
select ok((pg_temp.op('dono_na_faixa')).porque like '%na faixa dos%', 'o do preço do lugar também entra, e diz isso');
select is((pg_temp.op('dono_caro')).situacao, 'aberta', 'o caro do dono também entra');
select ok((pg_temp.op('dono_caro')).porque like '%a mais por m²%rever o preço%', 'e avisa que está caro');
select is((pg_temp.op('dono_sem_par')).situacao, 'aberta', 'sem parecidos, entra do mesmo jeito');
select is((pg_temp.op('dono_sem_par')).mediana_parecidos, null, 'sem inventar conta');
select ok((pg_temp.op('dono_barato')).conferir like 'Perguntar primeiro se algum corretor%',
  'a primeira pergunta é se já tem corretor');
select is((pg_temp.op('dono_casa')).id, null, 'casa do dono não entra: só terreno');
select is((pg_temp.op('dono_em_imob')).situacao, 'descartada_ia', 'o que já está com imobiliária não chega à equipe');
select is((pg_temp.op('dono_em_imob')).descarte, 'ja_com_imobiliaria', 'com o motivo');
select is((select count(*)::int from public.mercado_oportunidades o join t292 t on t.id = o.anuncio_id
            where t.chave in ('dono_duplo', 'dono_repetido') and o.situacao = 'aberta'), 1,
  'a outra conta ou o outro anúncio do mesmo dono não vira imobiliária, e o terreno repetido entra uma vez');
select is((pg_temp.op('imob_barato')).situacao, 'na_fila', 'o barato de imobiliária segue indo à IA');
select ok(not (pg_temp.op('imob_barato')).do_dono, 'sem a marca do dono');
select is((select count(*)::int from public.mercado_oportunidades where do_dono and (enfileirado_em is not null or ai_run_id is not null)), 0,
  'nenhum terreno do dono foi à IA');
select is(app.oportunidades_do_dono(now()), 0, 'rodar de novo não repete ninguém');
select throws_ok($$ update public.mercado_oportunidades set mediana_parecidos = null where not do_dono $$, '23514', null,
  'fora do dono, a conta continua obrigatória');

-- ---------------------------------------------------------------------
-- 3. A tela
-- ---------------------------------------------------------------------
select pg_temp.entrar('a0000000-0000-4000-8000-000000029201', 'admin');
select ok((public.oportunidades_lista() -> 'abertas' -> 0 ->> 'do_dono')::boolean, 'os do dono vêm primeiro');
select is((select x -> 'na_imobiliaria' ->> 'parecidos' from jsonb_array_elements(public.oportunidades_lista() -> 'abertas') x
            where x ->> 'titulo' = 'Terreno dono_sem_par'), '0', 'sem nada parecido em imobiliária, diz zero');
select is((public.oportunidade_decidir((pg_temp.op('dono_barato')).id, 'vamos_atras') ->> 'ok'), 'true', 'a equipe vai atrás');
select ok((select t.title from public.tasks t where t.id = (pg_temp.op('dono_barato')).task_id)
          like 'Captação: falar com o dono do terreno de 340 m²%', 'e a tarefa é falar com o dono');
select pg_temp.sair();
select pg_temp.entrar('a0000000-0000-4000-8000-000000029202', 'embaixador');
select is(jsonb_array_length(public.oportunidades_lista() -> 'abertas'), 0, 'fora da gestão, ninguém vê');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 4. O aviso no celular
-- ---------------------------------------------------------------------
select ok(app.oportunidades_avisar(now()) >= 1, 'o aviso sai');
select ok((select f.corpo from app.push_fila f where f.tipo = 'oportunidade'
            and f.pessoa_id = 'a0000000-0000-4000-8000-000000029201' order by f.id desc limit 1)
          like '% terrenos direto com o dono. O primeiro: %', 'e fala dos terrenos do dono');
select is((select f.caminho from app.push_fila f where f.tipo = 'oportunidade'
            and f.pessoa_id = 'a0000000-0000-4000-8000-000000029201' order by f.id desc limit 1),
  '/anuncios/oportunidades?aba=dono', 'e abre a aba deles');

-- ---------------------------------------------------------------------
-- 5. O dono fechou com uma imobiliária depois
-- ---------------------------------------------------------------------
set local session_replication_role = replica;
select pg_temp.an('imob_depois', '900', false, 301000, 440);
update public.mercado_anuncios set grupo_dup = pg_temp.id('dono_na_faixa')
 where id in (pg_temp.id('dono_na_faixa'), pg_temp.id('imob_depois'));
update public.mercado_anuncios set grupo_dup = pg_temp.id('dono_barato')
 where id in (pg_temp.id('dono_barato'), pg_temp.id('base-1'));
set local session_replication_role = origin;
select lives_ok($$ select app.oportunidades_do_dono(now()) $$, 'a rodada seguinte passa');
select is((pg_temp.op('dono_na_faixa')).descarte, 'ja_com_imobiliaria', 'sai da lista quando aparece numa imobiliária');
select is((pg_temp.op('dono_barato')).situacao, 'vamos_atras', 'o que alguém já foi atrás não é mexido');

select ok(not has_function_privilege('authenticated', 'app.oportunidades_do_dono(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.oportunidade_na_imobiliaria(uuid)', 'execute')
          and not has_function_privilege('anon', 'app.mercado_conta_do_anunciante(jsonb)', 'execute'),
  'as peças de dentro ficam fechadas');

select * from finish();
rollback;
