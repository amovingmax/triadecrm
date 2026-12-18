-- Métrica 2: quanto tempo um lead leva da chegada até fechar, por canal. Fechar é o desfecho
-- "fechou" na conversa ou o negócio ganho, o que vier primeiro, dentro da janela da chegada.
-- Mediana e quartis, não média: um fechamento de 90 dias puxaria a média sozinho.
-- Sem nenhum fechamento registrado a tabela sai com zero fechados e os dias vazios.
with g as (
  select
    canal, grouping(canal) = 1 as e_total,
    count(*) as leads,
    count(*) filter (where fechou) as fechados,
    quantile_cont(dias_ate_fechar, 0.25) as p25_dias,
    median(dias_ate_fechar) as mediana_dias,
    quantile_cont(dias_ate_fechar, 0.75) as p75_dias
  from {{ ref('fato_lead') }}
  where e_cliente  -- Parceiro (corretor, proprietário, inquilino) não é lead
  group by grouping sets ((canal), ())
)
select
  case when e_total then 'total' else g.canal end as canal,
  case when e_total then 'Todos os canais' else coalesce(c.canal_nome, g.canal) end as canal_nome,
  case when e_total then 99 else coalesce(c.ordem, 98) end as ordem,
  leads, fechados,
  fechados / nullif(leads, 0) as taxa_fechamento,
  p25_dias, mediana_dias, p75_dias,
  fechados < 10 as amostra_pequena
from g
left join {{ ref('dim_canal') }} c on c.canal = g.canal and not e_total
