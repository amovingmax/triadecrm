-- Um lead por linha: cada chegada (episódio) de uma conversa que não é de teste.
-- O que se mede (resposta, visita, fechamento) fica dentro da janela da chegada: do início dela
-- até a próxima chegada da mesma conversa.
--
-- `perfil`: 'cliente', ou a tag de Parceiro da ficha (proprietario, colaborador, inquilino, sem_tag).
-- As métricas contam só cliente; o Parceiro fica aqui, contado à parte.
--
-- Lead "maduro" é o que já teve `janela_visita_dias` dias para marcar visita. Só ele entra na taxa
-- de visita: um lead de ontem ainda não teve tempo e puxaria a taxa para baixo.
{% set janela = var('janela_visita_dias', 14) %}
with chegadas as (
  select
    ch.id, ch.conversation_id, coalesce(ch.canal, 'nao_identificado') as canal, ch.subcanal,
    ch.decidido_por, ch.inicio_em,
    coalesce(ch.proxima_chegada_em, timestamptz '9999-12-31 00:00:00+00') as fim_janela,
    c.deal_id as deal_da_conversa, c.organization_id, coalesce(pf.perfil, 'cliente') as perfil
  from {{ ref('stg_chegadas') }} ch
  join {{ ref('stg_conversas') }} c on c.id = ch.conversation_id
  left join {{ ref('stg_perfis') }} pf on pf.organization_id = c.organization_id
  where not coalesce(c.de_teste, false)
), negocio as (
  -- O negócio do lead é o da ficha: o CRM não preenche conversations.deal_id (vazio nas 104
  -- conversas da Imova em 21/12/2026), e por ele nenhum fechamento chegava aqui.
  -- Se a ficha tiver mais de um, vale o da conversa (se um dia vier), senão o mais recente
  -- criado antes do fim da janela da chegada.
  select ch.id, n.id as deal_id, n.ganho_em
  from chegadas ch
  join {{ ref('stg_negocios') }} n
    on n.organization_id = ch.organization_id or n.id = ch.deal_da_conversa
  qualify row_number() over (
    partition by ch.id
    order by coalesce(n.id = ch.deal_da_conversa, false) desc,
             n.created_at < ch.fim_janela desc, n.created_at desc, n.id
  ) = 1
), resposta as (
  select
    ch.id,
    min(m.em) as primeira_resposta_em,
    arg_min(m.quem, m.em) as quem_respondeu,
    min(m.em) filter (where m.autor = 'human') as primeira_resposta_equipe_em
  from chegadas ch
  join {{ ref('stg_mensagens') }} m
    on m.conversation_id = ch.conversation_id and m.resposta
   and m.em >= ch.inicio_em and m.em < ch.fim_janela
  group by ch.id
), visita as (
  select ch.id, min(v.combinada_em) as primeira_visita_em, count(*) as visitas, bool_or(v.realizada) as visita_realizada
  from chegadas ch
  join {{ ref('fato_visita') }} v
    on v.conversation_id = ch.conversation_id
   and v.combinada_em >= ch.inicio_em and v.combinada_em < ch.fim_janela
  group by ch.id
), desfecho as (
  select ch.id, arg_max(d.desfecho, d.em) as desfecho, min(d.em) filter (where d.desfecho = 'fechou') as fechou_em
  from chegadas ch
  join {{ ref('stg_desfechos') }} d
    on d.conversation_id = ch.conversation_id and d.desfeito_em is null
   and d.em >= ch.inicio_em and d.em < ch.fim_janela
  group by ch.id
), ganho as (
  select ch.id, ng.ganho_em
  from chegadas ch
  join negocio ng
    on ng.id = ch.id and ng.ganho_em >= ch.inicio_em and ng.ganho_em < ch.fim_janela
), juntos as (
  select
    ch.id as chegada_id, ch.conversation_id, ng.deal_id, ch.organization_id, ch.perfil,
    ch.canal, ch.subcanal, ch.decidido_por,
    ch.inicio_em,
    timezone('America/Fortaleza', ch.inicio_em) as inicio_local,
    r.primeira_resposta_em, r.quem_respondeu, r.primeira_resposta_equipe_em,
    v.primeira_visita_em, coalesce(v.visitas, 0) as visitas, coalesce(v.visita_realizada, false) as visita_realizada,
    d.desfecho,
    least(d.fechou_em, g.ganho_em) as fechou_em
  from chegadas ch
  left join negocio ng on ng.id = ch.id
  left join resposta r on r.id = ch.id
  left join visita v on v.id = ch.id
  left join desfecho d on d.id = ch.id
  left join ganho g on g.id = ch.id
), medidas as (
  select
    *,
    epoch(primeira_resposta_em - inicio_em) / 60.0 as minutos_ate_resposta,
    epoch(primeira_resposta_equipe_em - inicio_em) / 60.0 as minutos_ate_resposta_equipe,
    epoch(primeira_visita_em - inicio_em) / 86400.0 as dias_ate_visita,
    epoch(fechou_em - inicio_em) / 86400.0 as dias_ate_fechar
  from juntos
)
select
  chegada_id, conversation_id, deal_id, organization_id, perfil, perfil = 'cliente' as e_cliente,
  canal, subcanal, decidido_por,
  inicio_em,
  cast(inicio_local as date) as dia,
  cast(date_trunc('week', inicio_local) as date) as semana,
  -- Horário da casa: 8h às 19h, de segunda a sábado (fuso de Fortaleza; feriado não entra na conta).
  hour(inicio_local) between 8 and 18 and isodow(inicio_local) < 7 as no_horario,
  primeira_resposta_em, quem_respondeu, minutos_ate_resposta, minutos_ate_resposta_equipe,
  case
    when minutos_ate_resposta is null then 'sem resposta'
    when minutos_ate_resposta <= 5 then 'até 5 min'
    when minutos_ate_resposta <= 30 then '5 a 30 min'
    when minutos_ate_resposta <= 120 then '30 min a 2 h'
    when minutos_ate_resposta <= 1440 then '2 a 24 h'
    else 'mais de 24 h'
  end as faixa_resposta,
  primeira_visita_em, visitas, visita_realizada, dias_ate_visita,
  primeira_visita_em is not null as teve_visita,
  coalesce(dias_ate_visita <= {{ janela }}, false) as visita_na_janela,
  inicio_em <= current_timestamp - interval {{ janela }} day as maduro,
  desfecho, fechou_em, fechou_em is not null as fechou, dias_ate_fechar
from medidas
