-- Um episódio de chegada por linha (o lead): quando começou e por qual canal.
-- `proxima_chegada_em` fecha a janela do episódio: o que acontece depois é de outra chegada.
with c as (
  {{ bronze('chegadas', {
      'id': 'varchar', 'conversation_id': 'varchar', 'inicio_em': 'timestamptz', 'situacao': 'varchar',
      'canal': 'varchar', 'subcanal': 'varchar', 'canal_automatico': 'varchar', 'canal_marcado': 'varchar',
      'decidido_por': 'varchar', 'confianca': 'decimal(3,2)', 'codigo_do_anuncio': 'varchar',
      'marcado_em': 'timestamptz', 'fechada_em': 'timestamptz', 'created_at': 'timestamptz'
  }) }}
)
select
  *,
  lead(inicio_em) over (partition by conversation_id order by inicio_em, id) as proxima_chegada_em
from c
