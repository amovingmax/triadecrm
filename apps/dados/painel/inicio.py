"""O painel do laboratório de dados (Streamlit). Abra com ./lab.sh painel.

Cada página é um arquivo em paginas/. Para criar uma página nova: copie uma delas, mude as
consultas e acrescente a linha em PAGINAS abaixo. Com o painel aberto, salvar o arquivo já
atualiza a tela.
"""
import pathlib
import sys

import streamlit as st

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))  # as páginas importam base.py
from base import lateral  # noqa: E402

st.set_page_config(page_title="Dados do Tríade", page_icon="📊", layout="wide")

PAGINAS = {
    "Números": [
        st.Page("paginas/visao_geral.py", title="Visão geral", icon="🏠", default=True),
        st.Page("paginas/atendimento.py", title="Atendimento", icon="💬"),
        st.Page("paginas/funil.py", title="Funil de negócios", icon="🧭"),
        st.Page("paginas/mercado.py", title="Mercado", icon="🏘️"),
        st.Page("paginas/oportunidades.py", title="Oportunidades", icon="💰"),
    ],
    "Engenharia": [
        st.Page("paginas/saude.py", title="Saúde dos dados", icon="🩺"),
        st.Page("paginas/consulta.py", title="Consulta livre (SQL)", icon="⌨️"),
    ],
}

lateral()
st.navigation(PAGINAS).run()
