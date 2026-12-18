-- Cada métrica e recorte tem uma linha de base só.
select metrica, recorte, count(*) as linhas
from {{ ref('linha_de_base') }}
group by all
having count(*) > 1
