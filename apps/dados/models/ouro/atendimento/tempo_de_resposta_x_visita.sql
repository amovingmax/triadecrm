-- Métrica 4: quem foi respondido mais rápido marca mais visita? Faixas pelo tempo até a primeira
-- resposta da casa (IA, equipe ou automática). A taxa é a mesma da métrica 1 (leads maduros).
-- Cuidado ao ler: a IA responde quase sempre na hora, então a faixa rápida é quase toda dela.
-- `pct_ia` mostra isso; a faixa compara atendimento, não pessoas.
with g as (
  select
    faixa_resposta, grouping(faixa_resposta) = 1 as e_total,
    count(*) as leads,
    count(*) filter (where maduro) as leads_maduros,
    count(*) filter (where maduro and visita_na_janela) as visitas_na_janela,
    median(minutos_ate_resposta) as mediana_minutos,
    count(*) filter (where quem_respondeu = 'IA') / count(*) as pct_ia,
    count(*) filter (where no_horario) / count(*) as pct_no_horario
  from {{ ref('fato_lead') }}
  where e_cliente  -- Parceiro (corretor, proprietário, inquilino) não é lead
  group by grouping sets ((faixa_resposta), ())
)
select
  case when e_total then 'total' else g.faixa_resposta end as faixa_resposta,
  case when e_total then 99 else f.ordem end as ordem,
  leads, leads_maduros, visitas_na_janela,
  visitas_na_janela / nullif(leads_maduros, 0) as taxa_visita,
  mediana_minutos, pct_ia, pct_no_horario,
  leads_maduros < 30 as amostra_pequena
from g
left join {{ ref('faixas_de_resposta') }} f on f.faixa_resposta = g.faixa_resposta and not e_total
