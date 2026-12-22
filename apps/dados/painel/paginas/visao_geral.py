"""Visão geral: os números principais e como cada um andou desde a primeira medição."""
import altair as alt
import streamlit as st

from base import CORES_CANAL, minutos, num, pct, sql, um

st.title("Visão geral")
st.caption("Imova · leads de Clientes (Parceiros fora) e o mercado de Natal coletado pelo Cientista.")

total = sql("""
    select leads, leads_maduros, visitas_na_janela, taxa_visita
    from ouro.lead_para_visita_por_canal where canal = 'total'
""").iloc[0]
resposta = um("select median(minutos_ate_resposta) from ouro.fato_lead where e_cliente")
fechou = um("select count(*) filter (where fechou) from ouro.fato_lead where e_cliente")
anuncios = sql("""
    select count(*) filter (where no_ar) no_ar, count(*) filter (where situacao = 'vencido') vencidos
    from ouro.fato_anuncio
""").iloc[0]

c1, c2, c3, c4 = st.columns(4)
c1.metric("Leads de Clientes", num(total.leads),
          help="Chegadas no WhatsApp de quem não é Parceiro, desde o começo do registro.")
c2.metric("Lead → visita", pct(total.taxa_visita, 1),
          help=f"{num(total.visitas_na_janela)} visitas em {num(total.leads_maduros)} leads que já "
               "tiveram o prazo inteiro para visitar.")
c3.metric("Primeira resposta (mediana)", minutos(resposta),
          help="Metade dos leads recebeu a primeira resposta em até esse tempo.")
c4.metric("Negócios fechados", num(fechou),
          help="Desfecho 'fechou' registrado na conversa. Zero enquanto a equipe não registra.")

st.subheader("Leads por semana e canal")
semanas = sql("""
    select l.semana, c.canal_nome as canal, count(*) as leads
    from ouro.fato_lead l join ouro.dim_canal c using (canal)
    where l.e_cliente
    group by all order by 1
""")
canais = [c for c in CORES_CANAL if c in set(semanas.canal)]
grafico = alt.Chart(semanas).mark_bar(cornerRadiusTopLeft=4, cornerRadiusTopRight=4,
                                      stroke="white", strokeWidth=2).encode(
    x=alt.X("yearmonthdate(semana):O", title="Semana que começa em",
            axis=alt.Axis(format="%d/%m", labelAngle=0)),
    y=alt.Y("leads:Q", title="Leads"),
    color=alt.Color("canal:N", title="Canal",
                    scale=alt.Scale(domain=canais, range=[CORES_CANAL[c] for c in canais])),
    order=alt.Order("canal:N"),
    tooltip=[alt.Tooltip("semana:T", title="Semana", format="%d/%m/%Y"), "canal", "leads"],
).properties(height=280)
st.altair_chart(grafico, use_container_width=True)

c5, c6 = st.columns(2)
c5.metric("Anúncios no ar no mercado", num(anuncios.no_ar),
          help="Anúncios de Natal e região que apareceram nos últimos 8 dias, a mesma regra do CRM. "
               f"Outros {num(anuncios.vencidos)} sumiram há mais tempo, sem saída confirmada, e não contam.")
c6.metric("Leads que esperaram mais de 2 h", num(um("""
    select count(*) from ouro.fato_lead
    where e_cliente and faixa_resposta in ('2 a 24 h', 'mais de 24 h', 'sem resposta')
""")), help="A lista está na página Atendimento.")

st.subheader("Linha de base: a primeira medição e a de agora")
st.caption("Cada rodada do pipeline guarda o valor das métricas (ouro.serie_das_metricas). "
           "Aqui, o primeiro valor medido ao lado do último.")
base = sql("""
    select metrica, recorte, unidade, valor_base, n_base, dia_base, valor_atual, n_atual,
           dia_atual, medicoes
    from ouro.linha_de_base
    where metrica <> 'giro_do_mercado' or recorte like 'venda · %'
    order by metrica, recorte
""")
for col in ("valor_base", "valor_atual"):
    base[col] = [pct(v, 1) if u == "proporção" else minutos(v) for v, u in zip(base[col], base.unidade)]
st.dataframe(
    base.drop(columns="unidade"), hide_index=True, use_container_width=True,
    column_config={
        "metrica": "Métrica", "recorte": "Recorte",
        "valor_base": "Base", "n_base": st.column_config.NumberColumn("Casos (base)"),
        "dia_base": st.column_config.DateColumn("Dia da base", format="DD/MM/YYYY"),
        "valor_atual": "Agora", "n_atual": st.column_config.NumberColumn("Casos (agora)"),
        "dia_atual": st.column_config.DateColumn("Dia de agora", format="DD/MM/YYYY"),
        "medicoes": "Medições",
    },
)
