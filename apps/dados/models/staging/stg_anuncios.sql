-- Prata: os anúncios de terceiros da última extração, com tipos certos.
-- Fica com um por grupo de repetidos (representante) e tira os da própria Imova.
-- `estado` é o do CRM: 'ok' (visto há 8 dias ou menos) ou 'vencido' (saiu, ou sumiu há mais tempo).
-- Os outros (absurdo, escondido, contestado pela equipe) o CRM não conta, e aqui também não.
with ultima as (
    select * from {{ source('bronze', 'mercado_anuncios') }}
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
    coalesce(consulta_completa, false)  as busca_completa
from ultima
where representante
  and not coalesce(nosso_imovel, false)
  and estado in ('ok', 'vencido')
  and preco > 0
