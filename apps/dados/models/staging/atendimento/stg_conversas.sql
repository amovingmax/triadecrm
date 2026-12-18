-- Uma conversa por linha. `de_teste` marca as conversas de teste da equipe: os fatos as tiram.
{{ bronze('conversas', {
    'id': 'varchar', 'organization_id': 'varchar', 'contact_id': 'varchar', 'deal_id': 'varchar',
    'responsavel_id': 'varchar', 'setor_id': 'bigint', 'status': 'varchar', 'canal_de_mensagem': 'varchar',
    'created_at': 'timestamptz', 'introducao_em': 'timestamptz', 'last_message_at': 'timestamptz',
    'last_inbound_at': 'timestamptz', 'last_outbound_at': 'timestamptz', 'arquivada_em': 'timestamptz',
    'bloqueada_em': 'timestamptz', 'de_teste': 'boolean', 'updated_at': 'timestamptz'
}) }}
