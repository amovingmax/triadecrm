-- =====================================================================
-- pgTAP — A IA espera o cliente terminar de escrever (migração 20261203190000)
--
-- O caso real (Mauri, 03/12/2026): "Bom dia" às 10:11:14; "Vi um anúncio..."
-- com hora do celular 10:11:39, que chegou ao banco às 10:11:42.84; a IA tinha
-- gravado "Como posso te ajudar?" às 10:11:42.14. A segunda mensagem nunca foi
-- respondida, porque a fila só olhava a última mensagem da conversa. Este
-- arquivo prova:
--
--   1. Só cumprimento é reconhecido; cumprimento com o pedido junto, não;
--   2. A mensagem que chegou por baixo da resposta da IA entra na fila, e a IA
--      pode respondê-la;
--   3. O que já funcionava fica igual: respondida não volta; aviso ou lembrete
--      da IA depois dela segura a fila; gente do time também;
--   4. Só cumprimento espera 35 s; o resto, 15 s.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 233 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(20);

insert into public.allowed_users (email, role, note) values
  ('h233.g@teste.local', 'gestor', 'pgTAP 233');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023301'::uuid, 'h233.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
delete from public.app_settings where key = 'ia.atendente';
insert into public.app_settings (key, value, description)
values ('ia.atendente',
        '{"ligada": true, "modo": "clientes", "espera_seg": 15, "espera_cumprimento_seg": 35,
          "teto_por_hora": 20, "conversas_de_teste": []}'::jsonb,
        'pgTAP 233');

create temp table t233(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t233 where chave = p_chave
$$;
create function pg_temp.conversa(p_chave text, p_tel text, p_nome text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status,
                                    last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999923300', p_tel, p_nome,
          'a0000000-0000-4000-8000-000000023301'::uuid, 'aguardando_nos', now())
  returning id into v;
  insert into t233 values (p_chave, v);
  return v;
end $$;
-- Mensagem do cliente com a hora do celular `p_seg` segundos atrás (o relógio
-- da transação não anda: a ordem de inserção é a ordem em que chegou).
create function pg_temp.dele(p_chave text, p_conv uuid, p_seg int, p_texto text) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (p_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          p_texto, 'system', 'crm', now() - make_interval(secs => p_seg))
  returning id into v;
  insert into t233 values (p_chave, v);
  return v;
end $$;
create function pg_temp.na_fila(p_conv uuid, p_msg uuid) returns boolean language sql stable as $$
  select exists (select 1 from pgmq.q_ai_jobs q
                  where q.message ->> 'purpose' = 'draft_reply'
                    and (q.message ->> 'conversation_id')::uuid = p_conv
                    and (q.message ->> 'message_id')::uuid = p_msg)
$$;
create function pg_temp.conversa_na_fila(p_conv uuid) returns boolean language sql stable as $$
  select exists (select 1 from pgmq.q_ai_jobs q
                  where q.message ->> 'purpose' = 'draft_reply'
                    and (q.message ->> 'conversation_id')::uuid = p_conv)
$$;

-- ---------------------------------------------------------------------
-- 1. Só cumprimento
-- ---------------------------------------------------------------------
select is(app.ia_so_cumprimento('Bom dia'), true, '"Bom dia" é só cumprimento');
select is(app.ia_so_cumprimento('Olá, tudo bem?'), true, '"Olá, tudo bem?" é só cumprimento');
select is(app.ia_so_cumprimento(E'Olá \nBoa tarde \nTudo bem ?!'), true,
          'cumprimento em várias linhas (o do Diogo) é só cumprimento');
select is(app.ia_so_cumprimento('Oiii 😊'), true, '"Oiii" com emoji é só cumprimento');
select is(app.ia_so_cumprimento('Bom dia, quanto custa o terreno?'), false,
          'cumprimento com o pedido junto não espera mais');
select is(app.ia_so_cumprimento('Bia tarde, Bárbara falando'), false,
          'apresentação com o nome não é tratada como só cumprimento');
select is(app.ia_so_cumprimento('Obrigada'), false, '"Obrigada" não é cumprimento');
select is(app.ia_so_cumprimento(''), false, 'texto vazio não é cumprimento');
select is(app.ia_so_cumprimento(null), false, 'sem texto não é cumprimento');

-- ---------------------------------------------------------------------
-- 2. A mensagem que chegou por baixo da resposta da IA
-- ---------------------------------------------------------------------
-- Mauri: "Bom dia" há 60 s; a IA responde; só então chega o pedido, com a hora
-- do celular de 20 s atrás (antes da resposta da IA).
select pg_temp.conversa('mauri', '+5584988823301', 'Mauri Teste');
select pg_temp.dele('m1', pg_temp.id('mauri'), 60, 'Bom dia');
select is((public.ia_atendente_responder(pg_temp.id('mauri'), pg_temp.id('m1'),
                                         'Olá, bom dia! Tudo bem? Como posso te ajudar?') ->> 'ok')::boolean,
          true, 'a IA responde o "Bom dia" (o pedido ainda não tinha chegado ao banco)');
select pg_temp.dele('m2', pg_temp.id('mauri'), 20, 'Vi um anúncio de uma casa em frente à Rota do Sol');

-- Igual, mas o cliente disse "quero falar com um corretor" por baixo.
select pg_temp.conversa('corretor', '+5584988823302', 'Caio Teste');
select pg_temp.dele('k1', pg_temp.id('corretor'), 60, 'Boa tarde');
select public.ia_atendente_responder(pg_temp.id('corretor'), pg_temp.id('k1'), 'Boa tarde! Como posso te ajudar?');
select pg_temp.dele('k2', pg_temp.id('corretor'), 20, 'Quero falar com um corretor, por favor');

-- ---------------------------------------------------------------------
-- 3. O que já funcionava
-- ---------------------------------------------------------------------
-- Respondida: a IA leu a última mensagem e respondeu.
select pg_temp.conversa('respondida', '+5584988823303', 'Rita Teste');
select pg_temp.dele('r1', pg_temp.id('respondida'), 90, 'Bom dia');
select pg_temp.dele('r2', pg_temp.id('respondida'), 60, 'Quanto custa o terreno?');
select public.ia_atendente_responder(pg_temp.id('respondida'), pg_temp.id('r2'), 'O valor é R$ 500.000.');

-- Depois da mensagem do cliente saiu um lembrete da IA (não é resposta a uma
-- mensagem mais velha): a fila não mexe, como antes.
select pg_temp.conversa('lembrete', '+5584988823304', 'Lia Teste');
select pg_temp.dele('l1', pg_temp.id('lembrete'), 60, 'Tem escritura?');
select app.ia_atendente_dizer(pg_temp.id('lembrete'), null,
                              'Ainda estou verificando. Assim que eu tiver a resposta, te retorno por aqui.',
                              'respondeu');

-- ---------------------------------------------------------------------
-- 4. Quanto ela espera
-- ---------------------------------------------------------------------
select pg_temp.conversa('cumprimento_novo', '+5584988823305', 'Bia Teste');
select pg_temp.dele('c1', pg_temp.id('cumprimento_novo'), 20, 'Bom dia, tudo bem?');
select pg_temp.conversa('cumprimento_velho', '+5584988823306', 'Gil Teste');
select pg_temp.dele('c2', pg_temp.id('cumprimento_velho'), 40, 'Olá');
select pg_temp.conversa('pergunta', '+5584988823307', 'Edu Teste');
select pg_temp.dele('p1', pg_temp.id('pergunta'), 20, 'Bom dia, quanto custa a casa da Estrela do Mar?');

select ok(app.ia_atendente_enfileirar(50) >= 1, 'a fila anda');

select is(pg_temp.na_fila(pg_temp.id('mauri'), pg_temp.id('m2')), true,
          'a mensagem que chegou por baixo da resposta da IA entra na fila');
select is((public.ia_atendente_responder(pg_temp.id('mauri'), pg_temp.id('m2'),
                                         'É a nossa casa na Av. Estrela do Mar, em Ponta Negra.') ->> 'ok')::boolean,
          true, 'e a IA consegue respondê-la');
select ok(exists (select 1 from public.ia_respostas r
                   where r.em_resposta_a = pg_temp.id('k2') and r.acao = 'passou_para_pessoa'
                     and r.prompt_version = 'regra'),
          'pedido de corretor que chegou por baixo também passa na hora, por regra');
select is(pg_temp.conversa_na_fila(pg_temp.id('respondida')), false,
          'conversa em que a IA respondeu a última mensagem fica fora da fila');
select is(pg_temp.conversa_na_fila(pg_temp.id('lembrete')), false,
          'lembrete da IA depois da mensagem segura a fila, como antes');
select is(pg_temp.conversa_na_fila(pg_temp.id('cumprimento_novo')), false,
          'só cumprimento, há 20 s: ainda espera o resto');
select is(pg_temp.na_fila(pg_temp.id('cumprimento_velho'), pg_temp.id('c2')), true,
          'só cumprimento, há 40 s: entra na fila');
select is(pg_temp.na_fila(pg_temp.id('pergunta'), pg_temp.id('p1')), true,
          'pergunta, há 20 s: entra na fila com a espera de sempre');

-- Alguém do time escreveu depois do cliente: a fila não mexe.
select pg_temp.conversa('time', '+5584988823308', 'Teo Teste');
select pg_temp.dele('t1', pg_temp.id('time'), 60, 'Boa tarde');
select public.ia_atendente_responder(pg_temp.id('time'), pg_temp.id('t1'), 'Boa tarde! Como posso te ajudar?');
select pg_temp.dele('t2', pg_temp.id('time'), 40, 'Tem foto?');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                             sent_by, wa_message_id, created_at, sent_at)
values (pg_temp.id('time'), 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
        'pgtap233 nossa', 'human', 'echo', 'a0000000-0000-4000-8000-000000023301'::uuid,
        'wamid.PGTAP233.' || gen_random_uuid(),
        now() - interval '30 seconds', now() - interval '30 seconds');
select app.ia_atendente_enfileirar(50);
select is(pg_temp.conversa_na_fila(pg_temp.id('time')), false,
          'gente do time escreveu depois do cliente: fica com o time');

select * from finish();
rollback;
