-- =====================================================================
-- pgTAP — Lotes de clientes (migração 20261203160000, Imova, 03/12/2026)
--
-- Prova:
--   1. quem não é da equipe (leitura) não lê os clientes nem salva lote;
--   2. as características são conferidas (nome vazio, campo que não existe,
--      faixa sem número, característica repetida);
--   3. o lote nasce, muda, tira gente à mão e é excluído sem DELETE;
--   4. ninguém escreve direto na tabela;
--   5. a leitura dos clientes traz a temperatura, o imóvel com a metragem e o
--      preço do anúncio, deixa de fora o "fora", e mascara o telefone do SDR.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(17);

insert into public.allowed_users (email, role, note) values
  ('h230.g@teste.local', 'gestor', 'pgTAP 230'),
  ('h230.s@teste.local', 'sdr', 'pgTAP 230'),
  ('h230.l@teste.local', 'leitura', 'pgTAP 230');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023001'::uuid, 'h230.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000023002'::uuid, 'h230.s@teste.local', '{"full_name":"Sara Sdr"}'),
  ('a0000000-0000-4000-8000-000000023003'::uuid, 'h230.l@teste.local', '{"full_name":"Leo Leitura"}');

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

create temp table t230(chave text primary key, valor uuid);
grant select, insert, update on t230 to authenticated;

-- Dois clientes: um quente que perguntou de um terreno, e um "fora".
do $$
declare v_org uuid; v_conv uuid; v_conv2 uuid;
begin
  insert into public.anuncios (codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade)
  values ('TST230', 'no_ar', 'Terreno de teste', 'terreno', 'venda', 400000, 1500, 'Bairro 230', 'Natal');
  insert into public.organizations (kind, name, phone_e164, source_id, collector, is_natural_person)
  values ('produtor', 'Cliente 230', '+5584999230001', 1, 'pgTAP 230', true)
  returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999999900', '+5584999230001', 'Cliente 230', v_org,
          'a0000000-0000-4000-8000-000000023001'::uuid, now() - interval '2 hours')
  returning id into v_conv;
  insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
  values (v_conv, 'quente', 80, now());
  insert into public.interesse_no_imovel (conversation_id, codigo, nivel) values (v_conv, 'TST230', 'muito');

  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id)
  values ('whatsapp'::app.channel, '+5584999999900', '+5584999230002', 'Proprietário 230',
          'a0000000-0000-4000-8000-000000023001'::uuid)
  returning id into v_conv2;
  insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
  values (v_conv2, 'fora', 0, now());

  insert into t230 values ('conv', v_conv), ('fora', v_conv2);
end $$;

-- 1. Quem não é da equipe
select pg_temp.entrar('a0000000-0000-4000-8000-000000023003'::uuid, 'leitura');
select is(public.clientes_para_lotes() ->> 'motivo', 'sem_permissao', 'leitura não lê os clientes');
select is(public.lote_de_clientes_salvar(null, 'X', '[]', '{}') ->> 'motivo', 'sem_permissao',
          'leitura não salva lote');
select pg_temp.sair();

-- 2. As características são conferidas
select pg_temp.entrar('a0000000-0000-4000-8000-000000023001'::uuid, 'gestor');
select is(public.lote_de_clientes_salvar(null, '  ', '[]', '{}') ->> 'motivo', 'nome_invalido', 'nome vazio');
select is(public.lote_de_clientes_salvar(null, 'X', '[{"campo":"cor","valores":["azul"]}]', '{}') ->> 'motivo',
          'criterios_invalidos', 'campo que não existe');
select is(public.lote_de_clientes_salvar(null, 'X', '[{"campo":"m2","modo":"min"}]', '{}') ->> 'motivo',
          'criterios_invalidos', 'faixa sem número');
select is(public.lote_de_clientes_salvar(null, 'X',
          '[{"campo":"temp","valores":["quente"]},{"campo":"temp","valores":["morno"]}]', '{}') ->> 'motivo',
          'criterios_invalidos', 'característica repetida');

-- 3. Nasce, muda, tira e é excluído
insert into t230
select 'lote', (public.lote_de_clientes_salvar(null, 'Quentes de 1.000 m²',
         '[{"campo":"temp","valores":["quente"]},{"campo":"m2","modo":"min","de":1000},{"campo":"ultima","modo":"dentro","dias":7}]',
         '{}') ->> 'id')::uuid;
select isnt((select valor from t230 where chave = 'lote'), null, 'o lote nasce');
select is(public.lote_de_clientes_salvar((select valor from t230 where chave = 'lote'), 'Quentes grandes',
          '[{"campo":"temp","valores":["quente"]}]', array[(select valor from t230 where chave = 'conv')]) ->> 'ok',
          'true', 'muda o nome, as características e tira alguém à mão');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000023002'::uuid, 'sdr');
select is((select nome || '|' || cardinality(tirados) from public.lotes_de_clientes
            where id = (select valor from t230 where chave = 'lote')),
          'Quentes grandes|1', 'o SDR vê o lote como ficou');
select throws_ok($$ insert into public.lotes_de_clientes (nome) values ('direto') $$, '42501', null,
                 'ninguém escreve direto na tabela');
select is(public.lote_de_clientes_excluir((select valor from t230 where chave = 'lote')) ->> 'ok', 'true',
          'o SDR exclui');
select is((select count(*)::int from public.lotes_de_clientes where id = (select valor from t230 where chave = 'lote')),
          0, 'excluído some da lista');
select is(public.lote_de_clientes_excluir((select valor from t230 where chave = 'lote')) ->> 'motivo',
          'lote_inexistente', 'excluir de novo não finge que excluiu');

-- 5. A leitura dos clientes
select is((select x ->> 'telefone' from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = (select valor::text from t230 where chave = 'conv')),
          '(84) •••••-0001', 'o SDR vê o telefone mascarado');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000023001'::uuid, 'gestor');
select is((select x ->> 'temperatura' || '|' || (x ->> 'imovel') || '|' || (x ->> 'metragem') || '|' ||
                  (x ->> 'preco') || '|' || (x ->> 'regiao') || '|' || (x ->> 'tipo') || '|' || (x ->> 'finalidade')
             from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = (select valor::text from t230 where chave = 'conv')),
          'quente|TST230|1500|400000|Bairro 230|terreno|comprar',
          'o cliente vem com a temperatura e o que o anúncio diz');
select is((select x ->> 'telefone' from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = (select valor::text from t230 where chave = 'conv')),
          '(84) 99923-0001', 'o gestor vê o telefone inteiro');
select is((select count(*)::int from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = (select valor::text from t230 where chave = 'fora')),
          0, 'quem está "fora" do funil de clientes não aparece');
select pg_temp.sair();

select * from finish();
rollback;
