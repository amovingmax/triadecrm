-- =====================================================================
-- A IA espera o cliente terminar de escrever (03/12/2026, Imova)
--
-- O que aconteceu com 4 dos 15 clientes reais desde 17/11 (Danica, Mauri,
-- Diogo, Alinne): o cliente manda "bom dia" e, uns 20 a 25 segundos depois,
-- o que quer. A IA esperava 15 segundos, respondia "Como posso te ajudar?" e
-- a segunda mensagem ficava sem resposta; a Danica e o Mauri repetiram.
--
-- Por que a conferência de `app.ia_atendente_dizer` ("chegou mensagem nova?")
-- não pegou: a hora da mensagem do cliente (`created_at`) é a do celular dele,
-- e a Meta entrega a mensagem ao banco de 2 a 8 segundos depois (às vezes 17).
-- A do Mauri tem hora 10:11:39 e chegou às 10:11:42.84; a resposta da IA foi
-- gravada às 10:11:42.14. Quando a mensagem chegou, a resposta já tinha saído,
-- e, como a hora do celular é ANTERIOR à da resposta, a fila via a resposta da
-- IA como a última mensagem e nunca mais olhava a do cliente.
--
-- O que muda, só na fila (`app.ia_atendente_enfileirar`):
--   1. A mensagem que chegou "por baixo" da resposta da IA é respondida. A fila
--      olha a última mensagem DO CLIENTE (não a última da conversa). Se depois
--      dela só há respostas da IA que foram escritas para mensagens mais velhas
--      (a IA não a tinha lido), ela entra na fila como qualquer outra, e a IA
--      lê tudo de novo antes de responder. Se depois dela há qualquer outra
--      coisa (alguém do time, aviso, retomada, modelo), nada muda: fica como
--      era.
--   2. Só cumprimento ("bom dia", "olá, tudo bem?") espera mais:
--      `espera_cumprimento_seg` (35 s; a de sempre continua em `espera_seg`,
--      15 s). Quase sempre o resto vem logo depois, e a IA responde tudo
--      junto.
--
-- Não muda: quem a IA atende (`app.ia_atende`), o pedido de corretor, o freio
-- do orçamento, a conferência na hora de gravar, nada do que ela diz.
--
-- COMO DESFAZER: recriar `app.ia_atendente_enfileirar` como está em
-- 20261106170000 (a última mensagem da conversa, só `espera_seg`); depois
-- `drop function app.ia_so_cumprimento(text);` e
-- `update public.app_settings set value = value - 'espera_cumprimento_seg' where key = 'ia.atendente';`
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Só cumprimento?
-- ---------------------------------------------------------------------
create or replace function app.ia_so_cumprimento(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with t as (
    select btrim(regexp_replace(
             regexp_replace(lower(extensions.unaccent(coalesce(p_texto, ''))), '[^a-z]+', ' ', 'g'),
             '\s+', ' ', 'g')) as x
  )
  select t.x <> ''
     and t.x ~ '^((ola|oi+e?|opa|e ai|eai|hello|hey|salve|bom dia|boa tarde|boa noite|tudo bem|tudo bom|td bem|tudo certo|tudo joia|tudo tranquilo|como vai|como esta|blz|beleza)( |$))+$'
    from t
$$;
comment on function app.ia_so_cumprimento(text) is
  'A mensagem é só cumprimento ("bom dia", "olá, tudo bem?"), sem o que o cliente quer (03/12/2026). A fila da IA que atende espera mais por ela, porque o resto quase sempre vem logo depois.';
revoke all on function app.ia_so_cumprimento(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. A espera do cumprimento entra na configuração
-- ---------------------------------------------------------------------
-- Sem a chave, vale 35. Só acrescenta se não existir: quem já mudou, fica.
update public.app_settings
   set value = value || '{"espera_cumprimento_seg": 35}'::jsonb
 where key = 'ia.atendente'
   and not (value ? 'espera_cumprimento_seg');

-- ---------------------------------------------------------------------
-- 3. A fila
-- ---------------------------------------------------------------------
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
                and not (o.author_kind = 'bot_ai' and exists (
                      select 1 from public.ia_respostas r
                        join public.messages t on t.id = r.em_resposta_a
                       where r.message_id = o.id
                         and t.created_at < u.created_at)))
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
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.ia_atendente_enfileirar(int) is
  'A fila da IA que atende (Imova): conversas em que a IA atende, cuja última mensagem do cliente está parada há espera_seg (só cumprimento: espera_cumprimento_seg) e ainda sem resposta. Desde 03/12/2026 a mensagem que chegou por baixo de uma resposta da IA (escrita para uma mensagem mais velha) também entra. Pedido de corretor passa por regra; orçamento no limite passa para gente. Agendada pelo seed da Imova (bloco 12h).';
revoke all on function app.ia_atendente_enfileirar(int) from public, anon, authenticated;
