-- Prata: cada preço que um anúncio pediu, em ordem, com o preço anterior ao lado.
with ultima as (
    select * from {{ source('bronze', 'mercado_anuncio_precos') }}
    where extraido = (select max(extraido) from {{ source('bronze', 'mercado_anuncio_precos') }})
)
select
    id                          as preco_id,
    anuncio_id,
    visto_em::timestamptz       as visto_em,
    preco,
    lag(preco) over (partition by anuncio_id order by visto_em, id) as preco_anterior,
    row_number() over (partition by anuncio_id order by visto_em, id) as ordem
from ultima
