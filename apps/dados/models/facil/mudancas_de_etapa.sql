-- O caminho de cada negócio no funil, com o nome das etapas no lugar dos números.
with mudancas as (
  select *, lag(em) over (partition by deal_id order by em, id) as anterior_em
  from {{ ref('stg_etapas_historico') }}
)
select
  m.em as mudou_em,
  cast(timezone('America/Fortaleza', m.em) as date) as dia_da_mudanca,
  para.funil_nome as funil,
  de.etapa_nome as saiu_da_etapa,
  para.etapa_nome as entrou_na_etapa,
  round(epoch(m.em - m.anterior_em) / 86400.0, 1) as dias_que_ficou_na_etapa_anterior,
  case when m.por_id is null then 'automático' else 'equipe' end as quem_mudou,
  n.perfil as tipo_de_pessoa,
  n.e_cliente,
  m.id as codigo_da_mudanca,
  m.deal_id as codigo_do_negocio,
  n.organization_id as codigo_da_ficha
from mudancas m
join {{ ref('fato_negocio') }} n on n.negocio_id = m.deal_id
left join {{ ref('dim_etapa') }} de on de.etapa_id = m.de_etapa_id
left join {{ ref('dim_etapa') }} para on para.etapa_id = m.para_etapa_id
