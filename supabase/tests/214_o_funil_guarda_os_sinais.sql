-- =====================================================================
-- pgTAP — O Funil, parte 1 (migração 20261130180000, Imova)
--
-- Prova:
--   1. só a rotina escreve, só admin, gestor e SDR leem, e nenhum gatilho entra
--      no caminho das mensagens, das leituras ou dos negócios;
--   2. cada leitura de cliente é guardada uma vez, só com códigos, e o sinal
--      continua guardado quando a ficha é trocada e a saída é apagada;
--   3. a regra aprovada pelo dono, item por item;
--   4. cada mudança é anotada uma vez, na hora em que aconteceu, uma conversa
--      com problema não segura as outras, e os negócios não mudam.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 214 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(58);

insert into public.allowed_users (email, role, note) values
  ('g214@teste.local', 'gestor', 'pgTAP 214');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021401'::uuid, 'g214@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.papel(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-000000021401', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

-- Uma conversa de cliente por caso. A 1 e a 90 têm ficha; a 90 é da equipe.
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002140' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.organizations (id, name, phone_e164, source_id)
select x.id::uuid, x.nome, x.tel, (select id from public.sources where slug = 'captura_campo')
  from (values ('b0000000-0000-4000-8000-000000021401', 'Cliente 214', '+5584900214001'),
               ('b0000000-0000-4000-8000-000000021490', 'Equipe 214',  '+5584900214090')) x (id, nome, tel);
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999921400', '+55849002140' || lpad(n::text, 2, '0'),
       case n when 1 then 'b0000000-0000-4000-8000-000000021401'::uuid
              when 90 then 'b0000000-0000-4000-8000-000000021490'::uuid end, 'Fulano ' || n
  from generate_series(1, 50) n
union all
select pg_temp.c(90), 'whatsapp'::app.channel, '+5584999921400', '+5584900214090', 'b0000000-0000-4000-8000-000000021490', 'Colega';
insert into public.consultoria (organization_id, tipo) values ('b0000000-0000-4000-8000-000000021490', 'colaborador');

-- As mensagens de prova não passam pelas portas do WhatsApp.
set local session_replication_role = replica;
create function pg_temp.fala(n int, p_ha interval) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(n), 'in', 'text', 'segredo do cliente', 'received', 'system', now() - p_ha)
  returning id into v;
  update public.conversations set last_inbound_at = greatest(last_inbound_at, now() - p_ha) where id = pg_temp.c(n);
  return v;
end $$;
-- Uma leitura já guardada. Os sinais vêm como "tipo:forte tipo:fraco".
create sequence pg_temp.n_leitura;
create function pg_temp.lida(n int, p_ha interval, p_intencao text, p_sinais text default '') returns void
language plpgsql as $$
declare v bigint;
begin
  insert into public.funil_leituras (conversation_id, ai_run_id, lida_em, intencao)
  values (pg_temp.c(n), -nextval('pg_temp.n_leitura'), now() - p_ha, p_intencao) returning id into v;
  insert into public.funil_sinais (leitura_id, conversation_id, tipo, forte, em)
  select v, pg_temp.c(n), split_part(x, ':', 1), split_part(x, ':', 2) = 'forte', now() - p_ha
    from regexp_split_to_table(p_sinais, ' ') x where x <> '';
end $$;
create function pg_temp.t(n int, p_ha interval default '0') returns text language sql as
  $$ select coalesce((select f.temperatura || ' ' || trim_scale(f.pontos) from app.funil_calcular(pg_temp.c(n), now() - p_ha) f), 'nada') $$;
create function pg_temp.motivo(n int) returns text language sql as
  $$ select f.motivos[1] from app.funil_calcular(pg_temp.c(n)) f $$;

-- ---------------------------------------------------------------------
-- 1. Quem escreve, quem lê e o que não muda
-- ---------------------------------------------------------------------
select is(has_function_privilege('authenticated', 'app.funil_rodar()', 'execute'), false, 'a tela não roda o Funil');
select is(has_table_privilege('service_role', 'public.funil_sinais', 'insert'), false, 'nem o worker escreve nos sinais');
select is(has_table_privilege('authenticated', 'public.funil_clientes', 'update'), false, 'a tela não muda a temperatura do Funil');
select is((select count(*)::int from pg_class c
            where c.oid in ('public.funil_leituras'::regclass, 'public.funil_sinais'::regclass,
                            'public.funil_clientes'::regclass, 'public.funil_mudancas'::regclass)
              and c.relrowsecurity), 4, 'as quatro tabelas têm RLS');
select is((select count(*)::int from pg_trigger t join pg_proc p on p.oid = t.tgfoid where p.proname like 'funil\_%'), 0,
          'nenhum gatilho do Funil em tabela nenhuma');
select is((select count(*)::int from cron.job where jobname = 'funil_rodar'), 1, 'o relógio está ligado');

-- ---------------------------------------------------------------------
-- 2. Guardar as leituras
-- ---------------------------------------------------------------------
create temp table t_msg as select pg_temp.fala(1, '2 hours') as id;
insert into public.ai_runs (id, purpose, model, prompt_version, status, conversation_id, output, error, created_at)
overriding system value
select x.id, 'analisar_conversa', 'claude-haiku-5-5', x.pv, x.st, pg_temp.c(x.n), x.saida::jsonb,
       case when x.st = 'erro' then 'falhou' end, now() - x.ha
  from (values
    (990214001, 'leitura-do-cliente@v2', 'ok', 1, interval '3 hours',
     '{"intencao": "PERGUNTOU_PRECO", "resumo": "segredo", "sinais": [
        {"tipo": "perguntou_preco", "forca": "fraco", "messageId": "m1", "trecho": "segredo"},
        {"tipo": "perguntou_preco", "forca": "forte", "messageId": "m2", "trecho": "segredo"},
        {"tipo": "Tipo Inventado!", "forca": "forte", "messageId": "m2", "trecho": "segredo"}]}'),
    (990214002, 'leitura-do-cliente@v2', 'ok', 1, interval '1 hour',
     '{"intencao": "QUER_COMPRAR", "sinais": [{"tipo": "informou_bairro", "forca": "forte", "messageId": "m1"}]}'),
    (990214003, 'leitura-do-cliente@v2', 'ok', 90, interval '1 hour', '{"intencao": "QUER_COMPRAR", "sinais": []}'),
    (990214004, 'leitura-do-cliente@v2', 'ok', 1, interval '10 seconds', '{"intencao": "QUER_COMPRAR", "sinais": []}'),
    (990214005, 'leitura-do-cliente@v2', 'erro', 1, interval '1 hour', '{"intencao": "QUER_COMPRAR", "sinais": []}'),
    (990214006, 'atendente-imova@v11', 'ok', 1, interval '1 hour', '{"intencao": "QUER_COMPRAR", "sinais": []}')
  ) x (id, pv, st, n, ha, saida);
insert into public.ficha_da_conversa (conversation_id, sinais, ai_run_id)
select pg_temp.c(1), jsonb_build_array(jsonb_build_object('tipo', 'informou_bairro', 'forca', 'forte',
                                                          'message_id', t.id, 'trecho', 'segredo')), 990214002
  from t_msg t;

do $$ begin perform app.funil_guardar_leituras('-infinity'); end $$;
select results_eq(
  $$select l.ai_run_id, l.intencao from public.funil_leituras l
     where l.ai_run_id between 990214001 and 990214006 order by 1$$,
  $$values (990214001::bigint, 'PERGUNTOU_PRECO'::text), (990214002, 'QUER_COMPRAR')$$,
  'entram só as leituras de cliente que deram certo: nem a da equipe, nem a de segundos atrás, nem outro prompt');
select results_eq(
  $$select s.tipo, s.forte, s.message_id is null, s.em = l.lida_em
      from public.funil_sinais s join public.funil_leituras l on l.id = s.leitura_id where l.ai_run_id = 990214001$$,
  $$values ('perguntou_preco'::text, true, true, true)$$,
  'sinal repetido fica uma vez, o mais forte, na hora da leitura; tipo desconhecido não entra');
select results_eq(
  $$select s.tipo, s.message_id = t.id, s.em = now() - interval '2 hours'
      from public.funil_sinais s join public.funil_leituras l on l.id = s.leitura_id, t_msg t where l.ai_run_id = 990214002$$,
  $$values ('informou_bairro'::text, true, true)$$, 'o da última leitura leva a mensagem e a hora dela');
select is(app.funil_guardar_leituras('-infinity'), 0, 'rodar de novo não repete nada');
update public.ficha_da_conversa set sinais = '[]' where conversation_id = pg_temp.c(1);
update public.ai_runs set output = null where id between 990214001 and 990214006;
select is((select count(*)::int from public.funil_sinais where conversation_id = pg_temp.c(1)), 2,
          'com a ficha trocada e a saída apagada, os sinais continuam guardados');
select is((select count(*)::int from public.funil_sinais s where s::text like '%segredo%')
          + (select count(*)::int from public.funil_leituras l where l::text like '%segredo%'), 0,
          'nenhum texto do cliente é guardado');

-- ---------------------------------------------------------------------
-- 3. A regra
-- ---------------------------------------------------------------------
-- 3.1 Os pontos do que ele disse
select pg_temp.fala(2, '1 hour'), pg_temp.lida(2, '50 minutes', 'PERGUNTOU_PRECO', 'perguntou_preco:forte informou_bairro:fraco');
select is(pg_temp.t(2), 'frio 1.5', 'o sinal fraco vale metade');
select pg_temp.fala(3, '1 hour'), pg_temp.lida(3, '50 minutes', 'PERGUNTOU_PRECO', 'perguntou_preco:fraco'),
       pg_temp.lida(3, '40 minutes', 'PERGUNTOU_PRECO', 'perguntou_preco:forte');
select is(pg_temp.t(3), 'frio 1', 'o mesmo sinal conta uma vez só, pelo mais forte');
select pg_temp.fala(4, '1 hour'), pg_temp.lida(4, '50 minutes', 'AMBIGUO', 'perguntou_financiamento:forte tem_entrada_ou_credito:forte');
select is(pg_temp.t(4), 'frio 2', 'financiamento, entrada ou crédito contam uma vez só');
select pg_temp.fala(5, '1 hour'), pg_temp.lida(5, '50 minutes', 'AMBIGUO', 'informou_orcamento:forte informou_bairro:forte');
select is(pg_temp.t(5), 'morno 3', 'com 3 pontos é morno');
select pg_temp.lida(5, '40 minutes', 'AMBIGUO', 'informou_prazo:forte perguntou_preco:forte');
select is(pg_temp.t(5), 'quente 6', 'com 6 pontos é quente, e o que veio antes continua contando');
select pg_temp.lida(5, '30 minutes', 'AMBIGUO', 'objecao_preco:forte');
select is(pg_temp.t(5), 'morno 5', 'achou caro tira 1');
select pg_temp.lida(5, '20 minutes', 'AMBIGUO', 'sumiu_apos_preco:forte objecao_localizacao:forte vou_pensar:forte comparando_outros:fraco');
select is(pg_temp.t(5), 'frio 0.5', 'sumir depois do preço tira 2; local e vou pensar, 1 cada; comparando, fraco, meio');
select pg_temp.fala(6, '1 hour'), pg_temp.lida(6, '50 minutes', 'AMBIGUO',
  'urgencia:forte envolveu_decisor:forte informou_tipo_e_tamanho:forte respondeu_rapido:forte respostas_curtas:forte');
select is(pg_temp.t(6), 'morno 5', 'pressa e quem decide valem 2, tipo e tamanho 1; resposta rápida ou curta não conta');
select pg_temp.fala(7, '1 hour'), pg_temp.lida(7, '50 minutes', 'QUER_ALUGAR'), pg_temp.lida(7, '40 minutes', 'NEGOCIANDO');
select is(pg_temp.t(7), 'frio 2', 'querer comprar, alugar ou negociar vale 2, uma vez');

-- 3.2 Os pontos do que ele fez
select pg_temp.fala(8, '50 hours'), pg_temp.fala(8, '1 hour');
select is(pg_temp.t(8), 'frio 2', 'voltar a escrever em outro dia vale 2');
select count(pg_temp.fala(9, make_interval(secs => g))) from generate_series(1, 5) g;
select is(split_part(pg_temp.t(9), ' ', 2)::numeric
          - case when (now() at time zone 'America/Fortaleza')::date
                      <> ((now() - interval '5 seconds') at time zone 'America/Fortaleza')::date then 2 else 0 end,
          1::numeric, '5 mensagens valem 1');

-- 3.3 Quente na hora
select pg_temp.fala(10, '1 hour'), pg_temp.lida(10, '50 minutes', 'AMBIGUO', 'pediu_visita:forte');
select is(pg_temp.t(10), 'quente 0', 'pediu visita: quente na hora');
select pg_temp.fala(11, '1 hour'), pg_temp.lida(11, '50 minutes', 'PRONTO_PARA_FECHAR');
select is(pg_temp.t(11), 'quente 0', 'pronto para fechar: quente na hora');
select pg_temp.fala(12, '1 hour'), pg_temp.lida(12, '50 minutes', 'AMBIGUO', 'pediu_proposta:fraco');
select is(pg_temp.t(12), 'morno 3', 'pedido só insinuado vale 3 pontos');
select pg_temp.fala(13, '1 hour');
insert into public.visita_pedidos (conversation_id, situacao, criado_em) values (pg_temp.c(13), 'pendente', now() - interval '30 minutes');
select is(pg_temp.t(13) || ' ' || pg_temp.motivo(13), 'quente 0 pediu_visita', 'o pedido de visita no CRM: quente, com o motivo');
select is(pg_temp.t(13, '40 minutes'), 'frio 0', 'antes do pedido, ainda não era quente');
select pg_temp.fala(14, '1 hour');
insert into public.ia_decisoes (id, conversation_id, tipo, criado_em, anuncio_id, imovel_codigo, valor_anunciado, valor_proposto,
                                pergunta, resposta_da_ia, sugestoes, situacao)
  values (gen_random_uuid(), pg_temp.c(14), 'proposta', now() - interval '30 minutes', null, 'TE0004', 520000, 480000,
          'Faz por 480?', 'Vou verificar.', '[]'::jsonb, 'aberta');
select is(pg_temp.t(14), 'quente 0', 'a proposta no CRM: quente');
select pg_temp.fala(15, '1 hour');
insert into public.reunioes (organization_id, conversation_id, dono_id, titulo, inicio, fim, marcada_por, estado, criada_em)
  values ('b0000000-0000-4000-8000-000000021490', pg_temp.c(15), 'a0000000-0000-4000-8000-000000021401', 'Visita',
          now() + interval '1 day', now() + interval '25 hours', 'pessoa', 'cancelada', now() - interval '30 minutes');
select is(pg_temp.t(15), 'frio 0', 'visita cancelada não conta');
update public.reunioes set estado = 'marcada' where conversation_id = pg_temp.c(15);
select is(pg_temp.t(15), 'quente 0', 'visita marcada: quente');

-- 3.4 O tempo sem escrever
select pg_temp.fala(16, '40 days'), pg_temp.lida(16, '40 days', 'PEDIU_VISITA');
select is(pg_temp.t(16, '26 days'), 'quente 0', 'até 14 dias sem escrever, continua quente');
select is(pg_temp.t(16, '25 days'), 'morno 0', 'depois de 14 dias, o quente vira morno');
select is(pg_temp.t(16, '11 days'), 'frio 0', 'depois de 28 dias, vira frio');
select pg_temp.fala(17, '16 days'), pg_temp.lida(17, '16 days', 'QUER_COMPRAR', 'perguntou_preco:forte');
select is(pg_temp.t(17, '3 days') || ', ' || pg_temp.t(17), 'morno 3, frio 3', 'depois de 14 dias, o morno vira frio');
select pg_temp.fala(17, '1 minute');
select is(pg_temp.t(17), 'morno 5', 'voltou dentro de 28 dias: os pontos valem de novo');
select pg_temp.fala(16, '1 minute');
select is(pg_temp.t(16), 'frio 0', 'voltou depois de mais de 28 dias: um "oi" não devolve o quente');

-- 3.5 Sem interesse, fora do assunto, proprietário e a marca da equipe
select pg_temp.fala(18, '3 days'), pg_temp.lida(18, '3 days', 'PEDIU_VISITA', 'informou_orcamento:forte');
select pg_temp.lida(18, '2 days', 'SEM_INTERESSE', 'perguntou_preco:forte');
select is(pg_temp.t(18) || ' ' || pg_temp.motivo(18), 'frio 0 sem_interesse', 'sem interesse zera, com o que veio na mesma leitura');
select pg_temp.fala(18, '1 day'), pg_temp.lida(18, '1 day', 'QUER_COMPRAR', 'informou_bairro:forte');
select is(pg_temp.t(18), 'morno 3', 'o que vem depois volta a contar');
select pg_temp.lida(18, '1 hour', 'AMBIGUO', 'fechou_com_outro:forte');
select is(pg_temp.t(18), 'frio 0', 'fechou com outro zera');
select pg_temp.fala(19, '3 hours'), pg_temp.lida(19, '2 hours', 'QUER_COMPRAR', 'informou_orcamento:forte'),
       pg_temp.lida(19, '1 hour', 'FORA_ESCOPO');
select is(pg_temp.t(19) || ' ' || pg_temp.motivo(19), 'frio 4 fora_do_assunto', 'fora do assunto fica frio');
select pg_temp.lida(19, '30 minutes', 'PERGUNTOU_PRECO', 'perguntou_preco:forte');
select is(pg_temp.t(19), 'morno 5', 'de volta ao assunto, os pontos valem');
select pg_temp.lida(19, '20 minutes', 'CONFIRMOU_VISITA'), pg_temp.lida(19, '10 minutes', 'FORA_ESCOPO');
select is(split_part(pg_temp.t(19), ' ', 1), 'quente', 'um recado fora do assunto não esfria quem confirmou a visita');
select pg_temp.fala(20, '3 hours'), pg_temp.lida(20, '2 hours', 'QUER_VENDER_OU_ALUGAR_O_DELE', 'informou_orcamento:forte');
select is(pg_temp.t(20) || ' ' || pg_temp.motivo(20), 'fora 0 proprietario', 'proprietário fica fora');
select pg_temp.lida(20, '1 hour', 'QUER_COMPRAR');
select is(pg_temp.t(20), 'morno 4', 'se depois ele quer comprar, entra');
update public.organizations set temperature_override = 1, temperature_override_reason = 'Conheço o cliente'
 where id = 'b0000000-0000-4000-8000-000000021401';
select pg_temp.fala(1, '1 minute'), pg_temp.lida(1, '1 minute', 'PEDIU_VISITA');
select is(split_part(pg_temp.t(1), ' ', 1) || ' ' || pg_temp.motivo(1), 'frio marcado_pela_equipe', 'a marca da equipe vence');
select pg_temp.fala(90, '1 hour'), pg_temp.lida(90, '30 minutes', 'PEDIU_VISITA');
select is(pg_temp.t(90) || ' ' || pg_temp.t(50), 'nada nada', 'a conversa da equipe e a de quem não escreveu ficam de fora');

-- ---------------------------------------------------------------------
-- 4. As mudanças
-- ---------------------------------------------------------------------
insert into public.deals (organization_id, pipeline_id, stage_id, temperature)
select 'b0000000-0000-4000-8000-000000021401', s.pipeline_id, s.id, 'morno' from public.stages s order by s.id limit 1;
create temp table t_deals as select id, temperature, needs_attention, updated_at from public.deals;

delete from public.funil_clientes;
delete from public.funil_mudancas;
select pg_temp.fala(30, '20 days'), pg_temp.lida(30, '19 days', 'QUER_COMPRAR', 'perguntou_preco:forte'),
       pg_temp.lida(30, '18 days', 'PEDIU_VISITA');
select is((app.funil_rodar() ->> 'erros')::int, 0, 'a rodada passa sem erro');
select results_eq(
  $$select m.de, m.para, m.motivos[1], date_trunc('second', now() - m.em), m.origem
      from public.funil_mudancas m where m.conversation_id = pg_temp.c(30) order by m.em$$,
  $$values (null::text, 'frio'::text, null::text, interval '20 days', 'historico'::text),
           ('frio', 'morno', 'preco', interval '19 days', 'historico'),
           ('morno', 'quente', 'pediu_visita', interval '18 days', 'historico'),
           ('quente', 'morno', 'mais_de_14_dias_sem_escrever', interval '5 days 23:59:59', 'historico')$$,
  'a primeira vez refaz cada mudança na hora em que ela aconteceu');
create temp table t_antes as select count(*) as n from public.funil_mudancas;
select is((app.funil_rodar() ->> 'mudancas')::int, 0, 'a segunda rodada não muda nada');
select is((select count(*) from public.funil_mudancas), (select n from t_antes), 'nem repete mudança');

create temp table t_desde as select desde from public.funil_clientes where conversation_id = pg_temp.c(5);
select pg_temp.lida(5, '10 minutes', 'AMBIGUO', 'informou_tipo_e_tamanho:forte');
do $$ begin perform app.funil_rodar(); end $$;
select results_eq(
  $$select f.temperatura, f.pontos, f.desde = t.desde from public.funil_clientes f, t_desde t where f.conversation_id = pg_temp.c(5)$$,
  $$values ('frio'::text, 1.5::numeric, true)$$, 'só os pontos mudaram: atualiza os pontos e mantém desde quando');
select pg_temp.lida(2, '5 minutes', 'CONFIRMOU_VISITA');
do $$ begin perform app.funil_rodar(); end $$;
select results_eq(
  $$select m.de, m.para, m.motivos[1], m.origem from public.funil_mudancas m
     where m.conversation_id = pg_temp.c(2) order by m.id desc limit 1$$,
  $$values ('frio'::text, 'quente'::text, 'confirmou_visita'::text, 'funil'::text)$$,
  'a mudança nova é anotada, com o motivo');

-- A conversa 1 vira da equipe.
insert into public.consultoria (organization_id, tipo) values ('b0000000-0000-4000-8000-000000021401', 'colaborador');
do $$ begin perform app.funil_rodar(); end $$;
select is((select f.temperatura || ' ' || f.motivos[1] from public.funil_clientes f where f.conversation_id = pg_temp.c(1)),
          'fora nao_e_cliente', 'quem deixa de ser cliente sai do Funil');
select is((select count(*)::int from public.deals d join t_deals t using (id)
            where (d.temperature, d.needs_attention, d.updated_at) is distinct from (t.temperature, t.needs_attention, t.updated_at)),
          0, 'nenhum negócio mudou');

select pg_temp.papel('gestor');
select ok((select count(*) from public.funil_mudancas) > 0 and (select count(*) from public.funil_sinais) > 0,
          'a gestão lê as mudanças e os sinais');
select pg_temp.sair();
select pg_temp.papel('embaixador');
select is((select count(*)::int from public.funil_clientes) + (select count(*)::int from public.funil_sinais), 0,
          'quem não é da gestão não lê nada');
select pg_temp.sair();

-- Uma conversa com problema não segura as outras.
create or replace function app.funil_fatos(p_conversation_id uuid)
returns table (codigo text, em timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  if p_conversation_id = 'c0000000-0000-4000-8000-000000214003' then
    raise exception 'problema de teste';
  end if;
end $$;
select pg_temp.lida(3, '1 minute', 'QUER_COMPRAR', 'informou_orcamento:forte'),
       pg_temp.lida(6, '1 minute', 'QUER_COMPRAR', 'informou_orcamento:forte');
set local client_min_messages = error;
create temp table t_erro as select app.funil_rodar() as r;
set local client_min_messages = notice;
select is((select (r ->> 'erros')::int from t_erro) || ' '
          || (select f.temperatura from public.funil_clientes f where f.conversation_id = pg_temp.c(6)),
          '1 quente', 'uma conversa com problema não segura as outras');

select * from finish();
rollback;
