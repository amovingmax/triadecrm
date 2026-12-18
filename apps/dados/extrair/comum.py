"""O que as duas extrações (pelo banco e pelo conector) dividem: o destino e o .env."""
from __future__ import annotations

import os
import pathlib

import dlt

RAIZ = pathlib.Path(__file__).resolve().parent.parent
# DADOS_ARMAZEM troca o arquivo (útil para testar um caminho sem mexer no armazém de sempre).
ARMAZEM = RAIZ / os.environ.get("DADOS_ARMAZEM", "dados/triade.duckdb")


def carregar_env() -> None:
    """Lê apps/dados/.env (KEY=valor por linha), sem sobrescrever o que já está no ambiente."""
    arq = RAIZ / ".env"
    if not arq.exists():
        return
    for linha in arq.read_text().splitlines():
        linha = linha.strip()
        if linha and not linha.startswith("#") and "=" in linha:
            k, v = linha.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())


def destino(origem: str) -> dlt.Pipeline:
    """O pipeline do dlt: grava no esquema `bronze` do armazém; o estado fica ao lado dele, em dlt/
    (dados/dlt/ no armazém de sempre). Um armazém de teste tem o próprio estado e não mexe no outro."""
    ARMAZEM.parent.mkdir(parents=True, exist_ok=True)
    return dlt.pipeline(
        pipeline_name=f"triade_{origem}",
        destination=dlt.destinations.duckdb(str(ARMAZEM)),
        dataset_name="bronze",
        pipelines_dir=str(ARMAZEM.parent / "dlt"),
        progress="log" if os.environ.get("DADOS_PROGRESSO") else None,
    )
