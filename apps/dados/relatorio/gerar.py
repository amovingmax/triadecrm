"""L do ETL: lê a camada ouro e escreve duas páginas que abrem no navegador, sem servidor:
relatorio/mercado.html (giro e preço) e relatorio/atendimento.html (lead, resposta, visita e fechamento).

    .venv/bin/python relatorio/gerar.py
"""
from __future__ import annotations

import html
import os
import pathlib

import duckdb

RAIZ = pathlib.Path(__file__).resolve().parent.parent
BANCO = RAIZ / os.environ.get("DADOS_ARMAZEM", "dados/triade.duckdb")
PASTA = RAIZ / "relatorio"

NOME_TIPO = {
    "apartamento": "Apartamento", "casa": "Casa", "casa_condominio": "Casa em condomínio",
    "terreno": "Terreno", "terreno_condominio": "Terreno em condomínio", "loja": "Loja",
    "sala": "Sala", "galpao": "Galpão", "gleba": "Gleba", "predio": "Prédio",
}
ORDEM_FAIXA = ["abaixo dos parecidos", "na média", "acima dos parecidos"]
e = html.escape

ESTILO = """.viz-root {
  color-scheme: light;
  --surface-1: #ffffff; --surface-2: #f4f4f2; --text-primary: #191919;
  --text-secondary: #666666; --grid: #e4e4e0; --series-1: #257de0;
}
@media (prefers-color-scheme: dark) {
  .viz-root {
    color-scheme: dark;
    --surface-1: #191919; --surface-2: #232323; --text-primary: #efefef;
    --text-secondary: #9c9c9c; --grid: #333333; --series-1: #338ced;
  }
}
* { box-sizing: border-box; }
body { margin: 0; }
.viz-root { background: var(--surface-1); color: var(--text-primary);
  font: 15px/1.5 -apple-system, system-ui, sans-serif; min-height: 100vh; }
main { max-width: 860px; margin: 0 auto; padding: 32px 20px 64px; }
h1 { font-size: 24px; margin: 0 0 4px; }
h2 { font-size: 18px; margin: 40px 0 4px; }
h3 { font-size: 14px; margin: 16px 0 6px; font-weight: 600; }
.sub { color: var(--text-secondary); margin: 0 0 12px; }
.herois { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-top: 24px; }
.heroi { background: var(--surface-2); border-radius: 10px; padding: 16px; }
.heroi b { display: block; font-size: 32px; line-height: 1.1; }
.heroi span { color: var(--text-secondary); font-size: 13px; }
.cab, .linha { display: grid; grid-template-columns: minmax(150px, 34%) 1fr 48px 52px; gap: 10px; align-items: center; }
.cab { color: var(--text-secondary); font-size: 12px; border-bottom: 1px solid var(--grid); padding-bottom: 4px; }
.linha { padding: 3px 0; position: relative; outline: none; }
.linha:hover, .linha:focus { background: var(--surface-2); }
.rotulo { font-size: 13px; }
.trilho { height: 14px; }
.barra { display: block; height: 100%; background: var(--series-1); border-radius: 0 4px 4px 0; min-width: 2px; }
.valor { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
.n { text-align: right; color: var(--text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.linha:hover::after, .linha:focus::after { content: attr(data-dica); position: absolute; left: 34%; top: 100%;
  z-index: 2; background: var(--text-primary); color: var(--surface-1); font-size: 12px;
  padding: 4px 8px; border-radius: 6px; white-space: nowrap; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
td, th { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--grid); }
td:not(:first-child), th:not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; }
.aviso { background: var(--surface-2); border-radius: 10px; padding: 12px 16px; font-size: 14px; }
.aviso li { margin: 4px 0; }
.pequena { color: var(--text-secondary); font-size: 11px; margin-left: 6px; }
nav { font-size: 13px; margin-bottom: 20px; }
nav a { color: var(--series-1); }
"""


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


def num(x: float | None, casas: int = 0) -> str:
    if x is None:
        return "–"
    return f"{x:,.{casas}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def barra_taxa(rotulo: str, taxa: float | None, maduros: int, visitas: int, maximo: float, pequena: bool) -> str:
    valor = taxa or 0
    largura = 0 if not maximo else valor / maximo * 100
    dica = f"{maduros} leads com a janela completa · {visitas} marcaram visita"
    aviso = '<span class="pequena">amostra pequena</span>' if pequena else ""
    return (
        f'<div class="linha" tabindex="0" data-dica="{e(dica)}">'
        f'<span class="rotulo">{e(rotulo)}{aviso}</span>'
        f'<span class="trilho"><span class="barra" style="width:{largura:.1f}%"></span></span>'
        f'<span class="valor">{"–" if taxa is None else pct(taxa)}</span>'
        f'<span class="n">{maduros}</span></div>'
    )


def atendimento(con) -> None:
    canais = con.sql("""
        select canal_nome, leads, leads_maduros, visitas_na_janela, taxa_visita, amostra_pequena, canal
        from ouro.lead_para_visita_por_canal order by ordem
    """).fetchall()
    faixas = con.sql("""
        select faixa_resposta, leads, leads_maduros, visitas_na_janela, taxa_visita, mediana_minutos,
               pct_ia, amostra_pequena
        from ouro.tempo_de_resposta_x_visita order by ordem
    """).fetchall()
    fechar = con.sql("""
        select canal_nome, leads, fechados, taxa_fechamento, p25_dias, mediana_dias, p75_dias, canal
        from ouro.dias_ate_fechar order by ordem
    """).fetchall()
    janela = 14
    parceiros = con.sql("""
        select perfil, count(*) from ouro.fato_lead where not e_cliente group by 1 order by 2 desc
    """).fetchall()
    nome_perfil = {"colaborador": "corretor ou colaborador", "proprietario": "proprietário",
                   "inquilino": "inquilino", "sem_tag": "parceiro sem tag"}
    fora = sum(n for _, n in parceiros)
    detalhe = ", ".join(f"{n} {nome_perfil.get(p, p)}" for p, n in parceiros)
    sub_parceiros = (
        f" Fora das métricas: {fora} chegada{'s' if fora > 1 else ''} de Parceiros ({detalhe})." if fora else
        " Nenhum Parceiro entre os leads: marque corretor, proprietário e inquilino como Parceiro no CRM."
    )
    base = con.sql("""
        select metrica, recorte, unidade, valor_base, dia_base, valor_atual, dia_atual, medicoes
        from ouro.linha_de_base
        where recorte in ('total', 'venda · apartamento', 'aluguel · apartamento')
        order by metrica, recorte
    """).fetchall()
    total = next(c for c in canais if c[6] == "total")
    total_f = next(f for f in faixas if f[0] == "total")
    total_x = next(f for f in fechar if f[7] == "total")

    nome_metrica = {
        "lead_para_visita": "Lead que marca visita", "tempo_de_resposta_x_visita": "Visita (pelas faixas de resposta)",
        "minutos_ate_resposta": "Minutos até a 1ª resposta", "dias_ate_fechar": "Dias até fechar",
        "taxa_de_fechamento": "Lead que fecha", "giro_do_mercado": "Giro do mercado",
    }

    def valor(v, unidade):
        return pct(v) if unidade == "proporção" else f"{num(v, 1)} {unidade}"

    linhas_base = "".join(
        f"<tr><td>{e(nome_metrica.get(m, m))}{'' if r == 'total' else ' · ' + e(r)}</td>"
        f"<td>{valor(vb, u)} <span class='pequena'>{dia(db)}</span></td>"
        f"<td>{valor(va, u)} <span class='pequena'>{dia(da)}</span></td><td>{n}</td></tr>"
        for m, r, u, vb, db, va, da, n in base if m != "tempo_de_resposta_x_visita"
    )

    if total[1] == 0:
        corpo = """<p class="aviso">Ainda não há leads no armazém. A extração pelo conector só traz o mercado;
        o atendimento vem da extração pelo banco (usuário <code>analitica_leitura</code>).</p>"""
    else:
        por_canal = [c for c in canais if c[6] != "total"]
        maximo = max((c[4] or 0 for c in por_canal), default=0)
        linhas_canal = "".join(barra_taxa(c[0], c[4], c[2], c[3], maximo, c[5]) for c in por_canal)
        por_faixa = [f for f in faixas if f[0] != "total"]
        maximo_f = max((f[4] or 0 for f in por_faixa), default=0)
        linhas_faixa = "".join(barra_taxa(f[0], f[4], f[2], f[3], maximo_f, f[7]) for f in por_faixa)
        tabela_fechar = "".join(
            f"<tr><td>{e(x[0])}</td><td>{x[1]}</td><td>{x[2]}</td>"
            f"<td>{num(x[5], 1)}</td><td>{'–' if x[4] is None else f'{num(x[4], 1)} a {num(x[6], 1)}'}</td></tr>"
            for x in fechar
        )
        heroi_fechar = (
            f"<b>{num(total_x[5], 1)} dias</b><span>da chegada até fechar (mediana de {total_x[2]} fechamentos)</span>"
            if total_x[2] else
            "<b>sem base</b><span>nenhum fechamento registrado ainda: marque o desfecho \"fechou\" na conversa</span>"
        )
        corpo = f"""
<div class="herois">
  <div class="heroi"><b>{"–" if total[4] is None else pct(total[4])}</b><span>dos leads marcaram visita em até {janela} dias ({total[2]} leads com a janela completa)</span></div>
  <div class="heroi"><b>{num(total_f[5], 0)} min</b><span>até a primeira resposta (mediana); {pct(total_f[6])} das primeiras respostas foram da IA</span></div>
  <div class="heroi">{heroi_fechar}</div>
</div>

<h2>Que canal traz quem visita?</h2>
<p class="sub">Leads que marcaram visita (pedido aprovado da IA, Agenda ou reunião presencial) em até {janela} dias
da chegada. Só contam os leads que já tiveram os {janela} dias inteiros.</p>
<div class="cab"><span>Canal</span><span></span><span>Visita</span><span>Leads*</span></div>
{linhas_canal}

<h2>Responder rápido faz visitar mais?</h2>
<p class="sub">A mesma taxa, pelo tempo até a primeira resposta da casa (IA, equipe ou automática).</p>
<div class="cab"><span>Primeira resposta</span><span></span><span>Visita</span><span>Leads*</span></div>
{linhas_faixa}

<h2>Quanto tempo até fechar</h2>
<table><thead><tr><th>Canal</th><th>Leads</th><th>Fecharam</th><th>Dias (mediana)</th><th>Metade fecha entre</th></tr></thead>
<tbody>{tabela_fechar}</tbody></table>

<h2>Linha de base</h2>
<p class="sub">O primeiro valor medido de cada métrica e o de agora. A série inteira fica em
<code>ouro.serie_das_metricas</code>, uma medição por rodada.</p>
<table><thead><tr><th>Métrica</th><th>Base</th><th>Agora</th><th>Medições</th></tr></thead>
<tbody>{linhas_base}</tbody></table>

<h2>Como ler</h2>
<div class="aviso"><ul>
<li><b>Lead é cada chegada</b> de uma conversa (a mesma pessoa pode chegar duas vezes). Conversas de teste ficam de fora.</li>
<li><b>Só Clientes contam.</b> Quem está como Parceiro no CRM (corretor ou colaborador, proprietário, inquilino) fica fora das métricas.</li>
<li><b>Visita só conta se estiver no CRM:</b> pedido aprovado, tarefa de visita na Agenda ou reunião presencial. Visita combinada só no celular não aparece.</li>
<li><b>A faixa rápida é quase toda da IA.</b> Comparar faixas compara jeitos de atender, não pessoas.</li>
<li><b>Leads*</b> nos gráficos são só os que já tiveram os {janela} dias inteiros.</li>
<li>Grupos com menos de 30 leads com a janela completa vêm marcados como amostra pequena: servem de pista, não de conclusão.</li>
</ul></div>"""

    pagina = f"""<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Atendimento da Imova · lead, visita e fechamento</title>
<style>
{ESTILO}</style></head>
<body class="viz-root"><main>
<nav><a href="mercado.html">Mercado</a> · Atendimento</nav>
<h1>Atendimento da Imova: do lead à visita</h1>
<p class="sub">{num(total[1])} leads de clientes no armazém.{e(sub_parceiros)}</p>
{corpo}
</main></body></html>
"""
    (PASTA / "atendimento.html").write_text(pagina, encoding="utf-8")


def main() -> None:
    con = duckdb.connect(str(BANCO), read_only=True)
    de, ate = con.sql("select min(de), min(ate) from ouro.giro_do_mercado").fetchone()

    tipos = con.sql("""
        select modo, sub, no_ar_no_inicio, sairam, pct_sairam, no_mercado_no_inicio,
               case when concentrado then regiao_principal end, pct_regiao_principal
        from ouro.giro_do_mercado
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
    total, no_ar = con.sql("select count(*), count(*) filter (where no_ar) from ouro.fato_anuncio").fetchone()

    def giro(modo, sub):
        return next((t for t in tipos if t[0] == modo and t[1] == sub), None)

    def onde(t) -> str:
        """Mais da metade dos acompanhados é de uma região só? Diz qual, junto do número."""
        return f" ({pct(t[7])} são de {t[6]})" if t[6] else ""

    dias = (ate - de).days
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
        barra(f"{NOME_TIPO.get(t[1], t[1])} · {t[0]}{onde(t)}", t[4], t[2], t[3], maximo_t) for t in tipos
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
{ESTILO}</style></head>
<body class="viz-root"><main>
<nav>Mercado · <a href="atendimento.html">Atendimento</a></nav>
<h1>Mercado da Imova: giro e preço</h1>
<p class="sub">Anúncios de terceiros coletados pelo Cientista. Janela de {de:%d/%m/%Y} a {ate:%d/%m/%Y}
({dias} dias). {num(total)} anúncios distintos desde o começo da coleta, sem repetidos e sem os da Imova;
{num(no_ar)} estão no ar.</p>

<div class="herois">
  <div class="heroi"><b>{pct(ap_aluguel[4])}</b><span>dos apartamentos para alugar acompanhados saíram do ar em {dias} dias{e(onde(ap_aluguel))}</span></div>
  <div class="heroi"><b>{pct(ap_venda[4])}</b><span>dos apartamentos à venda acompanhados saíram do ar no mesmo período{e(onde(ap_venda))}</span></div>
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
<li><b>Só entram buscas completas.</b> O Cientista só marca a saída quando a busca no portal veio inteira; numa busca cortada, sumir não quer dizer sair. Por isso o giro acompanha só uma parte dos anúncios: {num(ap_venda[2])} dos {num(ap_venda[5])} apartamentos à venda, por exemplo. Onde uma região só pesa mais que a metade, o nome dela vem junto.</li>
<li><b>A janela tem sempre {dias} dias</b> e anda a cada coleta, para dar para comparar um relatório com o outro. É curta para a venda, que gira devagar: use para comparar os tipos entre si.</li>
<li>Grupos com menos de 30 anúncios ficam de fora.</li>
</ul></div>
</main></body></html>
"""
    (PASTA / "mercado.html").write_text(pagina, encoding="utf-8")
    atendimento(con)
    print(f"relatório: {PASTA / 'mercado.html'} e {PASTA / 'atendimento.html'}")


if __name__ == "__main__":
    main()
