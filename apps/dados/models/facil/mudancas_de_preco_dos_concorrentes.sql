-- Só os preços que mudaram: o primeiro preço de cada anúncio não é mudança e fica fora.
select
  cast(timezone('America/Fortaleza', p.visto_em) as date) as dia_da_mudanca,
  a.venda_ou_aluguel,
  a.tipo_do_imovel,
  a.regiao,
  a.cidade,
  p.preco_anterior as preco_antes,
  p.preco as preco_depois,
  p.preco - p.preco_anterior as diferenca_em_reais,
  round(100.0 * (p.preco - p.preco_anterior) / p.preco_anterior, 1) as porcentagem_que_o_preco_mudou,
  p.preco < p.preco_anterior as baixou_o_preco,
  a.link_do_anuncio,
  a.site,
  p.visto_em as vimos_a_mudanca_em,
  p.preco_id as codigo_da_mudanca,
  a.codigo_do_anuncio
from {{ ref('stg_precos') }} p
join {{ ref('anuncios_dos_concorrentes') }} a on a.codigo_do_anuncio = p.anuncio_id
where p.preco <> p.preco_anterior
