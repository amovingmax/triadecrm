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
    def __init__(self, espera_s: int = 120) -> None:
        self.url, self._auth = _config()
        self.espera_s = espera_s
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
        with urllib.request.urlopen(req, timeout=self.espera_s) as r:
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


# As tabelas do mercado que o conector lê, só com estas colunas (as mesmas das views de `analitica`).
MERCADO: dict[str, list[str]] = {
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


def ler_tudo(c: "Conector", tabela: str, colunas: list[str], limite: int = 1000) -> list[dict]:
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
