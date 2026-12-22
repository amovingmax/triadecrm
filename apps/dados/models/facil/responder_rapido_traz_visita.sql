-- Responder rápido traz visita: a ouro.tempo_de_resposta_x_visita com nomes fáceis.
select
  faixa_resposta as faixa_de_espera,
  ordem as ordem_na_lista,
  leads,
  leads_maduros as leads_com_prazo_completo,
  visitas_na_janela as combinaram_visita_no_prazo,
  round(100 * taxa_visita, 1) as porcentagem_que_combinou_visita,
  mediana_minutos as metade_esperou_ate_quantos_minutos,
  round(100 * pct_ia, 1) as porcentagem_respondida_pela_ia,
  round(100 * pct_no_horario, 1) as porcentagem_no_horario_comercial,
  amostra_pequena as poucos_casos_para_confiar
from {{ ref('tempo_de_resposta_x_visita') }}
