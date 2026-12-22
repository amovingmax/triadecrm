"""Saúde dos dados: o pipeline rodou? Os testes passaram? Os dados estão em dia?

É a página de quem cuida do pipeline. Lê a situação da última rodada, o resultado do dbt
(dados/dbt/target/run_results.json) e o tamanho de cada tabela na foto do armazém.
"""
import json
from datetime import datetime

import altair as alt
import pandas as pd
import streamlit as st

from base import RAIZ, barras, num, sql

st.title("Saúde dos dados")

execucao = RAIZ / "dados" / "ultima_execucao.json"
resultados = RAIZ / "dados" / "dbt" / "target" / "run_results.json"

if execucao.exists():
    info = json.loads(execucao.read_text())
    fim = datetime.fromisoformat(info["fim"].replace("-0300", "-03:00"))
    dias = (datetime.now(fim.tzinfo) - fim).days
    c1, c2, c3 = st.columns(3)
    c1.metric("Última rodada", f"{fim:%d/%m %H:%M}", help=f"Diário: {info['diario']}")
    c2.metric("Situação", "boa" if info["ok"] else "falhou",
              delta=None if info["ok"] else info.get("etapa"), delta_color="inverse")
    c3.metric("Dias desde a rodada", dias,
              help="O agendamento roda todo dia, às 7h30 ou quando o Mac liga. Com o Mac em uso, o "
                   "normal é 0.")
    if not info["ok"]:
        st.error(f"Falhou em {info['etapa']}: {info.get('motivo')}")

st.subheader("Testes e modelos do dbt (última rodada)")
if resultados.exists():
    rr = json.loads(resultados.read_text())
    linhas = pd.DataFrame([{
        "no": r["unique_id"].split(".", 2)[-1],
        "tipo": r["unique_id"].split(".", 1)[0],
        "status": r["status"],
        "segundos": r["execution_time"],
        "mensagem": r.get("message") or "",
    } for r in rr["results"]])
    contagem = linhas.groupby(["tipo", "status"]).size().reset_index(name="quantos")
    falhas = linhas[~linhas.status.isin(["pass", "success"])]
    d1, d2 = st.columns([2, 3])
    d1.dataframe(contagem, hide_index=True, use_container_width=True)
    if falhas.empty:
        d1.success(f"Tudo passou: {len(linhas)} itens.")
    else:
        d1.error(f"{len(falhas)} itens com problema.")
        st.dataframe(falhas, hide_index=True, use_container_width=True)
    lentos = linhas.sort_values("segundos", ascending=False).head(10)
    d2.altair_chart(barras(lentos, "segundos", "no", "Segundos", "Os 10 mais lentos",
                           formato=".2f", cor="#6b7280", altura=300), use_container_width=True)
else:
    st.info("Ainda não há resultado do dbt. Rode ./lab.sh rodar.")

st.subheader("Os dados estão em dia?")
frescor = sql("""
    select 'Última chegada de lead' as o_que, max(inicio_em)::timestamp as quando from ouro.fato_lead
    union all select 'Última mensagem', max(created_at)::timestamp from prata.stg_mensagens
    union all select 'Última coleta do mercado', max(dia_coleta)::timestamp from ouro.oferta_por_coleta
    union all select 'Última carga do dlt', max(inserted_at)::timestamp from bronze._dlt_loads
""")
st.dataframe(frescor, hide_index=True, use_container_width=True, column_config={
    "o_que": "O quê", "quando": st.column_config.DatetimeColumn("Quando", format="DD/MM/YYYY HH:mm")})

st.subheader("Tamanho de cada tabela")
st.caption("bronze = como veio do CRM · prata = limpo · historico = versões guardadas · ouro = fatos e métricas.")
tabelas = sql("""
    select schema_name as camada, schema_name || '.' || table_name as tabela, estimated_size as linhas
    from duckdb_tables()
    where database_name = 'triade' and schema_name in ('bronze', 'historico', 'ouro', 'prata')
      and not starts_with(table_name, '_dlt')
    order by camada, linhas desc
""")
camadas = ["bronze", "prata", "historico", "ouro"]
st.altair_chart(alt.Chart(tabelas).mark_bar(cornerRadiusEnd=4, size=14).encode(
    y=alt.Y("tabela:N", sort="-x", title="", axis=alt.Axis(labelLimit=300)),
    x=alt.X("linhas:Q", title="Linhas", scale=alt.Scale(type="symlog")),
    color=alt.Color("camada:N", sort=camadas, scale=alt.Scale(
        domain=camadas, range=["#b0793b", "#8a95a3", "#8a5cc2", "#2f5fd0"]), title="Camada"),
    tooltip=["camada", "tabela", alt.Tooltip("linhas:Q", format=",")],
).properties(height=26 * len(tabelas) + 80), use_container_width=True)
st.caption(f"{num(len(tabelas))} tabelas, {num(tabelas.linhas.sum())} linhas. Eixo em escala "
           "logarítmica, para as pequenas aparecerem ao lado das grandes. As views da prata não "
           "têm linhas próprias: leem o bronze na hora.")
