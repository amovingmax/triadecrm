-- Lista dos canais: a ouro.dim_canal com nomes fáceis.
select
  canal as canal_de_chegada,
  canal_nome as nome_do_canal,
  ordem as ordem_na_lista
from {{ ref('dim_canal') }}
