-- A linha de base: o primeiro valor medido de cada métrica, ao lado do último.
-- Só conta como base um valor com amostra (n > 0); antes disso a métrica ainda não existia.
with validas as (
  select * from {{ ref('serie_das_metricas') }} where valor is not null and n > 0
), base as (
  select metrica, recorte, unidade,
         arg_min(valor, dia_medicao) as valor_base, arg_min(n, dia_medicao) as n_base,
         min(dia_medicao) as dia_base,
         arg_max(valor, dia_medicao) as valor_atual, arg_max(n, dia_medicao) as n_atual,
         max(dia_medicao) as dia_atual,
         count(*) as medicoes
  from validas
  group by all
)
select *, valor_atual - valor_base as diferenca
from base
