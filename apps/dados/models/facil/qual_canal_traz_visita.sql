-- Qual canal traz visita: a ouro.lead_para_visita_por_canal com nomes fáceis.
select
  canal as canal_de_chegada,
  canal_nome as nome_do_canal,
  ordem as ordem_na_lista,
  leads,
  leads_maduros as leads_com_prazo_completo,
  visitas_na_janela as combinaram_visita_no_prazo,
  round(100 * taxa_visita, 1) as porcentagem_que_combinou_visita,
  leads_com_visita as combinaram_visita_em_qualquer_prazo,
  mediana_dias_ate_visita as metade_combinou_em_ate_quantos_dias,
  amostra_pequena as poucos_casos_para_confiar
from {{ ref('lead_para_visita_por_canal') }}
