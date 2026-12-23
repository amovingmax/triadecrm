"""O caderno de SQL: a tela do DuckDB no navegador, aberta numa foto do armazém.

- A foto (dados/explorar/triade.duckdb) é refeita a cada abertura, com os dados da última
  rodada. O que você criar nela some na próxima abertura.
- O que é seu fica em `meu` (dados/meu.duckdb), que nunca é apagado:
      create table meu.leads_por_semana as select ...
- As datas aparecem como 23/12/2026 (ferramentas/datas_br.py).
- Os dados não saem do Mac: as consultas rodam aqui. Só o desenho da tela (o site da
  interface) vem de ui.duckdb.org.
"""
from __future__ import annotations

import os
import signal
import socket
import sys
import threading
import time
import webbrowser

import duckdb

import datas_br
from foto import RAIZ, fotografar, recado

PORTA = int(os.environ.get("DADOS_CADERNO_PORTA", "4213"))


def porta_livre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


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
    # O DuckDB numa porta de dentro; na de sempre, a mesma tela com a data brasileira.
    dentro = porta_livre()
    con.execute(f"set ui_local_port = {dentro}")
    con.execute("call start_ui_server()")
    try:
        datas_br.servir(PORTA, dentro)
    except Exception as erro:  # sem isto o caderno funciona igual, só com a data americana
        con.execute("call stop_ui_server()")
        con.execute(f"set ui_local_port = {PORTA}")
        con.execute("call start_ui_server()")
        print(f"Atenção: hoje as datas vão aparecer como 2026-12-23 ({erro}). As contas não mudam.")
    url = f"http://localhost:{PORTA}/"
    print(f"Caderno de SQL em {url}", flush=True)
    print(de_quando)
    print("Comece por aqui: from facil.comece_por_aqui;   (o que cada tabela responde, com um exemplo)")
    print("O que é cada coluna: from facil.dicionario_das_colunas where tabela = 'leads';")
    print("Data num filtro: where dia_da_chegada >= dia('08/12/2026')")
    print("Use o esquema facil. Os outros são os bastidores: bronze (cru), prata (limpo), ouro (contas), historico.")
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
