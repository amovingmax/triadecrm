-- =====================================================================
-- pgTAP — O diário dos agentes (migração 20261130160000, Imova)
--
-- Prova:
--   1. só o worker escreve, e só admin, gestor e SDR leem;
--   2. a tarefa abre e fecha, a repetida fecha a anterior, o que não é do
--      diário não entra, e nenhum texto livre é guardado;
--   3. o resultado vai para a mensagem certa: conta o que vem depois dela, para
--      quando a equipe escreve ou sai uma mensagem que a IA não escreveu, e
--      passar a conversa ou ficar calado não conta;
--   4. a leitura junta tarefas, coletas e estudos, separa cliente de equipe e
--      mostra como interrompida a tarefa esquecida;
--   5. o histórico entra uma vez só, sem as mensagens que a IA não escreveu.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 213 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(46);

insert into public.allowed_users (email, role, note) values ('g213@teste.local', 'gestor', 'pgTAP 213');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021301'::uuid, 'g213@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-000000021301', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'gestor'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

-- As conversas: de cliente, de Colaborador e mais cinco de cliente.
insert into public.organizations (id, name, phone_e164, source_id)
select x.id::uuid, x.nome, x.tel, (select id from public.sources where slug = 'captura_campo')
  from (values ('b0000000-0000-4000-8000-000000021301', 'Cliente 213', '+5584900002131'),
               ('b0000000-0000-4000-8000-000000021302', 'Equipe 213',  '+5584900002132')) x (id, nome, tel);
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome) values
  ('c0000000-0000-4000-8000-000000021301', 'whatsapp', '+5584999921300', '+5584900002131', 'b0000000-0000-4000-8000-000000021301', 'MARIA da Silva 🌸'),
  ('c0000000-0000-4000-8000-000000021302', 'whatsapp', '+5584999921300', '+5584900002132', 'b0000000-0000-4000-8000-000000021302', 'Colega'),
  ('c0000000-0000-4000-8000-000000021303', 'whatsapp', '+5584999921300', '+5584900002133', null, 'Outro'),
  ('c0000000-0000-4000-8000-000000021304', 'whatsapp', '+5584999921300', '+5584900002134', null, 'Mais Um'),
  ('c0000000-0000-4000-8000-000000021305', 'whatsapp', '+5584999921300', '+5584900002135', null, 'Espera'),
  ('c0000000-0000-4000-8000-000000021306', 'whatsapp', '+5584999921300', '+5584900002136', null, 'Botão'),
  ('c0000000-0000-4000-8000-000000021307', 'whatsapp', '+5584999921300', '+5584900002137', null, 'Escrita');
insert into public.consultoria (organization_id, tipo) values
  ('b0000000-0000-4000-8000-000000021302', 'colaborador');

-- O diário desta prova começa vazio (o histórico do banco local sai da conta).
delete from public.agentes_diario;

-- ---------------------------------------------------------------------
-- 1. Quem escreve e quem lê
-- ---------------------------------------------------------------------
select is(has_function_privilege('authenticated', 'public.diario_comecar(text, jsonb)', 'execute'), false,
          'a tela não começa tarefa');
select is(has_function_privilege('authenticated', 'public.diario_terminar(bigint, text, text, bigint)', 'execute'), false,
          'a tela não termina tarefa');
select is(has_function_privilege('service_role', 'public.diario_comecar(text, jsonb)', 'execute'), true,
          'o worker começa tarefa');
select is(has_table_privilege('service_role', 'public.agentes_diario', 'insert'), false,
          'nem o worker escreve direto na tabela');
select is(has_table_privilege('authenticated', 'public.agentes_diario', 'update'), false,
          'a tela não muda o diário');
select is(has_function_privilege('anon', 'public.agentes_diario_ver(timestamptz, timestamptz, text, boolean, int)', 'execute'),
          false, 'sem login, ninguém lê');
select is(public.agentes_diario_ver(), '[]'::jsonb, 'sem pessoa, a leitura vem vazia');
select is(public.agentes_diario_resumo(), '[]'::jsonb, 'sem pessoa, o resumo vem vazio');
select is((select count(*)::int from pg_publication_tables
            where pubname = 'supabase_realtime' and tablename = 'agentes_diario'), 1, 'a tela pode escutar o diário');

-- ---------------------------------------------------------------------
-- 2. Começar e terminar
-- ---------------------------------------------------------------------
create temp table t_ids (nome text primary key, id bigint);

select is(public.diario_comecar('transcribe_audio', '{}'::jsonb), null, 'tarefa fora da lista não entra');
insert into t_ids select 'a', public.diario_comecar('draft_reply',
  '{"conversation_id": "c0000000-0000-4000-8000-000000021301", "chave": "k1", "texto": "meu zap 84 98820-9001"}');
select results_eq(
  $$select agente, tarefa, situacao, conversation_id::text, terminou_em is null
      from public.agentes_diario where id = (select id from t_ids where nome = 'a')$$,
  $$values ('corretor'::text, 'responder'::text, 'fazendo'::text, 'c0000000-0000-4000-8000-000000021301'::text, true)$$,
  'a tarefa abre fazendo, com o agente e a conversa');
select is((select count(*)::int from public.agentes_diario d where d::text like '%98820%'), 0,
          'nada do texto é guardado');

insert into t_ids select 'b', public.diario_comecar('draft_reply',
  '{"conversation_id": "c0000000-0000-4000-8000-000000021301", "chave": "k1"}');
select results_eq(
  $$select situacao, motivo from public.agentes_diario where id = (select id from t_ids where nome = 'a')$$,
  $$values ('parou'::text, 'recomecou'::text)$$, 'a mesma tarefa de novo fecha a tentativa anterior');
select is(public.diario_terminar((select id from t_ids where nome = 'a'), 'feito'), false,
          'a tentativa fechada não reabre');
select is(public.diario_terminar((select id from t_ids where nome = 'b'), 'feito',
                                 'Passou para pessoa: o cliente João quer 84 98820-9001', -1), true, 'a tarefa fecha');
select results_eq(
  $$select situacao, motivo, ai_run_id, terminou_em >= comecou_em
      from public.agentes_diario where id = (select id from t_ids where nome = 'b')$$,
  $$values ('feito'::text, 'passou_para_pessoa'::text, null::bigint, true)$$,
  'o motivo vira só o código, e a chamada que não existe fica vazia');
select throws_ok($$select public.diario_terminar(1, 'fazendo')$$, '22023', null, 'o worker não inventa situação');
select isnt(public.diario_comecar('avaliar_atendimento', '{"conversation_id": "não é um id"}'), null,
            'conversa torta não derruba o começo');
select isnt(public.diario_comecar('draft_reply', '{"conversation_id": "c0000000-0000-4000-8000-0000000fffff"}'), null,
            'conversa que não existe não derruba o começo');
insert into t_ids select 'imovel', public.diario_comecar('aconselhar_vendas', '{"alvo": "imovel", "codigo": " TE0007 "}');
select is((select imovel_codigo from public.agentes_diario where id = (select id from t_ids where nome = 'imovel')),
          'TE0007', 'o conselho de um imóvel guarda o código dele');

-- ---------------------------------------------------------------------
-- 3. O resultado
-- ---------------------------------------------------------------------
delete from public.agentes_diario;

create function pg_temp.tarefa(p_conversa text, p_min int, p_motivo text default 'responder',
                               p_tarefa text default 'responder') returns bigint language plpgsql as $$
declare v bigint;
begin
  -- Termina p_min minutos depois do começo da prova e dura 30 segundos.
  insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em, conversation_id, motivo)
  values ('corretor', p_tarefa, 'feito',
          now() - interval '2 days' + make_interval(mins => p_min) - interval '30 seconds',
          now() - interval '2 days' + make_interval(mins => p_min), p_conversa::uuid, p_motivo)
  returning id into v;
  return v;
end $$;
create function pg_temp.msg(p_conversa text, p_min int, p_dir text, p_quem text) returns void language plpgsql as $$
begin
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (p_conversa::uuid, p_dir::app.msg_direction, 'text', 'oi',
          (case when p_dir = 'in' then 'received' else 'sent' end)::app.msg_status, p_quem,
          now() - interval '2 days' + make_interval(mins => p_min));
end $$;
create function pg_temp.tipos(p_nome text) returns text language sql as $$
  select coalesce(string_agg(x ->> 'tipo', ',' order by x ->> 'tipo'), '')
    from t_ids t, jsonb_array_elements(app.diario_resultados(t.id)) x where t.nome = p_nome
$$;
-- As mensagens de prova não passam pelas portas do WhatsApp.
set local session_replication_role = replica;

-- Conversa 1: resposta (0), cliente responde (5), resposta (6), cliente pede a visita e a
-- IA passa a conversa (20), a equipe escreve (30), o cliente responde à equipe (40).
insert into t_ids select 'r1', pg_temp.tarefa('c0000000-0000-4000-8000-000000021301', 0);
select pg_temp.msg('c0000000-0000-4000-8000-000000021301', 5, 'in', 'system');
insert into t_ids select 'r2', pg_temp.tarefa('c0000000-0000-4000-8000-000000021301', 6);
select pg_temp.msg('c0000000-0000-4000-8000-000000021301', 19, 'in', 'system');
insert into t_ids select 'r3', pg_temp.tarefa('c0000000-0000-4000-8000-000000021301', 20, 'pediu_a_visita');
insert into public.visita_pedidos (conversation_id, situacao, criado_em, decidido_em, marcada_para) values
  ('c0000000-0000-4000-8000-000000021301', 'aprovada',
   now() - interval '2 days' + interval '20 minutes' - interval '2 seconds',
   now() - interval '2 days' + interval '60 minutes', now() + interval '1 day');
select pg_temp.msg('c0000000-0000-4000-8000-000000021301', 30, 'out', 'human');
select pg_temp.msg('c0000000-0000-4000-8000-000000021301', 40, 'in', 'system');

select is(pg_temp.tipos('r1'), 'cliente_respondeu', 'a 1ª mensagem: o cliente respondeu, e só');
select is(pg_temp.tipos('r2'), 'cliente_respondeu,pediu_visita,visita_marcada',
          'a visita é da mensagem que levou ao pedido');
select is(pg_temp.tipos('r3'), '', 'passar a conversa para a equipe não conta');
select is((select string_agg(x ->> 'tamanho', ',' order by x ->> 'tipo')
             from t_ids t, jsonb_array_elements(app.diario_resultados(t.id)) x where t.nome = 'r2'),
          'pequeno,pequeno,grande', 'a visita marcada é acerto grande');

-- Conversa 3: a equipe escreve antes de o cliente responder; a resposta é da equipe.
insert into t_ids select 'e1', pg_temp.tarefa('c0000000-0000-4000-8000-000000021303', 0);
select pg_temp.msg('c0000000-0000-4000-8000-000000021303', 2, 'out', 'human');
select pg_temp.msg('c0000000-0000-4000-8000-000000021303', 3, 'in', 'system');
insert into public.ia_decisoes (id, conversation_id, tipo, criado_em, anuncio_id, imovel_codigo, valor_anunciado, valor_proposto, pergunta,
                                resposta_da_ia, sugestoes, situacao)
  select gen_random_uuid(), 'c0000000-0000-4000-8000-000000021303', 'proposta',
         now() - interval '2 days' + interval '4 minutes', null, 'TE0004', 520000, 480000, 'Faz por 480?', 'Vou verificar.', '[]'::jsonb, 'aberta';
select is(pg_temp.tipos('e1'), '', 'depois que a equipe escreve, o mérito não é mais da IA');

-- Conversa 4: resposta (0), silêncio (10), proposta (15): ficar calado não fecha a conta.
insert into t_ids select 's1', pg_temp.tarefa('c0000000-0000-4000-8000-000000021304', 0);
select pg_temp.msg('c0000000-0000-4000-8000-000000021304', 9, 'in', 'system');
insert into t_ids select 's2', pg_temp.tarefa('c0000000-0000-4000-8000-000000021304', 10, 'nao_responder');
insert into public.ia_decisoes (id, conversation_id, tipo, criado_em, anuncio_id, imovel_codigo, valor_anunciado, valor_proposto, pergunta,
                                resposta_da_ia, sugestoes, situacao)
  select gen_random_uuid(), 'c0000000-0000-4000-8000-000000021304', 'proposta',
         now() - interval '2 days' + interval '15 minutes', null, 'TE0004', 520000, 480000, 'Faz por 480?', 'Vou verificar.', '[]'::jsonb, 'aberta';
select is(pg_temp.tipos('s1'), 'cliente_respondeu,fez_proposta', 'o silêncio no meio não tira o resultado da mensagem');
select is(pg_temp.tipos('s2'), '', 'ficar calado não conta');

-- A tarefa que não fala com o cliente não tem resultado, e 7 dias é o limite.
insert into t_ids select 'l1', pg_temp.tarefa('c0000000-0000-4000-8000-000000021304', -20, 'lida', 'ler_conversa');
select is(pg_temp.tipos('l1'), '', 'ler a conversa não tem resultado');
insert into t_ids select 'v1', pg_temp.tarefa('c0000000-0000-4000-8000-000000021302', -60 * 24 * 8);
select pg_temp.msg('c0000000-0000-4000-8000-000000021302', 0, 'in', 'system');
select is(pg_temp.tipos('v1'), '', 'a resposta depois de 7 dias não conta');

-- Conversas 5 e 6: a mensagem de espera e a resposta que o admin deu num botão saem
-- na voz da IA, mas ela não escreveu: o cliente responde a elas, e não à IA.
insert into t_ids select 'p1', pg_temp.tarefa('c0000000-0000-4000-8000-000000021305', 0);
insert into t_ids select 'p2', pg_temp.tarefa('c0000000-0000-4000-8000-000000021306', 0);
insert into public.ia_respostas (conversation_id, corpo, acao, detalhes, prompt_version, criada_em) values
  ('c0000000-0000-4000-8000-000000021305', 'Ainda estou verificando.', 'respondeu', '{"espera": true}',
   'espera-da-decisao', now() - interval '2 days' + interval '10 minutes'),
  ('c0000000-0000-4000-8000-000000021306', 'Pode ser por 500.', 'respondeu', '{"escolha": "contraproposta"}',
   'aviso-de-decisao', now() - interval '2 days' + interval '10 minutes');
select pg_temp.msg('c0000000-0000-4000-8000-000000021305', 12, 'in', 'system');
select pg_temp.msg('c0000000-0000-4000-8000-000000021306', 12, 'in', 'system');
select is(pg_temp.tipos('p1'), '', 'depois da mensagem de espera, a resposta do cliente não é mérito da IA');
select is(pg_temp.tipos('p2'), '', 'depois da resposta que o admin deu num botão, também não');

-- Conversa 7: o admin escreveu a resposta. Com o texto da IA (0), conta; como ele
-- escreveu (20), não conta, e fecha a conta da anterior.
insert into t_ids select 'w1', pg_temp.tarefa('c0000000-0000-4000-8000-000000021307', 0, null, 'responder_decisao');
select pg_temp.msg('c0000000-0000-4000-8000-000000021307', 5, 'in', 'system');
insert into t_ids select 'w2', pg_temp.tarefa('c0000000-0000-4000-8000-000000021307', 20,
                                              'saiu_como_o_admin_escreveu', 'responder_decisao');
select pg_temp.msg('c0000000-0000-4000-8000-000000021307', 25, 'in', 'system');
select is(pg_temp.tipos('w1'), 'cliente_respondeu', 'a resposta do admin escrita pela IA conta');
select is(pg_temp.tipos('w2'), '', 'a que saiu como o admin escreveu não conta');

set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 4. A leitura
-- ---------------------------------------------------------------------
delete from public.agentes_diario
 where conversation_id in ('c0000000-0000-4000-8000-000000021304', 'c0000000-0000-4000-8000-000000021305',
                           'c0000000-0000-4000-8000-000000021306', 'c0000000-0000-4000-8000-000000021307');
delete from public.mercado_motor_execucoes where executado_em > now() - interval '8 days';
update public.mercado_coletas set inicio = inicio - interval '60 days', fim = fim - interval '60 days'
 where inicio > now() - interval '30 days';
insert into public.mercado_motor_execucoes (imovel_codigo, motor_versao, regras_versao, n_argumentos, executado_em)
  values ('TE0007', 'prova', 'prova', 2, now() - interval '1 hour');
insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em, conversation_id, motivo) values
  ('corretor', 'responder', 'feito', clock_timestamp() - interval '50 seconds', clock_timestamp() - interval '40 seconds',
   'c0000000-0000-4000-8000-000000021302', 'responder'),
  ('corretor', 'responder', 'nada_a_fazer', clock_timestamp() - interval '39 seconds', clock_timestamp() - interval '38 seconds',
   'c0000000-0000-4000-8000-000000021301', 'ia_nao_atende');
insert into public.agentes_diario (agente, tarefa, comecou_em, conversation_id) values
  ('avaliadora', 'avaliar_atendimento', clock_timestamp() - interval '11 minutes', 'c0000000-0000-4000-8000-000000021301'),
  ('corretor', 'ler_conversa', clock_timestamp() - interval '5 seconds', 'c0000000-0000-4000-8000-000000021301');

select pg_temp.entrar();
select is((select x ->> 'cliente' from jsonb_array_elements(public.agentes_diario_ver()) x
            where x ->> 'tarefa' = 'ler_conversa'), 'Maria', 'aparece só o primeiro nome, arrumado');
select is((select x ->> 'situacao' from jsonb_array_elements(public.agentes_diario_ver()) x
            where x ->> 'tarefa' = 'ler_conversa'), 'fazendo', 'a tarefa de agora aparece fazendo');
select is((select x ->> 'situacao' from jsonb_array_elements(public.agentes_diario_ver()) x
            where x ->> 'tarefa' = 'avaliar_atendimento'), 'parou', 'a esquecida há mais de 10 minutos aparece interrompida');
select is((select count(*)::int from jsonb_array_elements(public.agentes_diario_ver()) x
            where x ->> 'situacao' = 'nada_a_fazer'), 0, 'o que não tinha o que fazer não aparece');
select is((select x -> 'numeros' ->> 'vantagens' from jsonb_array_elements(public.agentes_diario_ver(p_agente => 'cientista')) x
            where x ->> 'imovel_codigo' = 'TE0007'), '2', 'o estudo do imóvel entra como trabalho do Cientista');
select is((select count(*)::int from jsonb_array_elements(public.agentes_diario_ver(p_so_clientes => true)) x
            where x ->> 'com_quem' = 'colaborador'), 0, 'só clientes tira a conversa da equipe');
select is((select string_agg(distinct x ->> 'com_quem', ',') from jsonb_array_elements(public.agentes_diario_ver()) x
            where x ->> 'conversation_id' = 'c0000000-0000-4000-8000-000000021302'), 'colaborador',
          'a conversa da equipe vem marcada');
select is((select x -> 'agora' -> 0 ->> 'tarefa' from jsonb_array_elements(public.agentes_diario_resumo()) x
            where x ->> 'agente' = 'corretor'), 'ler_conversa', 'o resumo diz o que o Corretor faz agora');
select is((select x -> 'semana' ->> 'feitas' from jsonb_array_elements(public.agentes_diario_resumo()) x
            where x ->> 'agente' = 'corretor'), '4', 'a semana conta só cliente: 3 mensagens na conversa 1 e 1 na 3');
select is((select x ->> 'semana_com_a_equipe' from jsonb_array_elements(public.agentes_diario_resumo()) x
            where x ->> 'agente' = 'corretor'), '1', 'a conversa da equipe vem separada');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 5. O histórico
-- ---------------------------------------------------------------------
delete from public.agentes_diario;
insert into public.ia_respostas (id, conversation_id, corpo, acao, detalhes, criada_em) values
  ('d0000000-0000-4000-8000-000000021301', 'c0000000-0000-4000-8000-000000021301', 'Oi!', 'respondeu', '{}', now() - interval '3 days'),
  ('d0000000-0000-4000-8000-000000021302', 'c0000000-0000-4000-8000-000000021301', 'Foto', 'respondeu', '{"foto": {"codigo": "TE0007"}}', now() - interval '3 days'),
  ('d0000000-0000-4000-8000-000000021303', 'c0000000-0000-4000-8000-000000021301', 'Nada', 'nao_respondeu', '{}', now() - interval '3 days');
do $$ begin perform app.diario_trazer_historico(); end $$;
select results_eq(
  $$select chave, tarefa, motivo from public.agentes_diario
     where conversation_id = 'c0000000-0000-4000-8000-000000021301' and origem = 'historico'$$,
  $$values ('historico:resposta:d0000000-0000-4000-8000-000000021301'::text, 'responder'::text, 'respondeu'::text)$$,
  'cada resposta entra uma vez, sem a foto repetida e sem o silêncio');
select is(app.diario_trazer_historico(), 0, 'rodar de novo não repete nada');

delete from public.agentes_diario;
delete from public.ia_respostas where conversation_id = 'c0000000-0000-4000-8000-000000021307';
insert into public.ia_respostas (conversation_id, corpo, acao, detalhes, prompt_version, criada_em) values
  ('c0000000-0000-4000-8000-000000021307', 'Com o texto da IA', 'respondeu',
   '{"escolha": "escrita", "reescrita": true}', 'resposta-da-decisao@v1', now() - interval '3 days'),
  ('c0000000-0000-4000-8000-000000021307', 'Como o admin escreveu', 'respondeu',
   '{"escolha": "escrita", "reescrita": false}', 'aviso-de-decisao', now() - interval '2 days');
do $$ begin perform app.diario_trazer_historico(); end $$;
select results_eq(
  $$select right(conversation_id::text, 1), tarefa, motivo from public.agentes_diario
     where conversation_id in ('c0000000-0000-4000-8000-000000021305', 'c0000000-0000-4000-8000-000000021306',
                               'c0000000-0000-4000-8000-000000021307')
     order by comecou_em$$,
  $$values ('7'::text, 'responder_decisao'::text, 'respondeu'::text),
           ('7'::text, 'responder_decisao'::text, 'saiu_como_o_admin_escreveu'::text)$$,
  'a espera e o botão do admin não são trabalho da IA; a resposta escrita pelo admin, sim');

select * from finish();
rollback;
