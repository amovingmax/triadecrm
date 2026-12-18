-- Reuniões da Agenda. As presenciais são visitas.
{{ bronze('reunioes', {
    'id': 'varchar', 'organization_id': 'varchar', 'deal_id': 'varchar', 'conversation_id': 'varchar',
    'dono_id': 'varchar', 'formato': 'varchar', 'inicio': 'timestamptz', 'fim': 'timestamptz',
    'estado': 'varchar', 'marcada_por': 'varchar', 'confirmada_em': 'timestamptz',
    'remarcada_de': 'varchar', 'task_id': 'varchar', 'criada_em': 'timestamptz', 'atualizada_em': 'timestamptz'
}) }}
