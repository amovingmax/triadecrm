-- =====================================================================
-- pgTAP — Só avisa quem espera de verdade (migração 20261216190000)
--
-- Pedido do dono em 15/12/2026: "somente receber aquilo que é necessário".
-- Este arquivo prova:
--
--   1. A REGRA: a despedida óbvia encerra, a pergunta pede, a ambígua vai à
--      IA; o "ok" que responde a uma pergunta nossa vai à IA; o que não é
--      texto pede.
--   2. A ESPERA: a despedida não abre espera; a ambígua espera até a IA
--      julgar; a promessa nossa segura a espera; a pergunta antes da
--      despedida continua esperando, contada da pergunta.
--   3. A IA: pedida uma vez por mensagem, na fila ai_jobs; o worker lê a
--      conversa e grava uma vez; o que já foi respondido não é pedido.
--   4. O CORRETOR conclui quem se despediu há 2 h (caso despediu), não antes,
--      e não quem perguntou antes da despedida.
--   5. O AVISO para no 3º (rodada 2) e o ilegível avisa uma vez, sem gestão.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 268 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(41);

insert into public.allowed_users (email, role, note) values
  ('a266@teste.local', 'admin', 'pgTAP 268'),
  ('g266@teste.local', 'gestor', 'pgTAP 268');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026601'::uuid, 'a266@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000026602'::uuid, 'g266@teste.local', '{"full_name":"Gil Gestor"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000026601'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000026602'::uuid $$;

-- Só as conversas deste teste, os tempos de produção, e o Corretor só no caso novo.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.tasks set status = 'cancelled' where status in ('todo', 'doing');
update public.app_settings
   set value = '{"alvo_min": 15, "gestao_min": 60, "expediente_inicio": "08:00", "expediente_fim": "18:00",
                 "repetir_min": 240, "repetir_max": 2}'::jsonb
 where key = 'primeira_resposta';
update public.app_settings
   set value = jsonb_build_object('ligado', true, 'espera_min', 60, 'desde', 'infinity',
                                  'sem_interesse_desde', 'infinity', 'sumiu_ligado', false,
                                  'despedida_ligado', true, 'despedida_min', 120)
 where key = 'corretor.conclui';
delete from public.holidays where date between '2026-12-01' and '2026-12-20';

create temp table t266(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t266 where chave = p_chave
$$;
create function pg_temp.org(p_chave text) returns uuid language sql stable as $$
  select organization_id from public.conversations where id = pg_temp.id(p_chave)
$$;
create function pg_temp.cliente(p_chave text, p_nome text, p_n int) returns void
language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_tel  text := '+55849888266' || lpad(p_n::text, 2, '0');
  v_conv uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, v_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status)
  values ('whatsapp'::app.channel, '+5584999926600', v_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos')
  returning id into v_conv;
  insert into t266 values (p_chave, v_conv);
end $$;
-- Uma mensagem, sem passar pela porteira (só para montar o cenário).
create function pg_temp.msg(p_chave text, p_dir text, p_autor text, p_texto text, p_em timestamptz,
                            p_tipo text default 'text', p_meta text default null) returns uuid
language plpgsql as $$
declare v uuid;
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin,
                               sent_by, tipo_na_meta, created_at, sent_at)
  values (pg_temp.id(p_chave), pg_temp.org(p_chave), p_dir::app.msg_direction, p_tipo::app.msg_type,
          (case when p_dir = 'in' then 'received' else 'sent' end)::app.msg_status, p_texto, p_autor, 'crm',
          case when p_autor = 'human' then pg_temp.ana() end, p_meta, p_em, case when p_dir = 'out' then p_em end)
  returning id into v;
  update public.conversations c
     set last_inbound_at  = case when p_dir = 'in'  then greatest(coalesce(c.last_inbound_at, p_em), p_em) else c.last_inbound_at end,
         last_outbound_at = case when p_dir = 'out' then greatest(coalesce(c.last_outbound_at, p_em), p_em) else c.last_outbound_at end,
         last_message_at  = greatest(coalesce(c.last_message_at, p_em), p_em)
   where c.id = pg_temp.id(p_chave);
  set local session_replication_role = origin;
  return v;
end $$;
create function pg_temp.guarda(p_chave text, p_valor uuid) returns void language sql as $$
  insert into t266 values (p_chave, p_valor)
$$;
create function pg_temp.esperando(p_chave text) returns boolean language sql stable as $$
  select exists (select 1 from app.esperas_de_resposta(now()) e where e.conversation_id = pg_temp.id(p_chave))
$$;
create function pg_temp.na_fila(p_msg uuid) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from pgmq.q_ai_jobs q
   where q.message ->> 'purpose' = 'julgar_despedida' and q.message ->> 'mensagem_id' = p_msg::text
$$;

-- ---------------------------------------------------------------------
-- 1. A regra
-- ---------------------------------------------------------------------
select is(app.espera_despedida_regra('Obg'), 'encerra', '"Obg" encerra');
select is(app.espera_despedida_regra('Certo obg'), 'encerra', '"Certo obg" encerra');
select is(app.espera_despedida_regra('Muito agradecido'), 'encerra', '"Muito agradecido" encerra');
select is(app.espera_despedida_regra('👍'), 'encerra', 'o 👍 sozinho encerra');
select is(app.espera_despedida_regra('Ok?'), 'pede', 'com "?", pede');
select is(app.espera_despedida_regra('Nada não, já resolvi. Obrigado!'), null, 'a frase ambígua vai à IA');
select is(app.espera_despedida_regra('Bom dia'), null, 'o cumprimento não é despedida da regra');

-- ---------------------------------------------------------------------
-- 2. A espera
-- ---------------------------------------------------------------------
-- Bia: perguntou, a equipe respondeu, ela disse "Obg".
select pg_temp.cliente('bia', 'Bia', 1);
select pg_temp.msg('bia', 'in', 'system', 'Qual o valor do condomínio?', now() - interval '3 hours');
select pg_temp.msg('bia', 'out', 'human', 'O condomínio é R$ 450.', now() - interval '2 hours 50 minutes');
select pg_temp.guarda('bia.obg', pg_temp.msg('bia', 'in', 'system', 'Obg', now() - interval '2 hours 30 minutes'));
select ok(app.mensagem_encerra(pg_temp.id('bia.obg')), 'o "Obg" de quem foi respondido encerra');
select ok(not pg_temp.esperando('bia'), 'e não abre espera (sem aviso)');

-- Caio: "Nada não, já resolvi. Obrigado!" — a regra não sabe.
select pg_temp.cliente('caio', 'Caio', 2);
select pg_temp.msg('caio', 'in', 'system', 'Tem o apartamento de 2 quartos ainda?', now() - interval '3 hours');
select pg_temp.msg('caio', 'out', 'human', 'Tem sim, quer marcar a visita?', now() - interval '2 hours 50 minutes');
select pg_temp.guarda('caio.msg', pg_temp.msg('caio', 'in', 'system', 'Nada não, já resolvi. Obrigado!',
                                              now() - interval '2 hours 40 minutes'));
select is(app.espera_regra_da_mensagem(pg_temp.id('caio.msg')), null, 'a frase ambígua: a regra não decide');
select ok(pg_temp.esperando('caio'), 'sem julgamento da IA, espera (como antes)');

-- Duda: a nossa última fala é uma pergunta; ela diz "Ok".
select pg_temp.cliente('duda', 'Duda', 3);
select pg_temp.msg('duda', 'in', 'system', 'Quero visitar a casa.', now() - interval '3 hours');
select pg_temp.msg('duda', 'out', 'human', 'Posso marcar amanhã às 10h?', now() - interval '2 hours 50 minutes');
select pg_temp.guarda('duda.ok', pg_temp.msg('duda', 'in', 'system', 'Ok', now() - interval '2 hours 40 minutes'));
select is(app.espera_regra_da_mensagem(pg_temp.id('duda.ok')), null,
          'o "Ok" que responde a uma pergunta nossa vai à IA');

-- Eli: prometemos voltar, ele agradece.
select pg_temp.cliente('eli', 'Eli', 4);
select pg_temp.msg('eli', 'in', 'system', 'Aceita financiamento?', now() - interval '3 hours');
select pg_temp.msg('eli', 'out', 'human', 'Vou verificar com o proprietário e te retorno.', now() - interval '2 hours 50 minutes');
select pg_temp.guarda('eli.obg', pg_temp.msg('eli', 'in', 'system', 'Obrigado', now() - interval '2 hours 40 minutes'));
select ok(not app.mensagem_encerra(pg_temp.id('eli.obg')), 'depois da nossa promessa, o "Obrigado" não encerra');
select ok(pg_temp.esperando('eli'), 'e o cliente espera a volta');

-- Fábio: perguntou de novo e depois agradeceu, sem resposta no meio.
select pg_temp.cliente('fabio', 'Fábio', 5);
select pg_temp.msg('fabio', 'in', 'system', 'Qual o bairro?', now() - interval '4 hours');
select pg_temp.msg('fabio', 'out', 'human', 'Fica em Ponta Negra.', now() - interval '3 hours 50 minutes');
select pg_temp.guarda('fabio.perg', pg_temp.msg('fabio', 'in', 'system', 'Tem garagem?', now() - interval '3 hours'));
select pg_temp.msg('fabio', 'in', 'system', 'Obg', now() - interval '2 hours 50 minutes');
select ok(pg_temp.esperando('fabio'), 'a pergunta antes do "Obg" continua esperando');
select is((select e.desde from app.esperas_de_resposta(now()) e where e.conversation_id = pg_temp.id('fabio')),
          (select created_at from public.messages where id = pg_temp.id('fabio.perg')),
          'contada da pergunta');

-- Gabi: só mandou uma foto depois da resposta.
select pg_temp.cliente('gabi', 'Gabi', 6);
select pg_temp.msg('gabi', 'out', 'human', 'Segue o anúncio.', now() - interval '3 hours');
select pg_temp.guarda('gabi.foto', pg_temp.msg('gabi', 'in', 'system', null, now() - interval '2 hours 50 minutes', 'image'));
select is(app.espera_regra_da_mensagem(pg_temp.id('gabi.foto')), 'pede', 'o que não é texto pede (não se julga)');

-- ---------------------------------------------------------------------
-- 3. A IA
-- ---------------------------------------------------------------------
select cmp_ok(app.espera_julgar_pedir(50), '>=', 2, 'a rotina pede o julgamento das frases ambíguas');
select is(pg_temp.na_fila(pg_temp.id('caio.msg')), 1, 'a do Caio vai à fila ai_jobs, como julgar_despedida');
select is(pg_temp.na_fila(pg_temp.id('duda.ok')), 1, 'o "Ok" da Duda também');
select is(pg_temp.na_fila(pg_temp.id('bia.obg')), 0, 'o "Obg" da Bia não (a regra já sabe)');
select is((select count(*)::int from public.espera_julgamentos
            where conversation_id in (pg_temp.id('fabio'), pg_temp.id('gabi'))), 0,
          'a pergunta e a foto não vão à IA');
select app.espera_julgar_pedir(50);
select is(pg_temp.na_fila(pg_temp.id('caio.msg')), 1, 'rodar de novo não pede outra vez');

-- O worker lê a conversa.
create temp table e266 as select public.espera_julgar_entrada(pg_temp.id('caio.msg')) as j;
select ok((select (j ->> 'julgar')::boolean from e266), 'a entrada diz que ainda vale julgar');
select is((select j -> 'antes' from e266),
          '[{"quem": "cliente", "texto": "Tem o apartamento de 2 quartos ainda?"}, {"quem": "imova", "texto": "Tem sim, quer marcar a visita?"}]'::jsonb,
          'com as falas de antes, da mais antiga à mais nova');
select ok(not has_function_privilege('authenticated', 'public.espera_julgar_entrada(uuid)', 'execute'),
          'a entrada é só do worker');

-- O worker grava: não pede resposta.
select is(public.espera_julgar_gravar(pg_temp.id('caio.msg'), false, 'Agradece e diz que resolveu.', null,
                                      'fim-da-conversa@v1') ->> 'ok', 'true', 'o julgamento é gravado');
select ok(not pg_temp.esperando('caio'), 'julgada como despedida: sai da espera');
select is(public.espera_julgar_gravar(pg_temp.id('caio.msg'), true, 'outra', null, 'fim-da-conversa@v1') ->> 'motivo',
          'ja_julgada', 'uma vez só');

-- ---------------------------------------------------------------------
-- 4. O Corretor conclui quem se despediu
-- ---------------------------------------------------------------------
-- Hugo: despediu-se há 1 hora (cedo demais).
select pg_temp.cliente('hugo', 'Hugo', 7);
select pg_temp.msg('hugo', 'in', 'system', 'E o IPTU?', now() - interval '90 minutes');
select pg_temp.msg('hugo', 'out', 'human', 'O IPTU é R$ 1.200 por ano.', now() - interval '80 minutes');
select pg_temp.msg('hugo', 'in', 'system', 'Valeu', now() - interval '60 minutes');

select app.corretor_concluir(50);
select ok((select arquivada_em is not null and arquivada_por is null from public.conversations where id = pg_temp.id('bia')),
          'a Bia, que se despediu há 2 h 30, é concluída pelo Corretor');
select is((select motivo from public.agentes_diario where conversation_id = pg_temp.id('bia')
            and tarefa = 'concluir_conversa'), 'cliente_se_despediu', 'no diário, "cliente se despediu"');
select ok((select arquivada_em is not null from public.conversations where id = pg_temp.id('caio')),
          'o Caio, julgado pela IA, também');
select ok((select arquivada_em is null from public.conversations where id = pg_temp.id('hugo')),
          'o Hugo, que se despediu há 1 h, ainda não');
select ok((select arquivada_em is null from public.conversations where id = pg_temp.id('fabio')),
          'o Fábio, com pergunta antes do "Obg", não');
select ok((select arquivada_em is null from public.conversations where id = pg_temp.id('eli')),
          'o Eli, que espera a nossa volta, não');
select is((select count(*)::int from public.corretor_conclusoes where caso = 'despediu'
            and conversation_id = pg_temp.id('bia')), 1, 'julgada uma vez, no caso despediu');

-- ---------------------------------------------------------------------
-- 5. O aviso: para no 3º, e o ilegível avisa uma vez
-- ---------------------------------------------------------------------
-- Iara: segunda 07/12 às 9h, perguntou e ninguém respondeu.
select pg_temp.cliente('iara', 'Iara', 8);
select pg_temp.msg('iara', 'in', 'system', 'Tem foto da frente?', '2026-12-07 09:00:00-03');
create function pg_temp.avisos(p_chave text, p_like text) returns int language sql stable as $$
  select count(*)::int from app.push_fila where conversa_id = pg_temp.id(p_chave) and chave like p_like
$$;
select app.avisos_push_varrer_espera('2026-12-07 14:05:00-03');
select app.avisos_push_varrer_espera('2026-12-08 08:05:00-03');
select is(pg_temp.avisos('iara', 'espera_gestao:%:r2'),
          (select count(*)::int from public.team_directory where is_active and role in ('admin', 'gestor')),
          'a 2ª repetição sai para a gestão (o 3º aviso dela)');
select app.avisos_push_varrer_espera('2026-12-08 12:05:00-03');
select is(pg_temp.avisos('iara', 'espera_gestao:%:r3'), 0, 'a 3ª repetição não sai: parou');
select is((select rodada from app.esperas_da_pessoa(pg_temp.ana(), '2026-12-08 12:05:00-03')
            where conversa_id = pg_temp.id('iara') and degrau = 'espera_gestao'), 2,
          'no computador, a rodada para em 2 (o cartão fica, sem anunciar de novo)');

-- Júlio: só mandou o que a Meta entrega sem conteúdo.
select pg_temp.cliente('julio', 'Júlio', 9);
select pg_temp.msg('julio', 'in', 'system', null, '2026-12-07 09:00:00-03', 'system', 'unsupported');
select app.avisos_push_varrer_espera('2026-12-07 09:20:00-03');
select ok((select bool_and(corpo = 'Júlio mandou algo que o CRM não consegue mostrar')
             from app.push_fila where conversa_id = pg_temp.id('julio') and tipo = 'espera'),
          'o ilegível avisa: "mandou algo que o CRM não consegue mostrar"');
select app.avisos_push_varrer_espera('2026-12-07 10:05:00-03');
select is(pg_temp.avisos('julio', 'espera_gestao:%'), 0, 'e não sobe para a gestão nem repete');

select * from finish();
rollback;
