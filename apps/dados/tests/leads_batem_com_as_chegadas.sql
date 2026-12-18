-- Cada métrica, na linha `total`, tem de somar exatamente os leads de cliente do fato_lead:
-- nenhum lead some nem conta duas vezes ao virar número (o Parceiro fica de fora de todas).
with total as (select count(*) as leads from {{ ref('fato_lead') }} where e_cliente)
select 'lead_para_visita_por_canal' as onde, m.leads, t.leads as esperado
from {{ ref('lead_para_visita_por_canal') }} m, total t where m.canal = 'total' and m.leads <> t.leads
union all
select 'tempo_de_resposta_x_visita', m.leads, t.leads
from {{ ref('tempo_de_resposta_x_visita') }} m, total t where m.faixa_resposta = 'total' and m.leads <> t.leads
union all
select 'dias_ate_fechar', m.leads, t.leads
from {{ ref('dias_ate_fechar') }} m, total t where m.canal = 'total' and m.leads <> t.leads
