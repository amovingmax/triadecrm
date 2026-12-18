-- Uma visita combinada por linha, venha de onde vier:
-- - pedido_da_ia: a IA combinou na conversa e a equipe aprovou (ou propôs outro dia, que fica reservado). Vira tarefa na Agenda, e essa
--   tarefa não conta de novo;
-- - agenda: tarefa de visita marcada direto na Agenda;
-- - reuniao: reunião presencial.
-- Visita cancelada não conta. Reunião remarcada também não: ela dá lugar a outra.
-- Tarefa e reunião sem conversa ganham a conversa pelo negócio ou pela ficha (a mais recente).
with tarefas as (
  select * from {{ ref('stg_visitas') }}
), pedidos as (
  select
    'pedido:' || p.id as visita_id, 'pedido_da_ia' as fonte, p.conversation_id,
    cast(null as varchar) as deal_id, p.organization_id, p.task_id,
    coalesce(p.decidido_em, p.criado_em) as combinada_em,
    coalesce(p.marcada_para, t.marcada_para) as marcada_para,
    coalesce(t.situacao = 'done', false) as realizada,
    p.imovel_codigo
  from {{ ref('stg_visita_pedidos') }} p
  left join tarefas t on t.id = p.task_id
  -- outro_dia: a equipe propôs outro horário e ele fica reservado na Agenda; se o cliente
  -- não puder, a reserva é cancelada. Conta enquanto a tarefa existir e não estiver cancelada.
  where (p.situacao = 'aprovada' and coalesce(t.situacao, '') <> 'cancelled')
     or (p.situacao = 'outro_dia' and t.situacao is not null and t.situacao <> 'cancelled')
), reunioes as (
  select
    'reuniao:' || r.id, 'reuniao', r.conversation_id, r.deal_id, r.organization_id, r.task_id,
    r.criada_em, r.inicio, r.estado = 'realizada', cast(null as varchar)
  from {{ ref('stg_reunioes') }} r
  where r.formato = 'presencial' and r.estado not in ('cancelada', 'remarcada')
), ja_contadas as (
  select task_id from {{ ref('stg_visita_pedidos') }} where task_id is not null
  union
  select task_id from {{ ref('stg_reunioes') }} where task_id is not null
), agenda as (
  select
    'tarefa:' || t.id, 'agenda', cast(null as varchar), t.deal_id, t.organization_id, t.id,
    t.created_at, t.marcada_para, t.situacao = 'done', t.imovel_codigo
  from tarefas t
  where t.situacao <> 'cancelled'
    and not exists (select 1 from ja_contadas j where j.task_id = t.id)
), todas as (
  select * from pedidos
  union all select * from reunioes
  union all select * from agenda
), conversa_do_negocio as (
  select deal_id, id as conversation_id from {{ ref('stg_conversas') }}
  where deal_id is not null
  qualify row_number() over (partition by deal_id order by created_at desc, id) = 1
), conversa_da_ficha as (
  select organization_id, id as conversation_id from {{ ref('stg_conversas') }}
  where organization_id is not null
  qualify row_number() over (partition by organization_id order by created_at desc, id) = 1
)
select
  v.visita_id, v.fonte,
  coalesce(v.conversation_id, cn.conversation_id, cf.conversation_id) as conversation_id,
  v.deal_id, v.organization_id, v.task_id, v.combinada_em, v.marcada_para, v.realizada, v.imovel_codigo
from todas v
left join conversa_do_negocio cn on cn.deal_id = v.deal_id
left join conversa_da_ficha cf on cf.organization_id = v.organization_id
