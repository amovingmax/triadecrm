-- =====================================================================
-- Leads com situação real (Imova, 10/12/2026)
-- =====================================================================
-- Item 6 da varredura de 09/12/2026 ("pode montar", 10/12). Na aba Anúncios →
-- Leads, 7 leads apareciam como "Novo" e contavam no número do menu sem que
-- nada fosse acontecer com eles (todos de antes de 01/12, quando o CRM deixou
-- de chamar lead antigo); "Respondido" era o fim da linha (não dizia se a
-- pessoa marcou visita, desistiu ou fechou); a mesma pessoa aparecia em várias
-- linhas; e as conversas de teste do Janio com a IA apareciam como leads.
--
-- A view `portal_leads_na_lista` é a da 20261209240000 com:
--   * a coluna `telefone_no_portal` (a da 20261208210000, que ficou na branch
--     "uma linha por pessoa" e entra aqui, depois da view de 09/12);
--   * situação `sem_retorno` (só na lista, nada é gravado): o lead ANTIGO
--     (clique antes de `ia.chamar_sozinha.desde`) em "novo", sem responsável e
--     sem resposta. Coluna `sem_retorno_motivo` = 'antigo'. Sai do número do
--     menu (que conta "novo") e continua contando nos anúncios;
--   * as colunas `etapa_slug`, `etapa_nome`, `negocio_status` e `motivo_perda`:
--     onde a pessoa está no funil de Clientes (o negócio mais recente da ficha);
--     a tela mostra Visita marcada, Visita realizada, Proposta, Negócio fechado
--     ou Não quis (com o motivo do "Como ficou?");
--   * na Imova, a conversa de treino e as de teste da IA deixam de aparecer
--     (na KOMUNE essas funções não existem e o filtro fica de fora).
-- Uma vez, só na Imova: o aviso de teste "fsdf fdsdfsd" (27/11, e-mail
-- dasdas@fsljksdf.com) é escondido (`escondido_em`, com o motivo), sem apagar.
--
-- Nada vai ao cliente; nenhuma IA é chamada; nenhum webhook ou aviso muda.
--
-- COMO DESFAZER: `drop view public.portal_leads_na_lista` e reaplicar o bloco
-- da view da 20261209240000 (o `create or replace` não tira coluna), com o
-- comentário e os grants dela; `update public.portal_leads set escondido_em =
-- null, motivo_escondido = null where id = 'b425fd46-7564-49dd-bde7-32937eb9b751'`.
-- =====================================================================

-- GUARDA (22/12/2026): o corpo só roda fora da KOMUNE. Ele lê `portal_leads`, que só
-- existe na Imova, e sem a guarda a migração quebrava a publicação do banco da
-- KOMUNE. Nada muda onde ela já foi aplicada.

do $so_imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice '20261210160000 é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;
  execute $corpo$
do $leads$
declare
  v_imova boolean := (select i.empresa from app.identidade i) is distinct from 'komune';
begin
  execute replace($view$
create or replace view public.portal_leads_na_lista
with (security_barrier = true, security_invoker = false) as
with todos as (
  select l.*, k.nome as k_nome, k.telefone_e164 as k_tel, k.email as k_email,
         coalesce(l.recebido_no_portal_em, l.recebido_em) as clicou_em,
         (l.situacao <> 'novo' or l.responsavel_id is not null) as mexido,
         -- 10/12/2026: antes da hora em que a IA passou a chamar sozinha (01/12).
         coalesce(coalesce(l.recebido_no_portal_em, l.recebido_em)
                  < (select (s.value ->> 'desde')::timestamptz from public.app_settings s
                      where s.key = 'ia.chamar_sozinha'), false) as antigo
    from public.portal_leads l
    left join public.portal_lead_contatos k on k.lead_id = l.id
   where (select app.is_manager())
     -- 12/11/2026: o lead do WhatsApp cuja chegada deixou de ser de portal.
     and l.escondido_em is null
     -- 10/12/2026: a conversa de treino e as de teste da IA não são lead (o Janio testando).
     and __FORA_DO_TREINO__
),
do_whatsapp as (
  select t.* from todos t where t.origem = 'whatsapp'
),
cliques as (
  select t.* from todos t
   where t.origem = 'grupo_olx'
     -- 23/11/2026: o "ver telefone" também (na OLX, o WhatsApp vem depois dele).
     and t.tipos && array['CLICK_WHATSAPP', 'PHONE_VIEW']::text[]
     and not app.portal_lead_mandou_mensagem(t.tipos)
),
mesma_pessoa as (
  select w.id as w_id, g.id as g_id
    from do_whatsapp w join cliques g on g.k_tel = w.k_tel
  union
  select w.id, g.id
    from do_whatsapp w join cliques g on g.conversation_id = w.conversation_id
),
casados as (
  -- O aviso vai para o lead do WhatsApp mais perto no tempo.
  select mp.w_id, mp.g_id,
         row_number() over (partition by mp.g_id
                            order by abs(extract(epoch from g.clicou_em - w.escreveu_em)), w.id) as n
    from mesma_pessoa mp
    join do_whatsapp w on w.id = mp.w_id
    join cliques g on g.id = mp.g_id
   where g.clicou_em >= w.escreveu_em - interval '24 hours'
     and g.clicou_em <= w.escreveu_em + interval '15 minutes'
     and ((w.anuncio_id is null and w.anuncio_no_canal_pro_id is null)
          or (g.anuncio_id is null and g.anuncio_no_canal_pro_id is null)
          or w.anuncio_id = g.anuncio_id
          or w.anuncio_no_canal_pro_id = g.anuncio_no_canal_pro_id)
),
grupos as (
  select c.w_id, c.g_id as lead_id from casados c where c.n = 1
  union
  select c.w_id, c.w_id from casados c where c.n = 1
),
ordem as (
  select gr.w_id, gr.lead_id,
         row_number() over (partition by gr.w_id
                            order by t.mexido desc, t.recebido_em, (t.origem = 'grupo_olx') desc, t.id) as pos
    from grupos gr
    join todos t on t.id = gr.lead_id
),
leads as (
  select t.*,
         -- O aviso do Grupo OLX que ficou no lugar do par mostra o portal do lead do WhatsApp.
         (select w.portal from ordem o join do_whatsapp w on w.id = o.w_id
           where o.lead_id = t.id and t.origem = 'grupo_olx'
           limit 1) as portal_do_par
    from todos t
   where not exists (select 1 from ordem o where o.lead_id = t.id and o.pos > 1)
),
candidatas as (
  -- A conversa já gravada, ou as do mesmo telefone (uma passada em conversations).
  select ld.id as lead_id, ld.clicou_em, ld.conversation_id as conversa
    from leads ld
   where ld.conversation_id is not null
  union all
  select ld.id, ld.clicou_em, c.id
    from leads ld
    join public.conversations c
      on c.peer_phone_e164 = ld.k_tel and c.channel = 'whatsapp'::app.channel
   where ld.conversation_id is null and ld.k_tel is not null
),
conv as (
  -- A primeira mensagem recebida depois do clique (10 minutos de folga para o relógio).
  select distinct on (ca.lead_id)
         ca.lead_id, ca.conversa as conversation_id, mi.id as primeira_id, mi.created_at as primeira_em
    from candidatas ca
    cross join lateral (
      select m.id, m.created_at
        from public.messages m
       where m.conversation_id = ca.conversa
         and m.direction = 'in'::app.msg_direction
         and m.created_at >= ca.clicou_em - interval '10 minutes'
       order by m.created_at
       limit 1) mi
   order by ca.lead_id, mi.created_at
)
select l.id, l.origem, l.origem_no_portal, l.origin_lead_id, l.client_listing_id, l.origin_listing_id,
       l.anuncio_id, l.anuncio_no_canal_pro_id,
       coalesce(l.organization_id, c.organization_id) as organization_id,
       l.tipos, l.temperatura, l.transacao, l.lead_certo, l.mcmv, l.mensagem, l.link_historico,
       l.recebido_no_portal_em, l.recebido_em,
       case when l.situacao in ('novo', 'em_atendimento') and r.created_at is not null then 'respondido'
            -- 10/12/2026: o antigo que ninguém respondeu nem assumiu não espera mais nada
            -- (desde 01/12 o CRM não chama lead de antes da hora de corte).
            when l.situacao = 'novo' and l.responsavel_id is null and l.antigo then 'sem_retorno'
            else l.situacao end as situacao,
       l.responsavel_id, l.motivo_descarte, l.situacao_em, l.situacao_por, l.suprimido,
       coalesce(o.name, l.k_nome) as ficha_nome,
       case when o.id is not null then o.phone_e164
            when (select app.reads_base_pii()) then l.k_tel
            else app.mask_phone(l.k_tel) end as phone_e164,
       case when o.id is not null then o.phone_is_masked
            else not (select app.reads_base_pii()) end as phone_is_masked,
       coalesce(o.email::text, l.k_email) as email,
       coalesce(a.codigo, m.codigo) as anuncio_codigo,
       coalesce(nullif(btrim(a.titulo), ''), m.titulo) as anuncio_titulo,
       coalesce(v.conversation_id,
                (select c2.id from public.conversations c2
                  where c2.organization_id = l.organization_id
                  order by c2.last_message_at desc nulls last, c2.created_at desc
                  limit 1)) as conversation_id,
       resp.full_name as responsavel_nome,
       -- Daqui para baixo, o que a 20261105130000 acrescentou.
       l.situacao as situacao_registrada,
       l.k_nome as nome_no_portal,
       -- 12/11/2026: o lead do WhatsApp escreveu, mesmo antes de a conversa ser achada.
       case when v.conversation_id is not null or app.portal_lead_mandou_mensagem(l.tipos)
                 or l.origem = 'whatsapp'
            then 'mensagem' else 'clicou' end as grupo,
       case when v.conversation_id is not null or l.origem = 'whatsapp' then 'whatsapp'
            when 'CONTACT_CHAT' = any (l.tipos) then 'chat'
            when 'CONTACT_FORM' = any (l.tipos) then 'formulario'
            when 'VISIT_REQUEST' = any (l.tipos) then 'visita' end as chegou_por,
       coalesce(v.primeira_em, l.clicou_em) as chegou_em,
       case when v.conversation_id is not null then left(pm.body, 280)
            when app.portal_lead_mandou_mensagem(l.tipos) then left(l.mensagem, 280) end as primeira_mensagem,
       case when v.conversation_id is not null then pm.type::text end as primeira_mensagem_tipo,
       coalesce(r.created_at, case when l.situacao = 'respondido' then l.situacao_em end) as respondido_em,
       coalesce(rp.full_name,
                case when r.author_kind = 'bot_ai' then 'IA' end,
                case when l.situacao = 'respondido' then sp.full_name end) as respondido_por_nome,
       l.contato_apagado_em,
       -- Daqui para baixo, o que a 20261113130000 acrescentou.
       -- 23/11/2026: o chat do portal é o chat da OLX (ZAP e Viva Real não têm chat).
       coalesce(l.portal, l.portal_do_par,
                case when 'CONTACT_CHAT' = any (l.tipos) then 'olx' end) as portal,
       -- 08/12/2026: o número que a pessoa deu no portal (ou o do WhatsApp do lead
       -- que nasceu da conversa), mesmo quando a ficha tem outro. Mascarado para
       -- quem não lê o número inteiro, como o `phone_e164` sem ficha.
       case when l.k_tel is null then null
            when (select app.reads_base_pii()) then l.k_tel
            else app.mask_phone(l.k_tel) end as telefone_no_portal,
       -- 10/12/2026: a situação real. Por que ficou sem retorno, e onde a pessoa está
       -- no funil de Clientes (etapa, aberto/ganho/perdido e o motivo da perda).
       case when l.situacao = 'novo' and l.responsavel_id is null and l.antigo
                 and r.created_at is null then 'antigo' end as sem_retorno_motivo,
       ng.etapa_slug,
       ng.etapa_nome,
       ng.negocio_status,
       ng.motivo_perda
  from leads l
  left join conv v on v.lead_id = l.id
  left join public.conversations c on c.id = v.conversation_id
  left join public.messages pm on pm.id = v.primeira_id
  left join lateral (
    select m.created_at, m.sent_by, m.author_kind
      from public.messages m
     where m.conversation_id = v.conversation_id
       and m.direction = 'out'::app.msg_direction
       -- 09/12/2026: a resposta da IA conta como a da equipe; a automática fixa não.
       and m.author_kind in ('human', 'bot_ai')
       and m.status <> 'failed'::app.msg_status
       and m.created_at >= v.primeira_em
     order by m.created_at
     limit 1) r on v.conversation_id is not null
  left join public.profiles rp on rp.id = r.sent_by
  left join public.profiles sp on sp.id = l.situacao_por
  left join public.organizations_view o on o.id = coalesce(l.organization_id, c.organization_id)
  left join public.anuncios a on a.id = l.anuncio_id
  left join public.anuncios_no_canal_pro m on m.id = l.anuncio_no_canal_pro_id
  left join public.profiles resp on resp.id = l.responsavel_id
  left join lateral (
    select st.slug as etapa_slug, st.name as etapa_nome, d.status::text as negocio_status,
           lr.name as motivo_perda
      from public.deals d
      join public.pipelines p on p.id = d.pipeline_id and p.slug = 'produtor'
      join public.stages st on st.id = d.stage_id
      left join public.lost_reasons lr on lr.id = d.lost_reason_id
     where d.organization_id = coalesce(l.organization_id, c.organization_id)
     order by d.updated_at desc
     limit 1) ng on true;
comment on view public.portal_leads_na_lista is
  'A lista de leads dos portais (só admin, gestor e SDR): o lead, quem é (da ficha ou do que o portal mandou; telefone mascarado para quem não lê o inteiro), o anúncio, a conversa de WhatsApp do mesmo telefone com mensagem depois do clique, a primeira mensagem, a primeira resposta do time (de pessoa ou da IA, desde 09/12/2026; quem respondeu é "IA" quando foi ela), o grupo (mensagem ou clicou), o portal (o do lead do WhatsApp, o do par, ou a OLX para o chat, desde 23/11/2026), o número que a pessoa deu no portal (desde 08/12/2026) e a situação real (desde 10/12/2026: sem_retorno para o antigo que ninguém respondeu nem assumiu, com o motivo, e a etapa, o status e o motivo da perda do negócio no funil de Clientes). O lead que nasce do WhatsApp (origem whatsapp) e o aviso de clique puro do Grupo OLX da mesma pessoa aparecem uma vez só; o escondido e o da conversa de treino ou de teste da IA (Imova) não aparecem.';
revoke all on public.portal_leads_na_lista from anon;
grant select on public.portal_leads_na_lista to authenticated;
$view$, '__FORA_DO_TREINO__',
     case when v_imova
          then '(l.conversation_id is null or (l.conversation_id is distinct from app.ia_conversa_de_treino() and not app.ia_conversa_de_teste(l.conversation_id)))'
          else 'true' end);

  if v_imova then
    update public.portal_leads
       set escondido_em = now(),
           motivo_escondido = 'Teste (nome "fsdf fdsdfsd", e-mail inventado): Leads com situação real, 10/12/2026'
     where id = 'b425fd46-7564-49dd-bde7-32937eb9b751' and escondido_em is null;
  end if;
end $leads$;

notify pgrst, 'reload schema';
  $corpo$;
end
$so_imova$;
