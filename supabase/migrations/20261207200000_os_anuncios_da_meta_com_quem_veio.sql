-- =====================================================================
-- Os anúncios da Meta com quem veio por eles: o "pixel" da Imova (07/12/2026)
--
-- Pedido do dono (07/12/2026): "devemos fazer o nosso crm funcionar como um
-- 'pixel' para esse tipo de caso, onde cada anuncio feito pela meta guardaria
-- seu codigo e todos que entrarem em contato com o crm por aquele codigo deve
-- ser registrado nesse pixel, de forma que saibamos o nome e o Numero da
-- pessoa." No protótipo, pediu o número inteiro ("eles podem ser redirecionados
-- para outra campanha de marketing") e aprovou: "pode construir".
--
-- O que já existia: a 1ª mensagem que chega tocando num anúncio de "clique para
-- o WhatsApp" guarda `messages.conteudo.anuncio` = {titulo, corpo, url, tipo, id}
-- desde 27/10 (wa-webhook/extrair.ts). Faltava juntar isso por anúncio.
--
-- O que esta migração faz:
--   1. `public.anuncios_da_meta` passa a ter uma linha por anúncio que trouxe
--      gente, criada SOZINHA na primeira pessoa, com o título, o texto, o link,
--      o tipo e a primeira e a última chegada. `da_imova` vira nulo = ninguém
--      disse ainda (antes, "sem linha" dizia isso). A marca continua só por
--      `public.anuncio_da_meta_marcar` (admin e gestor).
--   2. `public.anuncio_da_meta_pessoas`: cada conversa que chegou por cada
--      anúncio, com a 1ª e a última vez, quantos cliques e o `ctwa_clid` do
--      último clique (o código que a Meta pede para ligar uma visita ou uma
--      venda ao clique, quando a Imova for devolver isso à Meta). O código do
--      clique só existe nas mensagens que chegarem depois do wa-webhook novo.
--   3. O gatilho `messages_anuncio_da_meta` (AFTER INSERT em messages, só as
--      que chegam com anúncio) faz 1 e 2. Nunca derruba a mensagem: qualquer
--      erro dele vira aviso no log.
--   4. Refaz 1 e 2 com as mensagens que já estão no banco (desde 27/10).
--   5. `public.relatorio_imova_anuncios_da_meta()`: a tela "Anúncios da Meta"
--      (`/anuncios-da-meta`) num jsonb (ADR-03). Todos os anúncios desde o
--      começo, sem período: é a lista de quem veio. Nome, número
--      inteiro, quando chegou, temperatura do Funil, situação e quem atende.
--      Mesmo acesso dos relatórios da Imova (admin, gestor e SDR).
--
-- A conversa do treino da IA não entra. O WhatsApp não é tocado: nada aqui
-- escreve em `messages` ou `conversations`.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: drop function public.relatorio_imova_anuncios_da_meta();
-- drop trigger messages_anuncio_da_meta on public.messages; drop function
-- app.anuncio_da_meta_da_mensagem(); drop function app.anuncio_da_meta_registrar(uuid);
-- drop table public.anuncio_da_meta_pessoas; delete from public.anuncios_da_meta
-- where da_imova is null; alter table public.anuncios_da_meta drop column titulo,
-- drop column corpo, drop column link, drop column tipo, drop column primeira_em,
-- drop column ultima_em, drop column cadastrado_em, alter column da_imova set not
-- null; update public.anuncios_da_meta set marcado_em = now() where marcado_em is
-- null; alter table public.anuncios_da_meta alter column marcado_em set default
-- now(), alter column marcado_em set not null.
-- =====================================================================

do $pixel$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Os anúncios da Meta com quem veio são só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;
  execute $ddl$

-- =====================================================================
-- 1. Um anúncio por linha, criado sozinho
-- =====================================================================
alter table public.anuncios_da_meta
  alter column da_imova drop not null,
  alter column marcado_em drop not null,
  alter column marcado_em drop default,
  add column if not exists titulo        text check (char_length(titulo) <= 300),
  add column if not exists corpo         text check (char_length(corpo) <= 2000),
  add column if not exists link          text check (char_length(link) <= 1000),
  add column if not exists tipo          text check (char_length(tipo) <= 20),
  add column if not exists primeira_em   timestamptz,
  add column if not exists ultima_em     timestamptz,
  add column if not exists cadastrado_em timestamptz not null default now();

comment on table public.anuncios_da_meta is
  'Cada anúncio da Meta que trouxe gente pelo WhatsApp (18/11/2026; desde 07/12/2026 criado sozinho na primeira pessoa, pelo gatilho messages_anuncio_da_meta). da_imova nulo = ninguém disse ainda; a marca é só por public.anuncio_da_meta_marcar.';
comment on column public.anuncios_da_meta.anuncio_id is
  'O source_id que a Meta manda no clique do anúncio (messages.conteudo.anuncio.id).';
comment on column public.anuncios_da_meta.da_imova is
  'O que admin ou gestor disse: true é da Imova, false não é, nulo ninguém disse.';
comment on column public.anuncios_da_meta.titulo is
  'O título do anúncio como veio no último clique (a Meta manda o que estiver no ar).';

-- =====================================================================
-- 2. Quem veio por cada anúncio
-- =====================================================================
create table if not exists public.anuncio_da_meta_pessoas (
  anuncio_id      text not null references public.anuncios_da_meta (anuncio_id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  primeira_em     timestamptz not null,
  ultima_em       timestamptz not null,
  -- Quantas vezes a pessoa chegou tocando neste anúncio.
  cliques         int not null default 1 check (cliques >= 1),
  -- O ctwa_clid do último clique que veio com ele.
  clique          text check (char_length(clique) <= 500),
  clique_em       timestamptz,
  -- A mensagem da primeira vez.
  message_id      uuid references public.messages (id) on delete set null,
  primary key (anuncio_id, conversation_id)
);
create index if not exists anuncio_da_meta_pessoas_conversa_idx
  on public.anuncio_da_meta_pessoas (conversation_id);
alter table public.anuncio_da_meta_pessoas enable row level security;
drop policy if exists anuncio_da_meta_pessoas_ler on public.anuncio_da_meta_pessoas;
create policy anuncio_da_meta_pessoas_ler on public.anuncio_da_meta_pessoas
  for select to authenticated using ((select app.sees_all()));
revoke all on public.anuncio_da_meta_pessoas from anon;
revoke insert, update, delete, truncate on public.anuncio_da_meta_pessoas from authenticated;
comment on table public.anuncio_da_meta_pessoas is
  'Cada conversa que chegou tocando em cada anúncio da Meta (07/12/2026): a 1ª e a última vez, quantos cliques e o ctwa_clid do último. Escrita só pelo gatilho messages_anuncio_da_meta.';
comment on column public.anuncio_da_meta_pessoas.clique is
  'O ctwa_clid do último clique: o que a Meta pede para ligar uma visita ou venda ao clique (Conversions API). Nulo nas mensagens de antes do wa-webhook de 07/12/2026.';

-- =====================================================================
-- 3. O gatilho
-- =====================================================================
-- Registra o anúncio e a pessoa de UMA mensagem que chegou com anúncio. Serve ao
-- gatilho e à carga das mensagens antigas. Mensagem sem anúncio, sem id de
-- anúncio, sem conversa ou da conversa do treino: nada.
create or replace function app.anuncio_da_meta_registrar(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m      record;
  v_a    jsonb;
  v_id   text;
  v_clq  text;
begin
  select x.id, x.conversation_id, x.created_at, x.conteudo
    into m
    from public.messages x
   where x.id = p_message_id
     and x.direction = 'in'::app.msg_direction;
  if not found or m.conversation_id is null
     or m.conversation_id is not distinct from app.ia_conversa_de_treino() then
    return;
  end if;
  v_a := m.conteudo -> 'anuncio';
  if jsonb_typeof(v_a) is distinct from 'object' then
    return;
  end if;
  v_id := nullif(btrim(v_a ->> 'id'), '');
  if v_id is null or v_id !~ '^[0-9A-Za-z_-]{1,64}$' then
    return;
  end if;
  v_clq := left(nullif(btrim(v_a ->> 'clique'), ''), 500);

  insert into public.anuncios_da_meta as d
         (anuncio_id, da_imova, titulo, corpo, link, tipo, primeira_em, ultima_em)
  values (v_id, null,
          left(nullif(btrim(v_a ->> 'titulo'), ''), 300),
          left(nullif(btrim(v_a ->> 'corpo'), ''), 2000),
          left(nullif(btrim(v_a ->> 'url'), ''), 1000),
          left(nullif(btrim(v_a ->> 'tipo'), ''), 20),
          m.created_at, m.created_at)
  on conflict (anuncio_id) do update
     set titulo      = case when excluded.ultima_em >= coalesce(d.ultima_em, excluded.ultima_em)
                            then coalesce(excluded.titulo, d.titulo) else coalesce(d.titulo, excluded.titulo) end,
         corpo       = case when excluded.ultima_em >= coalesce(d.ultima_em, excluded.ultima_em)
                            then coalesce(excluded.corpo, d.corpo) else coalesce(d.corpo, excluded.corpo) end,
         link        = case when excluded.ultima_em >= coalesce(d.ultima_em, excluded.ultima_em)
                            then coalesce(excluded.link, d.link) else coalesce(d.link, excluded.link) end,
         tipo        = coalesce(d.tipo, excluded.tipo),
         primeira_em = least(coalesce(d.primeira_em, excluded.primeira_em), excluded.primeira_em),
         ultima_em   = greatest(coalesce(d.ultima_em, excluded.ultima_em), excluded.ultima_em);

  insert into public.anuncio_da_meta_pessoas as p
         (anuncio_id, conversation_id, primeira_em, ultima_em, cliques, clique, clique_em, message_id)
  values (v_id, m.conversation_id, m.created_at, m.created_at, 1, v_clq,
          case when v_clq is not null then m.created_at end, m.id)
  on conflict (anuncio_id, conversation_id) do update
     set primeira_em = least(p.primeira_em, excluded.primeira_em),
         ultima_em   = greatest(p.ultima_em, excluded.ultima_em),
         cliques     = p.cliques + 1,
         message_id  = case when excluded.primeira_em < p.primeira_em then excluded.message_id else p.message_id end,
         clique      = case when excluded.clique is not null
                             and excluded.clique_em >= coalesce(p.clique_em, excluded.clique_em)
                            then excluded.clique else p.clique end,
         clique_em   = case when excluded.clique is not null
                             and excluded.clique_em >= coalesce(p.clique_em, excluded.clique_em)
                            then excluded.clique_em else p.clique_em end;
end $$;
revoke all on function app.anuncio_da_meta_registrar(uuid) from public, anon, authenticated;
comment on function app.anuncio_da_meta_registrar(uuid) is
  'Registra o anúncio da Meta e a pessoa de uma mensagem que chegou com anúncio (07/12/2026). Usada pelo gatilho messages_anuncio_da_meta e pela carga das mensagens antigas.';

create or replace function app.anuncio_da_meta_da_mensagem()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform app.anuncio_da_meta_registrar(new.id);
  exception when others then
    raise warning 'anuncio_da_meta: a mensagem % entrou, mas o anúncio não foi registrado (%: %)',
      new.id, sqlstate, sqlerrm;
  end;
  return null;
end $$;
revoke all on function app.anuncio_da_meta_da_mensagem() from public, anon, authenticated;

drop trigger if exists messages_anuncio_da_meta on public.messages;
create trigger messages_anuncio_da_meta
  after insert on public.messages
  for each row
  when (new.direction = 'in'::app.msg_direction and new.conteudo ? 'anuncio')
  execute function app.anuncio_da_meta_da_mensagem();

  $ddl$;

  -- ===================================================================
  -- 4. As mensagens que já estão no banco
  -- ===================================================================
  perform app.anuncio_da_meta_registrar(m.id)
     from (select x.id from public.messages x
            where x.direction = 'in'::app.msg_direction and x.conteudo ? 'anuncio'
            order by x.created_at, x.id) m;

  execute $ddl$

-- =====================================================================
-- 5. A tela Anúncios da Meta
-- =====================================================================
create or replace function public.relatorio_imova_anuncios_da_meta()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_treino uuid := app.ia_conversa_de_treino();
  v_res    jsonb;
begin
  perform app.relatorio_imova_porteira();

  with
  pes as (
    select p.anuncio_id, p.conversation_id, p.primeira_em, p.ultima_em, p.cliques,
           cv.organization_id,
           coalesce(nullif(btrim(o.name), ''), nullif(btrim(cv.peer_nome), '')) as nome,
           cv.peer_phone_e164 as telefone,
           f.temperatura, f.motivos,
           cv.arquivada_em is not null as concluida,
           case when cv.arquivada_em is not null then null
                when u.direction = 'in'::app.msg_direction then 'gente'
                when u.direction = 'out'::app.msg_direction then 'cliente'
           end as esperando,
           nullif(btrim(pr.full_name), '') as responsavel
      from public.anuncio_da_meta_pessoas p
      join public.conversations cv on cv.id = p.conversation_id
      left join public.organizations o on o.id = cv.organization_id
      left join public.funil_clientes f on f.conversation_id = p.conversation_id
      left join public.profiles pr on pr.id = cv.assignee_id
      left join lateral (
        select x.direction
          from public.messages x
         where x.conversation_id = p.conversation_id
         order by x.created_at desc
         limit 1) u on true
     where p.conversation_id is distinct from v_treino
  ),
  anu as (
    select d.anuncio_id, d.titulo, d.corpo, d.link, d.tipo, d.da_imova,
           min(pes.primeira_em) as primeira_em, max(pes.ultima_em) as ultima_em,
           count(*)::int as pessoas,
           jsonb_agg(jsonb_build_object(
             'conversation_id', pes.conversation_id,
             'organization_id', pes.organization_id,
             'nome',            pes.nome,
             'telefone',        pes.telefone,
             'chegou_em',       pes.primeira_em,
             'voltou_em',       case when pes.cliques > 1 then pes.ultima_em end,
             'cliques',         pes.cliques,
             'temperatura',     pes.temperatura,
             'motivos',         coalesce(to_jsonb(pes.motivos), '[]'::jsonb),
             'concluida',       pes.concluida,
             'esperando',       pes.esperando,
             'responsavel',     pes.responsavel
           ) order by pes.primeira_em, pes.conversation_id) as lista
      from public.anuncios_da_meta d
      join pes on pes.anuncio_id = d.anuncio_id
     group by d.anuncio_id
  )
  select jsonb_build_object(
           'pode_marcar', coalesce(app.admin_ou_gestor(), false),
           'desde',       (select min(x.created_at) from public.messages x
                            where x.direction = 'in'::app.msg_direction and x.conteudo ? 'anuncio'),
           'kpis', jsonb_build_object(
             'anuncios',  (select count(*) from anu)::int,
             'pessoas',   (select count(distinct pes.conversation_id) from pes)::int,
             'da_imova',  (select count(*) from anu where anu.da_imova)::int),
           'anuncios', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id',          anu.anuncio_id,
                      'titulo',      anu.titulo,
                      'corpo',       anu.corpo,
                      'link',        anu.link,
                      'tipo',        anu.tipo,
                      'da_imova',    anu.da_imova,
                      'primeira_em', anu.primeira_em,
                      'ultima_em',   anu.ultima_em,
                      'pessoas',     anu.lista)
                    -- Os da Imova primeiro; depois quem ninguém marcou; os de fora no fim.
                    order by case anu.da_imova when true then 0 when false then 2 else 1 end,
                             anu.ultima_em desc, anu.anuncio_id)
               from anu), '[]'::jsonb))
    into v_res;

  return v_res;
end $$;
revoke all on function public.relatorio_imova_anuncios_da_meta() from public, anon;
grant execute on function public.relatorio_imova_anuncios_da_meta() to authenticated;
comment on function public.relatorio_imova_anuncios_da_meta() is
  'A tela "Anúncios da Meta" (07/12/2026): cada anúncio da Meta que trouxe gente, com nome, número inteiro, chegada, temperatura, situação e quem atende de cada pessoa. Todos desde o começo. Admin, gestor e SDR.';

  $ddl$;
end $pixel$;
