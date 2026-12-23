-- A cópia tem de ser igual ao CRM, linha por linha (extrair/conferir.py compara logo depois de copiar).
-- Folga de 5 linhas por tabela: uma mensagem pode chegar no segundo entre a cópia e a comparação.
-- Mais que isso é cópia errada, e aí é melhor nenhum número do que número errado.
select tabela, linhas_no_crm, linhas_aqui, linhas_diferentes, conferido_em
from {{ ref('stg_conferencia_da_copia') }}
where linhas_diferentes > 5
