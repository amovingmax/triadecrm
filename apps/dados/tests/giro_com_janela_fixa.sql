-- O giro mede sempre o mesmo número de dias. Se a janela crescesse, o número subiria sozinho a cada
-- coleta, sem o mercado mudar: foi o que aconteceu até 22/12/2026.
select distinct de, ate
from {{ ref('giro_do_mercado') }}
where ate - de <> {{ var('janela_giro_dias', 21) }}
