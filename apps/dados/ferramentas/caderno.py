"""O caderno de SQL: a tela do DuckDB no navegador, aberta numa foto do armazém.

- A foto (dados/explorar/triade.duckdb) é refeita a cada abertura, com os dados da última
  rodada. O que você criar nela some na próxima abertura.
- O que é seu fica em `meu` (dados/meu.duckdb), que nunca é apagado:
      create table meu.leads_por_semana as select ...
- Os dados não saem do Mac: as consultas rodam aqui. Só o desenho da tela (o site da
  interface) vem de ui.duckdb.org.
"""
from __future__ import annotations

import os
import signal
import sys
import threading
import time
import webbrowser

import duckdb

from foto import RAIZ, fotografar, recado

PORTA = int(os.environ.get("DADOS_CADERNO_PORTA", "4213"))


def main() -> None:
    foto = fotografar("explorar")
    de_quando = recado(foto)
    con = duckdb.connect(str(foto))
    # `meu` só abre num programa por vez (regra do DuckDB): com o lab terminal aberto, o caderno
    # abre sem ele, para consultar, e diz isso.
    try:
        con.execute(f"attach '{RAIZ / 'dados' / 'meu.duckdb'}' as meu")
        tem_meu = True
    except duckdb.IOException:
        tem_meu = False
    con.execute("set TimeZone = 'America/Fortaleza'")
    con.execute(f"set ui_local_port = {PORTA}")
    con.execute("call start_ui_server()")
    url = f"http://localhost:{PORTA}/"
    print(f"Caderno de SQL em {url}", flush=True)
    print(de_quando)
    print("Esquemas: bronze (cru), prata (limpo), historico (versões), ouro (fatos e métricas);")
    print("facil (as tabelas da ouro com nomes que se explicam: facil.leads, facil.negocios...);")
    if tem_meu:
        print("meu (o que é seu, guardado). Ctrl+C fecha.", flush=True)
    else:
        print("Atenção: meu está aberto no lab terminal, então aqui dá para consultar, não para guardar.")
        print("Para usar meu aqui: .quit no terminal e abra o caderno de novo. Ctrl+C fecha.", flush=True)
    webbrowser.open(url)

    def fechar(*_: object) -> None:
        # Fecha com calma, mas nunca fica preso: em 21/12/2026 um `kill` não fechou o caderno
        # (o stop_ui_server travou depois que a foto foi trocada por baixo dele). Em 3 s sai de
        # qualquer jeito; o que foi gravado em `meu` já está no arquivo (o DuckDB grava ao commit).
        threading.Timer(3, lambda: os._exit(0)).start()
        try:
            con.execute("call stop_ui_server()")
            con.close()
        finally:
            print("\nCaderno fechado.", flush=True)
            os._exit(0)

    signal.signal(signal.SIGINT, fechar)
    signal.signal(signal.SIGTERM, fechar)
    while True:
        time.sleep(3600)


if __name__ == "__main__":
    main()
