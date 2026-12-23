-- Ouro: o preço de cada anúncio perto dos parecidos, e o que o próprio anúncio tem de estranho.
--
-- Parecido = no ar, mesma região, mesmo tipo, mesma venda ou aluguel e tamanho próximo (de 20% menor
-- a 25% maior). Sem o tamanho a conta engana: terreno grande tem o m² mais barato, e uma lista de
-- "abaixo dos parecidos" virava uma lista de terrenos de 4.000 m². Com menos de `parecidos_minimo` (5)
-- não há comparação: um ou dois anúncios não dizem quanto custa o m² de um lugar.
--
-- Até 23/12/2026 a comparação usava a mediana do CRM (mercado_celulas), que só conta as buscas lidas
-- inteiras: em Parque das Nações eram 7 terrenos, com 30 no ar, e o preço "dos parecidos" saía pela metade.
--
-- Não servem de parecido: anúncio repetido, preço absurdo, preço "a partir de", leilão, vários imóveis
-- num anúncio só, imóvel de outra cidade e "terreno" que já tem casa ou pousada em cima.
with anuncios as (
    select
        a.*,
        a.saiu_do_ar_em is null and a.estado = 'ok'         as no_ar,
        lower(strip_accents(coalesce(l.titulo, '')))        as titulo,
        -- "Praia da Pipa", "Praia de Pipa" e "Pipa" são o mesmo lugar
        regexp_replace(lower(strip_accents(a.bairro)), '^praia d[aeo] ', '') as lugar
    from {{ ref('stg_anuncios') }} a
    left join {{ ref('stg_links') }} l on l.id = a.anuncio_id
),
-- O preço por m² do meio da região, com todos os tamanhos: só para achar o absurdo.
da_regiao as (
    select regiao_id, modo, sub, median(preco_m2) as m2_do_meio
    from anuncios
    where no_ar
    group by all
),
lidos as (
    select
        a.*,
        coalesce(a.preco_m2 < 0.2 * r.m2_do_meio or a.preco_m2 > 5 * r.m2_do_meio, false) as absurdo,
        no_ar and row_number() over (
            partition by a.regiao_id, a.modo, a.sub, a.preco, a.area_ref, a.no_ar
            order by a.primeira_vez_visto, a.anuncio_id) > 1                       as repetido,
        regexp_matches(titulo, '\ba partir (d|r\$)|\bna planta\b|\blancamento\b')  as so_o_minimo,
        regexp_matches(titulo, '\bvenda direta\b|\bleilao\b')                      as leilao,
        regexp_matches(titulo, '\b(lotes|terrenos|kit ?nets?|chales)\b|\b([2-9]|\d\d|duas|dois|tres|quatro|cinco|seis) (casas|apartamentos|residencias|flats|salas|lojas)\b')
                                                                                   as varios,
        regexp_matches(titulo, '(\bem |[,/-] ?)(macaiba|sao goncalo do amarante|ceara-mirim|goianinha|joao pessoa|sao jose de mipibu|monte alegre|kissimmee|florida)\b')
                                                                                   as outra_cidade,
        a.sub in ('terreno', 'terreno_condominio', 'gleba')
            and regexp_matches(titulo, '\b(pousada|casa|chale|kit ?nets?|edificacao|galpao|dormitorios?|suites?)\b')
                                                                                   as construido,
        no_ar and a.ultima_vez_visto::date < max(a.ultima_vez_visto::date) over (partition by a.fonte)
                                                                                   as sumiu,
        -- as medidas e os preços escritos no título, como números
        list_filter(list_transform(
            regexp_extract_all(titulo, '(?:^|[^\d.,/])(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?\s*(?:m²|m2)', 1),
            t -> try_cast(replace(t, '.', '') as double)), t -> t >= 10)           as areas_do_titulo,
        list_filter(list_transform(
            regexp_extract_all(titulo, 'r\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d\d)?\s*(?:mil\b)?', 0),
            t -> try_cast(regexp_replace(regexp_replace(t, ',\d\d', ''), '\D', '', 'g') as double)
                 * case when t like '%mil' then 1000 else 1 end),
            t -> t between a.preco * 0.2 and a.preco * 5)                          as precos_do_titulo
    from anuncios a
    left join da_regiao r using (regiao_id, modo, sub)
),
servem as (
    select * from lidos
    where no_ar and preco_m2 > 0
      and not (absurdo or repetido or so_o_minimo or leilao or varios or outra_cidade or construido)
),
comparados as (
    select
        a.anuncio_id,
        count(*)                                     as parecidos,
        count(*) filter (where p.lugar = a.lugar)    as parecidos_no_bairro,
        median(p.preco_m2)                           as mediana_m2
    from anuncios a
    join servem p
      on p.regiao_id = a.regiao_id and p.modo = a.modo and p.sub = a.sub
     and p.area_ref between a.area_ref * 0.8 and a.area_ref * 1.25
     and p.anuncio_id <> a.anuncio_id
     and not (p.preco = a.preco and p.area_ref = a.area_ref)
    group by a.anuncio_id
)
select
    l.anuncio_id,
    coalesce(c.parecidos, 0)                         as parecidos,
    case when c.parecidos >= {{ var('parecidos_minimo', 5) }} then round(c.mediana_m2, 2) end as mediana_m2,
    l.absurdo                                        as preco_m2_suspeito,
    l.repetido,
    nullif(concat_ws('; ',
        case when l.absurdo then 'preço ou área parece erro de digitação' end,
        case when l.so_o_minimo then 'lançamento ou "a partir de": o preço é só o mínimo' end,
        case when l.leilao then 'leilão ou venda da Caixa' end,
        case when l.varios then 'fala em mais de um imóvel: o preço é de um ou de todos?' end,
        case when l.construido then 'o título fala em construção: o preço não é só do terreno' end,
        case when l.outra_cidade then 'parece ficar em outra cidade' end,
        case when len(l.areas_do_titulo) > 0
              and len(list_filter(l.areas_do_titulo, t ->
                    abs(t - l.area_ref) <= greatest(1, l.area_ref * 0.03)
                    or coalesce(abs(t - l.area_util) <= greatest(1, l.area_util * 0.03), false)
                    or coalesce(abs(t - l.area_total) <= greatest(1, l.area_total * 0.03), false))) = 0
             then 'o título diz ' || cast(cast(l.areas_do_titulo[1] as bigint) as varchar) || ' m²'
                  || case when l.sub like 'casa%' then ' (pode ser o terreno)' else '' end end,
        case when len(l.precos_do_titulo) > 0 and not l.so_o_minimo
              -- no aluguel, o título costuma somar as taxas
              and len(list_filter(l.precos_do_titulo, t ->
                    abs(t - l.preco) <= l.preco * case when l.modo = 'aluguel' then 0.15 else 0.02 end)) = 0
             then 'o título diz R$ ' || replace(format('{:,}', cast(l.precos_do_titulo[1] as bigint)), ',', '.') end,
        case when l.sumiu then 'não apareceu na última leitura: confirme se ainda está no site' end,
        case when l.repetido then 'repetido: o mesmo imóvel já está na lista' end,
        case when c.parecidos >= {{ var('parecidos_minimo', 5) }} and c.parecidos_no_bairro < 3
             then 'os parecidos são quase todos de outros bairros' end
    ), '')                                           as avisos
from lidos l
left join comparados c using (anuncio_id)
