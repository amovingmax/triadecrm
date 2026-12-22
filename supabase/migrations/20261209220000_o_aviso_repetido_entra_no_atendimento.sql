-- =====================================================================
-- O aviso repetido da mesma pessoa entra no atendimento (Imova, 09/12/2026)
--
-- Caso real: a Raissa tocou em "ver telefone" (15h45) e mandou o chat da OLX
-- (15h46) no mesmo anúncio. A IA chamou pelo primeiro aviso, que ficou "em
-- atendimento" e ligado à conversa. O segundo foi recusado com
-- `ja_fala_com_esse_numero` (certo: não chamar duas vezes), mas ficou em
-- "novo", sem conversa, e a lista mostrava "Sem resposta" enquanto a IA já
-- conversava com ela.
--
-- Agora, quando a IA desiste porque o número já conversa com a Imova, o aviso
-- vai na hora para essa conversa (a de mensagem mais recente desde 24 h antes
-- do clique, o mesmo critério do impedimento) e passa a "em atendimento", sem
-- pessoa como responsável, como no aviso chamado. A ficha vem da conversa se o
-- aviso não tinha. Fica no audit_log.
--
-- Os avisos que já ficaram assim desde a chave ligada (01/12) são acertados
-- uma vez aqui, se ainda estiverem em "novo".
--
-- Só banco: o site e o worker não mudam.
--
-- COMO DESFAZER: drop trigger portal_lead_chamadas_sozinhas_aviso_repetido on
-- public.portal_lead_chamadas_sozinhas; drop function
-- app.chamadas_sozinhas_aviso_repetido(); drop function app.aviso_repetido_ligar(uuid).
-- Os avisos acertados voltam pelo audit_log (new_data ->> 'aviso_repetido_no_atendimento').
-- =====================================================================

-- GUARDA (22/12/2026): o corpo só roda fora da KOMUNE. Ele lê `portal_leads`, que só
-- existe na Imova, e sem a guarda a migração quebrava a publicação do banco da
-- KOMUNE. Nada muda onde ela já foi aplicada.

do $so_imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice '20261209220000 é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;
  execute $corpo$
create or replace function app.aviso_repetido_ligar(p_lead uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l       public.portal_leads%rowtype;
  v_tel   text;
  v_conv  uuid;
  v_org   uuid;
begin
  select * into l from public.portal_leads where id = p_lead for update;
  if not found or l.situacao is distinct from 'novo' then
    return null;
  end if;
  select nullif(btrim(k.telefone_e164), '') into v_tel
    from public.portal_lead_contatos k where k.lead_id = l.id;
  if v_tel is null then
    return null;
  end if;

  select c.id, c.organization_id into v_conv, v_org
    from public.conversations c
   where c.channel = 'whatsapp'::app.channel and c.peer_phone_e164 = v_tel
     and exists (select 1 from public.messages m
                  where m.conversation_id = c.id
                    and m.created_at >= coalesce(l.recebido_no_portal_em, l.recebido_em) - interval '24 hours')
   order by c.last_message_at desc nulls last, c.created_at desc
   limit 1;
  if v_conv is null then
    return null;
  end if;

  update public.portal_leads
     set conversation_id = coalesce(conversation_id, v_conv),
         organization_id = coalesce(organization_id, v_org),
         situacao        = 'em_atendimento',
         situacao_em     = now(),
         situacao_por    = null
   where id = l.id;

  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, old_data, new_data)
  values (null, 'system', 'UPDATE', 'portal_leads', l.id::text,
          jsonb_build_object('situacao', l.situacao, 'conversation_id', l.conversation_id),
          jsonb_build_object('aviso_repetido_no_atendimento', true,
                             'situacao', 'em_atendimento',
                             'conversation_id', coalesce(l.conversation_id, v_conv)));
  return coalesce(l.conversation_id, v_conv);
end $$;
comment on function app.aviso_repetido_ligar(uuid) is
  'O aviso do Grupo OLX de quem já conversa com a Imova (Imova, 09/12/2026): ainda em "novo", vai para a conversa de WhatsApp do mesmo telefone com mensagem desde 24 h antes do clique (a mais recente) e passa a "em atendimento", sem pessoa como responsável; a ficha vem da conversa se o aviso não tinha. Devolve a conversa, ou nulo quando não há o que ligar. Chamada quando a IA desiste de chamar com ja_fala_com_esse_numero.';
revoke all on function app.aviso_repetido_ligar(uuid) from public, anon, authenticated;

-- Quando o relógio da IA registra a desistência por "já conversa", liga o aviso.
-- Uma falha aqui não pode desfazer o registro (o lead voltaria à fila a cada minuto).
create or replace function app.chamadas_sozinhas_aviso_repetido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.situacao = 'desistiu' and new.motivo = 'ja_fala_com_esse_numero'
     and (tg_op = 'INSERT' or old.situacao is distinct from new.situacao
          or old.motivo is distinct from new.motivo) then
    begin
      perform app.aviso_repetido_ligar(new.lead_id);
    exception when others then
      raise warning 'aviso_repetido_ligar (%): % (%)', new.lead_id, sqlerrm, sqlstate;
    end;
  end if;
  return new;
end $$;
revoke all on function app.chamadas_sozinhas_aviso_repetido() from public, anon, authenticated;

drop trigger if exists portal_lead_chamadas_sozinhas_aviso_repetido on public.portal_lead_chamadas_sozinhas;
create trigger portal_lead_chamadas_sozinhas_aviso_repetido
  after insert or update of situacao, motivo on public.portal_lead_chamadas_sozinhas
  for each row execute function app.chamadas_sozinhas_aviso_repetido();

-- Os que já ficaram para trás (desde a chave ligada em 01/12/2026).
select app.aviso_repetido_ligar(s.lead_id)
  from public.portal_lead_chamadas_sozinhas s
  join public.portal_leads l on l.id = s.lead_id
 where s.situacao = 'desistiu' and s.motivo = 'ja_fala_com_esse_numero'
   and l.situacao = 'novo';
  $corpo$;
end
$so_imova$;
