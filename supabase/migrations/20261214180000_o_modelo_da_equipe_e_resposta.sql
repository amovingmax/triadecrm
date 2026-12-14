-- =====================================================================
-- O modelo mandado por alguém da equipe conta como resposta (Imova, 14/12/2026)
-- =====================================================================
-- Pedido do dono (14/12), com o print da conversa do Daniel Rocha: o cliente
-- escreveu em 11/12 às 10h13, a janela de 24 h fechou, o Janio mandou o modelo
-- aprovado "Boa tarde!" em 14/12 às 17h04, e o aviso "Cliente ainda sem
-- resposta · Daniel Rocha ainda espera resposta, desde 11/12 às 10h13"
-- continuou aparecendo. "Sim, pode cuidar do aviso."
--
-- POR QUE: `app.esperas_de_resposta` (20261130140000) não conta mensagem do tipo
-- `template` como resposta. A regra é antiga (a do `atrasada`) e servia para o
-- modelo AUTOMÁTICO (bom-dia, primeiro contato). Mas fora da janela o modelo é o
-- único jeito de a equipe responder, e ali foi uma pessoa que mandou.
--
-- O QUE MUDA: conta como resposta o modelo com `sent_by` (mandado por alguém da
-- equipe). O modelo automático (sem pessoa) continua não contando. Uma linha só;
-- o resto da função é a de produção, sem mudança.
--
-- Vale para tudo que lê a espera: o aviso no celular e no computador
-- (`app.avisos_push_varrer_espera`, `app.esperas_da_pessoa`), o Meu dia
-- (`meu_dia_painel`, `app.conversas_esperando_gente`), o cabeçalho da conversa
-- (`conversa_esperando_desde`) e o fechamento das passagens
-- (`app.passagens_respondidas_fechar`).
--
-- Ensaio em produção (14/12): das 3 esperas abertas, sai só a do Daniel Rocha.
--
-- Só na Imova (como a 20261130140000). Custo de IA: zero.
-- COMO DESFAZER: reaplicar `app.esperas_de_resposta` da 20261130140000.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Só na Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function app.esperas_de_resposta(p_agora timestamp with time zone DEFAULT now())
 RETURNS TABLE(conversation_id uuid, organization_id uuid, assignee_id uuid, desde timestamp with time zone, minutos numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with teste as materialized (
    select app.ia_conversas_de_teste() as lista
  ),
  candidatas as materialized (
    select c.id, c.organization_id, c.contact_id, c.assignee_id, c.peer_phone_e164
      from public.conversations c
     cross join teste t
     where c.last_inbound_at > p_agora - interval '30 days'
       and c.arquivada_em is null
       and c.bloqueada_em is null
       and not (c.id = any (t.lista))
  ),
  com_espera as (
    select c.*, x.desde
      from candidatas c
      -- A última resposta do time (o critério do `atrasada`).
      cross join lateral (
        select max(r.created_at) as em
          from public.messages r
         where r.conversation_id = c.id
           and r.direction = 'out'::app.msg_direction and r.origin = 'crm'
           and r.author_kind in ('human', 'bot_ai')
           -- 14/12/2026: o modelo aprovado que uma PESSOA da equipe mandou (fora da janela
           -- de 24 h) é resposta: a vez agora é do cliente. O automático continua não contando.
           and (r.type <> 'template'::app.msg_type or r.sent_by is not null)
           and r.status <> 'failed'::app.msg_status
           and r.created_at <= p_agora
           -- 30/11/2026: a fala da IA ao passar a conversa promete um retorno, não responde.
           and not exists (select 1 from public.ia_respostas p
                            where p.message_id = r.id and p.acao = 'passou_para_pessoa')
      ) resp
      -- A última vez que a conversa foi concluída depois disso (o rastro do
      -- gatilho de `conversations` no audit_log). O "ok, obrigado" de antes de
      -- concluir não é espera: se o cliente volta a escrever, conta da volta.
      cross join lateral (
        select max((a.new_data ->> 'arquivada_em')::timestamptz) as em
          from public.audit_log a
         where a.table_name = 'conversations' and a.row_id = c.id::text
           and a.created_at > coalesce(resp.em, '-infinity'::timestamptz)
           and a.new_data ->> 'arquivada_em' is not null
      ) concl
      -- A primeira mensagem do cliente depois da resposta e da conclusão.
      cross join lateral (
        select min(m.created_at) as desde
          from public.messages m
         where m.conversation_id = c.id
           and m.direction = 'in'::app.msg_direction
           and m.created_at <= p_agora
           and m.type <> 'reaction'::app.msg_type
           and coalesce(m.tipo_na_meta, '') <> 'request_welcome'
           and m.created_at > greatest(coalesce(resp.em, '-infinity'::timestamptz),
                                       coalesce(concl.em, '-infinity'::timestamptz))
      ) x
  )
  select e.id, e.organization_id, e.assignee_id, e.desde,
         app.minutos_no_expediente(e.desde, p_agora)
    from com_espera e
   where e.desde is not null
     and app.wa_motivo_de_recusa(e.organization_id, e.contact_id, e.peer_phone_e164) is null
$function$;
$ddl$;
end
$imova$;
