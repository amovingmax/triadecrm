-- Cada mudança de etapa (o banco do CRM já guarda; aqui só se lê).
{{ bronze('etapas_historico', {
    'id': 'bigint', 'deal_id': 'varchar', 'de_etapa_id': 'bigint', 'para_etapa_id': 'bigint',
    'por_id': 'varchar', 'em': 'timestamptz'
}) }}
