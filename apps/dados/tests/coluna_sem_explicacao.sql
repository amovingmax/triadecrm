-- Toda coluna da camada fácil tem de ter uma explicação (models/facil/_facil.yml).
-- Depende do índice, que depende de todas: antes disso as explicações ainda estão sendo gravadas.
-- depends_on: {{ ref('comece_por_aqui') }}
select tabela, coluna
from {{ ref('dicionario_das_colunas') }}
where o_que_significa is null
