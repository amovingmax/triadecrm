{#
  O persist_docs só alcança o que o dbt cria; as tabelas do bronze quem cria é a extração. Aqui a
  descrição de cada fonte (_fontes.yml) vira comentário da tabela, no fim de cada rodada.
#}
{% macro comentar_bronze() %}
  {%- if execute %}
    {%- for fonte in graph.sources.values() if fonte.description and load_relation(source(fonte.source_name, fonte.name)) %}
      comment on table {{ source(fonte.source_name, fonte.name) }} is '{{ fonte.description | replace("'", "''") }}';
    {%- endfor %}
  {%- endif %}
{% endmacro %}
