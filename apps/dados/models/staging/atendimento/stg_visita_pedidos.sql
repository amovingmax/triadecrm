-- Os pedidos de visita que a IA combinou na conversa. Aprovado vira tarefa na Agenda (`task_id`).
{{ bronze('visita_pedidos', {
    'id': 'varchar', 'conversation_id': 'varchar', 'organization_id': 'varchar', 'anuncio_id': 'varchar',
    'imovel_codigo': 'varchar', 'data': 'date', 'periodo': 'varchar', 'hora': 'time', 'situacao': 'varchar',
    'marcada_para': 'timestamptz', 'decidido_em': 'timestamptz', 'respondido_em': 'timestamptz',
    'task_id': 'varchar', 'criado_em': 'timestamptz'
}) }}
