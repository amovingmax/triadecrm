-- A extração incremental confia nas datas que o banco carimba (updated_at, created_at, id).
-- Uma data no futuro trava o cursor lá na frente, e tudo o que mudar até essa data fica de fora
-- sem nenhum erro. Se este teste falhar, a extração está perdendo linhas: corrija a origem e
-- rode a extração do zero (apagar dados/dlt e dados/triade.duckdb).
-- A folga de 5 minutos cobre a diferença de relógio entre o banco e esta máquina.
with carimbos as (
  select 'conversas.updated_at' as onde, id, updated_at as em from {{ ref('stg_conversas') }}
  union all
  select 'negocios.updated_at', id, updated_at from {{ ref('stg_negocios') }}
  union all
  select 'mensagens.created_at', id, created_at from {{ ref('stg_mensagens') }}
  union all
  select 'etapas_historico.em', cast(id as varchar), em from {{ ref('stg_etapas_historico') }}
)
select onde, id, em
from carimbos
where em > current_timestamp + interval 5 minute
