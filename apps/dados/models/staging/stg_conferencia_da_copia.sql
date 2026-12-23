-- A prova da cópia: cada tabela do CRM comparada com a daqui, linha por linha (extrair/conferir.py).
{{ bronze('conferencia_da_copia', {
    'tabela': 'varchar', 'linhas_no_crm': 'bigint', 'linhas_aqui': 'bigint', 'linhas_diferentes': 'bigint',
    'colunas_comparadas': 'bigint', 'conferido_em': 'timestamptz'}) }}
