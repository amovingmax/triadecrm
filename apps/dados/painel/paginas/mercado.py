"""Mercado: o que o Cientista coleta dos portais (oferta, giro, preço por m² e quedas de preço).

ouro.fato_anuncio tem uma linha por anúncio; giro_do_mercado e quedas_de_preco são as
métricas prontas do dbt; oferta_por_coleta conta quem entrou e saiu em cada coleta.
"""
import altair as alt
import streamlit as st

from base import DESTAQUE, NEUTRO, aviso_amostra, barras, num, pct, sql

st.title("Mercado")

f1, f2 = st.columns([1, 3])
modo = f1.radio("Negócio", ["venda", "aluguel"], horizontal=True)
tipos = sql("select sub, count(*) n from ouro.fato_anuncio where modo = ? group by 1 order by 2 desc",
            (modo,))
sub = f2.selectbox("Tipo de imóvel", ["todos"] + list(tipos["sub"]))
filtro_sub = "" if sub == "todos" else "and sub = ?"
params = (modo,) if sub == "todos" else (modo, sub)

r = sql(f"""
    select count(*) filter (where no_ar) no_ar, count(*) filter (where saiu) sairam,
           count(*) filter (where situacao = 'vencido') vencidos,
           median(preco_m2) filter (where no_ar and not preco_m2_suspeito) m2, min(primeira_vez_visto)::date desde
    from ouro.fato_anuncio where modo = ? {filtro_sub}
""", params).iloc[0]
c1, c2, c3 = st.columns(3)
c1.metric("Anúncios no ar", num(r.no_ar),
          help=f"Apareceram nos últimos 8 dias. Outros {num(r.vencidos)} sumiram há mais tempo, sem saída "
               "confirmada, e não contam.")
c2.metric("Saíram do ar", num(r.sairam), help=f"Desde {r.desde:%d/%m/%Y}, quando a coleta começou.")
c3.metric("Preço por m² (mediana)", f"R$ {num(r.m2)}" if r.m2 == r.m2 else "—")

st.subheader("Giro: quanto da oferta saiu do ar")
de_ate = sql("select min(de) de, min(ate) ate from ouro.giro_do_mercado").iloc[0]
st.caption(f"Dos anúncios no ar em {de_ate.de:%d/%m}, quantos saíram até {de_ate.ate:%d/%m} "
           f"(vendido, alugado ou retirado). São sempre {(de_ate.ate - de_ate.de).days} dias, que andam a "
           "cada coleta.")
recorte = "tipo" if sub == "todos" else "região e tipo"
eixo = "sub" if sub == "todos" else "regiao"
giro = sql(f"""
    select coalesce({eixo}, '—') as rotulo, concentrado, regiao_principal, pct_regiao_principal,
           no_ar_no_inicio as acompanhados, no_mercado_no_inicio as no_mercado, sairam, pct_sairam,
           amostra_pequena
    from ouro.giro_do_mercado
    where recorte = ? and modo = ? {filtro_sub} and no_ar_no_inicio >= 5
    order by pct_sairam desc
""", (recorte, *params))
if giro.empty:
    st.info("Poucos anúncios neste recorte para medir o giro.")
else:
    # "apartamento (57% Lagoa Nova)": mais da metade dos acompanhados é de uma região só.
    giro["rotulo"] = [f"{g.rotulo} ({pct(g.pct_regiao_principal)} {g.regiao_principal})" if g.concentrado
                      else g.rotulo for g in giro.itertuples()]
    st.altair_chart(barras(
        giro, "pct_sairam", "rotulo", "Saíram do ar", "", formato=".0%",
        dica=["rotulo", "acompanhados", "no_mercado", "sairam", alt.Tooltip("pct_sairam:Q", format=".1%")],
        altura=max(140, 26 * len(giro))), use_container_width=True)
    medido = sql(f"""
        select sum(no_ar_no_inicio) acompanhados, sum(no_mercado_no_inicio) no_mercado
        from ouro.giro_do_mercado where recorte = 'tipo' and modo = ? {filtro_sub}
    """, params).iloc[0]
    st.caption(f"O giro acompanha {num(medido.acompanhados)} de {num(medido.no_mercado)} anúncios "
               f"({pct(medido.acompanhados / medido.no_mercado)}). Nos outros, a busca no portal não vem "
               "inteira, e não dá para saber quem saiu.")
    aviso_amostra(bool(giro.amostra_pequena.any()))

st.subheader("Entradas e saídas a cada coleta")
oferta = sql(f"""
    select dia_coleta, sum(entraram) entraram, -sum(sairam) sairam
    from ouro.oferta_por_coleta group by 1 order by 1
""")
longo = oferta.melt("dia_coleta", var_name="movimento", value_name="anuncios")
st.altair_chart(alt.Chart(longo).mark_bar(size=10).encode(
    x=alt.X("dia_coleta:T", title="Coleta", axis=alt.Axis(format="%d/%m")),
    y=alt.Y("anuncios:Q", title="Anúncios (saídas para baixo)"),
    color=alt.Color("movimento:N", title="", scale=alt.Scale(
        domain=["entraram", "sairam"], range=[DESTAQUE, NEUTRO])),
    tooltip=[alt.Tooltip("dia_coleta:T", format="%d/%m/%Y"), "movimento", "anuncios"],
).properties(height=240), use_container_width=True)
st.caption("Todas as regiões e tipos (a contagem por coleta não separa venda de aluguel).")

st.subheader("Preço por m² por região")
m2 = sql(f"""
    select regiao, count(*) anuncios, median(preco_m2) m2
    from ouro.fato_anuncio
    where modo = ? {filtro_sub} and no_ar and preco_m2 is not null and not preco_m2_suspeito
      and regiao is not null
    group by 1 having count(*) >= 5 order by m2 desc
""", params)
if m2.empty:
    st.info("Poucos anúncios com área neste recorte.")
else:
    st.altair_chart(barras(m2, "m2", "regiao", "R$ por m² (mediana)", "", formato=",.0f",
                           dica=["regiao", "anuncios", alt.Tooltip("m2:Q", format=",.0f")],
                           altura=max(140, 26 * len(m2))), use_container_width=True)

st.subheader("Quedas de preço")
quedas = sql(f"""
    select regiao, sub, anuncios, baixaram, pct_baixaram, queda_mediana
    from ouro.quedas_de_preco where modo = ? {filtro_sub}
    order by baixaram desc
""", params)
st.dataframe(quedas[quedas.baixaram > 0], hide_index=True, use_container_width=True, column_config={
    "regiao": "Região", "sub": "Tipo", "anuncios": "Anúncios", "baixaram": "Baixaram",
    "pct_baixaram": st.column_config.NumberColumn("% que baixou", format="percent"),
    "queda_mediana": st.column_config.NumberColumn("Queda mediana", format="percent"),
})
st.caption(f"{pct(quedas.baixaram.sum() / max(quedas.anuncios.sum(), 1))} dos anúncios "
           "deste recorte baixaram o preço pelo menos uma vez.")
