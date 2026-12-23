"""Uma foto do armazém para explorar sem travar o pipeline.

O DuckDB deixa um processo só escrever no arquivo. Se a tela de SQL ou o painel ficassem
abertos no armazém de verdade, a rodada do dia falharia ao gravar. Por isso quem explora lê
uma cópia, tirada na hora, numa pasta própria.

A cópia se chama triade.duckdb, como o original: as views da camada prata citam o banco pelo
nome (`triade.bronze.chegadas`), e o DuckDB dá ao banco o nome do arquivo.

Junto da foto vai o recado de quando são os dados: sem ele, "leads de hoje" dava 0 com o CRM
cheio, só porque a última rodada era de ontem.
"""
from __future__ import annotations

import json
import pathlib
import shutil
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

import duckdb

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "extrair"))
from comum import ARMAZEM, RAIZ  # noqa: E402

FUSO = ZoneInfo("America/Fortaleza")


def fotografar(pasta: str) -> pathlib.Path:
    """Copia o armazém para dados/<pasta>/triade.duckdb e devolve o caminho da cópia."""
    if not ARMAZEM.exists():
        sys.exit("Ainda não há armazém: rode ./lab.sh rodar (ou ./rodar-tudo.sh) primeiro.")
    destino_dir = RAIZ / "dados" / pasta
    destino_dir.mkdir(parents=True, exist_ok=True)
    destino = destino_dir / "triade.duckdb"
    # Abrir só para leitura segura o arquivo enquanto copia: se o pipeline estiver gravando,
    # a abertura falha e a cópia não sai pela metade.
    try:
        trava = duckdb.connect(str(ARMAZEM), read_only=True)
    except duckdb.IOException:
        sys.exit("O pipeline está gravando o armazém agora. Tente de novo em um minuto.")
    try:
        for sufixo in ("", ".wal"):
            origem = ARMAZEM.with_name(ARMAZEM.name + sufixo)
            alvo = destino.with_name(destino.name + sufixo)
            if origem.exists():
                shutil.copy2(origem, alvo)
            elif alvo.exists():
                alvo.unlink()
    finally:
        trava.close()
    # O rascunho que a carga deixa no armazém só atrapalha quem procura uma tabela na tela.
    with duckdb.connect(str(destino)) as con:
        con.execute("drop schema if exists bronze_staging cascade")
    return destino


def dados_ate(foto: pathlib.Path) -> datetime | None:
    """Até quando vão os dados desta foto: a hora da última carga que veio do CRM.

    Não serve a hora do arquivo: rodar só o dbt ou trocar um comentário grava o arquivo de novo
    sem trazer nada do CRM.
    """
    try:
        with duckdb.connect(str(foto), read_only=True) as con:
            segundos = con.execute(
                "select epoch(max(inserted_at)) from bronze._dlt_loads where status = 0"
            ).fetchone()[0]
    except duckdb.Error:
        return None
    return datetime.fromtimestamp(segundos, FUSO) if segundos else None


def falha(ate: datetime | None) -> str | None:
    """O recado da última rodada, se ela falhou e nenhuma carga entrou depois dela."""
    try:
        info = json.loads((RAIZ / "dados" / "ultima_execucao.json").read_text())
        fim = datetime.strptime(info["fim"], "%Y-%m-%dT%H:%M:%S%z").astimezone(FUSO)
    except (OSError, ValueError, KeyError):
        return None
    if info.get("ok") or (ate and ate > fim):
        return None
    return (f"Atenção: a atualização de {fim:%d/%m} às {fim:%Hh%M} falhou em \"{info.get('etapa')}\". "
            "Parte dos números pode ser de antes.")


def recado(foto: pathlib.Path, agora: datetime | None = None) -> str:
    """De quando são os dados, em uma ou duas linhas, para mostrar ao abrir uma ferramenta."""
    agora = agora or datetime.now(FUSO)
    ate = dados_ate(foto)
    if ate is None:
        return "Atenção: não sei de quando são os dados. Para atualizar: lab rodar."
    dias = (agora.date() - ate.date()).days
    quando = {0: "hoje, ", 1: "ontem, "}.get(dias, "") + f"{ate:%d/%m} às {ate:%Hh%M}"
    linhas = [f"Dados do CRM até {quando}" + (f" ({dias} dias atrás)." if dias > 1 else ".")]
    if dias > 0:
        linhas.append("Atenção: nada de hoje entrou ainda. Para atualizar: lab rodar, espere 1 minuto "
                      "e abra de novo.")
    ruim = falha(ate)
    if ruim:
        linhas.append(ruim)
    return "\n".join(linhas)


if __name__ == "__main__":
    caminho = fotografar(sys.argv[1] if len(sys.argv) > 1 else "explorar")
    print(recado(caminho), file=sys.stderr)  # na tela; o caminho vai na saída, para o lab.sh
    print(caminho)
