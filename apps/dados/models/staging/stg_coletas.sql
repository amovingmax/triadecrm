-- Prata: as rodadas boas da fonte principal; são os "dias de coleta" do mercado.
with ultima as (
    select * from {{ source('bronze', 'mercado_coletas') }}
    where extraido = (select max(extraido) from {{ source('bronze', 'mercado_coletas') }})
)
select distinct
    inicio::timestamptz::date   as dia_coleta
from ultima
where situacao = 'ok'
  and fonte = 'chavesnamao-mcp'
