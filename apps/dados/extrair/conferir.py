"""A prova da cópia: cada linha do CRM está aqui, igual, coluna por coluna?

Roda logo depois da extração (o rodar-tudo.sh chama) e só lê o CRM. Lê as mesmas tabelas dos dois
lados e compara as linhas inteiras. O resultado fica em bronze.conferencia_da_copia e aparece em
facil.conferencia_dos_dados. Uma linha que mudou no CRM entre a extração e esta leitura aparece
como diferente; por isso, se houver diferença, extrai de novo e confere outra vez antes de acusar
(até duas vezes).

    .venv/bin/python extrair/conferir.py
"""
from __future__ import annotations

import os
from collections import Counter
from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

import duckdb
import sqlalchemy as sa

import do_banco
from comum import ARMAZEM, carregar_env


def igualar(valor):
    """O mesmo valor escrito do mesmo jeito nos dois bancos."""
    if isinstance(valor, datetime):
        return valor.astimezone(timezone.utc).replace(tzinfo=None) if valor.tzinfo else valor
    if isinstance(valor, bool) or valor is None:
        return valor
    if isinstance(valor, (int, float, Decimal)):
        return round(float(valor), 6)
    return str(valor) if isinstance(valor, UUID) else valor


def linhas(executar, tabela: str, colunas: list[str]) -> Counter:
    lista = ", ".join(f'"{coluna}"' for coluna in colunas)
    return Counter(tuple(map(igualar, linha)) for linha in executar(f"select {lista} from {tabela}"))


def conferir(motor: sa.engine.Engine) -> list[tuple]:
    """De cada tabela: linhas no CRM, linhas aqui, linhas diferentes, colunas comparadas, colunas no CRM."""
    resultado = []
    with motor.connect() as crm, duckdb.connect(str(ARMAZEM), read_only=True) as aqui:
        esquema = sa.inspect(crm)   # pela mesma conexão: o usuário de leitura tem poucas
        existem = esquema.get_view_names(schema="analitica")
        for tabela in (t for t in do_banco.TABELAS if t in existem):
            daqui = {c for c, in aqui.execute(
                "select column_name from duckdb_columns() where schema_name = 'bronze' and table_name = ?",
                [tabela]).fetchall()}
            de_la = [c["name"] for c in esquema.get_columns(tabela, schema="analitica")]
            colunas = [c for c in de_la if c in daqui]
            if not colunas:   # tabela vazia no CRM não chega a ser criada aqui
                n = crm.execute(sa.text(f"select count(*) from analitica.{tabela}")).scalar()
                resultado.append((tabela, n, 0, n, 0, len(de_la)))
                continue
            la = linhas(lambda s: crm.execute(sa.text(s)), f"analitica.{tabela}", colunas)
            ca = linhas(lambda s: aqui.execute(s).fetchall(), f"bronze.{tabela}", colunas)
            # A linha que mudou conta uma vez, e não duas (uma falta aqui, outra sobra aqui).
            diferentes = max(sum((la - ca).values()), sum((ca - la).values()))
            resultado.append((tabela, sum(la.values()), sum(ca.values()), diferentes, len(colunas), len(de_la)))
    return resultado


def main() -> None:
    carregar_env()
    motor = do_banco.conexao(os.environ["ANALITICA_URL"])
    try:
        resultado = conferir(motor)
        for _ in range(2):
            if not any(r[3] for r in resultado):
                break
            do_banco.main()
            resultado = conferir(motor)
    finally:
        motor.dispose()
    with duckdb.connect(str(ARMAZEM)) as con:
        con.execute("""create or replace table bronze.conferencia_da_copia (
            tabela varchar, linhas_no_crm bigint, linhas_aqui bigint, linhas_diferentes bigint,
            colunas_comparadas bigint, colunas_no_crm bigint, conferido_em timestamptz default now())""")
        con.executemany("""insert into bronze.conferencia_da_copia
            (tabela, linhas_no_crm, linhas_aqui, linhas_diferentes, colunas_comparadas, colunas_no_crm)
            values (?, ?, ?, ?, ?, ?)""", resultado)
    diferentes = [r for r in resultado if r[3]]
    print(f"cópia: {sum(r[1] for r in resultado)} linhas do CRM conferidas em {len(resultado)} tabelas; "
          + (f"diferentes: {', '.join(f'{r[0]} ({r[3]})' for r in diferentes)}" if diferentes else "todas iguais"))


if __name__ == "__main__":
    main()
