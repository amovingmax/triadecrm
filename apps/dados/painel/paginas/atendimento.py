"""Atendimento: de onde vêm os leads, quanto viram visita e quanto a resposta demora.

Tudo é calculado aqui a partir de ouro.fato_lead (uma linha por chegada), para os filtros
valerem em todos os gráficos. As tabelas prontas do dbt (lead_para_visita_por_canal e
tempo_de_resposta_x_visita) dão o mesmo número sem filtro.
"""
import altair as alt
import streamlit as st

from base import CORES_CANAL, CRM, aviso_amostra, barras, minutos, num, pct, sql

st.title("Atendimento")

limites = sql("select min(dia) de, max(dia) ate from ouro.fato_lead").iloc[0]
canais = sql("select canal, canal_nome from ouro.dim_canal order by ordem")

f1, f2 = st.columns([2, 3])
periodo = f1.date_input("Período da chegada", value=(limites.de, limites.ate),
                        min_value=limites.de, max_value=limites.ate, format="DD/MM/YYYY")
escolhidos = f2.multiselect("Canais", list(canais.canal_nome), default=list(canais.canal_nome))
if len(periodo) != 2 or not escolhidos:
    st.info("Escolha o começo e o fim do período e pelo menos um canal.")
    st.stop()

filtro = (periodo[0], periodo[1], escolhidos)
LEADS = """
    select l.*, c.canal_nome
    from ouro.fato_lead l join ouro.dim_canal c using (canal)
    where l.e_cliente and l.dia between ? and ? and list_contains(?, c.canal_nome)
"""

resumo = sql(f"""
    select count(*) leads, count(*) filter (where maduro) maduros,
           count(*) filter (where maduro and visita_na_janela) visitas,
           median(minutos_ate_resposta) mediana_resposta,
           avg(case when quem_respondeu = 'IA' then 1.0 when quem_respondeu is not null then 0.0 end) pct_ia
    from ({LEADS})
""", filtro).iloc[0]

c1, c2, c3, c4 = st.columns(4)
c1.metric("Leads", num(resumo.leads))
c2.metric("Lead → visita", pct(resumo.visitas / resumo.maduros if resumo.maduros else None, 1),
          help=f"{num(resumo.visitas)} visitas em {num(resumo.maduros)} leads maduros (que já "
               "tiveram o prazo inteiro para visitar).")
c3.metric("Primeira resposta (mediana)", minutos(resumo.mediana_resposta))
c4.metric("Respondidos primeiro pela IA", pct(resumo.pct_ia))
aviso_amostra(resumo.maduros < 30)

st.subheader("Lead → visita por canal")
por_canal = sql(f"""
    select canal_nome as canal, count(*) leads, count(*) filter (where maduro) maduros,
           count(*) filter (where maduro and visita_na_janela) visitas
    from ({LEADS}) group by all order by leads desc
""", filtro)
por_canal["taxa"] = (por_canal.visitas / por_canal.maduros).fillna(0)
st.altair_chart(barras(
    por_canal, "taxa", "canal", "Leads maduros que visitaram", "", formato=".0%",
    escala_cor={c: CORES_CANAL[c] for c in por_canal.canal},
    dica=["canal", "leads", "maduros", "visitas", alt.Tooltip("taxa:Q", format=".1%", title="taxa")],
    altura=max(120, 50 * len(por_canal))), use_container_width=True)

st.subheader("Tempo da primeira resposta × visita")
st.caption("Se responder rápido levasse a mais visitas, as barras de cima seriam maiores.")
por_faixa = sql(f"""
    select l.faixa_resposta as faixa, count(*) leads, count(*) filter (where maduro) maduros,
           count(*) filter (where maduro and visita_na_janela) visitas, any_value(f.ordem) ordem
    from ({LEADS}) l left join prata.faixas_de_resposta f on f.faixa_resposta = l.faixa_resposta
    group by all order by ordem
""", filtro)
por_faixa["taxa"] = (por_faixa.visitas / por_faixa.maduros).fillna(0)
d1, d2 = st.columns(2)
d1.altair_chart(barras(por_faixa, "leads", "faixa", "Leads", "Primeira resposta em",
                       cor="#6b7280", altura=220), use_container_width=True)
d2.altair_chart(barras(por_faixa, "taxa", "faixa", "Leads maduros que visitaram", "",
                       formato=".0%", altura=220,
                       dica=["faixa", "maduros", "visitas", alt.Tooltip("taxa:Q", format=".1%")]),
                use_container_width=True)

st.subheader("Leads que esperaram mais de 2 horas")
st.caption("Sem nome: o armazém só guarda o código da ficha (LGPD). O link abre a conversa no CRM.")
espera = sql(f"""
    select inicio_em, canal_nome, faixa_resposta, minutos_ate_resposta, quem_respondeu,
           ? || organization_id as conversa
    from ({LEADS})
    where faixa_resposta in ('2 a 24 h', 'mais de 24 h', 'sem resposta')
    order by inicio_em desc
""", (CRM, *filtro))
espera["minutos_ate_resposta"] = espera.minutos_ate_resposta.map(minutos)
st.dataframe(espera, hide_index=True, use_container_width=True, column_config={
    "inicio_em": st.column_config.DatetimeColumn("Chegou em", format="DD/MM/YYYY HH:mm"),
    "canal_nome": "Canal", "faixa_resposta": "Faixa", "minutos_ate_resposta": "Esperou",
    "quem_respondeu": "Quem respondeu",
    "conversa": st.column_config.LinkColumn("Conversa", display_text="abrir no CRM"),
})
