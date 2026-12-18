-- Os imóveis anunciados pela casa, sem endereço nem proprietário. O histórico de preço vem do
-- snapshot hist_imoveis: o banco do CRM sobrescreve o preço quando ele muda.
{{ bronze('imoveis', {
    'id': 'varchar', 'codigo': 'varchar', 'situacao': 'varchar', 'tipo': 'varchar', 'negocio': 'varchar',
    'preco_venda': 'bigint', 'preco_aluguel': 'bigint', 'periodo_aluguel': 'varchar', 'condominio': 'bigint',
    'area_util': 'integer', 'area_total': 'integer', 'quartos': 'smallint', 'suites': 'smallint',
    'banheiros': 'smallint', 'vagas': 'smallint', 'cidade': 'varchar', 'bairro': 'varchar', 'origem': 'varchar',
    'criado_em': 'timestamptz', 'publicado_em': 'timestamptz', 'saiu_do_ar_em': 'timestamptz',
    'excluido_em': 'timestamptz', 'updated_at': 'timestamptz'
}) }}
