{#
  dia('23/12/2026') vira data de verdade. O ano tem de ter 4 números: com '23/12/26' o DuckDB
  entenderia o ano 26, e o filtro responderia errado sem avisar. A recusa mostra como escrever.
#}
{% macro criar_dia(esquema) %}
  create schema if not exists {{ esquema }};
  create or replace macro {{ esquema }}.dia(texto) as
    strptime(if(texto is null or regexp_full_match(texto, '\d{1,2}/\d{1,2}/\d{4}'), texto, 'Escreva assim: 23/12/2026'), '%d/%m/%Y')::date
{% endmacro %}
