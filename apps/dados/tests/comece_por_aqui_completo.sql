-- O índice da camada fácil tem de listar todas as tabelas, e todo exemplo dele tem de rodar.
-- Um exemplo com coluna que mudou de nome para aqui, com o erro do DuckDB.
{%- set indice = ref('comece_por_aqui') -%}
{%- if execute and load_relation(indice) -%}
  {%- for linha in run_query('select experimente from ' ~ indice) -%}
    {%- do run_query(linha[0]) -%}
  {%- endfor -%}
{%- endif %}
select view_name as tabela_fora_do_indice
from duckdb_views()
where database_name = '{{ target.database }}' and schema_name = 'facil'
  and view_name <> 'comece_por_aqui'
  and view_name not in (select tabela from {{ indice }})
