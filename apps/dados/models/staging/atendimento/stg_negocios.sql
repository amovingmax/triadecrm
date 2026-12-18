-- O estado atual de cada negócio. O histórico de temperatura e de dono vem do snapshot hist_negocios.
{{ bronze('negocios', {
    'id': 'varchar', 'organization_id': 'varchar', 'pipeline_id': 'bigint', 'stage_id': 'bigint',
    'situacao': 'varchar', 'responsavel_id': 'varchar', 'temperatura': 'varchar', 'tier': 'varchar',
    'score': 'bigint', 'fonte_id': 'bigint', 'ultimo_canal': 'varchar', 'created_at': 'timestamptz',
    'entrou_na_etapa_em': 'timestamptz', 'ultima_atividade_em': 'timestamptz', 'ganho_em': 'timestamptz',
    'perdido_em': 'timestamptz', 'motivo_de_perda_id': 'bigint', 'updated_at': 'timestamptz'
}) }}
