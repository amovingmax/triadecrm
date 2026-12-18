"""E do ETL, pelo banco: lê as views do esquema `analitica` com o usuário só de leitura e carrega
na camada bronze do armazém (`dados/triade.duckdb`, esquema `bronze`), com o dlt.

Cada view tem uma regra de carga (TABELAS). Regra de ouro do incremental: o cursor tem de ser
escrito PELO BANCO na hora da mudança (gatilho ou default now()), nunca por quem chama; senão a
linha que muda sem mexer no cursor some da extração. Conferido em 18/12/2026:
  - conversations e deals: o gatilho *_before_write põe updated_at = now() em todo UPDATE;
  - messages.created_at e deal_stage_history.id: default now() e sequência;
  - reunioes.atualizada_em e anuncios.updated_at: escritos à mão em cada função → cópia inteira.
E uma janela de segurança (atraso) mesmo com o cursor certo: now() é a hora em que a transação
COMEÇOU, então uma gravação longa pode aparecer com hora anterior à da última leitura.

  - incremental: só as linhas cujo cursor (updated_at, created_at, id...) passou da última carga;
    o dlt guarda até onde leu (o "estado") em `dados/dlt/`. `merge` pela chave atualiza a linha
    que mudou em vez de duplicar.
  - `atraso`: relê uma janela para trás. Serve para o que muda sem mexer no cursor (a mensagem
    é criada uma vez, mas é entregue e lida depois).
  - replace: tabela pequena, ou que muda sem nenhuma coluna de data confiável: copia inteira.

    ANALITICA_URL=postgresql://analitica_leitura:SENHA@HOST:PORTA/postgres .venv/bin/python extrair/do_banco.py
    (ou ponha ANALITICA_URL em apps/dados/.env, que fica fora do git)
"""
from __future__ import annotations

import os
import pathlib
import sys
from dataclasses import dataclass

import dlt
import sqlalchemy as sa
from dlt.sources.sql_database import sql_table

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "extrair"))
from comum import carregar_env, destino  # noqa: E402

UMA_HORA = 3600
UM_DIA = 24 * UMA_HORA


@dataclass(frozen=True)
class Regra:
    carga: str                 # "merge" (incremental) ou "replace" (inteira)
    cursor: str | None = None
    atraso_s: int = 0          # janela relida para trás, em segundos


TABELAS: dict[str, Regra] = {
    # Atendimento
    "conversas": Regra("merge", "updated_at", atraso_s=UMA_HORA),
    "mensagens": Regra("merge", "created_at", atraso_s=7 * UM_DIA),
    "chegadas": Regra("replace"),
    "desfechos": Regra("replace"),
    "perfis": Regra("replace"),                 # Parceiro (e a tag) por ficha; sem linha = Cliente
    # Funil
    "funis": Regra("replace"),
    "etapas": Regra("replace"),
    "negocios": Regra("merge", "updated_at", atraso_s=UMA_HORA),
    "etapas_historico": Regra("merge", "id"),     # só cresce (sequência)
    # Visitas
    "visitas": Regra("replace"),
    "visita_pedidos": Regra("replace"),
    "reunioes": Regra("replace"),               # atualizada_em é escrita à mão
    # Imóveis da casa
    "imoveis": Regra("replace"),                # updated_at é escrito à mão
    # Mercado
    "mercado_anuncios": Regra("replace"),
    "mercado_anuncio_precos": Regra("merge", "id"),
    "mercado_coletas": Regra("replace"),
    "mercado_regioes": Regra("replace"),
    "mercado_celulas": Regra("replace"),
}


def conexao(url: str) -> sa.engine.Engine:
    """Uma conexão só, para todas as tabelas: o papel analitica_leitura aceita no máximo 3."""
    return sa.create_engine(url, pool_size=1, max_overflow=0, pool_pre_ping=True)


def presentes(motor: sa.engine.Engine) -> set[str]:
    """As views que o banco já tem. Uma view nova chega ao banco depois do código: até lá, pula."""
    return set(sa.inspect(motor).get_view_names(schema="analitica"))


def recursos(motor: sa.engine.Engine, existem: set[str]):
    for nome, r in TABELAS.items():
        if nome not in existem:
            continue
        inc = None
        if r.cursor:
            inc = dlt.sources.incremental(r.cursor, lag=r.atraso_s or None)
        rec = sql_table(
            credentials=motor, schema="analitica", table=nome, incremental=inc,
            reflection_level="full_with_precision",
        )
        if r.carga == "merge":
            rec.apply_hints(write_disposition="merge", primary_key="id")
        else:
            rec.apply_hints(write_disposition="replace")
        yield rec


def main() -> None:
    carregar_env()
    url = os.environ.get("ANALITICA_URL")
    if not url:
        raise SystemExit("falta ANALITICA_URL (veja .env.example)")
    # Uma tabela de cada vez (fifo): cada leitura termina e devolve a conexão antes da próxima.
    os.environ.setdefault("EXTRACT__NEXT_ITEM_MODE", "fifo")
    motor = conexao(url)
    pipe = destino("banco")
    try:
        existem = presentes(motor)
        for nome in TABELAS:
            if nome not in existem:
                print(f"{nome}: ainda não existe no banco (migração por publicar); fica de fora")
        info = pipe.run(list(recursos(motor, existem)))
    finally:
        motor.dispose()
    linhas = pipe.last_trace.last_normalize_info.row_counts
    for tabela in TABELAS:
        print(f"{tabela}: {linhas.get(tabela, 0)} linhas novas ou mudadas")
    print(f"carga {info.loads_ids[-1] if info.loads_ids else '(nada)'} em {pipe.dataset_name}")


if __name__ == "__main__":
    main()
