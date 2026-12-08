-- =====================================================================
-- Escolher os anúncios que aparecem na aba Anúncios da Meta (08/12/2026, proposta D)
--
-- Pedido do dono (08/12/2026), depois de ver os protótipos A, B, C e D da tela
-- "Anúncios da Meta": "Gostei do D, aplica ele num localhost para ver como
-- fica". A D junta a tela de hoje, uma seção "Para decidir", uma chave "Nesta
-- aba" em cada cartão (com Desfazer), a seção "Fora desta aba" e o número
-- inteiro de cada pessoa com botão de copiar.
--
-- O que esta migração faz:
--   1. `anuncios_da_meta` ganha o que a leitura da conta da Meta (chave
--      ads_read, adiada pelo dono em 08/12/2026) vai preencher: campanha,
--      conjunto, região do público, situação na Meta (ativo, pausado,
--      desativado, rascunho) e quando foi lido. Enquanto a leitura não existe,
--      ficam nulos e a tela não os mostra.
--   2. A chave da aba (`na_aba`, e `public.anuncio_da_meta_na_aba`): o
--      anúncio aparece ou não NESTA aba, e só isso. Pedido do dono (08/12/2026):
--      "se colocarmos 'não é para o CRM' não deve ser removido do CRM em si, só
--      deve ficar fora dessa aba da Meta". Sem escolha pela aba, vale a marca
--      "é da Imova" de sempre; sem as duas, "Para decidir".
--   3. `public.relatorio_imova_anuncios_da_meta`: o anúncio desligado pela
--      chave continua na tela (em "Fora desta aba"), mesmo sem ninguém, para
--      poder voltar; os campos novos; os números "nesta aba", "pessoas" e
--      "para decidir"; a hora da última leitura da Meta.
--
-- Não muda nada fora da aba: a marca "é da Imova" (`da_imova`, dos Relatórios),
-- a etiqueta da conversa, a nota da IA, os leads e as conversas ficam como
-- estão. A chave da aba não escreve em `da_imova`.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: refazer `public.relatorio_imova_anuncios_da_meta` pela
-- migração 20261208170000; drop function public.anuncio_da_meta_na_aba(text,
-- boolean); alter table public.anuncios_da_meta drop column campanha, drop
-- column conjunto, drop column regiao, drop column na_meta, drop column
-- lido_da_meta_em, drop column na_aba, drop column na_aba_por, drop column
-- na_aba_em.
-- =====================================================================

do $pixel$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Escolher os anúncios da Meta é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;
  execute $ddl$

-- =====================================================================
-- 1. O que a leitura da conta da Meta vai preencher
-- =====================================================================
alter table public.anuncios_da_meta
  add column if not exists campanha        text,
  add column if not exists conjunto        text,
  add column if not exists regiao          text,
  add column if not exists na_meta         text,
  add column if not exists lido_da_meta_em timestamptz;
alter table public.anuncios_da_meta drop constraint if exists anuncios_da_meta_na_meta_check;
alter table public.anuncios_da_meta add constraint anuncios_da_meta_na_meta_check
  check (na_meta in ('ativo', 'pausado', 'desativado', 'rascunho'));
alter table public.anuncios_da_meta drop constraint if exists anuncios_da_meta_textos_da_meta_check;
alter table public.anuncios_da_meta add constraint anuncios_da_meta_textos_da_meta_check
  check (char_length(campanha) <= 300 and char_length(conjunto) <= 300 and char_length(regiao) <= 200);

comment on column public.anuncios_da_meta.campanha is
  'O nome da campanha no Gerenciador de Anúncios, lido da conta da Meta (nulo enquanto a leitura não existe). O código do imóvel no nome da campanha diz de qual imóvel é o anúncio.';
comment on column public.anuncios_da_meta.conjunto is
  'O nome do conjunto de anúncios no Gerenciador, lido da conta da Meta.';
comment on column public.anuncios_da_meta.regiao is
  'Onde está o público do conjunto (ex.: "Natal (RN)", "João Pessoa (PB) + 17 km"), lido da conta da Meta.';
comment on column public.anuncios_da_meta.na_meta is
  'A situação do anúncio na conta da Meta: ativo, pausado, desativado ou rascunho. Desativado e rascunho não pedem decisão na tela.';
comment on column public.anuncios_da_meta.lido_da_meta_em is
  'A última vez que a leitura da conta da Meta viu este anúncio. Nulo = o anúncio só é conhecido pelo WhatsApp (ou foi posto à mão).';

-- =====================================================================
-- 2. A chave da aba: só esta tela
-- =====================================================================
alter table public.anuncios_da_meta
  add column if not exists na_aba     boolean,
  add column if not exists na_aba_por uuid references public.profiles (id) on delete set null,
  add column if not exists na_aba_em  timestamptz;
comment on column public.anuncios_da_meta.na_aba is
  'Se o anúncio aparece na aba Anúncios da Meta (08/12/2026). Só mexe nesta aba: a conversa, o lead, a etiqueta, a IA e os Relatórios não mudam. Nulo = ninguém escolheu pela aba, e vale a marca "é da Imova" (da_imova); sem as duas, o anúncio fica em "Para decidir".';
comment on column public.anuncios_da_meta.na_aba_por is
  'Quem ligou ou desligou a chave da aba.';
comment on column public.anuncios_da_meta.na_aba_em is
  'Quando a chave da aba foi ligada ou desligada.';

create or replace function public.anuncio_da_meta_na_aba(p_anuncio_id text, p_na_aba boolean)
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
    raise exception 'Só admin e gestor escolhem o que aparece nesta aba' using errcode = '42501';
  end if;
  if p_anuncio_id is null or p_anuncio_id !~ '^[0-9A-Za-z_-]{1,64}$' then
    raise exception 'Anúncio inválido' using errcode = '22023';
  end if;
  -- Nulo é o "Desfazer" de quem escolheu um anúncio de "Para decidir".
  update public.anuncios_da_meta
     set na_aba     = p_na_aba,
         na_aba_por = case when p_na_aba is null then null else auth.uid() end,
         na_aba_em  = case when p_na_aba is null then null else now() end
   where anuncio_id = p_anuncio_id;
  if not found then
    raise exception 'Anúncio não encontrado' using errcode = '22023';
  end if;
end $$;
comment on function public.anuncio_da_meta_na_aba(text, boolean) is
  'Admin e gestor escolhem se um anúncio aparece na aba Anúncios da Meta (08/12/2026); nulo devolve para "Para decidir". Não mexe em mais nada do CRM: a marca "é da Imova" (anuncio_da_meta_marcar), a etiqueta e a IA continuam como estão.';
revoke all on function public.anuncio_da_meta_na_aba(text, boolean) from public, anon;
grant execute on function public.anuncio_da_meta_na_aba(text, boolean) to authenticated;

-- =====================================================================
-- 3. A tela: o que está fora também fica, os campos da Meta e os números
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
           d.campanha, d.conjunto, d.regiao, d.na_meta, d.lido_da_meta_em,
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
             'responsavel',     pes.responsavel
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
                      'campanha',    anu.campanha,
                      'conjunto',    anu.conjunto,
                      'regiao',      anu.regiao,
                      'na_meta',     anu.na_meta,
                      'lido_da_meta_em', anu.lido_da_meta_em,
                      'na_aba',      anu.na_aba,
                      'na_aba_em',   anu.na_aba_em,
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
  'A tela "Anúncios da Meta" (07/12/2026; nome, imóveis, quem veio pelo vídeo e o anúncio posto à mão desde 08/12/2026; a chave "Nesta aba" desde 08/12/2026, que só mexe nesta tela): cada anúncio da Meta que trouxe gente, que alguém já escolheu (nesta aba ou fora dela) ou que a leitura da conta trouxe, com nome, número inteiro, chegada, temperatura, situação e quem atende de cada pessoa. Todos desde o começo. Admin, gestor e SDR.';

  $ddl$;
end $pixel$;
