-- Ouro: quem baixou o preço desde que foi visto, por região e tipo.
select
    modo,
    sub,
    regiao,
    count(*)                                                    as anuncios,
    count(*) filter (where quedas_preco > 0)                    as baixaram,
    round(count(*) filter (where quedas_preco > 0) / count(*), 3) as pct_baixaram,
    round(median(variacao_preco) filter (where quedas_preco > 0), 3) as queda_mediana,
    count(*) < 30                                               as amostra_pequena
from {{ ref('fato_anuncio') }}
group by all
