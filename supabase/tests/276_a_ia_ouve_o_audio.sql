-- =====================================================================
-- pgTAP — A IA ouve o áudio do cliente (migrações 20261217230000 e 20261218103000)
--
-- O transcritor próprio (Whisper aberto, numa máquina nossa) leva alguns
-- segundos para ouvir. A IA que atende não pode responder antes, ou lê
-- "[áudio sem transcrição]" e pede para o cliente escrever. Este arquivo prova:
--
--   1. Áudio sem texto, recente, transcrição ainda não pedida: espera;
--   2. Áudio já transcrito: entra;
--   3. Áudio sem texto há mais de espera_audio_seg e nunca pedido: entra (a IA não fica muda);
--   4. Áudio sem texto seguido de texto do cliente: ainda espera, para ler junto;
--   5. Áudio antigo que a IA já respondeu não segura a fila;
--   6. Transcrição na fila há 200 s (mais que espera_audio_seg): ainda espera;
--   7. Transcrição que saiu da fila sem texto (falhou): não espera — mesmo com a
--      chave em `ingest_dedup` sem `processed_at`, como na produção (20261218103000);
--   8. Na fila há mais de espera_audio_max_seg: entra;
--   9. espera_audio_seg = 0 desliga a espera;
--  10. A IA lê "[áudio encaminhado] …" no áudio que o cliente encaminhou.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 276 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(13);

insert into public.allowed_users (email, role, note) values
  ('h274.g@teste.local', 'gestor', 'pgTAP 274');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000027401'::uuid, 'h274.g@teste.local', '{"full_name":"Gil Gestor"}');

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
          "espera_audio_seg": 60, "espera_audio_max_seg": 300, "teto_por_hora": 20, "conversas_de_teste": []}'::jsonb,
        'pgTAP 274');

create temp table t274(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t274 where chave = p_chave
$$;
create function pg_temp.conversa(p_chave text, p_tel text, p_nome text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status,
                                    last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999927400', p_tel, p_nome,
          'a0000000-0000-4000-8000-000000027401'::uuid, 'aguardando_nos', now())
  returning id into v;
  insert into t274 values (p_chave, v);
  return v;
end $$;
-- Mensagem do cliente `p_seg` segundos atrás: texto, ou áudio (com ou sem transcrição).
create function pg_temp.dele(p_chave text, p_conv uuid, p_seg int, p_texto text,
                             p_audio boolean default false, p_transcricao text default null,
                             p_encaminhada boolean default false) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, transcript,
                               author_kind, origin, created_at, wa_message_id, encaminhada)
  values (p_conv, 'in'::app.msg_direction,
          case when p_audio then 'audio'::app.msg_type else 'text'::app.msg_type end,
          'received'::app.msg_status, case when p_audio then null else p_texto end, p_transcricao,
          'system', 'crm', now() - make_interval(secs => p_seg), 'wamid.t274.' || p_chave, p_encaminhada)
  returning id into v;
  insert into t274 values (p_chave, v);
  return v;
end $$;
-- O trabalho de transcrição do áudio, como o worker-wa o pede (`transcribe_audio:<wamid>`).
-- Como na produção: a chave em `ingest_dedup` fica com `processed_at` nulo para sempre
-- (o worker-ai conclui pela chave `msg:<msg_id>`), e o que diz "ainda na fila" é a
-- mensagem em `pgmq.q_ai_jobs` (20261218103000).
create function pg_temp.transcricao(p_chave text, p_saiu boolean) returns void language plpgsql as $$
begin
  insert into public.ingest_dedup (queue, idempotency_key, msg_id, processed_at)
  values ('ai_jobs', 'transcribe_audio:wamid.t274.' || p_chave, 1, null);
  if not p_saiu then
    perform pgmq.send('ai_jobs', jsonb_build_object('purpose', 'transcribe_audio',
                                                    'message_id', pg_temp.id(p_chave)));
  end if;
end $$;
create function pg_temp.conversa_na_fila(p_conv uuid) returns boolean language sql stable as $$
  select exists (select 1 from pgmq.q_ai_jobs q
                  where q.message ->> 'purpose' = 'draft_reply'
                    and (q.message ->> 'conversation_id')::uuid = p_conv)
$$;

-- 1. Áudio sem texto, de 30 s atrás: o transcritor ainda está ouvindo.
select pg_temp.conversa('ouvindo', '+5584988827401', 'Ana Teste');
select pg_temp.dele('a1', pg_temp.id('ouvindo'), 30, null, true);

-- 2. Áudio de 30 s atrás, já transcrito.
select pg_temp.conversa('transcrito', '+5584988827402', 'Beto Teste');
select pg_temp.dele('b1', pg_temp.id('transcrito'), 30, null, true, 'Quanto custa o terreno de Pipa?');

-- 3. Áudio sem texto de 200 s atrás: passou da espera, a IA responde como antes.
select pg_temp.conversa('passou', '+5584988827403', 'Caio Teste');
select pg_temp.dele('c1', pg_temp.id('passou'), 200, null, true);

-- 4. Áudio sem texto de 40 s atrás e, depois, um texto de 20 s atrás.
select pg_temp.conversa('audio_e_texto', '+5584988827404', 'Dani Teste');
select pg_temp.dele('d1', pg_temp.id('audio_e_texto'), 40, null, true);
select pg_temp.dele('d2', pg_temp.id('audio_e_texto'), 20, 'É esse o terreno?');

-- 5. Áudio sem texto de 90 s atrás que a IA já respondeu; depois, texto novo.
select pg_temp.conversa('respondido', '+5584988827405', 'Edu Teste');
select pg_temp.dele('e1', pg_temp.id('respondido'), 90, null, true);
select public.ia_atendente_responder(pg_temp.id('respondido'), pg_temp.id('e1'),
                                     'Não consegui ouvir. Pode me escrever?');
select pg_temp.dele('e2', pg_temp.id('respondido'), 20, 'Quero saber o preço do lote');

-- 6. Áudio sem texto de 200 s atrás, transcrição ainda na fila (tentando de novo).
select pg_temp.conversa('na_fila', '+5584988827406', 'Fabi Teste');
select pg_temp.dele('f1', pg_temp.id('na_fila'), 200, null, true);
select pg_temp.transcricao('f1', false);

-- 7. Áudio sem texto de 20 s atrás, transcrição que já saiu da fila (falhou de vez).
select pg_temp.conversa('falhou', '+5584988827407', 'Gabi Teste');
select pg_temp.dele('g1', pg_temp.id('falhou'), 20, null, true);
select pg_temp.transcricao('g1', true);

-- 8. Áudio sem texto de 400 s atrás, transcrição ainda na fila: passou do teto.
select pg_temp.conversa('teto', '+5584988827408', 'Hugo Teste');
select pg_temp.dele('h1', pg_temp.id('teto'), 400, null, true);
select pg_temp.transcricao('h1', false);

select ok(app.ia_atendente_enfileirar(50) >= 1, 'a fila anda');

select is(pg_temp.conversa_na_fila(pg_temp.id('ouvindo')), false,
          'áudio recente sem texto: a IA espera a transcrição');
select is(pg_temp.conversa_na_fila(pg_temp.id('transcrito')), true,
          'áudio já transcrito: a IA responde');
select is(pg_temp.conversa_na_fila(pg_temp.id('passou')), true,
          'áudio sem texto há mais de espera_audio_seg: a IA não fica muda');
select is(pg_temp.conversa_na_fila(pg_temp.id('audio_e_texto')), false,
          'áudio sem texto seguido de texto: espera, para ler os dois juntos');
select is(pg_temp.conversa_na_fila(pg_temp.id('respondido')), true,
          'áudio antigo que a IA já respondeu não segura a fila');
select is(pg_temp.conversa_na_fila(pg_temp.id('na_fila')), false,
          'transcrição ainda na fila: a IA espera, mesmo passado espera_audio_seg');
select is(pg_temp.conversa_na_fila(pg_temp.id('falhou')), true,
          'transcrição que falhou: a IA não espera');
select is(pg_temp.conversa_na_fila(pg_temp.id('teto')), true,
          'na fila há mais de espera_audio_max_seg: a IA não fica muda');

-- 6. espera_audio_seg = 0: sem espera.
update public.app_settings set value = jsonb_set(value, '{espera_audio_seg}', '0')
 where key = 'ia.atendente';
select ok(app.ia_atendente_enfileirar(50) >= 1, 'a fila anda de novo');
select is(pg_temp.conversa_na_fila(pg_temp.id('ouvindo')) and pg_temp.conversa_na_fila(pg_temp.id('na_fila')),
          true, 'espera_audio_seg = 0 desliga a espera');

-- 10. O áudio encaminhado, na entrada da IA.
select pg_temp.conversa('encaminhado', '+5584988827409', 'Iara Teste');
select pg_temp.dele('i1', pg_temp.id('encaminhado'), 30, null, true, 'O lote fica perto da praia?', true);
select pg_temp.dele('i2', pg_temp.id('encaminhado'), 20, null, true, 'Quero ver esse terreno');
select is((select m ->> 'texto' from jsonb_array_elements(
             public.ia_entrada_do_atendente(pg_temp.id('encaminhado')) -> 'mensagens') m
            where (m ->> 'id')::uuid = pg_temp.id('i1')),
          '[áudio encaminhado] O lote fica perto da praia?',
          'o áudio encaminhado chega à IA como "[áudio encaminhado] …"');
select is((select m ->> 'texto' from jsonb_array_elements(
             public.ia_entrada_do_atendente(pg_temp.id('encaminhado')) -> 'mensagens') m
            where (m ->> 'id')::uuid = pg_temp.id('i2')),
          '[áudio] Quero ver esse terreno',
          'o áudio do próprio cliente continua "[áudio] …"');

select * from finish();
rollback;
