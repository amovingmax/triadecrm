-- Um negócio por linha: onde está agora, há quanto tempo, quanto demorou para ganhar,
-- e o que o histórico (snapshot hist_negocios) já registrou de mudança.
-- `perfil` e `e_cliente` são os mesmos do fato_lead: Parceiro (corretor, proprietário, inquilino)
-- também tem negócio, e quase todo o funil de Captação é dele.
with historico as (
  select
    id,
    count(*) as versoes_registradas,
    bool_or(temperatura = 'quente') as ja_foi_quente,
    min(dbt_valid_from) as observado_desde
  from {{ ref('hist_negocios') }}
  group by id
), mudancas as (
  select deal_id, count(*) as mudancas_de_etapa, max(em) as ultima_mudanca_em
  from {{ ref('stg_etapas_historico') }}
  group by deal_id
)
select
  n.id as negocio_id, n.organization_id,
  coalesce(pf.perfil, 'cliente') as perfil, pf.perfil is null as e_cliente,
  n.responsavel_id,
  e.funil_slug, e.etapa_id, e.etapa_slug, e.etapa_nome, e.ganho as etapa_de_ganho, e.perda as etapa_de_perda,
  n.situacao, n.temperatura, n.created_at, n.entrou_na_etapa_em, n.ganho_em, n.perdido_em,
  epoch(current_timestamp - n.entrou_na_etapa_em) / 86400.0 as dias_na_etapa,
  epoch(n.ganho_em - n.created_at) / 86400.0 as dias_ate_ganhar,
  coalesce(m.mudancas_de_etapa, 0) as mudancas_de_etapa, m.ultima_mudanca_em,
  coalesce(h.versoes_registradas, 0) as versoes_registradas,
  coalesce(h.ja_foi_quente, false) as ja_foi_quente,
  h.observado_desde
from {{ ref('stg_negocios') }} n
left join {{ ref('dim_etapa') }} e on e.etapa_id = n.stage_id
left join mudancas m on m.deal_id = n.id
left join historico h on h.id = n.id
left join {{ ref('stg_perfis') }} pf on pf.organization_id = n.organization_id
