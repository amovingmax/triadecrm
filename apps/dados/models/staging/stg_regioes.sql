select id as regiao_id, coalesce(curto, nome) as regiao, nome as regiao_nome, cidade, litoral
from {{ source('bronze', 'mercado_regioes') }}
where extraido = (select max(extraido) from {{ source('bronze', 'mercado_regioes') }})
