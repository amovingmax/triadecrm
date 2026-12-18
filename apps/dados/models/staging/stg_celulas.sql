-- Prata: a mediana do m² que o Cientista calcula por região × modo × tipo refinado.
select regiao_id, modo, sub, n as n_celula, mediana as mediana_m2, q1 as q1_m2, q3 as q3_m2
from {{ source('bronze', 'mercado_celulas') }}
where extraido = (select max(extraido) from {{ source('bronze', 'mercado_celulas') }})
  and mediana is not null
