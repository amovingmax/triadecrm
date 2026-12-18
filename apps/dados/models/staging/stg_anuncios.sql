-- Prata: os anúncios de terceiros da última extração, com tipos certos.
-- Fica com um por grupo de repetidos (representante) e tira os da própria Imova.
with ultima as (
    select * from {{ source('bronze', 'mercado_anuncios') }}
    where extraido = (select max(extraido) from {{ source('bronze', 'mercado_anuncios') }})
)
select
    id                                  as anuncio_id,
    fonte,
    modo,
    tipo,
    coalesce(sub, tipo)                 as sub,
    preco,
    area_ref,
    m2                                  as preco_m2,
    quartos,
    regiao_id,
    bairro,
    cidade,
    estado,
    primeira_vez_visto::timestamptz     as primeira_vez_visto,
    ultima_vez_visto::timestamptz       as ultima_vez_visto,
    saiu_do_ar_em::timestamptz          as saiu_do_ar_em,
    primeira_coleta_id,
    ultima_coleta_id,
    coalesce(consulta_completa, false)  as busca_completa,
    extraido                            as extraido_em
from ultima
where representante
  and not coalesce(nosso_imovel, false)
  and estado <> 'fora'
  and preco > 0
