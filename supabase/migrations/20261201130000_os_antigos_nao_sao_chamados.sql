-- =====================================================================
-- Os leads antigos não são chamados, nem pelo botão — só na Imova (01/12/2026)
--
-- Decisão do dono em 01/12/2026, depois de a IA passar a chamar sozinha
-- (20261201120000, no ar às 11h42): "Não devemos chamar os antigos, somente os
-- que entrarem a partir de hoje. Os que entrarem a partir de hoje deverão ser
-- chamados pela IA." e "Tira o botão dos leads antigos".
--
-- Antigo = o clique no portal antes de `ia.chamar_sozinha.desde` (a hora em que
-- a IA passou a chamar sozinha). O botão "Chamar com a IA" some desses leads na
-- tela, e o banco recusa com `lead_antigo` se alguém tentar por outro caminho.
-- Os novos continuam com o botão (para os que a IA deixa com a equipe).
--
-- O QUE ESTA MIGRAÇÃO FAZ
--   1. `app.chamado_impedimento`: a mesma de 27/11, mais `lead_antigo` (depois de
--      "já tem conversa" e "contato apagado", que dizem mais à equipe).
--   2. `public.chamar_com_ia_desde()`: a hora de corte, para a tela esconder o
--      botão (admin, gestor e SDR; o resto recebe nulo).
--
-- COMO DESFAZER (no banco da Imova): reaplicar `app.chamado_impedimento` da
-- 20261127170000 e `drop function if exists public.chamar_com_ia_desde();`.
-- =====================================================================

do $antigos$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Os leads dos portais são só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;

  execute $ddl$

create or replace function app.chamado_impedimento(p_lead uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l       public.portal_leads%rowtype;
  v_tel   text;
  v_desde timestamptz;
begin
  select * into l from public.portal_leads where id = p_lead;
  if not found or l.escondido_em is not null then
    return 'lead_nao_encontrado';
  end if;
  if l.suprimido then
    return 'suprimido';
  end if;
  if l.situacao = 'descartado' then
    return 'descartado';
  end if;
  if l.conversation_id is not null then
    return 'ja_tem_conversa';
  end if;
  if l.contato_apagado_em is not null then
    return 'contato_apagado';
  end if;
  -- 01/12/2026: o lead de antes de a IA chamar sozinha não é chamado (decisão do dono).
  select (s.value ->> 'desde')::timestamptz into v_desde
    from public.app_settings s where s.key = 'ia.chamar_sozinha';
  if v_desde is not null and coalesce(l.recebido_no_portal_em, l.recebido_em) < v_desde then
    return 'lead_antigo';
  end if;
  -- Clicou em "WhatsApp" no portal e, em até 30 min, chegou pelo WhatsApp um lead do
  -- mesmo anúncio que já tem conversa: é quase certo que é a mesma pessoa, com outro
  -- número no perfil do portal (caso real de 27/11/2026, a sala do Brisa Mall).
  if 'CLICK_WHATSAPP' = any (coalesce(l.tipos, '{}')) and exists (
       select 1 from public.portal_leads w
        where w.id <> l.id and w.conversation_id is not null and w.escondido_em is null
          and w.anuncio_id is not distinct from l.anuncio_id
          and abs(extract(epoch from (coalesce(w.recebido_no_portal_em, w.recebido_em)
                                      - coalesce(l.recebido_no_portal_em, l.recebido_em)))) <= 1800) then
    return 'provavel_mesmo_contato';
  end if;
  select nullif(btrim(k.telefone_e164), '') into v_tel from public.portal_lead_contatos k where k.lead_id = l.id;
  if v_tel is null and l.organization_id is not null then
    select d.telefone into v_tel from app.wa_destino_da_ficha(l.organization_id) d;
  end if;
  if v_tel is null then
    return 'sem_telefone';
  end if;
  return null;
end $$;
comment on function app.chamado_impedimento(uuid) is
  'Por que o lead do portal não pode ser chamado com a IA (nulo = pode): não existe ou foi escondido, suprimido, descartado, já tem conversa, contato apagado, lead antigo (clique antes de ia.chamar_sozinha.desde, decisão do dono de 01/12/2026), provável mesmo contato (clique em WhatsApp com lead do WhatsApp do mesmo anúncio em até 30 min), sem telefone.';
revoke all on function app.chamado_impedimento(uuid) from public, anon, authenticated;
grant execute on function app.chamado_impedimento(uuid) to service_role;

create or replace function public.chamar_com_ia_desde()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case when app.is_manager()
              then (select (s.value ->> 'desde')::timestamptz
                      from public.app_settings s where s.key = 'ia.chamar_sozinha') end
$$;
comment on function public.chamar_com_ia_desde() is
  'A hora em que a IA passou a chamar sozinha os leads dos portais (Imova, 01/12/2026). O botão "Chamar com a IA" só aparece para os leads com clique a partir dela. Admin, gestor e SDR; o resto recebe nulo.';
revoke all on function public.chamar_com_ia_desde() from public, anon;
grant execute on function public.chamar_com_ia_desde() to authenticated;

  $ddl$;
end $antigos$;

notify pgrst, 'reload schema';
