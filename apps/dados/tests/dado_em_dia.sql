-- A última coleta boa tem de ter no máximo 5 dias (a coleta é segunda e quinta).
-- Se falhar, o pipeline para: melhor nenhum número do que número velho sem aviso.
select max(dia_coleta) as ultima
from {{ ref('stg_coletas') }}
having max(dia_coleta) < current_date - 5
