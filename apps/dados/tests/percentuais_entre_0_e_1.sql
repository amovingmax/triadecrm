select 'giro_do_mercado' as onde, pct_sairam as valor from {{ ref('giro_do_mercado') }} where pct_sairam not between 0 and 1
union all
select 'giro_do_mercado, cobertura', cobertura from {{ ref('giro_do_mercado') }} where cobertura not between 0 and 1
union all
select 'quedas_de_preco', pct_baixaram from {{ ref('quedas_de_preco') }} where pct_baixaram not between 0 and 1
union all
select 'lead_para_visita_por_canal', taxa_visita from {{ ref('lead_para_visita_por_canal') }} where taxa_visita not between 0 and 1
union all
select 'tempo_de_resposta_x_visita', taxa_visita from {{ ref('tempo_de_resposta_x_visita') }} where taxa_visita not between 0 and 1
union all
select 'dias_ate_fechar', taxa_fechamento from {{ ref('dias_ate_fechar') }} where taxa_fechamento not between 0 and 1
union all
select 'serie_das_metricas', valor from {{ ref('serie_das_metricas') }} where unidade = 'proporção' and valor not between 0 and 1
