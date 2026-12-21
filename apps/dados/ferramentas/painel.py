"""Abre o painel (Streamlit): tira uma foto nova do armazém e sobe o painel em localhost:8501."""
from __future__ import annotations

import os
import sys

from foto import RAIZ, fotografar

fotografar("painel")
pasta = RAIZ / "painel"
os.chdir(pasta)  # o Streamlit lê a configuração em painel/.streamlit/
print("Painel em http://localhost:8501  (Ctrl+C fecha)", flush=True)
streamlit = str(RAIZ / ".venv" / "bin" / "streamlit")
os.execv(streamlit, [streamlit, "run", "inicio.py", *sys.argv[1:]])
