"""As datas no padrão brasileiro (23/12/2026) no caderno e no terminal.

O DuckDB guarda a data como data e só sabe mostrar 2026-12-23. Virar texto na tabela estragaria as
contas sem avisar: em texto, 01/12/2026 vem antes de 30/11/2026. Então aqui muda só o que aparece
na tela; por baixo a coluna continua data, e ordenar, filtrar e contar dias seguem certos.

- Caderno: o DuckDB serve a tela numa porta de dentro, e este programa fica na frente dela. Tudo
  passa igual, menos os dois trechos que desenham uma data. Se o DuckDB mudar a tela e um deles não
  for achado, o caderno abre direto, com a data americana, e avisa.
- Terminal: o DuckDB roda dentro deste programa, que troca a data nos resultados. O que você
  digita não é tocado.

Para escrever a data brasileira num filtro: where dia_da_chegada >= dia('08/12/2026')
"""
from __future__ import annotations

import fcntl
import http.client
import os
import pty
import re
import signal
import sys
import termios
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BR = rb'.replace(/^(\d{4})-(\d\d)-(\d\d)$/,"$3/$2/$1")'
# Só onde a tela desenha a data. As funções que montam SQL e fazem contas continuam com 2026-12-08:
# se uma delas lesse 08/12/2026, o navegador entenderia 12 de agosto, sem avisar.
DESENHOS = [
    # a célula da tabela (na coluna com hora, a parte do dia passa por aqui também)
    re.compile(rb'const (\w+)=\w+\.toString\(\)(?=\.split\("-"\);return \1\.map)'),
    # o primeiro e o último dia, no resumo da coluna (painel da direita)
    re.compile(rb"children:(\w+)\.date(?=\}\),\1\.time&&)"),
]
# O navegador guarda o programa da tela pelo nome: com outro nome, ele não usa o antigo.
PROGRAMA = re.compile(rb"(hatchling\.\w+\.bundle)\.js")
NOVO_NOME = rb"\1.br.js"
DA_CONEXAO = {"connection", "keep-alive", "transfer-encoding", "content-length", "host", "accept-encoding"}


def preparar(porta_de_dentro: int) -> dict[str, tuple[str, bytes]]:
    """A página e o programa da tela, já com a data brasileira."""
    def buscar(caminho: str) -> bytes:
        with urllib.request.urlopen(f"http://localhost:{porta_de_dentro}{caminho}", timeout=20) as resposta:
            return resposta.read()

    inicio = buscar("/")
    achado = PROGRAMA.search(inicio)
    programa = buscar("/" + achado.group().decode()) if achado else b""
    for desenho in DESENHOS:
        programa, vezes = desenho.subn(lambda trecho: trecho[0] + BR, programa)
        if vezes != 1:
            raise LookupError("a tela do DuckDB mudou")
    return {
        "/": ("text/html", PROGRAMA.sub(NOVO_NOME, inicio)),
        "/" + achado.expand(NOVO_NOME).decode(): ("text/javascript", programa),
    }


def servir(porta: int, porta_de_dentro: int) -> None:
    """Abre a porta do caderno e repassa tudo para a de dentro. Erro = quem chamou abre sem isto."""
    prontos = preparar(porta_de_dentro)
    fora, dentro = f"http://localhost:{porta}", f"http://localhost:{porta_de_dentro}"

    class Repasse(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def repassar(self) -> None:
            pronto = prontos.get(self.path.split("?")[0]) if self.command == "GET" else None
            if pronto:
                self.send_response(200)
                self.send_header("Content-Type", pronto[0])
                self.send_header("Content-Length", str(len(pronto[1])))
                self.send_header("Cache-Control", "max-age=0")
                self.send_header("Content-Security-Policy", "frame-ancestors 'self'")
                self.end_headers()
                self.wfile.write(pronto[1])
                return
            # O DuckDB só atende a própria tela, pela origem do pedido. A nossa vira a dele; a de
            # qualquer outro site passa como veio, e ele recusa.
            cabecalhos = {n: v.replace(fora, dentro, 1) if n.lower() in ("origin", "referer") and
                          (v == fora or v.startswith(fora + "/")) else v
                          for n, v in self.headers.items() if n.lower() not in DA_CONEXAO}
            corpo = self.rfile.read(int(self.headers.get("Content-Length") or 0)) or None
            conexao = http.client.HTTPConnection("localhost", porta_de_dentro)
            try:
                conexao.request(self.command, self.path, corpo, cabecalhos)
                resposta = conexao.getresponse()
                self.send_response(resposta.status)
                for nome, valor in resposta.getheaders():
                    if nome.lower() not in DA_CONEXAO:
                        self.send_header(nome, valor)
                # Aos pedaços, conforme chega: o DuckDB avisa a tela por uma resposta que não termina.
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                while pedaco := resposta.read1(65536):
                    self.wfile.write(b"%x\r\n%b\r\n" % (len(pedaco), pedaco))
                    self.wfile.flush()
                self.wfile.write(b"0\r\n\r\n")
            except (OSError, http.client.HTTPException):
                self.close_connection = True   # a aba fechou, ou o caderno está fechando
            finally:
                conexao.close()

        do_GET = do_POST = repassar

        def log_message(self, *_: object) -> None:
            pass

    servidor = ThreadingHTTPServer(("127.0.0.1", porta), Repasse)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()


# A data no começo de um valor: depois da barra da tabela, ou de `coluna = ` (.mode line). No meio de
# um texto ou de um link ela fica como está. O DuckDB põe códigos de cor antes do valor.
COR = rb"(?:\x1b\[[\d;]*m)*"
FICHA = rb"^\s*" + COR + rb"\w*" + COR + rb"\s*="
DATA = re.compile(rb"((?:\xe2\x94\x82|" + FICHA + rb")(?:\s|\x1b\[[\d;]*m)*)(\d{4})-(\d\d)-(\d\d)(?![\w-])", re.MULTILINE)
# O fim de um pedaço que pode estar com a data (ou a própria barra, que tem 3 bytes) pela metade
PELA_METADE = re.compile(rb"\xe2(?:\x94(?:\x82|$)|$)|" + FICHA + rb"\s*" + COR + rb"[\d-]{0,10}$")


def trocar(texto: bytes) -> bytes:
    """A data brasileira tem o mesmo tamanho da americana, então a tabela não desalinha."""
    return DATA.sub(rb"\1\4/\3/\2", texto)


def terminal(comando: list[str]) -> int:
    """Roda o DuckDB como se fosse direto no Terminal, trocando a data nos resultados."""
    guardado = b""

    def tamanho(fd: int) -> None:
        try:
            fcntl.ioctl(fd, termios.TIOCSWINSZ, fcntl.ioctl(sys.stdout.fileno(), termios.TIOCGWINSZ, b"\0" * 8))
        except OSError:
            pass

    def ler(fd: int) -> bytes:
        nonlocal guardado
        if signal.getsignal(signal.SIGWINCH) in (signal.SIG_DFL, None):
            tamanho(fd)
            signal.signal(signal.SIGWINCH, lambda *_: tamanho(fd))
        while True:
            lido = os.read(fd, 65536)
            texto = guardado + lido
            corte = texto.rfind(b"\n") + 1
            if lido and PELA_METADE.search(texto[corte:]):   # espera o resto da linha
                texto, guardado = texto[:corte], texto[corte:]
            else:
                guardado = b""
            if texto:
                return trocar(texto)
            if not lido:   # o DuckDB fechou; sem o erro, o Python 3.9 ficaria esperando uma tecla
                raise OSError

    return os.waitstatus_to_exitcode(pty.spawn(comando, ler)) if sys.stdout.isatty() else os.spawnvp(
        os.P_WAIT, comando[0], comando)


if __name__ == "__main__":
    sys.exit(terminal(sys.argv[1:]))
