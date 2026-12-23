"""Título e link dos anúncios à venda, e quais o próprio título tira da comparação de preço.

O armazém não guarda título nem link. Eles vêm do conector do Tríade (só leitura) e ficam em
dados/titulos_dos_anuncios.json. A primeira vez lê a base toda; depois, só os anúncios novos.
Daí sai dados/anuncios_fora_da_conta.csv, que a consultas/oportunidades.sql usa.
"""
from __future__ import annotations

import csv
import json
import re
import sys
from datetime import datetime, timedelta, timezone

from comum import RAIZ

TITULOS = RAIZ / "dados" / "titulos_dos_anuncios.json"
FORA = RAIZ / "dados" / "anuncios_fora_da_conta.csv"

VARIOS = r"casas|chal[eé]s|apartamentos|kitnets?|kit ?nets?|resid[eê]ncias|lotes|flats|su[ií]tes independentes"
REGRAS = [
    ("título sem sentido (\"Dse\", \"Fder\"): cadastro malfeito", r"^[defrsw]{2,5}$"),
    ("lançamento: o preço é só o mínimo", r"\ba partir d|\ba partir r\$|na planta|em constru[cç][aã]o|lan[cç]amento"),
    ("venda da Caixa ou leilão", r"venda direta|leil[aã]o"),
    ("vários imóveis num anúncio só",
     rf"\b(?:[2-9]|\d\d|duas|dois|tr[eê]s|quatro|cinco|seis)\s+(?:{VARIOS})\b|\bkit ?nets?\b|\bchal[eé]s\b|"
     r"\blotes\b|(?<!para )(?<!potencial )\bpousada\b"),
    ("fica em outra cidade",
     r"(?:\bem |[,/-] ?)(?:maca[ií]ba|s[aã]o gon[cç]alo do amarante|cear[aá]-mirim|goianinha|jo[aã]o pessoa|"
     r"s[aã]o jos[eé] de mipibu|monte alegre)\b"),
]


def motivo(titulo: str | None) -> str | None:
    """Por que o título tira o anúncio da comparação. None = fica."""
    texto = (titulo or "").strip().lower()
    return next((nome for nome, regra in REGRAS if re.search(regra, texto)), None)


def atualizar() -> dict[str, dict]:
    """{codigo: {url, titulo}}. Sem internet, sem chave ou CRM fora, vale o que já estava guardado."""
    try:
        guardado = json.loads(TITULOS.read_text())
    except (OSError, ValueError):
        guardado = {"lido_ate": None, "anuncios": {}}
    anuncios = guardado["anuncios"]
    filtros = {"modo": "venda"}
    if guardado["lido_ate"]:
        filtros["primeira_vez_visto.de"] = guardado["lido_ate"]
    inicio = datetime.now(timezone.utc)
    try:
        from conector import Conector, RespostaCortada
        conector = Conector(espera_s=20)
        limite, pagina, novos = 250, 1, {}
        while pagina:
            try:
                resposta = conector.ferramenta("ler_tabela", {
                    "nome": "mercado_anuncios", "colunas": ["id", "url", "titulo"], "filtros": filtros,
                    "ordem": "id", "limite": limite, "pagina": pagina})
            except RespostaCortada:
                if limite <= 50:
                    raise
                limite, pagina, novos = limite // 2, 1, {}
                continue
            novos.update({a["id"]: {"url": a["url"], "titulo": a["titulo"]} for a in resposta["dados"]})
            pagina = resposta.get("proxima_pagina")
        anuncios.update(novos)
        # Um dia de folga: um anúncio pode entrar no banco enquanto se lê.
        guardado["lido_ate"] = (inicio - timedelta(days=1)).isoformat()
        TITULOS.write_text(json.dumps(guardado, ensure_ascii=False))
    except Exception as erro:
        print(f"Não deu para buscar títulos e links novos agora ({type(erro).__name__}).", file=sys.stderr)
    with FORA.open("w", newline="") as arquivo:
        escrever = csv.writer(arquivo)
        escrever.writerow(["codigo", "motivo"])
        escrever.writerows((c, m) for c, a in sorted(anuncios.items()) if (m := motivo(a["titulo"])))
    return anuncios
