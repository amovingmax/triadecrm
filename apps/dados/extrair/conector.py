"""Cliente mínimo do conector do Tríade (MCP por HTTP), só leitura.

A chave não é copiada: é lida na hora do ~/.claude.json, onde o Claude Code já a guarda,
e nunca é impressa. Tudo o que passa por aqui fica registrado no CRM em nome do dono da chave.
"""
from __future__ import annotations

import json
import os
import urllib.request

SERVIDOR = os.environ.get("TRIADE_MCP_SERVIDOR", "triade-imova")
SO_LEITURA = {"ler_tabela", "listar_tabelas", "rodar_consulta", "listar_consultas", "quem_sou"}


def _config() -> tuple[str, str]:
    with open(os.path.expanduser("~/.claude.json")) as f:
        cfg = json.load(f)["mcpServers"][SERVIDOR]
    return cfg["url"], cfg["headers"]["Authorization"]


class RespostaCortada(RuntimeError):
    """O conector corta a resposta em ~100 mil caracteres: peça páginas menores."""


class Conector:
    def __init__(self) -> None:
        self.url, self._auth = _config()
        self.sessao: str | None = None
        self._id = 0
        self._chamar("initialize", {
            "protocolVersion": "2025-06-18",
            "capabilities": {},
            "clientInfo": {"name": "triade-analytics", "version": "0.1"},
        })
        self._chamar("notifications/initialized", None, notificacao=True)

    def _chamar(self, metodo: str, params, notificacao: bool = False):
        corpo: dict = {"jsonrpc": "2.0", "method": metodo}
        if params is not None:
            corpo["params"] = params
        if not notificacao:
            self._id += 1
            corpo["id"] = self._id
        cab = {
            "Authorization": self._auth,
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self.sessao:
            cab["Mcp-Session-Id"] = self.sessao
        req = urllib.request.Request(self.url, data=json.dumps(corpo).encode(), headers=cab)
        with urllib.request.urlopen(req, timeout=120) as r:
            self.sessao = r.headers.get("Mcp-Session-Id") or self.sessao
            bruto = r.read().decode()
        if notificacao or not bruto.strip():
            return None
        if bruto.lstrip().startswith("{"):
            msg = json.loads(bruto)
        else:  # resposta em SSE: pega a última linha "data:"
            linhas = [l[5:].strip() for l in bruto.splitlines() if l.startswith("data:")]
            msg = json.loads(linhas[-1])
        if "error" in msg:
            raise RuntimeError(f"{metodo}: {msg['error']}")
        return msg["result"]

    def ferramenta(self, nome: str, args: dict) -> dict:
        if nome not in SO_LEITURA:
            raise PermissionError(f"{nome} não é de leitura; o pipeline só lê")
        res = self._chamar("tools/call", {"name": nome, "arguments": args})
        if res.get("isError"):
            raise RuntimeError(f"{nome}: {res['content']}")
        if "structuredContent" in res:
            return res["structuredContent"]
        texto = res["content"][0]["text"]
        try:
            return json.loads(texto)
        except json.JSONDecodeError as e:
            raise RespostaCortada(f"{nome}: resposta cortada em {len(texto)} caracteres") from e
