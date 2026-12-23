-- O resumo de um dia, para `lab dia` (hoje) ou `lab dia 16/12/2026`.
-- O lab.sh define o dia antes de ler este arquivo: set variable dia = ...
-- Os mesmos SQLs funcionam colados no `lab terminal`, depois de `set variable dia = today();`.

.print ''
.print '== Os números'
select
  count(*)                                              as leads,
  count(*) filter (where e_cliente)                     as clientes,
  count(*) filter (where canal = 'anuncios')            as anuncios,
  count(*) filter (where canal = 'placa')               as placa,
  count(*) filter (where canal = 'nao_identificado')    as sem_canal,
  count(*) filter (where quem_respondeu = 'IA')         as resp_ia,
  count(*) filter (where quem_respondeu = 'equipe')     as resp_equipe,
  count(*) filter (where primeira_resposta_em is null)  as sem_resposta,
  round(median(minutos_ate_resposta), 1)                as min_ate_resposta
from ouro.fato_lead
where dia = getvariable('dia');

.print '== Os leads, um por um'
select
  strftime(inicio_em, '%H:%M') as hora,
  perfil,
  canal,
  subcanal,
  coalesce(quem_respondeu, '-') as respondeu,
  coalesce(faixa_resposta, 'sem resposta') as em_quanto_tempo
from ouro.fato_lead
where dia = getvariable('dia')
order by inicio_em;

.print '== Visitas e negócios'
select
  (select count(*) from ouro.fato_visita  where marcada_para::date = getvariable('dia')) as visitas_marcadas,
  (select count(*) from ouro.fato_negocio where created_at::date   = getvariable('dia') and e_cliente)     as negocios_novos,
  (select count(*) from ouro.fato_negocio where created_at::date   = getvariable('dia') and not e_cliente) as novos_de_parceiros,
  (select count(*) from ouro.fato_negocio where ganho_em::date     = getvariable('dia')) as negocios_ganhos;
