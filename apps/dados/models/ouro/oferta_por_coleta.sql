-- Ouro: a cada dia de coleta, quantos anúncios entraram e quantos saíram, por região.
with dias as (select dia_coleta from {{ ref('stg_coletas') }}),
regioes as (select distinct regiao_id, regiao from {{ ref('fato_anuncio') }})
select
    d.dia_coleta,
    r.regiao,
    count(f.anuncio_id) filter (where f.primeira_vez_visto::date = d.dia_coleta) as entraram,
    count(f.anuncio_id) filter (where f.saiu_do_ar_em::date = d.dia_coleta)      as sairam
from dias d
cross join regioes r
left join {{ ref('fato_anuncio') }} f
    on f.regiao_id = r.regiao_id
   and (f.primeira_vez_visto::date = d.dia_coleta or f.saiu_do_ar_em::date = d.dia_coleta)
group by all
