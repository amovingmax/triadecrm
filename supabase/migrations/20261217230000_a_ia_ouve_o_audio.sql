-- =====================================================================
-- A IA ouve o áudio do cliente (17/12/2026, Imova)
--
-- Pedido do dono: transcrever o áudio sem mandar a voz do cliente a outra
-- empresa (nem Groq, nem OpenAI). Quem ouve é o transcritor próprio
-- (`apps/transcritor`: o Whisper aberto, faster-whisper, numa máquina nossa no
-- Fly, só na rede privada). A limpeza do texto é da `transcricao-audio-imova`
-- (Haiku 5.5), e a IA que atende lê "[áudio] …" como lê o texto.
--
-- Medido antes (19/11 a 17/12): 6 áudios de clientes, nenhum transcrito; a IA
-- respondia "Daqui não consigo ouvir áudio". Na Imova o worker-ai nem pegava o
-- trabalho `transcribe_audio` (fora da lista da empresa) — isso muda no worker.
--
-- O QUE MUDA NO BANCO
--   1. `app.ia_atendente_enfileirar`: enquanto há áudio do cliente sem
--      transcrição e ainda sem resposta, a conversa não entra na fila da IA. A
--      espera segue o trabalho de transcrição daquele áudio (a chave
--      `transcribe_audio:<wamid>` em `ingest_dedup`):
--        · ainda na fila (o transcritor ouvindo, ou tentando de novo): espera,
--          até `espera_audio_max_seg` (300 s);
--        · ainda não pedido (o worker-wa baixando o áudio): espera até
--          `espera_audio_seg` (60 s);
--        · saiu da fila sem texto (falhou de vez): não espera; a IA lê
--          "[áudio sem transcrição]" e pede para ele escrever, na hora.
--      Assim a IA não responde "não consegui ouvir" a um áudio cujo texto chega
--      segundos depois. O resto da função é o da 20261214150000, sem mudança.
--   2. `public.ia_entrada_do_atendente`: o áudio que o cliente encaminhou (a
--      Meta marca `forwarded`, gravado em `messages.encaminhada`) chega à IA como
--      "[áudio encaminhado] …", para ela não tratar a fala de outra pessoa como
--      se fosse do cliente. Uma linha trocada no texto da função do banco (a da
--      20261208170000), conferida: se a linha não estiver lá, a migração para.
--
-- AJUSTE SEM DEPLOY: `ia.atendente` → `espera_audio_seg` (0 = não espera nada)
-- e `espera_audio_max_seg`.
--
-- COMO DESFAZER
--   Rápido: update public.app_settings set value = jsonb_set(value,
--   '{espera_audio_seg}', '0') where key = 'ia.atendente';
--   Inteiro: recriar `app.ia_atendente_enfileirar` como está na 20261214150000
--   e `public.ia_entrada_do_atendente` como está na 20261208170000.
--
-- Só na Imova: no banco da KOMUNE esta migração não faz nada.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A IA que atende é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function app.ia_atendente_enfileirar(p_limite int default 20)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg    jsonb := app.ia_atendente_config();
  v_espera interval := make_interval(secs => greatest(coalesce((v_cfg ->> 'espera_seg')::int, 15), 5));
  v_espera_cumprimento interval :=
    make_interval(secs => greatest(coalesce((v_cfg ->> 'espera_cumprimento_seg')::int, 35),
                                   coalesce((v_cfg ->> 'espera_seg')::int, 15), 5));
  v_ritmo  boolean := coalesce((app.ia_ritmo_config() ->> 'ligado')::boolean, true);
  -- O áudio do cliente sendo transcrito (17/12/2026): quanto a IA espera o pedido
  -- de transcrição aparecer, e até quanto espera o transcritor (0 = não espera).
  v_espera_audio interval :=
    make_interval(secs => greatest(coalesce((v_cfg ->> 'espera_audio_seg')::int, 60), 0));
  v_espera_audio_max interval :=
    case when greatest(coalesce((v_cfg ->> 'espera_audio_seg')::int, 60), 0) = 0 then interval '0'
         else make_interval(secs => greatest(coalesce((v_cfg ->> 'espera_audio_max_seg')::int, 300),
                                             coalesce((v_cfg ->> 'espera_audio_seg')::int, 60)))
    end;
  v_freio  jsonb;
  v_n      int := 0;
  x        record;
  v_r      jsonb;
begin
  if not coalesce((v_cfg ->> 'ligada')::boolean, false) then
    return 0;
  end if;

  for x in
    select c.id as conversation_id, u.id as message_id, u.body, u.type
      from public.conversations c
      -- A última mensagem DO CLIENTE (antes: a última da conversa).
      cross join lateral (
        select m.id, m.body, m.type, m.created_at
          from public.messages m
         where m.conversation_id = c.id
           and m.direction = 'in'::app.msg_direction
           and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
         order by m.created_at desc, m.id desc
         limit 1) u
     where c.last_inbound_at > now() - interval '24 hours'
       and c.channel = 'whatsapp'::app.channel
       and c.bloqueada_em is null
       and u.created_at <= now() - case when u.type = 'text'::app.msg_type and app.ia_so_cumprimento(u.body)
                                        then v_espera_cumprimento else v_espera end
       and not exists (select 1 from public.ia_respostas r where r.em_resposta_a = u.id)
       -- Depois dela, só pode haver resposta da IA que não a leu (escrita para
       -- uma mensagem mais velha). Qualquer outra saída, e a fila não mexe.
       and not exists (
             select 1 from public.messages o
              where o.conversation_id = c.id
                and o.direction = 'out'::app.msg_direction
                and o.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                and o.created_at >= u.created_at
                and not (o.author_kind = 'bot_ai' and (
                      exists (
                        select 1 from public.ia_respostas r
                          join public.messages t on t.id = r.em_resposta_a
                         where r.message_id = o.id
                           and t.created_at < u.created_at)
                      -- As outras partes da mesma resposta (14/12/2026).
                      or exists (
                        select 1 from public.ia_ritmo p
                          join public.ia_respostas r on r.id = p.resposta_id
                          join public.messages t on t.id = r.em_resposta_a
                         where p.message_id = o.id
                           and t.created_at < u.created_at))))
       -- O áudio do cliente ainda sem texto (17/12/2026): o transcritor próprio está
       -- ouvindo. A IA espera a transcrição, para ler "[áudio] …" e não "[áudio sem
       -- transcrição]". Segue o trabalho daquele áudio: na fila, espera até
       -- espera_audio_max_seg; ainda não pedido, até espera_audio_seg; saiu da fila
       -- sem texto (falhou), não espera.
       and not exists (
             select 1 from public.messages a
              where a.conversation_id = c.id
                and a.direction = 'in'::app.msg_direction
                and a.type = 'audio'::app.msg_type
                and nullif(btrim(a.transcript), '') is null
                and a.created_at > now() - v_espera_audio_max
                and not exists (select 1 from public.ia_respostas r where r.em_resposta_a = a.id)
                and case (select d.processed_at is null
                            from public.ingest_dedup d
                           where d.queue = 'ai_jobs'
                             and d.idempotency_key = 'transcribe_audio:' || a.wa_message_id)
                      when true  then true
                      when false then false
                      else a.created_at > now() - v_espera_audio
                    end)
       and app.ia_atende(c.id)
     order by u.created_at
     limit greatest(coalesce(p_limite, 20), 1)
  loop
    -- Quer corretor: avisa e passa na hora.
    if x.type = 'text'::app.msg_type and app.ia_pediu_corretor(x.body) then
      v_r := public.ia_atendente_passar(x.conversation_id, x.message_id, null,
                                        'o cliente pediu para falar com um corretor', null, 'regra');
      v_n := v_n + 1;
      continue;
    end if;

    v_freio := app.ia_pode_gastar('draft_reply');
    if not coalesce((v_freio ->> 'pode')::boolean, false) then
      v_r := public.ia_atendente_passar(x.conversation_id, x.message_id, null,
                                        'o orçamento de IA do mês chegou ao limite', null, 'regra');
      v_n := v_n + 1;
      continue;
    end if;

    perform app.esteira_enfileirar('ai_jobs',
              jsonb_build_object('purpose', 'draft_reply',
                                 'conversation_id', x.conversation_id,
                                 'message_id', x.message_id),
              'draft_reply:atender:' || x.message_id::text);
    -- A IA começou a ler: a mensagem fica lida e o cliente vê "digitando…"
    -- (uma vez por mensagem; a fila passa de novo a cada 10 s).
    if v_ritmo then
      perform app.ia_ritmo_digitando(x.conversation_id, now(), 'ia_lendo:' || x.message_id::text);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.ia_atendente_enfileirar(int) is
  'A fila da IA que atende (Imova): conversas em que a IA atende, cuja última mensagem do cliente está parada há espera_seg (só cumprimento: espera_cumprimento_seg) e ainda sem resposta. Desde 03/12/2026 a mensagem que chegou por baixo de uma resposta da IA (escrita para uma mensagem mais velha) também entra; desde 14/12/2026, também por baixo das outras partes dela, e a IA mostra "digitando…" ao começar. Desde 17/12/2026, espera a transcrição do áudio do cliente (transcritor próprio): enquanto o trabalho está na fila, até espera_audio_max_seg (300 s); ainda não pedido, até espera_audio_seg (60 s); falhou, não espera. Pedido de corretor passa por regra; orçamento no limite passa para gente. Agendada pelo seed da Imova (bloco 12h).';
revoke all on function app.ia_atendente_enfileirar(int) from public, anon, authenticated;
$ddl$;

  -- ===================================================================
  -- 2. O áudio encaminhado chega à IA como "[áudio encaminhado] …"
  -- ===================================================================
  -- A função tem 180 linhas (a conversa, a agenda, o anúncio da Meta, o canal de
  -- chegada): em vez de copiá-la, troca-se a única linha do áudio no texto que
  -- está no banco, e a migração para se a linha não estiver lá.
  declare
    v_antes  text := $l$coalesce('[áudio] ' || nullif(btrim(m.transcript), ''), '[áudio sem transcrição: não dá para ouvir]')$l$;
    v_depois text := $l$coalesce(case when m.encaminhada then '[áudio encaminhado] ' else '[áudio] ' end
                   || nullif(btrim(m.transcript), ''), '[áudio sem transcrição: não dá para ouvir]')$l$;
    v_def    text := pg_get_functiondef('public.ia_entrada_do_atendente(uuid)'::regprocedure);
  begin
    if position(v_antes in v_def) = 0 then
      raise exception 'ia_entrada_do_atendente mudou: a linha do áudio não está lá (20261217230000)';
    end if;
    execute replace(v_def, v_antes, v_depois);
  end;
end $imova$;
