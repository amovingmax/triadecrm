-- =====================================================================
-- pgTAP — Quem só encerrou a conversa não está esperando resposta
-- (migração 20261216190000)
--
-- Pedido do dono em 16/12/2026: o aviso "Cliente esperando resposta" saía para
-- conversas que já tinham terminado. Este arquivo prova:
--
--   1. o silêncio do Corretor (o cliente só encerrou) tira a conversa da espera;
--   2. mas não apaga a promessa: se a IA passou a conversa para a equipe, a
--      espera continua, contada da pergunta;
--   3. a despedida curta ("Ok, obrigado") não abre espera, com a IA desligada;
--   4. pergunta seguida de "ok": a espera conta da pergunta;
--   5. o cliente volta a escrever depois do silêncio: espera de novo, dali;
--   6. a foto (sem texto) depois da resposta continua abrindo espera;
--   7. a IA prometeu voltar ("vou verificar e te retorno") e o cliente agradeceu:
--      a vez é nossa, o silêncio e a despedida não tiram da espera.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 267 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(12);

insert into public.allowed_users (email, role, note) values
  ('h267.j@teste.local', 'admin', 'pgTAP 267');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026701'::uuid, 'h267.j@teste.local', '{"full_name":"Janio Teste"}');

create function pg_temp.j() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000026701'::uuid
$$;
create temp table t267(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t267 where chave = p_chave
$$;

-- Uma conversa de cliente, sem mensagens ainda.
create function pg_temp.cliente(p_chave text, p_tel text) returns uuid language plpgsql as $$
declare v_org uuid; v_conv uuid;
begin
  insert into public.organizations (name, phone_e164, source_id, collector, owner_id)
  values ('Cliente do pgTAP 267 ' || p_chave, p_tel,
          (select id from public.sources where slug = 'planilha'), 'pgtap267', pg_temp.j())
  returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999926700', p_tel, initcap(p_chave), v_org, pg_temp.j(),
          'aguardando_nos', now() - interval '3 days')
  returning id into v_conv;
  insert into t267 values (p_chave, v_conv);
  return v_conv;
end $$;

-- O cliente escreve (texto, ou foto quando p_tipo = 'image').
create function pg_temp.cliente_diz(p_chave text, p_texto text, p_ha interval, p_tipo text default 'text')
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (pg_temp.id(p_chave), 'in'::app.msg_direction, p_tipo::app.msg_type, 'received'::app.msg_status,
          p_texto, 'system', 'crm', now() - p_ha)
  returning id into v_id;
  update public.conversations set last_inbound_at = now() - p_ha where id = pg_temp.id(p_chave);
  return v_id;
end $$;

-- Nós respondemos (a IA ou uma pessoa), sem passar pela fila de envio.
create function pg_temp.nos(p_chave text, p_texto text, p_ha interval, p_ia boolean)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               sent_by, created_at, sent_at)
  values (pg_temp.id(p_chave), 'out'::app.msg_direction, 'text'::app.msg_type, 'read'::app.msg_status,
          p_texto, case when p_ia then 'bot_ai' else 'human' end, 'crm',
          case when p_ia then null else pg_temp.j() end, now() - p_ha, now() - p_ha)
  returning id into v_id;
  set local session_replication_role = origin;
  update public.conversations set last_outbound_at = now() - p_ha where id = pg_temp.id(p_chave);
  return v_id;
end $$;

-- O que a IA decidiu (com a mensagem que mandou, quando mandou), sobre a última
-- mensagem do cliente até ali.
create function pg_temp.ia(p_chave text, p_acao text, p_ha interval, p_mensagem uuid default null)
returns void language sql as $$
  insert into public.ia_respostas (conversation_id, em_resposta_a, message_id, corpo, acao, criada_em)
  values (pg_temp.id(p_chave),
          (select m.id from public.messages m
            where m.conversation_id = pg_temp.id(p_chave) and m.direction = 'in'::app.msg_direction
              and m.created_at <= now() - p_ha
            order by m.created_at desc limit 1),
          p_mensagem, 'pgTAP 267', p_acao, now() - p_ha)
$$;

create function pg_temp.esperando(p_chave text) returns boolean language sql stable as $$
  select exists (select 1 from app.esperas_de_resposta(now()) e where e.conversation_id = pg_temp.id(p_chave))
$$;
create function pg_temp.desde(p_chave text) returns timestamptz language sql stable as $$
  select e.desde from app.esperas_de_resposta(now()) e where e.conversation_id = pg_temp.id(p_chave)
$$;

-- 1. O cliente só encerrou e o Corretor ficou calado.
select pg_temp.cliente('encerrou', '+5584988826701');
select pg_temp.cliente_diz('encerrou', 'Tem foto do terreno?', interval '3 days');
select pg_temp.ia('encerrou', 'respondeu', interval '3 days' - interval '1 minute',
                  pg_temp.nos('encerrou', 'Seguem as fotos.', interval '3 days' - interval '1 minute', true));
select pg_temp.cliente_diz('encerrou', 'Nada não, já resolvi. Obrigado!', interval '2 days');
select ok(pg_temp.esperando('encerrou'), 'antes do silêncio do Corretor: conta como espera (o erro de antes)');
select pg_temp.ia('encerrou', 'nao_respondeu', interval '2 days' - interval '30 seconds');
select ok(not pg_temp.esperando('encerrou'), 'o Corretor julgou que o cliente só encerrou: sem espera, sem aviso');

-- 2. A IA prometeu voltar: o silêncio sobre o "fico no aguardo" não apaga a promessa.
select pg_temp.cliente('promessa', '+5584988826702');
select pg_temp.cliente_diz('promessa', 'A sala é de frente?', interval '3 days');
select pg_temp.ia('promessa', 'passou_para_pessoa', interval '3 days' - interval '1 minute',
                  pg_temp.nos('promessa', 'Vou verificar e já te retorno.', interval '3 days' - interval '1 minute', true));
select pg_temp.cliente_diz('promessa', 'Fico no aguardo então', interval '2 days');
select pg_temp.ia('promessa', 'nao_respondeu', interval '2 days' - interval '30 seconds');
select ok(pg_temp.esperando('promessa'), 'a IA passou para a equipe: o cliente segue esperando');
select cmp_ok(pg_temp.desde('promessa'), '<', now() - interval '2 days' - interval '23 hours',
              'contada da pergunta, não do "fico no aguardo"');

-- 3. "Ok, obrigado" depois da resposta de uma pessoa, sem a IA na conversa.
select pg_temp.cliente('despedida', '+5584988826703');
select pg_temp.cliente_diz('despedida', 'Qual o valor do condomínio?', interval '3 days');
select pg_temp.nos('despedida', 'R$ 350 por mês.', interval '3 days' - interval '5 minutes', false);
select pg_temp.cliente_diz('despedida', 'Ok, obrigado 👍', interval '2 days');
select ok(not pg_temp.esperando('despedida'), 'só a despedida curta: sem espera');

-- 4. Pergunta e depois "ok": a espera conta da pergunta.
select pg_temp.cliente('pergunta', '+5584988826704');
select pg_temp.cliente_diz('pergunta', 'Oi', interval '3 days');
select pg_temp.nos('pergunta', 'Olá! Como posso ajudar?', interval '3 days' - interval '1 minute', false);
select pg_temp.cliente_diz('pergunta', 'Aceita financiamento?', interval '2 days');
select pg_temp.cliente_diz('pergunta', 'Ok', interval '2 days' - interval '1 minute');
select ok(pg_temp.esperando('pergunta'), 'pergunta sem resposta, mesmo seguida de "ok": espera');
select cmp_ok(pg_temp.desde('pergunta'), '<', now() - interval '2 days' + interval '30 seconds',
              'contada da pergunta');

-- 5. Depois do silêncio, o cliente volta a escrever.
select pg_temp.cliente_diz('encerrou', 'Na verdade, ainda tem o terreno de Pipa?', interval '10 minutes');
select ok(pg_temp.esperando('encerrou'), 'o cliente voltou a escrever: espera de novo');
select cmp_ok(pg_temp.desde('encerrou'), '>', now() - interval '1 hour', 'contada da mensagem nova');

-- 6. Foto sem texto depois da resposta: não é despedida.
select pg_temp.cliente('foto', '+5584988826705');
select pg_temp.cliente_diz('foto', 'Oi', interval '3 days');
select pg_temp.nos('foto', 'Olá!', interval '3 days' - interval '1 minute', false);
select pg_temp.cliente_diz('foto', null, interval '2 days', 'image');
select ok(pg_temp.esperando('foto'), 'a foto que o cliente mandou continua pedindo resposta');

-- 7. A IA prometeu voltar e o cliente agradeceu (o caso do Marcelo Xavier, 10/12).
select pg_temp.cliente('prometeu', '+5584988826706');
select pg_temp.cliente_diz('prometeu', 'Tem a certidão de uso do solo?', interval '3 days');
select pg_temp.ia('prometeu', 'respondeu', interval '3 days' - interval '1 minute',
                  pg_temp.nos('prometeu', 'Vou verificar essa informação e te retorno na sexta.',
                              interval '3 days' - interval '1 minute', true));
select pg_temp.cliente_diz('prometeu', 'Muito agradecido!', interval '2 days');
select pg_temp.ia('prometeu', 'nao_respondeu', interval '2 days' - interval '30 seconds');
select ok(pg_temp.esperando('prometeu'), 'prometemos voltar: o silêncio do Corretor não tira da espera');
select pg_temp.cliente('prometeu_ok', '+5584988826707');
select pg_temp.cliente_diz('prometeu_ok', 'Aceita permuta?', interval '3 days');
select pg_temp.nos('prometeu_ok', 'Vou confirmar com o proprietário e te retorno.', interval '3 days' - interval '1 minute', false);
select pg_temp.cliente_diz('prometeu_ok', 'Ok, obrigado', interval '2 days');
select ok(pg_temp.esperando('prometeu_ok'), 'prometemos voltar: o "ok, obrigado" segue contando como espera');

select * from finish();
rollback;
