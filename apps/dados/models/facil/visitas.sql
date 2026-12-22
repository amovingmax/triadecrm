-- Visitas: a ouro.fato_visita com nomes fáceis.
select
  visita_id as codigo_da_visita,
  fonte as como_foi_marcada,
  conversation_id as codigo_da_conversa,
  deal_id as codigo_do_negocio,
  organization_id as codigo_da_ficha,
  task_id as codigo_da_tarefa,
  combinada_em,
  marcada_para as dia_e_hora_da_visita,
  realizada as visita_aconteceu,
  imovel_codigo as codigo_do_imovel
from {{ ref('fato_visita') }}
