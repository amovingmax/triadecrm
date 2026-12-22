"""O que todas as páginas do painel dividem: a consulta ao armazém, os formatos e as cores.

O painel lê uma foto do armazém (dados/painel/triade.duckdb), tirada ao abrir e no botão
"Pegar os dados mais novos". Nunca o armazém de verdade: assim ele pode ficar aberto durante a
rodada marcada sem travá-la. Ninguém escreve na foto (abertura só para leitura).
"""
from __future__ import annotations

import json
import pathlib
import sys
from datetime import datetime

import altair as alt
import duckdb
import pandas as pd
import streamlit as st

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "ferramentas"))
from foto import FUSO, dados_ate, fotografar  # noqa: E402

FOTO = RAIZ / "dados" / "painel" / "triade.duckdb"
CRM = "https://imova-crm.vercel.app/conversas?org="

# Cores: uma de destaque para série única e uma ordem fixa para categorias (canal, modo...).
# A cor segue a categoria, nunca a posição: filtrar não repinta quem sobra.
DESTAQUE = "#2f5fd0"
NEUTRO = "#9aa3ae"
CORES_CANAL = {
    "Placa": "#2f5fd0",
    "Anúncios": "#d9822b",
    "Redes sociais": "#2e9b6b",
    "Outros": "#8a5cc2",
    "Não identificado": "#9aa3ae",
}


# Números e datas no formato brasileiro em todos os gráficos (1.234,5 · 12,5% · R$).
_LOCAL = {
    "number": {"decimal": ",", "thousands": ".", "grouping": [3], "currency": ["R$ ", ""]},
    "time": {
        "dateTime": "%A, %e de %B de %Y. %X", "date": "%d/%m/%Y", "time": "%H:%M:%S",
        "periods": ["AM", "PM"],
        "days": ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"],
        "shortDays": ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"],
        "months": ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
                   "agosto", "setembro", "outubro", "novembro", "dezembro"],
        "shortMonths": ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out",
                        "nov", "dez"],
    },
}


@alt.theme.register("triade", enable=True)
def _tema() -> alt.theme.ThemeConfig:
    return {"config": {"locale": _LOCAL}}


@st.cache_data(show_spinner=False)
def sql(consulta: str, params: tuple = ()) -> pd.DataFrame:
    """Roda uma consulta na foto e devolve um DataFrame. Guardado até a foto mudar."""
    if not FOTO.exists():
        fotografar("painel")
    with duckdb.connect(str(FOTO), read_only=True) as con:
        con.execute("set TimeZone = 'America/Fortaleza'")
        return con.execute(consulta, list(params)).df()


def um(consulta: str, params: tuple = ()):
    """O primeiro valor da primeira linha (para os números grandes)."""
    df = sql(consulta, params)
    return None if df.empty else df.iat[0, 0]


def pct(x, casas: int = 0) -> str:
    if x is None or pd.isna(x):
        return "—"
    return f"{x * 100:.{casas}f}%".replace(".", ",")


def num(x, casas: int = 0) -> str:
    if x is None or pd.isna(x):
        return "—"
    return f"{x:,.{casas}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def minutos(x) -> str:
    """Minutos em texto curto: 42 s, 12 min, 3,5 h, 2,1 dias."""
    if x is None or pd.isna(x):
        return "—"
    if x < 1:
        return f"{round(x * 60)} s"
    if x < 60:
        return f"{round(x)} min"
    if x < 60 * 24:
        return f"{num(x / 60, 1)} h"
    return f"{num(x / 60 / 24, 1)} dias"


def barras(df: pd.DataFrame, x: str, y: str, titulo_x: str, titulo_y: str,
           formato: str = ",.0f", cor: str | None = None, escala_cor: dict | None = None,
           dica: list | None = None, altura: int = 260) -> alt.Chart:
    """Barras horizontais finas, com o valor escrito na ponta e dica ao passar o mouse.

    A altura cresce com o número de linhas (30 px cada), para as barras nunca se encostarem.
    """
    altura = max(altura, 30 * len(df))
    passo = 0.01 if formato.endswith("%") else alt.Undefined  # sem "1%, 1%, 2%" repetidos no eixo
    base = alt.Chart(df).encode(
        y=alt.Y(f"{y}:N", sort=None, title=titulo_y, axis=alt.Axis(labelLimit=220)),
        x=alt.X(f"{x}:Q", title=titulo_x,
                axis=alt.Axis(format=formato, grid=True, tickMinStep=passo, tickCount=6)),
        tooltip=dica or [y, alt.Tooltip(f"{x}:Q", format=formato)],
    )
    if escala_cor:
        cores = alt.Color(f"{y}:N", legend=None,
                          scale=alt.Scale(domain=list(escala_cor), range=list(escala_cor.values())))
        marcas = base.mark_bar(cornerRadiusEnd=4, size=16).encode(color=cores)
    else:
        marcas = base.mark_bar(cornerRadiusEnd=4, size=16, color=cor or DESTAQUE)
    rotulos = base.mark_text(align="left", dx=4, color="#374151").encode(
        text=alt.Text(f"{x}:Q", format=formato))
    # O Streamlit conta o eixo de baixo (números e título) dentro da altura: +80 px para ele.
    return (marcas + rotulos).properties(height=altura + 80)


def aviso_amostra(pequena: bool) -> None:
    if pequena:
        st.caption("⚠️ Amostra pequena: o número ainda pode mudar muito com poucos casos novos.")


def lateral() -> None:
    """A barra do lado: de quando são os dados e o botão para pegar os mais novos."""
    with st.sidebar:
        execucao = RAIZ / "dados" / "ultima_execucao.json"
        if execucao.exists():
            info = json.loads(execucao.read_text())
            fim = datetime.fromisoformat(info["fim"].replace("-0300", "-03:00"))
            situacao = "boa" if info.get("ok") else f"com falha em {info.get('etapa')}"
            st.caption(f"Última rodada do pipeline: {fim:%d/%m %H:%M}, {situacao}.")
        ate = dados_ate(FOTO) if FOTO.exists() else None
        if ate:
            st.caption(f"Dados do CRM até {ate:%d/%m %H:%M}.")
            if ate.date() < datetime.now(FUSO).date():
                st.warning("Nada de hoje entrou ainda. Rode lab rodar no Terminal, espere 1 minuto e "
                           "clique no botão abaixo.")
        if st.button("Pegar os dados mais novos", use_container_width=True,
                     help="Copia o armazém de novo. Não roda o pipeline: para isso, ./lab.sh rodar"):
            fotografar("painel")
            st.cache_data.clear()
            st.rerun()
        st.divider()
        st.caption("Só Clientes contam como lead: quem é Parceiro no CRM fica fora das métricas.")
