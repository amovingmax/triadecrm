-- O que sai mais rápido do mercado: a ouro.giro_do_mercado com nomes fáceis.
select
  recorte as agrupado_por,
  modo as venda_ou_aluguel,
  sub as tipo_do_imovel,
  regiao,
  faixa_preco as preco_perto_dos_parecidos,
  no_ar_no_inicio as anuncios_acompanhados,
  sairam as sairam_do_ar,
  round(100 * pct_sairam, 1) as porcentagem_que_saiu_do_ar,
  amostra_pequena as poucos_casos_para_confiar,
  no_mercado_no_inicio as anuncios_no_mercado,
  round(100 * cobertura, 1) as porcentagem_do_mercado_acompanhada,
  regiao_principal as regiao_com_mais_anuncios,
  round(100 * pct_regiao_principal, 1) as porcentagem_da_regiao_com_mais_anuncios,
  concentrado as mais_da_metade_numa_regiao_so,
  de as contado_de,
  ate as contado_ate
from {{ ref('giro_do_mercado') }}
