"""Uma foto do armazém para explorar sem travar o pipeline.

O DuckDB deixa um processo só escrever no arquivo. Se a tela de SQL ou o painel ficassem
abertos no armazém de verdade, a rodada de segunda e quinta falharia ao gravar. Por isso
quem explora lê uma cópia, tirada na hora, numa pasta própria.

A cópia se chama triade.duckdb, como o original: as views da camada prata citam o banco pelo
nome (`triade.bronze.chegadas`), e o DuckDB dá ao banco o nome do arquivo.
"""
from __future__ import annotations

import pathlib
import shutil
import sys

import duckdb

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "extrair"))
from comum import ARMAZEM, RAIZ  # noqa: E402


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
    return destino


if __name__ == "__main__":
    print(fotografar(sys.argv[1] if len(sys.argv) > 1 else "explorar"))
