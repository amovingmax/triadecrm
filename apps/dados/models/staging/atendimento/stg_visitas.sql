-- As tarefas de visita da Agenda (uma por linha).
{{ bronze('visitas', {
    'id': 'varchar', 'deal_id': 'varchar', 'organization_id': 'varchar', 'situacao': 'varchar',
    'origem': 'varchar', 'responsavel_id': 'varchar', 'marcada_para': 'timestamptz',
    'concluida_em': 'timestamptz', 'created_at': 'timestamptz', 'imovel_codigo': 'varchar',
    'anuncio_id': 'varchar', 'origem_do_imovel': 'varchar'
}) }}
