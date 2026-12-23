-- Lista das etapas: a ouro.dim_etapa com nomes fáceis.
select
  funil_nome as funil,
  etapa_nome as etapa,
  posicao as posicao_no_funil,
  temperatura,
  ganho as e_etapa_de_sucesso,
  perda as e_etapa_de_perda,
  entrada as e_onde_o_negocio_nasce,
  final as o_caminho_termina_aqui,
  sla_horas as prazo_em_horas,
  aposentada as saiu_de_uso,
  etapa_id as codigo_da_etapa,
  funil_id as codigo_do_funil,
  etapa_slug as nome_interno_da_etapa,
  funil_slug as nome_interno_do_funil
from {{ ref('dim_etapa') }}
