select * from {{ ref('giro_do_mercado') }} where pct_sairam not between 0 and 1
union all by name
select * from {{ ref('quedas_de_preco') }} where pct_baixaram not between 0 and 1
