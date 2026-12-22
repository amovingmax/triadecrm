-- =====================================================================
-- pgTAP — A Avaliadora devolve ao Corretor o que deu certo
-- (migração 20261201200000, Imova)
--
-- Prova:
--   1. o relógio: só quem esquentou, há 12 horas ou mais e no máximo 35 dias;
--      esfriar não conta; sem mensagem nossa com conteúdo nas 48 horas antes,
--      o filtro de graça anota e não chama a IA (e entra no diário); o resto
--      vai à fila uma vez; o que ficou na fila volta até três vezes e vira erro;
--   2. a porta do worker: o motivo do Funil, as mensagens (12 antes, 6 depois
--      em 12 horas, sem as apagadas, sem a assinatura, com o nome de quem da
--      Imova escreveu), o caderno ativo e as lições que esperam a gestão;
--   3. a gravação: só "sim" com a mensagem nossa e a reação do cliente
--      conferidas vira lição; "não", "incerto", "já faz", "contraria", a trava
--      e o erro não viram; a mesma lição de outro cliente soma ao cartão (e o
--      mesmo cliente não conta duas vezes); uma vez por acerto;
--   4. a tela: só a gestão vê; o cartão traz quem disse, quando e de quantos
--      clientes; Guardar põe a lição na nota das lições (nasce, ganha a letra
--      seguinte, e a cheia ganha continuação), passa pela trava e o Corretor
--      passa a ler; Agora não; as respostas dos avisos continuam iguais;
--   5. o diário, as permissões e o relógio do cron.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 223 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(94);

insert into public.allowed_users (email, role, note) values
  ('a223@teste.local', 'admin', 'pgTAP 223'),
  ('g223@teste.local', 'gestor', 'pgTAP 223'),
  ('e223@teste.local', 'embaixador', 'pgTAP 223');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022301'::uuid, 'a223@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000022302'::uuid, 'g223@teste.local', '{"full_name":"Janio Gestor"}'),
  ('a0000000-0000-4000-8000-000000022303'::uuid, 'e223@teste.local', '{"full_name":"Eva Embaixadora"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022301'::uuid $$;
create function pg_temp.janio() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022302'::uuid $$;
create function pg_temp.eva() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022303'::uuid $$;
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

create temp table t223(chave text primary key, valor uuid);
grant select on t223 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t223 where chave = p_chave
$$;

-- O banco local é dono do teste: o Funil, as sugeridas e as lições começam vazios.
delete from public.funil_mudancas;
delete from public.ia_notas_sugeridas;
update public.ia_caderno set ativo = false where papel = 'licoes';

-- Uma nota comum, que a Avaliadora lê (num banco novo o caderno está vazio), uma ficha de
-- imóvel (pelo papel) e uma antiga (pelo nome), que ela não lê.
insert into public.ia_caderno (texto, origem, papel) values
  ('O escritório fica em Natal e atende de segunda a sexta (nota do pgTAP 223).', 'tela', null),
  ('FICHA 9223. TERRENO DE TESTE: é o terreno do pgTAP 223.', 'tela', 'ficha'),
  ('FICHA 9224. CASA DE TESTE: é a casa do pgTAP 223.', 'tela', null);

-- A hora da rodada: 02/12 às 6h30 em Natal.
create function pg_temp.agora() returns timestamptz language sql immutable as $$
  select '2026-12-02 06:30:00-03'::timestamptz
$$;

create function pg_temp.conversa(p_chave text, p_tel text) returns void language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_conv uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, 'Cliente ' || p_chave, p_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999922300', p_tel, 'Cliente ' || p_chave, v_org, pg_temp.ana(),
          'aguardando_nos', now())
  returning id into v_conv;
  insert into t223 values ('conversa_' || p_chave, v_conv), ('org_' || p_chave, v_org);
end $$;

-- Uma mensagem, sem passar pela porteira do envio (só para montar o cenário).
create function pg_temp.msg(p_chave text, p_de text, p_texto text, p_em timestamptz,
                            p_por uuid default null, p_nome text default null)
returns uuid language plpgsql as $$
declare v uuid;
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, sent_by, origin,
                               wa_message_id, created_at, sent_at)
  values (pg_temp.id('conversa_' || p_chave),
          case when p_de = 'cliente' then 'in' else 'out' end::app.msg_direction,
          'text'::app.msg_type,
          case when p_de = 'cliente' then 'received' else 'sent' end::app.msg_status,
          p_texto,
          case p_de when 'cliente' then 'system' when 'ia' then 'bot_ai' when 'equipe' then 'human' else 'bot_fixed' end,
          p_por, 'crm', 'wamid.PGTAP223.' || gen_random_uuid(), p_em, p_em)
  returning id into v;
  set local session_replication_role = origin;
  if p_nome is not null then
    insert into t223 values (p_nome, v);
  end if;
  return v;
end $$;

-- O Funil esquentou (ou esfriou) o cliente.
create function pg_temp.mudou(p_chave text, p_de text, p_para text, p_em timestamptz, p_motivos text[])
returns bigint language sql as $$
  insert into public.funil_mudancas (conversation_id, de, para, pontos, motivos, em, origem)
  values (pg_temp.id('conversa_' || p_chave), p_de, p_para, 5, p_motivos, p_em, 'funil')
  returning id
$$;

create function pg_temp.acerto(p_chave text) returns uuid language sql stable as $$
  select a.id from public.ia_acertos a where a.conversation_id = pg_temp.id('conversa_' || p_chave)
  order by a.esquentou_em desc limit 1
$$;
create function pg_temp.situacao(p_chave text) returns text language sql stable as $$
  select a.situacao from public.ia_acertos a where a.id = pg_temp.acerto(p_chave)
$$;
create function pg_temp.na_fila(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.ingest_dedup d
   where d.queue = 'ai_jobs' and d.idempotency_key like 'aprender_acerto:' || pg_temp.acerto(p_chave) || ':%'
$$;

-- ---------------------------------------------------------------------
-- Os cenários (o Funil esquentou o cliente em 01/12)
-- ---------------------------------------------------------------------
-- O Janio explicou e perguntou; o cliente contou o que procura.
select pg_temp.conversa('janio', '+5584988822301');
select pg_temp.msg('janio', 'ia', E'*Imova:*\nO terreno tem escritura pública e fica na esquina da avenida.', '2026-12-01 09:30-03');
select pg_temp.msg('janio', 'cliente', 'Quero o terreno, mas só a parte da esquina', '2026-12-01 09:40-03');
select pg_temp.msg('janio', 'equipe', E'*Janio:*\nEsse terreno só é vendido inteiro. O interesse seria só nessa região?',
                   '2026-12-01 09:50-03', pg_temp.janio(), 'dito_janio');
select pg_temp.msg('janio', 'cliente', 'Sim, só aqui. Queria ficar como opção', '2026-12-01 09:55-03', null, 'reacao_janio');
select pg_temp.mudou('janio', 'morno', 'quente', '2026-12-01 10:00-03', array['orcamento', 'voltou_em_outro_dia']);
select pg_temp.msg('janio', 'cliente', 'Obrigado pela atenção', '2026-12-01 10:30-03');
select pg_temp.msg('janio', 'cliente', 'Mensagem do dia seguinte', '2026-12-01 23:00-03');
select pg_temp.msg('janio', 'cliente', 'Mensagem apagada', '2026-12-01 09:56-03', null, 'apagada');
update public.messages set apagada_em = now() where id = pg_temp.id('apagada');

-- A IA respondeu; o cliente mandou o que ela pediu.
select pg_temp.conversa('ia', '+5584988822302');
select pg_temp.msg('ia', 'cliente', 'Vi uma placa de vocês na esquina', '2026-12-01 08:00-03');
select pg_temp.msg('ia', 'ia', E'*Imova:*\nSe puder, me manda uma foto da placa que eu localizo o anúncio certinho.',
                   '2026-12-01 08:01-03', null, 'dito_ia');
select pg_temp.msg('ia', 'cliente', 'Mando sim, olha aqui a placa', '2026-12-01 08:20-03', null, 'reacao_ia');
select pg_temp.msg('ia', 'ia', E'*Imova:*\nObrigado, já localizei o anúncio pela placa.', '2026-12-01 08:21-03', null, 'ia_depois');
select pg_temp.mudou('ia', 'frio', 'morno', '2026-12-01 08:25-03', array['preco']);

-- Outro cliente, a mesma lição do Janio.
select pg_temp.conversa('outro', '+5584988822303');
select pg_temp.msg('outro', 'equipe', E'*Rafael:*\nEsse imóvel não é vendido separado. Que região você procura?',
                   '2026-12-01 11:00-03', null, 'dito_outro');
select pg_temp.msg('outro', 'cliente', 'Procuro em Ponta Negra, até um valor parecido', '2026-12-01 11:10-03', null, 'reacao_outro');
select pg_temp.mudou('outro', 'frio', 'morno', '2026-12-01 11:15-03', array['bairro']);

-- O mesmo cliente do Janio já tinha esquentado antes (frio → morno às 9h45, depois da IA).
select pg_temp.mudou('janio', 'frio', 'morno', '2026-12-01 09:45-03', array['tipo_e_tamanho']);

-- Esquentou sozinho: nenhuma mensagem nossa.
select pg_temp.conversa('sozinho', '+5584988822304');
select pg_temp.msg('sozinho', 'cliente', 'Qual o preço? Quero visitar', '2026-12-01 07:00-03');
select pg_temp.mudou('sozinho', 'frio', 'quente', '2026-12-01 07:05-03', array['pediu_visita']);

-- Só um "Boa tarde!" nosso antes.
select pg_temp.conversa('saudacao', '+5584988822305');
select pg_temp.msg('saudacao', 'equipe', E'*Rafael:*\nBoa tarde!', '2026-12-01 12:00-03', pg_temp.janio());
select pg_temp.msg('saudacao', 'cliente', 'Preço do terreno', '2026-12-01 13:00-03');
select pg_temp.mudou('saudacao', 'frio', 'morno', '2026-12-01 13:05-03', array['preco']);

-- A nossa última mensagem foi 49 horas antes.
select pg_temp.conversa('velha', '+5584988822306');
select pg_temp.msg('velha', 'ia', E'*Imova:*\nO terreno tem novecentos metros e escritura pública.', '2026-11-29 08:00-03');
select pg_temp.msg('velha', 'cliente', 'Tem algum retorno?', '2026-12-01 08:50-03');
select pg_temp.mudou('velha', 'frio', 'morno', '2026-12-01 09:00-03', array['voltou_em_outro_dia']);

-- Mensagem automática não é fala nossa.
select pg_temp.conversa('automatica', '+5584988822307');
select pg_temp.msg('automatica', 'automatica', 'Olá! Recebemos sua mensagem e já vamos responder com atenção.', '2026-12-01 10:00-03');
select pg_temp.mudou('automatica', 'frio', 'morno', '2026-12-01 10:05-03', array['preco']);

-- Esquentou há menos de 12 horas, há mais de 35 dias, e um que esfriou.
select pg_temp.conversa('recente', '+5584988822308');
select pg_temp.msg('recente', 'ia', E'*Imova:*\nO terreno tem escritura pública e fica perto da praia.', '2026-12-02 00:00-03');
select pg_temp.mudou('recente', 'frio', 'morno', '2026-12-02 00:30-03', array['preco']);
select pg_temp.conversa('antiga', '+5584988822309');
select pg_temp.msg('antiga', 'ia', E'*Imova:*\nO terreno tem escritura pública e fica perto da praia.', '2026-10-20 08:00-03');
select pg_temp.mudou('antiga', 'frio', 'morno', '2026-10-20 09:00-03', array['preco']);
select pg_temp.conversa('esfriou', '+5584988822310');
select pg_temp.msg('esfriou', 'ia', E'*Imova:*\nO terreno tem escritura pública e fica perto da praia.', '2026-12-01 08:00-03');
select pg_temp.mudou('esfriou', 'quente', 'morno', '2026-12-01 09:00-03', array['preco']);

-- ---------------------------------------------------------------------
-- 1. O relógio
-- ---------------------------------------------------------------------
select is(app.ia_acertos_enfileirar(pg_temp.agora()), 4,
          'à fila vão os quatro que esquentaram depois de uma mensagem nossa (Janio duas vezes, IA, outro)');
select is(pg_temp.situacao('sozinho'), 'sem_resposta_nossa', 'esquentou sem mensagem nossa: filtro de graça');
select is(pg_temp.situacao('saudacao'), 'sem_resposta_nossa', 'só "Boa tarde!" não é mensagem com conteúdo');
select is(pg_temp.situacao('velha'), 'sem_resposta_nossa', 'a mensagem nossa de 49 horas antes não conta');
select is(pg_temp.situacao('automatica'), 'sem_resposta_nossa', 'mensagem automática não é fala nossa');
select is(pg_temp.na_fila('sozinho'), 0::bigint, 'o filtro de graça não vai à fila');
select is((select count(*) from public.ia_acertos a where a.conversation_id in (pg_temp.id('conversa_recente'),
             pg_temp.id('conversa_antiga'), pg_temp.id('conversa_esfriou'))), 0::bigint,
          'menos de 12 horas, mais de 35 dias e esfriar ficam de fora');
select is(pg_temp.situacao('ia'), 'na_fila', 'a IA falou antes: na fila');
select is(pg_temp.na_fila('ia'), 1::bigint, 'uma chave na fila da IA');
select is((select q.message ->> 'purpose' from pgmq.q_ai_jobs q
            where q.message ->> 'acerto_id' = pg_temp.acerto('ia')::text),
          'aprender_acerto', 'o trabalho é aprender_acerto');
select is((select (q.message ->> 'conversation_id')::uuid from pgmq.q_ai_jobs q
            where q.message ->> 'acerto_id' = pg_temp.acerto('ia')::text),
          pg_temp.id('conversa_ia'), 'com a conversa, para o diário');
select is((select count(*) from public.agentes_diario d
            where d.agente = 'avaliadora' and d.tarefa = 'aprender_acerto' and d.origem = 'banco'
              and d.motivo = 'sem_resposta_nossa' and d.situacao = 'feito'), 4::bigint,
          'os quatro do filtro de graça entram no diário da Avaliadora');
select is(app.ia_acertos_enfileirar(pg_temp.agora()), 0, 'rodar de novo não repete nada');
select is((select count(*) from public.ia_acertos), 8::bigint, 'oito acertos olhados, um por mudança');

-- ---------------------------------------------------------------------
-- 2. A porta do worker
-- ---------------------------------------------------------------------
select is(public.ia_acerto_entrada(gen_random_uuid()) -> 'existe', 'false'::jsonb, 'acerto que não existe');
create temp table t_entrada as
  select public.ia_acerto_entrada(a.id) as e from public.ia_acertos a
   where a.conversation_id = pg_temp.id('conversa_janio') and a.para = 'quente';
select is((select e ->> 'quando' from t_entrada), '01/12 10:00', 'quando esquentou, na hora de Natal');
select is((select e -> 'motivos' from t_entrada), '["informou o orçamento", "escreveu em mais de um dia"]'::jsonb,
          'o motivo do Funil, em palavras e na ordem');
select is((select jsonb_array_length(e -> 'mensagens') from t_entrada), 5,
          'as quatro até esquentar e a das 12 horas seguintes (sem a apagada e sem a de depois do prazo)');
select is((select m -> 'texto' from t_entrada, jsonb_array_elements(e -> 'mensagens') m where m ->> 'id' = pg_temp.id('dito_janio')::text),
          to_jsonb('Esse terreno só é vendido inteiro. O interesse seria só nessa região?'::text), 'a mensagem sem a assinatura');
select is((select m ->> 'nome' from t_entrada, jsonb_array_elements(e -> 'mensagens') m where m ->> 'id' = pg_temp.id('dito_janio')::text),
          'Janio', 'com o primeiro nome de quem escreveu');
select is((select m ->> 'de' from t_entrada, jsonb_array_elements(e -> 'mensagens') m where m ->> 'id' = pg_temp.id('dito_janio')::text),
          'equipe', 'de quem é: equipe');
select is((select count(*) from t_entrada, jsonb_array_elements(e -> 'mensagens') m where (m ->> 'depois')::boolean), 1::bigint,
          'uma depois de esquentar');
select is((select count(*) from t_entrada, jsonb_array_elements(e -> 'mensagens') m where m ? 'nome' and m ->> 'nome' is not null and m ->> 'de' <> 'equipe'), 0::bigint,
          'só a mensagem da equipe tem nome');
select ok((select jsonb_array_length(e -> 'caderno') from t_entrada) =
            (select count(*)::int from public.ia_caderno where ativo and papel is distinct from 'ficha' and texto !~ '^FICHA [0-9]')
          and (select jsonb_array_length(e -> 'caderno') from t_entrada) > 0,
          'o caderno ativo vai inteiro...');
select is((select count(*) from t_entrada, jsonb_array_elements(e -> 'caderno') k where k ->> 'texto' like 'FICHA 922%'), 0::bigint,
          '... menos as fichas dos imóveis');
select is((select e -> 'abertas' from t_entrada), '[]'::jsonb, 'nenhuma lição esperando ainda');
-- Mais de 12 mensagens antes: vão só as 12 últimas.
select pg_temp.msg('ia', 'cliente', 'antes ' || g, '2026-12-01 07:00-03'::timestamptz + make_interval(mins => g))
  from generate_series(1, 14) g;
select is((select count(*) from jsonb_array_elements(public.ia_acerto_entrada(pg_temp.acerto('ia')) -> 'mensagens') m
            where not (m ->> 'depois')::boolean), 12::bigint, 'no máximo 12 mensagens antes');

-- ---------------------------------------------------------------------
-- 3. A gravação
-- ---------------------------------------------------------------------
create function pg_temp.janio_quente() returns uuid language sql stable as $$
  select a.id from public.ia_acertos a where a.conversation_id = pg_temp.id('conversa_janio') and a.para = 'quente'
$$;
create function pg_temp.janio_morno() returns uuid language sql stable as $$
  select a.id from public.ia_acertos a where a.conversation_id = pg_temp.id('conversa_janio') and a.para = 'morno'
$$;

select is(public.ia_acerto_gravar(pg_temp.janio_quente(), 'talvez') ->> 'motivo', 'ajudou_invalido', 'resposta fora da lista');
-- "sim" com a mensagem de outra conversa: não há prova.
select is(public.ia_acerto_gravar(pg_temp.acerto('outro'), 'sim', 'porque sim', pg_temp.id('dito_janio'), pg_temp.id('reacao_outro'),
                                  false, false, 'Quando o imóvel não serve, pergunte o que o cliente procura.') ->> 'situacao',
          'incerto', 'mensagem de outra conversa não prova');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('outro');
select is(public.ia_acerto_gravar(pg_temp.acerto('outro'), 'sim', null, pg_temp.id('reacao_outro'), pg_temp.id('reacao_outro'),
                                  false, false, 'Quando o imóvel não serve, pergunte o que o cliente procura.') ->> 'situacao',
          'incerto', 'mensagem do cliente não é fala nossa');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('outro');
select is(public.ia_acerto_gravar(pg_temp.janio_morno(), 'sim', null, pg_temp.id('dito_janio'), pg_temp.id('reacao_janio'),
                                  false, false, 'Quando o imóvel não serve, pergunte o que o cliente procura.') ->> 'situacao',
          'incerto', 'a fala nossa depois de o cliente esquentar não prova (ele esquentou às 9h45)');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.janio_morno();
select is(public.ia_acerto_gravar(pg_temp.acerto('ia'), 'sim', null, pg_temp.id('dito_ia'), pg_temp.id('ia_depois'),
                                  false, false, 'Peça a foto da placa.') ->> 'situacao',
          'incerto', 'a reação tem de ser do cliente');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('ia');

select is(public.ia_acerto_gravar(pg_temp.acerto('ia'), 'sim', 'A IA pediu a foto e ele mandou.', pg_temp.id('dito_ia'),
                                  pg_temp.id('reacao_ia'), true, false, 'Peça a foto da placa.') ->> 'situacao',
          'ja_faz', 'a IA já faz isso: não vira lição');
select is((select count(*) from public.ia_notas_sugeridas), 0::bigint, 'nada sugerido até aqui');
select is((select quem from public.ia_acertos where id = pg_temp.acerto('ia')), 'ia', 'quem disse: a IA');
select is((select dito_message_id from public.ia_acertos where id = pg_temp.acerto('ia')), pg_temp.id('dito_ia'),
          'a mensagem que ajudou fica anotada');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('ia');
select is(public.ia_acerto_gravar(pg_temp.acerto('ia'), 'sim', null, pg_temp.id('dito_ia'), pg_temp.id('reacao_ia'),
                                  false, true, 'Pergunte de novo depois do preço.') ->> 'situacao',
          'contraria', 'vai contra uma regra: não vira lição');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('ia');
select is(public.ia_acerto_gravar(pg_temp.acerto('ia'), 'sim', null, pg_temp.id('dito_ia'), pg_temp.id('reacao_ia'),
                                  false, false, 'Peça a foto e ligue para 84 99999 1234 se precisar.') ->> 'situacao',
          'segurada', 'lição com número de telefone: a trava segura');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('ia');
select is(public.ia_acerto_gravar(pg_temp.acerto('ia'), 'nao', 'Ele já tinha mandado antes.') ->> 'situacao',
          'nao_ajudou', '"não": não ajudou');

select is(public.ia_acerto_gravar(pg_temp.janio_quente(), 'sim', 'Explicou e perguntou o que procura; ele contou.',
                                  pg_temp.id('dito_janio'), pg_temp.id('reacao_janio'), false, false,
                                  'Quando o imóvel não puder ser vendido do jeito que o cliente quer, diga com clareza e pergunte o que ele procura.',
                                  null, null, 'licao-do-acerto@1') ->> 'situacao',
          'sugerida', 'um "sim" de verdade, novo: lição sugerida');
create temp table t_nota as select s.* from public.ia_notas_sugeridas s where s.acerto_id = pg_temp.janio_quente();
grant select on t_nota to authenticated;
select is((select origem from t_nota), 'acerto', 'a sugestão é de um acerto');
select is((select pergunta from t_nota), 'Esse terreno só é vendido inteiro. O interesse seria só nessa região?',
          'o que foi dito, sem a assinatura');
select is((select resposta from t_nota), 'Sim, só aqui. Queria ficar como opção', 'como o cliente reagiu');
select is((select quem_disse from t_nota), 'Janio', 'quem disse: o primeiro nome');
select is((select dito_em from t_nota), '2026-12-01 09:50-03'::timestamptz, 'quando foi dito');
select is((select conversas from t_nota), array[pg_temp.id('conversa_janio')], 'um cliente');
select is((select nota_id from public.ia_acertos where id = pg_temp.janio_quente()), (select id from t_nota),
          'o acerto aponta para a sugestão');
select is(public.ia_acerto_gravar(pg_temp.janio_quente(), 'sim') ->> 'motivo', 'ja_avaliado', 'uma vez por acerto');

-- O outro cliente: a mesma lição soma ao cartão.
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('outro');
select is(public.ia_acerto_gravar(pg_temp.acerto('outro'), 'sim', null, pg_temp.id('dito_outro'), pg_temp.id('reacao_outro'),
                                  false, false, 'Quando o imóvel não serve, pergunte o que o cliente procura.',
                                  (select id from t_nota)) ->> 'situacao',
          'somada', 'a mesma lição de outro cliente soma');
select is((select cardinality(conversas) from public.ia_notas_sugeridas where id = (select id from t_nota)), 2,
          'o cartão passa a dois clientes');
-- Igual a uma que espera e "já faz" ao mesmo tempo: soma (a que espera ainda não vale).
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('outro');
select is(public.ia_acerto_gravar(pg_temp.acerto('outro'), 'sim', null, pg_temp.id('dito_outro'), pg_temp.id('reacao_outro'),
                                  true, false, 'Quando o imóvel não serve, pergunte o que o cliente procura.',
                                  (select id from t_nota)) ->> 'situacao',
          'somada', 'igual a uma que espera, mesmo com "já faz": soma');
select is(public.ia_acerto_gravar(pg_temp.acerto('outro'), 'sim') ->> 'motivo', 'ja_avaliado', '(e uma vez só)');
select is((select count(*) from public.ia_notas_sugeridas), 1::bigint, 'sem cartão repetido');
-- O mesmo cliente de novo não conta duas vezes.
select is(public.ia_acerto_gravar(pg_temp.janio_morno(), 'sim', null, pg_temp.id('dito_janio'), pg_temp.id('reacao_janio'),
                                  false, false, 'x', (select id from t_nota)) ->> 'situacao',
          'incerto', '(a fala de depois de esquentar continua sem provar)');
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null, esquentou_em = '2026-12-01 10:00-03'
 where id = pg_temp.janio_morno();
select is(public.ia_acerto_gravar(pg_temp.janio_morno(), 'sim', null, pg_temp.id('dito_janio'), pg_temp.id('reacao_janio'),
                                  false, false, 'x', (select id from t_nota)) ->> 'situacao',
          'somada', 'o mesmo cliente soma de novo...');
select is((select cardinality(conversas) from public.ia_notas_sugeridas where id = (select id from t_nota)), 2,
          '... mas não conta duas vezes');
select is(public.ia_acerto_entrada(pg_temp.acerto('ia')) -> 'abertas' -> 0 ->> 'id', (select id from t_nota)::text,
          'a lição que espera a gestão vai para a próxima avaliação');

-- O erro do modelo.
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null where id = pg_temp.acerto('ia');
select is(public.ia_acerto_gravar(pg_temp.acerto('ia'), 'erro', 'erro_do_modelo') ->> 'situacao', 'erro', 'erro fica anotado');

-- O que ficou na fila volta, até três vezes.
update public.ia_acertos set situacao = 'na_fila', avaliado_em = null, tentativas = 1,
       enfileirado_em = pg_temp.agora() - interval '21 hours'
 where id = pg_temp.acerto('ia');
select is(app.ia_acertos_enfileirar(pg_temp.agora()), 1, 'parado na fila há mais de 20 horas: volta');
select is((select tentativas from public.ia_acertos where id = pg_temp.acerto('ia')), 2::smallint, 'segunda tentativa');
select is(pg_temp.na_fila('ia'), 2::bigint, 'com uma chave nova');
update public.ia_acertos set tentativas = 3, enfileirado_em = pg_temp.agora() - interval '21 hours'
 where id = pg_temp.acerto('ia');
select is(app.ia_acertos_enfileirar(pg_temp.agora()), 0, 'na terceira, não volta mais...');
select is(pg_temp.situacao('ia'), 'erro', '... e vira erro');

-- ---------------------------------------------------------------------
-- 4. A tela
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.eva(), 'embaixador');
select is(public.ia_notas_sugeridas_abertas(), '[]'::jsonb, 'embaixador não vê as sugeridas');
select is((select count(*) from public.ia_acertos), 0::bigint, 'nem os acertos');
select pg_temp.sair();

select pg_temp.entrar(pg_temp.janio(), 'gestor');
create temp table t_cartao as select c from jsonb_array_elements(public.ia_notas_sugeridas_abertas()) c;
select is((select count(*) from t_cartao), 1::bigint, 'a gestão vê a lição');
select is((select c ->> 'origem' from t_cartao), 'acerto', 'o cartão sabe que é um acerto');
select is((select c ->> 'quem_disse' from t_cartao), 'Janio', 'quem disse');
select is((select (c ->> 'clientes')::int from t_cartao), 2, 'de quantos clientes');
select is((select (c ->> 'organization_id')::uuid from t_cartao), pg_temp.id('org_janio'), '"Ver conversa" abre o cliente');
select is((select c -> 'onde_geral' from t_cartao), 'null'::jsonb, 'ainda não há nota das lições');
select ok((select count(*) from public.ia_acertos) >= 8, 'a gestão lê os acertos');

select is(public.ia_nota_guardar((select id from t_nota), 'imovel') ->> 'motivo', 'escopo_invalido',
          'lição não vai para ficha de imóvel');
select is(public.ia_nota_guardar((select id from t_nota), 'geral', 'Pergunte o que procura e ligue 84 99999 1234.') ->> 'motivo',
          'texto_telefone', 'o texto editado passa pela trava');
create temp table t_guardou as select public.ia_nota_guardar((select id from t_nota), 'geral') as r;
select is((select (r ->> 'nova')::boolean from t_guardou), true, 'a primeira lição faz nascer a nota das lições');
select is((select texto from public.ia_caderno where id = (select (r ->> 'caderno_id')::bigint from t_guardou)),
          'O QUE JÁ DEU CERTO COM OS CLIENTES (jeito de conversar que funcionou, vale para todos): (a) Quando o imóvel não puder ser vendido do jeito que o cliente quer, diga com clareza e pergunte o que ele procura (acerto, 01/12).',
          'a lição entra como item, com a data do acerto');
select is((select papel || '/' || origem from public.ia_caderno where id = (select (r ->> 'caderno_id')::bigint from t_guardou)),
          'licoes/acerto', 'na nota das lições, de origem acerto');
select is(public.ia_nota_guardar((select id from t_nota), 'geral') ->> 'motivo', 'ja_decidida', 'uma vez por sugestão');
select pg_temp.sair();

select ok((public.ia_atendente_base() -> 'caderno')::text like '%O QUE JÁ DEU CERTO COM OS CLIENTES%',
          'o Corretor passa a ler a lição guardada');

-- A segunda lição ganha a letra seguinte; a nota cheia ganha continuação.
insert into public.ia_notas_sugeridas (origem, acerto_id, conversation_id, pergunta, resposta, texto_geral,
                                       escopo_sugerido, quem_disse, dito_em, conversas)
values ('acerto', pg_temp.acerto('sozinho'), pg_temp.id('conversa_sozinho'), 'Dito', 'Reação',
        'Quando o cliente pedir foto, mande a de capa e pergunte se é o imóvel que ele viu.', 'geral', 'IA',
        '2026-12-01 07:00-03', array[pg_temp.id('conversa_sozinho')]),
       ('acerto', pg_temp.acerto('saudacao'), pg_temp.id('conversa_saudacao'), 'Dito', 'Reação',
        'Quando o cliente voltar depois de dias, retome pelo imóvel que ele viu.', 'geral', 'IA',
        '2026-12-01 12:00-03', array[pg_temp.id('conversa_saudacao')]),
       ('acerto', pg_temp.acerto('velha'), pg_temp.id('conversa_velha'), 'Dito', 'Reação',
        'Diga o valor e a área juntos, numa frase só, antes de qualquer pergunta.', 'geral', 'IA',
        '2026-11-29 08:00-03', array[pg_temp.id('conversa_velha')]);
select pg_temp.entrar(pg_temp.janio(), 'gestor');
select is((select c -> 'onde_geral' from jsonb_array_elements(public.ia_notas_sugeridas_abertas()) c limit 1),
          to_jsonb('O QUE JÁ DEU CERTO COM OS CLIENTES (jeito de conversar que funcionou, vale para todos)'::text),
          'o cartão mostra a nota das lições onde vai entrar');
select is((public.ia_nota_guardar((select id from public.ia_notas_sugeridas where acerto_id = pg_temp.acerto('sozinho')), 'geral') ->> 'nova')::boolean,
          false, 'a segunda lição entra na mesma nota...');
select ok((select texto from public.ia_caderno where papel = 'licoes' and ativo order by id desc limit 1)
            like '%(b) Quando o cliente pedir foto, mande a de capa e pergunte se é o imóvel que ele viu (acerto, 01/12).',
          '... como o item (b)');
select pg_temp.sair();
update public.ia_caderno set texto = texto || ' ' || repeat('x', 1990 - char_length(texto)) where papel = 'licoes' and ativo;
select pg_temp.entrar(pg_temp.janio(), 'gestor');
select is((public.ia_nota_guardar((select id from public.ia_notas_sugeridas where acerto_id = pg_temp.acerto('saudacao')), 'geral') ->> 'nova')::boolean,
          true, 'a nota cheia ganha continuação');
select is((select texto from public.ia_caderno where papel = 'licoes' and ativo order by id desc limit 1),
          'O QUE JÁ DEU CERTO COM OS CLIENTES (jeito de conversar que funcionou, vale para todos), CONTINUAÇÃO: (a) Quando o cliente voltar depois de dias, retome pelo imóvel que ele viu (acerto, 01/12).',
          'com o mesmo nome e "CONTINUAÇÃO"');
select is(public.ia_nota_descartar((select id from public.ia_notas_sugeridas where acerto_id = pg_temp.acerto('velha'))) ->> 'ok',
          'true', 'Agora não também vale para a lição');
select is((select situacao from public.ia_notas_sugeridas where acerto_id = pg_temp.acerto('velha')), 'descartada',
          'e ela sai das sugeridas');
select pg_temp.sair();

-- As respostas dos avisos continuam como antes (a origem padrão e a regra de onde vêm).
select throws_ok($$insert into public.ia_notas_sugeridas (pergunta, resposta, texto_geral, escopo_sugerido)
                   values ('p', 'r', 'Uma nota qualquer de teste.', 'geral')$$,
                 '23514', null, 'resposta de aviso sem decisão não entra');
select throws_ok(format($$insert into public.ia_notas_sugeridas (origem, acerto_id, pergunta, resposta, texto_imovel, texto_geral, escopo_sugerido)
                   values ('acerto', %L, 'p', 'r', 'Nota de imóvel de teste.', 'Uma nota qualquer.', 'geral')$$, pg_temp.acerto('automatica')),
                 '23514', null, 'lição não tem texto de imóvel');

-- ---------------------------------------------------------------------
-- 5. O diário, as permissões e o relógio
-- ---------------------------------------------------------------------
select is((select agente || '/' || tarefa from app.diario_tarefa('aprender_acerto')), 'avaliadora/aprender_acerto',
          'no diário, a tarefa é da Avaliadora');
create temp table t_diario as
  select public.diario_comecar('aprender_acerto',
           jsonb_build_object('conversation_id', pg_temp.id('conversa_ia'), 'chave', 'aprender_acerto:teste:1')) as id;
select is((select d.agente || '/' || d.tarefa || '/' || (d.conversation_id = pg_temp.id('conversa_ia'))::text
             from public.agentes_diario d where d.id = (select id from t_diario)),
          'avaliadora/aprender_acerto/true', 'o worker anota o começo no nome dela, com a conversa');
select ok(not has_function_privilege('authenticated', 'public.ia_acerto_entrada(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.ia_acerto_entrada(uuid)', 'execute'),
          'a entrada é só do worker');
select ok(not has_function_privilege('authenticated', 'public.ia_acerto_gravar(uuid, text, text, uuid, uuid, boolean, boolean, text, uuid, bigint, text)', 'execute'),
          'a gravação é só do worker');
select ok(not has_function_privilege('authenticated', 'app.ia_acertos_enfileirar(timestamptz)', 'execute'),
          'o relógio não é da tela');
select ok(not exists (select 1 from cron.job where jobname = 'ia_acertos_enfileirar')
          and (select schedule from cron.job where jobname = 'diretor_rodar') = '* * * * *',
          'sem horário marcado: o Diretor passa 12 horas depois de esquentar (20261203150000)');

select * from finish();
rollback;
