-- O valor de cada métrica a cada dia em que o pipeline rodou: a série que mostra se o número melhorou.
--
-- É um modelo incremental: o dbt não reconstrói a tabela, só acrescenta as linhas do dia (e troca
-- as do mesmo dia, se rodar duas vezes). `full_refresh: false` protege a série de um
-- `dbt build --full-refresh`: o passado não volta, porque as métricas de antes não podem ser
-- recalculadas (os dados mudaram desde então).
{{ config(
    materialized='incremental',
    incremental_strategy='delete+insert',
    unique_key='chave',
    full_refresh=false
) }}
-- A variável `dia_medicao` (AAAA-MM-DD) só serve para testar a série; sem ela, vale o dia de hoje.
with hoje as (
  {%- if var('dia_medicao', none) %}
  select date '{{ var('dia_medicao') }}' as dia
  {%- else %}
  select cast(timezone('America/Fortaleza', current_timestamp) as date) as dia
  {%- endif %}
), medidas as (
  select 'lead_para_visita' as metrica, canal as recorte, 'proporção' as unidade,
         taxa_visita as valor, leads_maduros as n
  from {{ ref('lead_para_visita_por_canal') }}
  union all
  select 'tempo_de_resposta_x_visita', faixa_resposta, 'proporção', taxa_visita, leads_maduros
  from {{ ref('tempo_de_resposta_x_visita') }}
  union all
  select 'minutos_ate_resposta', 'total', 'minutos', mediana_minutos, leads
  from {{ ref('tempo_de_resposta_x_visita') }} where faixa_resposta = 'total'
  union all
  select 'dias_ate_fechar', canal, 'dias', mediana_dias, fechados
  from {{ ref('dias_ate_fechar') }}
  union all
  select 'taxa_de_fechamento', canal, 'proporção', taxa_fechamento, leads
  from {{ ref('dias_ate_fechar') }}
  union all
  select 'giro_do_mercado', modo || ' · ' || sub, 'proporção', pct_sairam, no_ar_no_inicio
  from {{ ref('giro_do_mercado') }} where recorte = 'tipo'
)
select
  hoje.dia || '|' || m.metrica || '|' || m.recorte as chave,
  hoje.dia as dia_medicao,
  m.metrica, m.recorte, m.unidade,
  cast(m.valor as double) as valor,
  cast(m.n as bigint) as n,
  current_timestamp as medido_em
from medidas m, hoje
