-- Quanto demora para fechar: a ouro.dias_ate_fechar com nomes fáceis.
select
  canal as canal_de_chegada,
  canal_nome as nome_do_canal,
  ordem as ordem_na_lista,
  leads,
  fechados as fecharam_negocio,
  round(100 * taxa_fechamento, 1) as porcentagem_que_fechou,
  p25_dias as um_quarto_fechou_em_ate_quantos_dias,
  mediana_dias as metade_fechou_em_ate_quantos_dias,
  p75_dias as tres_quartos_fecharam_em_ate_quantos_dias,
  amostra_pequena as poucos_casos_para_confiar
from {{ ref('dias_ate_fechar') }}
