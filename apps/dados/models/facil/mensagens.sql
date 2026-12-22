-- Mensagens: a ouro.fato_mensagem com nomes fáceis.
select
  mensagem_id as codigo_da_mensagem,
  conversation_id as codigo_da_conversa,
  organization_id as codigo_da_ficha,
  chegada_id as codigo_do_lead,
  perfil as tipo_de_pessoa,
  e_cliente,
  case sentido when 'in' then 'recebida' when 'out' then 'enviada' else sentido end as direcao,
  quem as quem_escreveu,
  enviada_por_id as codigo_de_quem_escreveu,
  case tipo
    when 'text' then 'texto' when 'image' then 'imagem' when 'audio' then 'áudio' when 'video' then 'vídeo'
    when 'document' then 'documento' when 'template' then 'modelo' when 'reaction' then 'reação'
    when 'location' then 'localização' when 'contacts' then 'cartão de contato' when 'interactive' then 'botões'
    when 'system' then 'aviso' else tipo end as formato,
  case situacao
    when 'received' then 'recebida' when 'queued' then 'na fila' when 'sent' then 'saiu' when 'delivered' then 'entregue'
    when 'read' then 'lida' when 'failed' then 'falhou' else situacao end as situacao_do_envio,
  e_resposta as conta_como_resposta,
  de_modelo as usou_modelo_da_meta,
  primeiro_contato as imova_puxou_a_conversa,
  custo_usd as custo_em_dolar,
  em as data_e_hora,
  dia as dia_da_mensagem,
  semana as semana_da_mensagem,
  hora as hora_do_dia,
  criada_em as criada_no_crm_em,
  enviada_em as saiu_em,
  entregue_em as chegou_no_celular_em,
  lida_em as foi_lida_em,
  falhou_em,
  apagada_em,
  apagada as foi_apagada
from {{ ref('fato_mensagem') }}
