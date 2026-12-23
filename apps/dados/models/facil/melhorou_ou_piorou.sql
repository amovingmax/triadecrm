-- Melhorou ou piorou: a ouro.linha_de_base com nomes fáceis.
select
  {{ nome_da_medida('metrica') }} as o_que_foi_medido,
  recorte as de_qual_grupo,
  case when unidade = 'proporção' then 'porcentagem' else unidade end as como_ler_o_numero,
  case when unidade = 'proporção' then round(100 * valor_base, 1) else valor_base end as valor_antes,
  n_base as casos_antes,
  dia_base as dia_da_primeira_medicao,
  case when unidade = 'proporção' then round(100 * valor_atual, 1) else valor_atual end as valor_agora,
  n_atual as casos_agora,
  dia_atual as dia_da_ultima_medicao,
  medicoes as quantas_vezes_medimos,
  case when unidade = 'proporção' then round(100 * diferenca, 1) else diferenca end as quanto_mudou
from {{ ref('linha_de_base') }}
