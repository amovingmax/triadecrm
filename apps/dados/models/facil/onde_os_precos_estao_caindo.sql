-- Onde os concorrentes estão baixando o preço: a ouro.quedas_de_preco com nomes fáceis.
select
  modo as venda_ou_aluguel,
  sub as tipo_do_imovel,
  regiao,
  anuncios,
  baixaram as baixaram_o_preco,
  round(100 * pct_baixaram, 1) as porcentagem_que_baixou_o_preco,
  round(-100 * queda_mediana, 1) as porcentagem_de_desconto_comum,
  amostra_pequena as poucos_casos_para_confiar
from {{ ref('quedas_de_preco') }}
