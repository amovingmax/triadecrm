"""Oportunidades: imóveis à venda abaixo do preço normal, ao lado das médias da região.

A lista e a numeração são as mesmas do `lab oportunidades` (ferramentas/oportunidades.py), e a regra
mora em consultas/oportunidades.sql. As médias usam a mesma base limpa: sem lançamento "a partir de",
venda da Caixa, vários imóveis num anúncio só, repetido ou casa sem área construída.
"""
import altair as alt
import pandas as pd
import streamlit as st

from base import DESTAQUE, FOTO, NEUTRO, barras, num
from oportunidades import CONFERIDAS, REGRA, TIPOS, buscar, comparaveis, ler_conferidas, numerar
from titulos import atualizar

ESTE = "#d9822b"  # o imóvel escolhido; os parecidos usam a cor de destaque


@st.cache_data(show_spinner="Procurando imóveis abaixo do preço normal...")
def carregar(versao: tuple) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """versao muda com a foto, a regra ou uma conferência nova, e a conta se refaz."""
    conferidas, titulos = ler_conferidas(), atualizar()
    lista = []
    for o in numerar(buscar(FOTO), conferidas):
        link = titulos.get(o["codigo_do_anuncio"], {}).get("url") or ""
        lista.append({
            "numero": o["numero"], "codigo": o["codigo_do_anuncio"], "sub": o["tipo_do_imovel"],
            "regiao": o["regiao"], "area": float(o["area_em_m2"]), "preco": float(o["preco"]),
            "m2": float(o["preco_por_m2"]), "m2_parecidos": float(o["preco_por_m2_dos_parecidos"]),
            "parecidos": o["quantos_parecidos"], "abaixo": float(o["porcentagem_abaixo_dos_parecidos"]) / 100,
            "pior": float(o["sobra_no_pior_caso"]), "melhor": float(o["sobra_antes_da_reforma"]),
            "situacao": "Dúvida" if o["duvida"] else "Conferido" if o["conferida"] else "Sem conferir",
            "nota": o["conferida"].get("nota", ""),
            "link": link if link.startswith(("https://", "http://")) else None,
        })
    base = pd.DataFrame(comparaveis(FOTO)).rename(columns={
        "codigo_do_anuncio": "codigo", "tipo_do_imovel": "sub", "area_em_m2": "area", "preco_por_m2": "m2"})
    regioes = base.groupby(["regiao", "sub"], as_index=False).agg(
        anuncios=("codigo", "size"), preco_medio=("preco", "mean"), preco_meio=("preco", "median"),
        area_media=("area", "mean"), area_meio=("area", "median"),
        m2_medio=("m2", "mean"), m2_meio=("m2", "median"))
    imoveis = pd.DataFrame(lista)
    if not imoveis.empty:
        regioes = regioes.merge(imoveis.groupby(["regiao", "sub"], as_index=False).agg(
            oportunidades=("codigo", "size")), how="left", on=["regiao", "sub"])
        regioes["oportunidades"] = regioes["oportunidades"].fillna(0).astype(int)
        imoveis = imoveis.merge(regioes, how="left", on=["regiao", "sub"])
        imoveis["tipo"] = imoveis["sub"].map(TIPOS).fillna(imoveis["sub"])
    regioes["tipo"] = regioes["sub"].map(TIPOS).fillna(regioes["sub"])
    base["tipo"] = base["sub"].map(TIPOS).fillna(base["sub"])
    return imoveis, regioes, base


def reais(x: float) -> str:
    return f"{'-' if x < 0 else ''}R$\u00a0{num(abs(x))}"  # espaço que não quebra a linha


def contra(valor: float, media: float, media_escrita: str) -> str:
    diferenca = round(abs(valor / media - 1) * 100)
    if not diferenca:
        return f"Igual à média da região: {media_escrita}"
    return f"{diferenca}% {'abaixo' if valor < media else 'acima'} da média da região: {media_escrita}"


def quando(caminho) -> float:
    return caminho.stat().st_mtime if caminho.exists() else 0


st.title("Oportunidades")
st.caption("Imóveis à venda que pedem bem menos que os parecidos: mesma região, mesmo tipo e tamanho próximo. "
           "É uma lista para conferir, não para comprar direto.")
if not FOTO.exists():
    from foto import fotografar
    fotografar("painel")
todos, regioes, base = carregar((quando(FOTO), quando(REGRA), quando(CONFERIDAS)))
if todos.empty:
    st.info("Nenhum imóvel abaixo do preço normal agora.")
    st.stop()

f1, f2, f3 = st.columns([2, 2, 3])
regiao = f1.selectbox("Região", ["Todas"] + sorted(todos["regiao"].unique()))
tipo = f2.selectbox("Tipo de imóvel", ["Todos"] + sorted(todos["tipo"].unique()))
situacao = f3.radio("Situação", ["Todas", "Conferido", "Sem conferir", "Dúvida"], horizontal=True)
lista = todos[((todos.regiao == regiao) | (regiao == "Todas")) & ((todos.tipo == tipo) | (tipo == "Todos"))
              & ((todos.situacao == situacao) | (situacao == "Todas"))].reset_index(drop=True)
if lista.empty:
    st.info("Nenhuma oportunidade com esses filtros. Troque a região, o tipo ou a situação.")
else:
    c1, c2, c3 = st.columns(3)
    c1.metric("Oportunidades", num(len(lista)))
    c2.metric("Já conferidas", num((lista.situacao == "Conferido").sum()),
              help="O anúncio foi lido e a área e o preço batem. Só a matrícula e a visita provam.")
    c3.metric("Abaixo dos parecidos", f"{num(lista.abaixo.median() * 100)}%",
              help="O do meio da lista: metade está mais abaixo que isso, metade menos.")

    st.subheader("Cada imóvel ao lado da média da região")
    st.caption("Clique em um imóvel para ver os detalhes embaixo. A média é dos anúncios do mesmo tipo na região.")
    dinheiro = {"format": "localized", "step": 1}
    tabela = lista[["numero", "tipo", "regiao", "situacao", "preco", "preco_medio", "area", "area_media", "m2",
                    "m2_medio", "abaixo", "pior"]].copy()
    for coluna in ("preco", "preco_medio", "area", "area_media", "m2", "m2_medio", "pior"):
        tabela[coluna] = tabela[coluna].round().astype("int64")
    escolha = st.dataframe(
        tabela, hide_index=True, use_container_width=True, on_select="rerun", selection_mode="single-cell",
        height=min(420, 38 + 35 * len(tabela)), key=f"lista-{regiao}-{tipo}-{situacao}", column_config={
            "numero": st.column_config.NumberColumn("Nº", width=45, help="O mesmo do lab oportunidades abrir N"),
            "tipo": st.column_config.TextColumn("Imóvel", width=135),
            "regiao": st.column_config.TextColumn("Região", width=115),
            "situacao": st.column_config.TextColumn("Situação", width=95),
            "preco": st.column_config.NumberColumn("Pede (R$)", **dinheiro),
            "preco_medio": st.column_config.NumberColumn("Preço médio", help="Média da região, em R$", **dinheiro),
            "area": st.column_config.NumberColumn("Área (m²)", **dinheiro),
            "area_media": st.column_config.NumberColumn("Área média", help="Média da região, em m²", **dinheiro),
            "m2": st.column_config.NumberColumn("R$ por m²", **dinheiro),
            "m2_medio": st.column_config.NumberColumn("R$/m² médio", help="Média da região", **dinheiro),
            "abaixo": st.column_config.NumberColumn(
                "Abaixo", format="percent", help="Quanto o preço por m² está abaixo dos parecidos"),
            "pior": st.column_config.NumberColumn(
                "Sobra mínima", help="Em R$, revendendo pelo preço dos muito baratos", **dinheiro),
        })

    celulas = escolha.selection.cells
    linha = celulas[0][0] if celulas and celulas[0][0] < len(lista) else 0
    o = lista.iloc[linha]
    st.subheader(f"Nº {o.numero}: {o.tipo.lower()} em {o.regiao}")
    nota = o.nota[:1].upper() + o.nota[1:] or "Ninguém leu este anúncio ainda. Abra e confirme a área e o preço."
    st.markdown(f"**{o.situacao}.** {nota}".replace("$", "\\$"))
    for coluna, (rotulo, valor, explica) in zip(st.columns(4), [
        ("Pede", reais(o.preco), contra(o.preco, o.preco_medio, reais(o.preco_medio))),
        ("Área", f"{num(o.area)} m²", contra(o.area, o.area_media, f"{num(o.area_media)} m²")),
        ("Preço por m²", reais(o.m2), contra(o.m2, o.m2_medio, reais(o.m2_medio))),
        ("Preço por m² dos parecidos", reais(o.m2_parecidos), f"O do meio de {o.parecidos} de tamanho próximo"),
    ]):
        coluna.metric(rotulo, valor)
        coluna.caption(explica.replace("$", "\\$"))
    st.markdown(f"**Sobra estimada: de {reais(o.pior)} a {reais(o.melhor)}.**".replace("$", "\\$"))
    st.caption("Comprar pelo preço pedido e revender, já com 6% de corretagem e 5% de custos de compra. "
               "Não conta reforma, imposto nem tempo parado.")
    if o.link:
        st.link_button("Abrir o anúncio", o.link)

    vizinhos = base[(base.regiao == o.regiao) & (base["sub"] == o["sub"])].copy()
    vizinhos["grupo"] = "Outros da região"
    vizinhos.loc[vizinhos.area.between(o.area * 0.8, o.area * 1.25), "grupo"] = "Parecidos"
    vizinhos.loc[vizinhos.codigo == o.codigo, "grupo"] = "Este imóvel"
    # Um terreno de 19.000 m² espremeria todos os outros no canto: o gráfico para no dobro da área.
    perto = vizinhos[vizinhos.area <= o.area * 2].copy()
    perto["ordem"] = perto.grupo.map({"Outros da região": 0, "Parecidos": 1, "Este imóvel": 2})
    st.altair_chart(alt.Chart(perto.sort_values("ordem")).mark_circle(
        opacity=0.85, stroke="white", strokeWidth=1).encode(
        x=alt.X("area:Q", title="Área (m²)", axis=alt.Axis(format=",.0f")),
        y=alt.Y("preco:Q", title="Preço pedido (R$)", axis=alt.Axis(format=",.0f")),
        color=alt.Color("grupo:N", title="", legend=alt.Legend(orient="top"), scale=alt.Scale(
            domain=["Este imóvel", "Parecidos", "Outros da região"], range=[ESTE, DESTAQUE, NEUTRO])),
        size=alt.condition("datum.grupo == 'Este imóvel'", alt.value(260), alt.value(75)),
        tooltip=[alt.Tooltip("grupo:N", title="Grupo"), alt.Tooltip("preco:Q", title="Pede (R$)", format=",.0f"),
                 alt.Tooltip("area:Q", title="Área (m²)", format=",.0f"),
                 alt.Tooltip("m2:Q", title="R$ por m²", format=",.0f")],
    ).properties(height=360), use_container_width=True)
    fora = len(vizinhos) - len(perto)
    st.caption(f"Cada ponto é um anúncio de {o.tipo.lower()} em {o.regiao}. Quanto mais embaixo, mais barato para "
               "o tamanho." + (f" {fora} com mais do dobro da área não aparecem." if fora else ""))

st.divider()
st.subheader("Como é cada região")
nomes = sorted(regioes[regioes.anuncios >= 6]["tipo"].unique())
padrao = tipo if tipo in nomes else "Casa" if "Casa" in nomes else nomes[0]
qual = st.selectbox("Comparar as regiões por", nomes, index=nomes.index(padrao), key=f"regioes-{tipo}")
r = regioes[(regioes.tipo == qual) & (regioes.anuncios >= 6)].sort_values("m2_medio", ascending=False)
st.altair_chart(barras(r, "m2_medio", "regiao", f"Preço médio por m² (R$): {qual.lower()}", "", dica=[
    alt.Tooltip("regiao:N", title="Região"), alt.Tooltip("m2_medio:Q", title="R$/m² médio", format=",.0f"),
    alt.Tooltip("m2_meio:Q", title="R$/m² do meio", format=",.0f"),
    alt.Tooltip("anuncios:Q", title="Anúncios")], altura=140), use_container_width=True)
colunas = ["regiao", "anuncios", "preco_medio", "preco_meio", "area_media", "area_meio", "m2_medio", "m2_meio"]
if "oportunidades" in r:
    colunas.append("oportunidades")
inteiros = {"format": "localized", "step": 1}
st.dataframe(r[colunas].round().astype({c: "int64" for c in colunas[1:]}), hide_index=True,
             use_container_width=True, height=38 + 35 * len(r), column_config={
    "regiao": "Região", "anuncios": "Anúncios",
    "preco_medio": st.column_config.NumberColumn("Preço médio (R$)", **inteiros),
    "preco_meio": st.column_config.NumberColumn("Preço do meio (R$)", **inteiros),
    "area_media": st.column_config.NumberColumn("Área média (m²)", **inteiros),
    "area_meio": st.column_config.NumberColumn("Área do meio (m²)", **inteiros),
    "m2_medio": st.column_config.NumberColumn("R$/m² médio", **inteiros),
    "m2_meio": st.column_config.NumberColumn("R$/m² do meio", **inteiros),
    "oportunidades": "Oportunidades",
})
st.caption("O do meio divide a lista em duas metades. Quando a média fica muito acima dele, poucos imóveis caros "
           "puxaram a média, e o do meio retrata melhor a região. São preços pedidos, não de venda fechada. "
           "Regiões com menos de 6 anúncios do tipo não aparecem.")
