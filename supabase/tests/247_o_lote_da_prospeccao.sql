-- =====================================================================
-- pgTAP — O lote da Prospecção (migração 20261209150000, Imova, 09/12/2026)
--
-- Prova:
--   1. a primeira indicação para um anúncio no ar cria o lote dele na aba
--      Lotes (nome, característica "publico", feito pela Prospecção); a
--      segunda não cria outro;
--   2. anúncio em rascunho não ganha lote; ganha quando vai ao ar;
--   3. o lote excluído pela equipe não volta com uma indicação nova;
--   4. a leitura dos clientes traz para quem cada um foi indicado e por quê,
--      inclui o Parceiro indicado (sem temperatura), deixa de fora o Parceiro
--      não indicado e o "fora", e tira quem a equipe marcou "Não combina";
--   5. a característica "publico" é aceita ao salvar;
--   6. a mensagem ao lote chega ao Parceiro indicado e pula o não indicado;
--   7. (revisão de 09/12) quem não tem Funil e não é Parceiro não entra nem
--      recebe; o lote da equipe não manda ao Parceiro sem temperatura; {imóvel}
--      no lote da Prospecção é o anúncio do lote; anúncio fora do ar não conta;
--      anúncio que volta da lixeira ganha o lote; "saiu" tira a pessoa; ninguém
--      chama as funções da Prospecção de fora; o SDR não vê o telefone inteiro
--      no lugar do nome.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(27);

insert into public.allowed_users (email, role, note) values
  ('h247.g@teste.local', 'gestor', 'pgTAP 247'),
  ('h247.s@teste.local', 'sdr', 'pgTAP 247');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024701'::uuid, 'h247.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000024702'::uuid, 'h247.s@teste.local', '{"full_name":"Sara Sdr"}');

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

create temp table t247(chave text primary key, valor uuid);
grant select, insert, update on t247 to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select valor from t247 where chave = p $$;
grant execute on function pg_temp.id(text) to authenticated;

-- p_temp nulo = sem linha no Funil (o Parceiro).
create function pg_temp.pessoa(p_chave text, p_nome text, p_tel text, p_temp text, p_parceiro boolean)
returns uuid language plpgsql as $$
declare v_org uuid; v_conv uuid;
begin
  insert into public.organizations (kind, name, phone_e164, source_id, collector, is_natural_person)
  values ('produtor', p_nome, p_tel, 1, 'pgTAP 247', true) returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, last_inbound_at, window_expires_at)
  values ('whatsapp'::app.channel, coalesce(app.wa_numero_padrao(), '+5584999999900'), p_tel, p_nome, v_org,
          'a0000000-0000-4000-8000-000000024701'::uuid, now() - interval '2 hours', now() + interval '22 hours')
  returning id into v_conv;
  if p_temp is not null then
    insert into public.funil_clientes (conversation_id, temperatura, pontos, desde) values (v_conv, p_temp, 50, now());
  end if;
  if p_parceiro then
    insert into public.consultoria (organization_id) values (v_org);
  end if;
  insert into t247 values (p_chave, v_conv);
  return v_conv;
end $$;

create function pg_temp.indicar(p_anuncio text, p_conversa text, p_porque text) returns void
language sql as $$
  insert into public.anuncio_publico_combina (anuncio_id, conversation_id, porque)
  values (pg_temp.id(p_anuncio), pg_temp.id(p_conversa), p_porque);
$$;

do $$
declare v uuid;
begin
  insert into public.anuncios (codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade)
  values ('TST247', 'no_ar', 'Terreno 247', 'terreno', 'venda', 400000, 1300, 'Bairro 247', 'Natal')
  returning id into v;
  insert into t247 values ('no_ar', v);
  insert into public.anuncios (codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade)
  values ('TST248', 'rascunho', 'Casa 248', 'casa', 'venda', 900000, 300, 'Bairro 247', 'Natal')
  returning id into v;
  insert into t247 values ('rascunho', v);
  insert into public.anuncios (codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade)
  values ('TST249', 'no_ar', 'Sala 249', 'sala_comercial', 'venda', 200000, 40, 'Bairro 247', 'Natal')
  returning id into v;
  insert into t247 values ('excluido', v);

  perform pg_temp.pessoa('quente', 'Quésia Quente', '+5584999247001', 'quente', false);
  perform pg_temp.pessoa('parceiro', 'Paulo Parceiro', '+5584999247002', null, true);
  perform pg_temp.pessoa('parceiro_so', 'Pedro Parceiro', '+5584999247003', null, true);
  perform pg_temp.pessoa('fora', 'Fábio Fora', '+5584999247004', 'fora', false);
end $$;

-- 1. A primeira indicação cria o lote; a segunda não cria outro
select pg_temp.indicar('no_ar', 'quente', 'Procura terreno grande perto da praia.');
select is((select nome || '|' || feito_por || '|' || criterios::text || '|' || coalesce(criado_por::text, 'ninguém')
             from public.lotes_de_clientes where anuncio_id = pg_temp.id('no_ar')),
          'TST247 · Terreno 247|prospeccao|[{"campo": "publico", "valores": ["TST247"]}]|ninguém',
          'a primeira indicação cria o lote do anúncio, feito pela Prospecção');
select pg_temp.indicar('no_ar', 'parceiro', 'Já comprou com a Imova e quer outro terreno.');
select pg_temp.indicar('no_ar', 'fora', 'Teste do fora.');
select is((select count(*)::int from public.lotes_de_clientes where anuncio_id = pg_temp.id('no_ar')), 1,
          'a segunda indicação não cria outro lote');

-- 2. Rascunho não ganha lote; ganha quando vai ao ar
select pg_temp.indicar('rascunho', 'quente', 'Quer casa no mesmo bairro.');
select is((select count(*)::int from public.lotes_de_clientes where anuncio_id = pg_temp.id('rascunho')), 0,
          'anúncio em rascunho não ganha lote');
update public.anuncios set situacao = 'no_ar' where id = pg_temp.id('rascunho');
select is((select count(*)::int from public.lotes_de_clientes where anuncio_id = pg_temp.id('rascunho')), 1,
          'o rascunho ganha o lote quando vai ao ar');
update public.anuncios set situacao = 'pausado' where id = pg_temp.id('rascunho');
update public.anuncios set situacao = 'no_ar' where id = pg_temp.id('rascunho');
select is((select count(*)::int from public.lotes_de_clientes where anuncio_id = pg_temp.id('rascunho')), 1,
          'sair e voltar ao ar não cria outro lote');

-- 3. Excluído pela equipe não volta
select pg_temp.indicar('excluido', 'quente', 'Quer sala para escritório.');
select pg_temp.entrar('a0000000-0000-4000-8000-000000024701'::uuid, 'gestor');
select is(public.lote_de_clientes_excluir((select id from public.lotes_de_clientes
                                            where anuncio_id = pg_temp.id('excluido'))) ->> 'ok',
          'true', 'a equipe exclui o lote da Prospecção');
select pg_temp.sair();
select pg_temp.indicar('excluido', 'parceiro', 'Outra indicação depois de excluído.');
select is((select count(*)::int from public.lotes_de_clientes
            where anuncio_id = pg_temp.id('excluido') and excluido_em is null), 0,
          'o lote excluído não volta com uma indicação nova');

-- 4. A leitura dos clientes
select pg_temp.entrar('a0000000-0000-4000-8000-000000024701'::uuid, 'gestor');
create temp table c247 as
select x from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x;
select pg_temp.sair();

select is((select x -> 'indicado_para' from c247 where x ->> 'id' = pg_temp.id('quente')::text),
          '["TST247", "TST248", "TST249"]'::jsonb, 'o cliente traz os anúncios para os quais foi indicado');
select is((select x -> 'indicado_porque' ->> 'TST247' from c247 where x ->> 'id' = pg_temp.id('quente')::text),
          'Procura terreno grande perto da praia.', 'e o porquê de cada indicação');
select is((select coalesce(x ->> 'temperatura', 'sem') || '|' || (x ->> 'parceiro')
             from c247 where x ->> 'id' = pg_temp.id('parceiro')::text),
          'sem|true', 'o Parceiro indicado entra, sem temperatura e com a marca de Parceiro');
select is((select count(*)::int from c247 where x ->> 'id' = pg_temp.id('parceiro_so')::text), 0,
          'o Parceiro não indicado não entra');
select is((select count(*)::int from c247 where x ->> 'id' = pg_temp.id('fora')::text), 0,
          'o "fora" continua de fora, mesmo indicado');

update public.anuncio_publico_combina set situacao = 'nao_combina'
 where anuncio_id = pg_temp.id('no_ar') and conversation_id = pg_temp.id('quente');
select pg_temp.entrar('a0000000-0000-4000-8000-000000024701'::uuid, 'gestor');
select is((select x -> 'indicado_para' from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = pg_temp.id('quente')::text),
          '["TST248", "TST249"]'::jsonb, '"Não combina" tira a pessoa do lote daquele anúncio');

-- 5. A característica nova ao salvar
select is(public.lote_de_clientes_salvar(null, 'Indicados 247', '[{"campo":"publico","valores":["TST247"]}]', '{}')
            ->> 'ok', 'true', 'a característica "publico" é aceita');

-- 6. A mensagem ao lote
insert into t247 select 'envio', (public.lote_de_clientes_mandar(
  (select id from public.lotes_de_clientes where anuncio_id = pg_temp.id('no_ar')),
  array[pg_temp.id('parceiro'), pg_temp.id('parceiro_so')], 'Oi, {nome}! Tem um terreno novo.') ->> 'id')::uuid;
select is((select string_agg(o.name || ':' || x.jeito, ',' order by o.name)
             from public.lotes_de_clientes_envios_itens x
             join public.conversations c on c.id = x.conversation_id
             join public.organizations o on o.id = c.organization_id
            where x.envio_id = pg_temp.id('envio')),
          'Paulo Parceiro:texto', 'a mensagem chega ao Parceiro indicado e pula o não indicado');
select is((select texto from public.lotes_de_clientes_envios_itens where envio_id = pg_temp.id('envio')),
          'Oi, Paulo! Tem um terreno novo.', 'com o nome dele no texto');
select pg_temp.sair();

-- 7. Revisão de 09/12
-- Nina: sem Funil e sem ser Parceiro, indicada para o TST248 (no ar desde a seção 2).
select pg_temp.pessoa('nina', 'Nina Nova', '+5584999247005', null, false);
select pg_temp.indicar('rascunho', 'nina', 'Conversa que o Funil ainda não leu.');
select pg_temp.entrar('a0000000-0000-4000-8000-000000024701'::uuid, 'gestor');
select is((select count(*)::int from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = pg_temp.id('nina')::text), 0,
          'sem Funil e sem ser Parceiro não entra na lista');
select is(public.lote_de_clientes_mandar((select id from public.lotes_de_clientes where anuncio_id = pg_temp.id('rascunho')),
          array[pg_temp.id('nina')], 'Oi') ->> 'motivo', 'ninguem_recebe', 'nem recebe a mensagem ao lote');

insert into t247 select 'envio2', (public.lote_de_clientes_mandar(
  (select id from public.lotes_de_clientes where anuncio_id = pg_temp.id('rascunho')),
  array[pg_temp.id('quente')], 'Oi, {nome}! Sobre {imóvel}: ainda procura?') ->> 'id')::uuid;
select is((select texto from public.lotes_de_clientes_envios_itens where envio_id = pg_temp.id('envio2')),
          'Oi, Quésia! Sobre Casa 248: ainda procura?', 'no lote da Prospecção, {imóvel} é o anúncio do lote');

insert into t247 select 'equipe', (public.lote_de_clientes_salvar(null, 'Quentes 247',
  '[{"campo":"temp","valores":["quente"]}]', '{}') ->> 'id')::uuid;
select is(public.lote_de_clientes_mandar(pg_temp.id('equipe'), array[pg_temp.id('parceiro')], 'Oi') ->> 'motivo',
          'ninguem_recebe', 'o lote da equipe não manda ao Parceiro sem temperatura');
select pg_temp.sair();

update public.anuncios set situacao = 'pausado' where id = pg_temp.id('rascunho');
select pg_temp.entrar('a0000000-0000-4000-8000-000000024701'::uuid, 'gestor');
select is((select x -> 'indicado_para' from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = pg_temp.id('quente')::text),
          '["TST249"]'::jsonb, 'anúncio fora do ar não conta como indicação');
select pg_temp.sair();

do $$
declare v uuid;
begin
  insert into public.anuncios (codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade, excluido_em)
  values ('TST250', 'no_ar', 'Terreno 250', 'terreno', 'venda', 300000, 900, 'Bairro 247', 'Natal', now())
  returning id into v;
  insert into t247 values ('lixeira', v);
end $$;
select pg_temp.indicar('lixeira', 'parceiro', 'Indicado antes de o anúncio ir para a lixeira.');
select is((select count(*)::int from public.lotes_de_clientes where anuncio_id = pg_temp.id('lixeira')), 0,
          'anúncio na lixeira não ganha lote');
update public.anuncios set excluido_em = null where id = pg_temp.id('lixeira');
select is((select count(*)::int from public.lotes_de_clientes where anuncio_id = pg_temp.id('lixeira')), 1,
          'o anúncio que volta da lixeira no ar ganha o lote');

update public.anuncio_publico_combina set situacao = 'saiu'
 where anuncio_id = pg_temp.id('no_ar') and conversation_id = pg_temp.id('parceiro');
select pg_temp.entrar('a0000000-0000-4000-8000-000000024701'::uuid, 'gestor');
select is((select x -> 'indicado_para' from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = pg_temp.id('parceiro')::text),
          '["TST249", "TST250"]'::jsonb, '"saiu" tira a pessoa do lote daquele anúncio');
select pg_temp.sair();

-- O título com barra invertida sai como está (na troca, \1 e \& são especiais).
update public.anuncios set titulo = 'Terreno \1 \& 250' where id = pg_temp.id('lixeira');
select pg_temp.entrar('a0000000-0000-4000-8000-000000024701'::uuid, 'gestor');
insert into t247 select 'envio3', (public.lote_de_clientes_mandar(
  (select id from public.lotes_de_clientes where anuncio_id = pg_temp.id('lixeira')),
  array[pg_temp.id('parceiro')], 'Sobre {imóvel}.') ->> 'id')::uuid;
select is((select texto from public.lotes_de_clientes_envios_itens where envio_id = pg_temp.id('envio3')),
          'Sobre Terreno \1 \& 250.', 'o título do anúncio entra como está, mesmo com barra invertida');
select pg_temp.sair();

select ok(not has_function_privilege('authenticated', 'app.prospeccao_lote_garantir(uuid)', 'execute')
          and not has_function_privilege('service_role', 'app.prospeccao_lote_garantir(uuid)', 'execute'),
          'ninguém chama de fora a função que monta o lote');

-- O SDR: cliente sem nome nenhum aparece com o telefone mascarado também no nome.
do $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, last_inbound_at)
  values ('whatsapp'::app.channel, coalesce(app.wa_numero_padrao(), '+5584999999900'), '+5584999247009', now())
  returning id into v;
  insert into public.funil_clientes (conversation_id, temperatura, pontos, desde) values (v, 'morno', 30, now());
  insert into t247 values ('sem_nome', v);
end $$;
select pg_temp.entrar('a0000000-0000-4000-8000-000000024702'::uuid, 'sdr');
select is((select x ->> 'nome' from jsonb_array_elements(public.clientes_para_lotes() -> 'clientes') x
            where x ->> 'id' = pg_temp.id('sem_nome')::text),
          '(84) •••••-7009', 'o SDR não vê o telefone inteiro no lugar do nome');
select pg_temp.sair();

select * from finish();
rollback;
