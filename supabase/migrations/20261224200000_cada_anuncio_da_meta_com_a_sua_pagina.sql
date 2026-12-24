-- =====================================================================
-- Cada anúncio da Meta com a sua página (24/12/2026), só na Imova
--
-- Pedido do dono (24/12/2026), sobre o protótipo da aba Anúncios da Meta:
-- "Preciso que cada anuncio tenha essa estrutura. [...] deve ter um botao em
-- que verifica todos os anuncios em que temos e poderemos seleciona-los"; e
-- "Quero que suba com tudo funcionando e com os dados reais".
--
-- O que esta migração faz:
--   1. Cada pessoa do anúncio passa a dizer até onde a conversa foi: a
--      temperatura mais alta desde que chegou (`funil_mudancas`; a de agora cai
--      sozinha depois de 14 dias), se continuou (escreveu depois da nossa
--      resposta, sem contar novo toque no anúncio nem resposta automática de
--      WhatsApp Business), se marcou visita, se viu no Instagram ou no Facebook,
--      se só tocou no botão pronto e qual texto do anúncio ela viu.
--   2. Cada anúncio traz o grupo e o público (o nome "Terreno Pipa · público de
--      Natal"), as versões do texto que já estiveram no ar e a foto (a do
--      imóvel do CRM; sem ela, a da conta da Meta).
--   3. "Podem ter vindo do anúncio": quem chegou sem o código do anúncio, sem
--      outra origem conhecida, e falou de algo que está no texto dele (a rua, o
--      prédio, a medida) ou do imóvel dele. É só uma lista: a equipe confirma
--      (`anuncio_da_meta_confirmar`), e só aí a pessoa entra na comparação.
--   4. Escolher os anúncios da aba de uma vez (`anuncios_da_meta_escolher`).
--   5. Anúncio parado: 2 dias sem ninguém na campanha inteira, ou 5 dias num
--      anúncio só. Avisa admin e gestor no celular uma vez por parada, e "Já
--      vi" (`anuncios_da_meta_ja_vi`) cala até alguém chegar e parar de novo.
--   6. A leitura da conta da Meta (`anuncios_da_meta_conferir`): lista todos os
--      anúncios da conta, até os que ainda não trouxeram ninguém. NASCE
--      DESLIGADA: precisa da chave `meta_anuncios_token` no Vault (permissão
--      ads_read, só leitura) e da conta em app_settings['meta.anuncios'].
--      Sem elas, a tela mostra os anúncios que o CRM já conhece e diz o que falta.
--
-- O WhatsApp não é tocado: nada aqui escreve em `messages` ou `conversations`,
-- nem chama IA. A leitura da Meta é de graça e só lê.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: refazer `public.relatorio_imova_anuncios_da_meta` pela
-- migração 20261208220000; tirar do cron `meta_anuncios` e `anuncio_parado`;
-- drop das funções novas, de public.anuncio_da_meta_sem_codigo e de
-- app.meta_anuncios_leituras; tirar as colunas foto_url, parada_vista_ate,
-- parada_vista_por e parada_vista_em de anuncios_da_meta. O tipo de aviso
-- `anuncio_parado` pode ficar.
-- =====================================================================

do $imova$
declare
  v_def text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A página de cada anúncio da Meta é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;

  execute $ddl$
-- =====================================================================
-- 1. O que é novo em cada anúncio
-- =====================================================================
alter table public.anuncios_da_meta
  add column if not exists foto_url         text check (char_length(foto_url) <= 2000),
  add column if not exists parada_vista_ate timestamptz,
  add column if not exists parada_vista_por uuid references public.profiles (id) on delete set null,
  add column if not exists parada_vista_em  timestamptz;
alter table public.anuncios_da_meta drop constraint if exists anuncios_da_meta_na_meta_check;
alter table public.anuncios_da_meta add constraint anuncios_da_meta_na_meta_check
  check (na_meta in ('ativo', 'em_analise', 'pausado', 'desativado', 'rascunho'));

comment on column public.anuncios_da_meta.na_meta is
  'A situação do anúncio na conta da Meta: ativo, em_analise (a Meta ainda confere), pausado, desativado ou rascunho. Desativado e rascunho não pedem decisão na tela.';
comment on column public.anuncios_da_meta.foto_url is
  'A foto do anúncio na conta da Meta (24/12/2026). O endereço vence em alguns dias e é refeito a cada leitura; a tela usa primeiro a foto do imóvel do CRM.';
comment on column public.anuncios_da_meta.parada_vista_ate is
  'O "Já vi" do aviso de anúncio parado: a chegada da última pessoa quando a equipe viu. Vale até alguém chegar depois disso.';

-- =====================================================================
-- 2. Quem chegou sem o código, com a resposta da equipe
-- =====================================================================
create table if not exists public.anuncio_da_meta_sem_codigo (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  anuncio_id      text not null references public.anuncios_da_meta (anuncio_id) on delete cascade,
  veio            boolean not null,
  por             uuid references public.profiles (id) on delete set null,
  em              timestamptz not null default now(),
  primary key (conversation_id, anuncio_id)
);
alter table public.anuncio_da_meta_sem_codigo enable row level security;
drop policy if exists anuncio_da_meta_sem_codigo_ler on public.anuncio_da_meta_sem_codigo;
create policy anuncio_da_meta_sem_codigo_ler on public.anuncio_da_meta_sem_codigo
  for select to authenticated using ((select app.sees_all()));
revoke all on public.anuncio_da_meta_sem_codigo from anon;
revoke insert, update, delete, truncate on public.anuncio_da_meta_sem_codigo from authenticated;
comment on table public.anuncio_da_meta_sem_codigo is
  'Quem chegou sem o código do anúncio da Meta e a equipe disse se veio dele ou não (24/12/2026). Uma linha por anúncio do grupo: sem o código não dá para saber de qual público a pessoa veio. Só mexe na comparação da aba: a etiqueta da conversa, o canal do lead e a IA não mudam. Escrita só por public.anuncio_da_meta_confirmar.';

-- =====================================================================
-- 3. As regras pequenas
-- =====================================================================

-- "Terreno Pipa · público de Natal" -> "Terreno Pipa". Sem nome dado pela equipe:
-- a campanha; sem ela, o título; sem nada, o próprio código.
create or replace function app.anuncio_da_meta_grupo(p_nome text, p_campanha text, p_titulo text, p_id text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    nullif(btrim(split_part(regexp_replace(p_nome, '[[:space:]]+[-–·|][[:space:]]+', ' · ', 'g'), ' · ', 1)), ''),
    nullif(btrim(p_campanha), ''), nullif(btrim(p_titulo), ''), p_id)
$$;

-- "Terreno Pipa · público de Natal" -> "Natal"; sem isso, a cidade do público na Meta.
create or replace function app.anuncio_da_meta_publico(p_nome text, p_regiao text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    nullif(btrim(regexp_replace(
      substr(x.nome, nullif(strpos(x.nome, ' · '), 0) + 3), '^p[úu]blico[[:space:]]+(de|da|do|em)[[:space:]]+', '', 'i')), ''),
    nullif(btrim(split_part(split_part(p_regiao, '(', 1), '+', 1)), ''))
    from (select regexp_replace(p_nome, '[[:space:]]+[-–·|][[:space:]]+', ' · ', 'g') as nome) x
$$;

-- A saudação automática do WhatsApp Business de quem chamou não é resposta da pessoa.
create or replace function app.parece_resposta_automatica(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_texto ~* '(agradece(mos)?|obrigad[oa])[^.!?\n]{0,30}(entrar em contato|seu contato|sua mensagem|pelo contato)'
      or p_texto ~* '(mensagem|resposta) autom[áa]tica'
      or p_texto ~* '(em instantes|em breve|assim que poss[íi]vel)[^.!?\n]{0,60}(retorn|respond|atend|continuidade)', false)
$$;

-- As frases prontas que a Meta põe no botão do anúncio quando ninguém escreve outra.
create or replace function app.frase_pronta_da_meta(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(btrim(p_texto)) in (
    'olá! posso ter mais informações sobre isso?',
    'olá! tenho interesse e queria mais informações, por favor.',
    'olá! gostaria de mais informações.',
    'olá! gostaria de saber mais sobre isso.',
    'tenho interesse e queria mais informações, por favor.',
    'posso ter mais informações sobre isso?'), false)
$$;

-- O que, no texto do anúncio, só ele costuma dizer: a rua, o prédio e a medida quebrada
-- (1.338 m² diz algo; 2.000 m² não). `chave` é sem acento e em minúscula, para a busca.
create or replace function app.anuncio_da_meta_pistas(p_texto text)
returns table (tipo text, chave text, rotulo text)
language sql
stable
set search_path = ''
as $$
  with t as (select coalesce(p_texto, '') as x),
  ruas as (
    select distinct on (lower(m[3])) m[1] || ' ' || coalesce(m[2], '') || m[3] as rotulo, m[3] as nome
      from t, regexp_matches(t.x,
        '(Rua|Avenida|Av\.|Travessa|Alameda|Estrada)[[:space:]]+((?:d[aeo]s?[[:space:]]+)?)([[:upper:]][[:alpha:]]+(?:[[:space:]]+(?:d[aeo]s?[[:space:]]+)?[[:upper:]][[:alpha:]]+){0,3})', 'g') m
  ),
  predios as (
    select distinct on (lower(m[1])) m[1] as rotulo
      from t, regexp_matches(t.x,
        '([[:upper:]][[:alpha:]]+[[:space:]]+(?:Mall|Shopping|Center|Club|Clube|Residence|Plaza|Tower|Office|Business)|(?:Condom[íi]nio|Edif[íi]cio|Residencial|Loteamento)[[:space:]]+[[:upper:]][[:alpha:]]+(?:[[:space:]]+[[:upper:]][[:alpha:]]+)?)', 'g') m
  ),
  medidas as (
    select distinct m[1] as rotulo, replace(m[1], '.', '')::numeric as n
      from t, regexp_matches(t.x, '([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{3,6})[[:space:]]*m(?:²|2)', 'g') m
  )
  select 'rua', lower(extensions.unaccent(nome)), rotulo from ruas where char_length(nome) >= 4
  union all
  select 'predio', lower(extensions.unaccent(rotulo)), rotulo from predios
  union all
  select 'medida', n::text, rotulo || ' m²' from medidas where n >= 100 and mod(n, 100) <> 0
$$;

revoke all on function app.anuncio_da_meta_grupo(text, text, text, text) from public, anon, authenticated;
revoke all on function app.anuncio_da_meta_publico(text, text) from public, anon, authenticated;
revoke all on function app.parece_resposta_automatica(text) from public, anon, authenticated;
revoke all on function app.frase_pronta_da_meta(text) from public, anon, authenticated;
revoke all on function app.anuncio_da_meta_pistas(text) from public, anon, authenticated;

-- =====================================================================
-- 4. Os anúncios com o grupo, e o texto de cada um ao longo do tempo
-- =====================================================================
create or replace view app.anuncios_da_meta_em_grupo as
  select d.anuncio_id,
         app.anuncio_da_meta_grupo(d.nome, d.campanha, d.titulo, d.anuncio_id) as grupo,
         app.anuncio_da_meta_publico(d.nome, d.regiao) as publico,
         coalesce(d.na_aba, d.da_imova) as na_aba,
         coalesce(d.na_meta, 'ativo') as na_meta,
         d.da_imova, d.imoveis, d.video, d.titulo, d.corpo, d.cadastrado_em, d.parada_vista_ate
    from public.anuncios_da_meta d;
revoke all on app.anuncios_da_meta_em_grupo from public, anon, authenticated;

-- Cada toque no anúncio, com o que a pessoa viu na hora.
create or replace view app.anuncio_da_meta_toques as
  select m.id as message_id, m.conversation_id, m.created_at as em, m.body,
         m.conteudo -> 'anuncio' ->> 'id' as anuncio_id,
         nullif(btrim(m.conteudo -> 'anuncio' ->> 'titulo'), '') as titulo,
         nullif(btrim(m.conteudo -> 'anuncio' ->> 'corpo'), '') as corpo,
         app.meta_video_do_link(m.conteudo -> 'anuncio' ->> 'video') as video,
         case when m.conteudo -> 'anuncio' ->> 'url' ~* '^https?://([a-z0-9-]+\.)*instagram\.com/' then 'instagram'
              when m.conteudo -> 'anuncio' ->> 'url' ~* '^https?://([a-z0-9-]+\.)*(facebook\.com|fb\.me|fb\.watch)/' then 'facebook'
         end as onde,
         -- O mesmo texto em dois anúncios é a mesma versão: dá para comparar os textos.
         md5(lower(regexp_replace(coalesce(m.conteudo -> 'anuncio' ->> 'titulo', '') || '|'
                                  || coalesce(m.conteudo -> 'anuncio' ->> 'corpo', ''), '[[:space:]]+', ' ', 'g'))) as versao
    from public.messages m
   where m.direction = 'in'::app.msg_direction
     and m.conteudo ? 'anuncio';
revoke all on app.anuncio_da_meta_toques from public, anon, authenticated;

-- =====================================================================
-- 5. Podem ter vindo do anúncio
-- =====================================================================
create or replace function app.anuncios_da_meta_talvez()
returns table (conversation_id uuid, grupo text, chegou_em timestamptz, tipo text, trecho text, antes_do_primeiro interval)
language sql
stable
security definer
set search_path = ''
as $$
  with
  ads as (
    select e.* from app.anuncios_da_meta_em_grupo e where e.da_imova is distinct from false
  ),
  -- Só faz sentido procurar perto de quando o anúncio trouxe gente.
  jan as (
    select a.grupo, min(p.primeira_em) as primeira, max(p.primeira_em) as ultima
      from ads a
      join public.anuncio_da_meta_pessoas p on p.anuncio_id = a.anuncio_id
     group by a.grupo
  ),
  textos as (
    select a.grupo, coalesce(a.titulo, '') || E'\n' || coalesce(a.corpo, '') as texto from ads a
    union
    select a.grupo, coalesce(t.titulo, '') || E'\n' || coalesce(t.corpo, '')
      from app.anuncio_da_meta_toques t join ads a on a.anuncio_id = t.anuncio_id
  ),
  pistas as (
    select distinct on (x.grupo, p.tipo, p.chave) x.grupo, p.tipo, p.chave, p.rotulo
      from textos x cross join lateral app.anuncio_da_meta_pistas(x.texto) p
     order by x.grupo, p.tipo, p.chave, p.rotulo
  ),
  videos as (
    select a.grupo, a.video from ads a where a.video is not null
    union
    select a.grupo, t.video from app.anuncio_da_meta_toques t join ads a on a.anuncio_id = t.anuncio_id where t.video is not null
  ),
  -- Quem escreveu para a gente e não trouxe código de anúncio nenhum.
  cv as (
    select c.id, min(m.created_at) as chegou_em,
           lower(extensions.unaccent(string_agg(coalesce(nullif(m.body, ''), m.transcript, ''), E'\n' order by m.created_at))) as texto
      from public.conversations c
      join public.messages m on m.conversation_id = c.id and m.direction = 'in'::app.msg_direction
     where c.id is distinct from app.ia_conversa_de_treino()
       and not exists (select 1 from public.anuncio_da_meta_pessoas p where p.conversation_id = c.id)
       and not exists (select 1 from public.consultoria k where k.organization_id = c.organization_id)
     group by c.id
  ),
  nojan as (
    select cv.*, jan.grupo, jan.primeira, regexp_replace(cv.texto, '([0-9])\.([0-9]{3})', '\1\2', 'g') as sem_ponto,
           -- Origem conhecida (placa, portal, indicação) não é este anúncio.
           exists (select 1 from public.chegadas h
                    where h.conversation_id = cv.id
                      and h.canal is not null and h.canal not in ('nao_identificado', 'redes_sociais')
                      and coalesce(h.subcanal_marcado, h.subcanal_automatico, '') not in ('meta_anuncio', 'anuncio_outro')
           ) as de_outro_lugar
      from cv
      join jan on cv.chegou_em between jan.primeira - interval '3 days' and jan.ultima + interval '14 days'
  ),
  achados as (
    select n.id, n.grupo, n.chegou_em, n.primeira, 1 as ordem, 'video' as tipo, null::text as trecho
      from nojan n
     where exists (select 1 from public.anuncio_da_meta_links l join videos v on v.video = l.video and v.grupo = n.grupo
                    where l.conversation_id = n.id)
    union all
    select n.id, n.grupo, n.chegou_em, n.primeira,
           case p.tipo when 'predio' then 2 when 'rua' then 3 else 4 end, p.tipo, p.rotulo
      from nojan n
      join pistas p on p.grupo = n.grupo
     where not n.de_outro_lugar
       and case when p.tipo = 'medida' then n.sem_ponto ~ ('(^|[^0-9])' || p.chave || '([^0-9]|$)')
                else n.texto ~ ('(^|[^a-z])' || regexp_replace(p.chave, '[^a-z ]', '.', 'g') || '([^a-z]|$)') end
    union all
    -- Sem falar nada do texto, mas interessada no imóvel do anúncio (a IA leu na conversa).
    select n.id, n.grupo, n.chegou_em, n.primeira, 5, 'imovel', i.codigo
      from nojan n
      join ads a on a.grupo = n.grupo
      join public.interesse_no_imovel i on i.conversation_id = n.id and i.codigo = any (a.imoveis)
     where not n.de_outro_lugar
  )
  select distinct on (x.id, x.grupo) x.id, x.grupo, x.chegou_em, x.tipo, x.trecho,
         case when x.chegou_em < x.primeira then x.primeira - x.chegou_em end
    from achados x
   order by x.id, x.grupo, x.ordem, x.trecho
$$;
revoke all on function app.anuncios_da_meta_talvez() from public, anon, authenticated;
comment on function app.anuncios_da_meta_talvez() is
  'Quem pode ter vindo de um anúncio da Meta sem trazer o código (Imova, 24/12/2026): chegou de 3 dias antes da primeira pessoa até 14 dias depois da última, sem outra origem conhecida, e chamou pelo vídeo publicado, falou da rua, do prédio ou da medida que está no texto do anúncio, ou do imóvel dele. Parceiro e conversa de treino ficam de fora. Só sugere: quem decide é a equipe.';

-- =====================================================================
-- 6. A tela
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
  -- Quem pode ter vindo sem o código, e quem a equipe já respondeu (mesmo que a pista
  -- não apareça mais, a resposta fica).
  tal as (
    select t.conversation_id, t.grupo, t.chegou_em, t.tipo, t.trecho, t.antes_do_primeiro
      from app.anuncios_da_meta_talvez() t
    union all
    select s.conversation_id, s.grupo, s.chegou_em, 'equipe', null, null
      from (select x.conversation_id, e.grupo,
                   (select min(m.created_at) from public.messages m
                     where m.conversation_id = x.conversation_id and m.direction = 'in'::app.msg_direction) as chegou_em
              from public.anuncio_da_meta_sem_codigo x
              join app.anuncios_da_meta_em_grupo e on e.anuncio_id = x.anuncio_id
             group by x.conversation_id, e.grupo) s
     where s.chegou_em is not null
       and not exists (select 1 from app.anuncios_da_meta_talvez() t
                        where t.conversation_id = s.conversation_id and t.grupo = s.grupo)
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
           nullif(btrim(pr.full_name), '') as responsavel,
           -- Não é cliente: quem quer vender o próprio imóvel e quem é parceiro ficam na
           -- lista, mas fora das contas.
           case when 'proprietario' = any (coalesce(f.motivos, '{}'::text[]))
                  or exists (select 1 from public.consultoria k
                              where k.organization_id = cv.organization_id and k.tipo = 'proprietario') then 'proprietario'
                when exists (select 1 from public.consultoria k where k.organization_id = cv.organization_id) then 'parceiro'
           end as fora_da_conta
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
                     select vid.conversation_id from vid
                     union
                     select tal.conversation_id from tal)
       and cv.id is distinct from v_treino
  ),
  -- Até onde cada conversa foi, a partir de quando a pessoa chegou.
  cheg as (
    select p.anuncio_id, p.conversation_id, p.primeira_em as chegou_em from public.anuncio_da_meta_pessoas p
    union all
    select 'talvez:' || tal.grupo, tal.conversation_id, tal.chegou_em from tal
    union all
    select 'video:' || vid.video, vid.conversation_id, vid.chegou_em from vid
  ),
  foi as (
    select c.anuncio_id, c.conversation_id,
           pico.temperatura as pico, pico.motivos as pico_motivos,
           exists (
             select 1
               from public.messages m
               cross join lateral (
                 select max(s.created_at) as nossa
                   from public.messages s
                  where s.conversation_id = m.conversation_id and s.direction = 'out'::app.msg_direction
                    and s.created_at > c.chegou_em and s.created_at < m.created_at) r
              where m.conversation_id = c.conversation_id
                and m.direction = 'in'::app.msg_direction
                and r.nossa is not null
                and not coalesce(m.conteudo ? 'anuncio', false)
                and not (m.created_at < r.nossa + interval '20 seconds' and app.parece_resposta_automatica(m.body))
           ) as continuou,
           exists (
             select 1 from app.visitas_todas v
              where (v.conversation_id = c.conversation_id or v.organization_id = conv.organization_id)
                and v.estado is distinct from 'cancelada'
                and v.criada_em >= c.chegou_em) as visita
      from cheg c
      join conv on conv.conversation_id = c.conversation_id
      left join lateral (
        select x.temperatura, x.motivos
          from (select conv.temperatura, conv.motivos, now() as em
                 where conv.temperatura is not null
                union all
                select mu.para, mu.motivos, mu.em
                  from public.funil_mudancas mu
                 where mu.conversation_id = c.conversation_id and mu.em >= c.chegou_em) x
         order by case x.temperatura when 'quente' then 3 when 'morno' then 2 when 'frio' then 1 else 0 end desc, x.em desc
         limit 1) pico on true
  ),
  -- O primeiro toque: o que a pessoa viu e como chamou.
  toque as (
    select distinct on (t.anuncio_id, t.conversation_id) t.*
      from app.anuncio_da_meta_toques t
     where t.conversation_id is distinct from v_treino
     order by t.anuncio_id, t.conversation_id, t.em
  ),
  -- O botão pronto do anúncio: a mesma frase de 3 pessoas ou mais, ou a frase padrão da
  -- Meta. Cumprimento curto ("boa tarde") não é botão.
  frases as (
    select e.grupo, lower(btrim(t.body)) as frase
      from toque t
      join app.anuncios_da_meta_em_grupo e on e.anuncio_id = t.anuncio_id
     where char_length(btrim(t.body)) >= 12
     group by e.grupo, lower(btrim(t.body))
    having count(distinct t.conversation_id) >= 3
  ),
  pes as (
    select p.anuncio_id, p.primeira_em, p.ultima_em, p.cliques, conv.*,
           foi.pico, foi.pico_motivos, foi.continuou, foi.visita,
           t.onde, t.versao, t.body as frase,
           case when t.message_id is null then null
                when app.frase_pronta_da_meta(t.body)
                  or exists (select 1 from frases q join app.anuncios_da_meta_em_grupo e on e.grupo = q.grupo
                              where e.anuncio_id = p.anuncio_id and q.frase = lower(btrim(t.body))) then 'botao'
                else 'propria'
           end as como_chamou
      from public.anuncio_da_meta_pessoas p
      join conv on conv.conversation_id = p.conversation_id
      left join foi on foi.anuncio_id = p.anuncio_id and foi.conversation_id = p.conversation_id
      left join toque t on t.anuncio_id = p.anuncio_id and t.conversation_id = p.conversation_id
  ),
  -- As versões do texto que já estiveram no ar, na ordem em que apareceram.
  ver as (
    select x.anuncio_id,
           jsonb_agg(jsonb_build_object(
             'chave', x.versao, 'titulo', x.titulo, 'corpo', x.corpo, 'videos', x.videos,
             'primeira_em', x.primeira_em, 'ultima_em', x.ultima_em) order by x.primeira_em) as versoes
      from (select t.anuncio_id, t.versao, min(t.titulo) as titulo, min(t.corpo) as corpo,
                   coalesce(jsonb_agg(distinct t.video) filter (where t.video is not null), '[]'::jsonb) as videos,
                   min(t.em) as primeira_em, max(t.em) as ultima_em
              from app.anuncio_da_meta_toques t
             where t.conversation_id is distinct from v_treino
             group by t.anuncio_id, t.versao) x
     group by x.anuncio_id
  ),
  anu as (
    select d.anuncio_id, d.titulo, d.corpo, d.link, d.tipo, d.da_imova, d.nome, d.imoveis, d.video,
           d.campanha, d.conjunto, d.regiao, d.na_meta, d.lido_da_meta_em,
           d.cadastrado_em, d.parada_vista_ate, d.foto_url,
           -- A chave da aba; sem escolha pela aba, vale a marca "é da Imova".
           coalesce(d.na_aba, d.da_imova) as na_aba,
           case when d.na_aba is not null then d.na_aba_em else d.marcado_em end as na_aba_em,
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
             'responsavel',     pes.responsavel,
             'pico',            pes.pico,
             'pico_motivos',    coalesce(to_jsonb(pes.pico_motivos), '[]'::jsonb),
             'continuou',       coalesce(pes.continuou, false),
             'visita',          coalesce(pes.visita, false),
             'fora_da_conta',   pes.fora_da_conta,
             'onde',            pes.onde,
             'versao',          pes.versao,
             'como_chamou',     pes.como_chamou,
             'frase',           case when pes.como_chamou = 'botao' then left(btrim(pes.frase), 200) end
           ) order by pes.primeira_em, pes.conversation_id)
             filter (where pes.conversation_id is not null), '[]'::jsonb) as lista
      from public.anuncios_da_meta d
      left join pes on pes.anuncio_id = d.anuncio_id
     group by d.anuncio_id
     -- Fica na tela o anúncio que trouxe gente, o que alguém já escolheu (nesta
     -- aba ou fora dela, mesmo sem ninguém: o desligado pela chave precisa poder
     -- voltar) e o que a leitura da conta da Meta trouxe.
    having count(pes.conversation_id) > 0 or d.da_imova is not null or d.na_aba is not null
        or d.lido_da_meta_em is not null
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
           'pode_confirmar', coalesce(app.is_manager(), false),
           'agora',       now(),
           'desde',       (select min(x.created_at) from public.messages x
                            where x.direction = 'in'::app.msg_direction and x.conteudo ? 'anuncio'),
           'kpis', jsonb_build_object(
             'anuncios',  (select count(*) from anu where anu.pessoas > 0)::int,
             'pessoas',   (select count(distinct pes.conversation_id) from pes)::int,
             'da_imova',  (select count(*) from anu where anu.da_imova)::int,
             -- A tela de escolher (08/12/2026): nesta aba, quem chegou por eles e o
             -- que falta decidir (o desativado e o rascunho da Meta não pedem decisão).
             'na_aba',         (select count(*) from anu where anu.na_aba)::int,
             'pessoas_na_aba', (select count(*) from (
                                  select pes.conversation_id from pes
                                    join anu on anu.anuncio_id = pes.anuncio_id and anu.na_aba
                                  union
                                  select vid.conversation_id from vid
                                    join conv on conv.conversation_id = vid.conversation_id) x)::int,
             'para_decidir',   (select count(*) from anu
                                 where anu.na_aba is null
                                   and coalesce(anu.na_meta, 'ativo') not in ('desativado', 'rascunho'))::int),
           -- A última leitura da conta da Meta; nulo enquanto a leitura não existe.
           'lido_da_meta_em', (select max(anu.lido_da_meta_em) from anu),
           -- Se dá para ler a conta da Meta (a chave ads_read está posta).
           'le_a_conta',  app.meta_anuncios_ligado(),
           -- A lista para escolher o imóvel do anúncio: só para quem pode dar nome.
           'imoveis_do_crm', case when v_pode then coalesce((
             select jsonb_agg(jsonb_build_object('codigo', imv.codigo, 'titulo', imv.titulo,
                                                 'no_ar', imv.situacao = 'no_ar')
                              order by imv.codigo)
               from imv), '[]'::jsonb) else '[]'::jsonb end,
           'anuncios', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id',          anu.anuncio_id,
                      'grupo',       app.anuncio_da_meta_grupo(anu.nome, anu.campanha, anu.titulo, anu.anuncio_id),
                      'publico',     app.anuncio_da_meta_publico(anu.nome, anu.regiao),
                      'nome',        anu.nome,
                      'titulo',      anu.titulo,
                      'corpo',       anu.corpo,
                      'link',        anu.link,
                      'tipo',        anu.tipo,
                      'da_imova',    anu.da_imova,
                      'video',       anu.video,
                      'campanha',    anu.campanha,
                      'conjunto',    anu.conjunto,
                      'regiao',      anu.regiao,
                      'na_meta',     anu.na_meta,
                      'lido_da_meta_em', anu.lido_da_meta_em,
                      'na_aba',      anu.na_aba,
                      'na_aba_em',   anu.na_aba_em,
                      'cadastrado_em',    anu.cadastrado_em,
                      'parada_vista_ate', anu.parada_vista_ate,
                      'versoes',     coalesce((select ver.versoes from ver where ver.anuncio_id = anu.anuncio_id), '[]'::jsonb),
                      -- A capa do imóvel do anúncio (caminho no nosso balde), ou a foto da Meta.
                      'foto',        (select f.caminho
                                        from unnest(anu.imoveis) with ordinality c(cod, ord)
                                        join imv on imv.codigo = c.cod
                                        join public.anuncio_fotos f on f.anuncio_id = imv.id
                                       order by c.ord, f.posicao, f.criada_em
                                       limit 1),
                      'foto_da_meta', anu.foto_url,
                      'imoveis',     coalesce((
                        select jsonb_agg(jsonb_build_object('codigo', c.cod, 'titulo', imv.titulo, 'id', imv.id)
                                         order by c.ord)
                          from unnest(anu.imoveis) with ordinality c(cod, ord)
                          left join imv on imv.codigo = c.cod), '[]'::jsonb),
                      'primeira_em', anu.primeira_em,
                      'ultima_em',   anu.ultima_em,
                      'pessoas',     anu.lista)
                    -- Os desta aba primeiro; depois quem ninguém escolheu; os de fora no fim.
                    order by case anu.na_aba when true then 0 when false then 2 else 1 end,
                             anu.ultima_em desc nulls last, anu.nome, anu.anuncio_id)
               from anu), '[]'::jsonb),
           -- Quem pode ter vindo sem o código, por grupo de anúncios.
           'talvez', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'grupo',           tal.grupo,
                      'conversation_id', conv.conversation_id,
                      'organization_id', conv.organization_id,
                      'nome',            conv.nome,
                      'telefone',        conv.telefone,
                      'chegou_em',       tal.chegou_em,
                      'voltou_em',       null,
                      'cliques',         0,
                      'temperatura',     conv.temperatura,
                      'motivos',         coalesce(to_jsonb(conv.motivos), '[]'::jsonb),
                      'concluida',       conv.concluida,
                      'esperando',       conv.esperando,
                      'responsavel',     conv.responsavel,
                      'pico',            foi.pico,
                      'pico_motivos',    coalesce(to_jsonb(foi.pico_motivos), '[]'::jsonb),
                      'continuou',       coalesce(foi.continuou, false),
                      'visita',          coalesce(foi.visita, false),
                      'fora_da_conta',   conv.fora_da_conta,
                      'onde',            null,
                      'versao',          null,
                      'como_chamou',     null,
                      'frase',           null,
                      'pista',           tal.tipo,
                      'trecho',          tal.trecho,
                      -- Medida ou imóvel que também está nos portais: a pessoa pode ter visto lá.
                      'nos_portais',     tal.tipo in ('medida', 'imovel') and exists (
                                           select 1 from app.anuncios_da_meta_em_grupo e
                                             cross join lateral unnest(e.imoveis) c(cod)
                                             join imv on imv.codigo = c.cod and imv.situacao = 'no_ar'
                                            where e.grupo = tal.grupo),
                      'horas_antes',     case when tal.antes_do_primeiro is not null
                                              then ceil(extract(epoch from tal.antes_do_primeiro) / 3600)::int end,
                      'veio',            (select bool_or(s.veio) from public.anuncio_da_meta_sem_codigo s
                                           join app.anuncios_da_meta_em_grupo e on e.anuncio_id = s.anuncio_id
                                          where s.conversation_id = tal.conversation_id and e.grupo = tal.grupo))
                    order by tal.chegou_em, conv.conversation_id)
               from tal
               join conv on conv.conversation_id = tal.conversation_id
               left join foi on foi.anuncio_id = 'talvez:' || tal.grupo and foi.conversation_id = tal.conversation_id),
             '[]'::jsonb),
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
  'A tela "Anúncios da Meta" (07/12/2026; nome, imóveis, quem veio pelo vídeo e o anúncio posto à mão desde 08/12/2026; a chave "Nesta aba" desde 08/12/2026, que só mexe nesta tela; até onde cada conversa foi, as versões do texto, a foto, o grupo e o público e quem pode ter vindo sem o código desde 24/12/2026): cada anúncio da Meta que trouxe gente, que alguém já escolheu (nesta aba ou fora dela) ou que a leitura da conta trouxe, com nome, número inteiro, chegada, temperatura, situação e quem atende de cada pessoa. Todos desde o começo. Admin, gestor e SDR.';
  $ddl$;

  execute $ddl$
-- =====================================================================
-- 7. O que a equipe decide na tela
-- =====================================================================

-- Escolher de uma vez os anúncios da aba: os vistos na lista e marcados entram, os vistos
-- e desmarcados saem. Anúncio que não estava na lista (chegou depois) não é tocado.
create or replace function public.anuncios_da_meta_escolher(p_na_aba text[], p_vistos text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  if not coalesce(app.admin_ou_gestor(), false) then
    raise exception 'Só admin e gestor escolhem o que aparece nesta aba' using errcode = '42501';
  end if;
  if cardinality(coalesce(p_vistos, '{}'::text[])) = 0 or cardinality(p_vistos) > 2000 then
    raise exception 'Lista de anúncios inválida' using errcode = '22023';
  end if;
  update public.anuncios_da_meta d
     set na_aba     = d.anuncio_id = any (coalesce(p_na_aba, '{}'::text[])),
         na_aba_por = auth.uid(),
         na_aba_em  = now()
   where d.anuncio_id = any (p_vistos)
     and coalesce(d.na_aba, d.da_imova) is distinct from (d.anuncio_id = any (coalesce(p_na_aba, '{}'::text[])));
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.anuncios_da_meta_escolher(text[], text[]) from public, anon;
grant execute on function public.anuncios_da_meta_escolher(text[], text[]) to authenticated;
comment on function public.anuncios_da_meta_escolher(text[], text[]) is
  'Admin e gestor escolhem de uma vez os anúncios da aba Anúncios da Meta (24/12/2026): p_vistos é o que estava na lista, p_na_aba o que ficou marcado. Só mexe na aba. Devolve quantos mudaram.';

-- "Veio do anúncio" / "Não veio" / desfazer (nulo), para o grupo inteiro.
create or replace function public.anuncio_da_meta_confirmar(p_conversation_id uuid, p_anuncios text[], p_veio boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  if not coalesce(app.is_manager(), false) then
    raise exception 'Seu papel não confirma de onde a pessoa veio' using errcode = '42501';
  end if;
  if p_conversation_id is null or not exists (select 1 from public.conversations c where c.id = p_conversation_id) then
    raise exception 'Conversa não encontrada' using errcode = '22023';
  end if;
  if cardinality(coalesce(p_anuncios, '{}'::text[])) = 0
     or exists (select 1 from unnest(p_anuncios) a
                 where not exists (select 1 from public.anuncios_da_meta d where d.anuncio_id = a)) then
    raise exception 'Anúncio não encontrado' using errcode = '22023';
  end if;
  if exists (select 1 from public.anuncio_da_meta_pessoas p
              where p.conversation_id = p_conversation_id and p.anuncio_id = any (p_anuncios)) then
    raise exception 'Essa pessoa já chegou com o código do anúncio' using errcode = '22023';
  end if;
  delete from public.anuncio_da_meta_sem_codigo s
   where s.conversation_id = p_conversation_id and s.anuncio_id = any (p_anuncios);
  if p_veio is not null then
    insert into public.anuncio_da_meta_sem_codigo (conversation_id, anuncio_id, veio, por)
    select p_conversation_id, a, p_veio, auth.uid() from (select distinct unnest(p_anuncios)) x(a);
  end if;
end $$;
revoke all on function public.anuncio_da_meta_confirmar(uuid, text[], boolean) from public, anon;
grant execute on function public.anuncio_da_meta_confirmar(uuid, text[], boolean) to authenticated;
comment on function public.anuncio_da_meta_confirmar(uuid, text[], boolean) is
  'A equipe diz se quem chegou sem o código veio do anúncio da Meta (24/12/2026); nulo desfaz. Só entra na comparação da aba: não muda etiqueta, canal, lead nem IA.';

-- "Já vi" do aviso de parado: guarda a chegada da última pessoa dos anúncios da tela.
create or replace function public.anuncios_da_meta_ja_vi(p_anuncios text[], p_visto boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ultima timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  if not coalesce(app.is_manager(), false) then
    raise exception 'Seu papel não marca o aviso como visto' using errcode = '42501';
  end if;
  if cardinality(coalesce(p_anuncios, '{}'::text[])) = 0 then
    raise exception 'Anúncio não encontrado' using errcode = '22023';
  end if;
  select max(p.primeira_em) into v_ultima
    from public.anuncio_da_meta_pessoas p where p.anuncio_id = any (p_anuncios);
  update public.anuncios_da_meta d
     set parada_vista_ate = case when p_visto then coalesce(v_ultima, d.cadastrado_em) end,
         parada_vista_por = case when p_visto then auth.uid() end,
         parada_vista_em  = case when p_visto then now() end
   where d.anuncio_id = any (p_anuncios);
end $$;
revoke all on function public.anuncios_da_meta_ja_vi(text[], boolean) from public, anon;
grant execute on function public.anuncios_da_meta_ja_vi(text[], boolean) to authenticated;
comment on function public.anuncios_da_meta_ja_vi(text[], boolean) is
  'O "Já vi" do aviso de anúncio parado (24/12/2026): vale até alguém chegar por eles depois da última pessoa de agora. false mostra o aviso de novo.';
  $ddl$;

  execute $ddl$
-- =====================================================================
-- 8. A leitura da conta da Meta (todos os anúncios, até os que não trouxeram ninguém)
-- =====================================================================
insert into public.app_settings (key, value, description) values
  ('meta.anuncios', jsonb_build_object('conta_id', null, 'versao', 'v27.0'),
   'A conta de anúncios da Imova na Meta (24/12/2026), só para ler: conta_id é o número da conta (sem "act_"). A chave de leitura (permissão ads_read) fica no Vault, em meta_anuncios_token. Sem os dois, a leitura não acontece.')
on conflict (key) do nothing;

create table if not exists app.meta_anuncios_leituras (
  id            bigint generated always as identity primary key,
  situacao      text not null default 'esperando' check (situacao in ('esperando', 'feita', 'erro')),
  pedido_id     bigint,
  pagina        int not null default 1,
  lidos         int not null default 0,
  novos         int not null default 0,
  erro          text check (char_length(erro) <= 500),
  por           uuid references public.profiles (id) on delete set null,
  pedida_em     timestamptz not null default now(),
  respondida_em timestamptz
);
alter table app.meta_anuncios_leituras enable row level security;
revoke all on app.meta_anuncios_leituras from public, anon, authenticated;
comment on table app.meta_anuncios_leituras is
  'Cada vez que o CRM leu a lista de anúncios da conta da Meta (Imova, 24/12/2026): quantos leu, quantos eram novos e o erro, se houve. Sem token nem resposta crua.';

create or replace function app.meta_anuncios_ligado()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select a.value ->> 'conta_id' from public.app_settings a where a.key = 'meta.anuncios'), '') ~ '^[0-9]{5,30}$'
     and coalesce(app.segredo('meta_anuncios_token'), '') <> ''
$$;

create or replace function app.meta_anuncios_pedir_pagina(p_leitura bigint, p_depois text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg    jsonb;
  v_pedido bigint;
begin
  select a.value into v_cfg from public.app_settings a where a.key = 'meta.anuncios';
  select net.http_get(
           url     := 'https://graph.facebook.com/' || coalesce(nullif(v_cfg ->> 'versao', ''), 'v27.0')
                      || '/act_' || (v_cfg ->> 'conta_id') || '/ads',
           params  := jsonb_strip_nulls(jsonb_build_object(
                        'fields', 'id,name,effective_status,created_time,campaign{name},adset{name,targeting{geo_locations}},'
                                  || 'creative{title,body,thumbnail_url,image_url,video_id,object_story_spec}',
                        'limit', '100', 'after', p_depois)),
           headers := jsonb_build_object('Authorization', 'Bearer ' || app.segredo('meta_anuncios_token')),
           timeout_milliseconds := 20000)
    into v_pedido;
  update app.meta_anuncios_leituras set pedido_id = v_pedido where id = p_leitura;
end $$;

-- Onde está o público do conjunto: "Natal (RN) + 17 km", "João Pessoa, Cabedelo".
create or replace function app.meta_anuncio_regiao(p_geo jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(coalesce(
    (select string_agg(x.nome, ', ' order by x.ord)
       from (select c.ord, (c.v ->> 'name')
                    || case when coalesce((c.v ->> 'radius')::numeric, 0) > 0
                            then ' + ' || round((c.v ->> 'radius')::numeric)
                                 || case c.v ->> 'distance_unit' when 'mile' then ' mi' else ' km' end
                            else '' end as nome
               from jsonb_array_elements(case when jsonb_typeof(p_geo -> 'cities') = 'array' then p_geo -> 'cities' else '[]' end)
                    with ordinality c(v, ord)
              where c.ord <= 3) x),
    (select string_agg(r.v ->> 'name', ', ' order by r.ord)
       from jsonb_array_elements(case when jsonb_typeof(p_geo -> 'regions') = 'array' then p_geo -> 'regions' else '[]' end)
            with ordinality r(v, ord)
      where r.ord <= 3),
    (select string_agg(p.v #>> '{}', ', ' order by p.ord)
       from jsonb_array_elements(case when jsonb_typeof(p_geo -> 'countries') = 'array' then p_geo -> 'countries' else '[]' end)
            with ordinality p(v, ord)
      where p.ord <= 3)), 200)
$$;

create or replace function app.meta_anuncio_situacao(p_status text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when p_status in ('ACTIVE', 'WITH_ISSUES') then 'ativo'
           when p_status in ('PENDING_REVIEW', 'IN_PROCESS', 'PREAPPROVED', 'PENDING_BILLING_INFO') then 'em_analise'
           when p_status in ('PAUSED', 'ADSET_PAUSED', 'CAMPAIGN_PAUSED') then 'pausado'
           else 'desativado' end
$$;

-- Guarda uma página de anúncios da conta. O nome, os imóveis e a escolha da equipe
-- nunca são trocados; o código do imóvel no nome da campanha preenche o que está vazio.
create or replace function app.meta_anuncios_guardar(p_anuncios jsonb, out lidos integer, out novos integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a       jsonb;
  v_c       jsonb;
  v_sit     text;
  v_existia boolean;
  v_codigos text[];
begin
  lidos := 0;
  novos := 0;
  for v_a in select x from jsonb_array_elements(case when jsonb_typeof(p_anuncios) = 'array' then p_anuncios else '[]'::jsonb end) x loop
    continue when coalesce(v_a ->> 'id', '') !~ '^[0-9]{5,30}$';
    v_sit := app.meta_anuncio_situacao(v_a ->> 'effective_status');
    v_existia := exists (select 1 from public.anuncios_da_meta d where d.anuncio_id = v_a ->> 'id');
    -- Anúncio apagado que nunca passou pelo CRM não interessa.
    continue when not v_existia and v_a ->> 'effective_status' in ('DELETED', 'ARCHIVED');
    v_c := coalesce(v_a -> 'creative', '{}'::jsonb);
    select array_agg(distinct i ->> 'codigo') into v_codigos
      from jsonb_array_elements(app.ia_atendente_imoveis()) i
     where char_length(i ->> 'codigo') >= 4
       and upper(coalesce(v_a -> 'campaign' ->> 'name', '') || ' ' || coalesce(v_a ->> 'name', ''))
           ~ ('(^|[^A-Z0-9_])' || regexp_replace(upper(i ->> 'codigo'), '[^A-Z0-9_ ]', '.', 'g') || '([^A-Z0-9_]|$)');

    insert into public.anuncios_da_meta as d
           (anuncio_id, titulo, corpo, tipo, video, campanha, conjunto, regiao, na_meta, foto_url, imoveis, lido_da_meta_em)
    values (v_a ->> 'id',
            left(nullif(btrim(coalesce(v_c ->> 'title', v_c #>> '{object_story_spec,video_data,title}',
                                       v_c #>> '{object_story_spec,link_data,name}')), ''), 300),
            left(nullif(btrim(coalesce(v_c ->> 'body', v_c #>> '{object_story_spec,video_data,message}',
                                       v_c #>> '{object_story_spec,link_data,message}')), ''), 2000),
            'ad',
            substring(coalesce(v_c ->> 'video_id', v_c #>> '{object_story_spec,video_data,video_id}') from '^[0-9]{1,30}$'),
            left(coalesce(nullif(btrim(v_a -> 'campaign' ->> 'name'), ''), nullif(btrim(v_a ->> 'name'), '')), 300),
            left(nullif(btrim(v_a -> 'adset' ->> 'name'), ''), 300),
            app.meta_anuncio_regiao(v_a #> '{adset,targeting,geo_locations}'),
            v_sit,
            (select x.foto from (select coalesce(v_c #>> '{object_story_spec,video_data,image_url}', v_c ->> 'image_url',
                                                 v_c #>> '{object_story_spec,link_data,picture}', v_c ->> 'thumbnail_url') as foto) x
              where x.foto ~ '^https://[^[:space:]]+$' and char_length(x.foto) <= 2000),
            coalesce(v_codigos[1:10], '{}'::text[]),
            now())
    on conflict (anuncio_id) do update
       set titulo   = coalesce(excluded.titulo, d.titulo),
           corpo    = coalesce(excluded.corpo, d.corpo),
           tipo     = coalesce(d.tipo, excluded.tipo),
           video    = coalesce(excluded.video, d.video),
           campanha = excluded.campanha,
           conjunto = excluded.conjunto,
           regiao   = excluded.regiao,
           na_meta  = excluded.na_meta,
           foto_url = coalesce(excluded.foto_url, d.foto_url),
           imoveis  = case when cardinality(d.imoveis) = 0 then excluded.imoveis else d.imoveis end,
           lido_da_meta_em = excluded.lido_da_meta_em;
    lidos := lidos + 1;
    if not v_existia then
      novos := novos + 1;
    end if;
  end loop;
end $$;

-- A resposta da Meta chegou? Guarda a página e pede a próxima, se houver.
create or replace function app.meta_anuncios_receber(p_leitura bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_l     app.meta_anuncios_leituras;
  v_r     record;
  v_corpo jsonb;
  v_n     record;
  v_depois text;
begin
  select * into v_l from app.meta_anuncios_leituras where id = p_leitura and situacao = 'esperando' for update skip locked;
  if not found then
    return;
  end if;
  select r.id, r.status_code, r.content, r.error_msg, r.timed_out into v_r from net._http_response r where r.id = v_l.pedido_id;
  if v_r.id is null then
    if v_l.pedida_em < now() - interval '3 minutes' then
      update app.meta_anuncios_leituras
         set situacao = 'erro', erro = 'A Meta não respondeu.', respondida_em = now() where id = p_leitura;
    end if;
    return;
  end if;
  begin
    v_corpo := v_r.content::jsonb;
  exception when others then
    v_corpo := null;
  end;
  if v_r.status_code is distinct from 200 or jsonb_typeof(v_corpo -> 'data') is distinct from 'array' then
    update app.meta_anuncios_leituras
       set situacao = 'erro', respondida_em = now(),
           erro = left(case when (v_corpo #>> '{error,code}') = '190' then 'A chave da Meta venceu ou foi trocada.'
                            when (v_corpo #>> '{error,code}') in ('10', '200') then 'A chave da Meta não tem permissão para ler esta conta de anúncios.'
                            when coalesce(v_r.timed_out, false) then 'A Meta demorou demais para responder.'
                            else coalesce('A Meta respondeu: ' || (v_corpo #>> '{error,message}'), 'A Meta não respondeu direito.') end, 500)
     where id = p_leitura;
    return;
  end if;
  select g.lidos, g.novos into v_n from app.meta_anuncios_guardar(v_corpo -> 'data') g;
  v_depois := case when v_corpo #>> '{paging,next}' is not null then nullif(v_corpo #>> '{paging,cursors,after}', '') end;
  update app.meta_anuncios_leituras
     set lidos = lidos + v_n.lidos, novos = novos + v_n.novos, pagina = pagina + 1,
         situacao = case when v_depois is null or pagina >= 20 then 'feita' else 'esperando' end,
         pedida_em = now(),
         respondida_em = now()
   where id = p_leitura;
  if v_depois is not null and v_l.pagina < 20 then
    perform app.meta_anuncios_pedir_pagina(p_leitura, v_depois);
  end if;
end $$;

-- Pede a leitura (ou devolve a que está em andamento ou acabou de ser feita).
create or replace function app.meta_anuncios_ler(p_por uuid, p_validade interval)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not app.meta_anuncios_ligado() then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('meta_anuncios_ler'));
  select l.id into v_id from app.meta_anuncios_leituras l
   where l.situacao = 'esperando' or (l.situacao = 'feita' and l.respondida_em > now() - p_validade)
   order by l.id desc limit 1;
  if v_id is not null then
    return v_id;
  end if;
  insert into app.meta_anuncios_leituras (por) values (p_por) returning id into v_id;
  perform app.meta_anuncios_pedir_pagina(v_id, null);
  delete from app.meta_anuncios_leituras l where l.pedida_em < now() - interval '30 days';
  return v_id;
end $$;

create or replace function app.meta_anuncios_rodar()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  for v_id in select l.id from app.meta_anuncios_leituras l where l.situacao = 'esperando' loop
    perform app.meta_anuncios_receber(v_id);
  end loop;
  perform app.meta_anuncios_ler(null, interval '55 minutes');
end $$;

revoke all on function app.meta_anuncios_ligado() from public, anon, authenticated;
revoke all on function app.meta_anuncios_pedir_pagina(bigint, text) from public, anon, authenticated;
revoke all on function app.meta_anuncio_regiao(jsonb) from public, anon, authenticated;
revoke all on function app.meta_anuncio_situacao(text) from public, anon, authenticated;
revoke all on function app.meta_anuncios_guardar(jsonb) from public, anon, authenticated;
revoke all on function app.meta_anuncios_receber(bigint) from public, anon, authenticated;
revoke all on function app.meta_anuncios_ler(uuid, interval) from public, anon, authenticated;
revoke all on function app.meta_anuncios_rodar() from public, anon, authenticated;

-- O botão "Ver todos os anúncios": pede a leitura agora. A tela pergunta o resultado
-- por `anuncios_da_meta_conferencia`.
create or replace function public.anuncios_da_meta_conferir()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  perform app.relatorio_imova_porteira();
  if not app.meta_anuncios_ligado() then
    return jsonb_build_object('situacao', 'sem_chave', 'id', null);
  end if;
  v_id := app.meta_anuncios_ler(auth.uid(), interval '1 minute');
  return public.anuncios_da_meta_conferencia(v_id);
end $$;
revoke all on function public.anuncios_da_meta_conferir() from public, anon;
grant execute on function public.anuncios_da_meta_conferir() to authenticated;
comment on function public.anuncios_da_meta_conferir() is
  'O botão "Ver todos os anúncios" (Imova, 24/12/2026): lê a lista de anúncios da conta da Meta agora. Sem a chave (ads_read) devolve "sem_chave". Só lê a Meta; não gasta nada.';

create or replace function public.anuncios_da_meta_conferencia(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.relatorio_imova_porteira();
  perform app.meta_anuncios_receber(p_id);
  return coalesce((
    select jsonb_build_object('id', l.id, 'situacao', l.situacao, 'lidos', l.lidos, 'novos', l.novos, 'erro', l.erro)
      from app.meta_anuncios_leituras l where l.id = p_id),
    jsonb_build_object('id', p_id, 'situacao', 'erro', 'lidos', 0, 'novos', 0, 'erro', 'Essa conferência não existe mais.'));
end $$;
revoke all on function public.anuncios_da_meta_conferencia(bigint) from public, anon;
grant execute on function public.anuncios_da_meta_conferencia(bigint) to authenticated;
comment on function public.anuncios_da_meta_conferencia(bigint) is
  'Em que pé está a leitura da conta da Meta pedida por anuncios_da_meta_conferir (24/12/2026): esperando, feita ou erro, com quantos leu e quantos eram novos.';
  $ddl$;

  execute $ddl$
-- =====================================================================
-- 9. O anúncio parado
-- =====================================================================
create or replace function app.anuncios_da_meta_parados(p_agora timestamptz default now())
returns table (grupo text, publico text, anuncios text[], ultima_em timestamptz, prazo interval, sem_ninguem boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with
  -- Só o que está nesta aba e no ar (sem a leitura da Meta, vale como no ar).
  ads as (
    select e.* from app.anuncios_da_meta_em_grupo e where e.na_aba and e.na_meta = 'ativo'
  ),
  um as (
    select a.anuncio_id, a.grupo, a.publico, a.parada_vista_ate,
           max(p.primeira_em) as ultima, coalesce(max(p.primeira_em), a.cadastrado_em) as desde
      from ads a
      left join public.anuncio_da_meta_pessoas p
        on p.anuncio_id = a.anuncio_id and p.conversation_id is distinct from app.ia_conversa_de_treino()
     group by a.anuncio_id, a.grupo, a.publico, a.parada_vista_ate, a.cadastrado_em
  ),
  gr as (
    select u.grupo, array_agg(u.anuncio_id order by u.anuncio_id) as anuncios, count(*) as n,
           max(u.desde) as desde, bool_and(u.ultima is null) as sem_ninguem,
           bool_and(coalesce(u.parada_vista_ate, '-infinity') >= (select max(x.desde) from um x where x.grupo = u.grupo)) as visto,
           max(u.publico) as publico
      from um u group by u.grupo
  ),
  campanha as (
    select g.*, case when g.n >= 2 then interval '2 days' else interval '5 days' end as prazo from gr g
  )
  select c.grupo, null::text, c.anuncios, c.desde, c.prazo, c.sem_ninguem
    from campanha c
   where c.desde < p_agora - c.prazo and not c.visto
  union all
  -- Um anúncio só parado, com a campanha ainda trazendo gente.
  select u.grupo, u.publico, array[u.anuncio_id], u.desde, interval '5 days', u.ultima is null
    from um u join campanha c on c.grupo = u.grupo
   where c.n >= 2 and c.desde >= p_agora - c.prazo
     and u.desde < p_agora - interval '5 days'
     and coalesce(u.parada_vista_ate, '-infinity') < u.desde
$$;
revoke all on function app.anuncios_da_meta_parados(timestamptz) from public, anon, authenticated;
comment on function app.anuncios_da_meta_parados(timestamptz) is
  'Os anúncios da Meta desta aba que pararam de trazer gente (Imova, 24/12/2026): a campanha inteira há 2 dias (com 2 anúncios ou mais), ou um anúncio só há 5 dias. Pausado na Meta e "Já vi" não contam.';

create or replace function app.anuncios_da_meta_parados_avisar(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v   record;
  v_n integer := 0;
  v_x integer;
  v_dias integer;
begin
  for v in select * from app.anuncios_da_meta_parados(p_agora) loop
    -- Parada antiga (de antes de a tela existir) não vira aviso no celular.
    continue when v.ultima_em < p_agora - v.prazo - interval '7 days';
    v_dias := greatest(floor(extract(epoch from p_agora - v.ultima_em) / 86400)::int, 1);
    insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, criado_em)
    select t.id, 'anuncio_parado',
           'anuncio_parado:' || md5(array_to_string(v.anuncios, ',')) || ':'
             || extract(epoch from v.ultima_em)::bigint || ':' || t.id,
           left(case when v.sem_ninguem
                     then 'O anúncio "' || left(v.grupo, 70) || '"' || coalesce(' (público ' || left(v.publico, 30) || ')', '')
                          || ' ainda não trouxe ninguém em ' || v_dias || case when v_dias = 1 then ' dia' else ' dias' end
                          || '. Vale conferir no Gerenciador da Meta.'
                     else 'Ninguém chega ' || case when cardinality(v.anuncios) > 1 then 'pelos anúncios "' else 'pelo anúncio "' end
                          || left(v.grupo, 70) || '"' || coalesce(' (público ' || left(v.publico, 30) || ')', '')
                          || ' há ' || v_dias || case when v_dias = 1 then ' dia' else ' dias' end
                          || '. A última pessoa foi em ' || to_char(v.ultima_em at time zone 'America/Fortaleza', 'DD/MM')
                          || ', às ' || to_char(v.ultima_em at time zone 'America/Fortaleza', 'HH24"h"MI') || '.' end, 240),
           '/anuncios-da-meta', p_agora
      from public.team_directory t
     where t.is_active and t.role in ('admin', 'gestor')
    on conflict (chave) do nothing;
    get diagnostics v_x = row_count;
    v_n := v_n + v_x;
  end loop;
  return v_n;
end $$;
revoke all on function app.anuncios_da_meta_parados_avisar(timestamptz) from public, anon, authenticated;
comment on function app.anuncios_da_meta_parados_avisar(timestamptz) is
  'O aviso no celular de anúncio da Meta parado (Imova, 24/12/2026): para admin e gestor, uma vez por parada, das 8h às 18h (cron anuncio_parado). Quem desligou o tipo "anuncio_parado" não recebe. Nada vai para cliente.';
  $ddl$;

  -- O tipo novo de aviso, por cima do que já existe (sem reescrever a lista dos outros).
  v_def := (select pg_get_constraintdef(c.oid) from pg_constraint c
             where c.conname = 'push_fila_tipo_check' and c.conrelid = 'app.push_fila'::regclass);
  if v_def is null then
    raise exception 'push_fila_tipo_check não existe: confira os avisos no celular antes';
  end if;
  if strpos(v_def, '''anuncio_parado''') = 0 then
    v_def := regexp_replace(v_def, '\]\)(\)*)$', ', ''anuncio_parado''::text])\1');
    if strpos(v_def, '''anuncio_parado''') = 0 then
      raise exception 'Não consegui acrescentar o tipo de aviso anuncio_parado';
    end if;
    execute 'alter table app.push_fila drop constraint push_fila_tipo_check';
    execute 'alter table app.push_fila add constraint push_fila_tipo_check ' || v_def;
  end if;

  v_def := pg_get_functiondef('app.avisos_catalogo()'::regprocedure);
  if strpos(v_def, '''anuncio_parado''') = 0 then
    v_def := regexp_replace(v_def, '\)\n    \) as v \(tipo, nome, descricao, ordem, empresa\)',
      E'),\n      (''anuncio_parado'', ''Anúncio da Meta parado'', ''Para admin e gestor: quando um anúncio da aba Anúncios da Meta para de trazer gente (2 dias na campanha inteira, 5 dias num anúncio só). Uma vez por parada.'', 21, ''imova'')\n    ) as v (tipo, nome, descricao, ordem, empresa)');
    if strpos(v_def, '''anuncio_parado''') = 0 then
      raise exception 'Não consegui acrescentar o aviso de anúncio parado ao catálogo';
    end if;
    execute v_def;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    -- Sem a chave da Meta, o primeiro não faz nada.
    perform cron.schedule('meta_anuncios', '*/5 * * * *', $cron$select app.meta_anuncios_rodar()$cron$);
    perform cron.schedule('anuncio_parado', '10 11-21 * * *', $cron$select app.anuncios_da_meta_parados_avisar()$cron$);
  end if;
end
$imova$;
