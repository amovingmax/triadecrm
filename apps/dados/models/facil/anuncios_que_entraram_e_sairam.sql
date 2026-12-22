-- Está entrando ou saindo anúncio: a ouro.oferta_por_coleta com nomes fáceis.
select
  dia_coleta as dia_da_coleta,
  regiao,
  entraram as anuncios_novos,
  sairam as sairam_do_ar
from {{ ref('oferta_por_coleta') }}
