-- Uma mensagem por linha, sem texto. `em` é a hora que vale para contar tempo: a de saída quando há,
-- senão a de criação. `resposta` é o que conta como resposta da casa: saiu da IA, da equipe ou de uma
-- resposta automática, e não ficou na fila nem falhou.
with m as (
  {{ bronze('mensagens', {
      'id': 'varchar', 'conversation_id': 'varchar', 'sentido': 'varchar', 'tipo': 'varchar',
      'situacao': 'varchar', 'autor': 'varchar', 'enviada_por_id': 'varchar', 'origem': 'varchar',
      'primeiro_contato': 'boolean', 'iniciada_pela_empresa': 'boolean', 'de_modelo': 'boolean',
      'custo_usd': 'decimal(8,5)', 'created_at': 'timestamptz', 'sent_at': 'timestamptz',
      'delivered_at': 'timestamptz', 'read_at': 'timestamptz', 'failed_at': 'timestamptz',
      'apagada_em': 'timestamptz'
  }) }}
)
select
  *,
  coalesce(sent_at, created_at) as em,
  sentido = 'out' and autor in ('human', 'bot_ai', 'bot_fixed')
    and situacao not in ('queued', 'failed') as resposta,
  case autor when 'human' then 'equipe' when 'bot_ai' then 'IA' when 'bot_fixed' then 'automática' end as quem
from m
