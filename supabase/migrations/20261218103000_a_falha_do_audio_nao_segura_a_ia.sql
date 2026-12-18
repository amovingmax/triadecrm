-- =====================================================================
-- A falha da transcrição não segura a IA (18/12/2026, Imova)
--
-- O DEFEITO (achado em 18/12, ao conferir a pergunta "a IA só responde ao
-- áudio depois que alguém abre a conversa?" — não: ela respondeu sozinha aos
-- dois áudios, em 43 s e 72 s)
--   A espera do áudio da 20261217230000 seguia `ingest_dedup.processed_at` da
--   chave `transcribe_audio:<wamid>`. Essa marca nunca é gravada: o worker-wa
--   pede a transcrição sem `chave` no payload, e o worker-ai conclui (e falha)
--   pela chave `msg:<msg_id>`. Na produção, 0 de 4 pedidos de transcrição têm
--   `processed_at`. Resultado: a ramificação "falhou de vez, não espera" nunca
--   acontece, e uma transcrição que falhou deixa o cliente sem resposta por
--   `espera_audio_max_seg` (5 minutos), em vez de a IA pedir na hora para ele
--   escrever.
--
-- O QUE MUDA
--   1. `app.ia_atendente_enfileirar`: o trabalho de transcrição "ainda na fila"
--      passa a ser a mensagem em `pgmq.q_ai_jobs` (purpose `transcribe_audio`,
--      `message_id` do áudio) — o que é verdade enquanto o transcritor ouve ou
--      tenta de novo, e deixa de ser no instante em que o worker conclui ou
--      desiste. A chave em `ingest_dedup` só diz que o pedido foi feito.
--        · na fila: espera, até `espera_audio_max_seg` (300 s);
--        · pedido e fora da fila sem texto (falhou): não espera;
--        · ainda não pedido (o worker-wa baixando o áudio): até
--          `espera_audio_seg` (60 s).
--      Troca só o trecho da espera no texto da função que está no banco; se o
--      trecho não estiver lá, a migração para. O worker-wa não muda (o caminho
--      de entrada do WhatsApp é congelado).
--   O transcritor fica sempre ligado (infra/nuvem/fly.imova-transcritor.toml),
--   para o áudio não esperar a máquina ligar; isso não é do banco.
--
-- COMO DESFAZER
--   Recriar `app.ia_atendente_enfileirar` como está na 20261217230000.
--
-- Só na Imova: no banco da KOMUNE esta migração não faz nada.
-- =====================================================================

do $imova$
declare
  v_antes  text := $l$and case (select d.processed_at is null
                            from public.ingest_dedup d
                           where d.queue = 'ai_jobs'
                             and d.idempotency_key = 'transcribe_audio:' || a.wa_message_id)
                      when true  then true
                      when false then false
                      else a.created_at > now() - v_espera_audio
                    end)$l$;
  v_depois text := $l$and case
                      -- Ainda na fila: o transcritor ouvindo, ou tentando de novo.
                      when exists (select 1 from pgmq.q_ai_jobs q
                                    where q.message ->> 'purpose' = 'transcribe_audio'
                                      and q.message ->> 'message_id' = a.id::text) then true
                      -- Pedido e já fora da fila, sem texto: falhou de vez (18/12/2026).
                      when exists (select 1 from public.ingest_dedup d
                                    where d.queue = 'ai_jobs'
                                      and d.idempotency_key = 'transcribe_audio:' || a.wa_message_id) then false
                      -- Ainda não pedido: o worker-wa baixando o áudio.
                      else a.created_at > now() - v_espera_audio
                    end)$l$;
  v_def    text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A IA que atende é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- A espera do áudio segue a fila de verdade.
  v_def := pg_get_functiondef('app.ia_atendente_enfileirar(int)'::regprocedure);
  if position(v_antes in v_def) = 0 then
    raise exception 'ia_atendente_enfileirar mudou: o trecho da espera do áudio não está lá (20261218103000)';
  end if;
  execute replace(v_def, v_antes, v_depois);

  comment on function app.ia_atendente_enfileirar(int) is
    'A fila da IA que atende (Imova): conversas em que a IA atende, cuja última mensagem do cliente está parada há espera_seg (só cumprimento: espera_cumprimento_seg) e ainda sem resposta. Desde 03/12/2026 a mensagem que chegou por baixo de uma resposta da IA (escrita para uma mensagem mais velha) também entra; desde 14/12/2026, também por baixo das outras partes dela, e a IA mostra "digitando…" ao começar. Desde 17/12/2026, espera a transcrição do áudio do cliente (transcritor próprio): enquanto o trabalho está em pgmq.q_ai_jobs, até espera_audio_max_seg (300 s); ainda não pedido, até espera_audio_seg (60 s); pedido e fora da fila sem texto (falhou), não espera (18/12/2026). Pedido de corretor passa por regra; orçamento no limite passa para gente. Agendada pelo seed da Imova (bloco 12h).';

end $imova$;
