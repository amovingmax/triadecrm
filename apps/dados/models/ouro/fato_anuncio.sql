-- Ouro: um anúncio por linha, pronto para análise.
-- "faixa_preco" compara o m² dele com a mediana dos parecidos, e "avisos" diz o que conferir antes de
-- confiar: as duas contas estão em ouro.comparacao_dos_anuncios.
-- "preco_m2_suspeito": o m² é menos de 1/5 ou mais de 5 vezes o do meio da região. É erro de
-- digitação no portal (apartamento à venda por R$ 270, área de 2 m²). O anúncio continua (conta no
-- giro), mas sai da comparação de preço ('sem comparação') e das contas de m² do painel.
-- "situacao" e "no_ar" seguem a regra do CRM: no ar é quem apareceu nos últimos 8 dias. "vencido" é
-- quem sumiu há mais tempo sem saída confirmada, porque a busca dele não lê o site inteiro. Até
-- 22/12/2026 ele contava como no ar (833 anúncios a mais no painel).
with precos as (
    select
        anuncio_id,
        count(*) - 1                                        as mudancas_preco,
        count(*) filter (where preco < preco_anterior)      as quedas_preco,
        arg_min(preco, ordem)                               as preco_inicial
    from {{ ref('stg_precos') }}
    group by anuncio_id
),
primeira_coleta as (
    select min(dia_coleta) as dia from {{ ref('stg_coletas') }}
)
select
    a.anuncio_id,
    a.fonte,
    a.modo,
    a.tipo,
    a.sub,
    a.regiao_id,
    r.regiao,
    r.cidade,
    a.bairro,
    a.preco,
    a.area_ref,
    a.preco_m2,
    c.mediana_m2,
    round(a.preco_m2 / nullif(c.mediana_m2, 0), 3)          as razao_mediana,
    c.parecidos,
    c.preco_m2_suspeito,
    c.repetido,
    c.avisos,
    case
        when c.mediana_m2 is null or a.preco_m2 is null then 'sem comparação'
        when c.preco_m2_suspeito then 'sem comparação'
        when a.preco_m2 < 0.9 * c.mediana_m2 then 'abaixo dos parecidos'
        when a.preco_m2 > 1.1 * c.mediana_m2 then 'acima dos parecidos'
        else 'na média'
    end                                                     as faixa_preco,
    a.primeira_vez_visto,
    a.ultima_vez_visto,
    a.saiu_do_ar_em,
    a.saiu_do_ar_em is not null                             as saiu,
    case
        when a.saiu_do_ar_em is not null then 'saiu'
        when a.estado = 'ok' then 'no ar'
        else 'vencido'
    end                                                     as situacao,
    a.saiu_do_ar_em is null and a.estado = 'ok'             as no_ar,
    a.busca_completa,
    a.primeira_vez_visto::date <= (select dia from primeira_coleta) + 3
                                                            as ja_estava_no_ar,
    date_diff('day', a.primeira_vez_visto, coalesce(a.saiu_do_ar_em, a.ultima_vez_visto))
                                                            as dias_observado,
    coalesce(p.mudancas_preco, 0)                           as mudancas_preco,
    coalesce(p.quedas_preco, 0)                             as quedas_preco,
    p.preco_inicial,
    round(a.preco::double / nullif(p.preco_inicial, 0) - 1, 4) as variacao_preco,
    l.titulo,
    l.url                                                   as link
from {{ ref('stg_anuncios') }} a
left join {{ ref('stg_regioes') }} r using (regiao_id)
join {{ ref('comparacao_dos_anuncios') }} c using (anuncio_id)
left join precos p using (anuncio_id)
left join {{ ref('stg_links') }} l on l.id = a.anuncio_id
