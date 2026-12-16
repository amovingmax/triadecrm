-- =====================================================================
-- pgTAP — A IA só para pelo ícone (migração 20261216170000)
--
-- Pedido do usuário em 16/12/2026: "Quando a gente falar a IA não deve ser
-- desligada completamente, ela só deve ser desligada quando a gente clicar
-- no ícone para desligar ela". E, perguntado, "Quieta até a equipe
-- responder" para a passagem que a própria IA faz. Este arquivo prova:
--
--   1. O time escreveu há pouco e o cliente respondeu: a IA atende;
--   2. O time foi o último a escrever: a tela diz que a IA atende;
--   3. A IA passou para a equipe há pouco: quieta enquanto o time não responde;
--   4. O time respondeu depois da passagem: a IA volta;
--   5. Mensagem do time de ANTES da passagem, ou que falhou, não conta;
--   6. Ninguém respondeu e o cliente escreve 24 h depois: a IA volta;
--   7. O ícone (parada por uma pessoa): continua parada, com o time
--      escrevendo ou não;
--   8. A fila pega quem o time atendia e deixa de fora a passagem sem resposta.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 266 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(13);

insert into public.allowed_users (email, role, note) values
  ('h266.g@teste.local', 'gestor', 'pgTAP 266');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026601'::uuid, 'h266.g@teste.local', '{"full_name":"Gil Gestor"}');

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
        '{"ligada": true, "modo": "clientes", "espera_seg": 15, "teto_por_hora": 20,
          "conversas_de_teste": []}'::jsonb,
        'pgTAP 266');

create temp table t266(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t266 where chave = p_chave
$$;
create function pg_temp.conversa(p_chave text, p_tel text, p_nome text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status,
                                    last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999926600', p_tel, p_nome,
          'a0000000-0000-4000-8000-000000026601'::uuid, 'aguardando_nos', now())
  returning id into v;
  insert into t266 values (p_chave, v);
  return v;
end $$;
-- Mensagem do cliente, há `p_horas` horas.
create function pg_temp.dele(p_conv uuid, p_horas numeric, p_texto text) returns void language sql as $$
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (p_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          p_texto, 'system', 'crm', now() - make_interval(secs => (p_horas * 3600)::int))
$$;
-- Mensagem de gente do time, há `p_horas` horas, com a situação dada.
create function pg_temp.nossa(p_conv uuid, p_horas numeric, p_status app.msg_status default 'sent')
returns void language sql as $$
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               sent_by, wa_message_id, error_code, created_at, sent_at)
  values (p_conv, 'out'::app.msg_direction, 'text'::app.msg_type, p_status,
          'pgtap266 nossa', 'human', 'echo', 'a0000000-0000-4000-8000-000000026601'::uuid,
          'wamid.PGTAP266.' || gen_random_uuid(),
          case when p_status = 'failed' then 'pgtap266' end,
          now() - make_interval(secs => (p_horas * 3600)::int),
          now() - make_interval(secs => (p_horas * 3600)::int))
$$;
-- A IA passou para a equipe há `p_horas` horas (parada, sem pessoa).
create function pg_temp.passou(p_conv uuid, p_horas numeric) returns void language sql as $$
  insert into public.ia_atendimento (conversation_id, estado, motivo, mudou_por, mudou_em)
  values (p_conv, 'parada', 'pgTAP 266: passou para a equipe', null,
          now() - make_interval(secs => (p_horas * 3600)::int))
$$;

-- ---------------------------------------------------------------------
-- 1 e 2. Mensagem do time não cala a IA
-- ---------------------------------------------------------------------
select pg_temp.conversa('falou', '+5584988826601', 'Fábio Falou');
select pg_temp.dele(pg_temp.id('falou'), 0.2, 'Onde fica o terreno?');
select pg_temp.nossa(pg_temp.id('falou'), 0.1);
select is(app.ia_atende(pg_temp.id('falou')), true,
          'o time escreveu há 6 min: a IA continua atendendo');
select pg_temp.dele(pg_temp.id('falou'), 0.01, 'E aceita proposta?');
select is(app.ia_atende(pg_temp.id('falou')), true,
          'o cliente responde o time: a IA responde');

select pg_temp.conversa('ultimo', '+5584988826602', 'Ugo Último');
select pg_temp.dele(pg_temp.id('ultimo'), 1, 'Bom dia');
select pg_temp.nossa(pg_temp.id('ultimo'), 0.5);
select is(app.ia_atende(pg_temp.id('ultimo')), true,
          'o time foi o último a escrever: a tela diz que a IA atende');

-- ---------------------------------------------------------------------
-- 3 e 4. A passagem da IA: quieta até o time responder
-- ---------------------------------------------------------------------
select pg_temp.conversa('passou', '+5584988826603', 'Paula Passou');
select pg_temp.dele(pg_temp.id('passou'), 3.1, 'Tem escritura?');
select pg_temp.passou(pg_temp.id('passou'), 3);
select pg_temp.dele(pg_temp.id('passou'), 0.01, 'Alguém vai me responder?');
select is(app.ia_atende(pg_temp.id('passou')), false,
          'a IA passou há 3 h e o time não respondeu: quieta');
select pg_temp.nossa(pg_temp.id('passou'), 0.005);
select is(app.ia_atende(pg_temp.id('passou')), true,
          'o time respondeu depois da passagem: a IA volta');

-- ---------------------------------------------------------------------
-- 5. O que não conta como resposta do time
-- ---------------------------------------------------------------------
select pg_temp.conversa('antes', '+5584988826604', 'Ana Antes');
select pg_temp.dele(pg_temp.id('antes'), 5, 'Oi');
select pg_temp.nossa(pg_temp.id('antes'), 4);
select pg_temp.passou(pg_temp.id('antes'), 3);
select pg_temp.dele(pg_temp.id('antes'), 0.01, 'E aí?');
select is(app.ia_atende(pg_temp.id('antes')), false,
          'mensagem do time de antes da passagem não conta');
select pg_temp.nossa(pg_temp.id('antes'), 0.005, 'failed');
select is(app.ia_atende(pg_temp.id('antes')), false,
          'mensagem do time que falhou não conta');

-- ---------------------------------------------------------------------
-- 6. Ninguém respondeu e as 24 h passaram
-- ---------------------------------------------------------------------
select pg_temp.conversa('velha', '+5584988826605', 'Vera Velha');
select pg_temp.dele(pg_temp.id('velha'), 26, 'Quero visitar');
select pg_temp.passou(pg_temp.id('velha'), 25);
select pg_temp.dele(pg_temp.id('velha'), 0.01, 'Oi de novo');
select is(app.ia_atende(pg_temp.id('velha')), true,
          'a IA passou há 25 h, ninguém respondeu, o cliente escreve: a IA volta');

-- ---------------------------------------------------------------------
-- 7. O ícone
-- ---------------------------------------------------------------------
select pg_temp.conversa('icone', '+5584988826606', 'Ivo Ícone');
select pg_temp.dele(pg_temp.id('icone'), 100, 'Oi');
insert into public.ia_atendimento (conversation_id, estado, motivo, mudou_por, mudou_em)
values (pg_temp.id('icone'), 'parada', 'falando errado', 'a0000000-0000-4000-8000-000000026601'::uuid,
        now() - interval '90 hours');
select pg_temp.dele(pg_temp.id('icone'), 0.01, 'Oi de novo');
select is(app.ia_atende(pg_temp.id('icone')), false,
          'parada pelo ícone há 90 h: continua parada');
select pg_temp.nossa(pg_temp.id('icone'), 0.005);
select is(app.ia_atende(pg_temp.id('icone')), false,
          'parada pelo ícone: o time escrever não religa a IA');

-- ---------------------------------------------------------------------
-- 8. A fila
-- ---------------------------------------------------------------------
-- O cliente de 'falou' e de 'passou' escreveu há 36 s: passou da espera de 15 s.
select ok(app.ia_atendente_enfileirar(50) >= 1, 'a fila anda');
select ok(exists (select 1 from pgmq.q_ai_jobs q
                   where q.message ->> 'purpose' = 'draft_reply'
                     and (q.message ->> 'conversation_id')::uuid = pg_temp.id('falou')),
          'o cliente que o time atendia entra na fila da IA');
select ok(not exists (select 1 from pgmq.q_ai_jobs q
                       where (q.message ->> 'conversation_id')::uuid
                             in (pg_temp.id('antes'), pg_temp.id('icone'))),
          'a passagem sem resposta do time e a conversa parada pelo ícone ficam fora da fila');

select * from finish();
rollback;
