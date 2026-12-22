-- Ouro: o giro. Dos anúncios que estavam no ar 21 dias antes da última coleta, quantos saíram de lá
-- para cá. Sair do ar NÃO é venda (pode ser vendido, alugado, retirado ou vencido); é o melhor sinal
-- de giro que a coleta pública dá.
--
-- A janela tem sempre `janela_giro_dias` dias (21 = 6 coletas) e anda junto com a coleta. Até
-- 22/12/2026 ela começava sempre em 26/11 e crescia a cada coleta: o giro subia sozinho.
--
-- Só entra o que dá para medir:
-- 1. anúncio de busca completa: o Cientista só marca a saída quando a busca no portal veio inteira;
-- 2. e de um grupo de busca (site, região, tipo, venda ou aluguel) em que a maior parte do que está no
--    ar é de busca completa. Quando a busca de um grupo deixa de vir inteira, quem ficou no ar perde
--    a marca e quem já saiu não: sobravam só as saídas (casa para alugar em Ponta Negra: 86%).
-- Por isso o giro não fala do mercado inteiro: `cobertura` diz quanto dele foi medido, e
-- `regiao_principal`, de onde vem a maior parte (em apartamento à venda, Lagoa Nova).
--
-- A variável `giro_ate` (AAAA-MM-DD) refaz a conta como ela era nesse dia.
{% set janela = var('janela_giro_dias', 21) %}
with janela as (
    select ate - {{ janela }} as de, ate
    from (
        select max(dia_coleta) as ate
        from {{ ref('stg_coletas') }}
        {%- if var('giro_ate', none) %}
        where dia_coleta <= date '{{ var('giro_ate') }}'
        {%- endif %}
    )
),
grupos_de_busca as (
    select
        fonte, regiao_id, modo, tipo,
        count(*) filter (where no_ar and busca_completa)
            >= count(*) filter (where no_ar and not busca_completa) as medivel
    from {{ ref('fato_anuncio') }}
    group by all
),
-- Quem estava no ar no dia `de`: já tinha sido visto, ainda não tinha saído nem vencido (8 dias sem
-- aparecer). Medido ou não: os não medidos servem para a cobertura.
coorte as (
    select
        a.modo, a.sub, a.regiao, a.faixa_preco,
        a.busca_completa and g.medivel as medido,
        a.saiu and a.saiu_do_ar_em::date <= j.ate as saiu_na_janela
    from {{ ref('fato_anuncio') }} a
    join grupos_de_busca g using (fonte, regiao_id, modo, tipo)
    cross join janela j
    where a.primeira_vez_visto::date <= j.de
      and case
              when a.saiu then a.saiu_do_ar_em::date > j.de
              else a.ultima_vez_visto::date + 8 >= j.de
          end
),
recortes as (
    select 'tipo' as recorte, modo, sub, null as regiao, null as faixa_preco,
           regiao as onde, medido, saiu_na_janela from coorte
    union all
    select 'região e tipo', modo, sub, regiao, null, regiao, medido, saiu_na_janela from coorte
    union all
    select 'tipo e faixa de preço', modo, sub, null, faixa_preco, regiao, medido, saiu_na_janela from coorte
),
por_regiao as (
    select
        recorte, modo, sub, regiao, faixa_preco, onde,
        count(*)                                          as anuncios,
        count(*) filter (where medido)                    as medidos,
        count(*) filter (where medido and saiu_na_janela) as sairam
    from recortes
    group by all
),
grupos as (
    select
        recorte, modo, sub, regiao, faixa_preco,
        sum(anuncios)::bigint                    as anuncios,
        sum(medidos)::bigint                     as medidos,
        sum(sairam)::bigint                      as sairam,
        -- no empate, a primeira em ordem alfabética: o mesmo resultado em toda rodada
        first(onde order by medidos desc, onde)  as regiao_principal,
        max(medidos)                             as medidos_na_principal
    from por_regiao
    group by all
    having sum(medidos) > 0
)
select
    recorte,
    modo,
    sub,
    regiao,
    faixa_preco,
    medidos                                      as no_ar_no_inicio,
    sairam,
    round(sairam / medidos, 3)                   as pct_sairam,
    medidos < 30                                 as amostra_pequena,
    anuncios                                     as no_mercado_no_inicio,
    round(medidos / anuncios, 3)                 as cobertura,
    regiao_principal,
    round(medidos_na_principal / medidos, 3)     as pct_regiao_principal,
    recorte <> 'região e tipo' and medidos_na_principal > 0.5 * medidos as concentrado,
    (select de from janela)                      as de,
    (select ate from janela)                     as ate
from grupos
