-- Lê os comentários do próprio banco: coluna nova ou descrição trocada aparece aqui sozinha.
select
  table_name as tabela,
  column_name as coluna,
  comment as o_que_significa,
  case
    when data_type = 'BOOLEAN' then 'sim ou não'
    when data_type = 'VARCHAR' then 'texto'
    when data_type = 'DATE' then 'dia'
    when data_type like 'TIMESTAMP%' then 'dia e hora'
    else 'número'
  end as tipo,
  column_index as posicao_na_tabela
from duckdb_columns()
where database_name = '{{ target.database }}' and schema_name = 'facil'
order by table_name, column_index
