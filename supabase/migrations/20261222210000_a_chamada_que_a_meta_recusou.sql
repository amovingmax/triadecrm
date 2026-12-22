-- =====================================================================
-- A chamada que a Meta recusou volta para a equipe — só na Imova (22/12/2026)
--
-- O DEFEITO. Quando a IA chama sozinha um lead do portal, o lead vira "Em
-- atendimento" assim que a mensagem entra na fila. Se a Meta recusa o envio
-- depois (em 07/12 foi o pagamento da conta, erro 131042), ninguém recebeu nada,
-- mas o lead continuava "Em atendimento", com a chamada marcada como enviada:
-- parecia atendido, e saía da vista de quem chama.
--
-- O QUE MUDA. A mesma rotina que chama (a cada minuto) confere as chamadas dos
-- últimos 30 dias. A que falhou vira 'desistiu' (motivo `meta_recusou`) e o lead
-- volta a "Novo", se ninguém mexeu nele e a pessoa não escreveu depois. A ficha
-- ganha a anotação com o erro.
--
-- Não tenta de novo sozinha: cada tentativa é uma mensagem paga, e o erro mais
-- comum (pagamento, número sem WhatsApp) se repetiria. Nada é enviado, nenhuma IA
-- é chamada; o caminho do WhatsApp não muda.
--
-- KOMUNE: nada.
--
-- COMO DESFAZER: tirar o `perform app.chamadas_que_a_meta_recusou()` de
-- app.chamar_sozinha_rodar e dropar a função.
-- =====================================================================

do $x$
declare
  v_def   text;
  v_velho text := E'  for r in\n    select l.id\n      from public.portal_leads l\n      left join public.portal_lead_chamadas_sozinhas s';
  v_n     int;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A chamada sozinha é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  execute $ddl$
create or replace function app.chamadas_que_a_meta_recusou()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r    record;
  v_n  int := 0;
  v_ok boolean;
begin
  for r in
    select s.lead_id, s.message_id, s.conversation_id, m.organization_id, m.error_code,
           coalesce(m.failed_at, m.created_at) as falhou_em, m.created_at
      from public.portal_lead_chamadas_sozinhas s
      join public.messages m on m.id = s.message_id
     where s.situacao = 'enviado'
       and s.ultima_em > now() - interval '30 days'
       and m.status = 'failed'::app.msg_status
     order by s.ultima_em
     limit 20
  loop
    update public.portal_lead_chamadas_sozinhas
       set situacao = 'desistiu', motivo = 'meta_recusou', proxima_em = null
     where lead_id = r.lead_id and situacao = 'enviado';

    -- Volta a "Novo" só o que ninguém mexeu, e só se a conversa parou na recusa: se
    -- a pessoa escreveu, ou alguma mensagem chegou nela depois, está em atendimento.
    update public.portal_leads l
       set situacao = 'novo', situacao_em = now(), situacao_por = null
     where l.id = r.lead_id
       and l.situacao = 'em_atendimento'
       and l.responsavel_id is null and l.situacao_por is null
       and not exists (select 1 from public.messages x
                        where x.conversation_id = r.conversation_id
                          and x.id <> r.message_id
                          and x.created_at >= r.created_at
                          and x.status <> 'failed'::app.msg_status);
    v_ok := found;

    if r.organization_id is not null then
      insert into public.activities (type, organization_id, deal_id, user_id, author_kind, body, metadata, occurred_at)
      values ('system', r.organization_id, app.wa_negocio_da_ficha(r.organization_id), null, 'system',
              'A mensagem automática para este lead do portal não chegou: a Meta recusou o envio'
              || case when r.error_code = '131042' then ' (problema no pagamento da conta da Meta)'
                      when r.error_code = '131026' then ' (o número não recebe WhatsApp)'
                      when r.error_code is not null then ' (erro ' || r.error_code || ')' else '' end
              || case when v_ok then '. O lead voltou para Novo.' else '.' end,
              jsonb_build_object('origin', 'chamada_recusada', 'portal_lead_id', r.lead_id,
                                 'message_id', r.message_id, 'error_code', r.error_code),
              r.falhou_em);
    end if;
    insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, old_data, new_data)
    values (null, 'system', 'UPDATE', 'portal_leads', r.lead_id::text,
            jsonb_build_object('chamada_sozinha', 'enviado'),
            jsonb_build_object('chamada_sozinha', 'meta_recusou', 'voltou_para_novo', v_ok,
                               'message_id', r.message_id, 'error_code', r.error_code));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$
$ddl$;
  execute 'revoke all on function app.chamadas_que_a_meta_recusou() from public, anon, authenticated';
  execute $c$comment on function app.chamadas_que_a_meta_recusou() is
    'Só Imova: a chamada automática do lead do portal que a Meta recusou (messages.status = failed) vira desistiu/meta_recusou e o lead volta a Novo, se ninguém mexeu. Não envia nada.'$c$;

  v_def := pg_get_functiondef('app.chamar_sozinha_rodar()'::regprocedure);
  v_n := (length(v_def) - length(replace(v_def, v_velho, ''))) / length(v_velho);
  if v_n <> 1 then
    raise exception 'app.chamar_sozinha_rodar mudou: achei % vezes o começo do laço (esperava 1)', v_n;
  end if;
  execute replace(v_def, v_velho,
    E'  -- 22/12/2026: a chamada que a Meta recusou volta para a equipe (não envia nada).\n'
    || E'  begin\n    perform app.chamadas_que_a_meta_recusou();\n'
    || E'  exception when others then\n    v_erros := v_erros + 1;\n'
    || E'    raise warning ''chamadas_que_a_meta_recusou: % (%)'', sqlerrm, sqlstate;\n  end;\n\n'
    || v_velho);
end $x$;
