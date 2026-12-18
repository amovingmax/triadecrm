-- Quem é Parceiro na Imova, por ficha: proprietario, colaborador (o corretor parceiro) ou
-- inquilino; tag nula vira 'sem_tag'. Ficha sem linha aqui é Cliente.
select
  organization_id,
  coalesce(tipo, 'sem_tag') as perfil,
  desde
from (
  {{ bronze('perfis', {'organization_id': 'varchar', 'tipo': 'varchar', 'desde': 'timestamptz'}) }}
)
