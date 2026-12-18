-- As etapas dos funis. Etapa aposentada fica, pela história, marcada em `aposentada`.
select
  etapa_id, funil_id, funil_slug, funil_nome, etapa_slug, etapa_nome, posicao,
  temperatura, ganho, perda, entrada, final, sla_horas,
  aposentada_em is not null as aposentada
from {{ ref('stg_etapas') }}
