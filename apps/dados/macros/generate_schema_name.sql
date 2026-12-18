{# As camadas viram esquemas com o nome exato (prata, ouro), sem prefixo. #}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {{ custom_schema_name if custom_schema_name else target.schema }}
{%- endmacro %}
