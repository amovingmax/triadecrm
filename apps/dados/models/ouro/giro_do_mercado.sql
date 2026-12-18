-- Ouro: o giro. Dos anúncios que estavam no ar no dia de referência, quantos saíram do ar
-- até a última coleta. Sair do ar NÃO é venda (pode ser vendido, alugado, retirado ou vencido);
-- é o melhor sinal de giro que a coleta pública dá.
-- Só entram anúncios de busca completa: o Cientista só marca a saída quando a busca no portal
-- veio inteira (440 das 444 saídas em 18/12); numa busca cortada, sumir não quer dizer sair.
{% set dia_ref = var('dia_referencia', '2026-11-26') %}
with coorte as (
    select *
    from {{ ref('fato_anuncio') }}
    where busca_completa
      and primeira_vez_visto::date <= date '{{ dia_ref }}'
      and (saiu_do_ar_em is null or saiu_do_ar_em::date > date '{{ dia_ref }}')
),
janela as (
    select date '{{ dia_ref }}' as de, max(dia_coleta) as ate from {{ ref('stg_coletas') }}
),
recortes as (
    select 'tipo e faixa de preço' as recorte, modo, sub, null as regiao, faixa_preco, saiu from coorte
    union all
    select 'região e tipo', modo, sub, regiao, null, saiu from coorte
    union all
    select 'tipo', modo, sub, null, null, saiu from coorte
)
select
    recorte,
    modo,
    sub,
    regiao,
    faixa_preco,
    count(*)                                    as no_ar_no_inicio,
    count(*) filter (where saiu)                as sairam,
    round(count(*) filter (where saiu) / count(*), 3) as pct_sairam,
    count(*) < 30                               as amostra_pequena,
    (select de from janela)                     as de,
    (select ate from janela)                    as ate
from recortes
group by all
