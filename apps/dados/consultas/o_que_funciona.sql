-- O que está funcionando: 5 consultas para o `lab terminal` (ou o caderno, `lab sql`).
-- Todas de uma vez:  .read consultas/o_que_funciona.sql      Uma só: copie o bloco e cole.
-- Só clientes (e_cliente), sem Parceiros. Nada aqui muda o CRM nem o armazém.

-- 1. De onde vêm os leads que esquentam?
-- Só desde 30/11: antes disso nenhum lead aparece morno ou quente, e a placa é quase toda de antes.
select
  leads.canal_de_chegada,
  leads.detalhe_do_canal,
  count(*)                                                                   as quantos_leads,
  count(*) filter (where negocios.temperatura in ('morno','quente'))         as quantos_esquentaram,
  round(100.0 * quantos_esquentaram / quantos_leads)                         as porcentagem_que_esquentou
from facil.leads
join facil.negocios on negocios.codigo_do_negocio = leads.codigo_do_negocio
where leads.e_cliente
  and leads.dia_da_chegada >= dia('30/11/2026')
group by leads.canal_de_chegada, leads.detalhe_do_canal
order by quantos_leads desc;

-- 2. Quem continua a conversa depois da nossa primeira resposta?
with cada_lead as (
  select
    leads.codigo_do_lead,
    leads.canal_de_chegada,
    count(mensagens.codigo_da_mensagem) as mensagens_que_escreveu_depois
  from facil.leads
  left join facil.mensagens
    on  mensagens.codigo_do_lead = leads.codigo_do_lead
    and mensagens.quem_escreveu = 'contato'
    and mensagens.formato not in ('reação', 'aviso')
    and mensagens.data_e_hora > leads.respondemos_em
  where leads.e_cliente
    and leads.respondemos_em is not null
  group by leads.codigo_do_lead, leads.canal_de_chegada
)
select
  canal_de_chegada,
  count(*)                                                    as leads_que_respondemos,
  count(*) filter (where mensagens_que_escreveu_depois >= 1)  as leads_que_continuaram,
  round(100.0 * leads_que_continuaram / leads_que_respondemos) as porcentagem_que_continuou,
  median(mensagens_que_escreveu_depois)                       as metade_escreveu_ate_quantas_mensagens
from cada_lead
group by canal_de_chegada
order by leads_que_respondemos desc;

-- 3. A nossa mensagem recebe resposta? (IA, equipe e modelo da Meta)
with em_ordem as (
  select
    quem_escreveu,
    usou_modelo_da_meta,
    direcao,
    data_e_hora,
    lead(direcao)     over (partition by codigo_da_conversa order by data_e_hora) as direcao_da_proxima,
    lead(data_e_hora) over (partition by codigo_da_conversa order by data_e_hora) as data_e_hora_da_proxima
  from facil.mensagens
  where e_cliente
    and formato not in ('reação', 'aviso')
    and situacao_do_envio not in ('falhou', 'na fila')
)
select
  quem_escreveu,
  usou_modelo_da_meta,
  count(*) as vezes_que_esperamos_resposta,
  count(*) filter (where direcao_da_proxima = 'recebida'
                     and data_e_hora_da_proxima <= data_e_hora + interval 48 hours) as vezes_que_responderam,
  round(100.0 * vezes_que_responderam / vezes_que_esperamos_resposta) as porcentagem_que_respondeu
from em_ordem
where direcao = 'enviada'
  and (direcao_da_proxima = 'recebida' or direcao_da_proxima is null)
group by quem_escreveu, usou_modelo_da_meta
order by vezes_que_esperamos_resposta desc;

-- 4. Estamos melhorando semana a semana?
select
  leads.semana_da_chegada,
  count(*)                                                           as quantos_leads,
  round(median(leads.minutos_esperando_resposta), 1)                 as metade_esperou_ate_quantos_minutos,
  count(*) filter (where negocios.temperatura in ('morno','quente')) as quantos_esquentaram,
  count(*) filter (where leads.combinou_visita)                      as quantos_combinaram_visita
from facil.leads
join facil.negocios on negocios.codigo_do_negocio = leads.codigo_do_negocio
where leads.e_cliente
group by leads.semana_da_chegada
order by leads.semana_da_chegada;

-- 5. Em que etapa os clientes estão, e há quanto tempo? (parado na etapa não quer dizer sem conversa)
select
  negocios.etapa,
  negocios.temperatura,
  count(*)                                     as quantos_negocios,
  round(median(negocios.dias_na_mesma_etapa))  as metade_esta_ha_ate_quantos_dias
from facil.negocios
join facil.lista_de_etapas on lista_de_etapas.codigo_da_etapa = negocios.codigo_da_etapa
where negocios.e_cliente
  and negocios.funil = 'Clientes'
  and negocios.situacao_do_negocio = 'em aberto'
group by negocios.etapa, negocios.temperatura, lista_de_etapas.posicao_no_funil
order by lista_de_etapas.posicao_no_funil, quantos_negocios desc;
