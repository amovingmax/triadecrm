-- Visitas: a ouro.fato_visita com nomes fáceis.
select
  marcada_para as dia_e_hora_da_visita,
  imovel_codigo as codigo_do_imovel,
  realizada as visita_aconteceu,
  fonte as como_foi_marcada,
  combinada_em,
  visita_id as codigo_da_visita,
  conversation_id as codigo_da_conversa,
  deal_id as codigo_do_negocio,
  organization_id as codigo_da_ficha,
  task_id as codigo_da_tarefa
from {{ ref('fato_visita') }}
