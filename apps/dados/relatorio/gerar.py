"""L do ETL: lê a camada ouro e escreve relatorio/mercado.html (abre no navegador, sem servidor).

    .venv/bin/python relatorio/gerar.py
"""
from __future__ import annotations

import html
import os
import pathlib

import duckdb

RAIZ = pathlib.Path(__file__).resolve().parent.parent
BANCO = RAIZ / os.environ.get("DADOS_ARMAZEM", "dados/triade.duckdb")
SAIDA = RAIZ / "relatorio" / "mercado.html"

NOME_TIPO = {
    "apartamento": "Apartamento", "casa": "Casa", "casa_condominio": "Casa em condomínio",
    "terreno": "Terreno", "terreno_condominio": "Terreno em condomínio", "loja": "Loja",
    "sala": "Sala", "galpao": "Galpão", "gleba": "Gleba", "predio": "Prédio",
}
ORDEM_FAIXA = ["abaixo dos parecidos", "na média", "acima dos parecidos"]
e = html.escape


def pct(x: float) -> str:
    return f"{x * 100:.0f}%".replace(".", ",")


def dia(d) -> str:
    return d.strftime("%d/%m")


def barra(rotulo: str, valor: float, n: int, sairam: int, maximo: float) -> str:
    largura = 0 if maximo == 0 else valor / maximo * 100
    dica = f"{n} anúncios no ar no início · {sairam} saíram ({pct(valor)})"
    return (
        f'<div class="linha" tabindex="0" data-dica="{e(dica)}">'
        f'<span class="rotulo">{e(rotulo)}</span>'
        f'<span class="trilho"><span class="barra" style="width:{largura:.1f}%"></span></span>'
        f'<span class="valor">{pct(valor)}</span>'
        f'<span class="n">{n}</span></div>'
    )


def main() -> None:
    con = duckdb.connect(str(BANCO), read_only=True)
    de, ate = con.sql("select min(de), min(ate) from ouro.giro_do_mercado").fetchone()

    tipos = con.sql("""
        select modo, sub, no_ar_no_inicio, sairam, pct_sairam from ouro.giro_do_mercado
        where recorte = 'tipo' and not amostra_pequena order by modo desc, no_ar_no_inicio desc
    """).fetchall()
    faixas = con.sql("""
        select modo, sub, faixa_preco, no_ar_no_inicio, sairam, pct_sairam from ouro.giro_do_mercado
        where recorte = 'tipo e faixa de preço' and not amostra_pequena
          and faixa_preco <> 'sem comparação'
    """).fetchall()
    regioes = con.sql("""
        select modo, sub, regiao, no_ar_no_inicio, sairam, pct_sairam from ouro.giro_do_mercado
        where recorte = 'região e tipo' and not amostra_pequena
        order by pct_sairam desc limit 12
    """).fetchall()
    quedas = con.sql("""
        select modo, sum(anuncios), sum(baixaram) from ouro.quedas_de_preco group by modo
    """).fetchall()
    quedas_tipo = con.sql("""
        select modo, sub, count(*) filter (where quedas_preco > 0) n,
               median(variacao_preco) filter (where quedas_preco > 0) q
        from ouro.fato_anuncio group by all having n >= 5 order by n desc
    """).fetchall()
    total = con.sql("select count(*) from ouro.fato_anuncio").fetchone()[0]

    def giro(modo, sub):
        return next((t for t in tipos if t[0] == modo and t[1] == sub), None)

    ap_aluguel = giro("aluguel", "apartamento")
    ap_venda = giro("venda", "apartamento")
    q_venda = next(q for q in quedas if q[0] == "venda")

    # Gráfico 1: por tipo, três barras (abaixo, na média, acima); só tipos com as três.
    grupos = {}
    for modo, sub, faixa, n, s, p in faixas:
        grupos.setdefault((modo, sub), {})[faixa] = (n, s, p)
    blocos = []
    maximo = max((p for *_, p in faixas), default=1)
    for (modo, sub), g in sorted(grupos.items(), key=lambda kv: (kv[0][0] != "aluguel", kv[0][1])):
        if len(g) < 3:
            continue
        linhas = "".join(barra(f, g[f][2], g[f][0], g[f][1], maximo) for f in ORDEM_FAIXA)
        blocos.append(
            f'<div class="grupo"><h3>{e(NOME_TIPO.get(sub, sub))} · {e(modo)}</h3>{linhas}</div>'
        )

    maximo_r = max((r[5] for r in regioes), default=1)
    linhas_regiao = "".join(
        barra(f"{r[2]} · {NOME_TIPO.get(r[1], r[1]).lower()} ({r[0]})", r[5], r[3], r[4], maximo_r)
        for r in regioes
    )
    maximo_t = max((t[4] for t in tipos), default=1)
    linhas_tipo = "".join(
        barra(f"{NOME_TIPO.get(t[1], t[1])} · {t[0]}", t[4], t[2], t[3], maximo_t) for t in tipos
    )
    tabela_quedas = "".join(
        f"<tr><td>{e(NOME_TIPO.get(s, s))} · {e(m)}</td><td>{n}</td><td>{pct(-q)}</td></tr>"
        for m, s, n, q in quedas_tipo
    )

    pagina = f"""<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mercado da Imova · giro e preço</title>
<style>
.viz-root {{
  color-scheme: light;
  --surface-1: #ffffff; --surface-2: #f4f4f2; --text-primary: #191919;
  --text-secondary: #666666; --grid: #e4e4e0; --series-1: #257de0;
}}
@media (prefers-color-scheme: dark) {{
  .viz-root {{
    color-scheme: dark;
    --surface-1: #191919; --surface-2: #232323; --text-primary: #efefef;
    --text-secondary: #9c9c9c; --grid: #333333; --series-1: #338ced;
  }}
}}
* {{ box-sizing: border-box; }}
body {{ margin: 0; }}
.viz-root {{ background: var(--surface-1); color: var(--text-primary);
  font: 15px/1.5 -apple-system, system-ui, sans-serif; min-height: 100vh; }}
main {{ max-width: 860px; margin: 0 auto; padding: 32px 20px 64px; }}
h1 {{ font-size: 24px; margin: 0 0 4px; }}
h2 {{ font-size: 18px; margin: 40px 0 4px; }}
h3 {{ font-size: 14px; margin: 16px 0 6px; font-weight: 600; }}
.sub {{ color: var(--text-secondary); margin: 0 0 12px; }}
.herois {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-top: 24px; }}
.heroi {{ background: var(--surface-2); border-radius: 10px; padding: 16px; }}
.heroi b {{ display: block; font-size: 32px; line-height: 1.1; }}
.heroi span {{ color: var(--text-secondary); font-size: 13px; }}
.cab, .linha {{ display: grid; grid-template-columns: minmax(150px, 34%) 1fr 48px 52px; gap: 10px; align-items: center; }}
.cab {{ color: var(--text-secondary); font-size: 12px; border-bottom: 1px solid var(--grid); padding-bottom: 4px; }}
.linha {{ padding: 3px 0; position: relative; outline: none; }}
.linha:hover, .linha:focus {{ background: var(--surface-2); }}
.rotulo {{ font-size: 13px; }}
.trilho {{ height: 14px; }}
.barra {{ display: block; height: 100%; background: var(--series-1); border-radius: 0 4px 4px 0; min-width: 2px; }}
.valor {{ text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }}
.n {{ text-align: right; color: var(--text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }}
.linha:hover::after, .linha:focus::after {{ content: attr(data-dica); position: absolute; left: 34%; top: 100%;
  z-index: 2; background: var(--text-primary); color: var(--surface-1); font-size: 12px;
  padding: 4px 8px; border-radius: 6px; white-space: nowrap; }}
table {{ border-collapse: collapse; width: 100%; font-size: 14px; }}
td, th {{ text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--grid); }}
td:not(:first-child), th:not(:first-child) {{ text-align: right; font-variant-numeric: tabular-nums; }}
.aviso {{ background: var(--surface-2); border-radius: 10px; padding: 12px 16px; font-size: 14px; }}
.aviso li {{ margin: 4px 0; }}
</style></head>
<body class="viz-root"><main>
<h1>Mercado da Imova: giro e preço</h1>
<p class="sub">Anúncios de terceiros coletados pelo Cientista. Janela de {dia(de)} a {dia(ate)} de 2026
({(ate - de).days} dias). {f"{total:,}".replace(",", ".")} anúncios distintos, sem repetidos e sem os da Imova.</p>

<div class="herois">
  <div class="heroi"><b>{pct(ap_aluguel[4])}</b><span>dos apartamentos para alugar saíram do ar em {(ate - de).days} dias</span></div>
  <div class="heroi"><b>{pct(ap_venda[4])}</b><span>dos apartamentos à venda saíram do ar no mesmo período</span></div>
  <div class="heroi"><b>{pct(q_venda[2] / q_venda[1])}</b><span>dos anúncios à venda baixaram o preço desde que foram vistos</span></div>
</div>

<h2>O preço muda o giro?</h2>
<p class="sub">Quanto saiu do ar, conforme o m² do anúncio em relação aos parecidos (mesma região, tipo e modo;
"na média" é até 10% para cima ou para baixo). Passe o mouse numa barra para ver as contas.</p>
<div class="cab"><span>Tipo e preço</span><span></span><span>Saíram</span><span>Anúncios</span></div>
{"".join(blocos)}

<h2>Giro por tipo</h2>
<div class="cab"><span>Tipo</span><span></span><span>Saíram</span><span>Anúncios</span></div>
{linhas_tipo}

<h2>Onde gira mais</h2>
<p class="sub">Região e tipo com pelo menos 30 anúncios no início da janela.</p>
<div class="cab"><span>Região · tipo (modo)</span><span></span><span>Saíram</span><span>Anúncios</span></div>
{linhas_regiao}

<h2>Quem baixou o preço</h2>
<table><thead><tr><th>Tipo</th><th>Baixaram</th><th>Queda mediana</th></tr></thead>
<tbody>{tabela_quedas}</tbody></table>

<h2>Como ler</h2>
<div class="aviso"><ul>
<li><b>Sair do ar não é venda.</b> Pode ser vendido, alugado, retirado pelo dono ou anúncio vencido. É o melhor sinal de giro que a coleta pública dá.</li>
<li><b>Só entram buscas completas.</b> O Cientista só marca a saída quando a busca no portal veio inteira; numa busca cortada, sumir não quer dizer sair.</li>
<li><b>Ainda é cedo para venda.</b> Com {(ate - de).days} dias, o aluguel já mostra o efeito do preço; a venda gira devagar e precisa de alguns meses de coleta.</li>
<li>Grupos com menos de 30 anúncios ficam de fora.</li>
</ul></div>
</main></body></html>
"""
    SAIDA.write_text(pagina, encoding="utf-8")
    print(f"relatório: {SAIDA}")


if __name__ == "__main__":
    main()
