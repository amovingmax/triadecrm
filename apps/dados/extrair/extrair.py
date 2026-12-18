"""E do ETL: copia as tabelas do mercado da Imova para a camada bronze (Parquet, uma pasta por dia).

Só lê. Só as colunas listadas aqui (sem o bruto, links e geometrias). Uma cópia por dia de
extração; rodar de novo no mesmo dia substitui a cópia daquele dia.

    .venv/bin/python extrair/extrair.py
"""
from __future__ import annotations

import datetime as dt
import json
import pathlib
import sys
import tempfile

import duckdb

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from conector import Conector, RespostaCortada  # noqa: E402

RAIZ = pathlib.Path(__file__).resolve().parent.parent
BRONZE = RAIZ / "dados" / "bronze"

TABELAS: dict[str, list[str]] = {
    "mercado_anuncios": [
        "id", "fonte", "modo", "tipo", "subtipo", "sub", "preco", "area_util", "area_total",
        "area_ref", "m2", "quartos", "suites", "vagas", "bairro", "cidade", "regiao_id",
        "primeira_vez_visto", "ultima_vez_visto", "saiu_do_ar_em", "faltas", "estado",
        "grupo_dup", "representante", "nosso_imovel", "nosso_imovel_codigo", "consulta_completa",
        "primeira_coleta_id", "ultima_coleta_id",
    ],
    "mercado_anuncio_precos": ["id", "anuncio_id", "visto_em", "preco", "coleta_id"],
    "mercado_coletas": [
        "id", "fonte", "regiao_id", "origem", "inicio", "fim", "situacao", "quantos",
        "novos", "recusados",
    ],
    "mercado_regioes": ["id", "nome", "curto", "cidade", "uf", "papel", "litoral", "ativa"],
    "mercado_celulas": [
        "regiao_id", "modo", "sub", "n", "q1", "mediana", "q3", "n_anterior",
        "mediana_anterior", "estado", "salto", "calculada_em",
    ],
}


def ler_tudo(c: Conector, tabela: str, colunas: list[str], limite: int = 1000) -> list[dict]:
    """Lê todas as páginas; se a resposta vier cortada, recomeça com páginas de metade."""
    linhas: list[dict] = []
    pagina = 1
    while pagina:
        try:
            r = c.ferramenta("ler_tabela", {
                "nome": tabela, "colunas": colunas, "limite": limite, "pagina": pagina,
                "ordem": colunas[0],
            })
        except RespostaCortada:
            if limite <= 25:
                raise
            return ler_tudo(c, tabela, colunas, limite // 2)
        linhas.extend(r["dados"])
        pagina = r.get("proxima_pagina")
    total = r.get("total")
    if total is not None and total != len(linhas):
        raise RuntimeError(f"{tabela}: li {len(linhas)} de {total} linhas")
    return linhas


def gravar(tabela: str, linhas: list[dict], dia: str) -> pathlib.Path:
    destino = BRONZE / tabela / f"extraido={dia}" / "dados.parquet"
    destino.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(linhas, f)
        tmp = f.name
    duckdb.sql(
        f"COPY (SELECT *, DATE '{dia}' AS extraido_em FROM read_json_auto('{tmp}', "
        f"format='array', sample_size=-1)) TO '{destino}' (FORMAT parquet)"
    )
    pathlib.Path(tmp).unlink()
    return destino


def main() -> None:
    dia = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).date().isoformat()
    c = Conector()
    for tabela, colunas in TABELAS.items():
        linhas = ler_tudo(c, tabela, colunas)
        if not linhas:
            print(f"{tabela}: vazia, nada gravado")
            continue
        destino = gravar(tabela, linhas, dia)
        print(f"{tabela}: {len(linhas)} linhas -> {destino.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
