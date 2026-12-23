-- Os imóveis da própria Imova, com o preço do m² pronto e quantas visitas cada um já teve.
with visitas as (
  select imovel_codigo, count(*) as quantas
  from {{ ref('fato_visita') }}
  where imovel_codigo is not null
  group by imovel_codigo
), imoveis as (
  select
    *,
    case when negocio = 'aluguel' then preco_aluguel else preco_venda end as preco,
    -- A mesma regra dos concorrentes: a área do terreno, em terreno; a útil, nos outros.
    case when tipo = 'terreno' then coalesce(area_total, area_util) else coalesce(area_util, area_total) end as area
  from {{ ref('stg_imoveis') }}
  where excluido_em is null
)
select
  i.codigo as codigo_do_imovel,
  case i.situacao when 'no_ar' then 'no ar' else i.situacao end as situacao_do_imovel,
  -- O mesmo nome que os concorrentes usam, para dar para comparar.
  case i.tipo when 'sala_comercial' then 'sala' else i.tipo end as tipo_do_imovel,
  case i.negocio when 'venda_aluguel' then 'venda e aluguel' else i.negocio end as venda_ou_aluguel,
  i.bairro,
  i.cidade,
  i.preco,
  i.area as area_em_m2,
  round(i.preco / nullif(i.area, 0), 2) as preco_por_m2,
  i.quartos,
  i.suites,
  i.banheiros,
  i.vagas as vagas_de_garagem,
  i.condominio as condominio_por_mes,
  coalesce(v.quantas, 0) as quantas_visitas_combinadas,
  i.situacao = 'no_ar' as esta_no_ar,
  i.criado_em as cadastrado_em,
  i.publicado_em as entrou_no_ar_em,
  i.saiu_do_ar_em
from imoveis i
left join visitas v on v.imovel_codigo = i.codigo
