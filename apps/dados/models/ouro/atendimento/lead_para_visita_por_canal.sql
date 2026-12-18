-- Métrica 1: de cada canal, quantos leads marcaram visita em até `janela_visita_dias` dias.
-- A taxa conta só os leads maduros (que já tiveram a janela inteira). A linha `total` junta todos.
with g as (
  select
    canal, grouping(canal) = 1 as e_total,
    count(*) as leads,
    count(*) filter (where maduro) as leads_maduros,
    count(*) filter (where maduro and visita_na_janela) as visitas_na_janela,
    count(*) filter (where teve_visita) as leads_com_visita,
    median(dias_ate_visita) as mediana_dias_ate_visita
  from {{ ref('fato_lead') }}
  where e_cliente  -- Parceiro (corretor, proprietário, inquilino) não é lead
  group by grouping sets ((canal), ())
)
select
  case when e_total then 'total' else g.canal end as canal,
  case when e_total then 'Todos os canais' else coalesce(c.canal_nome, g.canal) end as canal_nome,
  case when e_total then 99 else coalesce(c.ordem, 98) end as ordem,
  leads, leads_maduros, visitas_na_janela,
  visitas_na_janela / nullif(leads_maduros, 0) as taxa_visita,
  leads_com_visita,
  mediana_dias_ate_visita,
  leads_maduros < 30 as amostra_pequena
from g
left join {{ ref('dim_canal') }} c on c.canal = g.canal and not e_total
