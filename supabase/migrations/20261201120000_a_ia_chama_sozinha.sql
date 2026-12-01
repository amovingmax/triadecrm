-- =====================================================================
-- A IA chama sozinha quem pediu contato no portal e não escreveu — só na
-- Imova (01/12/2026)
--
-- Pedido do dono em 01/12/2026: "Assim que a pessoa clicar no anúncio a gente
-- deve ter alguma ação que será falar com ela" → "Pode fazer a IA chamar
-- sozinha". Quem só abre o anúncio não deixa o número (o Grupo OLX só avisa
-- "ver telefone", "WhatsApp", chat, formulário e pedido de visita); quem toca
-- num desses deixa nome e telefone (`portal_lead_contatos`). Até aqui, esse
-- lead esperava alguém clicar em "Chamar com a IA" (decisão de 24/11, item 28;
-- botão no ar desde 27/11): em 01/12 eram 4 sem ninguém falar com eles pelo CRM
-- (14/11, 18/11, 20/11 e 28/11). ESTA MIGRAÇÃO MUDA A DECISÃO DE 24/11: o
-- modelo sai sem o clique.
--
-- O que sai é o mesmo modelo do botão (`IMV-LEAD-PORTAL`, MARKETING, ~R$ 0,32):
--   "Olá, {{nome}}! Aqui é da Imova. Vimos seu interesse {{imovel_visto}}.
--    Posso te passar mais informações?"
-- com o primeiro nome do portal e o trecho do imóvel que o botão já sugeria.
--
-- QUANDO A IA CHAMA (`app.chamar_sozinha_rodar`, pg_cron a cada minuto):
--   * aviso do Grupo OLX (`origem = grupo_olx`) que chegou depois de a chave
--     ser ligada (`desde`): os leads antigos ficam com o botão;
--   * 10 min depois do aviso (`espera_min`): quem tocou em "WhatsApp" ou
--     "Ligar" costuma escrever em segundos, e aí a IA já atende pela conversa;
--   * no horário de envio do WhatsApp (o mesmo da porteira: seg. a sex., 8h às
--     19h, sem feriado). Fora dele, espera o horário abrir. Até 4 dias
--     (`dias_maximos`), para o fim de semana e o feriado;
--   * no máximo 20 por dia (`maximo_por_dia`), de proteção de custo.
--
-- QUANDO NÃO CHAMA (fica com a equipe, que ainda tem o botão):
--   * tudo o que o botão já recusa (`app.chamado_impedimento`): escondido,
--     suprimido, descartado, já tem conversa, contato apagado, sem telefone,
--     provável mesmo contato;
--   * a equipe já mexeu no lead (saiu de "novo");
--   * sem nome que sirva para o "Olá, {{nome}}!";
--   * o número já conversa com a Imova (mensagem nas 24 h antes do clique ou
--     depois dele): a pessoa escreveu antes de o lead ser ligado à conversa;
--   * "Ligar" ou "WhatsApp" com lead do WhatsApp do mesmo anúncio em até
--     30 min (outro número, a mesma pessoa; o botão só olhava o "WhatsApp");
--   * o número é de um Parceiro (Proprietário, Inquilino ou Colaborador, onde
--     está a equipe): ninguém da casa recebe o modelo por ter testado o portal.
--
-- O trecho do imóvel ganha a FRASE CERTA por anúncio (`frases`, pelo código),
-- para o anúncio cujo tipo no CRM não descreve o que se vende: o PT0001 é o
-- repasse da loja de plantas, não "a casa de 2 quartos". Vale também para a
-- sugestão do botão.
--
-- O QUE ESTA MIGRAÇÃO FAZ
--   1. `public.portal_lead_chamadas_sozinhas`: cada lead que a IA tentou chamar
--      (enviado, esperando o horário, desistiu e por quê). Admin, gestor e SDR
--      leem.
--   2. Chave `ia.chamar_sozinha` (ligada, `desde` = a hora desta migração).
--   3. `app.chamado_imovel_visto`: a mesma de 27/11, mais a frase certa.
--   4. `app.portal_lead_chamar_como`: o corpo do botão, com quem chama como
--      parâmetro; `public.portal_lead_chamar` passa a ser a permissão + ela (o
--      botão não muda: pgTAP 209 igual).
--   5. `app.chamar_sozinha_impedimento` e `app.chamar_sozinha_rodar`, e o relógio.
--
-- COMO DESLIGAR (no banco da Imova, sem desfazer nada):
--   update public.app_settings set value = value || '{"ligada": false}' where key = 'ia.chamar_sozinha';
--
-- COMO DESFAZER (no banco da Imova):
--   select cron.unschedule('chamar_sozinha');
--   drop function if exists app.chamar_sozinha_rodar(), app.chamar_sozinha_impedimento(uuid);
--   -- e reaplicar `public.portal_lead_chamar` e `app.chamado_imovel_visto` da
--   -- 20261127170000; depois:
--   drop function if exists app.portal_lead_chamar_como(uuid, text, text, uuid, boolean);
--   drop table if exists public.portal_lead_chamadas_sozinhas;
--   delete from public.app_settings where key = 'ia.chamar_sozinha';
-- =====================================================================

do $sozinha$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Os leads dos portais são só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;

  -- 2. A chave. `desde` é a hora em que a migração roda: os leads de antes ficam
  --    com o botão.
  insert into public.app_settings (key, value)
  values ('ia.chamar_sozinha', jsonb_build_object(
            'ligada', true,
            'desde', now(),
            'espera_min', 10,
            'dias_maximos', 4,
            'maximo_por_dia', 20,
            'frases', jsonb_build_object(
              'PT0001_IMOVA', 'no repasse da loja de plantas em Ponta Negra',
              'Casa extremox', 'na casa de 2 quartos em Extremoz')))
  on conflict (key) do nothing;

  execute $ddl$

-- 1. O registro.
create table if not exists public.portal_lead_chamadas_sozinhas (
  lead_id         uuid primary key references public.portal_leads (id) on delete cascade,
  -- esperando: vai tentar de novo em `proxima_em` (fora do horário, teto);
  -- enviado: o modelo foi para a fila; desistiu: fica com a equipe (`motivo`).
  situacao        text not null check (situacao in ('esperando', 'enviado', 'desistiu')),
  motivo          text check (char_length(motivo) <= 80),
  tentativas      integer not null default 0 check (tentativas >= 0),
  primeira_em     timestamptz not null default now(),
  ultima_em       timestamptz not null default now(),
  proxima_em      timestamptz,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id      uuid references public.messages (id) on delete set null,
  constraint portal_lead_chamadas_sozinhas_espera check ((situacao = 'esperando') = (proxima_em is not null))
);
create index if not exists portal_lead_chamadas_sozinhas_enviadas_idx
  on public.portal_lead_chamadas_sozinhas (ultima_em) where situacao = 'enviado';
comment on table public.portal_lead_chamadas_sozinhas is
  'Cada lead do portal que a IA tentou chamar sozinha (Imova, 01/12/2026): enviado (o modelo IMV-LEAD-PORTAL foi para a fila), esperando (fora do horário ou no teto, tenta de novo em proxima_em) ou desistiu (fica com a equipe, motivo). Só ids e códigos.';
alter table public.portal_lead_chamadas_sozinhas enable row level security;
drop policy if exists portal_lead_chamadas_sozinhas_select on public.portal_lead_chamadas_sozinhas;
create policy portal_lead_chamadas_sozinhas_select on public.portal_lead_chamadas_sozinhas
  for select to authenticated using ((select app.is_manager()));
revoke all on public.portal_lead_chamadas_sozinhas from anon, authenticated, service_role;
grant select on public.portal_lead_chamadas_sozinhas to authenticated, service_role;

-- 3. O trecho do imóvel, com a frase certa por anúncio.
create or replace function app.chamado_imovel_visto(p_lead uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l       public.portal_leads%rowtype;
  a       public.anuncios%rowtype;
  v_frase text;
  v_area  numeric;
  v_onde  text;
  v_portal text;
begin
  select * into l from public.portal_leads where id = p_lead;
  if not found then
    return null;
  end if;
  v_portal := case l.portal
                when 'olx' then ', no OLX'
                when 'zap' then ', no ZAP Imóveis'
                when 'vivareal' then ', no Viva Real'
                -- O chat só existe na OLX (23/11/2026).
                else case when 'CONTACT_CHAT' = any (coalesce(l.tipos, '{}')) then ', no OLX' else '' end
              end;
  if l.anuncio_id is not null then
    select * into a from public.anuncios where id = l.anuncio_id;
  end if;
  if a.id is null then
    return 'no nosso anúncio' || v_portal;
  end if;

  -- 01/12/2026: a frase certa do anúncio cujo tipo no CRM não diz o que se vende.
  select nullif(btrim(s.value -> 'frases' ->> a.codigo), '') into v_frase
    from public.app_settings s where s.key = 'ia.chamar_sozinha';
  if v_frase is not null then
    return left(v_frase || v_portal, 160);
  end if;

  v_frase := case a.tipo
               when 'terreno' then 'no terreno'
               when 'casa' then 'na casa'
               when 'apartamento' then 'no apartamento'
               when 'studio' then 'no studio'
               when 'loft' then 'no loft'
               when 'cobertura' then 'na cobertura'
               when 'sala_comercial' then 'na sala comercial'
               when 'consultorio' then 'no consultório'
               when 'loja' then 'na loja'
               when 'chacara' then 'na chácara'
               when 'fazenda_sitio' then 'no sítio'
               when 'galpao' then 'no galpão'
               when 'imovel_comercial' then 'no imóvel comercial'
               when 'predio_comercial' then 'no prédio comercial'
               when 'predio_residencial' then 'no prédio residencial'
               when 'andar_corporativo' then 'no andar corporativo'
               else 'no imóvel'
             end;
  -- Residência com quartos: "de 3 quartos"; o resto, a área ("de 3.000 m²").
  if a.tipo in ('casa', 'apartamento', 'cobertura') and coalesce(a.quartos, 0) > 0 then
    v_frase := v_frase || ' de ' || a.quartos || case when a.quartos = 1 then ' quarto' else ' quartos' end;
  else
    v_area := case when a.tipo in ('terreno', 'chacara', 'fazenda_sitio') then coalesce(a.area_total, a.area_util)
                   else coalesce(a.area_util, a.area_total) end;
    if v_area is not null and v_area >= 10 then
      v_frase := v_frase || ' de ' || replace(to_char(round(v_area)::bigint, 'FM999,999,999'), ',', '.') || ' m²';
    end if;
  end if;
  if a.negocio = 'aluguel' then
    v_frase := v_frase || ' para alugar';
  end if;
  v_onde := coalesce(nullif(btrim(a.bairro), ''), nullif(btrim(a.cidade), ''));
  if v_onde is not null then
    v_frase := v_frase || ' em ' || v_onde;
  end if;
  return left(v_frase || v_portal, 160);
end $$;
comment on function app.chamado_imovel_visto(uuid) is
  'O trecho do imóvel para o "Vimos seu interesse {{imovel_visto}}" do Chamar com a IA, a partir do anúncio do lead: a frase certa do anúncio em ia.chamar_sozinha.frases (pelo código, 01/12/2026) ou tipo com o artigo, quartos ou área, "para alugar", bairro; e o portal quando é certo ("na sala comercial de 19 m² para alugar em Ponta Negra, no OLX"). Sem anúncio: "no nosso anúncio". No botão a pessoa confere; a IA que chama sozinha usa como está.';
revoke all on function app.chamado_imovel_visto(uuid) from public, anon, authenticated;
grant execute on function app.chamado_imovel_visto(uuid) to service_role;

-- 4. Chamar, por quem for: o corpo do botão de 27/11, com quem chama como
--    parâmetro (nulo quando é a IA sozinha).
create or replace function app.portal_lead_chamar_como(p_id uuid, p_nome text, p_imovel_visto text,
                                                       p_por uuid, p_sozinha boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l        public.portal_leads%rowtype;
  t        public.message_templates%rowtype;
  c        public.conversations%rowtype;
  v_nome   text := app.modelo_parametro_limpo(p_nome);
  v_imovel text := app.modelo_parametro_limpo(p_imovel_visto);
  v_motivo text;
  v_tel    text;
  v_email  text;
  v_nome_k text;
  v_ficha  text;
  v_org    uuid;
  v_ct     uuid;
  v_numero text := app.wa_numero_padrao();
  v_conv   uuid;
  v_params jsonb;
  v_corpo  text;
  v_msg    uuid;
begin
  -- Dois cliques ao mesmo tempo (ou o clique e a IA): o segundo espera e encontra a conversa.
  select * into l from public.portal_leads where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'lead_nao_encontrado');
  end if;
  v_motivo := app.chamado_impedimento(p_id);
  if v_motivo is not null then
    return jsonb_build_object('ok', false, 'motivo', v_motivo);
  end if;

  select * into t from public.message_templates where template_code = 'IMV-LEAD-PORTAL';
  if t.id is null or not t.is_active then
    return jsonb_build_object('ok', false, 'motivo', 'modelo_desligado');
  end if;
  if t.meta_status is distinct from 'approved' then
    return jsonb_build_object('ok', false, 'motivo', 'modelo_' || coalesce(t.meta_status, 'nao_enviado'));
  end if;

  -- O que vai ao cliente: um nome (letras, até 40) e um trecho do imóvel sem
  -- número comprido (nada que pareça telefone ou documento), até 160.
  if v_nome is null or char_length(v_nome) > 40 or v_nome !~ '[[:alpha:]]' or v_nome ~ '[0-9]' then
    return jsonb_build_object('ok', false, 'motivo', 'nome_invalido');
  end if;
  if v_imovel is null or char_length(v_imovel) < 5 or char_length(v_imovel) > 160
     or v_imovel ~ '[0-9][0-9 .,()/-]{8,}[0-9]' then
    return jsonb_build_object('ok', false, 'motivo', 'imovel_invalido');
  end if;
  if v_numero is null then
    return jsonb_build_object('ok', false, 'motivo', 'whatsapp_nao_configurado');
  end if;

  select nullif(btrim(k.telefone_e164), ''), nullif(lower(btrim(k.email)), ''), nullif(btrim(k.nome), '')
    into v_tel, v_email, v_nome_k
    from public.portal_lead_contatos k where k.lead_id = l.id;

  -- A ficha: a que o lead já tem, ou a de sempre (acha pelo telefone ou e-mail, ou cria
  -- a de Cliente com origem Portais). Quem só clicou ainda não tinha ficha.
  v_org := l.organization_id;
  if v_org is null then
    v_ficha := app.portal_lead_ligar_ficha(l.id, v_tel, v_email, v_nome_k, l.transacao,
                 case when p_sozinha then 'Lead do portal chamado sozinho pela IA.'
                      else 'Lead do portal chamado pelo botão "Chamar com a IA".' end);
    if v_ficha = 'suprimida' then
      return jsonb_build_object('ok', false, 'motivo', 'suprimido');
    end if;
    select p.organization_id into v_org from public.portal_leads p where p.id = l.id;
    if v_org is null then
      return jsonb_build_object('ok', false, 'motivo', 'ficha_' || coalesce(v_ficha, 'nao_criada'));
    end if;
  end if;
  if v_tel is null then
    select d.telefone into v_tel from app.wa_destino_da_ficha(v_org) d;
  end if;
  select d.contact_id into v_ct from app.wa_destino_da_ficha(v_org) d where d.telefone = v_tel;

  v_motivo := app.wa_motivo_de_recusa(v_org, v_ct, v_tel);
  if v_motivo is not null then
    return jsonb_build_object('ok', false, 'motivo', v_motivo);
  end if;

  select * into c from public.conversations x
   where x.channel = 'whatsapp'::app.channel and x.business_number = v_numero and x.peer_phone_e164 = v_tel;
  if c.id is not null and c.bloqueada_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_bloqueada');
  end if;

  v_params := jsonb_build_object('nome', v_nome, 'imovel_visto', v_imovel);
  v_corpo := app.modelo_renderizar(t.body, v_params);
  begin
    v_conv := c.id;
    if v_conv is null then
      -- `assignee_id` nulo: quem escolhe é `conversations_before_write`, como no lembrete.
      insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome,
                                        organization_id, contact_id, assignee_id, status)
      values ('whatsapp'::app.channel, v_numero, v_tel, v_nome_k, v_org, v_ct, null, 'aguardando_parceiro')
      returning id into v_conv;
    end if;
    -- A porteira (`messages_guard` + `app.pode_enviar`) confere supressão, horário e
    -- tetos, e recusa com exceção, que desfaz a conversa criada aqui em cima.
    insert into public.messages (conversation_id, direction, type, status, body,
                                 template_id, template_params, author_kind, origin)
    values (v_conv, 'out'::app.msg_direction, 'template'::app.msg_type, 'queued'::app.msg_status,
            v_corpo, t.id, v_params, 'bot_fixed', 'crm')
    returning id into v_msg;
  exception when others then
    v_motivo := coalesce(substring(sqlerrm from '^Envio recusado: ([a-z0-9_]+)'), 'falhou');
    return jsonb_build_object(
      'ok', false, 'motivo', v_motivo,
      'quando', case when v_motivo like 'janela%'
                     then app.janela_do_canal('whatsapp'::app.channel, now(), false) ->> 'abre_em' end);
  end;

  update public.portal_leads
     set conversation_id = v_conv,
         organization_id = coalesce(organization_id, v_org),
         responsavel_id  = coalesce(responsavel_id, p_por),
         situacao        = case when situacao = 'novo' then 'em_atendimento' else situacao end,
         situacao_em     = case when situacao = 'novo' then now() else situacao_em end,
         situacao_por    = case when situacao = 'novo' then p_por else situacao_por end
   where id = l.id;

  insert into public.activities (type, organization_id, deal_id, user_id, author_kind, body, metadata)
  values ('system', v_org, app.wa_negocio_da_ficha(v_org), p_por, 'system',
          case when p_sozinha then 'A IA chamou sozinha o lead do portal: "'
               else 'Chamado com a IA pelo lead do portal: "' end || v_corpo || '"',
          jsonb_build_object('origin', case when p_sozinha then 'ia_chamou_sozinha' else 'chamar_com_a_ia' end,
                             'portal_lead_id', l.id, 'message_id', v_msg));
  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, old_data, new_data)
  values (p_por, case when p_sozinha then 'system' else app.role()::text end, 'UPDATE', 'portal_leads', l.id::text,
          jsonb_build_object('situacao', l.situacao, 'conversation_id', null),
          jsonb_build_object(case when p_sozinha then 'chamado_sozinho_pela_ia' else 'chamado_com_a_ia' end, true,
                             'conversation_id', v_conv, 'message_id', v_msg));

  return jsonb_build_object('ok', true, 'conversation_id', v_conv, 'message_id', v_msg,
                            'organization_id', v_org, 'texto', v_corpo);
end $$;
comment on function app.portal_lead_chamar_como(uuid, text, text, uuid, boolean) is
  'O Chamar com a IA por quem for (01/12/2026): o corpo do botão de 27/11, com quem chama (p_por; nulo quando a IA chama sozinha). Manda ao lead do portal sem conversa o modelo IMV-LEAD-PORTAL como mensagem automática, liga ou cria a ficha, abre a conversa pela porteira e liga o lead a ela ("em atendimento"). Recusa com motivo, como o botão. Não confere permissão: quem chama confere.';
revoke all on function app.portal_lead_chamar_como(uuid, text, text, uuid, boolean) from public, anon, authenticated;

create or replace function public.portal_lead_chamar(p_id uuid, p_nome text, p_imovel_visto text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  return app.portal_lead_chamar_como(p_id, p_nome, p_imovel_visto, auth.uid(), false);
end $$;
comment on function public.portal_lead_chamar(uuid, text, text) is
  'Chamar com a IA (admin, gestor e SDR): manda ao lead do portal sem conversa o modelo IMV-LEAD-PORTAL com o nome e o trecho do imóvel conferidos, como mensagem automática (a IA assume a resposta). Liga ou cria a ficha (app.portal_lead_ligar_ficha), abre a conversa pela porteira de sempre e liga o lead a ela ("em atendimento"). Recusa com motivo: sem permissão, impedimento do lead, modelo não aprovado, nome ou imóvel inválido, supressão, horário (com "quando"), tetos. Desde 01/12/2026 o corpo está em app.portal_lead_chamar_como, que a IA também usa quando chama sozinha.';
revoke all on function public.portal_lead_chamar(uuid, text, text) from public, anon;
grant execute on function public.portal_lead_chamar(uuid, text, text) to authenticated;

-- 5. O que, além do botão, segura a IA sozinha (nulo = pode chamar).
create or replace function app.chamar_sozinha_impedimento(p_lead uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l        public.portal_leads%rowtype;
  v_cfg    jsonb := coalesce((select s.value from public.app_settings s where s.key = 'ia.chamar_sozinha'), '{}');
  v_desde  timestamptz := (v_cfg ->> 'desde')::timestamptz;
  v_dias   int := coalesce((v_cfg ->> 'dias_maximos')::int, 4);
  v_clicou timestamptz;
  v_tel    text;
  v_nome   text;
  v_motivo text;
begin
  select * into l from public.portal_leads where id = p_lead;
  if not found then
    return 'lead_nao_encontrado';
  end if;
  if l.origem is distinct from 'grupo_olx' then
    return 'nao_e_aviso_do_portal';
  end if;
  v_clicou := coalesce(l.recebido_no_portal_em, l.recebido_em);
  if v_desde is null or v_clicou < v_desde then
    return 'antes_de_ligar';
  end if;
  if l.recebido_em < now() - make_interval(days => v_dias) then
    return 'antigo';
  end if;
  if l.situacao is distinct from 'novo' then
    return 'equipe_ja_mexeu';
  end if;
  v_motivo := app.chamado_impedimento(p_lead);
  if v_motivo is not null then
    return v_motivo;
  end if;

  select nullif(btrim(k.telefone_e164), ''), app.chamado_primeiro_nome(k.nome)
    into v_tel, v_nome
    from public.portal_lead_contatos k where k.lead_id = l.id;
  -- Quem pediu para não ser contatado: o botão só descobre ao criar a ficha.
  if v_tel is not null and app.is_suppressed(v_tel) then
    return 'suprimido';
  end if;
  if v_nome is null then
    return 'sem_nome';
  end if;

  -- O número já conversa com a Imova: escreveu (ou recebeu) nas 24 h antes do
  -- clique ou depois dele. A ligação do lead à conversa (`portal_leads_manter`)
  -- roda a cada 15 min; a IA não espera por ela.
  if v_tel is not null and exists (
       select 1
         from public.conversations c
         join public.messages m on m.conversation_id = c.id
        where c.channel = 'whatsapp'::app.channel and c.peer_phone_e164 = v_tel
          and m.created_at >= v_clicou - interval '24 hours') then
    return 'ja_fala_com_esse_numero';
  end if;

  -- "Ligar" ou "WhatsApp" e, em até 30 min, um lead do WhatsApp do mesmo anúncio
  -- com conversa: outro número, a mesma pessoa (na OLX não há botão de WhatsApp:
  -- a pessoa toca em "Ligar" e escreve, 23/11/2026).
  if coalesce(l.tipos, '{}') && array['PHONE_VIEW', 'CLICK_WHATSAPP'] and exists (
       select 1 from public.portal_leads w
        where w.id <> l.id and w.origem = 'whatsapp' and w.conversation_id is not null
          and w.escondido_em is null
          and w.anuncio_id is not distinct from l.anuncio_id
          and abs(extract(epoch from (coalesce(w.recebido_no_portal_em, w.recebido_em) - v_clicou))) <= 1800) then
    return 'provavel_mesmo_contato';
  end if;

  -- Parceiro (Proprietário, Inquilino ou Colaborador, onde está a equipe): fica
  -- com a equipe. A ficha pelo lead, pelo telefone ou pela conversa.
  if exists (
       select 1 from public.consultoria k
        where k.organization_id in (
                select l.organization_id where l.organization_id is not null
                union
                select o.id from public.organizations o
                 where v_tel is not null and o.phone_e164 = v_tel and o.deleted_at is null
                union
                select oc.organization_id
                  from public.contacts ct
                  join public.organization_contacts oc on oc.contact_id = ct.id
                 where v_tel is not null and ct.phone_e164 = v_tel and ct.deleted_at is null
                union
                select c.organization_id from public.conversations c
                 where v_tel is not null and c.peer_phone_e164 = v_tel and c.organization_id is not null)) then
    return 'e_parceiro';
  end if;
  return null;
end $$;
comment on function app.chamar_sozinha_impedimento(uuid) is
  'Por que a IA não chama sozinha este lead do portal (nulo = pode), Imova, 01/12/2026: não é aviso do Grupo OLX, chegou antes de a chave ser ligada, antigo (dias_maximos), a equipe já mexeu (não está em "novo"), o que o botão recusa (app.chamado_impedimento), sem nome, o número já conversa com a Imova (mensagem desde 24 h antes do clique), provável mesmo contato ("Ligar" ou "WhatsApp" com lead do WhatsApp do mesmo anúncio em até 30 min), Parceiro.';
revoke all on function app.chamar_sozinha_impedimento(uuid) from public, anon, authenticated;

create or replace function app.chamar_sozinha_rodar()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg     jsonb := coalesce((select s.value from public.app_settings s where s.key = 'ia.chamar_sozinha'), '{}');
  v_desde   timestamptz := (v_cfg ->> 'desde')::timestamptz;
  v_espera  int := coalesce((v_cfg ->> 'espera_min')::int, 10);
  v_dias    int := coalesce((v_cfg ->> 'dias_maximos')::int, 4);
  v_maximo  int := coalesce((v_cfg ->> 'maximo_por_dia')::int, 20);
  v_janela  jsonb;
  v_motivo  text;
  v_r       jsonb;
  v_ant     public.portal_lead_chamadas_sozinhas%rowtype;
  v_quando  timestamptz;
  v_enviados int := 0;
  v_esperando int := 0;
  v_desistiu int := 0;
  v_erros   int := 0;
  r         record;
begin
  if not coalesce((v_cfg ->> 'ligada')::boolean, false) or v_desde is null then
    return jsonb_build_object('ligada', false);
  end if;

  for r in
    select l.id
      from public.portal_leads l
      left join public.portal_lead_chamadas_sozinhas s on s.lead_id = l.id
     where l.origem = 'grupo_olx'
       and l.situacao = 'novo'
       and l.conversation_id is null
       and l.escondido_em is null
       and coalesce(l.recebido_no_portal_em, l.recebido_em) >= v_desde
       and l.recebido_em <= now() - make_interval(mins => v_espera)
       and l.recebido_em >= now() - make_interval(days => v_dias)
       and (s.lead_id is null or (s.situacao = 'esperando' and s.proxima_em <= now()))
     order by l.recebido_em
     limit 10
  loop
    begin
      select * into v_ant from public.portal_lead_chamadas_sozinhas where lead_id = r.id;

      v_motivo := app.chamar_sozinha_impedimento(r.id);
      if v_motivo is not null then
        insert into public.portal_lead_chamadas_sozinhas (lead_id, situacao, motivo, tentativas, proxima_em)
        values (r.id, 'desistiu', v_motivo, 0, null)
        on conflict (lead_id) do update
          set situacao = 'desistiu', motivo = excluded.motivo, ultima_em = now(), proxima_em = null;
        v_desistiu := v_desistiu + 1;
        continue;
      end if;

      -- Fora do horário, nem a ficha nasce: espera o horário abrir.
      v_janela := app.janela_do_canal('whatsapp'::app.channel, now(), false);
      if not coalesce((v_janela ->> 'aberta')::boolean, false) then
        v_quando := coalesce((v_janela ->> 'abre_em')::timestamptz, now() + interval '1 hour');
        insert into public.portal_lead_chamadas_sozinhas (lead_id, situacao, motivo, tentativas, proxima_em)
        values (r.id, 'esperando', 'fora_do_horario', 0, v_quando)
        on conflict (lead_id) do update
          set situacao = 'esperando', motivo = 'fora_do_horario', ultima_em = now(), proxima_em = v_quando;
        v_esperando := v_esperando + 1;
        continue;
      end if;

      -- O teto do dia (proteção de custo): espera uma hora e confere de novo.
      if (select count(*) from public.portal_lead_chamadas_sozinhas x
           where x.situacao = 'enviado' and x.ultima_em > now() - interval '24 hours') >= v_maximo then
        insert into public.portal_lead_chamadas_sozinhas (lead_id, situacao, motivo, tentativas, proxima_em)
        values (r.id, 'esperando', 'teto_do_dia', 0, now() + interval '1 hour')
        on conflict (lead_id) do update
          set situacao = 'esperando', motivo = 'teto_do_dia', ultima_em = now(),
              proxima_em = now() + interval '1 hour';
        v_esperando := v_esperando + 1;
        continue;
      end if;

      v_r := app.portal_lead_chamar_como(
               r.id,
               (select app.chamado_primeiro_nome(k.nome) from public.portal_lead_contatos k where k.lead_id = r.id),
               app.chamado_imovel_visto(r.id),
               null, true);

      if coalesce((v_r ->> 'ok')::boolean, false) then
        insert into public.portal_lead_chamadas_sozinhas
               (lead_id, situacao, motivo, tentativas, proxima_em, conversation_id, message_id)
        values (r.id, 'enviado', null, 1, null, (v_r ->> 'conversation_id')::uuid, (v_r ->> 'message_id')::uuid)
        on conflict (lead_id) do update
          set situacao = 'enviado', motivo = null, tentativas = public.portal_lead_chamadas_sozinhas.tentativas + 1,
              ultima_em = now(), proxima_em = null,
              conversation_id = excluded.conversation_id, message_id = excluded.message_id;
        v_enviados := v_enviados + 1;
      else
        v_motivo := left(coalesce(v_r ->> 'motivo', 'falhou'), 80);
        -- O horário (a porteira): espera abrir. Teto, nota ou restrição do número:
        -- confere de hora em hora (até dias_maximos). O modelo fora do ar na Meta e
        -- a falha sem motivo: até 3 vezes, de 10 em 10 min. O resto (nome,
        -- supressão, opt-out, conversa bloqueada...) fica com a equipe na hora.
        if v_motivo like 'janela%' or v_motivo ~ '(teto|qualidade|restrit|banid)'
           or ((v_motivo like 'modelo_%' or v_motivo in ('falhou', 'whatsapp_nao_configurado'))
               and coalesce(v_ant.tentativas, 0) + 1 < 3) then
          v_quando := case when v_motivo like 'janela%'
                           then coalesce((v_r ->> 'quando')::timestamptz, now() + interval '1 hour')
                           when v_motivo ~ '(teto|qualidade|restrit|banid)' then now() + interval '1 hour'
                           else now() + interval '10 minutes' end;
          insert into public.portal_lead_chamadas_sozinhas (lead_id, situacao, motivo, tentativas, proxima_em)
          values (r.id, 'esperando', v_motivo, 1, v_quando)
          on conflict (lead_id) do update
            set situacao = 'esperando', motivo = excluded.motivo,
                tentativas = public.portal_lead_chamadas_sozinhas.tentativas + 1,
                ultima_em = now(), proxima_em = excluded.proxima_em;
          v_esperando := v_esperando + 1;
        else
          insert into public.portal_lead_chamadas_sozinhas (lead_id, situacao, motivo, tentativas, proxima_em)
          values (r.id, 'desistiu', v_motivo, 1, null)
          on conflict (lead_id) do update
            set situacao = 'desistiu', motivo = excluded.motivo,
                tentativas = public.portal_lead_chamadas_sozinhas.tentativas + 1,
                ultima_em = now(), proxima_em = null;
          v_desistiu := v_desistiu + 1;
        end if;
      end if;
    exception when others then
      v_erros := v_erros + 1;
      raise warning 'chamar_sozinha_rodar (%): % (%)', r.id, sqlerrm, sqlstate;
    end;
  end loop;
  return jsonb_build_object('ligada', true, 'enviados', v_enviados, 'esperando', v_esperando,
                            'desistiu', v_desistiu, 'erros', v_erros);
end $$;
comment on function app.chamar_sozinha_rodar() is
  'O relógio da IA que chama sozinha (Imova, 01/12/2026, pg_cron a cada minuto): os avisos do Grupo OLX desde a chave ligada, ainda em "novo" e sem conversa, depois de espera_min e até dias_maximos, no horário do WhatsApp e até maximo_por_dia em 24 h, recebem o modelo IMV-LEAD-PORTAL (app.portal_lead_chamar_como, sem pessoa). Registra em portal_lead_chamadas_sozinhas. Chave: ia.chamar_sozinha.';
revoke all on function app.chamar_sozinha_rodar() from public, anon, authenticated;

  $ddl$;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('chamar_sozinha', '* * * * *', $cron$select app.chamar_sozinha_rodar()$cron$);
  end if;
end $sozinha$;

notify pgrst, 'reload schema';
