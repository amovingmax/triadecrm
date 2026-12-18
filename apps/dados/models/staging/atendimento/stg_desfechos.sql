-- Como a conversa terminou. Desfecho desfeito (`desfeito_em`) não vale.
{{ bronze('desfechos', {
    'id': 'bigint', 'conversation_id': 'varchar', 'deal_id': 'varchar', 'desfecho': 'varchar',
    'motivo_de_perda_id': 'bigint', 'de_etapa': 'bigint', 'para_etapa': 'bigint', 'por_id': 'varchar',
    'em': 'timestamptz', 'desfeito_em': 'timestamptz'
}) }}
