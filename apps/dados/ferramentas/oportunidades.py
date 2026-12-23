"""Imóveis à venda abaixo do preço normal, no Terminal.

    lab oportunidades               os 10 primeiros
    lab oportunidades pipa casa     só os que têm essas palavras (região, bairro, cidade ou tipo)
    lab oportunidades todas         a lista inteira
    lab oportunidades abrir 3       abre o anúncio 3 no navegador
    lab oportunidades painel        o painel no navegador, com as médias de cada região (painel/paginas/oportunidades.py)

A regra mora em consultas/oportunidades.sql. Aqui só se mostra o resultado, junto com:
  - o link, que vem com o título do anúncio (ferramentas/titulos.py);
  - o que já foi conferido no anúncio, em dados/oportunidades_conferidas.csv (codigo, conferido_em,
    decisao, area_certa, preco_certo, nota). decisao: ok (vai para o começo), duvida (para o fim) ou
    descartar (sai da conta). area_certa e preco_certo, quando preenchidos, valem mais que os do site;
    se o anúncio se contradiz, vale o número menos favorável.

Páginas do Chaves na Mão não podem ser abertas por robô (condição da fonte, em mercado_fontes): só uma
pessoa, no navegador, ou o servidor oficial do portal.
"""
from __future__ import annotations

import csv
import os
import subprocess
import sys
import textwrap
import unicodedata
from datetime import datetime, timedelta

import duckdb

from foto import FUSO, RAIZ, fotografar, recado  # também põe extrair/ no caminho
from titulos import atualizar

REGRA = RAIZ / "consultas" / "oportunidades.sql"
CONFERIDAS = RAIZ / "dados" / "oportunidades_conferidas.csv"
COLUNAS = ["codigo", "conferido_em", "decisao", "area_certa", "preco_certo", "nota"]
QUANTOS = 10
DIAS_DE_NOVO = 7
LARGURA = 96

TIPOS = {
    "apartamento": "Apartamento", "casa": "Casa", "casa_condominio": "Casa em condomínio",
    "terreno": "Terreno", "terreno_condominio": "Terreno em condomínio", "gleba": "Gleba",
    "loja": "Loja", "sala": "Sala", "galpao": "Galpão", "predio": "Prédio",
}
COR = sys.stdout.isatty() and "NO_COLOR" not in os.environ


def pintar(texto: str, codigo: str) -> str:
    return f"\033[{codigo}m{texto}\033[0m" if COR else texto


def simples(texto: str) -> str:
    """Sem acento e em minúsculas, para "petropolis" achar "Petrópolis"."""
    sem = unicodedata.normalize("NFD", texto).encode("ascii", "ignore").decode()
    return sem.lower().replace("_", " ")


def reais(valor) -> str:
    valor = float(valor)
    sinal, valor = ("-" if valor < 0 else ""), abs(valor)
    if valor >= 999_500:
        return f"{sinal}R$ {valor / 1e6:.2f} mi".replace(".", ",")
    return f"{sinal}R$ {round(valor / 1000)} mil"


def consultar(foto, consulta: str) -> list[dict]:
    with duckdb.connect(str(foto), read_only=True) as con:
        con.execute("set TimeZone = 'America/Fortaleza'")
        con.execute(f"set file_search_path = '{RAIZ}'")  # a regra lê dados/*.csv; o painel roda em outra pasta
        cursor = con.execute(consulta)
        nomes = [coluna[0] for coluna in cursor.description]
        return [dict(zip(nomes, linha)) for linha in cursor.fetchall()]


def comparaveis(foto) -> list[dict]:
    """Os anúncios à venda que entram na conta, já corrigidos e sem repetidos: a base das médias da região."""
    base, marca, _ = REGRA.read_text().partition("-- fim da base limpa")
    if not marca:
        raise ValueError(f"Falta a linha '-- fim da base limpa' em {REGRA}")
    return consultar(foto, f"""{base.rstrip().rstrip(",")}
        select codigo_do_anuncio, regiao, tipo_do_imovel, area_em_m2::double as area_em_m2,
               preco::double as preco, preco_por_m2::double as preco_por_m2
        from anuncios""")


def buscar(foto) -> list[dict]:
    regra = REGRA.read_text().strip().rstrip(";")
    return consultar(foto, f"""
        select regra.*, anuncio.bairro, anuncio.cidade
        from ({regra}) as regra
        join bronze.mercado_anuncios as anuncio on anuncio.id = regra.codigo_do_anuncio
        order by regra.sobra_no_pior_caso / regra.preco desc, regra.codigo_do_anuncio""")


def ler_conferidas() -> dict[str, dict]:
    if not CONFERIDAS.exists():  # a regra lê este arquivo: sem conferência, ele nasce vazio
        CONFERIDAS.write_text(",".join(COLUNAS) + "\n")
    with CONFERIDAS.open(newline="") as arquivo:
        return {linha["codigo"]: linha for linha in csv.DictReader(arquivo)}


def numerar(imoveis: list[dict], conferidas: dict[str, dict]) -> list[dict]:
    """Conferidos, depois sem conferir, e os duvidosos no fim. O número não muda com o filtro."""
    for imovel in imoveis:
        imovel["conferida"] = conferidas.get(imovel["codigo_do_anuncio"], {})
        imovel["duvida"] = imovel["conferida"].get("decisao") == "duvida"
    # A ordem da regra continua dentro de cada grupo.
    imoveis.sort(key=lambda imovel: (imovel["duvida"], not imovel["conferida"]))
    for numero, imovel in enumerate(imoveis, 1):
        imovel["numero"] = numero
    return imoveis


def cartao(imovel: dict, link: str | None) -> str:
    tipo = TIPOS.get(imovel["tipo_do_imovel"], imovel["tipo_do_imovel"])
    area = f"{float(imovel['area_em_m2']):,.0f}".replace(",", ".")
    selos = ""
    if imovel["visto_pela_primeira_vez_em"] >= datetime.now(FUSO) - timedelta(days=DIAS_DE_NOVO):
        selos += "  " + pintar("NOVO", "1;36")
    if imovel["vezes_que_baixou_o_preco"]:
        selos += "  " + pintar("BAIXOU O PREÇO", "1;36")
    normal = float(imovel["preco_por_m2_dos_parecidos"]) * float(imovel["area_em_m2"])
    pior, melhor = imovel["sobra_no_pior_caso"], imovel["sobra_antes_da_reforma"]
    titulo = pintar(f"{imovel['numero']:>3}  {tipo} · {imovel['regiao']} · {area} m²", "1")
    abaixo = pintar(f"{float(imovel['porcentagem_abaixo_dos_parecidos']):.0f}% abaixo", "1;32")
    linhas = [
        f"{titulo}   {abaixo}{selos}",
        f"     Pede {reais(imovel['preco'])}. Parecidos pedem cerca de {reais(normal)} "
        f"({imovel['quantos_parecidos']} comparados).",
        f"     Sobra estimada: de {reais(pior)} a {reais(melhor)}",
    ]
    conferida = imovel["conferida"]
    if conferida:
        dia = datetime.strptime(conferida["conferido_em"], "%Y-%m-%d")
        nota = f"{'Dúvida' if imovel['duvida'] else 'Conferido'} em {dia:%d/%m}: {conferida['nota']}"
        cor = "33" if imovel["duvida"] else "32"
    else:
        nota, cor = "Não conferido: abra o anúncio e veja se a área é da casa ou do terreno.", "2"
        if "terreno" in imovel["tipo_do_imovel"] or imovel["tipo_do_imovel"] in ("apartamento", "gleba"):
            nota = "Não conferido: abra o anúncio e confirme a área e o preço."
    linhas += [pintar(l, cor) for l in textwrap.wrap(nota, LARGURA, initial_indent=" " * 5,
                                                    subsequent_indent=" " * 5)]
    linhas.append("     " + (pintar(link, "4") if link else "(sem link)"))
    return "\n".join(linhas)


def abrir(imoveis: list[dict], pedido: list[str], anuncios: dict[str, dict]) -> None:
    if len(pedido) != 1 or not pedido[0].isdigit() or not 1 <= int(pedido[0]) <= len(imoveis):
        sys.exit(f"Diga o número do imóvel, de 1 a {len(imoveis)}. Exemplo: lab oportunidades abrir 3")
    imovel = imoveis[int(pedido[0]) - 1]
    link = anuncios.get(imovel["codigo_do_anuncio"], {}).get("url") or ""
    if not link.startswith(("https://", "http://")):
        sys.exit("Este anúncio está sem link.")
    print(cartao(imovel, link))
    subprocess.run(["open", link], check=True)


def main(palavras: list[str]) -> None:
    foto = fotografar("oportunidades")
    conferidas, anuncios = ler_conferidas(), atualizar()  # os dois arquivos que a regra lê
    imoveis = numerar(buscar(foto), conferidas)
    if palavras and simples(palavras[0]) == "abrir":
        abrir(imoveis, palavras[1:], anuncios)
        return

    todas = any(simples(p) in ("todas", "todos") for p in palavras)
    termos = [t for p in palavras for t in simples(p).split() if t not in ("todas", "todos")]
    achados = [i for i in imoveis if all(
        t in simples(" ".join(filter(None, (i["regiao"], i["bairro"], i["cidade"],
                                            i["tipo_do_imovel"], TIPOS.get(i["tipo_do_imovel"])))))
        for t in termos)]
    mostrar = achados if todas else achados[:QUANTOS]

    print(pintar("IMÓVEIS ABAIXO DO PREÇO NORMAL", "1"))
    print(recado(foto))
    if not achados:
        regioes = ", ".join(sorted({i["regiao"] for i in imoveis}))
        print(f"\nNenhum com \"{' '.join(termos)}\" agora. Regiões com oportunidade: {regioes or 'nenhuma'}.")
        return
    print(f"{len(achados)} {'com essas palavras' if termos else 'na lista'}, mostrando {len(mostrar)}. "
          f"{sum(bool(i['conferida']) for i in achados)} já conferidos.")
    for imovel in mostrar:
        print("\n" + cartao(imovel, anuncios.get(imovel["codigo_do_anuncio"], {}).get("url")))

    print("\n" + textwrap.fill(
        "Sobra: comprar pelo preço pedido e revender 10% abaixo dos parecidos mais baratos, já com 6% de "
        "corretagem e 5% de custos de compra. Não conta reforma, imposto nem tempo parado. Os parecidos "
        "são preços pedidos, e os dados não mostram idade nem estado do imóvel.", LARGURA))
    print("\nFiltrar: lab oportunidades pipa casa · Lista inteira: lab oportunidades todas · "
          "Abrir: lab oportunidades abrir 1\n"
          "No navegador, com as médias de cada região: lab oportunidades painel")


if __name__ == "__main__":
    main(sys.argv[1:])
