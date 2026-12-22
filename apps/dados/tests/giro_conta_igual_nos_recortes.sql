-- Os três recortes do giro abrem os mesmos anúncios de jeitos diferentes: o total de acompanhados e o
-- de saídas têm de ser iguais nos três. Diferença quer dizer anúncio perdido ou contado duas vezes.
with somas as (
  select recorte, sum(no_ar_no_inicio) as acompanhados, sum(sairam) as sairam
  from {{ ref('giro_do_mercado') }}
  group by recorte
)
select *
from somas
qualify acompanhados <> max(acompanhados) over () or sairam <> max(sairam) over ()
