-- =====================================================================
-- pgTAP — O Funil não esquece o que o cliente contou (migração 20261201140000, Imova)
--
-- Prova:
--   1. na leitura do cliente, o campo que a leitura não devolve continua; o que
--      ela devolve troca, com a prova nova; o vazio não apaga; prova de outra
--      conversa não entra nem apaga;
--   2. o Corretor e a própria leitura recebem o perfil inteiro;
--   3. quem volta depois de mais de 28 dias sem escrever recomeça do zero (a
--      mensagem da equipe não conta), e quem volta antes continua;
--   4. a leitura de outro prompt grava como antes;
--   5. a recuperação traz a leitura mais recente de cada campo que sumiu, só de
--      leitura boa do cliente, nunca por cima do que a ficha tem, nunca de antes
--      da volta de 28 dias, sem mexer na data da ficha; e rodar de novo não traz
--      nada;
--   6. só o banco roda a recuperação.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 220 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(29);

-- Alguém ativo: conversa sem dono é recusada (RF-CON-04), e num banco novo não há ninguém.
insert into public.allowed_users (email, role, note) values ('h220.g@teste.local', 'gestor', 'pgTAP 220');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022001'::uuid, 'h220.g@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002200' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002200' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente ' || n, '+55849002200' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 8) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999922000', '+55849002200' || lpad(n::text, 2, '0'),
       pg_temp.o(n), 'Fulano ' || n
  from generate_series(1, 8) n;

-- Os dados de prova não passam pelas portas do CRM.
set local session_replication_role = replica;

create temp table t220(chave text primary key, id uuid);
create function pg_temp.m(p_chave text) returns uuid language sql stable as
  $$ select id from t220 where chave = p_chave $$;
-- Uma mensagem do cliente (ou da equipe), guardada pela chave.
create function pg_temp.fala(n int, p_chave text, p_ha interval, p_de text default 'in') returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(n), p_de::app.msg_direction, 'text', 'segredo do cliente',
          case when p_de = 'in' then 'received' else 'sent' end::app.msg_status,
          case when p_de = 'in' then 'system' else 'bot_ai' end, now() - p_ha)
  returning id into v;
  insert into t220 values (p_chave, v);
  return v;
end $$;
-- Um dado como a leitura devolve, já com o id da mensagem (o worker troca a etiqueta).
create function pg_temp.dado(p_campo text, p_valor text, p_chave text) returns jsonb language sql stable as
  $$ select jsonb_build_object('campo', p_campo, 'valor', p_valor, 'confianca', 0.9, 'messageId', pg_temp.m(p_chave)) $$;
-- A leitura como o worker a grava: o mesmo `app.ia_gravar_ficha`, lida até a mensagem dada.
create function pg_temp.ler(n int, p_ate text, p_dados jsonb, p_prompt text default 'leitura-do-cliente@v2')
returns jsonb language sql as $$
  select app.ia_gravar_ficha(pg_temp.c(n), jsonb_build_object(
    'resumo', 'Cliente procurando imóvel.', 'intencao', 'QUER_COMPRAR', 'scoreIntencao', 50,
    'motivo', 'Informou o que procura.', 'sentimento', 'neutro',
    'sinais', '[]'::jsonb, 'objecoes', '[]'::jsonb, 'alertas', '[]'::jsonb,
    'dadosExtraidos', p_dados,
    'compromissosNovos', '[]'::jsonb, 'compromissosCumpridos', '[]'::jsonb,
    'proximaAcao', jsonb_build_object('descricao', null, 'prazo', null),
    'confianca', 0.8, 'dadosInsuficientes', false), null, p_prompt, pg_temp.m(p_ate))
$$;
-- O perfil da ficha, como o Corretor o vê: só o que tem valor.
create function pg_temp.perfil(n int) returns text language sql stable as $$
  select coalesce((select string_agg(e.key || '=' || (e.value ->> 'valor'), ' | ' order by e.key)
                     from public.ficha_da_conversa f, jsonb_each(f.dados_extraidos) e
                    where f.conversation_id = pg_temp.c(n) and coalesce(e.value ->> 'valor', '') <> ''), '-')
$$;
create function pg_temp.prova(n int, p_campo text) returns uuid language sql stable as $$
  select (f.dados_extraidos -> p_campo ->> 'message_id')::uuid
    from public.ficha_da_conversa f where f.conversation_id = pg_temp.c(n)
$$;
-- Uma leitura guardada em ai_runs, com a etiqueta que o modelo devolveu.
create function pg_temp.guardada(n int, p_ha interval, p_dados jsonb, p_status text default 'ok',
                                 p_prompt text default 'leitura-do-cliente@v2') returns bigint language sql as $$
  insert into public.ai_runs (purpose, model, prompt_version, status, conversation_id, output, error, created_at)
  values ('summarize_deal', 'claude-haiku-5-5', p_prompt, p_status, pg_temp.c(n),
          jsonb_build_object('dadosExtraidos', p_dados), case when p_status <> 'ok' then 'teste' end, now() - p_ha)
  returning id
$$;
create function pg_temp.etiq(p_campo text, p_valor text, p_etiqueta text default 'm1') returns jsonb language sql immutable as
  $$ select jsonb_build_object('campo', p_campo, 'valor', p_valor, 'confianca', 0.8, 'messageId', p_etiqueta) $$;

-- =====================================================================
-- 1. A leitura soma ao que já se sabia
-- =====================================================================
select pg_temp.fala(1, 'a1', '3 hours');
select pg_temp.fala(1, 'a2', '2 hours');
select pg_temp.fala(1, 'a3', '1 hour');
select pg_temp.fala(2, 'b1', '1 hour');

select pg_temp.ler(1, 'a1', jsonb_build_array(pg_temp.dado('finalidade', 'comprar', 'a1'),
                                              pg_temp.dado('bairros', 'Ponta Negra', 'a1')));
select is(pg_temp.perfil(1), 'bairros=Ponta Negra | finalidade=comprar', 'a primeira leitura grava o que achou');

select pg_temp.ler(1, 'a2', jsonb_build_array(pg_temp.dado('quartos', '3', 'a2')));
select is(pg_temp.perfil(1), 'bairros=Ponta Negra | finalidade=comprar | quartos=3',
  'a leitura que só traz os quartos não apaga a finalidade nem o bairro');
select is(pg_temp.prova(1, 'bairros'), pg_temp.m('a1'), 'o bairro continua provado pela mensagem em que ele foi dito');

select pg_temp.ler(1, 'a3', jsonb_build_array(pg_temp.dado('bairros', 'Capim Macio', 'a3')));
select is(pg_temp.perfil(1), 'bairros=Capim Macio | finalidade=comprar | quartos=3',
  'o cliente mudou de bairro: o bairro troca e o resto fica');
select is(pg_temp.prova(1, 'bairros'), pg_temp.m('a3'), 'e a prova do bairro passa a ser a mensagem nova');

select pg_temp.ler(1, 'a3', jsonb_build_array(pg_temp.dado('quartos', '', 'a3'), pg_temp.dado('vagas', '', 'a3')));
select is(pg_temp.perfil(1), 'bairros=Capim Macio | finalidade=comprar | quartos=3',
  'o campo que volta vazio não apaga o que o cliente já contou');
select is((select f.dados_extraidos ? 'vagas' from public.ficha_da_conversa f where f.conversation_id = pg_temp.c(1)), true,
  'o vazio de um campo que ninguém sabia fica como antes (quem lê o perfil o ignora)');

select is((pg_temp.ler(1, 'a3', jsonb_build_array(pg_temp.dado('tipo_imovel', 'casa', 'b1'))) ->> 'evidencias_descartadas')::int, 1,
  'prova de outra conversa continua descartada');
select is(pg_temp.perfil(1), 'bairros=Capim Macio | finalidade=comprar | quartos=3',
  'e não entra nem apaga nada');
select is((select f.analises_incrementais from public.ficha_da_conversa f where f.conversation_id = pg_temp.c(1)), 5,
  'cada leitura conta como antes');

-- =====================================================================
-- 2. Quem recebe o perfil
-- =====================================================================
select is((select jsonb_array_length(public.ia_entrada_do_atendente(pg_temp.c(1)) -> 'cliente' -> 'perfil')), 3,
  'o Corretor recebe as três coisas que o cliente contou');
select is((select string_agg(x ->> 'campo' || '=' || (x ->> 'valor'), ' | ' order by x ->> 'campo')
             from jsonb_array_elements(app.ia_entrada_do_cliente(pg_temp.c(1)) -> 'perfil_anterior') x),
  'bairros=Capim Macio | finalidade=comprar | quartos=3',
  'e a leitura seguinte recebe o perfil inteiro como o anterior');

-- =====================================================================
-- 3. Mais de 28 dias sem escrever: recomeça
-- =====================================================================
select pg_temp.fala(3, 'c1', '40 days');
select pg_temp.fala(3, 'c-nossa', '20 days', 'out');
select pg_temp.fala(3, 'c2', '1 hour');
select pg_temp.fala(3, 'c3', '30 minutes');
select pg_temp.ler(3, 'c1', jsonb_build_array(pg_temp.dado('finalidade', 'alugar', 'c1'),
                                              pg_temp.dado('tipo_imovel', 'apartamento', 'c1')));
select pg_temp.ler(3, 'c-nossa', jsonb_build_array(pg_temp.dado('quartos', '2', 'c1')));
select is(pg_temp.perfil(3), 'finalidade=alugar | quartos=2 | tipo_imovel=apartamento',
  'antes da volta, a leitura soma como sempre (a mensagem da equipe não é volta do cliente)');
select pg_temp.ler(3, 'c2', jsonb_build_array(pg_temp.dado('tipo_imovel', 'casa', 'c2')));
select is(pg_temp.perfil(3), 'tipo_imovel=casa',
  'o cliente voltou depois de 40 dias: o perfil recomeça do que ele disse agora');
select pg_temp.ler(3, 'c3', jsonb_build_array(pg_temp.dado('finalidade', 'comprar', 'c3')));
select is(pg_temp.perfil(3), 'finalidade=comprar | tipo_imovel=casa',
  'e a leitura seguinte volta a somar');

select pg_temp.fala(4, 'd1', '20 days');
select pg_temp.fala(4, 'd2', '1 hour');
select pg_temp.ler(4, 'd1', jsonb_build_array(pg_temp.dado('finalidade', 'comprar', 'd1')));
select pg_temp.ler(4, 'd2', jsonb_build_array(pg_temp.dado('quartos', '2', 'd2')));
select is(pg_temp.perfil(4), 'finalidade=comprar | quartos=2', 'quem volta em 20 dias continua de onde parou');

-- =====================================================================
-- 4. Outro prompt grava como antes
-- =====================================================================
select pg_temp.fala(5, 'e1', '2 hours');
select pg_temp.fala(5, 'e2', '1 hour');
select pg_temp.ler(5, 'e1', jsonb_build_array(pg_temp.dado('finalidade', 'comprar', 'e1')), 'ficha-da-conversa@v1');
select pg_temp.ler(5, 'e2', jsonb_build_array(pg_temp.dado('quartos', '2', 'e2')), 'ficha-da-conversa@v1');
select is(pg_temp.perfil(5), 'quartos=2', 'a ficha de outro prompt continua sendo trocada inteira');

-- =====================================================================
-- 5. O que sumiu volta
-- =====================================================================
-- Cliente 6: a ficha de hoje só tem os quartos (a última leitura); as leituras
-- guardadas acharam mais.
select pg_temp.fala(6, 'f1', '3 hours');
select pg_temp.fala(6, 'f2', '2 hours');
select pg_temp.ler(6, 'f2', jsonb_build_array(pg_temp.dado('quartos', '3', 'f2')));
select pg_temp.guardada(6, '3 hours', jsonb_build_array(pg_temp.etiq('bairros', 'Ponta Negra'),
                                                       pg_temp.etiq('finalidade', 'comprar', 'm2'),
                                                       pg_temp.etiq('quartos', '2')));
create temp table t220_run as
  select pg_temp.guardada(6, '150 minutes', jsonb_build_array(pg_temp.etiq('bairros', 'Capim Macio', 'm3'))) as id;
select pg_temp.guardada(6, '135 minutes', jsonb_build_array(pg_temp.etiq('tipo_imovel', 'casa')), 'erro');
select pg_temp.guardada(6, '130 minutes', jsonb_build_array(pg_temp.etiq('vagas', '2')), 'ok', 'ficha-da-conversa@v1');
select pg_temp.guardada(6, '125 minutes', jsonb_build_array(pg_temp.etiq('decide_com', ' '),
                                                           pg_temp.etiq('valor_maximo', '500 mil', 'mensagem-x'),
                                                           jsonb_build_object('campo', 'prazo_mudanca', 'valor', 'logo')));
-- Cliente 7: voltou depois de 40 dias; a leitura de antes da volta não volta.
select pg_temp.fala(7, 'g1', '40 days');
select pg_temp.fala(7, 'g2', '1 hour');
select pg_temp.ler(7, 'g2', jsonb_build_array(pg_temp.dado('tipo_imovel', 'casa', 'g2')));
select pg_temp.guardada(7, '40 days', jsonb_build_array(pg_temp.etiq('finalidade', 'alugar')));
select pg_temp.guardada(7, '50 minutes', jsonb_build_array(pg_temp.etiq('bairros', 'Lagoa Nova')));
-- Cliente 5: ficha de outro prompt; a leitura guardada do cliente não entra nela.
select pg_temp.guardada(5, '30 minutes', jsonb_build_array(pg_temp.etiq('bairros', 'Tirol')));

-- Dentro do teste, `now()` é um instante só: a ficha ganha uma data de antes,
-- para que mexer nela apareça.
update public.ficha_da_conversa set updated_at = now() - interval '45 minutes'
 where conversation_id in (pg_temp.c(6), pg_temp.c(7));
create temp table t220_antes as
  select f.conversation_id, f.updated_at, f.analisada_em, f.resumo
    from public.ficha_da_conversa f where f.conversation_id in (pg_temp.c(6), pg_temp.c(7));

select cmp_ok(app.ficha_recuperar_perfil(), '>=', 2, 'a recuperação muda as fichas que perderam algo');
select is(pg_temp.perfil(6), 'bairros=Capim Macio | finalidade=comprar | quartos=3',
  'volta o bairro mais recente e a finalidade; os quartos da ficha, que são os da última leitura, ficam');
select is((select f.dados_extraidos -> 'bairros' from public.ficha_da_conversa f where f.conversation_id = pg_temp.c(6)),
  jsonb_build_object('valor', 'Capim Macio', 'confianca', 0.8, 'message_id', null, 'recuperado_de', (select id from t220_run)),
  'o recuperado diz de que leitura veio e fica sem a mensagem (a leitura guardada só tem a etiqueta)');
select is(pg_temp.prova(6, 'quartos'), pg_temp.m('f2'), 'o que já estava na ficha continua com a sua prova');
select ok(not exists (select 1 from public.ficha_da_conversa f
                       where f.conversation_id = pg_temp.c(6)
                         and f.dados_extraidos ?| array['tipo_imovel', 'vagas', 'decide_com', 'valor_maximo', 'prazo_mudanca']),
  'não volta o que veio de leitura com erro, de outro prompt, vazio ou sem etiqueta de mensagem');
select is(pg_temp.perfil(7), 'bairros=Lagoa Nova | tipo_imovel=casa',
  'quem voltou depois de 40 dias recupera só o que disse depois de voltar');
select is(pg_temp.perfil(5), 'quartos=2', 'a ficha de outro prompt fica como está');
select is((select count(*)::int from public.ficha_da_conversa f join t220_antes a using (conversation_id)
            where f.updated_at = a.updated_at and f.analisada_em = a.analisada_em and f.resumo = a.resumo), 2,
  'a recuperação não mexe na data nem no resto da ficha');
select is(app.ficha_recuperar_perfil(), 0, 'rodar de novo não traz nada');

-- Depois da recuperação, a leitura nova soma ao recuperado.
select pg_temp.fala(6, 'f3', '10 minutes');
select pg_temp.ler(6, 'f3', jsonb_build_array(pg_temp.dado('prazo_mudanca', 'até março', 'f3')));
select is(pg_temp.perfil(6), 'bairros=Capim Macio | finalidade=comprar | prazo_mudanca=até março | quartos=3',
  'a leitura seguinte soma ao que voltou');

-- =====================================================================
-- 6. Quem pode rodar
-- =====================================================================
select ok(not has_function_privilege('service_role', 'app.ficha_recuperar_perfil()', 'execute')
          and not has_function_privilege('authenticated', 'app.ficha_recuperar_perfil()', 'execute'),
  'a recuperação só roda pelo banco');
select ok(has_function_privilege('service_role', 'public.ia_gravar_ficha(uuid, jsonb, bigint, text, uuid)', 'execute'),
  'o worker continua gravando a leitura');

select * from finish();
rollback;
