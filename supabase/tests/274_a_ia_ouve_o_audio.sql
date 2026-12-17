-- =====================================================================
-- pgTAP — A IA ouve o áudio do cliente (migração 20261217230000)
--
-- O transcritor próprio (Whisper aberto, numa máquina nossa) leva alguns
-- segundos para ouvir. A IA que atende não pode responder antes, ou lê
-- "[áudio sem transcrição]" e pede para o cliente escrever. Este arquivo prova:
--
--   1. Áudio sem texto, recente: a conversa espera (não entra na fila);
--   2. Áudio já transcrito: entra;
--   3. Áudio sem texto há mais de espera_audio_seg: entra (a IA não fica muda);
--   4. Áudio sem texto seguido de texto do cliente: ainda espera, para ler junto;
--   5. Áudio antigo que a IA já respondeu não segura a fila;
--   6. espera_audio_seg = 0 desliga a espera.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 274 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(8);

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
          "espera_audio_seg": 120, "teto_por_hora": 20, "conversas_de_teste": []}'::jsonb,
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
                             p_audio boolean default false, p_transcricao text default null) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, transcript,
                               author_kind, origin, created_at)
  values (p_conv, 'in'::app.msg_direction,
          case when p_audio then 'audio'::app.msg_type else 'text'::app.msg_type end,
          'received'::app.msg_status, case when p_audio then null else p_texto end, p_transcricao,
          'system', 'crm', now() - make_interval(secs => p_seg))
  returning id into v;
  insert into t274 values (p_chave, v);
  return v;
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

-- 6. espera_audio_seg = 0: sem espera.
update public.app_settings set value = jsonb_set(value, '{espera_audio_seg}', '0')
 where key = 'ia.atendente';
select ok(app.ia_atendente_enfileirar(50) >= 1, 'a fila anda de novo');
select is(pg_temp.conversa_na_fila(pg_temp.id('ouvindo')), true,
          'espera_audio_seg = 0 desliga a espera');

select * from finish();
rollback;
