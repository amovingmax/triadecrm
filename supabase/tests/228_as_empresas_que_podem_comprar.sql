-- =====================================================================
-- pgTAP — Prospecção, Etapa 2: as empresas que podem comprar os terrenos
-- grandes (migração 20261202140000, Imova)
--
-- Prova:
--   1. o relógio: pede a carga do mês uma vez; manda à IA o roteiro só do
--      terreno de R$ 1 milhão ou mais (no ar ou em rascunho);
--   2. a carga: grava só o que é da lista (CNPJ, atividade), tira o CPF do
--      nome; fecha com sucesso e quem não veio sai; carga pequena demais é
--      erro e não apaga ninguém;
--   3. a conta: capital, prédios recentes, empresas, mesma cidade; sem
--      telefone não entra; "Não serve" tira do terreno;
--   4. a tela: só gestão; telefone completo para admin e gestor, mascarado
--      para o SDR; terreno pequeno, casa e pausado não são elegíveis;
--   5. "Criar ficha": Comprador no funil Clientes, pela fonte da Receita,
--      com o CNPJ; a segunda vez devolve a mesma; CNPJ que já tem ficha usa
--      a que existe; a última ligação e o acerto;
--   6. o roteiro: entrada, gravação, uma vez, o erro deixa o anterior;
--   7. o diário, as permissões e o relógio.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 228 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(55);

insert into public.allowed_users (email, role, note) values
  ('a228@teste.local', 'admin', 'pgTAP 228'),
  ('g228@teste.local', 'gestor', 'pgTAP 228'),
  ('s228@teste.local', 'sdr', 'pgTAP 228'),
  ('e228@teste.local', 'embaixador', 'pgTAP 228');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022801'::uuid, 'a228@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000022802'::uuid, 'g228@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000022803'::uuid, 's228@teste.local', '{"full_name":"Sid SDR"}'),
  ('a0000000-0000-4000-8000-000000022804'::uuid, 'e228@teste.local', '{"full_name":"Eva Embaixadora"}');

create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022802'::uuid $$;
create function pg_temp.sid() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022803'::uuid $$;
create function pg_temp.eva() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022804'::uuid $$;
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

-- O cenário: só os anúncios e as empresas daqui.
set local session_replication_role = replica;
update public.anuncios set excluido_em = now() where excluido_em is null;
delete from public.terreno_roteiro;
delete from public.terreno_compradoras;
delete from public.compradoras;
delete from public.compradoras_cargas;
create temp table t228 (chave text primary key, id uuid);
grant select on t228 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$ select id from t228 where chave = p_chave $$;
create function pg_temp.anuncio(p_chave text, p_tipo text, p_situacao text, p_preco numeric, p_area numeric,
                                p_cidade text default 'Natal') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.anuncios (codigo, titulo, tipo, negocio, situacao, preco_venda, area_total, bairro, cidade, descricao)
  values ('PGT228' || upper(left(p_chave, 3)), 'Terreno ' || p_chave, p_tipo, 'venda', p_situacao, p_preco, p_area,
          'Capim Macio', p_cidade, 'Terreno plano em frente à praça.')
  returning id into v;
  insert into t228 values (p_chave, v);
  return v;
end $$;
select pg_temp.anuncio('grande', 'terreno', 'no_ar', 5500000, 3000);
select pg_temp.anuncio('pequeno', 'terreno', 'no_ar', 500000, 450);
select pg_temp.anuncio('casa', 'casa', 'no_ar', 2000000, 400);
select pg_temp.anuncio('pausado', 'terreno', 'pausado', 3000000, 2000);
-- Uma empresa de uma carga velha, que não vem na de agora.
insert into public.compradoras_cargas (id, situacao, fim) values ('c0000000-0000-4000-8000-000000022800', 'ok', now() - interval '40 days');
insert into public.compradoras (cnpj, grupo, razao_social, cnae, municipio, capital, telefone_e164, carga_id)
values ('99999999000199', 'g99999999', 'VELHA CONSTRUTORA LTDA', 4120400, 'NATAL', 9000000, '+558499990000',
        'c0000000-0000-4000-8000-000000022800');
-- Uma ficha que já tem o CNPJ do grupo C.
insert into public.organizations (kind, name, phone_e164, cnpj, source_id, collector)
values ('produtor', 'Construtora C já no CRM', '+558430009999', '30000000000152',
        (select id from public.sources where slug = 'contato_pessoal'), 'pgTAP 228');
insert into t228 select 'org_c', id from public.organizations where cnpj = '30000000000152';
set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 1. O relógio
-- ---------------------------------------------------------------------
create temp table t_rodou as select app.compradoras_rodar() as r;
select ok((select r ->> 'carga' from t_rodou) is not null, 'a última carga boa tem 40 dias: pede outra');
select is((select (r ->> 'roteiros')::int from t_rodou), 1, 'roteiro só para o terreno de R$ 1 milhão ou mais');
select is((select q.message ->> 'purpose' from pgmq.q_ai_jobs q
            where q.message ->> 'carga_id' = (select r ->> 'carga' from t_rodou)), 'carregar_compradoras',
          'a carga vai à fila do worker');
select is((select count(*) from public.terreno_roteiro where anuncio_id = pg_temp.id('grande')), 1::bigint, 'o roteiro do grande na fila');
select is((select app.compradoras_rodar() ->> 'carga'), null, 'com uma carga pedida, não pede outra');
insert into t228 select 'carga', (r ->> 'carga')::uuid from t_rodou;

-- ---------------------------------------------------------------------
-- 2. A carga
-- ---------------------------------------------------------------------
create function pg_temp.emp(p_cnpj text, p_grupo text, p_mun text, p_capital numeric, p_abertura date,
                            p_tel text, p_razao text default null) returns jsonb language sql immutable as $$
  select jsonb_build_object('cnpj', p_cnpj, 'grupo', p_grupo, 'razao_social', coalesce(p_razao, 'EMPRESA ' || p_cnpj),
                            'nome_fantasia', 'Fantasia ' || p_grupo, 'cnae', 4110700, 'municipio', p_mun,
                            'bairro', 'CENTRO', 'porte', 'DEMAIS', 'capital', p_capital, 'abertura', p_abertura,
                            'telefone', p_tel)
$$;
select is((public.compradoras_gravar(pg_temp.id('carga'), jsonb_build_array(
  pg_temp.emp('10000000000145', 'gA', 'NATAL', 5000000, (now() - interval '1 year')::date, '+558431110001'),
  pg_temp.emp('10000000000202', 'gA', 'NATAL', 100000, (now() - interval '2 years')::date, '+558431110001'),
  pg_temp.emp('11000000000101', 'gA', 'PARNAMIRIM', 0, '2010-01-01', null),
  pg_temp.emp('20000000000101', 'gB', 'PARNAMIRIM', 2000000, (now() - interval '1 year')::date, '+558432220002'),
  pg_temp.emp('30000000000152', 'gC', 'NATAL', 50000, '2005-01-01', '+558430000003'),
  pg_temp.emp('40000000000101', 'gD', 'NATAL', 9000000, (now() - interval '1 year')::date, null),
  pg_temp.emp('50000000000101', 'gE', 'NATAL', 100, '2001-01-01', '+558435550005', 'FULANO DE TAL 12345678901'),
  pg_temp.emp('60000000000101', 'gF', 'NATAL', 1, '2001-01-01', '+558435550006') || '{"cnae": 4744099}',
  pg_temp.emp('6000000000', 'gG', 'NATAL', 1, '2001-01-01', '+558435550007')
)) ->> 'gravadas')::int, 7, 'grava só o que é da lista (atividade e CNPJ certos)');
select is((select razao_social from public.compradoras where cnpj = '50000000000101'), 'FULANO DE TAL', 'o CPF do nome não fica');
select is(public.compradoras_fechar(pg_temp.id('carga'), true) ->> 'situacao', 'erro', 'carga com menos de 500 é erro...');
select is((select ativa from public.compradoras where cnpj = '99999999000199'), true, '... e não apaga ninguém');
-- Uma carga de verdade: as 7 de cima de novo e mais 600 pequenas em Extremoz.
insert into public.compradoras_cargas (id) values ('c0000000-0000-4000-8000-000000022801');
select is((public.compradoras_gravar('c0000000-0000-4000-8000-000000022801', (
  select jsonb_agg(e) from (
    select pg_temp.emp(c, g, m, cap, ab, tel) as e
      from (values ('10000000000145', 'gA', 'NATAL', 5000000, (now() - interval '1 year')::date, '+558431110001'),
                   ('10000000000202', 'gA', 'NATAL', 100000, (now() - interval '2 years')::date, '+558431110001'),
                   ('11000000000101', 'gA', 'PARNAMIRIM', 0, '2010-01-01'::date, null),
                   ('20000000000101', 'gB', 'PARNAMIRIM', 2000000, (now() - interval '1 year')::date, '+558432220002'),
                   ('30000000000152', 'gC', 'NATAL', 50000, '2005-01-01'::date, '+558430000003'),
                   ('40000000000101', 'gD', 'NATAL', 9000000, (now() - interval '1 year')::date, null)) v (c, g, m, cap, ab, tel)
    union all
    select pg_temp.emp(lpad((70000000 + n)::text, 8, '0') || '000101', 'gX' || n, 'EXTREMOZ', 0, '2000-01-01',
                       '+5584360' || lpad(n::text, 5, '0'))
      from generate_series(1, 600) n) x)) ->> 'gravadas')::int, 606, 'a carga do mês');
select is(public.compradoras_fechar('c0000000-0000-4000-8000-000000022801', true) ->> 'situacao', 'ok', 'fecha com sucesso');
select is((select ativa from public.compradoras where cnpj = '99999999000199'), false, 'quem não veio sai da lista');
select is((select ativa from public.compradoras where cnpj = '50000000000101'), false, '(nem a da carga com erro)');
select is((select empresas from public.compradoras_cargas where id = 'c0000000-0000-4000-8000-000000022801'), 606, 'a conta da carga');
select is(public.compradoras_gravar('c0000000-0000-4000-8000-000000022801', '[]'::jsonb) ->> 'motivo', 'carga_fechada',
          'carga fechada não recebe mais');

-- ---------------------------------------------------------------------
-- 3. A conta
-- ---------------------------------------------------------------------
create temp table t_conta as select * from app.compradoras_para(pg_temp.id('grande'));
select is((select count(*) from t_conta), 15::bigint, 'os 15 primeiros');
select is((select string_agg(grupo, ',' order by pontos desc, capital desc, grupo) from (select * from t_conta limit 3) x),
          'gA,gB,gC', 'capital, prédios recentes e mesma cidade na frente');
select is((select pontos from t_conta where grupo = 'gA'), 8.5, 'gA: 3 (capital) + 2 (recentes) + 1,5 (3 empresas) + 2 (Natal)');
select is((select telefone_e164 from t_conta where grupo = 'gA'), '+558431110001', 'quem fala pelo grupo: a de maior capital com telefone');
select ok(not exists (select 1 from t_conta where grupo = 'gD'), 'sem telefone não entra');
select is((select app.compradoras_rodar() ->> 'carga'), null, 'com carga boa recente, não pede outra');

-- ---------------------------------------------------------------------
-- 4. A tela
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.eva(), 'embaixador');
select is(public.compradoras_do_terreno(pg_temp.id('grande')), null, 'embaixador não vê');
select is(public.compradora_nao_serve(pg_temp.id('grande'), 'gB') ->> 'motivo', 'sem_permissao', 'nem mexe');
select pg_temp.sair();

select pg_temp.entrar(pg_temp.gil(), 'gestor');
create temp table t_tela as select public.compradoras_do_terreno(pg_temp.id('grande')) as t;
select is((select (t ->> 'elegivel')::boolean from t_tela), true, 'o terreno grande é elegível');
select is((select jsonb_array_length(t -> 'empresas') from t_tela), 15, 'com as 15');
select is((select t -> 'empresas' -> 0 ->> 'telefone' from t_tela), '+558431110001', 'o gestor vê o telefone inteiro');
select is((select t -> 'empresas' -> 0 -> 'cidades' from t_tela), '["NATAL", "PARNAMIRIM"]'::jsonb, 'as cidades do grupo');
select ok((select t ->> 'carga_em' from t_tela) is not null, 'e quando foi a carga');
select is((select t -> 'roteiro' ->> 'situacao' from t_tela), 'na_fila', 'o roteiro ainda na fila');
select is(public.compradoras_do_terreno(pg_temp.id('pequeno')), '{"elegivel": false}'::jsonb, 'terreno de R$ 500 mil não');
select is(public.compradoras_do_terreno(pg_temp.id('casa')) ->> 'elegivel', 'false', 'casa não');
select is(public.compradoras_do_terreno(pg_temp.id('pausado')) ->> 'elegivel', 'false', 'pausado não');
select is(public.compradora_nao_serve(pg_temp.id('grande'), 'gB') ->> 'ok', 'true', '"Não serve"');
select ok(not exists (select 1 from jsonb_array_elements(public.compradoras_do_terreno(pg_temp.id('grande')) -> 'empresas') e
                       where e ->> 'grupo' = 'gB'), 'e o grupo sai deste terreno');
select pg_temp.sair();

select pg_temp.entrar(pg_temp.sid(), 'sdr');
select is((select e ->> 'telefone' from jsonb_array_elements(public.compradoras_do_terreno(pg_temp.id('grande')) -> 'empresas') e
            where e ->> 'grupo' = 'gA'), '+5584•••••01', 'o SDR vê o telefone mascarado');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 5. "Criar ficha"
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.gil(), 'gestor');
create temp table t_ficha as select public.compradora_virar_ficha(pg_temp.id('grande'), 'gA') as r;
select is((select r ->> 'ok' from t_ficha), 'true', '"Criar ficha"');
select pg_temp.sair();
select ok((select o.kind = 'produtor' and o.cnpj = '10000000000145' and o.phone_e164 = '+558431110001'
                  and o.source_id = (select id from public.sources where slug = 'receita_cnpj')
                  and o.description like 'Construtora/incorporadora achada pela Prospecção para o PGT228GRA%'
             from public.organizations o where o.id = (select (r ->> 'organization_id')::uuid from t_ficha)),
          'a ficha: o CNPJ, o telefone, a fonte da Receita e o porquê');
select is((select c.name from public.organization_categories oc join public.categories c on c.id = oc.category_id
            where oc.organization_id = (select (r ->> 'organization_id')::uuid from t_ficha)), 'Comprador', 'como Comprador');
select is((select p.slug from public.deals d join public.pipelines p on p.id = d.pipeline_id
            where d.organization_id = (select (r ->> 'organization_id')::uuid from t_ficha)), 'produtor', 'no funil Clientes');
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.compradora_virar_ficha(pg_temp.id('grande'), 'gA') ->> 'ja_tinha', 'true', 'a segunda vez devolve a mesma');
select is((public.compradora_virar_ficha(pg_temp.id('grande'), 'gC') ->> 'organization_id')::uuid, pg_temp.id('org_c'),
          'CNPJ que já tem ficha usa a que existe');
select is((select e ->> 'organization_id' from jsonb_array_elements(public.compradoras_do_terreno(pg_temp.id('grande')) -> 'empresas') e
            where e ->> 'grupo' = 'gA'), (select r ->> 'organization_id' from t_ficha), 'a lista mostra a ficha');
select pg_temp.sair();
-- A equipe ligou e lançou "Interessado": é o acerto.
set local session_replication_role = replica;
insert into public.call_attempts (item_id, batch_id, organization_id, user_id, iniciada_em, outcome_id, resultado)
values (gen_random_uuid(), gen_random_uuid(), (select (r ->> 'organization_id')::uuid from t_ficha), pg_temp.gil(), now(),
        (select id from public.interaction_outcomes where slug = 'lig_interessado'), 'atendida_humano');
set local session_replication_role = origin;
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is((select e -> 'ultima_ligacao' ->> 'acerto' from jsonb_array_elements(public.compradoras_do_terreno(pg_temp.id('grande')) -> 'empresas') e
            where e ->> 'grupo' = 'gA'), 'true', 'a última ligação deu "Interessado": acerto');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 6. O roteiro
-- ---------------------------------------------------------------------
create temp table t_rot as select public.roteiro_entrada(pg_temp.id('grande')) as e;
select is((select e ->> 'situacao' from t_rot), 'na_fila', 'a entrada do roteiro');
select is((select (e -> 'anuncio' ->> 'preco_venda')::numeric from t_rot), 5500000::numeric, 'com o preço');
select is(public.roteiro_entrada(pg_temp.id('pequeno')) -> 'existe', 'false'::jsonb, 'terreno pequeno não tem roteiro');
select is(public.roteiro_gravar(pg_temp.id('grande'), (select e ->> 'chave' from t_rot), 'Aqui é [seu nome], da Imova.',
          '- São 3.000 m².', '- Vocês procuram terreno?', 'Posso mandar a ficha?') ->> 'situacao', 'pronto', 'o roteiro gravado');
select is(public.roteiro_gravar(pg_temp.id('grande'), 'x', 'Outra.') ->> 'motivo', 'ja_feito', 'uma vez por fila');
update public.terreno_roteiro set situacao = 'na_fila' where anuncio_id = pg_temp.id('grande');
select is(public.roteiro_gravar(pg_temp.id('grande'), 'x', p_erro => 'erro_do_modelo') ->> 'situacao', 'pronto',
          'o erro deixa o roteiro anterior...');
select is((select apresentacao from public.terreno_roteiro where anuncio_id = pg_temp.id('grande')), 'Aqui é [seu nome], da Imova.',
          '... inteiro');

-- ---------------------------------------------------------------------
-- 7. O diário, as permissões e o relógio
-- ---------------------------------------------------------------------
select is((select agente || '/' || tarefa from app.diario_tarefa('carregar_compradoras')), 'prospeccao/carregar_empresas', 'a carga no diário');
select is((select agente || '/' || tarefa from app.diario_tarefa('montar_roteiro')), 'prospeccao/montar_roteiro', 'o roteiro no diário');
select ok(not has_table_privilege('authenticated', 'public.compradoras', 'select'), 'a tabela das empresas não é da tela');
select ok(not has_function_privilege('authenticated', 'public.compradoras_gravar(uuid, jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'public.roteiro_entrada(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.compradoras_rodar(timestamptz)', 'execute'),
          'as portas do worker e o relógio não são da tela');
select ok(not exists (select 1 from cron.job where jobname = 'compradoras_rodar')
          and (select schedule from cron.job where jobname = 'diretor_rodar') = '* * * * *',
          'sem horário marcado: o Diretor passa quando o público fica pronto (20261203150000)');

select * from finish();
rollback;
