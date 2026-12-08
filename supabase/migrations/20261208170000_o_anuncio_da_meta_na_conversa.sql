-- =====================================================================
-- O anúncio da Meta na conversa: nome, imóvel, etiqueta, e a IA sabendo (08/12/2026)
--
-- Pedido do dono (08/12/2026, com o print da conversa do Janio): "quando um lead
-- chegar de um anúncio específico (nesse caso o da Pipa) a gente consiga
-- conversar com ele de forma humanizada e conseguindo identificar de qual
-- anúncio aquele lead veio e qual o anúncio que ele se refere. Você deve
-- cumprimentar o lead e responder o que ele perguntou a respeito do terreno [...]
-- se ele não enviar nenhuma dúvida devemos seguir com a apresentação do terreno
-- do jeito que já seguimos." E: "O lead já deve ter uma tag de qual anúncio ele
-- veio, isso serve tanto para a IA reconhecer de forma mais fácil quanto para a
-- equipe também." Proposta aprovada: "Pode enviar o link do localhost".
--
-- O que estava errado:
--   * A IA lia só o TEXTO das mensagens (`public.ia_entrada_do_atendente`). O
--     anúncio guardado em `messages.conteudo.anuncio` não chegava a ela: o
--     escaber veio pelo anúncio de Pipa, perguntou o valor dos lotes, e a IA
--     perguntou "de qual lugar são os lotes".
--   * A Meta manda o código, o título e o texto do anúncio, mas não o nome que a
--     Imova deu a ele no Gerenciador; e a chave do WhatsApp não lê o Gerenciador.
--     Os 3 anúncios de hoje (Natal, João Pessoa e Pipa) têm o mesmo título.
--   * Quem chama pelo vídeo publicado (o reel), e não pelo anúncio pago, chega
--     com "Link: https://fb.me/..." e sem os dados do anúncio (o Janio).
--
-- O que esta migração faz:
--   1. `anuncios_da_meta` ganha `nome` e `imoveis` (os códigos dos imóveis do
--      CRM a que o anúncio se refere), que admin e gestor dão na tela, por
--      `public.anuncio_da_meta_nomear`; e `video` e `boas_vindas`, que a Meta
--      manda no clique (o wa-webhook novo guarda os dois na mensagem; os
--      anúncios que já existem são completados pelo bruto de
--      `webhook_deliveries`, que nunca é apagado). Admin e gestor também põem
--      na tela, pelo "ID do anúncio" do Gerenciador, o anúncio que ainda não
--      trouxe ninguém (`public.anuncio_da_meta_adicionar`; pedido do dono:
--      "precisamos ter os 3 anúncios na aba", com a região no título), e tiram
--      o que foi digitado errado enquanto ninguém chegou por ele
--      (`public.anuncio_da_meta_tirar`).
--   2. O link do vídeo: `public.anuncio_da_meta_links` guarda, de cada mensagem
--      que chegou com um link do Facebook e sem anúncio, para onde o link leva e
--      o id do vídeo. Quem abre o link é o worker da IA (só endereços do
--      Facebook); aqui ficam as duas funções dele (`ia_links_da_meta_pendentes`
--      e `ia_link_da_meta_registrar`). O vídeo do link igual ao `video` de um
--      anúncio da Imova diz de qual anúncio a pessoa veio, sem o código do
--      clique (o mesmo vídeo está nos 3 anúncios: não dá para saber qual deles).
--   3. `app.anuncio_da_meta_da_conversa`: de qual anúncio a conversa veio (o
--      anúncio pago tocado por último; sem ele, o vídeo), com a etiqueta
--      ("Anúncio Meta · Pipa · Natal" ou "Vídeo do anúncio · Pipa").
--      `public.anuncios_da_meta_nas_conversas` entrega as etiquetas à tela de
--      Conversas, só das conversas que quem pergunta enxerga.
--   4. A IA: em `public.ia_entrada_do_atendente`, a mensagem que chegou pelo
--      anúncio (ou pelo link do vídeo) começa com uma nota entre colchetes
--      dizendo de qual anúncio e de qual imóvel ela é, como a foto que a IA
--      mandou já aparecia. A instrução do que fazer com isso é uma nota do
--      caderno, com o texto aprovado pelo dono.
--   5. A tela Anúncios da Meta (`relatorio_imova_anuncios_da_meta`) traz o nome,
--      os imóveis e o vídeo de cada anúncio, a lista de imóveis para escolher
--      (admin e gestor), o bloco de quem veio pelo vídeo e o anúncio da Imova
--      posto à mão, mesmo sem ninguém.
--
-- Anúncio marcado como "não é da Imova" (o da Beats) não vira etiqueta nem nota
-- para a IA. A conversa do treino da IA não entra na tela, mas a nota vale nela
-- (para a equipe testar mandando o link do vídeo).
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: refazer `public.ia_entrada_do_atendente` e
-- `public.relatorio_imova_anuncios_da_meta` pelas migrações 20261127151000 e
-- 20261207200000, e `app.anuncio_da_meta_registrar` pela 20261207200000; drop
-- function public.anuncios_da_meta_nas_conversas(), app.ia_nota_do_anuncio_da_meta(uuid),
-- app.anuncio_da_meta_da_conversa(uuid), app.anuncio_da_meta_do_video(text),
-- public.ia_link_da_meta_registrar(uuid, text, text),
-- public.ia_links_da_meta_pendentes(uuid), app.link_da_meta_no_texto(text),
-- app.meta_video_do_link(text), public.anuncio_da_meta_nomear(text, text, text[]),
-- public.anuncio_da_meta_adicionar(text, text, text[]), public.anuncio_da_meta_tirar(text);
-- delete from public.anuncios_da_meta d where d.titulo is null and not exists
-- (select 1 from public.anuncio_da_meta_pessoas p where p.anuncio_id = d.anuncio_id);
-- drop table public.anuncio_da_meta_links; alter table public.anuncios_da_meta
-- drop column nome, drop column imoveis, drop column video, drop column
-- boas_vindas, drop column nomeado_por, drop column nomeado_em.
-- =====================================================================

do $pixel$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O anúncio da Meta na conversa é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;
  execute $ddl$

-- =====================================================================
-- 1. Nome, imóveis, vídeo e boas-vindas de cada anúncio
-- =====================================================================
alter table public.anuncios_da_meta
  add column if not exists nome        text check (nome is null or char_length(nome) between 1 and 80),
  add column if not exists imoveis     text[] not null default '{}'::text[]
                                       check (cardinality(imoveis) <= 10),
  add column if not exists video       text check (video is null or video ~ '^[0-9]{1,30}$'),
  add column if not exists boas_vindas text check (char_length(boas_vindas) <= 1000),
  add column if not exists nomeado_por uuid references public.profiles (id) on delete set null,
  add column if not exists nomeado_em  timestamptz;
create index if not exists anuncios_da_meta_video_idx on public.anuncios_da_meta (video) where video is not null;

comment on column public.anuncios_da_meta.nome is
  'O nome que a equipe deu ao anúncio (ex.: "Pipa · Natal"). A Meta não manda o nome do Gerenciador. É a etiqueta da conversa.';
comment on column public.anuncios_da_meta.imoveis is
  'Os códigos dos imóveis do CRM a que o anúncio se refere (os da lista da IA). A IA lê: "é do imóvel TE0007".';
comment on column public.anuncios_da_meta.video is
  'O id do vídeo do anúncio (story_fbid do video_url do clique). Liga ao anúncio quem chamou pelo vídeo publicado, com o link e sem o código do clique.';
comment on column public.anuncios_da_meta.boas_vindas is
  'A mensagem de boas-vindas que o WhatsApp mostra a quem toca no anúncio, antes de a pessoa escrever.';

-- O id do vídeo num link do Facebook: story.php?story_fbid=, /reel/, /videos/, watch?v=.
-- Só de endereço do Facebook; o resto, nulo.
create or replace function app.meta_video_do_link(p_link text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when p_link ~* '^https?://([a-z0-9-]+\.)*(facebook\.com|fb\.watch|fb\.me)(/|$)' then
             coalesce((regexp_match(p_link, '[?&]story_fbid=([0-9]{5,30})'))[1],
                      (regexp_match(p_link, '/reels?/([0-9]{5,30})'))[1],
                      (regexp_match(p_link, '/videos/(?:[^/?#]+/)?([0-9]{5,30})'))[1],
                      (regexp_match(p_link, '[?&]v=([0-9]{5,30})'))[1])
         end
$$;
revoke all on function app.meta_video_do_link(text) from public, anon, authenticated;

-- O registro do clique (o da 20261207200000) passa a guardar o vídeo e as boas-vindas.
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
         (anuncio_id, da_imova, titulo, corpo, link, tipo, primeira_em, ultima_em, video, boas_vindas)
  values (v_id, null,
          left(nullif(btrim(v_a ->> 'titulo'), ''), 300),
          left(nullif(btrim(v_a ->> 'corpo'), ''), 2000),
          left(nullif(btrim(v_a ->> 'url'), ''), 1000),
          left(nullif(btrim(v_a ->> 'tipo'), ''), 20),
          m.created_at, m.created_at,
          app.meta_video_do_link(v_a ->> 'video'),
          left(nullif(btrim(v_a ->> 'boas_vindas'), ''), 1000))
  on conflict (anuncio_id) do update
     set titulo      = case when excluded.ultima_em >= coalesce(d.ultima_em, excluded.ultima_em)
                            then coalesce(excluded.titulo, d.titulo) else coalesce(d.titulo, excluded.titulo) end,
         corpo       = case when excluded.ultima_em >= coalesce(d.ultima_em, excluded.ultima_em)
                            then coalesce(excluded.corpo, d.corpo) else coalesce(d.corpo, excluded.corpo) end,
         link        = case when excluded.ultima_em >= coalesce(d.ultima_em, excluded.ultima_em)
                            then coalesce(excluded.link, d.link) else coalesce(d.link, excluded.link) end,
         tipo        = coalesce(d.tipo, excluded.tipo),
         video       = coalesce(excluded.video, d.video),
         boas_vindas = case when excluded.ultima_em >= coalesce(d.ultima_em, excluded.ultima_em)
                            then coalesce(excluded.boas_vindas, d.boas_vindas)
                            else coalesce(d.boas_vindas, excluded.boas_vindas) end,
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

-- Admin e gestor dão nome e imóveis ao anúncio. Dar nome ou imóvel é dizer que
-- o anúncio é da Imova. Nome vazio e nenhum imóvel: volta a não ter nome.
create or replace function public.anuncio_da_meta_nomear(p_anuncio_id text, p_nome text, p_imoveis text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nome    text := nullif(btrim(regexp_replace(coalesce(p_nome, ''), '[[:space:]]+', ' ', 'g')), '');
  v_imoveis text[];
  v_fora    text[];
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  if not coalesce(app.admin_ou_gestor(), false) then
    raise exception 'Só admin e gestor dão nome ao anúncio' using errcode = '42501';
  end if;
  if p_anuncio_id is null or not exists (select 1 from public.anuncios_da_meta d where d.anuncio_id = p_anuncio_id) then
    raise exception 'Anúncio não encontrado' using errcode = '22023';
  end if;
  if char_length(v_nome) > 80 then
    raise exception 'O nome do anúncio tem no máximo 80 letras' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct btrim(x) order by btrim(x)), '{}'::text[])
    into v_imoveis
    from unnest(coalesce(p_imoveis, '{}'::text[])) x
   where nullif(btrim(x), '') is not null;
  if cardinality(v_imoveis) > 10 then
    raise exception 'No máximo 10 imóveis por anúncio' using errcode = '22023';
  end if;
  select coalesce(array_agg(x order by x), '{}'::text[])
    into v_fora
    from unnest(v_imoveis) x
   where not exists (select 1 from jsonb_array_elements(app.ia_atendente_imoveis()) i where i ->> 'codigo' = x);
  if cardinality(v_fora) > 0 then
    raise exception 'Imóvel que não está no CRM: %', array_to_string(v_fora, ', ') using errcode = '22023';
  end if;

  update public.anuncios_da_meta d
     set nome        = v_nome,
         imoveis     = v_imoveis,
         nomeado_por = auth.uid(),
         nomeado_em  = now(),
         da_imova    = case when v_nome is not null or cardinality(v_imoveis) > 0 then true else d.da_imova end,
         marcado_por = case when (v_nome is not null or cardinality(v_imoveis) > 0) and d.da_imova is distinct from true
                            then auth.uid() else d.marcado_por end,
         marcado_em  = case when (v_nome is not null or cardinality(v_imoveis) > 0) and d.da_imova is distinct from true
                            then now() else d.marcado_em end
   where d.anuncio_id = p_anuncio_id;
  return jsonb_build_object('ok', true, 'nome', v_nome, 'imoveis', to_jsonb(v_imoveis));
end $$;
revoke all on function public.anuncio_da_meta_nomear(text, text, text[]) from public, anon;
grant execute on function public.anuncio_da_meta_nomear(text, text, text[]) to authenticated;
comment on function public.anuncio_da_meta_nomear(text, text, text[]) is
  'Admin e gestor dão nome e imóveis a um anúncio da Meta (08/12/2026), na tela Anúncios da Meta. É o que vira etiqueta na conversa e o que a IA lê.';

-- Admin e gestor põem na tela, pelo "ID do anúncio" do Gerenciador, um anúncio
-- que ainda não trouxe ninguém (pedido do dono, 08/12/2026: "temos esses 3
-- anúncios e precisamos ter os 3 anúncios na aba", com a região no título).
-- Nasce da Imova, com nome e imóveis; quando a 1ª pessoa tocar nele, a Meta
-- manda o mesmo código e o resto (título, texto, vídeo) se completa sozinho
-- (`app.anuncio_da_meta_registrar` não mexe em nome, imóveis nem da_imova).
-- Código que já está na tela: só troca o nome e os imóveis.
create or replace function public.anuncio_da_meta_adicionar(p_anuncio_id text, p_nome text, p_imoveis text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id      text := regexp_replace(coalesce(p_anuncio_id, ''), '[[:space:]]+', '', 'g');
  v_existia boolean;
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  if not coalesce(app.admin_ou_gestor(), false) then
    raise exception 'Só admin e gestor adicionam anúncio' using errcode = '42501';
  end if;
  if v_id !~ '^[0-9]{5,30}$' then
    raise exception 'O código do anúncio é só de números: o "ID do anúncio" do Gerenciador da Meta'
      using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_nome, '')), '') is null then
    raise exception 'Dê um nome ao anúncio, com a região (ex.: Pipa · público de Natal)' using errcode = '22023';
  end if;

  v_existia := exists (select 1 from public.anuncios_da_meta d where d.anuncio_id = v_id);
  if not v_existia then
    insert into public.anuncios_da_meta (anuncio_id, da_imova, marcado_por, marcado_em)
    values (v_id, true, auth.uid(), now());
  end if;
  -- O nome e os imóveis passam pela mesma conferência da tela (imóvel do CRM, 80
  -- letras, 10 imóveis); se ela recusar, o anúncio novo também não fica.
  return public.anuncio_da_meta_nomear(v_id, p_nome, p_imoveis)
         || jsonb_build_object('id', v_id, 'ja_existia', v_existia);
end $$;
revoke all on function public.anuncio_da_meta_adicionar(text, text, text[]) from public, anon;
grant execute on function public.anuncio_da_meta_adicionar(text, text, text[]) to authenticated;
comment on function public.anuncio_da_meta_adicionar(text, text, text[]) is
  'Admin e gestor põem na tela Anúncios da Meta um anúncio que ainda não trouxe ninguém, pelo "ID do anúncio" do Gerenciador, com nome (a região) e imóveis (08/12/2026).';

-- Desfaz o código digitado errado: só anúncio por onde ninguém chegou.
create or replace function public.anuncio_da_meta_tirar(p_anuncio_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  if not coalesce(app.admin_ou_gestor(), false) then
    raise exception 'Só admin e gestor tiram anúncio da tela' using errcode = '42501';
  end if;
  if p_anuncio_id is null or not exists (select 1 from public.anuncios_da_meta d where d.anuncio_id = p_anuncio_id) then
    raise exception 'Anúncio não encontrado' using errcode = '22023';
  end if;
  if exists (select 1 from public.anuncio_da_meta_pessoas p where p.anuncio_id = p_anuncio_id)
     or exists (select 1 from public.messages m
                 where m.direction = 'in'::app.msg_direction and m.conteudo -> 'anuncio' ->> 'id' = p_anuncio_id) then
    raise exception 'Já chegou gente por este anúncio: ele fica na tela' using errcode = '22023';
  end if;
  delete from public.anuncios_da_meta d where d.anuncio_id = p_anuncio_id;
end $$;
revoke all on function public.anuncio_da_meta_tirar(text) from public, anon;
grant execute on function public.anuncio_da_meta_tirar(text) to authenticated;
comment on function public.anuncio_da_meta_tirar(text) is
  'Admin e gestor tiram da tela Anúncios da Meta um anúncio posto à mão por onde ninguém chegou (código digitado errado), 08/12/2026.';

-- =====================================================================
-- 2. O link do vídeo (quem chamou pelo vídeo publicado, sem o anúncio pago)
-- =====================================================================
create table if not exists public.anuncio_da_meta_links (
  message_id      uuid primary key references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  -- O link como veio na mensagem.
  link            text not null check (char_length(link) <= 500),
  -- Para onde ele leva (o redirecionamento do fb.me); nulo quando não abriu.
  destino         text check (char_length(destino) <= 1000),
  video           text check (video is null or video ~ '^[0-9]{1,30}$'),
  chegou_em       timestamptz not null,
  lido_em         timestamptz not null default now()
);
create index if not exists anuncio_da_meta_links_conversa_idx on public.anuncio_da_meta_links (conversation_id);
create index if not exists anuncio_da_meta_links_video_idx on public.anuncio_da_meta_links (video) where video is not null;
alter table public.anuncio_da_meta_links enable row level security;
drop policy if exists anuncio_da_meta_links_ler on public.anuncio_da_meta_links;
create policy anuncio_da_meta_links_ler on public.anuncio_da_meta_links
  for select to authenticated using ((select app.sees_all()));
revoke all on public.anuncio_da_meta_links from anon;
revoke insert, update, delete, truncate on public.anuncio_da_meta_links from authenticated;
comment on table public.anuncio_da_meta_links is
  'Cada mensagem que chegou com um link do Facebook e sem anúncio (08/12/2026): para onde o link leva e o id do vídeo. Escrita só pelo worker da IA (public.ia_link_da_meta_registrar).';

-- O primeiro link do Facebook num texto (fb.me, fb.watch, facebook.com), sem a
-- pontuação colada no fim.
create or replace function app.link_da_meta_no_texto(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(regexp_replace(
           (regexp_match(coalesce(p_texto, ''),
              'https?://(?:(?:www|m|web|mbasic)\.)?(?:fb\.me|fb\.watch|facebook\.com)/[^[:space:]<>"'']+', 'i'))[1],
           '[.,;:!?)]+$', ''), 500), '')
$$;
revoke all on function app.link_da_meta_no_texto(text) from public, anon, authenticated;

-- Para o worker da IA: as mensagens do cliente com link do Facebook ainda não
-- lido (as 3 mais novas). Mensagem que já veio com o anúncio não precisa.
create or replace function public.ia_links_da_meta_pendentes(p_conversation_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('message_id', x.id, 'link', x.link) order by x.created_at), '[]'::jsonb)
    from (select m.id, m.created_at, app.link_da_meta_no_texto(m.body) as link
            from public.messages m
           where m.conversation_id = p_conversation_id
             and m.direction = 'in'::app.msg_direction
             and m.body ~* '(fb\.me|fb\.watch|facebook\.com)/'
             and not coalesce(m.conteudo ? 'anuncio', false)
             and not exists (select 1 from public.anuncio_da_meta_links l where l.message_id = m.id)
           order by m.created_at desc, m.id desc
           limit 3) x
   where x.link is not null
$$;
revoke all on function public.ia_links_da_meta_pendentes(uuid) from public, anon, authenticated;
grant execute on function public.ia_links_da_meta_pendentes(uuid) to service_role;

-- Para o worker da IA: grava para onde o link levou. O link tem de ser o da
-- mensagem, e o destino, um endereço do Facebook; destino nulo (não abriu)
-- também se grava, para não tentar de novo a cada resposta.
create or replace function public.ia_link_da_meta_registrar(p_message_id uuid, p_link text, p_destino text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m         record;
  v_link    text;
  v_destino text := left(nullif(btrim(p_destino), ''), 1000);
  v_video   text;
begin
  select x.id, x.conversation_id, x.created_at, x.body
    into m
    from public.messages x
   where x.id = p_message_id
     and x.direction = 'in'::app.msg_direction;
  if not found or m.conversation_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'mensagem_inexistente');
  end if;
  v_link := app.link_da_meta_no_texto(m.body);
  if v_link is null or v_link is distinct from p_link then
    return jsonb_build_object('ok', false, 'motivo', 'link_diferente');
  end if;
  if v_destino is not null
     and v_destino !~* '^https?://([a-z0-9-]+\.)*(facebook\.com|fb\.watch|fb\.me)(/|$)' then
    v_destino := null;
  end if;
  v_video := coalesce(app.meta_video_do_link(v_destino), app.meta_video_do_link(v_link));

  insert into public.anuncio_da_meta_links as l (message_id, conversation_id, link, destino, video, chegou_em)
  values (m.id, m.conversation_id, v_link, v_destino, v_video, m.created_at)
  on conflict (message_id) do update
     set destino = coalesce(excluded.destino, l.destino),
         video   = coalesce(excluded.video, l.video),
         lido_em = now();
  return jsonb_build_object(
    'ok', true,
    'video', v_video,
    'do_anuncio', v_video is not null and exists (
      select 1 from public.anuncios_da_meta d where d.video = v_video and d.da_imova is distinct from false));
end $$;
revoke all on function public.ia_link_da_meta_registrar(uuid, text, text) from public, anon, authenticated;
grant execute on function public.ia_link_da_meta_registrar(uuid, text, text) to service_role;

-- =====================================================================
-- 3. De qual anúncio a conversa veio (a etiqueta)
-- =====================================================================
-- O que se sabe de um vídeo pelos anúncios da Imova que o usam: o título, as
-- boas-vindas, os imóveis de todos, e a parte comum dos nomes ("Pipa", de
-- "Pipa · Natal" e "Pipa · João Pessoa"). Nenhum anúncio: nulo.
create or replace function app.anuncio_da_meta_do_video(p_video text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select a.*, btrim(split_part(regexp_replace(a.nome, '[[:space:]]+[-–·|][[:space:]]+', ' · ', 'g'), ' · ', 1)) as comum
      from public.anuncios_da_meta a
     where a.video = p_video and a.da_imova is distinct from false
  )
  select case when count(*) > 0 then
    jsonb_build_object(
      'video',       p_video,
      'anuncios',    count(*)::int,
      'titulo',      (array_agg(d.titulo order by d.ultima_em desc nulls last) filter (where d.titulo is not null))[1],
      'boas_vindas', (array_agg(d.boas_vindas order by d.ultima_em desc nulls last) filter (where d.boas_vindas is not null))[1],
      'nome',        case when count(*) filter (where d.nome is null) = 0 and count(distinct d.comum) = 1
                          then min(d.comum) end,
      'imoveis',     coalesce((select jsonb_agg(distinct x order by x)
                                 from public.anuncios_da_meta a2, unnest(a2.imoveis) x
                                where a2.video = p_video and a2.da_imova is distinct from false), '[]'::jsonb))
  end
    from d
$$;
revoke all on function app.anuncio_da_meta_do_video(text) from public, anon, authenticated;

-- O anúncio pago que a pessoa tocou por último; sem ele, o vídeo do link. Com a
-- etiqueta pronta. Anúncio marcado como de fora não conta. Nenhum: nulo.
create or replace function app.anuncio_da_meta_da_conversa(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v       jsonb;
  v_link  record;
begin
  select jsonb_build_object(
           'como',        'anuncio',
           'anuncio_id',  d.anuncio_id,
           'nome',        d.nome,
           'titulo',      d.titulo,
           'boas_vindas', d.boas_vindas,
           'imoveis',     to_jsonb(d.imoveis),
           'em',          p.ultima_em,
           'rotulo',      'Anúncio Meta · ' || coalesce(d.nome, d.titulo, 'sem título'))
    into v
    from public.anuncio_da_meta_pessoas p
    join public.anuncios_da_meta d on d.anuncio_id = p.anuncio_id
   where p.conversation_id = p_conversation_id
     and d.da_imova is distinct from false
   order by p.ultima_em desc, d.anuncio_id
   limit 1;
  if v is not null then
    return v;
  end if;

  select l.video, l.chegou_em
    into v_link
    from public.anuncio_da_meta_links l
   where l.conversation_id = p_conversation_id
     and l.video is not null
     and exists (select 1 from public.anuncios_da_meta d where d.video = l.video and d.da_imova is distinct from false)
   order by l.chegou_em desc
   limit 1;
  if not found then
    return null;
  end if;
  v := app.anuncio_da_meta_do_video(v_link.video);
  return v || jsonb_build_object(
    'como',   'video',
    'em',     v_link.chegou_em,
    'rotulo', 'Vídeo do anúncio · ' || coalesce(v ->> 'nome', v ->> 'titulo', 'sem título'));
end $$;
revoke all on function app.anuncio_da_meta_da_conversa(uuid) from public, anon, authenticated;

-- As etiquetas para a tela de Conversas: uma consulta para a lista inteira, só
-- das conversas que quem pergunta enxerga.
create or replace function public.anuncios_da_meta_nas_conversas()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'conversation_id', c.id,
             'como',            a.v ->> 'como',
             'rotulo',          a.v ->> 'rotulo',
             'anuncio_id',      a.v ->> 'anuncio_id')
           order by c.id)
      from (select p.conversation_id as id from public.anuncio_da_meta_pessoas p
            union
            select l.conversation_id from public.anuncio_da_meta_links l where l.video is not null) c
     cross join lateral (select app.anuncio_da_meta_da_conversa(c.id) as v) a
     where a.v is not null
       and app.conversa_visivel(c.id)), '[]'::jsonb);
end $$;
revoke all on function public.anuncios_da_meta_nas_conversas() from public, anon;
grant execute on function public.anuncios_da_meta_nas_conversas() to authenticated;
comment on function public.anuncios_da_meta_nas_conversas() is
  'A etiqueta do anúncio da Meta de cada conversa (08/12/2026): "Anúncio Meta · Pipa · Natal" ou "Vídeo do anúncio · Pipa". Só as conversas que quem pergunta enxerga.';

-- =====================================================================
-- 4. A IA lê de qual anúncio e de qual imóvel
-- =====================================================================
-- A nota que abre, entre colchetes, a mensagem que chegou pelo anúncio (ou pelo
-- link do vídeo dele). Sem o código do anúncio, que tem dígitos demais.
create or replace function app.ia_nota_do_anuncio_da_meta(p_message_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m          record;
  v_id       text;
  d          public.anuncios_da_meta%rowtype;
  v_video    jsonb;
  v_nome     text;
  v_titulo   text;
  v_boas     text;
  v_corpo    text;
  v_imoveis  text[];
  v_frase    text;
begin
  select x.id, x.conteudo into m
    from public.messages x
   where x.id = p_message_id and x.direction = 'in'::app.msg_direction;
  if not found then
    return null;
  end if;

  v_id := nullif(btrim(m.conteudo -> 'anuncio' ->> 'id'), '');
  if jsonb_typeof(m.conteudo -> 'anuncio') = 'object' then
    if v_id is not null then
      select * into d from public.anuncios_da_meta a where a.anuncio_id = v_id;
    end if;
    if d.da_imova is false then
      return null;
    end if;
    v_nome    := d.nome;
    v_titulo  := coalesce(d.titulo, nullif(btrim(m.conteudo -> 'anuncio' ->> 'titulo'), ''));
    v_boas    := coalesce(d.boas_vindas, nullif(btrim(m.conteudo -> 'anuncio' ->> 'boas_vindas'), ''));
    v_corpo   := coalesce(d.corpo, nullif(btrim(m.conteudo -> 'anuncio' ->> 'corpo'), ''));
    v_imoveis := coalesce(d.imoveis, '{}'::text[]);
    v_frase   := 'o cliente chegou tocando no anúncio da Meta';
  else
    select app.anuncio_da_meta_do_video(l.video) into v_video
      from public.anuncio_da_meta_links l
     where l.message_id = m.id and l.video is not null;
    if v_video is null then
      return null;
    end if;
    v_nome    := v_video ->> 'nome';
    v_titulo  := v_video ->> 'titulo';
    v_boas    := null;
    v_corpo   := null;
    select coalesce(array_agg(x order by x), '{}'::text[]) into v_imoveis
      from jsonb_array_elements_text(v_video -> 'imoveis') x;
    v_frase   := 'o link desta mensagem é o vídeo do anúncio da Meta';
  end if;

  -- Numa linha só, e cortado na palavra inteira.
  v_corpo := regexp_replace(btrim(v_corpo), '[[:space:]]+', ' ', 'g');
  if char_length(v_corpo) > 400 then
    v_corpo := regexp_replace(left(v_corpo, 400), '[[:space:]]+[^[:space:]]*$', '') || '…';
  end if;
  v_boas := regexp_replace(btrim(v_boas), '[[:space:]]+', ' ', 'g');
  if char_length(v_boas) > 300 then
    v_boas := regexp_replace(left(v_boas, 300), '[[:space:]]+[^[:space:]]*$', '') || '…';
  end if;

  v_frase := v_frase
    || coalesce(' "' || v_nome || '"', '')
    || coalesce(case when v_nome is null then ' "' || v_titulo || '"' else ' (título "' || v_titulo || '")' end, '');
  if cardinality(v_imoveis) = 1 then
    v_frase := v_frase || ', que é do imóvel ' || v_imoveis[1];
  elsif cardinality(v_imoveis) > 1 then
    v_frase := v_frase || ', que é dos imóveis '
      || array_to_string(v_imoveis[1:cardinality(v_imoveis) - 1], ', ') || ' e ' || v_imoveis[cardinality(v_imoveis)];
  elsif v_corpo is not null then
    -- Sem imóvel dado pela equipe, o texto do anúncio é a pista.
    v_frase := v_frase || '; o texto do anúncio: "' || v_corpo || '"';
  end if;
  if v_boas is not null then
    v_frase := v_frase || '. Antes de escrever, ele viu a mensagem de boas-vindas do anúncio: "' || v_boas || '"';
  end if;
  return '[' || left(v_frase, 900) || ']';
end $$;
revoke all on function app.ia_nota_do_anuncio_da_meta(uuid) from public, anon, authenticated;

-- A entrada da IA (a da 20261127151000) com a nota do anúncio no começo da
-- mensagem que chegou por ele, e `veio_do_anuncio` para o registro.
create or replace function public.ia_entrada_do_atendente(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c          public.conversations%rowtype;
  v_org      public.organizations%rowtype;
  v_deal     uuid;
  v_ultima   public.messages%rowtype;
  v_msgs     jsonb;
  v_horarios jsonb := '[]'::jsonb;
  v_canal    text;
  v_agora    timestamptz := now();
  v_dono     uuid;
begin
  select * into c from public.conversations where id = p_conversation_id;
  if not found then
    return jsonb_build_object('existe', false);
  end if;
  if c.organization_id is not null then
    select * into v_org from public.organizations where id = c.organization_id;
    v_deal := coalesce(c.deal_id, app.wa_negocio_da_ficha(c.organization_id));
  end if;

  select * into v_ultima from public.messages m
   where m.conversation_id = p_conversation_id
     and m.direction = 'in'::app.msg_direction
     and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
   order by m.created_at desc, m.id desc
   limit 1;

  -- As 40 mais recentes, em ordem de conversa.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'de', x.de, 'quem', x.quem, 'quando', x.quando, 'texto', x.texto)
         order by x.created_at, x.id), '[]'::jsonb)
    into v_msgs
    from (
      select m.id, m.created_at,
             case when m.direction = 'in'::app.msg_direction then 'cliente'
                  when m.author_kind = 'bot_ai' then 'ia'
                  when m.author_kind = 'human' then 'equipe'
                  else 'sistema' end as de,
             case when m.direction = 'out'::app.msg_direction and m.author_kind = 'human'
                  then app.primeiro_nome(m.sent_by) end as quem,
             to_char(m.created_at at time zone 'America/Fortaleza', 'DD/MM HH24:MI') as quando,
             left(
             -- O anúncio da Meta (08/12/2026): de qual anúncio e de qual imóvel.
             coalesce(case when m.direction = 'in'::app.msg_direction
                             and (coalesce(m.conteudo ? 'anuncio', false)
                                  or m.body ~* '(fb\.me|fb\.watch|facebook\.com)/')
                           then app.ia_nota_do_anuncio_da_meta(m.id) || ' ' end, '')
             || case
               when m.apagada_em is not null or m.apagada_pelo_contato_em is not null then '[mensagem apagada]'
               when m.type = 'audio'::app.msg_type then
                 coalesce('[áudio] ' || nullif(btrim(m.transcript), ''), '[áudio sem transcrição: não dá para ouvir]')
               -- A foto que a IA mandou para confirmar o imóvel (24/11/2026).
               when m.type = 'image'::app.msg_type and m.author_kind = 'bot_ai' then
                 '[foto do anúncio ' || coalesce((select r.detalhes ->> 'foto' from public.ia_respostas r
                                                     where r.message_id = m.id), 'do imóvel')
                 || ' que você mandou]'
                 || coalesce(' ' || nullif(btrim(coalesce(app.sem_assinatura(m.body), m.body)), ''), '')
               when m.type = 'image'::app.msg_type then
                 '[foto]' || coalesce(' ' || nullif(btrim(m.body), ''), '')
               when m.type = 'video'::app.msg_type then
                 '[vídeo]' || coalesce(' ' || nullif(btrim(m.body), ''), '')
               when m.type = 'document'::app.msg_type then
                 '[documento' || coalesce(': ' || m.media_nome, '') || ']' || coalesce(' ' || nullif(btrim(m.body), ''), '')
               when m.type = 'location'::app.msg_type then '[localização]'
               when m.type = 'contacts'::app.msg_type then '[cartão de contato]'
               when m.author_kind = 'bot_ai' then coalesce(app.sem_assinatura(m.body), m.body)
               when m.direction = 'out'::app.msg_direction then coalesce(app.sem_assinatura(m.body), m.body)
               else coalesce(nullif(btrim(m.body), ''), m.transcript, '[mensagem sem texto]')
             end, 2000) as texto
        from public.messages m
       where m.conversation_id = p_conversation_id
         and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
         and not (m.direction = 'out'::app.msg_direction and m.status = 'failed'::app.msg_status)
       order by m.created_at desc, m.id desc
       limit 40
    ) x;

  -- Os horários livres de visita: os da agenda de quem atende a conversa (a
  -- mesma regra de `app.reuniao_gravar`). Sem ficha não há como marcar.
  if c.organization_id is not null then
    select coalesce(d.owner_id, c.assignee_id) into v_dono
      from (select 1) um left join public.deals d on d.id = v_deal;
    v_horarios := coalesce(app.reuniao_opcoes(v_dono, 8), '[]'::jsonb);
  end if;

  -- O canal de chegada, quando o módulo existe (a outra branch, 06/11/2026).
  if to_regclass('public.chegadas') is not null then
    begin
      execute $q$
        select coalesce(j ->> 'canal_marcado', j ->> 'canal_automatico')
          from (select to_jsonb(ch) as j from public.chegadas ch
                 where ch.conversation_id = $1) s
         order by (j ->> 'created_at') desc nulls last
         limit 1
      $q$ into v_canal using p_conversation_id;
    exception when others then
      v_canal := null;
    end;
  end if;

  return jsonb_build_object(
    'existe', true,
    'conversation_id', c.id,
    'organization_id', c.organization_id,
    'contact_id', c.contact_id,
    'treino', c.id is not distinct from app.ia_conversa_de_treino(),
    'atende', app.ia_atende(c.id),
    'agora', to_char(v_agora at time zone 'America/Fortaleza', 'YYYY-MM-DD HH24:MI'),
    'agora_por_extenso', app.reuniao_por_extenso(v_agora),
    'cliente', jsonb_build_object(
      'nome', coalesce(nullif(btrim(v_org.name), ''), nullif(btrim(c.peer_nome), '')),
      'tem_ficha', c.organization_id is not null,
      'etapa', (select s.name from public.deals d join public.stages s on s.id = d.stage_id where d.id = v_deal),
      'perfil', coalesce((
        select jsonb_agg(jsonb_build_object('campo', e.key, 'valor', e.value ->> 'valor') order by e.key)
          from public.ficha_da_conversa f, jsonb_each(coalesce(f.dados_extraidos, '{}'::jsonb)) e
         where f.conversation_id = c.id and coalesce(e.value ->> 'valor', '') <> ''), '[]'::jsonb),
      'visitas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'quando', app.reuniao_por_extenso(r.inicio), 'estado', r.estado, 'local', r.local)
               order by r.inicio)
          from (select rn.inicio, rn.estado, rn.local from public.reunioes rn
                 where c.organization_id is not null and rn.organization_id = c.organization_id
                   and rn.inicio > v_agora - interval '30 days'
                 order by rn.inicio desc limit 5) r), '[]'::jsonb),
      'canal_de_chegada', v_canal),
    'horarios_de_visita', v_horarios,
    'ultima_do_cliente', v_ultima.id,
    'ultima_do_cliente_em', v_ultima.created_at,
    'respostas_na_ultima_hora', (select count(*) from public.ia_respostas r
                                  where r.conversation_id = c.id and r.message_id is not null
                                    and r.criada_em > v_agora - interval '1 hour'),
    'mensagens', v_msgs,
    -- O convite da Agenda (20261112160000): os 5 mais novos, para a IA não
    -- mandar o mesmo link de novo e saber se o cliente já agendou.
    'convites_da_agenda', app.ia_convites_da_agenda(c.id),
    -- O e-mail (20261118150000): se a ficha tem e-mail e se ele já respondeu
    -- ao convite de ofertas por e-mail. Nunca o endereço.
    'email', app.ia_email_do_cliente(c.id),
    -- As vantagens de mercado (20261127151000): as aprovadas e válidas, por
    -- código de imóvel; até a gestão ligar mercado.ia_clientes, só nas
    -- conversas do treino e de teste. Sem vantagem, {}.
    'vantagens_de_mercado', app.ia_vantagens_de_mercado(c.id),
    -- O anúncio da Meta de onde a conversa veio (08/12/2026), para o registro.
    -- O que a IA lê é a nota no começo da mensagem.
    'veio_do_anuncio', app.anuncio_da_meta_da_conversa(c.id));
end $$;

  $ddl$;

  -- ===================================================================
  -- 5. O vídeo e as boas-vindas dos anúncios que já existem, pelo bruto
  -- ===================================================================
  update public.anuncios_da_meta d
     set video       = coalesce(d.video, r.video),
         boas_vindas = coalesce(d.boas_vindas, r.boas_vindas)
    from (select distinct on (x.ref ->> 'source_id')
                 x.ref ->> 'source_id' as id,
                 app.meta_video_do_link(x.ref ->> 'video_url') as video,
                 left(nullif(btrim(x.ref -> 'welcome_message' ->> 'text'), ''), 1000) as boas_vindas
            from (select w.received_at, j.ref
                    from public.webhook_deliveries w
                   cross join lateral jsonb_path_query(w.payload, 'strict $.**.referral') j(ref)
                   where w.received_at >= timestamptz '2026-10-27 00:00-03'
                     and w.payload::text like '%"referral"%') x
           where jsonb_typeof(x.ref) = 'object'
           order by x.ref ->> 'source_id', x.received_at desc) r
   where r.id = d.anuncio_id
     and (d.video is null or d.boas_vindas is null);

  execute $ddl$

-- =====================================================================
-- 6. A tela Anúncios da Meta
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
  v_pode   boolean := coalesce(app.admin_ou_gestor(), false);
  v_imv    jsonb;
  v_res    jsonb;
begin
  perform app.relatorio_imova_porteira();
  -- Os imóveis que a IA conhece: os títulos dos códigos e a lista para escolher.
  v_imv := app.ia_atendente_imoveis();

  with
  imv as (
    select i ->> 'codigo' as codigo, nullif(i ->> 'titulo', '') as titulo, i ->> 'situacao' as situacao,
           (select a.id from public.anuncios a where a.codigo = i ->> 'codigo' and a.excluido_em is null) as id
      from jsonb_array_elements(v_imv) i
  ),
  -- Quem veio pelo vídeo de um anúncio da Imova, com o link e sem o código do clique.
  vid as (
    select distinct on (l.conversation_id, l.video) l.conversation_id, l.video, l.chegou_em, l.link
      from public.anuncio_da_meta_links l
     where l.video is not null
       and l.conversation_id is distinct from v_treino
       and exists (select 1 from public.anuncios_da_meta d where d.video = l.video and d.da_imova is distinct from false)
     order by l.conversation_id, l.video, l.chegou_em
  ),
  conv as (
    select cv.id as conversation_id,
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
      from public.conversations cv
      left join public.organizations o on o.id = cv.organization_id
      left join public.funil_clientes f on f.conversation_id = cv.id
      left join public.profiles pr on pr.id = cv.assignee_id
      left join lateral (
        select x.direction
          from public.messages x
         where x.conversation_id = cv.id
         order by x.created_at desc
         limit 1) u on true
     where cv.id in (select p.conversation_id from public.anuncio_da_meta_pessoas p
                     union
                     select vid.conversation_id from vid)
       and cv.id is distinct from v_treino
  ),
  pes as (
    select p.anuncio_id, p.primeira_em, p.ultima_em, p.cliques, conv.*
      from public.anuncio_da_meta_pessoas p
      join conv on conv.conversation_id = p.conversation_id
  ),
  anu as (
    select d.anuncio_id, d.titulo, d.corpo, d.link, d.tipo, d.da_imova, d.nome, d.imoveis, d.video,
           min(pes.primeira_em) as primeira_em, max(pes.ultima_em) as ultima_em,
           count(pes.conversation_id)::int as pessoas,
           coalesce(jsonb_agg(jsonb_build_object(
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
           ) order by pes.primeira_em, pes.conversation_id)
             filter (where pes.conversation_id is not null), '[]'::jsonb) as lista
      from public.anuncios_da_meta d
      left join pes on pes.anuncio_id = d.anuncio_id
     group by d.anuncio_id
     -- O anúncio da Imova posto à mão (pelo código do Gerenciador) aparece antes da
     -- 1ª pessoa, para os 3 anúncios estarem na tela desde o começo.
    having count(pes.conversation_id) > 0 or d.da_imova is true
  ),
  vids as (
    select vid.video,
           min(vid.chegou_em) as primeira_em, max(vid.chegou_em) as ultima_em,
           jsonb_agg(jsonb_build_object(
             'conversation_id', conv.conversation_id,
             'organization_id', conv.organization_id,
             'nome',            conv.nome,
             'telefone',        conv.telefone,
             'chegou_em',       vid.chegou_em,
             'voltou_em',       null,
             'cliques',         1,
             'temperatura',     conv.temperatura,
             'motivos',         coalesce(to_jsonb(conv.motivos), '[]'::jsonb),
             'concluida',       conv.concluida,
             'esperando',       conv.esperando,
             'responsavel',     conv.responsavel
           ) order by vid.chegou_em, conv.conversation_id) as lista
      from vid
      join conv on conv.conversation_id = vid.conversation_id
     group by vid.video
  )
  select jsonb_build_object(
           'pode_marcar', v_pode,
           'desde',       (select min(x.created_at) from public.messages x
                            where x.direction = 'in'::app.msg_direction and x.conteudo ? 'anuncio'),
           'kpis', jsonb_build_object(
             'anuncios',  (select count(*) from anu where anu.pessoas > 0)::int,
             'pessoas',   (select count(distinct pes.conversation_id) from pes)::int,
             'da_imova',  (select count(*) from anu where anu.da_imova)::int),
           -- A lista para escolher o imóvel do anúncio: só para quem pode dar nome.
           'imoveis_do_crm', case when v_pode then coalesce((
             select jsonb_agg(jsonb_build_object('codigo', imv.codigo, 'titulo', imv.titulo,
                                                 'no_ar', imv.situacao = 'no_ar')
                              order by imv.codigo)
               from imv), '[]'::jsonb) else '[]'::jsonb end,
           'anuncios', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id',          anu.anuncio_id,
                      'nome',        anu.nome,
                      'titulo',      anu.titulo,
                      'corpo',       anu.corpo,
                      'link',        anu.link,
                      'tipo',        anu.tipo,
                      'da_imova',    anu.da_imova,
                      'video',       anu.video,
                      'imoveis',     coalesce((
                        select jsonb_agg(jsonb_build_object('codigo', c.cod, 'titulo', imv.titulo, 'id', imv.id)
                                         order by c.ord)
                          from unnest(anu.imoveis) with ordinality c(cod, ord)
                          left join imv on imv.codigo = c.cod), '[]'::jsonb),
                      'primeira_em', anu.primeira_em,
                      'ultima_em',   anu.ultima_em,
                      'pessoas',     anu.lista)
                    -- Os da Imova primeiro; depois quem ninguém marcou; os de fora no fim.
                    order by case anu.da_imova when true then 0 when false then 2 else 1 end,
                             anu.ultima_em desc nulls last, anu.nome, anu.anuncio_id)
               from anu), '[]'::jsonb),
           -- Quem veio pelo vídeo do anúncio (sem o código do clique), por vídeo.
           'pelo_video', coalesce((
             select jsonb_agg(
                      (app.anuncio_da_meta_do_video(vids.video) - 'boas_vindas')
                      || jsonb_build_object(
                           'imoveis', coalesce((
                             select jsonb_agg(jsonb_build_object('codigo', c.cod, 'titulo', imv.titulo, 'id', imv.id)
                                              order by c.cod)
                               from jsonb_array_elements_text(app.anuncio_da_meta_do_video(vids.video) -> 'imoveis') c(cod)
                               left join imv on imv.codigo = c.cod), '[]'::jsonb),
                           'primeira_em', vids.primeira_em,
                           'ultima_em',   vids.ultima_em,
                           'pessoas',     vids.lista)
                      order by vids.ultima_em desc, vids.video)
               from vids), '[]'::jsonb))
    into v_res;

  return v_res;
end $$;
revoke all on function public.relatorio_imova_anuncios_da_meta() from public, anon;
grant execute on function public.relatorio_imova_anuncios_da_meta() to authenticated;
comment on function public.relatorio_imova_anuncios_da_meta() is
  'A tela "Anúncios da Meta" (07/12/2026; nome, imóveis, quem veio pelo vídeo e o anúncio posto à mão desde 08/12/2026): cada anúncio da Meta que trouxe gente (e os da Imova postos pelo código, mesmo sem ninguém), com nome, número inteiro, chegada, temperatura, situação e quem atende de cada pessoa. Todos desde o começo. Admin, gestor e SDR.';

  $ddl$;
end $pixel$;
