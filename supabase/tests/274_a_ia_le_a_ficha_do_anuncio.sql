-- =====================================================================
-- pgTAP — A IA que atende lê a ficha do anúncio (migração 20261217210000)
--
-- Prova que `app.ia_atendente_imoveis` (a lista que vai ao modelo):
--   1. traz a ficha e as medidas do terreno de um anúncio salvo agora (os
--      que ainda virão entram sozinhos, sem mexer em nada);
--   2. traz `{}` quando a ficha está vazia, e o resto do anúncio como antes;
--   3. mostra a ficha nova logo depois de salvar de novo;
--   4. não traz anúncio excluído;
--   5. continua fechada para o anônimo e para quem entra no site.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(9);

insert into public.allowed_users (email, role, note) values
  ('a274.g@teste.local', 'gestor', 'pgTAP a IA lê a ficha');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000027401'::uuid, 'a274.g@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-000000027401', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'gestor'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

create temp table t274(chave text primary key, id uuid);
grant select, insert on t274 to authenticated;
create function pg_temp.na_ia(p_chave text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(app.ia_atendente_imoveis()) x
   where x ->> 'codigo' = (select a.codigo from public.anuncios a
                            where a.id = (select t.id from t274 t where t.chave = p_chave))
$$;

-- Um terreno com ficha e medidas, e uma casa sem ficha, salvos pela tela.
select pg_temp.entrar();
insert into t274 select 'terreno', (public.anuncio_salvar(jsonb_build_object(
  'tipo', 'terreno', 'negocio', 'venda', 'titulo', 'Terreno da ficha 274',
  'preco_venda', 180000, 'area_total', 360,
  'largura_terreno', 12.5, 'comprimento_terreno', 30,
  'ficha', jsonb_build_object('topografia', 'Plano', 'perto', jsonb_build_array('Praia', 'Mercado')))) ->> 'id')::uuid;
insert into t274 select 'casa', (public.anuncio_salvar(jsonb_build_object(
  'tipo', 'casa', 'negocio', 'venda', 'titulo', 'Casa sem ficha 274',
  'preco_venda', 450000, 'quartos', 3, 'vagas', 2)) ->> 'id')::uuid;
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 1. A ficha e as medidas do anúncio novo
-- ---------------------------------------------------------------------
select is(pg_temp.na_ia('terreno') -> 'ficha',
  '{"topografia":"Plano","perto":["Praia","Mercado"]}'::jsonb,
  'o anúncio salvo agora já chega à IA com a ficha');
select is((pg_temp.na_ia('terreno') ->> 'largura_terreno')::numeric, 12.5, 'com a frente do terreno');
select is((pg_temp.na_ia('terreno') ->> 'comprimento_terreno')::numeric, 30::numeric, 'e o fundo');

-- ---------------------------------------------------------------------
-- 2. Sem ficha
-- ---------------------------------------------------------------------
select is(pg_temp.na_ia('casa') -> 'ficha', '{}'::jsonb, 'sem ficha, vai vazia');
select is((pg_temp.na_ia('casa') ->> 'quartos')::int, 3, 'e os quartos continuam indo como antes');

-- ---------------------------------------------------------------------
-- 3. Preencher depois
-- ---------------------------------------------------------------------
select pg_temp.entrar();
select public.anuncio_salvar(jsonb_build_object('ficha', jsonb_build_object('averbada', 'Sim')),
  (select t.id from t274 t where t.chave = 'casa'));
select pg_temp.sair();
select is(pg_temp.na_ia('casa') -> 'ficha', '{"averbada":"Sim"}'::jsonb,
  'a ficha preenchida depois aparece na próxima leitura');

-- ---------------------------------------------------------------------
-- 4. Excluído não entra
-- ---------------------------------------------------------------------
update public.anuncios set excluido_em = now() where id = (select t.id from t274 t where t.chave = 'casa');
select is(pg_temp.na_ia('casa'), null, 'anúncio excluído não chega à IA');

-- ---------------------------------------------------------------------
-- 5. Fechada
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'app.ia_atendente_imoveis()', 'execute'),
  'o anônimo não lê a lista da IA');
select ok(not has_function_privilege('authenticated', 'app.ia_atendente_imoveis()', 'execute'),
  'quem entra no site também não');

select * from finish();
rollback;
