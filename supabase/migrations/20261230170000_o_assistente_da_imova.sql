-- =====================================================================
-- O Assistente Imova: o Claude dentro do CRM (30/12/2026)
-- =====================================================================
-- O pedido do dono (30/12): "quando eu quero que a IA que atende mande alguma mensagem
-- ou faça alguma coisa, eu preciso ir ao VS Code. Quero um campo dentro do sistema, muito
-- semelhante com o que fazemos aqui". Decisões dele: toda mensagem mostra o texto e o
-- destinatário e só sai no toque em Enviar; botão no topo, em qualquer tela; só admins.
-- Depois de ver a primeira versão no computador, no mesmo dia: "quero que essa IA seja
-- basicamente o Claude, da mesma forma que eu uso aqui".
--
-- POR ISSO: a IA lê o que o admin lê (busca de leads, conversas inteiras, imóveis, caderno e
-- as mesmas consultas e tabelas do conector do Claude, `app.api_v1_*`), em quantos passos
-- precisar, e cada passo aparece no chat. O que muda alguma coisa vira um cartão para o admin
-- confirmar: a mensagem (aqui) e as ações (visita, etapa, caderno, preço e lote, na migração
-- 20261230171000).
--
-- O QUE MUDA:
--   * quatro tabelas: `assistente_conversas`, `assistente_itens` (o que aparece no chat),
--     `assistente_mensagens` (o rascunho que espera o toque do admin) e `assistente_acoes`
--     (a ação que espera o mesmo toque);
--   * a fila `assistente_jobs` (worker `ai`), separada de `ai_jobs`: um pedido do admin não
--     entra na frente nem atrás de cliente esperando resposta;
--   * o site: `assistente_pedir`, `assistente_parar`, `assistente_conversas`,
--     `assistente_abrir`, `assistente_mensagem_enviar`, `assistente_mensagem_cancelar` (só admin, só o que é dele);
--   * o worker: `assistente_pedido`, `assistente_ferramenta` (lê, e prepara os cartões),
--     `assistente_responder`, `assistente_falhar`;
--   * a mensagem guardada (janela de 24 h fechada) sai quando o cliente escrever
--     (`app.assistente_soltar`, no molde de `app.ia_decisao_soltar`);
--   * `app.ia_ritmo_parar`: a fala pedida pelo admin sai inteira mesmo que o cliente escreva
--     em cima, como já era com a resposta de decisão.
--
-- O QUE NÃO MUDA (WhatsApp intocável): nenhuma porta nova de envio. Com a janela aberta, a
-- fala sai por `app.ia_decisao_falar` (a IA que atende, com o ritmo dela; se alguém assumiu
-- a conversa, sai no nome do admin). Com a janela fechada, só o cumprimento já aprovado, por
-- `app.lote_mandar_modelo`. A porteira (`messages_guard`) vale igual para tudo.
--
-- AS TRAVAS:
--   * o modelo de IA nunca envia: quem envia é o admin, com a sessão dele;
--   * chegou mensagem do cliente depois do rascunho: a tela mostra e pede para confirmar;
--   * cliente que pediu para não receber, bloqueado ou excluído: não sai;
--   * o gasto conta em `ai_runs` como `assistant`. Na linha de alerta do orçamento param os
--     dois, ele e a IA que atende (`app.ia_pode_gastar`); por isso ele para de aceitar pedido
--     ANTES, a 95% da linha: o que o admin pergunta não cala a IA com os clientes.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop trigger messages_resposta_do_assistente on public.messages;
--   drop function das listadas acima (public.assistente_*, app.assistente_*,
--   app.messages_resposta_do_assistente); drop table assistente_acoes, assistente_mensagens,
--   assistente_itens, assistente_conversas; delete das duas linhas de ingest_queues e pgmq.drop_queue das
--   duas filas; em `app.ia_ritmo_parar`, tirar 'assistente' da lista.
-- =====================================================================

do $imova$
declare
  v_def text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O assistente é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. As tabelas
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.assistente_conversas (
  id        uuid primary key default gen_random_uuid(),
  dono      uuid not null references public.profiles(id) on delete cascade,
  titulo    text not null check (char_length(titulo) between 1 and 80),
  criada_em timestamptz not null default now(),
  mexida_em timestamptz not null default now()
);
create index if not exists assistente_conversas_do_dono
  on public.assistente_conversas (dono, mexida_em desc);

create table if not exists public.assistente_itens (
  id           bigint generated always as identity primary key,
  conversa_id  uuid not null references public.assistente_conversas(id) on delete cascade,
  tipo         text not null check (tipo in ('pedido', 'fala', 'escolha', 'lista', 'mensagem', 'acao')),
  texto        text check (char_length(texto) <= 8000),
  -- No pedido: `passos` (o que a IA fez, para a tela) e `preparados` (os cartões que saem
  -- junto com a resposta).
  dados        jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  -- A conversa de cliente que estava aberta na tela quando o admin pediu.
  aberta_id    uuid references public.conversations(id) on delete set null,
  -- Só o pedido tem situação: é ele que espera resposta.
  situacao     text check (situacao in ('na_fila', 'pensando', 'pronto', 'falhou')),
  motivo       text,
  pensando_em  timestamptz,
  em_resposta_a bigint references public.assistente_itens(id) on delete cascade,
  ai_run_id    bigint,
  prompt_version text,
  criado_em    timestamptz not null default now(),
  check ((tipo = 'pedido') = (situacao is not null))
);
create index if not exists assistente_itens_da_conversa on public.assistente_itens (conversa_id, id);
create index if not exists assistente_itens_da_aberta on public.assistente_itens (aberta_id)
  where aberta_id is not null;
create index if not exists assistente_itens_da_resposta on public.assistente_itens (em_resposta_a)
  where em_resposta_a is not null;

create table if not exists public.assistente_mensagens (
  id              uuid primary key default gen_random_uuid(),
  item_id         bigint not null unique references public.assistente_itens(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  texto           text not null check (char_length(btrim(texto)) between 1 and 1000),
  texto_da_ia     text not null,
  situacao        text not null default 'rascunho'
                  check (situacao in ('rascunho', 'enviada', 'guardada', 'cancelada', 'substituida',
                                      'pediu_para_sair', 'time_ja_respondeu', 'venceu')),
  -- Até quando a IA tinha lido a conversa ao escrever. Mensagem do cliente depois disso
  -- faz a tela pedir confirmação.
  viu_ate         timestamptz not null default now(),
  -- Quem falou: a IA que atende ou o admin (quando alguém assumiu a conversa).
  como            text check (como in ('ia', 'admin')),
  modelo_msg      uuid references public.messages(id) on delete set null,
  modelo_em       timestamptz,
  guardada_em     timestamptz,
  message_id      uuid references public.messages(id) on delete set null,
  decidida_por    uuid references public.profiles(id) on delete set null,
  decidida_em     timestamptz,
  motivo          text,
  criada_em       timestamptz not null default now()
);
create index if not exists assistente_mensagens_da_conversa
  on public.assistente_mensagens (conversation_id);
-- Uma mensagem guardada por cliente: duas sairiam juntas quando ele escrevesse.
create unique index if not exists assistente_mensagens_guardada
  on public.assistente_mensagens (conversation_id) where situacao = 'guardada';

-- A ação que a IA preparou (visita, etapa, caderno, preço, lote) e que só o admin executa.
create table if not exists public.assistente_acoes (
  id           uuid primary key default gen_random_uuid(),
  item_id      bigint not null unique references public.assistente_itens(id) on delete cascade,
  acao         text not null check (acao in ('visita', 'etapa', 'nota', 'preco', 'lote')),
  -- O que vai para a função do CRM, já conferido e com os ids de verdade.
  dados        jsonb not null check (jsonb_typeof(dados) = 'object'),
  -- O que o admin lê no cartão, montado pelo banco a partir dos mesmos dados.
  resumo       jsonb not null check (jsonb_typeof(resumo) = 'object'),
  situacao     text not null default 'proposta' check (situacao in ('proposta', 'feita', 'cancelada', 'substituida')),
  resultado    jsonb,
  motivo       text,
  decidida_por uuid references public.profiles(id) on delete set null,
  decidida_em  timestamptz,
  criada_em    timestamptz not null default now()
);

alter table public.assistente_conversas enable row level security;
alter table public.assistente_itens     enable row level security;
alter table public.assistente_mensagens enable row level security;
alter table public.assistente_acoes     enable row level security;

revoke all on public.assistente_conversas, public.assistente_itens, public.assistente_mensagens,
  public.assistente_acoes from public, anon, authenticated;
grant select on public.assistente_conversas, public.assistente_itens, public.assistente_mensagens,
  public.assistente_acoes to authenticated;

-- Cada admin vê o próprio chat. Escrever, só pelas funções abaixo.
drop policy if exists assistente_conversas_do_dono on public.assistente_conversas;
create policy assistente_conversas_do_dono on public.assistente_conversas
  for select to authenticated using (dono = auth.uid() and app.is_admin());
drop policy if exists assistente_itens_do_dono on public.assistente_itens;
create policy assistente_itens_do_dono on public.assistente_itens
  for select to authenticated using (exists (
    select 1 from public.assistente_conversas k
     where k.id = conversa_id and k.dono = auth.uid() and app.is_admin()));
drop policy if exists assistente_mensagens_do_dono on public.assistente_mensagens;
create policy assistente_mensagens_do_dono on public.assistente_mensagens
  for select to authenticated using (exists (
    select 1 from public.assistente_itens i join public.assistente_conversas k on k.id = i.conversa_id
     where i.id = item_id and k.dono = auth.uid() and app.is_admin()));

drop policy if exists assistente_acoes_do_dono on public.assistente_acoes;
create policy assistente_acoes_do_dono on public.assistente_acoes
  for select to authenticated using (exists (
    select 1 from public.assistente_itens i join public.assistente_conversas k on k.id = i.conversa_id
     where i.id = item_id and k.dono = auth.uid() and app.is_admin()));

-- O que foi mandado ou feito, por quem e com que texto fica na auditoria.
drop trigger if exists audit_assistente_acoes on public.assistente_acoes;
create trigger audit_assistente_acoes
  after insert or update or delete on public.assistente_acoes
  for each row execute function app.audit();
drop trigger if exists audit_assistente_mensagens on public.assistente_mensagens;
create trigger audit_assistente_mensagens
  after insert or update or delete on public.assistente_mensagens
  for each row execute function app.audit();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A fila
  -- -------------------------------------------------------------------
  execute $ddl$
insert into public.ingest_queues (name, worker, visibility_seconds, max_attempts, dlq, description) values
  ('assistente_dlq', 'ai', 3600, 1, null,
   'Dead-letter do Assistente Imova: pedido que falhou além do teto. Ninguém consome automaticamente.')
on conflict (name) do update
  set worker = excluded.worker, visibility_seconds = excluded.visibility_seconds,
      max_attempts = excluded.max_attempts, dlq = excluded.dlq, description = excluded.description;
insert into public.ingest_queues (name, worker, visibility_seconds, max_attempts, dlq, description) values
  ('assistente_jobs', 'ai', 360, 2, 'assistente_dlq',
   'Um pedido do admin no Assistente Imova ({"pedido": 123, "chave": "pedido:123"}). Fila própria: não disputa lugar com o cliente que espera resposta.')
on conflict (name) do update
  set worker = excluded.worker, visibility_seconds = excluded.visibility_seconds,
      max_attempts = excluded.max_attempts, dlq = excluded.dlq, description = excluded.description;
  $ddl$;
  if not exists (select 1 from pgmq.list_queues() q where q.queue_name = 'assistente_dlq') then
    perform pgmq.create('assistente_dlq');
  end if;
  if not exists (select 1 from pgmq.list_queues() q where q.queue_name = 'assistente_jobs') then
    perform pgmq.create('assistente_jobs');
  end if;

  -- -------------------------------------------------------------------
  -- 3. Peças pequenas
  -- -------------------------------------------------------------------
  execute $ddl$
-- O apelido do lead para o modelo: "lead-3fa29c". Nunca o uuid nem o telefone.
create or replace function app.assistente_ref(p_conversa uuid)
returns text language sql immutable set search_path = '' as $fn$
  select 'lead-' || left(replace(p_conversa::text, '-', ''), 6)
$fn$;

-- O caminho de volta. Dois leads com o mesmo começo: não adivinha, devolve nulo.
create or replace function app.assistente_do_ref(p_ref text)
returns uuid language sql stable security definer set search_path = '' as $fn$
  select case when count(*) = 1 then (array_agg(c.id))[1] end
    from public.conversations c
   where lower(btrim(coalesce(p_ref, ''))) ~ '^lead-[0-9a-f]{6}$'
     and c.channel = 'whatsapp'::app.channel
     and left(c.id::text, 6) = substr(lower(btrim(p_ref)), 6)
$fn$;

create or replace function app.assistente_nome_inteiro(p_conversa uuid)
returns text language sql stable security definer set search_path = '' as $fn$
  select coalesce(nullif(btrim(o.name), ''), nullif(btrim(c.peer_nome), ''),
                  app.telefone_legivel(c.peer_phone_e164))
    from public.conversations c
    left join public.organizations o on o.id = c.organization_id
   where c.id = p_conversa
$fn$;

-- "Marina C.": o que o modelo lê. Sem nome de gente (telefone, sigla): "sem nome".
create or replace function app.assistente_nome_curto(p_nome text)
returns text language sql immutable set search_path = '' as $fn$
  select case
           when p_nome is null or p_nome ~ '\d' or btrim(p_nome) = '' then 'sem nome'
           when array_length(p, 1) = 1 then p[1]
           else p[1] || ' ' || upper(left(p[array_length(p, 1)], 1)) || '.'
         end
    from (select regexp_split_to_array(btrim(coalesce(p_nome, '')), '\s+') as p) s
$fn$;

create or replace function app.assistente_limpo(p_texto text)
returns text language sql stable set search_path = '' as $fn$
  select lower(extensions.unaccent(btrim(coalesce(p_texto, ''))))
$fn$;

-- Todas as palavras do pedido aparecem no texto? (sem acento, sem maiúscula, sem "do", "da")
create or replace function app.assistente_tem_palavras(p_texto text, p_busca text)
returns boolean language sql stable set search_path = '' as $fn$
  select coalesce(bool_and(position(w in app.assistente_limpo(p_texto)) > 0), false)
    from regexp_split_to_table(app.assistente_limpo(p_busca), '[^a-z0-9]+') w
   where char_length(w) >= 2 and w <> all (array['de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'um', 'uma', 'os', 'as', 'para', 'com'])
$fn$;

-- "24 dez 2026 às 12h06". Com o mês em número, dia, ano e hora somavam dez dígitos, e a
-- trava de dados pessoais lia um telefone e barrava a busca inteira.
create or replace function app.assistente_quando(p timestamptz)
returns text language sql stable set search_path = '' as $fn$
  select to_char(l, 'FMDD') || ' '
         || (array['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'])[extract(month from l)::int]
         || to_char(l, ' YYYY "às" HH24"h"MI')
    from (select p at time zone 'America/Fortaleza' as l) s
$fn$;

-- "quarta, 30 dez 2026 às 14h20": o modelo precisa do dia da semana para "segunda que vem".
create or replace function app.assistente_dia(p timestamptz)
returns text language sql stable set search_path = '' as $fn$
  select (array['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'])[extract(isodow from p at time zone 'America/Fortaleza')::int]
         || ', ' || app.assistente_quando(p)
$fn$;

-- Os ids que aparecem num resultado e são de gente: a conversa e a ficha viram o mesmo
-- apelido do lead. O robô troca antes de mostrar ao modelo.
create or replace function app.assistente_apelidos(p_texto text)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  with ids as (
    select distinct m[1]::uuid as id
      from regexp_matches(p_texto, '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'g') m
     limit 3000
  ), gente as (
    select i.id, c.id as conversa from ids i join public.conversations c on c.id = i.id and c.channel = 'whatsapp'::app.channel
    union all
    select i.id, (select c.id from public.conversations c
                   where c.organization_id = i.id and c.channel = 'whatsapp'::app.channel
                   order by c.last_message_at desc nulls last limit 1)
      from ids i join public.organizations o on o.id = i.id
  )
  select coalesce(jsonb_object_agg(g.id, jsonb_build_object(
           'lead', app.assistente_ref(g.conversa),
           'nome', app.assistente_nome_curto(app.assistente_nome_inteiro(g.conversa)),
           'inteiro', app.assistente_nome_inteiro(g.conversa))), '{}'::jsonb)
    from gente g where g.conversa is not null
$fn$;

-- O caminho de volta, num filtro ou parâmetro: "lead-3fa29c" vira a ficha, o negócio ou a
-- conversa, conforme o nome do campo. Lista vira texto com vírgulas, como a API espera.
create or replace function app.assistente_parametros(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select coalesce(jsonb_object_agg(k.chave, (
           select string_agg(case when v.x ~* '^lead-[0-9a-f]{6}$' then coalesce((
                    select case when k.chave ~ '(organiza|org_|_org|ficha)' then c.organization_id
                                when k.chave ~ '(deal|negocio)' then app.wa_negocio_da_ficha(c.organization_id)
                                else c.id end::text
                      from public.conversations c where c.id = app.assistente_do_ref(v.x)), v.x)
                    else v.x end, ',' order by v.n)
             from jsonb_array_elements_text(case when jsonb_typeof(k.valor) = 'array' then k.valor
                                                 else jsonb_build_array(k.valor) end) with ordinality v(x, n))), '{}'::jsonb)
    from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) k(chave, valor)
$fn$;

-- O lead do jeito que o cartão mostra ao admin (nome inteiro e telefone: ele é admin).
create or replace function app.assistente_lead(p_conversa uuid)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
           'id', c.id,
           'nome', app.assistente_nome_inteiro(c.id),
           'telefone', app.telefone_legivel(c.peer_phone_e164),
           'temperatura', (select case when f.temperatura in ('quente', 'morno', 'frio') then f.temperatura end
                             from public.funil_clientes f where f.conversation_id = c.id),
           'imovel', (select coalesce(nullif(btrim(a.titulo), ''), i.codigo)
                        from public.interesse_no_imovel i
                        left join public.anuncios a on a.codigo = i.codigo and a.excluido_em is null
                       where i.conversation_id = c.id
                       order by case i.nivel when 'muito' then 0 when 'interessado' then 1 else 2 end,
                                i.atualizado_em desc limit 1),
           'janela_ate', case when c.window_expires_at > now() then c.window_expires_at end,
           'ultima_do_cliente', c.last_inbound_at,
           'ultima_nossa', c.last_outbound_at,
           'ia_atende', app.ia_atende(c.id),
           'nao_pode', case when c.bloqueada_em is not null then 'bloqueado'
                            else app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) end,
           -- Já mandamos mensagem nas últimas 72 h e ele não respondeu: o cumprimento espera.
           'ja_chamado', app.lote_cortesia(c.id))
    from public.conversations c where c.id = p_conversa
$fn$;

-- O cumprimento aprovado na Meta para este momento do dia, ou nulo.
create or replace function app.assistente_cumprimento()
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('id', t.id, 'texto', t.body)
    from public.message_templates b
    join public.message_templates t on t.id = app.modelo_da_hora(b.id)
   where b.template_code = 'GEN-ABR-OLA-MANHA'
     and t.is_active and t.channel = 'whatsapp'::app.channel
     and coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false)
$fn$;

revoke all on function app.assistente_ref(uuid), app.assistente_do_ref(text),
  app.assistente_nome_inteiro(uuid), app.assistente_nome_curto(text), app.assistente_limpo(text),
  app.assistente_tem_palavras(text, text), app.assistente_quando(timestamptz),
  app.assistente_dia(timestamptz), app.assistente_apelidos(text), app.assistente_parametros(jsonb),
  app.assistente_lead(uuid), app.assistente_cumprimento() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O site: pedir, listar, abrir
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.assistente_pedir(p_conversa uuid, p_texto text, p_aberta uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_uid   uuid := auth.uid();
  v_texto text := btrim(coalesce(p_texto, ''));
  v_id    uuid := p_conversa;
  v_item  bigint;
  v_freio jsonb;
begin
  if v_uid is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;
  if char_length(v_texto) > 2000 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_longo_demais');
  end if;
  if v_id is not null and not exists (
       select 1 from public.assistente_conversas k where k.id = v_id and k.dono = v_uid) then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_nao_existe');
  end if;
  -- Dois toques seguidos não viram dois pedidos pagos.
  perform pg_advisory_xact_lock(hashtextextended('assistente:' || v_uid::text, 0));
  if v_id is not null and exists (
       select 1 from public.assistente_itens i
        where i.conversa_id = v_id and i.situacao in ('na_fila', 'pensando')
          and i.criado_em > now() - interval '6 minutes') then
    return jsonb_build_object('ok', false, 'motivo', 'ainda_pensando');
  end if;
  if (select count(*) from public.assistente_itens i
        join public.assistente_conversas k on k.id = i.conversa_id
       where k.dono = v_uid and i.tipo = 'pedido' and i.criado_em > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('ok', false, 'motivo', 'muitos_pedidos');
  end if;
  -- A IA que atende para na linha de alerta. O Assistente deixa os últimos 5% para ela.
  v_freio := app.ia_pode_gastar('assistant');
  if not coalesce((v_freio ->> 'pode')::boolean, false)
     or (v_freio ->> 'gasto_usd')::numeric >= 0.95 * (v_freio ->> 'linha_de_alerta_usd')::numeric then
    return jsonb_build_object('ok', false, 'motivo', 'orcamento');
  end if;

  if v_id is null then
    insert into public.assistente_conversas (dono, titulo)
    values (v_uid, case when char_length(regexp_replace(v_texto, '\s+', ' ', 'g')) > 60
                        then btrim(left(regexp_replace(v_texto, '\s+', ' ', 'g'), 59)) || '…'
                        else regexp_replace(v_texto, '\s+', ' ', 'g') end)
    returning id into v_id;
  else
    update public.assistente_conversas set mexida_em = now() where id = v_id;
  end if;

  insert into public.assistente_itens (conversa_id, tipo, texto, situacao, aberta_id)
  values (v_id, 'pedido', v_texto, 'na_fila',
          (select c.id from public.conversations c where c.id = p_aberta and c.channel = 'whatsapp'::app.channel))
  returning id into v_item;
  perform app.esteira_enfileirar('assistente_jobs',
            jsonb_build_object('pedido', v_item, 'chave', 'pedido:' || v_item), 'pedido:' || v_item);
  return jsonb_build_object('ok', true, 'conversa', v_id, 'pedido', v_item);
end $fn$;

-- "Parar": o robô percebe na próxima ferramenta e larga o pedido.
create or replace function public.assistente_parar(p_conversa uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update public.assistente_itens i set situacao = 'falhou', motivo = 'parado'
    from public.assistente_conversas k
   where i.conversa_id = p_conversa and k.id = i.conversa_id and k.dono = auth.uid()
     and i.tipo = 'pedido' and i.situacao in ('na_fila', 'pensando');
  return jsonb_build_object('ok', true, 'parou', found);
end $fn$;

create or replace function public.assistente_conversas()
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  return jsonb_build_object('ok', true, 'conversas', (
    select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'titulo', k.titulo, 'mexida_em', k.mexida_em)
                              order by k.mexida_em desc), '[]'::jsonb)
      from (select * from public.assistente_conversas where dono = auth.uid()
             order by mexida_em desc limit 40) k));
end $fn$;

create or replace function public.assistente_abrir(p_conversa uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  k public.assistente_conversas%rowtype;
  v_itens jsonb;
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into k from public.assistente_conversas where id = p_conversa and dono = auth.uid();
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_nao_existe');
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object('id', i.id, 'tipo', i.tipo, 'texto', i.texto, 'criado_em', i.criado_em)
           || case
                when i.tipo = 'pedido' then
                  jsonb_build_object('situacao', i.situacao, 'motivo', i.motivo,
                                     'passos', coalesce(i.dados -> 'passos', '[]'::jsonb))
                when i.tipo in ('escolha', 'lista') then
                  jsonb_build_object('leads', (
                    select coalesce(jsonb_agg(app.assistente_lead((l.x ->> 'id')::uuid)
                                              || jsonb_build_object('porque', l.x ->> 'porque')
                                              order by l.n), '[]'::jsonb)
                      from jsonb_array_elements(coalesce(i.dados -> 'leads', '[]'::jsonb))
                             with ordinality l(x, n)
                     where exists (select 1 from public.conversations c where c.id = (l.x ->> 'id')::uuid)))
                when i.tipo = 'mensagem' then
                  jsonb_build_object('avisos', coalesce(i.dados -> 'avisos', '[]'::jsonb), 'mensagem', (
                    select jsonb_build_object(
                             'id', m.id, 'texto', m.texto,
                             'situacao', case when m.situacao = 'guardada'
                                                   and m.guardada_em <= now() - interval '7 days'
                                              then 'venceu' else m.situacao end,
                             'como', m.como, 'decidida_em', m.decidida_em, 'modelo_em', m.modelo_em,
                             'motivo', m.motivo,
                             'lead', app.assistente_lead(m.conversation_id),
                             -- O que ele escreveu depois que a IA leu a conversa.
                             'nova', case when m.situacao = 'rascunho' then (
                               select coalesce(nullif(btrim(x.body), ''), nullif(btrim(x.transcript), ''),
                                               'Mandou um arquivo')
                                 from public.messages x
                                where x.conversation_id = m.conversation_id
                                  and x.direction = 'in'::app.msg_direction
                                  and x.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                  and x.created_at > m.viu_ate
                                order by x.created_at desc limit 1) end)
                      from public.assistente_mensagens m where m.item_id = i.id))
                when i.tipo = 'acao' then
                  jsonb_build_object('acao', (
                    select jsonb_build_object('id', x.id, 'acao', x.acao, 'resumo', x.resumo,
                                              'situacao', x.situacao, 'decidida_em', x.decidida_em,
                                              'feito', x.resultado ->> 'feito')
                      from public.assistente_acoes x where x.item_id = i.id))
                else '{}'::jsonb end
           order by i.id), '[]'::jsonb)
    into v_itens
    from (select * from public.assistente_itens where conversa_id = k.id order by id desc limit 200) i
   -- Rascunho de conversa que foi excluída some junto com ela.
   where i.tipo <> 'mensagem'
      or exists (select 1 from public.assistente_mensagens m where m.item_id = i.id);

  return jsonb_build_object('ok', true, 'id', k.id, 'titulo', k.titulo, 'itens', v_itens,
                            'cumprimento', app.assistente_cumprimento() ->> 'texto');
end $fn$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O site: mandar, guardar, cancelar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.assistente_mensagem_enviar(
  p_id uuid, p_texto text, p_jeito text default 'agora', p_confirmo boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_uid    uuid := auth.uid();
  m        public.assistente_mensagens%rowtype;
  c        public.conversations%rowtype;
  v_texto  text := btrim(coalesce(p_texto, ''));
  v_janela boolean;
  v_r      jsonb;
  v_modelo jsonb;
  v_msg    uuid;
begin
  if v_uid is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if p_jeito is null or p_jeito not in ('agora', 'guardar', 'modelo') then
    return jsonb_build_object('ok', false, 'motivo', 'jeito_desconhecido');
  end if;
  select x.* into m from public.assistente_mensagens x
    join public.assistente_itens i on i.id = x.item_id
    join public.assistente_conversas k on k.id = i.conversa_id
   where x.id = p_id and k.dono = v_uid
     for update of x;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if m.situacao <> 'rascunho' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', m.situacao);
  end if;
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;
  if char_length(v_texto) > 1000 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_longo_demais');
  end if;

  select * into c from public.conversations where id = m.conversation_id for update;
  if c.bloqueada_em is not null
     or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null then
    return jsonb_build_object('ok', false, 'motivo', 'nao_pode_receber');
  end if;
  v_janela := app.ia_decisao_janela_aberta(c.id);
  v_texto := app.lote_texto_para(v_texto, c.id);
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;

  -- O cliente escreveu depois do rascunho: o admin lê antes de mandar.
  if not coalesce(p_confirmo, false) and exists (
       select 1 from public.messages x
        where x.conversation_id = c.id and x.direction = 'in'::app.msg_direction
          and x.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
          and x.created_at > m.viu_ate) then
    return jsonb_build_object('ok', false, 'motivo', 'chegou_mensagem_nova');
  end if;

  if p_jeito = 'agora' then
    if not v_janela then
      return jsonb_build_object('ok', false, 'motivo', 'janela_fechada');
    end if;
    v_r := app.ia_decisao_falar(c.id, v_texto, v_uid,
                                jsonb_build_object('assistente', m.id, 'pedido_por', v_uid),
                                null, 'assistente-imova');
    if not coalesce((v_r ->> 'ok')::boolean, false) then
      update public.assistente_mensagens
         set texto = v_texto, motivo = left(coalesce(v_r ->> 'erro', v_r ->> 'motivo'), 300)
       where id = m.id;
      return jsonb_build_object('ok', false, 'motivo', coalesce(v_r ->> 'motivo', 'recusada'));
    end if;
    update public.assistente_mensagens
       set situacao = 'enviada', texto = v_texto, como = v_r ->> 'como',
           message_id = (v_r ->> 'message_id')::uuid, decidida_por = v_uid, decidida_em = now(), motivo = null
     where id = m.id;
    -- Na conversa fica escrito quem aprovou, e não "respondeu sozinha".
    update public.messages set approved_by = v_uid
     where id = (v_r ->> 'message_id')::uuid and author_kind = 'bot_ai';
    return jsonb_build_object('ok', true, 'situacao', 'enviada', 'como', v_r ->> 'como');
  end if;

  -- Guardar e chamar só fazem sentido com a janela fechada.
  if v_janela then
    return jsonb_build_object('ok', false, 'motivo', 'janela_aberta');
  end if;
  if exists (select 1 from public.assistente_mensagens g
              where g.conversation_id = c.id and g.situacao = 'guardada'
                and g.guardada_em > now() - interval '7 days') then
    return jsonb_build_object('ok', false, 'motivo', 'ja_tem_guardada');
  end if;
  -- A que venceu dá o lugar.
  update public.assistente_mensagens set situacao = 'venceu'
   where conversation_id = c.id and situacao = 'guardada';

  if p_jeito = 'modelo' then
    if app.lote_cortesia(c.id) then
      return jsonb_build_object('ok', false, 'motivo', 'ja_chamado');
    end if;
    v_modelo := app.assistente_cumprimento();
    if v_modelo is null then
      return jsonb_build_object('ok', false, 'motivo', 'sem_cumprimento');
    end if;
    begin
      v_msg := app.lote_mandar_modelo(c.id, (v_modelo ->> 'id')::integer, v_uid);
    exception when others then
      update public.assistente_mensagens set motivo = left(sqlerrm, 300) where id = m.id;
      return jsonb_build_object('ok', false, 'motivo', 'porteira');
    end;
  end if;
  update public.assistente_mensagens
     set situacao = 'guardada', texto = v_texto, guardada_em = now(),
         modelo_msg = v_msg, modelo_em = case when v_msg is not null then now() end,
         decidida_por = v_uid, decidida_em = now(), motivo = null
   where id = m.id;
  return jsonb_build_object('ok', true, 'situacao', 'guardada', 'chamou', v_msg is not null);
end $fn$;

create or replace function public.assistente_mensagem_cancelar(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_n integer;
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update public.assistente_mensagens m
     set situacao = 'cancelada', decidida_por = auth.uid(), decidida_em = now()
    from public.assistente_itens i join public.assistente_conversas k on k.id = i.conversa_id
   where m.id = p_id and i.id = m.item_id and k.dono = auth.uid()
     and m.situacao in ('rascunho', 'guardada');
  get diagnostics v_n = row_count;
  return case when v_n = 1 then jsonb_build_object('ok', true)
              else jsonb_build_object('ok', false, 'motivo', 'ja_decidida') end;
end $fn$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O worker: ler o pedido e responder
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.assistente_pedido(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  i public.assistente_itens%rowtype;
  p public.profiles%rowtype;
begin
  select * into i from public.assistente_itens where id = p_id and tipo = 'pedido' for update;
  if not found then
    return jsonb_build_object('existe', false);
  end if;
  if i.situacao <> 'na_fila' then
    -- 'pensando': o robô caiu no meio. Não se paga a mesma chamada duas vezes.
    return jsonb_build_object('existe', true, 'situacao', i.situacao, 'ler', false);
  end if;
  select pr.* into p from public.assistente_conversas k join public.profiles pr on pr.id = k.dono
   where k.id = i.conversa_id;
  if not p.is_active or p.role <> 'admin'::app.user_role then
    update public.assistente_itens set situacao = 'falhou', motivo = 'sem_permissao' where id = i.id;
    return jsonb_build_object('existe', true, 'situacao', 'falhou', 'ler', false);
  end if;
  update public.assistente_itens set situacao = 'pensando', pensando_em = now() where id = i.id;

  return jsonb_build_object(
    'existe', true, 'ler', true, 'situacao', 'pensando',
    'pedido', i.texto,
    'admin', split_part(btrim(p.full_name), ' ', 1),
    'agora', app.assistente_dia(now()),
    'aberta', (select jsonb_build_object('lead', app.assistente_ref(c.id),
                                         'nome', app.assistente_nome_curto(app.assistente_nome_inteiro(c.id)),
                                         'inteiro', app.assistente_nome_inteiro(c.id))
                 from public.conversations c where c.id = i.aberta_id),
    -- As últimas falas do chat, da mais antiga para a mais nova. O cartão entra pelo que ele é.
    'historico', (
      select coalesce(jsonb_agg(h.x order by h.id), '[]'::jsonb) from (
        select a.id, jsonb_build_object(
                 'quem', case when a.tipo = 'pedido' then 'admin' else 'assistente' end,
                 'texto', left(case a.tipo
                   when 'mensagem' then (
                     select '[cartão: mensagem para ' || app.assistente_ref(m.conversation_id) || ' ('
                            || app.assistente_nome_curto(app.assistente_nome_inteiro(m.conversation_id))
                            || '), ' || m.situacao || '] ' || m.texto
                       from public.assistente_mensagens m where m.item_id = a.id)
                   when 'fala' then a.texto
                   when 'pedido' then a.texto || case when a.motivo = 'parado' then ' [o administrador mandou parar]' else '' end
                   when 'acao' then (
                     select '[cartão de ação, ' || x.situacao || '] ' || (x.resumo ->> 'titulo') || ': '
                            || coalesce((select string_agg((l ->> 'r') || ' ' || (l ->> 'v'), '; ')
                                           from jsonb_array_elements(x.resumo -> 'linhas') l), '')
                            || coalesce(' | ' || (x.resumo ->> 'texto'), '')
                       from public.assistente_acoes x where x.item_id = a.id)
                   else '[cartão: ' || case a.tipo when 'escolha' then 'qual deles?' else 'lista de leads' end || '] '
                        || coalesce((select string_agg(app.assistente_ref((l.x ->> 'id')::uuid) || ' ('
                                      || app.assistente_nome_curto(app.assistente_nome_inteiro((l.x ->> 'id')::uuid))
                                      || ')', ', ' order by l.n)
                             from jsonb_array_elements(a.dados -> 'leads') with ordinality l(x, n)
                            where l.n <= 50), '')
                   end, 3000)) as x
          from public.assistente_itens a
         where a.conversa_id = i.conversa_id and a.id < i.id
         order by a.id desc limit 30) h
       where h.x ->> 'texto' is not null));
end $fn$;

-- Sobre o que é o cartão de ação: dois cartões do mesmo alvo no mesmo chat são um refazendo o outro.
create or replace function app.assistente_alvo(p_acao text, d jsonb)
returns text language sql immutable set search_path = '' as $fn$
  select case p_acao when 'visita' then d ->> 'ficha' when 'etapa' then d ->> 'negocio'
                     when 'nota' then d ->> 'nota' when 'preco' then d ->> 'imovel'
                     when 'lote' then lower(d ->> 'nome') end
$fn$;

create or replace function public.assistente_responder(
  p_pedido bigint, p_saida jsonb, p_ai_run_id bigint default null, p_prompt_version text default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  i        public.assistente_itens%rowtype;
  v_fala   text := nullif(btrim(coalesce(p_saida ->> 'fala', '')), '');
  v_cartao text := coalesce(p_saida ->> 'cartao', 'nenhum');
  v_prep   jsonb;
  v_leads  jsonb;
  v_item   bigint;
  x        jsonb;
begin
  select * into i from public.assistente_itens where id = p_pedido and tipo = 'pedido' for update;
  if not found or i.situacao <> 'pensando' then
    return jsonb_build_object('ok', false, 'motivo', 'pedido_ja_respondido');
  end if;
  if v_cartao not in ('nenhum', 'escolha', 'lista') then
    return jsonb_build_object('ok', false, 'motivo', 'cartao_desconhecido');
  end if;
  v_prep := coalesce(i.dados -> 'preparados', '[]'::jsonb);

  if v_cartao <> 'nenhum' then
    -- Lead que não existe sai da lista; sobrou ninguém, fica só a fala.
    select jsonb_agg(jsonb_build_object('id', s.id, 'porque', s.porque) order by s.n) into v_leads
      from (select distinct on (app.assistente_do_ref(l.x ->> 'lead'))
                   app.assistente_do_ref(l.x ->> 'lead') as id,
                   nullif(left(btrim(coalesce(l.x ->> 'porque', '')), 200), '') as porque, l.n
              from jsonb_array_elements(coalesce(p_saida -> 'leads', '[]'::jsonb)) with ordinality l(x, n)
             where app.assistente_do_ref(l.x ->> 'lead') is not null
             order by app.assistente_do_ref(l.x ->> 'lead'), l.n) s;
  end if;
  if v_fala is null and v_leads is null and jsonb_array_length(v_prep) = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'sem_resposta');
  end if;

  if v_fala is not null then
    insert into public.assistente_itens (conversa_id, tipo, texto, em_resposta_a, ai_run_id, prompt_version)
    values (i.conversa_id, 'fala', left(v_fala, 8000), i.id, p_ai_run_id, p_prompt_version);
  end if;
  if v_leads is not null then
    insert into public.assistente_itens (conversa_id, tipo, dados, em_resposta_a, ai_run_id, prompt_version)
    values (i.conversa_id, v_cartao, jsonb_build_object('leads', v_leads), i.id, p_ai_run_id, p_prompt_version);
  end if;
  -- Os cartões que a IA preparou no caminho, na ordem.
  for x in select e from jsonb_array_elements(v_prep) e loop
    insert into public.assistente_itens (conversa_id, tipo, dados, em_resposta_a, ai_run_id, prompt_version)
    values (i.conversa_id, case when x ->> 'tipo' = 'mensagem' then 'mensagem' else 'acao' end,
            jsonb_build_object('avisos', coalesce(x -> 'avisos', '[]'::jsonb)),
            i.id, p_ai_run_id, p_prompt_version)
    returning id into v_item;
    -- Refez um cartão que ainda esperava o toque: só o novo tem botão.
    if x ->> 'tipo' = 'mensagem' then
      update public.assistente_mensagens m set situacao = 'substituida', decidida_em = now()
        from public.assistente_itens a
       where a.id = m.item_id and a.conversa_id = i.conversa_id and m.situacao = 'rascunho'
         and m.conversation_id = (x ->> 'conversa')::uuid;
    else
      update public.assistente_acoes s set situacao = 'substituida', decidida_em = now()
        from public.assistente_itens a
       where a.id = s.item_id and a.conversa_id = i.conversa_id and a.em_resposta_a <> i.id
         and s.situacao = 'proposta' and s.acao = x ->> 'acao'
         and case when x ->> 'acao' = 'nota' and coalesce((x -> 'dados' ->> 'refaz')::boolean, false)
                  then a.id = (select max(b.item_id) from public.assistente_acoes b
                                 join public.assistente_itens c on c.id = b.item_id
                                where c.conversa_id = i.conversa_id and b.acao = 'nota' and b.situacao = 'proposta')
                  else app.assistente_alvo(s.acao, s.dados) = app.assistente_alvo(s.acao, x -> 'dados') end;
    end if;
    if x ->> 'tipo' = 'mensagem' then
      insert into public.assistente_mensagens (item_id, conversation_id, texto, texto_da_ia, viu_ate)
      values (v_item, (x ->> 'conversa')::uuid, x ->> 'texto', x ->> 'texto', coalesce(i.pensando_em, i.criado_em));
    else
      insert into public.assistente_acoes (item_id, acao, dados, resumo)
      values (v_item, x ->> 'acao', x -> 'dados', x -> 'resumo');
    end if;
  end loop;
  update public.assistente_itens set situacao = 'pronto', motivo = null, dados = dados - 'preparados' where id = i.id;
  update public.assistente_conversas set mexida_em = now() where id = i.conversa_id;
  return jsonb_build_object('ok', true);
end $fn$;

create or replace function public.assistente_falhar(p_pedido bigint, p_motivo text)
returns boolean language plpgsql security definer set search_path = '' as $fn$
begin
  update public.assistente_itens set situacao = 'falhou', motivo = left(coalesce(p_motivo, 'erro'), 80)
   where id = p_pedido and tipo = 'pedido' and situacao in ('na_fila', 'pensando');
  return found;
end $fn$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. As ferramentas do modelo: leem com os olhos do admin que pediu, e preparam cartões
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.assistente_buscar_leads(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  with q as (
    select nullif(btrim(p ->> 'nome'), '') as nome,
           nullif(regexp_replace(coalesce(p ->> 'nome', ''), '\D', '', 'g'), '') as numero,
           nullif(p ->> 'temperatura', '') as temperatura,
           nullif(btrim(p ->> 'imovel'), '') as imovel,
           nullif(p ->> 'espera', '') as espera,
           case when p ->> 'falou_nos_ultimos_dias' ~ '^\d{1,3}$' then (p ->> 'falou_nos_ultimos_dias')::int end as falou,
           case when p ->> 'parado_ha_dias' ~ '^\d{1,3}$' then (p ->> 'parado_ha_dias')::int end as parado,
           case when p ->> 'chegou_nos_ultimos_dias' ~ '^\d{1,3}$' then (p ->> 'chegou_nos_ultimos_dias')::int end as chegou,
           least(greatest(case when p ->> 'limite' ~ '^\d{1,2}$' then (p ->> 'limite')::int else 15 end, 1), 50) as limite
  ),
  base as (
    select c.id, c.created_at, c.last_inbound_at, c.last_outbound_at, c.window_expires_at,
           app.assistente_nome_inteiro(c.id) as nome, c.peer_phone_e164,
           (select case when f.temperatura in ('quente', 'morno', 'frio') then f.temperatura end
              from public.funil_clientes f where f.conversation_id = c.id) as temperatura,
           im.nomes as imoveis, im.busca as imoveis_busca,
           (select s.name from public.deals d join public.stages s on s.id = d.stage_id
             where d.id = app.wa_negocio_da_ficha(c.organization_id)) as etapa,
           (select min(t.due_at) from public.tasks t
             where t.organization_id = c.organization_id and t.kind = 'visit'::app.task_kind
               and t.status in ('todo'::app.task_status, 'doing'::app.task_status) and t.due_at > now()) as visita,
           fc.resumo, fc.proxima_acao,
           (c.bloqueada_em is not null
            or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null) as nao_pode
      from public.conversations c
      left join public.ficha_da_conversa fc on fc.conversation_id = c.id
      left join lateral (
        select string_agg(coalesce(nullif(btrim(a.titulo), ''), 'imóvel sem título'), '; '
                          order by i.atualizado_em desc) as nomes,
               string_agg(concat_ws(' ', i.codigo, a.titulo, a.bairro, a.cidade, a.tipo, a.endereco,
                                    a.complemento, left(a.descricao, 1500)), ' ') as busca
          from public.interesse_no_imovel i
          left join public.anuncios a on a.codigo = i.codigo and a.excluido_em is null
         where i.conversation_id = c.id) im on true
     where c.channel = 'whatsapp'::app.channel
       and not exists (select 1 from public.organizations o where o.id = c.organization_id and o.deleted_at is not null)
  ),
  achados as (
    select b.*, count(*) over () as total,
           row_number() over (order by case b.temperatura when 'quente' then 0 when 'morno' then 1 when 'frio' then 2 else 3 end,
                                       b.last_inbound_at desc nulls last, b.id) as n
      from base b, q
     where (q.nome is null
            or app.assistente_tem_palavras(b.nome, q.nome)
            or (char_length(q.numero) >= 8 and position(q.numero in regexp_replace(b.peer_phone_e164, '\D', '', 'g')) > 0))
       and (q.temperatura is null or b.temperatura = q.temperatura)
       and (q.imovel is null or app.assistente_tem_palavras(concat_ws(' ', b.imoveis_busca, b.resumo), q.imovel))
       and (q.espera is null
            or (q.espera = 'nossa_resposta' and b.last_inbound_at > coalesce(b.last_outbound_at, '-infinity'))
            or (q.espera = 'resposta_do_cliente' and b.last_outbound_at > coalesce(b.last_inbound_at, '-infinity')))
       and (q.falou is null or b.last_inbound_at > now() - make_interval(days => q.falou))
       and (q.parado is null or coalesce(b.last_inbound_at, b.created_at) < now() - make_interval(days => q.parado))
       and (q.chegou is null or b.created_at > now() - make_interval(days => q.chegou))
  )
  select jsonb_build_object(
           'total', coalesce(max(a.total), 0),
           'leads', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'lead', app.assistente_ref(a.id),
             'nome', app.assistente_nome_curto(a.nome),
             'inteiro', a.nome,
             'temperatura', a.temperatura,
             'etapa_no_funil', a.etapa,
             'visita_marcada', app.assistente_dia(a.visita),
             'imoveis', left(a.imoveis, 200),
             'resumo', left(a.resumo, 400),
             'proxima_acao', left(a.proxima_acao, 200),
             'ultima_do_cliente', app.assistente_quando(a.last_inbound_at),
             'ultima_nossa', app.assistente_quando(a.last_outbound_at),
             'espera', case when a.last_inbound_at > coalesce(a.last_outbound_at, '-infinity') then 'nossa resposta'
                            when a.last_outbound_at is not null then 'resposta do cliente' end,
             'janela_aberta', coalesce(a.window_expires_at > now(), false),
             'nao_pode_receber_mensagem', case when a.nao_pode then true end))
             order by a.n) filter (where a.n <= (select limite from q)), '[]'::jsonb))
    from achados a
$fn$;

create or replace function app.assistente_ler_conversa(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  v_id uuid := app.assistente_do_ref(p ->> 'lead');
  v_n  int := least(greatest(case when p ->> 'quantas' ~ '^\d{1,2}$' then (p ->> 'quantas')::int else 25 end, 1), 60);
begin
  if v_id is null then
    return jsonb_build_object('erro', 'lead não encontrado: use o código "lead-..." que buscar_leads devolveu');
  end if;
  return (
    select jsonb_strip_nulls(jsonb_build_object(
             'lead', app.assistente_ref(c.id),
             'nome', app.assistente_nome_curto(app.assistente_nome_inteiro(c.id)),
             'inteiro', app.assistente_nome_inteiro(c.id),
             'temperatura', f.temperatura,
             'etapa_no_funil', (select s.name from public.deals d join public.stages s on s.id = d.stage_id
                                 where d.id = app.wa_negocio_da_ficha(c.organization_id)),
             'visita_marcada', (select app.assistente_dia(min(t.due_at)) from public.tasks t
                                 where t.organization_id = c.organization_id and t.kind = 'visit'::app.task_kind
                                   and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
                                   and t.due_at > now()),
             'imoveis', (select jsonb_agg(coalesce(nullif(btrim(a.titulo), ''), 'imóvel sem título')
                                          order by i.atualizado_em desc)
                           from public.interesse_no_imovel i
                           left join public.anuncios a on a.codigo = i.codigo and a.excluido_em is null
                          where i.conversation_id = c.id),
             'resumo', fc.resumo, 'proxima_acao', fc.proxima_acao, 'objecoes', to_jsonb(fc.objecoes),
             'janela_aberta', coalesce(c.window_expires_at > now(), false),
             'quem_atende', case when app.ia_atende(c.id) then 'a IA' else 'a equipe' end,
             'nao_pode_receber_mensagem', case when c.bloqueada_em is not null
               or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null then true end,
             'mensagens', (
               select coalesce(jsonb_agg(jsonb_build_object('quem', u.quem, 'quando', app.assistente_quando(u.em),
                                                            'texto', u.texto) order by u.em), '[]'::jsonb)
                 from (select m.created_at as em,
                              case when m.direction = 'in'::app.msg_direction then 'cliente'
                                   when m.author_kind = 'human' then 'equipe' else 'IA' end as quem,
                              left(coalesce(nullif(btrim(m.body), ''), nullif(btrim(m.transcript), ''),
                                            '[' || case m.type when 'audio'::app.msg_type then 'áudio'
                                                    when 'image'::app.msg_type then 'foto'
                                                    when 'video'::app.msg_type then 'vídeo'
                                                    when 'document'::app.msg_type then 'documento'
                                                    else 'sem texto' end || ']'), 600) as texto
                         from public.messages m
                        where m.conversation_id = c.id
                          and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                          and m.status <> 'failed'::app.msg_status and m.apagada_em is null
                        order by m.created_at desc, m.id desc limit v_n) u)))
      from public.conversations c
      left join public.funil_clientes f on f.conversation_id = c.id
      left join public.ficha_da_conversa fc on fc.conversation_id = c.id
     where c.id = v_id);
end $fn$;

create or replace function app.assistente_procurar_imovel(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  with achados as (
    select a.*, count(*) over () as total,
           row_number() over (order by (a.situacao = 'no_ar') desc, a.updated_at desc) as n
      from public.anuncios a
     where a.excluido_em is null
       and (nullif(btrim(p ->> 'texto'), '') is null
            or app.assistente_tem_palavras(concat_ws(' ', a.codigo, a.titulo, a.tipo, a.bairro, a.cidade,
                                                     left(a.descricao, 1500)), p ->> 'texto'))
  )
  -- O código serve para as ações (preço, visita). Ele nunca é dito ao cliente (17/12/2026):
  -- a instrução proíbe e o cartão avisa.
  select jsonb_build_object('total', coalesce(max(x.total), 0), 'imoveis', coalesce(jsonb_agg(jsonb_strip_nulls(
           jsonb_build_object(
             'codigo', x.codigo, 'titulo', x.titulo, 'tipo', x.tipo, 'negocio', x.negocio,
             'situacao', case when x.vendido_em is not null then 'vendido ou alugado'
                              when x.situacao = 'no_ar' then 'anunciado' else 'fora do ar' end,
             'bairro', x.bairro, 'cidade', x.cidade,
             'preco_venda_reais', x.preco_venda, 'preco_aluguel_reais', x.preco_aluguel,
             'condominio_reais', x.condominio, 'iptu_reais', x.iptu,
             'area_util_m2', x.area_util, 'area_total_m2', x.area_total,
             'quartos', x.quartos, 'banheiros', x.banheiros, 'vagas', x.vagas,
             'ficha', nullif(x.ficha, '{}'::jsonb), 'descricao', left(x.descricao, 900)))
           order by x.n) filter (where x.n <= 8), '[]'::jsonb))
    from achados x
$fn$;

create or replace function app.assistente_ler_caderno(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  -- Vale a nota que tem mais palavras do assunto; nenhuma palavra, nenhuma nota.
  with palavras as (
    select distinct w from regexp_split_to_table(app.assistente_limpo(p ->> 'assunto'), '[^a-z0-9]+') w
     where char_length(w) >= 3
  ),
  achadas as (
    select k.id, k.texto, (select count(*) from palavras w
                            where position(w.w in app.assistente_limpo(k.texto)) > 0) as pontos
      from public.ia_caderno k where k.ativo
  )
  select jsonb_build_object('notas', coalesce(jsonb_agg(jsonb_build_object('nota', a.id, 'texto', a.texto)
                                                               order by a.pontos desc, a.id desc), '[]'::jsonb))
    from (select * from achadas where pontos > 0 order by pontos desc, id desc limit 8) a
$fn$;

-- Palavras ditas nas conversas: "brisa mall", "quero visitar". Uma linha por lead, com o
-- trecho mais novo em que todas aparecem.
create or replace function app.assistente_procurar_conversas(p jsonb)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  with q as (
    select btrim(p ->> 'texto') as texto,
           case when p ->> 'nos_ultimos_dias' ~ '^\d{1,3}$' then (p ->> 'nos_ultimos_dias')::int else 365 end as dias,
           nullif(p ->> 'de_quem', '') as de_quem
  ), achadas as (
    select m.conversation_id, m.created_at, m.direction, m.author_kind,
           coalesce(nullif(btrim(m.body), ''), m.transcript) as texto,
           count(*) over (partition by m.conversation_id) as vezes,
           row_number() over (partition by m.conversation_id order by m.created_at desc) as n
      from public.messages m, q
     where m.created_at > now() - make_interval(days => q.dias)
       and m.apagada_em is null and m.status <> 'failed'::app.msg_status
       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
       and (q.de_quem is null or m.direction = case q.de_quem when 'cliente' then 'in' else 'out' end::app.msg_direction)
       and app.assistente_tem_palavras(coalesce(nullif(btrim(m.body), ''), m.transcript), q.texto)
  ), leads as (
    select a.*, count(*) over () as total, row_number() over (order by a.created_at desc) as ordem
      from achadas a join public.conversations c on c.id = a.conversation_id and c.channel = 'whatsapp'::app.channel
     where a.n = 1
       and not exists (select 1 from public.organizations o where o.id = c.organization_id and o.deleted_at is not null)
  )
  select jsonb_build_object('total', coalesce(max(l.total), 0), 'leads', coalesce(jsonb_agg(jsonb_build_object(
           'lead', app.assistente_ref(l.conversation_id),
           'nome', app.assistente_nome_curto(app.assistente_nome_inteiro(l.conversation_id)),
           'inteiro', app.assistente_nome_inteiro(l.conversation_id),
           'quem', case when l.direction = 'in'::app.msg_direction then 'cliente'
                        when l.author_kind = 'human' then 'equipe' else 'IA' end,
           'quando', app.assistente_quando(l.created_at), 'trecho', left(l.texto, 350), 'vezes', l.vezes)
           order by l.ordem) filter (where l.ordem <= 40), '[]'::jsonb))
    from leads l
$fn$;

-- As mesmas consultas e tabelas do conector do Claude (`functions/mcp`), sem chave: quem
-- chama já é o admin.
create or replace function app.assistente_no_crm(p_nome text, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $fn$
declare
  v_r jsonb;
  v_p jsonb;
begin
  v_r := case p_nome
    when 'listar_consultas' then app.api_v1_consultas(jsonb_build_object('busca', p ->> 'busca'))
    when 'listar_tabelas'   then app.api_v1_tabelas(jsonb_build_object('busca', p ->> 'busca'))
    when 'rodar_consulta'   then app.api_v1_consulta(p ->> 'nome',
           app.assistente_parametros(p -> 'parametros')
           || case when p ->> 'limite' ~ '^\d+$' then jsonb_build_object('limite', p ->> 'limite') else '{}'::jsonb end)
    else null end;
  if p_nome = 'ler_tabela' then
    v_p := app.assistente_parametros(p -> 'filtros')
           || jsonb_strip_nulls(app.assistente_parametros(jsonb_strip_nulls(jsonb_build_object(
                'colunas', p -> 'colunas', 'ordem', p -> 'ordem', 'pagina', p -> 'pagina'))))
           || jsonb_build_object('limite', least(case when p ->> 'limite' ~ '^\d{1,4}$' then (p ->> 'limite')::int else 50 end, 300)::text);
    v_r := app.api_v1_tabela(p ->> 'nome', v_p);
  end if;
  if v_r ? 'erro' then
    return jsonb_build_object('erro', v_r -> 'erro' ->> 'mensagem');
  end if;
  return (v_r - 'status') || jsonb_build_object('apelidos', app.assistente_apelidos(v_r::text));
end $fn$;

-- O passo como o admin lê no chat, enquanto a IA trabalha.
create or replace function app.assistente_passo(p_nome text, p jsonb, r jsonb)
returns text language plpgsql stable security definer set search_path = '' as $fn$
declare
  v_quem text := app.assistente_nome_inteiro(app.assistente_do_ref(p ->> 'lead'));
  v_t    text;
begin
  v_t := case p_nome
    when 'buscar_leads' then 'Procurou leads' || coalesce(nullif(': ' || concat_ws(', ',
        nullif(btrim(p ->> 'nome'), ''), nullif(btrim(p ->> 'imovel'), ''), nullif(p ->> 'temperatura', ''),
        case p ->> 'espera' when 'nossa_resposta' then 'esperando a nossa resposta'
                            when 'resposta_do_cliente' then 'sem responder' end,
        case when p ->> 'parado_ha_dias' is not null then 'parados há ' || (p ->> 'parado_ha_dias') || ' dias' end,
        case when p ->> 'chegou_nos_ultimos_dias' is not null then 'chegaram em ' || (p ->> 'chegou_nos_ultimos_dias') || ' dias' end,
        case when p ->> 'falou_nos_ultimos_dias' is not null then 'falaram em ' || (p ->> 'falou_nos_ultimos_dias') || ' dias' end), ': '), '')
    when 'ler_conversa' then 'Leu a conversa com ' || coalesce(v_quem, 'um lead')
    when 'procurar_nas_conversas' then 'Procurou "' || coalesce(p ->> 'texto', '') || '" nas conversas'
    when 'procurar_imovel' then 'Procurou o imóvel: ' || coalesce(p ->> 'texto', '')
    when 'ler_caderno' then 'Leu o Caderno: ' || coalesce(p ->> 'assunto', '')
    when 'listar_consultas' then 'Procurou os relatórios do CRM: ' || coalesce(p ->> 'busca', 'todos')
    when 'listar_tabelas' then 'Procurou onde o CRM guarda: ' || coalesce(p ->> 'busca', 'tudo')
    when 'rodar_consulta' then 'Consultou ' || lower(app.api_area(coalesce(p ->> 'nome', ''))) || ': ' || replace(coalesce(p ->> 'nome', ''), '_', ' ')
    when 'ler_tabela' then 'Leu ' || lower(app.api_area(coalesce(p ->> 'nome', ''))) || ': ' || replace(coalesce(p ->> 'nome', ''), '_', ' ')
    when 'preparar_mensagem' then 'Escreveu a mensagem para ' || coalesce(v_quem, 'um lead')
    when 'preparar_visita' then 'Preparou a visita' || coalesce(' de ' || v_quem, '')
    when 'preparar_etapa' then 'Preparou a mudança de etapa' || coalesce(' de ' || v_quem, '')
    when 'preparar_nota' then 'Preparou a nota do Caderno'
    when 'preparar_preco' then 'Preparou o preço novo'
    when 'preparar_lote' then 'Preparou o lote'
    else p_nome end;
  v_t := left(v_t, 140);
  if r ? 'erro' then
    return v_t || case when p_nome like 'preparar\_%' then ' (não deu)' else ' (sem resultado)' end;
  end if;
  return v_t || case when r ? 'total' and p_nome not in ('ler_conversa') then ' · ' || (r ->> 'total') else '' end;
end $fn$;

create or replace function public.assistente_ferramenta(p_pedido bigint, p_nome text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_dono   uuid;
  v_papel  text;
  v_args   jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  v_r      jsonb;
  v_estado text;
  v_texto  text;
  v_det    text;
  v_dica   text;
begin
  select k.dono, pr.role::text into v_dono, v_papel
    from public.assistente_itens i
    join public.assistente_conversas k on k.id = i.conversa_id
    join public.profiles pr on pr.id = k.dono and pr.is_active
   where i.id = p_pedido and i.tipo = 'pedido' and i.situacao = 'pensando';
  if v_dono is null or v_papel <> 'admin' then
    return jsonb_build_object('erro', 'este pedido não está em andamento', 'parado', true);
  end if;
  -- Lê com os olhos de quem pediu, e não com os do robô.
  perform app.api_agir_como(v_dono, v_papel);
  begin
    v_r := case
             when p_nome = 'buscar_leads'           then app.assistente_buscar_leads(v_args)
             when p_nome = 'ler_conversa'           then app.assistente_ler_conversa(v_args)
             when p_nome = 'procurar_nas_conversas' then app.assistente_procurar_conversas(v_args)
             when p_nome = 'procurar_imovel'        then app.assistente_procurar_imovel(v_args)
             when p_nome = 'ler_caderno'            then app.assistente_ler_caderno(v_args)
             when p_nome in ('listar_consultas', 'rodar_consulta', 'listar_tabelas', 'ler_tabela')
                                                    then app.assistente_no_crm(p_nome, v_args)
             when p_nome in ('preparar_mensagem', 'preparar_visita', 'preparar_etapa', 'preparar_nota',
                             'preparar_preco', 'preparar_lote')
                                                    then app.assistente_preparar(p_pedido, p_nome, v_args)
             else jsonb_build_object('erro', 'ferramenta desconhecida')
           end;
  exception when others then
    -- O modelo lê o motivo e conserta o pedido dele, como quem usa a API.
    get stacked diagnostics v_estado = returned_sqlstate, v_texto = message_text,
                            v_det = pg_exception_detail, v_dica = pg_exception_hint;
    v_r := jsonb_build_object('erro', app.api_resposta_da_excecao(v_estado, v_texto, v_det, v_dica) -> 'erro' ->> 'mensagem');
  end;
  update public.assistente_itens i
     set dados = jsonb_set(i.dados, '{passos}', coalesce(i.dados -> 'passos', '[]'::jsonb)
                           || to_jsonb(app.assistente_passo(p_nome, v_args, v_r)))
   where i.id = p_pedido;
  return v_r;
end $fn$;

revoke all on function app.assistente_buscar_leads(jsonb), app.assistente_ler_conversa(jsonb),
  app.assistente_procurar_imovel(jsonb), app.assistente_ler_caderno(jsonb),
  app.assistente_procurar_conversas(jsonb), app.assistente_no_crm(text, jsonb),
  app.assistente_passo(text, jsonb, jsonb), app.assistente_alvo(text, jsonb) from public, anon, authenticated;

revoke all on function public.assistente_pedir(uuid, text, uuid), public.assistente_parar(uuid), public.assistente_conversas(),
  public.assistente_abrir(uuid), public.assistente_mensagem_enviar(uuid, text, text, boolean),
  public.assistente_mensagem_cancelar(uuid) from public, anon, authenticated, service_role;
grant execute on function public.assistente_pedir(uuid, text, uuid), public.assistente_parar(uuid), public.assistente_conversas(),
  public.assistente_abrir(uuid), public.assistente_mensagem_enviar(uuid, text, text, boolean),
  public.assistente_mensagem_cancelar(uuid) to authenticated;

revoke all on function public.assistente_pedido(bigint), public.assistente_ferramenta(bigint, text, jsonb),
  public.assistente_responder(bigint, jsonb, bigint, text), public.assistente_falhar(bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function public.assistente_pedido(bigint), public.assistente_ferramenta(bigint, text, jsonb),
  public.assistente_responder(bigint, jsonb, bigint, text), public.assistente_falhar(bigint, text)
  to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 8. A mensagem guardada sai quando o cliente escreve
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.assistente_soltar(p_message_id uuid)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare
  m        public.messages%rowtype;
  g        public.assistente_mensagens%rowtype;
  v_cumpr  boolean;
  v_fim    text;
  v_r      jsonb;
  v_resp   uuid;
  v_desvio interval;
  v_n      integer := 0;
begin
  select * into m from public.messages where id = p_message_id;
  if not found or m.direction <> 'in'::app.msg_direction
     or m.type in ('reaction'::app.msg_type, 'system'::app.msg_type) then
    return 0;
  end if;
  if not app.ia_decisao_janela_aberta(m.conversation_id) then
    return 0;
  end if;
  v_cumpr := m.type = 'text'::app.msg_type and app.ia_so_cumprimento(m.body);

  for g in
    select x.* from public.assistente_mensagens x
     where x.conversation_id = m.conversation_id and x.situacao = 'guardada'
     order by x.guardada_em, x.id
       for update skip locked
  loop
    v_fim := case
      when g.guardada_em <= now() - interval '7 days' then 'venceu'
      when m.type = 'text'::app.msg_type and app.wa_parece_optout(m.body) then 'pediu_para_sair'
      -- Alguém da equipe já falou com ele; o cumprimento (modelo) não é resposta.
      when exists (select 1 from public.messages h
                    where h.conversation_id = g.conversation_id
                      and h.direction = 'out'::app.msg_direction and h.author_kind = 'human'
                      and h.type not in ('template'::app.msg_type, 'reaction'::app.msg_type)
                      and h.status <> 'failed'::app.msg_status
                      and h.created_at > g.guardada_em) then 'time_ja_respondeu'
    end;
    if v_fim is not null then
      update public.assistente_mensagens set situacao = v_fim, decidida_em = now() where id = g.id;
      continue;
    end if;

    v_r := app.ia_decisao_falar(g.conversation_id, g.texto, g.decidida_por,
                                jsonb_build_object('assistente', g.id, 'pedido_por', g.decidida_por,
                                                   'guardada', true),
                                null, 'assistente-imova');
    if not coalesce((v_r ->> 'ok')::boolean, false) then
      -- A porteira recusou: continua guardada para a próxima mensagem dele.
      update public.assistente_mensagens
         set motivo = left(coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada'), 300)
       where id = g.id;
      continue;
    end if;
    update public.assistente_mensagens
       set situacao = 'enviada', como = v_r ->> 'como', message_id = (v_r ->> 'message_id')::uuid,
           decidida_em = now(), motivo = null
     where id = g.id;
    update public.messages set approved_by = g.decidida_por
     where id = (v_r ->> 'message_id')::uuid and author_kind = 'bot_ai';
    v_n := v_n + 1;

    -- Só cumprimento: a guardada é a resposta, e a IA não fala em cima. Trouxe assunto: a
    -- guardada responde à de antes, e a IA ainda responde ao assunto novo.
    update public.ia_respostas r
       set em_resposta_a = case when v_cumpr then m.id
                                else (select a.id from public.messages a
                                       where a.conversation_id = m.conversation_id
                                         and a.direction = 'in'::app.msg_direction
                                         and a.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                         and a.created_at < m.created_at
                                       order by a.created_at desc, a.id desc limit 1) end
     where r.message_id = (v_r ->> 'message_id')::uuid
    returning r.id into v_resp;
    select min(p.enviar_em) - (now() + interval '4 seconds') into v_desvio
      from public.ia_ritmo p where p.resposta_id = v_resp;
    if v_desvio > interval '0' then
      update public.ia_ritmo set enviar_em = enviar_em - v_desvio where resposta_id = v_resp;
    end if;
  end loop;
  return v_n;
end $fn$;

create or replace function app.messages_resposta_do_assistente()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  -- Barato quando não há nada guardado: o índice parcial responde.
  if exists (select 1 from public.assistente_mensagens x
              where x.conversation_id = new.conversation_id and x.situacao = 'guardada') then
    begin
      perform app.assistente_soltar(new.id);
    exception when others then
      -- A mensagem que chegou vale mais que a guardada.
      raise warning 'assistente_soltar(%): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $fn$;

revoke all on function app.assistente_soltar(uuid), app.messages_resposta_do_assistente()
  from public, anon, authenticated;

drop trigger if exists messages_resposta_do_assistente on public.messages;
create trigger messages_resposta_do_assistente
  after insert on public.messages for each row
  when (new.direction = 'in'::app.msg_direction)
  execute function app.messages_resposta_do_assistente();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 9. A fala pedida pelo admin não é cancelada pelo cliente que escreve em cima
  -- -------------------------------------------------------------------
  v_def := pg_get_functiondef('app.ia_ritmo_parar()'::regprocedure);
  if position('''assistente''' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, '''foto_pedida'', ''decisao'']', '')))
         <> length('''foto_pedida'', ''decisao'']') then
      raise exception 'app.ia_ritmo_parar mudou: a lista das falas que saem inteiras não está onde se esperava';
    end if;
    execute replace(v_def, '''foto_pedida'', ''decisao'']', '''foto_pedida'', ''decisao'', ''assistente'']');
  end if;
end $imova$;
