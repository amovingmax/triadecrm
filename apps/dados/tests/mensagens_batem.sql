-- A fato_mensagem tem todas as mensagens das conversas que não são de teste, nem uma a mais:
-- o asof join com as chegadas não pode repetir nem perder mensagem.
with esperado as (
  select count(*) as n
  from {{ ref('stg_mensagens') }} m
  join {{ ref('stg_conversas') }} c on c.id = m.conversation_id
  where not coalesce(c.de_teste, false)
), obtido as (
  select count(*) as n from {{ ref('fato_mensagem') }}
)
select e.n as esperado, o.n as obtido
from esperado e, obtido o
where e.n <> o.n
