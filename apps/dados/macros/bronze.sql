{#
  Lê uma tabela do bronze com as colunas e os tipos combinados: é o contrato da camada prata.

  Se a tabela ainda não existe no armazém, devolve zero linhas com as mesmas colunas, e o resto
  do projeto roda igual. Acontece em dois casos:
  - a view estava vazia na extração (o dlt não cria tabela sem nenhuma linha);
  - a extração foi pela reserva do conector, que só traz o mercado.

  Coluna que sumiu de uma tabela que existe continua sendo erro: é o contrato quebrado.
#}
{% macro bronze(tabela, colunas) %}
  {%- set rel = source('bronze', tabela) -%}
  {%- set existe = load_relation(rel) if execute else none -%}
  select
  {%- for nome, tipo in colunas.items() %}
    cast({{ nome if existe else 'null' }} as {{ tipo }}) as {{ nome }}{{ "," if not loop.last }}
  {%- endfor %}
  {%- if existe %}
  from {{ rel }}
  {%- else %}
  where false
  {%- endif %}
{% endmacro %}
