-- =====================================================================
-- Quem toca na publicação do vídeo do anúncio da Meta (08/12/2026)
--
-- Pedido do dono (08/12/2026), depois do teste dele às 12h34 tocando em
-- "Enviar mensagem" na publicação do vídeo de Pipa: "Pode" montar o conserto
-- que manda quem toca na publicação para o cartão "Pelo vídeo do anúncio", com
-- a IA sabendo que é TE0007 e TE0008.
--
-- O que estava errado:
--   * Quem toca na publicação (e não no anúncio pago) chega com o referral do
--     tipo "post": o id é o do vídeo publicado (1183513057441082), o mesmo que
--     o anúncio de Natal guarda em `anuncios_da_meta.video`, e não o id de um
--     anúncio. O CRM tratava esse id como um anúncio novo: um cartão sem nome
--     "Um cantinho da Mata da Pipa", a etiqueta "Anúncio Meta · Um cantinho da
--     Mata da Pipa", e a IA lia só o texto do anúncio, sem os imóveis.
--
-- O que esta migração faz:
--   1. `app.anuncio_da_meta_video_da_publicacao`: o vídeo de um anúncio da
--      Imova que a publicação tocada mostra (o id do post, ou o story_fbid do
--      vídeo que vem junto). Só no tipo "post"; publicação que a equipe já
--      nomeou ou marcou fica como está.
--   2. `app.anuncio_da_meta_registrar`: essa publicação não vira anúncio; vira
--      uma linha em `anuncio_da_meta_links`, como o link do vídeo que o worker
--      grava. Daí vêm sozinhos o cartão "Pelo vídeo do anúncio" e a etiqueta
--      "Vídeo do anúncio · Terreno Pipa". Quando o clique num anúncio traz o
--      vídeo pela 1ª vez, a publicação desse vídeo que chegou antes (e virou
--      um anúncio sem nome) passa para o vídeo
--      (`app.anuncio_da_meta_publicacoes_do_video`).
--   3. `app.ia_nota_do_anuncio_da_meta`: a nota da IA diz "o cliente chegou
--      tocando na publicação com o vídeo do anúncio da Meta "Terreno Pipa"
--      (título "..."), que é dos imóveis TE0007 e TE0008". Vale também na
--      conversa do treino, para a equipe testar.
--   4. Carga: as publicações que já chegaram.
--
-- A conversa do treino ganha a linha do link (a etiqueta aparece nela), mas
-- continua fora da tela, como já acontece com o link do vídeo.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: refazer `app.anuncio_da_meta_registrar` e
-- `app.ia_nota_do_anuncio_da_meta` pela migração 20261208170000; drop function
-- app.anuncio_da_meta_publicacoes_do_video(text),
-- app.anuncio_da_meta_video_da_publicacao(jsonb); as linhas que a carga e o
-- registro puseram em `anuncio_da_meta_links` são as de mensagem com
-- `conteudo.anuncio.tipo = 'post'` (apagar essas; a publicação volta a virar
-- anúncio na próxima mensagem).
-- =====================================================================

do $pixel$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A publicação do anúncio da Meta é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;
  execute $ddl$

-- =====================================================================
-- 1. O vídeo que a publicação tocada mostra
-- =====================================================================
-- O vídeo de um anúncio da Imova que a publicação mostra: o id do post, o
-- story_fbid do vídeo ou o do link, nessa ordem. Nulo quando não é publicação,
-- quando nenhum anúncio da Imova tem esse vídeo, ou quando a equipe já deu
-- nome à publicação ou disse se ela é da Imova (aí ela fica como anúncio).
create or replace function app.anuncio_da_meta_video_da_publicacao(p_anuncio jsonb)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.video
    from (values (1, nullif(btrim(p_anuncio ->> 'id'), '')),
                 (2, app.meta_video_do_link(p_anuncio ->> 'video')),
                 (3, app.meta_video_do_link(p_anuncio ->> 'url'))) as c(ordem, video)
   where jsonb_typeof(p_anuncio) = 'object'
     and lower(btrim(p_anuncio ->> 'tipo')) = 'post'
     and c.video ~ '^[0-9]{1,30}$'
     and exists (select 1
                   from public.anuncios_da_meta d
                  where d.video = c.video
                    and d.da_imova is distinct from false
                    and d.tipo is distinct from 'post')
     and not exists (select 1
                       from public.anuncios_da_meta d
                      where d.anuncio_id = nullif(btrim(p_anuncio ->> 'id'), '')
                        and (d.nome is not null or d.da_imova is not null))
   order by c.ordem
   limit 1
$$;
revoke all on function app.anuncio_da_meta_video_da_publicacao(jsonb) from public, anon, authenticated;

-- A publicação de um vídeo que chegou antes de o anúncio dele ter o vídeo (e
-- virou um anúncio sem nome) passa para o vídeo: cada pessoa vira uma linha do
-- link, e a publicação sai da lista de anúncios. Devolve quantas pessoas.
create or replace function app.anuncio_da_meta_publicacoes_do_video(p_video text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids text[];
  v_n   int;
begin
  if p_video is null
     or not exists (select 1
                      from public.anuncios_da_meta d
                     where d.video = p_video
                       and d.da_imova is distinct from false
                       and d.tipo is distinct from 'post') then
    return 0;
  end if;
  select coalesce(array_agg(d.anuncio_id), '{}'::text[]) into v_ids
    from public.anuncios_da_meta d
   where d.tipo = 'post'
     and (d.anuncio_id = p_video or d.video = p_video)
     and d.nome is null
     and d.da_imova is null;
  if cardinality(v_ids) = 0 then
    return 0;
  end if;

  insert into public.anuncio_da_meta_links as l (message_id, conversation_id, link, destino, video, chegou_em)
  select m.id, m.conversation_id,
         left(coalesce(nullif(btrim(m.conteudo -> 'anuncio' ->> 'url'), ''),
                       'https://www.facebook.com/' || p_video), 500),
         case when app.meta_video_do_link(m.conteudo -> 'anuncio' ->> 'video') is not null
              then left(m.conteudo -> 'anuncio' ->> 'video', 1000) end,
         p_video, m.created_at
    from public.anuncio_da_meta_pessoas p
    join public.messages m on m.id = p.message_id
   where p.anuncio_id = any (v_ids)
  on conflict (message_id) do update
     set video = excluded.video;
  get diagnostics v_n = row_count;

  -- As pessoas saem junto (on delete cascade).
  delete from public.anuncios_da_meta d where d.anuncio_id = any (v_ids);
  return v_n;
end $$;
revoke all on function app.anuncio_da_meta_publicacoes_do_video(text) from public, anon, authenticated;

-- =====================================================================
-- 2. O registro do clique (o da 20261208170000) com a publicação
-- =====================================================================
create or replace function app.anuncio_da_meta_registrar(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m       record;
  v_a     jsonb;
  v_id    text;
  v_clq   text;
  v_pub   text;
  v_video text;
begin
  select x.id, x.conversation_id, x.created_at, x.conteudo
    into m
    from public.messages x
   where x.id = p_message_id
     and x.direction = 'in'::app.msg_direction;
  if not found or m.conversation_id is null then
    return;
  end if;
  v_a := m.conteudo -> 'anuncio';
  if jsonb_typeof(v_a) is distinct from 'object' then
    return;
  end if;

  -- A publicação com o vídeo de um anúncio da Imova: como o link do vídeo (vale
  -- também na conversa do treino, que a tela deixa de fora).
  v_pub := app.anuncio_da_meta_video_da_publicacao(v_a);
  if v_pub is not null then
    insert into public.anuncio_da_meta_links as l (message_id, conversation_id, link, destino, video, chegou_em)
    values (m.id, m.conversation_id,
            left(coalesce(nullif(btrim(v_a ->> 'url'), ''), 'https://www.facebook.com/' || v_pub), 500),
            case when app.meta_video_do_link(v_a ->> 'video') is not null
                 then left(v_a ->> 'video', 1000) end,
            v_pub, m.created_at)
    on conflict (message_id) do update
       set video   = excluded.video,
           destino = coalesce(excluded.destino, l.destino);
    return;
  end if;

  if m.conversation_id is not distinct from app.ia_conversa_de_treino() then
    return;
  end if;
  v_id := nullif(btrim(v_a ->> 'id'), '');
  if v_id is null or v_id !~ '^[0-9A-Za-z_-]{1,64}$' then
    return;
  end if;
  v_clq   := left(nullif(btrim(v_a ->> 'clique'), ''), 500);
  v_video := app.meta_video_do_link(v_a ->> 'video');

  insert into public.anuncios_da_meta as d
         (anuncio_id, da_imova, titulo, corpo, link, tipo, primeira_em, ultima_em, video, boas_vindas)
  values (v_id, null,
          left(nullif(btrim(v_a ->> 'titulo'), ''), 300),
          left(nullif(btrim(v_a ->> 'corpo'), ''), 2000),
          left(nullif(btrim(v_a ->> 'url'), ''), 1000),
          left(nullif(btrim(v_a ->> 'tipo'), ''), 20),
          m.created_at, m.created_at,
          v_video,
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

  -- O anúncio pago que traz o vídeo leva junto a publicação desse vídeo que
  -- tenha chegado antes dele.
  if v_video is not null and lower(coalesce(btrim(v_a ->> 'tipo'), '')) <> 'post' then
    perform app.anuncio_da_meta_publicacoes_do_video(v_video);
  end if;
end $$;
revoke all on function app.anuncio_da_meta_registrar(uuid) from public, anon, authenticated;

-- =====================================================================
-- 3. A nota da IA (a da 20261208170000) com a publicação
-- =====================================================================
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
  v_pub      text;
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

  if jsonb_typeof(m.conteudo -> 'anuncio') = 'object' then
    v_pub := app.anuncio_da_meta_video_da_publicacao(m.conteudo -> 'anuncio');
  end if;

  if v_pub is not null then
    -- Tocou na publicação com o vídeo de um anúncio da Imova (08/12/2026).
    v_video   := app.anuncio_da_meta_do_video(v_pub);
    v_nome    := v_video ->> 'nome';
    v_titulo  := coalesce(v_video ->> 'titulo', nullif(btrim(m.conteudo -> 'anuncio' ->> 'titulo'), ''));
    v_boas    := nullif(btrim(m.conteudo -> 'anuncio' ->> 'boas_vindas'), '');
    v_corpo   := nullif(btrim(m.conteudo -> 'anuncio' ->> 'corpo'), '');
    select coalesce(array_agg(x order by x), '{}'::text[]) into v_imoveis
      from jsonb_array_elements_text(v_video -> 'imoveis') x;
    v_frase   := 'o cliente chegou tocando na publicação com o vídeo do anúncio da Meta';
  elsif jsonb_typeof(m.conteudo -> 'anuncio') = 'object' then
    v_id := nullif(btrim(m.conteudo -> 'anuncio' ->> 'id'), '');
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

-- =====================================================================
-- 4. As publicações que já chegaram
-- =====================================================================
-- A publicação que virou anúncio sem nome, de um vídeo que um anúncio da
-- Imova já tem, passa para o vídeo.
select count(app.anuncio_da_meta_publicacoes_do_video(v.video))
  from (select distinct d.video
          from public.anuncios_da_meta d
         where d.video is not null
           and d.da_imova is distinct from false
           and d.tipo is distinct from 'post') v;

-- Cada mensagem da publicação (inclusive as da conversa do treino) ganha a
-- linha do link.
insert into public.anuncio_da_meta_links (message_id, conversation_id, link, destino, video, chegou_em)
select m.id, m.conversation_id,
       left(coalesce(nullif(btrim(m.conteudo -> 'anuncio' ->> 'url'), ''),
                     'https://www.facebook.com/' || v.video), 500),
       case when app.meta_video_do_link(m.conteudo -> 'anuncio' ->> 'video') is not null
            then left(m.conteudo -> 'anuncio' ->> 'video', 1000) end,
       v.video, m.created_at
  from public.messages m
 cross join lateral (select app.anuncio_da_meta_video_da_publicacao(m.conteudo -> 'anuncio') as video) v
 where m.direction = 'in'::app.msg_direction
   and m.conversation_id is not null
   and m.conteudo -> 'anuncio' ->> 'tipo' = 'post'
   and v.video is not null
on conflict (message_id) do nothing;

comment on table public.anuncio_da_meta_links is
  'Cada mensagem que chegou pelo vídeo de um anúncio da Meta sem o anúncio pago (08/12/2026): com um link do Facebook (gravada pelo worker da IA, public.ia_link_da_meta_registrar) ou tocando na publicação do vídeo (referral tipo "post", gravada por app.anuncio_da_meta_registrar). Para onde leva e o id do vídeo.';

  $ddl$;
end $pixel$;
