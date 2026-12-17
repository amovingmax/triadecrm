-- =====================================================================
-- pgTAP — A ficha do anúncio: o que o cliente pergunta (migração 20261217170000)
--
-- Prova que:
--   1. `anuncios.ficha` existe, nasce `{}` e só aceita objeto;
--   2. `app.anuncio_ficha_limpa` tira chave estranha, apara texto, limpa a
--      lista (vazio e repetido fora, até 20) e devolve nulo para nulo;
--   3. `public.anuncio_salvar` grava a ficha limpa, e salvar SEM `ficha` (o
--      importador, por exemplo) não a apaga;
--   4. o SDR (equipe) salva a ficha como salva o resto do rascunho;
--   5. o anônimo (o robô do Grupo OLX) não lê a tabela, nem a ficha.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(17);

insert into public.allowed_users (email, role, note) values
  ('a270.g@teste.local', 'gestor', 'pgTAP ficha do anúncio'),
  ('a270.s@teste.local', 'sdr', 'pgTAP ficha do anúncio');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000027001'::uuid, 'a270.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000027002'::uuid, 'a270.s@teste.local', '{"full_name":"Sol SDR"}');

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

create temp table t270(chave text primary key, valor jsonb);
grant select, insert on t270 to authenticated;
create function pg_temp.id() returns uuid language sql stable as $$
  select (valor ->> 'id')::uuid from t270 where chave = 'criado'
$$;
create function pg_temp.ficha() returns jsonb language sql stable as $$
  select a.ficha from public.anuncios a where a.id = pg_temp.id()
$$;

-- ---------------------------------------------------------------------
-- 1. A coluna
-- ---------------------------------------------------------------------
select has_column('public', 'anuncios', 'ficha', 'anuncios.ficha existe');
select is((select column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'anuncios' and column_name = 'ficha'),
  '''{}''::jsonb', 'a ficha nasce vazia');

-- ---------------------------------------------------------------------
-- 2. A limpeza
-- ---------------------------------------------------------------------
select is(app.anuncio_ficha_limpa(null), null, 'nulo continua nulo (o salvar mantém a ficha)');
select is(app.anuncio_ficha_limpa('[1,2]'::jsonb), null, 'o que não é objeto vira nulo');
select is(app.anuncio_ficha_limpa('{"topografia":"  Plano  ","Ruim":"x","a b":"y"}'::jsonb),
  '{"topografia":"Plano"}'::jsonb, 'texto aparado; chave fora da regra sai');
select is(app.anuncio_ficha_limpa('{"na_rua":["Água"," Água ","","Energia",3]}'::jsonb),
  '{"na_rua":["Água","Energia"]}'::jsonb, 'lista sem vazio, sem repetido e só de textos, na ordem');
select is(app.anuncio_ficha_limpa('{"murado":"","restricao":[],"sol":null}'::jsonb),
  '{}'::jsonb, 'resposta vazia sai');
select is(jsonb_array_length(app.anuncio_ficha_limpa(
    jsonb_build_object('perto', (select jsonb_agg('op' || g) from generate_series(1, 30) g))) -> 'perto'),
  20, 'a lista vai até 20');
select is(length(app.anuncio_ficha_limpa(jsonb_build_object('visitas', repeat('x', 900))) ->> 'visitas'),
  500, 'o texto vai até 500 caracteres');

-- ---------------------------------------------------------------------
-- 3. O salvar grava e mantém
-- ---------------------------------------------------------------------
select pg_temp.entrar('a0000000-0000-4000-8000-000000027001'::uuid, 'gestor');
insert into t270 select 'criado', public.anuncio_salvar(jsonb_build_object(
  'tipo', 'terreno', 'negocio', 'venda', 'titulo', 'Terreno plano perto da praia',
  'ficha', jsonb_build_object('topografia', 'Plano', 'na_rua', jsonb_build_array('Água', 'Energia'),
                              'documentacao', 'Escritura registrada', 'XX', 'fora')));
select is((select valor ->> 'ok' from t270 where chave = 'criado'), 'true', 'o gestor cria o rascunho com a ficha');
select is(pg_temp.ficha(),
  '{"topografia":"Plano","na_rua":["Água","Energia"],"documentacao":"Escritura registrada"}'::jsonb,
  'a ficha é gravada limpa');

select is(public.anuncio_salvar(jsonb_build_object('tipo', 'terreno', 'negocio', 'venda',
            'titulo', 'Terreno plano perto da praia, murado'), pg_temp.id()) ->> 'ok',
  'true', 'salvar sem ficha dá certo');
select is(pg_temp.ficha() ->> 'topografia', 'Plano', 'e não apaga a ficha gravada');

select is(public.anuncio_salvar(jsonb_build_object('tipo', 'terreno', 'negocio', 'venda',
            'titulo', 'Terreno plano perto da praia, murado', 'ficha', '{}'::jsonb), pg_temp.id()) ->> 'ok',
  'true', 'salvar com a ficha vazia dá certo');
select is(pg_temp.ficha(), '{}'::jsonb, 'e esvazia a ficha (a pessoa desmarcou tudo)');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 4. O SDR salva a ficha do rascunho
-- ---------------------------------------------------------------------
select pg_temp.entrar('a0000000-0000-4000-8000-000000027002'::uuid, 'sdr');
select is(public.anuncio_salvar(jsonb_build_object('tipo', 'terreno', 'negocio', 'venda',
            'titulo', 'Terreno plano perto da praia, murado',
            'ficha', jsonb_build_object('murado', 'Sim')), pg_temp.id()) ->> 'ok',
  'true', 'o SDR salva a ficha do rascunho');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 5. O anônimo não lê
-- ---------------------------------------------------------------------
select ok(not has_table_privilege('anon', 'public.anuncios', 'select'),
  'o anônimo (robô do portal) não lê public.anuncios, nem a ficha');

select * from finish();
rollback;
