-- Cada etapa com o funil dela.
with e as (
  {{ bronze('etapas', {
      'id': 'bigint', 'pipeline_id': 'bigint', 'slug': 'varchar', 'nome': 'varchar', 'posicao': 'bigint',
      'temperatura': 'varchar', 'ganho': 'boolean', 'perda': 'boolean', 'entrada': 'boolean',
      'final': 'boolean', 'sla_horas': 'bigint', 'aposentada_em': 'timestamptz'
  }) }}
), f as (
  {{ bronze('funis', {'id': 'bigint', 'slug': 'varchar', 'nome': 'varchar', 'tipo': 'varchar', 'posicao': 'bigint'}) }}
)
select
  e.id as etapa_id, e.slug as etapa_slug, e.nome as etapa_nome, e.posicao,
  e.temperatura, e.ganho, e.perda, e.entrada, e.final, e.sla_horas, e.aposentada_em,
  f.id as funil_id, f.slug as funil_slug, f.nome as funil_nome, f.tipo as funil_tipo
from e
left join f on f.id = e.pipeline_id
