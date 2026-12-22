"""Consulta livre: escrever SQL do DuckDB e ver o resultado, sem sair do painel.

A foto do armazém é aberta só para leitura: aqui dá para consultar, não para criar tabela.
Para criar e guardar, use o caderno (./lab.sh sql) e o esquema `meu`, ou um modelo do dbt.
"""
import duckdb
import streamlit as st

from base import FOTO, sql

st.title("Consulta livre (SQL)")

EXEMPLO = """-- Leads de Clientes por canal e por quem respondeu primeiro
select canal, quem_respondeu, count(*) as leads,
       round(median(minutos_ate_resposta), 1) as mediana_min
from ouro.fato_lead
where e_cliente
group by all
order by leads desc"""

with st.expander("Tabelas e colunas do armazém"):
    colunas = sql("""
        select schema_name || '.' || table_name as tabela, string_agg(column_name, ', ') as colunas
        from duckdb_columns()
        where database_name = 'triade' and schema_name in ('bronze', 'prata', 'historico', 'ouro', 'facil')
          and not starts_with(table_name, '_dlt')
        group by all order by 1
    """)
    st.dataframe(colunas, hide_index=True, use_container_width=True)

consulta = st.text_area("SQL", value=st.session_state.get("consulta", EXEMPLO), height=220)
if st.button("Rodar", type="primary"):
    st.session_state["consulta"] = consulta
    try:
        with duckdb.connect(str(FOTO), read_only=True) as con:
            con.execute("set TimeZone = 'America/Fortaleza'")
            df = con.execute(consulta).df()
    except duckdb.Error as erro:
        st.error(str(erro))
    else:
        st.caption(f"{len(df)} linhas")
        st.dataframe(df, use_container_width=True)
        st.download_button("Baixar CSV", df.to_csv(index=False).encode(), "consulta.csv", "text/csv")
