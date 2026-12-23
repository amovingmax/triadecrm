-- Histórico das medições: a ouro.serie_das_metricas com nomes fáceis.
select
  dia_medicao as dia_da_medicao,
  {{ nome_da_medida('metrica') }} as o_que_foi_medido,
  recorte as de_qual_grupo,
  case when unidade = 'proporção' then 'porcentagem' else unidade end as como_ler_o_numero,
  case when unidade = 'proporção' then round(100 * valor, 1) else valor end as valor,
  n as quantos_casos,
  medido_em as data_e_hora_da_medicao,
  chave as codigo_da_medicao
from {{ ref('serie_das_metricas') }}
