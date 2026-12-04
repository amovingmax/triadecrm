-- =====================================================================
-- pgTAP — A aba Agentes, Etapa 1: o painel (migração 20261203100000, Imova)
--
-- Prova:
--   1. quem vê: admin e gestor; SDR, embaixador e quem não entrou recebem nulo;
--   2. os seis agentes, na ordem da tela;
--   3. o Corretor: o que faz agora, feitas e erros de hoje e da semana, as
--      respostas e o resultado delas; teste e Colaborador não contam;
--   4. o que espera a equipe: a pergunta aos admins, o pedido de visita, a nota
--      da resposta, a etapa do Funil, a lição da Avaliadora, as oportunidades,
--      quem combina e os terrenos sem ficha; cada item com o endereço; no
--      máximo 5 por agente, com o total;
--   5. o Funil, as Oportunidades, a Prospecção, a Avaliadora e o Cientista;
--   6. só leitura: a função é `stable` e anon não chama.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 229 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(50);

insert into public.allowed_users (email, role, note) values
  ('a229@teste.local', 'admin', 'pgTAP 229'),
  ('g229@teste.local', 'gestor', 'pgTAP 229'),
  ('s229@teste.local', 'sdr', 'pgTAP 229'),
  ('e229@teste.local', 'embaixador', 'pgTAP 229');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022901'::uuid, 'a229@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000022902'::uuid, 'g229@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000022903'::uuid, 's229@teste.local', '{"full_name":"Sid SDR"}'),
  ('a0000000-0000-4000-8000-000000022904'::uuid, 'e229@teste.local', '{"full_name":"Eva Embaixadora"}');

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

-- O cenário: só o que está aqui.
set local session_replication_role = replica;
delete from public.agentes_diario;
delete from public.mercado_coletas;
delete from public.mercado_motor_execucoes;
delete from public.funil_sugestoes;
delete from public.funil_mudancas;
delete from public.funil_clientes;
delete from public.ia_notas_sugeridas;
delete from public.ia_decisoes;
delete from public.visita_pedidos;
delete from public.mercado_oportunidades;
delete from public.anuncio_publico_combina;
delete from public.anuncio_publico;
delete from public.terreno_roteiro;
delete from public.terreno_compradoras;
delete from public.compradoras;
update public.anuncios set excluido_em = now() where excluido_em is null;

create temp table t229 (chave text primary key, id uuid);
grant select on t229 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$ select id from t229 where chave = p_chave $$;

-- Um cliente, um Colaborador (a equipe) e cada um com a sua conversa.
create function pg_temp.conversa(p_chave text, p_nome text, p_colaborador boolean default false) returns uuid
language plpgsql as $$
declare v_org uuid := gen_random_uuid(); v_conv uuid;
        v_tel text := '+558490229' || lpad((select count(*) + 10 from t229)::text, 4, '0');
begin
  set local session_replication_role = origin;
  insert into public.organizations (id, name, phone_e164, source_id)
  values (v_org, 'Org ' || p_chave, v_tel, (select id from public.sources where slug = 'captura_campo'));
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999922900', v_tel, p_nome, v_org, 'aguardando_nos', now() - interval '2 days')
  returning id into v_conv;
  set local session_replication_role = replica;
  if p_colaborador then
    insert into public.consultoria (organization_id, tipo) values (v_org, 'colaborador');
  end if;
  insert into t229 values (p_chave, v_conv);
  return v_conv;
end $$;
select pg_temp.conversa('maria', 'Maria Souza');
select pg_temp.conversa('joao', 'João Lima');
select pg_temp.conversa('luyz', 'Luyz', true);
-- E uma conversa de teste da IA: nada dela conta.
select pg_temp.conversa('teste', 'Teste');
delete from public.app_settings where key = 'ia.atendente';
insert into public.app_settings (key, value, description)
values ('ia.atendente', jsonb_build_object('ligada', true, 'modo', 'clientes',
                                           'conversas_de_teste', jsonb_build_array(pg_temp.id('teste'))), 'pgTAP 229');

-- O diário do Corretor: duas respostas a clientes (uma ontem), uma com o Colaborador,
-- uma com erro, uma trabalhando agora e uma de 9 dias atrás (fora da semana).
create function pg_temp.diario(p_agente text, p_tarefa text, p_situacao text, p_conversa text, p_ha interval,
                               p_motivo text default null) returns void language sql as $$
  insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em, conversation_id, motivo)
  values (p_agente, p_tarefa, p_situacao, now() - p_ha,
          case when p_situacao = 'fazendo' then null else now() - p_ha + interval '20 seconds' end,
          pg_temp.id(p_conversa), p_motivo)
$$;
select pg_temp.diario('corretor', 'responder', 'feito', 'maria', interval '3 hours');
select pg_temp.diario('corretor', 'responder', 'feito', 'joao', interval '30 hours');
select pg_temp.diario('corretor', 'responder', 'feito', 'luyz', interval '2 hours');
select pg_temp.diario('corretor', 'responder', 'erro', 'joao', interval '1 hour');
select pg_temp.diario('corretor', 'responder', 'fazendo', 'maria', interval '1 minute');
select pg_temp.diario('corretor', 'responder', 'feito', 'maria', interval '9 days');
-- O conselho de venda do imóvel é da Prospecção desde 04/12 (20261204120000).
select pg_temp.diario('prospeccao', 'aconselhar_imovel', 'feito', null, interval '5 hours');
select pg_temp.diario('corretor', 'responder', 'feito', 'teste', interval '2 hours');
select pg_temp.diario('corretor', 'responder', 'erro', 'teste', interval '2 hours');
select pg_temp.diario('corretor', 'responder', 'fazendo', 'teste', interval '30 seconds');
-- A Maria respondeu depois da mensagem de 3 horas atrás.
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.id('maria'), 'in', 'text', 'received', 'Quero ver o terreno', 'system', now() - interval '2 hours');
-- O Colaborador também respondeu: não conta.
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.id('luyz'), 'in', 'text', 'received', 'ok', 'system', now() - interval '1 hour');

-- O que espera os admins (do Corretor).
insert into public.ia_decisoes (id, conversation_id, tipo, pergunta, situacao, criado_em)
values ('d0000000-0000-4000-8000-000000022901', pg_temp.id('maria'), 'pergunta', 'Aceita permuta?', 'aberta', now() - interval '1 hour'),
       ('d0000000-0000-4000-8000-000000022902', pg_temp.id('joao'), 'proposta', 'Ofereço 400 mil', 'respondida', now() - interval '2 hours'),
       ('d0000000-0000-4000-8000-000000022903', pg_temp.id('teste'), 'pergunta', 'Teste?', 'aberta', now());
insert into public.visita_pedidos (conversation_id, situacao, criado_em)
values (pg_temp.id('joao'), 'pendente', now() - interval '3 hours');
insert into public.ia_notas_sugeridas (decisao_id, pergunta, resposta, texto_geral, escopo_sugerido, origem)
values ('d0000000-0000-4000-8000-000000022902', 'Aceita permuta?', 'Não aceita.', 'O dono não aceita permuta.', 'geral', 'resposta');

-- O Funil: temperaturas (a do Colaborador não conta), uma esquentada na semana,
-- uma esfriada e uma sugestão de etapa aberta.
insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
values (pg_temp.id('maria'), 'quente', 9, now()), (pg_temp.id('joao'), 'frio', 1, now()),
       (pg_temp.id('luyz'), 'quente', 9, now());
insert into public.funil_mudancas (conversation_id, de, para, pontos, em)
values (pg_temp.id('maria'), 'frio', 'quente', 9, now() - interval '2 days'),
       (pg_temp.id('joao'), 'morno', 'frio', 1, now() - interval '1 day'),
       (pg_temp.id('luyz'), 'frio', 'quente', 9, now() - interval '1 day');
select pg_temp.diario('funil', 'ler_conversa', 'feito', 'maria', interval '4 hours');
insert into public.funil_sugestoes (deal_id, conversation_id, de_etapa, para_etapa, motivo, texto, fato_em, quando)
values (gen_random_uuid(), pg_temp.id('joao'), 1, 2, 'visita_combinada', 'Passar para Visita', now(), now());

-- A Avaliadora: uma lição sugerida e uma descartada.
insert into public.ia_notas_sugeridas (acerto_id, pergunta, resposta, texto_geral, escopo_sugerido, origem, situacao)
values (gen_random_uuid(), 'O que ajudou?', 'A foto da vista.', 'Mandar a foto da vista ajuda o cliente.', 'geral', 'acerto', 'sugerida'),
       (gen_random_uuid(), 'O que ajudou?', 'O mapa.', 'Mandar o mapa do bairro ajuda o cliente.', 'geral', 'acerto', 'descartada');
select pg_temp.diario('avaliadora', 'avaliar_atendimento', 'feito', null, interval '6 hours');

-- As Oportunidades: três abertas, uma descartada pela IA e uma que a equipe captou.
insert into public.mercado_oportunidades (anuncio_id, preco, area_ref, m2, mediana_parecidos, n_parecidos, razao, situacao, descarte, enfileirado_em)
select gen_random_uuid(), 100000, 360, 278, 784, 9, 0.35, s, case when s = 'descartada_ia' then 'gleba_ou_rural' end, now()
  from unnest(array['aberta', 'aberta', 'aberta', 'descartada_ia', 'captado']) s;
select pg_temp.diario('oportunidades', 'avaliar_oportunidade', 'feito', null, interval '1 day');

-- A Prospecção: um terreno grande com público, roteiro e quem combina; outro com ficha criada.
create function pg_temp.anuncio(p_chave text, p_preco numeric) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.anuncios (codigo, titulo, tipo, negocio, situacao, preco_venda, area_total, bairro, cidade, descricao)
  values ('PGT229' || upper(left(p_chave, 3)), 'Terreno ' || p_chave, 'terreno', 'venda', 'no_ar', p_preco, 3000,
          'Capim Macio', 'Natal', 'Terreno plano.')
  returning id into v;
  insert into t229 values (p_chave, v);
  return v;
end $$;
select pg_temp.anuncio('grande', 5500000);
select pg_temp.anuncio('outro', 3000000);
insert into public.anuncio_publico (anuncio_id, situacao, chave) values (pg_temp.id('grande'), 'pronto', 'k1'), (pg_temp.id('outro'), 'erro', 'k2');
insert into public.anuncio_publico_combina (anuncio_id, conversation_id, porque, situacao)
values (pg_temp.id('grande'), pg_temp.id('maria'), 'Procura terreno grande', 'aberta'),
       (pg_temp.id('grande'), pg_temp.id('joao'), 'Procura terreno', 'nao_combina');
insert into public.terreno_roteiro (anuncio_id, situacao, chave, feito_em) values
  (pg_temp.id('grande'), 'pronto', 'r1', now()), (pg_temp.id('outro'), 'pronto', 'r2', now());
insert into public.terreno_compradoras (anuncio_id, grupo, situacao) values (pg_temp.id('outro'), 'g1', 'ficha');

-- O Cientista: uma coleta boa e uma com erro na semana, um estudo de imóvel.
insert into public.mercado_coletas (fonte, coletor_versao, inicio, fim, situacao, quantos, novos)
values ('olx', 'v1', now() - interval '1 day', now() - interval '1 day' + interval '5 minutes', 'ok', 120, 7),
       ('zap', 'v1', now() - interval '1 day', now() - interval '1 day' + interval '1 minute', 'erro', 0, 0);
insert into public.mercado_motor_execucoes (imovel_codigo, motor_versao, executado_em, n_argumentos)
values ('TE0001', 'v1', now() - interval '2 days', 3);
set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 1. Quem vê
-- ---------------------------------------------------------------------
select is(public.agentes_painel(), null, 'sem entrar: nulo');
select pg_temp.entrar('a0000000-0000-4000-8000-000000022903', 'sdr');
select is(public.agentes_painel(), null, 'SDR: nulo (a aba é de admin e gestor)');
select pg_temp.entrar('a0000000-0000-4000-8000-000000022904', 'embaixador');
select is(public.agentes_painel(), null, 'embaixador: nulo');
select pg_temp.entrar('a0000000-0000-4000-8000-000000022902', 'gestor');
select isnt(public.agentes_painel(), null, 'gestor vê');
select pg_temp.entrar('a0000000-0000-4000-8000-000000022901', 'admin');
create temp table p229 as select public.agentes_painel() as p;
select pg_temp.sair();
create function pg_temp.ag(p_agente text) returns jsonb language sql stable as $$
  select a from p229, jsonb_array_elements(p229.p -> 'agentes') a where a ->> 'agente' = p_agente
$$;

-- ---------------------------------------------------------------------
-- 2. Os seis, na ordem
-- ---------------------------------------------------------------------
select is((select array_agg(a ->> 'agente') from p229, jsonb_array_elements(p229.p -> 'agentes') a),
          array['corretor', 'funil', 'oportunidades', 'prospeccao', 'avaliadora', 'cientista'],
          'os seis agentes, na ordem da tela');
select ok((select (p ->> 'gerado_em') is not null from p229), 'diz quando foi montado');

-- ---------------------------------------------------------------------
-- 3. O Corretor
-- ---------------------------------------------------------------------
select is((pg_temp.ag('corretor') ->> 'agora')::int, 1, 'Corretor: uma tarefa agora (a do teste não conta)');
select is((pg_temp.ag('corretor') -> 'semana' ->> 'feitas')::int, 2,
          'semana: 2 respostas a clientes (o Colaborador, o teste e a de 9 dias não contam)');
select is((pg_temp.ag('corretor') -> 'semana' ->> 'erros')::int, 1, 'semana: 1 erro (o do teste não conta)');
select ok((pg_temp.ag('corretor') ->> 'ultimo_erro') is not null, 'o último erro tem a hora');
select is((pg_temp.ag('corretor') -> 'entregas' ->> 'respostas')::int, 2, 'entregas: 2 respostas a clientes');
select is((pg_temp.ag('prospeccao') -> 'entregas' ->> 'conselhos')::int, 1, 'entregas: 1 conselho de imóvel, da Prospecção');
select is((pg_temp.ag('corretor') -> 'acertos' ->> 'responderam')::int, 1,
          'acerto: a Maria respondeu (o Colaborador não conta)');
select is((pg_temp.ag('corretor') -> 'acertos' ->> 'visitas')::int, 0, 'acerto: nenhuma visita');
select is((pg_temp.ag('corretor') -> 'ultima' ->> 'tarefa'), 'responder', 'a última tarefa terminada');

-- ---------------------------------------------------------------------
-- 4. O que espera a equipe
-- ---------------------------------------------------------------------
select is((pg_temp.ag('corretor') -> 'esperando' ->> 'n')::int, 2,
          'Corretor: a pergunta aberta e o pedido de visita (a respondida e a do teste não; a nota é da Avaliadora)');
select is((select array_agg(i ->> 'tipo' order by o) from jsonb_array_elements(pg_temp.ag('corretor') -> 'esperando' -> 'itens')
             with ordinality x(i, o)),
          array['decisao', 'visita'], 'a pergunta primeiro, depois a visita');
select is((pg_temp.ag('corretor') -> 'esperando' -> 'itens' -> 0 ->> 'nome'), 'Maria', 'o primeiro nome do cliente');
select is((pg_temp.ag('corretor') -> 'esperando' -> 'itens' -> 0 ->> 'link'),
          '/conversas?cliente=' || pg_temp.id('maria'), 'o endereço abre a conversa');
select is((select i ->> 'link' from jsonb_array_elements(pg_temp.ag('avaliadora') -> 'esperando' -> 'itens') i
            where i ->> 'tipo' = 'nota_resposta'), '/ia?aba=caderno',
          'a nota da resposta do aviso espera pela Avaliadora e abre o Caderno');
select is((pg_temp.ag('funil') -> 'esperando' -> 'itens' -> 0 ->> 'tipo'), 'etapa', 'Funil: a etapa sugerida');
select is((pg_temp.ag('funil') -> 'esperando' -> 'itens' -> 0 ->> 'nome'), 'João', 'com o nome do cliente');
select is((select i ->> 'detalhe' from jsonb_array_elements(pg_temp.ag('avaliadora') -> 'esperando' -> 'itens') i
            where i ->> 'tipo' = 'licao'), '1',
          'Avaliadora: 1 lição para guardar (a descartada não)');
select is((pg_temp.ag('oportunidades') -> 'esperando' -> 'itens' -> 0 ->> 'detalhe'), '3',
          'Oportunidades: 3 abertas para decidir');
select is((pg_temp.ag('oportunidades') -> 'esperando' -> 'itens' -> 0 ->> 'link'), '/anuncios/oportunidades',
          'que abrem a aba das Oportunidades');
select is((select array_agg(i ->> 'tipo' order by i ->> 'tipo') from jsonb_array_elements(pg_temp.ag('prospeccao') -> 'esperando' -> 'itens') i),
          array['combina', 'construtoras'], 'Prospecção: quem combina e o terreno sem ficha (o com ficha não)');
select is((select i ->> 'nome' from jsonb_array_elements(pg_temp.ag('prospeccao') -> 'esperando' -> 'itens') i where i ->> 'tipo' = 'combina'),
          'PGT229GRA', 'com o código do anúncio');
select is((select i ->> 'link' from jsonb_array_elements(pg_temp.ag('prospeccao') -> 'esperando' -> 'itens') i where i ->> 'tipo' = 'combina'),
          '/anuncios/' || pg_temp.id('grande'), 'que abre a ficha do anúncio');
select is((pg_temp.ag('cientista') -> 'esperando' ->> 'n')::int, 0, 'o Cientista não deixa nada esperando');

-- No máximo 5 itens, com o total.
select pg_temp.conversa('extra' || g, 'Extra ' || g) from generate_series(1, 4) g;
set local session_replication_role = replica;
insert into public.visita_pedidos (conversation_id, situacao, criado_em)
select pg_temp.id('extra' || g), 'pendente', now() - g * interval '1 minute' from generate_series(1, 4) g;
set local session_replication_role = origin;
select pg_temp.entrar('a0000000-0000-4000-8000-000000022901', 'admin');
select is((select (a -> 'esperando' ->> 'n')::int from jsonb_array_elements(public.agentes_painel() -> 'agentes') a
            where a ->> 'agente' = 'corretor'), 6, 'o total conta todos (a pergunta, a visita e mais 4 visitas)');
select is((select jsonb_array_length(a -> 'esperando' -> 'itens') from jsonb_array_elements(public.agentes_painel() -> 'agentes') a
            where a ->> 'agente' = 'corretor'), 5, 'a lista mostra 5');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 5. Os outros agentes
-- ---------------------------------------------------------------------
select is((pg_temp.ag('funil') -> 'entregas' ->> 'quentes')::int, 1, 'Funil: 1 quente (o Colaborador não conta)');
select is((pg_temp.ag('funil') -> 'entregas' ->> 'frios')::int, 1, 'Funil: 1 frio');
select is((pg_temp.ag('funil') -> 'entregas' ->> 'lidas')::int, 1, 'Funil: 1 conversa lida');
select is((pg_temp.ag('funil') -> 'acertos' ->> 'esquentaram')::int, 1, 'Funil: 1 esquentou (esfriar não conta)');
select is((pg_temp.ag('oportunidades') -> 'entregas' ->> 'abertas')::int, 3, 'Oportunidades: 3 abertas');
select is((pg_temp.ag('oportunidades') -> 'entregas' ->> 'descartadas_ia')::int, 1, 'Oportunidades: 1 descartada pela IA');
select is((pg_temp.ag('oportunidades') -> 'acertos' ->> 'captados')::int, 1, 'Oportunidades: 1 captado');
select is((pg_temp.ag('prospeccao') -> 'entregas' ->> 'publicos')::int, 1, 'Prospecção: 1 público pronto');
select is((pg_temp.ag('prospeccao') -> 'entregas' ->> 'combinam')::int, 1, 'Prospecção: 1 pessoa combina');
select is((pg_temp.ag('prospeccao') -> 'entregas' ->> 'roteiros')::int, 2, 'Prospecção: 2 roteiros');
select is((pg_temp.ag('prospeccao') -> 'acertos' ->> 'fichas')::int, 1, 'Prospecção: 1 ficha criada');
select is((pg_temp.ag('avaliadora') -> 'entregas' ->> 'atendimentos')::int, 1, 'Avaliadora: 1 atendimento avaliado');
select is((pg_temp.ag('avaliadora') -> 'acertos' ->> 'licoes')::int, 1, 'Avaliadora: 1 lição (a descartada não)');
select is((pg_temp.ag('cientista') -> 'entregas' ->> 'coletas')::int, 1, 'Cientista: 1 coleta boa');
select is((pg_temp.ag('cientista') -> 'entregas' ->> 'novos')::int, 7, 'Cientista: 7 anúncios novos');
select is((pg_temp.ag('cientista') -> 'semana' ->> 'erros')::int, 1, 'Cientista: 1 coleta com erro');
select is((pg_temp.ag('cientista') -> 'acertos' ->> 'vantagens')::int, 3, 'Cientista: 3 vantagens achadas');

-- ---------------------------------------------------------------------
-- 6. Só leitura
-- ---------------------------------------------------------------------
select is((select provolatile from pg_proc where oid = 'public.agentes_painel()'::regprocedure), 's',
          'a função é stable: não grava nada');
select ok(not has_function_privilege('anon', 'public.agentes_painel()', 'execute'), 'anon não chama');

select * from finish();
rollback;
