"""O título e o link de cada anúncio de concorrente, na tabela bronze.mercado_links.

As views de `analitica` não têm essas duas colunas; elas vêm pelo conector do Tríade (só leitura).
Só lê do CRM o que falta: anúncio sem link, ou visto de novo depois da última leitura (alguns sites
põem o preço no link, então ele muda). Sem coleta nova, não chama o CRM.

Aqui só se guarda o endereço: as páginas dos sites não são abertas por robô.

    .venv/bin/python extrair/links.py      (depois da extração; o rodar-tudo.sh já chama)
"""
from __future__ import annotations

import duckdb

from comum import ARMAZEM
from conector import Conector, RespostaCortada

COLUNAS = ["id", "url", "titulo", "ultima_vez_visto"]
FALTAM = """
    select count(*), min(a.ultima_vez_visto)
    from bronze.mercado_anuncios a
    left join bronze.mercado_links l on l.id = a.id
    where l.id is null or l.visto_em < a.ultima_vez_visto
"""


def ler(desde: str, limite: int = 250) -> list[dict]:
    """Os anúncios vistos de `desde` para cá; se a resposta vier cortada, recomeça com páginas de metade."""
    conector, linhas, pagina = Conector(), [], 1
    while pagina:
        try:
            resposta = conector.ferramenta("ler_tabela", {
                "nome": "mercado_anuncios", "colunas": COLUNAS, "ordem": "id",
                "filtros": {"ultima_vez_visto.de": desde}, "limite": limite, "pagina": pagina})
        except RespostaCortada:
            if limite <= 25:
                raise
            return ler(desde, limite // 2)
        linhas.extend(resposta["dados"])
        pagina = resposta.get("proxima_pagina")
    return linhas


def main() -> None:
    with duckdb.connect(str(ARMAZEM)) as con:
        con.execute("""create table if not exists bronze.mercado_links (
            id varchar primary key, url varchar, titulo varchar, visto_em timestamptz)""")
        faltam, desde = con.execute(FALTAM).fetchone()
        if not faltam:
            print("links: nada novo")
            return
        linhas = ler(desde.isoformat())
        con.execute("""insert or replace into bronze.mercado_links
            select unnest($1::varchar[]), unnest($2::varchar[]), unnest($3::varchar[]), unnest($4::timestamptz[])""",
            [[linha[coluna] for linha in linhas] for coluna in COLUNAS])
        print(f"links: {len(linhas)} lidos; {con.execute(FALTAM).fetchone()[0]} ainda sem link")


if __name__ == "__main__":
    main()
