"""Funil de negócios: onde os negócios estão parados e quanto andam.

ouro.fato_negocio é o estado de agora (uma linha por negócio); prata.stg_etapas_historico
guarda cada mudança de etapa, para ver o movimento ao longo do tempo.
"""
import altair as alt
import streamlit as st

from base import DESTAQUE, barras, num, sql

st.title("Funil de negócios")

funis = sql("select distinct funil_slug, funil_nome from ouro.dim_etapa order by funil_nome desc")
f1, f2 = st.columns(2)
nome = f1.radio("Funil", list(funis.funil_nome), horizontal=True)
slug = funis.set_index("funil_nome").loc[nome, "funil_slug"]
# No funil de Clientes, o Parceiro (corretor, inquilino) não é venda: começa de fora. Na Captação, quem
# está do outro lado é quase sempre Parceiro: começa com todos. A chave por funil refaz o começo.
quem = f2.radio("De quem", ["Clientes", "Parceiros", "Todos"], horizontal=True, key=f"quem_{slug}",
                index=0 if slug == "produtor" else 2)
filtro_quem = {"Clientes": "and n.e_cliente", "Parceiros": "and not n.e_cliente", "Todos": ""}[quem]

etapas = sql(f"""
    select e.etapa_nome as etapa, e.posicao, count(n.negocio_id) negocios,
           median(n.dias_na_etapa) dias_parado,
           count(*) filter (where n.temperatura = 'quente') quentes
    from ouro.dim_etapa e
    left join ouro.fato_negocio n on n.etapa_id = e.etapa_id and n.situacao = 'open' {filtro_quem}
    where e.funil_slug = ? and not e.aposentada
    group by all order by e.posicao
""", (slug,))

abertos = int(etapas.negocios.sum())
c1, c2, c3 = st.columns(3)
c1.metric("Negócios abertos", num(abertos))
c2.metric("Ganhos", num(sql("select count(*) n from ouro.fato_negocio n where funil_slug = ? "
                            f"and ganho_em is not null {filtro_quem}", (slug,)).n[0]))
c3.metric("Já estiveram quentes", num(sql("select count(*) n from ouro.fato_negocio n where "
                                          f"funil_slug = ? and ja_foi_quente {filtro_quem}", (slug,)).n[0]),
          help="Desde que o histórico começou a ser guardado (a cada rodada do pipeline).")
fora = sql("select count(*) filter (where e_cliente) clientes, count(*) filter (where not e_cliente) parceiros "
           "from ouro.fato_negocio where funil_slug = ? and situacao = 'open'", (slug,)).iloc[0]
st.caption(f"Negócios abertos neste funil: {num(fora.clientes)} de Clientes e {num(fora.parceiros)} de "
           "Parceiros (corretor, proprietário, inquilino). Parceiro é quem está marcado assim no CRM.")

st.subheader("Negócios abertos por etapa")
st.altair_chart(barras(
    etapas, "negocios", "etapa", "Negócios", "",
    dica=["etapa", "negocios", alt.Tooltip("dias_parado:Q", format=".1f", title="dias na etapa (mediana)"),
          "quentes"],
    altura=max(160, 34 * len(etapas))), use_container_width=True)

st.subheader("Há quanto tempo estão parados")
st.caption("Mediana de dias desde que o negócio entrou na etapa em que está.")
parados = etapas.dropna(subset=["dias_parado"])
if parados.empty:
    st.info("Nenhum negócio aberto neste funil.")
else:
    st.altair_chart(barras(parados, "dias_parado", "etapa", "Dias na etapa (mediana)", "",
                           formato=".1f", cor="#6b7280", altura=max(120, 34 * len(parados))),
                    use_container_width=True)

st.subheader("Movimento: entradas em cada etapa por semana")
movimento = sql(f"""
    select date_trunc('week', h.em)::date semana, e.etapa_nome etapa, e.posicao, count(*) entradas
    from prata.stg_etapas_historico h
    join ouro.dim_etapa e on e.etapa_id = h.para_etapa_id
    join ouro.fato_negocio n on n.negocio_id = h.deal_id {filtro_quem}
    where e.funil_slug = ? and not e.entrada
    group by all order by semana
""", (slug,))
if movimento.empty:
    st.info("Sem mudanças de etapa registradas neste funil.")
else:
    ordem = list(movimento.sort_values("posicao").etapa.unique())
    st.altair_chart(alt.Chart(movimento).mark_rect(stroke="white", strokeWidth=2).encode(
        x=alt.X("yearmonthdate(semana):O", title="Semana que começa em",
                axis=alt.Axis(format="%d/%m", labelAngle=0)),
        y=alt.Y("etapa:N", sort=ordem, title=""),
        color=alt.Color("entradas:Q", title="Entradas",
                        scale=alt.Scale(range=["#e8eefb", DESTAQUE])),
        tooltip=[alt.Tooltip("semana:T", format="%d/%m/%Y"), "etapa", "entradas"],
    ).properties(height=max(160, 30 * len(ordem))), use_container_width=True)
