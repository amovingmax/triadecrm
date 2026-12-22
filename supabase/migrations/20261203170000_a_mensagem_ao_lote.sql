-- Lotes de clientes, parte 2: a mensagem ao lote todo — Imova, 03/12/2026
--
-- Pedido do dono (01/12): "Assim que esse lote for montado, ele deve ter a opção
-- de enviar mensagem para aqueles clientes." Proposta C escolhida em 03/12; as
-- regras são as do protótipo (https://claude.ai/artifact/1Cdx1iAr58oPuBu3LFyJ45):
--
--   * quem falou nas últimas 24 h recebe o TEXTO na hora, sem custo;
--   * os outros recebem antes o MODELO aprovado pela Meta (o cumprimento
--     "Bom dia/Boa tarde/Boa noite", R$ 0,32) e o texto sai QUANDO RESPONDEREM;
--   * ficam de fora quem pediu para não receber e quem recebeu mensagem nossa
--     sem responder nas últimas 72 h (a mesma cortesia do Disparo);
--   * horário, teto de conversas novas do dia e supressão: a porteira de sempre
--     (`messages_guard` → `app.pode_enviar`), que vale para qualquer mensagem;
--   * "Quando responderem": a IA continua (onde ela já atendia) ou a equipe
--     responde (a IA para nessas conversas até alguém religar).
--
-- POR QUE UMA FILA PRÓPRIA, e não `envios_em_massa`: o Disparo é por FICHA e
-- manda UMA coisa para todos (um modelo OU um texto). O lote é por CONVERSA e
-- manda duas coisas diferentes conforme a janela de 24 h, com o texto guardado
-- para depois da resposta. Torcer o motor do Disparo (que também roda o bom-dia
-- sozinho) para isso mexeria num envio que está no ar. A fila daqui copia dele o
-- que importa: o ritmo de gente digitando, a espera quando a porteira diz
-- "agora não" e a parada quando muita gente pede para sair.
--
-- COMO DESFAZER: select cron.unschedule('lotes_de_clientes_envios');
-- drop trigger messages_lote_resposta on public.messages; drop function
-- app.messages_lote_resposta(), app.lote_resposta_do_cliente(uuid),
-- app.lotes_de_clientes_rodar(), app.lote_enviar_item(bigint, boolean),
-- app.lote_mandar_texto(uuid, text, uuid), app.lote_mandar_modelo(uuid, int, uuid),
-- app.lote_texto_para(text, uuid), app.lote_cortesia(uuid),
-- app.lote_ia_depois(uuid, text, boolean, text, uuid), public.lote_de_clientes_mandar(uuid, uuid[], text, int, text),
-- public.lote_de_clientes_envio_mudar(uuid, text), public.lote_de_clientes_envios(uuid);
-- drop table public.lotes_de_clientes_envios_itens, public.lotes_de_clientes_envios.

-- =====================================================================
-- 1. As tabelas
-- =====================================================================

-- GUARDA (22/12/2026): o corpo só roda fora da KOMUNE. Ele lê `ia_atendimento`, que só
-- existe na Imova, e sem a guarda a migração quebrava a publicação do banco da
-- KOMUNE. Nada muda onde ela já foi aplicada.

do $so_imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice '20261203170000 é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;
  execute $corpo$
create table if not exists public.lotes_de_clientes_envios (
  id            uuid primary key default gen_random_uuid(),
  lote_id       uuid not null references public.lotes_de_clientes (id),
  -- O texto como a pessoa escreveu, com {nome} e {imóvel}; cada item guarda o seu pronto.
  texto         text not null check (char_length(btrim(texto)) between 1 and 1000),
  -- O modelo para quem está fora das 24 h. Sem ele, só recebe quem está dentro.
  modelo_id     int references public.message_templates (id),
  depois        text not null check (depois in ('ia', 'equipe')),
  status        text not null default 'enviando'
                check (status in ('enviando', 'pausado', 'parado', 'concluido', 'cancelado')),
  motivo_parada text,
  proximo_em    timestamptz not null default now(),
  criado_por    uuid not null references public.profiles (id),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  concluido_em  timestamptz
);
comment on table public.lotes_de_clientes_envios is
  'Mensagem ao lote todo (Lotes de clientes, parte 2, 03/12/2026). Quem falou nas 24 h recebe o texto; os outros, o modelo aprovado e o texto quando responderem. Escrita só por lote_de_clientes_mandar e lote_de_clientes_envio_mudar; o relógio é app.lotes_de_clientes_rodar.';
create index if not exists lotes_de_clientes_envios_lote on public.lotes_de_clientes_envios (lote_id, criado_em desc);
create index if not exists lotes_de_clientes_envios_fila on public.lotes_de_clientes_envios (proximo_em)
  where status = 'enviando';

create table if not exists public.lotes_de_clientes_envios_itens (
  id              bigint generated always as identity primary key,
  envio_id        uuid not null references public.lotes_de_clientes_envios (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  posicao         int not null,
  -- Como o cliente estava ao montar o envio: dentro das 24 h (texto) ou fora (modelo).
  jeito           text not null check (jeito in ('texto', 'modelo')),
  -- O texto dele, já com o nome e o imóvel.
  texto           text not null check (char_length(texto) between 1 and 1200),
  -- A IA atendia esta conversa e a escolha foi "a IA continua".
  ia_continua     boolean not null default false,
  -- pendente → enviada (texto saiu) | esperando (modelo saiu) → respondeu → enviada
  status          text not null default 'pendente'
                  check (status in ('pendente', 'esperando', 'respondeu', 'enviada', 'pulada', 'cancelada')),
  motivo          text,
  modelo_msg      uuid references public.messages (id),
  texto_msg       uuid references public.messages (id),
  modelo_em       timestamptz,
  respondeu_em    timestamptz,
  enviada_em      timestamptz,
  unique (envio_id, conversation_id)
);
comment on table public.lotes_de_clientes_envios_itens is
  'Um cliente de uma mensagem ao lote: o texto dele pronto, se saiu direto (texto) ou depois do modelo (esperando → respondeu → enviada), e por que foi pulado.';
create index if not exists lotes_de_clientes_envios_itens_fila
  on public.lotes_de_clientes_envios_itens (envio_id, posicao) where status = 'pendente';
create index if not exists lotes_de_clientes_envios_itens_conversa
  on public.lotes_de_clientes_envios_itens (conversation_id) where status in ('esperando', 'respondeu');

alter table public.lotes_de_clientes_envios enable row level security;
alter table public.lotes_de_clientes_envios_itens enable row level security;
drop policy if exists lotes_de_clientes_envios_select on public.lotes_de_clientes_envios;
create policy lotes_de_clientes_envios_select on public.lotes_de_clientes_envios
  for select to authenticated using ((select app.is_manager()));
drop policy if exists lotes_de_clientes_envios_itens_select on public.lotes_de_clientes_envios_itens;
create policy lotes_de_clientes_envios_itens_select on public.lotes_de_clientes_envios_itens
  for select to authenticated using ((select app.is_manager()));
revoke all on public.lotes_de_clientes_envios, public.lotes_de_clientes_envios_itens from anon, authenticated;
grant select on public.lotes_de_clientes_envios, public.lotes_de_clientes_envios_itens to authenticated;

drop trigger if exists audit_lotes_de_clientes_envios on public.lotes_de_clientes_envios;
create trigger audit_lotes_de_clientes_envios after insert or update or delete on public.lotes_de_clientes_envios
  for each row execute function app.audit();

-- =====================================================================
-- 2. O texto de cada um: {nome} e {imóvel}
-- =====================================================================
-- {nome} = o primeiro nome do cliente (sem nome, a palavra sai com a vírgula
-- dela: "Oi, {nome}, tudo bem?" vira "Oi, tudo bem?"). {imóvel} = o imóvel de
-- interesse mais forte, pelo título do anúncio (sem anúncio, "o imóvel").
-- A mesma conta está em `components/lotes-de-clientes/regras.ts` (textoPara),
-- para a prévia da tela sair igual.
create or replace function app.lote_texto_para(p_texto text, p_conversation_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nome   text;
  v_imovel text;
  v_t      text := p_texto;
begin
  select split_part(btrim(coalesce(nullif(btrim(o.name), ''), nullif(btrim(c.peer_nome), ''), '')), ' ', 1)
    into v_nome
    from public.conversations c
    left join public.organizations o on o.id = c.organization_id
   where c.id = p_conversation_id;
  -- Telefone ou e-mail no lugar do nome não é nome.
  if v_nome !~ '^[[:alpha:]][[:alpha:]''-]*$' then
    v_nome := null;
  end if;

  select coalesce(nullif(btrim(a.titulo), ''), i.codigo)
    into v_imovel
    from public.interesse_no_imovel i
    left join public.anuncios a on a.codigo = i.codigo and a.excluido_em is null
   where i.conversation_id = p_conversation_id
   order by case i.nivel when 'muito' then 0 when 'interessado' then 1 else 2 end, i.atualizado_em desc
   limit 1;

  if v_nome is null then
    v_t := regexp_replace(v_t, ',?[ ]*\{nome\}', '', 'gi');
    v_t := regexp_replace(v_t, '^[\s,;]+', '');
  else
    v_t := regexp_replace(v_t, '\{nome\}', initcap(v_nome), 'gi');
  end if;
  v_t := regexp_replace(v_t, '\{im[oó]vel\}', coalesce(v_imovel, 'o imóvel'), 'gi');
  return btrim(v_t);
end $$;
revoke all on function app.lote_texto_para(text, uuid) from public, anon, authenticated;

-- =====================================================================
-- 3. Montar o envio
-- =====================================================================
-- A tela manda as conversas de quem está no lote agora (a conta de quem entra
-- mora no site, a mesma da tela de montar). O banco confere cada uma de novo:
-- é cliente, não foi tirada à mão, pode receber, e em que janela está.
create or replace function public.lote_de_clientes_mandar(
  p_lote uuid, p_conversas uuid[], p_texto text, p_modelo_id int default null, p_depois text default 'ia'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu     uuid := auth.uid();
  l        public.lotes_de_clientes%rowtype;
  t        public.message_templates%rowtype;
  v_texto  text := btrim(coalesce(p_texto, ''));
  v_id     uuid;
  v_conv   uuid;
  c        record;
  v_jeito  text;
  v_pos    int := 0;
  v_txt    int := 0;
  v_mod    int := 0;
  v_fora   int := 0;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into l from public.lotes_de_clientes where id = p_lote and excluido_em is null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'lote_inexistente');
  end if;
  if char_length(v_texto) not between 1 and 1000 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_invalido');
  end if;
  if coalesce(p_depois, '') not in ('ia', 'equipe') then
    return jsonb_build_object('ok', false, 'motivo', 'depois_invalido');
  end if;
  if coalesce(cardinality(p_conversas), 0) = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'ninguem_recebe');
  end if;
  if cardinality(p_conversas) > 2000 then
    return jsonb_build_object('ok', false, 'motivo', 'lote_grande_demais');
  end if;
  -- Uma mensagem ao lote por vez: duas na fila mandariam duas ao mesmo cliente.
  if exists (select 1 from public.lotes_de_clientes_envios e
              where e.lote_id = p_lote and e.status in ('enviando', 'pausado')) then
    return jsonb_build_object('ok', false, 'motivo', 'envio_em_andamento');
  end if;

  if p_modelo_id is not null then
    select * into t from public.message_templates
     where id = p_modelo_id and is_active and channel = 'whatsapp'::app.channel;
    if not found or t.template_code like 'GEN-SYS-%' or t.template_code like 'IMV-LEAD-%' then
      return jsonb_build_object('ok', false, 'motivo', 'modelo_inexistente');
    end if;
    if not coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false) then
      return jsonb_build_object('ok', false, 'motivo', 'modelo_nao_aprovado_na_meta');
    end if;
    -- O modelo sai igual para todos: só aceita o cumprimento e quem assina.
    if exists (select 1 from unnest(coalesce(app.modelo_variaveis(t.body), '{}'::text[])) v
                where v not in ('saudacao', 'atendente')) then
      return jsonb_build_object('ok', false, 'motivo', 'modelo_com_variavel');
    end if;
  end if;

  insert into public.lotes_de_clientes_envios (lote_id, texto, modelo_id, depois, criado_por)
  values (p_lote, v_texto, p_modelo_id, p_depois, v_eu)
  returning id into v_id;

  foreach v_conv in array p_conversas loop
    continue when v_conv = any (l.tirados);
    select cv.id, cv.organization_id, cv.contact_id, cv.peer_phone_e164, cv.bloqueada_em,
           cv.last_inbound_at, coalesce(o.do_not_contact, false) as nao_contatar
      into c
      from public.conversations cv
      join public.funil_clientes f on f.conversation_id = cv.id
      left join public.organizations o on o.id = cv.organization_id
     where cv.id = v_conv and cv.channel = 'whatsapp'::app.channel
       and f.temperatura in ('quente', 'morno', 'frio');
    continue when not found;
    continue when exists (select 1 from public.lotes_de_clientes_envios_itens x
                           where x.envio_id = v_id and x.conversation_id = v_conv);

    -- Pediu para não receber, ou recebeu nossa mensagem e não respondeu em 72 h.
    if c.nao_contatar or c.bloqueada_em is not null
       or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null
       or app.lote_cortesia(v_conv) then
      v_fora := v_fora + 1;
      continue;
    end if;

    if app.janela_de_24h_aberta(v_conv, now()) then
      v_jeito := 'texto';
    elsif p_modelo_id is not null then
      v_jeito := 'modelo';
    else
      v_fora := v_fora + 1;   -- "Só os de graça": quem está fora das 24 h fica de fora.
      continue;
    end if;

    insert into public.lotes_de_clientes_envios_itens
      (envio_id, conversation_id, posicao, jeito, texto, ia_continua)
    values (v_id, v_conv,
            -- Quem está dentro das 24 h vai primeiro: a janela dele pode fechar.
            v_pos + case when v_jeito = 'texto' then 0 else 100000 end,
            v_jeito, left(app.lote_texto_para(v_texto, v_conv), 1200),
            p_depois = 'ia' and app.ia_atende(v_conv));
    v_pos := v_pos + 1;
    if v_jeito = 'texto' then v_txt := v_txt + 1; else v_mod := v_mod + 1; end if;
  end loop;

  if v_txt + v_mod = 0 then
    delete from public.lotes_de_clientes_envios where id = v_id;
    return jsonb_build_object('ok', false, 'motivo', 'ninguem_recebe', 'fora', v_fora);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'texto', v_txt, 'modelo', v_mod, 'fora', v_fora);
end $$;
comment on function public.lote_de_clientes_mandar(uuid, uuid[], text, int, text) is
  'Mensagem ao lote todo (03/12/2026): confere cada conversa (cliente, não tirado, pode receber, sem a cortesia de 72 h), separa dentro e fora das 24 h e põe na fila de app.lotes_de_clientes_rodar.';

-- A cortesia do Disparo: recebeu mensagem nossa nas últimas 72 h e não respondeu.
create or replace function app.lote_cortesia(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.messages m join public.conversations c on c.id = m.conversation_id
     where m.conversation_id = p_conversation_id and m.direction = 'out'::app.msg_direction
       and m.status <> 'failed'::app.msg_status
       and coalesce(m.sent_at, m.created_at) > now() - interval '72 hours'
       and (c.last_inbound_at is null or coalesce(m.sent_at, m.created_at) > c.last_inbound_at))
$$;
revoke all on function app.lote_cortesia(uuid) from public, anon, authenticated;

-- Pausar, retomar e cancelar. Cancelar tira da fila quem ainda não recebeu nada
-- e quem recebeu o modelo mas ainda não respondeu (o texto não sai mais).
create or replace function public.lote_de_clientes_envio_mudar(p_id uuid, p_acao text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.lotes_de_clientes_envios%rowtype;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into e from public.lotes_de_clientes_envios where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'envio_inexistente');
  end if;
  if p_acao = 'pausar' and e.status = 'enviando' then
    update public.lotes_de_clientes_envios set status = 'pausado', atualizado_em = now() where id = p_id;
  elsif p_acao = 'retomar' and e.status in ('pausado', 'parado') then
    update public.lotes_de_clientes_envios
       set status = 'enviando', motivo_parada = null, proximo_em = now(), atualizado_em = now()
     where id = p_id;
  elsif p_acao = 'cancelar' and e.status in ('enviando', 'pausado', 'parado', 'concluido') then
    update public.lotes_de_clientes_envios_itens
       set status = 'cancelada', motivo = 'cancelado'
     where envio_id = p_id and status in ('pendente', 'esperando', 'respondeu');
    update public.lotes_de_clientes_envios
       set status = 'cancelado', concluido_em = coalesce(concluido_em, now()), atualizado_em = now()
     where id = p_id;
  else
    return jsonb_build_object('ok', false, 'motivo', 'acao_invalida');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
-- 4. Mandar: o texto, o modelo e o que acontece com a IA
-- =====================================================================
-- As duas inserem em `messages` como mensagem de gente, assinada por quem montou
-- o envio. A porteira (`messages_guard`) confere supressão, horário e tetos e
-- recusa com "Envio recusado: <motivo>", como em qualquer envio.
create or replace function app.lote_mandar_texto(p_conversation_id uuid, p_texto text, p_autor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, sent_by, origin)
  values (p_conversation_id, 'out'::app.msg_direction, 'text'::app.msg_type, 'queued'::app.msg_status,
          p_texto, 'human', p_autor, 'crm')
  returning id into v_msg;
  return v_msg;
end $$;
revoke all on function app.lote_mandar_texto(uuid, text, uuid) from public, anon, authenticated;

create or replace function app.lote_mandar_modelo(p_conversation_id uuid, p_modelo_id int, p_autor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t        public.message_templates%rowtype;
  v_params jsonb := '{}'::jsonb;
  v_var    text;
  v_msg    uuid;
begin
  -- O cumprimento é o do período em que ESTE sai.
  select * into t from public.message_templates
   where id = app.modelo_da_hora(p_modelo_id) and is_active and channel = 'whatsapp'::app.channel;
  if not found then
    raise exception 'Envio recusado: modelo_inexistente';
  end if;
  if not coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false) then
    raise exception 'Envio recusado: modelo_nao_aprovado_na_meta';
  end if;
  foreach v_var in array coalesce(app.modelo_variaveis(t.body), '{}'::text[]) loop
    v_params := v_params || jsonb_build_object(v_var,
      case v_var when 'atendente' then app.primeiro_nome(p_autor) else app.saudacao_do_momento() end);
  end loop;
  insert into public.messages (conversation_id, direction, type, status, body,
                               template_id, template_params, author_kind, sent_by, origin)
  values (p_conversation_id, 'out'::app.msg_direction, 'template'::app.msg_type, 'queued'::app.msg_status,
          app.modelo_renderizar(t.body, v_params), t.id, v_params, 'human', p_autor, 'crm')
  returning id into v_msg;
  return v_msg;
end $$;
revoke all on function app.lote_mandar_modelo(uuid, int, uuid) from public, anon, authenticated;

-- Depois que o TEXTO sai: "a IA continua" devolve a conversa à IA (a mensagem
-- do lote não conta como "a equipe assumiu"); "a equipe responde" para a IA até
-- alguém religar. Quem parou a IA à mão continua mandando: nada muda.
create or replace function app.lote_ia_depois(p_conversation_id uuid, p_depois text, p_ia_continua boolean,
                                              p_lote text, p_autor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.ia_atendimento%rowtype;
begin
  select * into a from public.ia_atendimento where conversation_id = p_conversation_id;
  if a.estado = 'parada' and a.mudou_por is not null then
    return;
  end if;
  if p_depois = 'equipe' then
    perform app.ia_atendente_mudar(p_conversation_id, 'parada',
      format('Mensagem do lote "%s": a equipe responde.', p_lote), p_autor);
  elsif p_ia_continua then
    perform app.ia_atendente_mudar(p_conversation_id, 'atendendo',
      format('Mensagem do lote "%s": a IA continua.', p_lote), p_autor);
  end if;
end $$;
revoke all on function app.lote_ia_depois(uuid, text, boolean, text, uuid) from public, anon, authenticated;

-- Um item da fila. `p_resposta`: é o texto depois da resposta ao modelo.
-- Devolve {ok} ou {ok:false, motivo}; quem chama decide se espera ou pula.
create or replace function app.lote_enviar_item(p_item bigint, p_resposta boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  it      public.lotes_de_clientes_envios_itens%rowtype;
  e       public.lotes_de_clientes_envios%rowtype;
  c       public.conversations%rowtype;
  v_lote  text;
  v_papel text;
  v_msg   uuid;
begin
  select * into it from public.lotes_de_clientes_envios_itens where id = p_item for update;
  select * into e from public.lotes_de_clientes_envios where id = it.envio_id;
  select * into c from public.conversations where id = it.conversation_id;
  select l.nome into v_lote from public.lotes_de_clientes l where l.id = e.lote_id;

  select p.role::text into v_papel from public.profiles p where p.id = e.criado_por and p.is_active;
  if v_papel is null or v_papel not in ('admin', 'gestor', 'sdr') then
    return jsonb_build_object('ok', false, 'motivo', 'autor_sem_permissao');
  end if;
  if c.bloqueada_em is not null
     or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null then
    return jsonb_build_object('ok', false, 'motivo', 'pediu_para_sair');
  end if;

  if p_resposta then
    -- O cliente respondeu ao modelo. Se a conversa já andou (alguém da equipe
    -- ou a IA falou depois do modelo), o texto do lote chegaria fora de hora.
    if exists (select 1 from public.messages m
                where m.conversation_id = c.id and m.direction = 'out'::app.msg_direction
                  and m.id <> it.modelo_msg and m.author_kind in ('human', 'bot_ai')
                  and m.created_at > it.modelo_em) then
      return jsonb_build_object('ok', false, 'motivo', 'conversa_seguiu');
    end if;
    if not app.janela_de_24h_aberta(c.id, now()) then
      return jsonb_build_object('ok', false, 'motivo', 'janela_24h_fechou');
    end if;
  elsif app.lote_cortesia(c.id) then
    return jsonb_build_object('ok', false, 'motivo', 'mensagem_recente_sem_resposta');
  end if;

  perform set_config('request.jwt.claims',
                     jsonb_build_object('sub', e.criado_por, 'role', 'authenticated',
                                        'app_metadata', jsonb_build_object('app_role', v_papel))::text,
                     true);

  -- Dentro das 24 h (ou acabou de responder): o texto. Quem era "texto" e teve a
  -- janela fechada na espera recebe o modelo, se o envio tem um.
  if p_resposta or app.janela_de_24h_aberta(c.id, now()) then
    v_msg := app.lote_mandar_texto(c.id, it.texto, e.criado_por);
    update public.lotes_de_clientes_envios_itens
       set status = 'enviada', texto_msg = v_msg, enviada_em = now(), motivo = null
     where id = it.id;
    perform app.lote_ia_depois(c.id, e.depois, it.ia_continua, v_lote, e.criado_por);
    return jsonb_build_object('ok', true, 'message_id', v_msg);
  end if;

  if e.modelo_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'janela_24h_fechou');
  end if;
  v_msg := app.lote_mandar_modelo(c.id, e.modelo_id, e.criado_por);
  update public.lotes_de_clientes_envios_itens
     set status = 'esperando', modelo_msg = v_msg, modelo_em = now(), motivo = null
   where id = it.id;
  if e.depois = 'equipe' then
    perform app.lote_ia_depois(c.id, 'equipe', false, v_lote, e.criado_por);
  end if;
  return jsonb_build_object('ok', true, 'message_id', v_msg);
end $$;
revoke all on function app.lote_enviar_item(bigint, boolean) from public, anon, authenticated;

-- =====================================================================
-- 5. O relógio (a cada minuto)
-- =====================================================================
-- Uma mensagem por envio a cada 45 s a 3 min, como alguém digitando. A porteira
-- dizendo "agora não" (fora do horário, teto do dia ou da hora) faz o envio
-- esperar, sem pular ninguém. Três pedidos de saída acima de 2% param o envio.
-- E os textos que esperam a resposta ao modelo e não saíram na hora (o cliente
-- respondeu fora do horário) tentam de novo aqui.
create or replace function app.lotes_de_clientes_rodar()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  e        public.lotes_de_clientes_envios%rowtype;
  v_item   bigint;
  v_ret    jsonb;
  v_motivo text;
  v_env    int;
  v_sai    int;
  v_tent   int;
  v_quando timestamptz;
  v_feitos int := 0;
  v_dia    date := (now() at time zone 'America/Fortaleza')::date;
begin
  for e in
    select * from public.lotes_de_clientes_envios
     where status = 'enviando' and proximo_em <= now()
     order by proximo_em
     for update skip locked
  loop
    select count(*),
           count(*) filter (where app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null)
      into v_env, v_sai
      from public.lotes_de_clientes_envios_itens x
      join public.conversations c on c.id = x.conversation_id
     where x.envio_id = e.id and (x.modelo_msg is not null or x.texto_msg is not null);
    if v_sai >= 3 and v_sai > 0.02 * greatest(v_env, 1) then
      update public.lotes_de_clientes_envios
         set status = 'parado', atualizado_em = now(),
             motivo_parada = format('%s de %s clientes pediram para sair ou bloquearam. Revise a mensagem antes de retomar.',
                                    v_sai, v_env)
       where id = e.id;
      continue;
    end if;

    v_tent := 0;
    loop
      v_tent := v_tent + 1;
      exit when v_tent > 20;
      select x.id into v_item from public.lotes_de_clientes_envios_itens x
       where x.envio_id = e.id and x.status = 'pendente'
       order by x.posicao limit 1
       for update skip locked;
      if not found then
        update public.lotes_de_clientes_envios
           set status = 'concluido', concluido_em = now(), atualizado_em = now()
         where id = e.id;
        exit;
      end if;

      begin
        v_ret := app.lote_enviar_item(v_item, false);
      exception when others then
        v_ret := jsonb_build_object('ok', false,
                   'motivo', coalesce(substring(sqlerrm from 'Envio recusado: ([a-z0-9_]+)'), 'erro'),
                   'detalhe', left(sqlerrm, 300));
      end;
      perform set_config('request.jwt.claims', '', true);

      if (v_ret ->> 'ok')::boolean then
        update public.lotes_de_clientes_envios
           set atualizado_em = now(),
               proximo_em = now() + make_interval(secs => 45 + random() * 135)
         where id = e.id;
        v_feitos := v_feitos + 1;
        exit;
      end if;

      v_motivo := v_ret ->> 'motivo';
      if app.envio_motivo_de_espera(v_motivo) then
        v_quando := case
          when v_motivo = 'teto_iniciadas_hora' then now() + interval '15 minutes'
          when v_motivo like 'janela\_%' escape '\' then
            (app.janela_do_canal('whatsapp'::app.channel, now(), false) ->> 'abre_em')::timestamptz
          else app.proxima_abertura_do_canal(v_dia, 'whatsapp'::app.channel, false)
        end;
        update public.lotes_de_clientes_envios
           set atualizado_em = now(),
               proximo_em = coalesce(v_quando, now() + interval '30 minutes') + make_interval(secs => random() * 600)
         where id = e.id;
        exit;
      end if;

      if v_motivo in ('modelo_nao_aprovado_na_meta', 'modelo_inexistente', 'autor_sem_permissao') then
        update public.lotes_de_clientes_envios
           set status = 'parado', atualizado_em = now(),
               motivo_parada = case v_motivo
                 when 'autor_sem_permissao' then 'Quem montou a mensagem não está mais ativo no CRM. Mande de novo com outra pessoa.'
                 else 'A Meta não aceita mais este modelo (pausado ou recusado). Cancele e mande de novo com outro.' end
         where id = e.id;
        exit;
      end if;

      update public.lotes_de_clientes_envios_itens
         set status = 'pulada', motivo = v_motivo
       where id = v_item;
    end loop;
  end loop;

  -- Os textos que esperam a resposta e não saíram na hora.
  for v_item in
    select x.id from public.lotes_de_clientes_envios_itens x
      join public.lotes_de_clientes_envios le on le.id = x.envio_id
     where x.status = 'respondeu' and le.status <> 'cancelado'
     order by x.respondeu_em
     limit 50
     for update of x skip locked
  loop
    begin
      v_ret := app.lote_enviar_item(v_item, true);
    exception when others then
      v_ret := jsonb_build_object('ok', false,
                 'motivo', coalesce(substring(sqlerrm from 'Envio recusado: ([a-z0-9_]+)'), 'erro'));
    end;
    perform set_config('request.jwt.claims', '', true);
    if (v_ret ->> 'ok')::boolean then
      v_feitos := v_feitos + 1;
    elsif not app.envio_motivo_de_espera(v_ret ->> 'motivo') then
      update public.lotes_de_clientes_envios_itens
         set status = 'pulada', motivo = v_ret ->> 'motivo'
       where id = v_item;
    end if;
  end loop;

  -- Quem recebeu o modelo e não respondeu em 7 dias: o texto não sai mais.
  update public.lotes_de_clientes_envios_itens
     set status = 'pulada', motivo = 'nao_respondeu'
   where status = 'esperando' and modelo_em < now() - interval '7 days';
  return v_feitos;
end $$;
revoke all on function app.lotes_de_clientes_rodar() from public, anon, authenticated;

-- =====================================================================
-- 6. O cliente respondeu ao modelo: o texto sai na hora
-- =====================================================================
-- Na mesma transação da mensagem que chegou, como a resposta ao botão do
-- Disparo. Assim a última mensagem da conversa passa a ser a nossa e a IA não
-- responde em cima ("Bom dia!" → texto do lote; quem fala depois é o cliente).
-- Fora do horário a porteira recusa: o item fica "respondeu" e o relógio manda
-- quando abrir. Uma resposta que é pedido de saída não recebe o texto.
create or replace function app.lote_resposta_do_cliente(p_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m       public.messages%rowtype;
  v_item  bigint;
  v_ret   jsonb;
  v_claim text := current_setting('request.jwt.claims', true);
begin
  select * into m from public.messages where id = p_message_id;
  if not found or m.direction <> 'in'::app.msg_direction
     or m.type in ('reaction'::app.msg_type, 'system'::app.msg_type) then
    return jsonb_build_object('agiu', false);
  end if;

  select x.id into v_item
    from public.lotes_de_clientes_envios_itens x
    join public.lotes_de_clientes_envios e on e.id = x.envio_id
   where x.conversation_id = m.conversation_id and x.status = 'esperando'
     and e.status <> 'cancelado' and x.modelo_em < m.created_at
   order by x.modelo_em desc
   limit 1
   for update of x skip locked;
  if not found then
    return jsonb_build_object('agiu', false);
  end if;

  if m.type = 'text'::app.msg_type and app.wa_parece_optout(m.body) then
    update public.lotes_de_clientes_envios_itens
       set status = 'pulada', motivo = 'pediu_para_sair', respondeu_em = m.created_at
     where id = v_item;
    return jsonb_build_object('agiu', true, 'o_que', 'saiu');
  end if;

  update public.lotes_de_clientes_envios_itens
     set status = 'respondeu', respondeu_em = m.created_at
   where id = v_item;

  begin
    v_ret := app.lote_enviar_item(v_item, true);
  exception when others then
    v_ret := jsonb_build_object('ok', false,
               'motivo', coalesce(substring(sqlerrm from 'Envio recusado: ([a-z0-9_]+)'), 'erro'));
  end;
  perform set_config('request.jwt.claims', coalesce(v_claim, ''), true);

  if not (v_ret ->> 'ok')::boolean and not app.envio_motivo_de_espera(v_ret ->> 'motivo') then
    update public.lotes_de_clientes_envios_itens
       set status = 'pulada', motivo = v_ret ->> 'motivo'
     where id = v_item;
  end if;
  return jsonb_build_object('agiu', true, 'resultado', v_ret);
end $$;
revoke all on function app.lote_resposta_do_cliente(uuid) from public, anon, authenticated;

create or replace function app.messages_lote_resposta()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Barato quando não há nada esperando: o índice parcial responde.
  if exists (select 1 from public.lotes_de_clientes_envios_itens x
              where x.conversation_id = new.conversation_id and x.status = 'esperando') then
    begin
      perform app.lote_resposta_do_cliente(new.id);
    exception when others then
      -- A mensagem que chegou vale mais que o texto do lote.
      raise warning 'lote_resposta_do_cliente(%): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
revoke all on function app.messages_lote_resposta() from public, anon, authenticated;

drop trigger if exists messages_lote_resposta on public.messages;
create trigger messages_lote_resposta
  after insert on public.messages
  for each row when (new.direction = 'in'::app.msg_direction)
  execute function app.messages_lote_resposta();

-- =====================================================================
-- 7. O que a tela lê: as mensagens do lote e como cada uma foi
-- =====================================================================
create or replace function public.lote_de_clientes_envios(p_lote uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  return jsonb_build_object('ok', true, 'envios', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id,
             'texto', e.texto,
             'modelo', (select case when t.template_code like 'GEN-ABR-OLA-%'
                                    then 'Bom dia / Boa tarde / Boa noite' else t.name end
                          from public.message_templates t where t.id = e.modelo_id),
             'depois', e.depois,
             'status', e.status,
             'motivo_parada', e.motivo_parada,
             'proximo_em', e.proximo_em,
             'criado_em', e.criado_em,
             'criado_por', (select p.full_name from public.profiles p where p.id = e.criado_por),
             'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'conversa', x.conversation_id,
                         'jeito', x.jeito,
                         'status', x.status,
                         'motivo', x.motivo,
                         'enviada_em', x.enviada_em,
                         'modelo_em', x.modelo_em,
                         'respondeu_em', x.respondeu_em,
                         -- Leu: a mensagem do lote (ou o modelo) chegou como lida.
                         'leu', exists (select 1 from public.messages mm
                                         where mm.id in (x.texto_msg, x.modelo_msg)
                                           and mm.status = 'read'::app.msg_status),
                         -- Respondeu depois do texto do lote.
                         'respondeu_ao_texto', x.enviada_em is not null and exists (
                            select 1 from public.messages mi
                             where mi.conversation_id = x.conversation_id
                               and mi.direction = 'in'::app.msg_direction
                               and mi.created_at > x.enviada_em)
                       ) order by x.posicao), '[]'::jsonb)
                         from public.lotes_de_clientes_envios_itens x where x.envio_id = e.id)
           ) order by e.criado_em desc)
      from (select * from public.lotes_de_clientes_envios
             where lote_id = p_lote order by criado_em desc limit 5) e), '[]'::jsonb));
end $$;

revoke all on function public.lote_de_clientes_mandar(uuid, uuid[], text, int, text) from public, anon;
revoke all on function public.lote_de_clientes_envio_mudar(uuid, text) from public, anon;
revoke all on function public.lote_de_clientes_envios(uuid) from public, anon;
grant execute on function public.lote_de_clientes_mandar(uuid, uuid[], text, int, text) to authenticated;
grant execute on function public.lote_de_clientes_envio_mudar(uuid, text) to authenticated;
grant execute on function public.lote_de_clientes_envios(uuid) to authenticated;

-- O relógio. Na KOMUNE não há lote, e a volta acaba na primeira consulta.
select cron.unschedule(jobid) from cron.job where jobname = 'lotes_de_clientes_envios';
select cron.schedule('lotes_de_clientes_envios', '* * * * *', 'select app.lotes_de_clientes_rodar()');
  $corpo$;
end
$so_imova$;
