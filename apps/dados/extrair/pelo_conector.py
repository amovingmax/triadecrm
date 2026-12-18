"""E do ETL, pelo conector do Tríade: o caminho de reserva enquanto o esquema `analitica` não está
no banco de produção. Lê só o mercado (as tabelas `mercado_*` que as telas leem), com as mesmas
colunas das views, e grava no mesmo lugar que a extração pelo banco: o esquema `bronze` do armazém.

Copia tudo a cada vez (replace): o conector não tem cursor nem chave de leitura incremental.

    .venv/bin/python extrair/pelo_conector.py
"""
from __future__ import annotations

import pathlib
import sys

import dlt

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from comum import destino  # noqa: E402
from conector import MERCADO, Conector, ler_tudo  # noqa: E402


def recursos(c: Conector):
    for tabela, colunas in MERCADO.items():
        yield dlt.resource(
            ler_tudo(c, tabela, colunas), name=tabela, write_disposition="replace",
        )


def main() -> None:
    c = Conector()
    pipe = destino("conector")
    info = pipe.run(list(recursos(c)))
    linhas = pipe.last_trace.last_normalize_info.row_counts
    for tabela in MERCADO:
        print(f"{tabela}: {linhas.get(tabela, 0)} linhas")
    print(f"carga {info.loads_ids[-1] if info.loads_ids else '(nada)'} em {pipe.dataset_name}")


if __name__ == "__main__":
    main()
