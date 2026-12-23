-- As conversas de WhatsApp, já com as mensagens contadas. Reação, aviso do WhatsApp e mensagem que
-- não saiu ficam fora: elas não são alguém falando.
with mensagens as (
  select
    conversation_id,
    min(em) as primeira_em,
    max(em) as ultima_em,
    arg_max(quem, em) as quem_por_ultimo,
    count(*) as quantas,
    count(*) filter (where quem = 'contato') as da_pessoa,
    count(*) filter (where quem = 'IA') as da_ia,
    count(*) filter (where quem = 'equipe') as da_equipe
  from {{ ref('fato_mensagem') }}
  where tipo not in ('reaction', 'system') and situacao not in ('failed', 'queued')
  group by conversation_id
), chegadas as (
  select conversation_id, count(*) as quantas
  from {{ ref('fato_lead') }}
  group by conversation_id
)
select
  coalesce(p.perfil, 'cliente') as tipo_de_pessoa,
  p.perfil is null as e_cliente,
  m.primeira_em as primeira_mensagem_em,
  m.ultima_em as ultima_mensagem_em,
  round(epoch(current_timestamp - m.ultima_em) / 86400.0, 1) as dias_sem_mensagem,
  m.quem_por_ultimo as quem_escreveu_por_ultimo,
  coalesce(m.quem_por_ultimo = 'contato', false) as a_pessoa_escreveu_por_ultimo,
  coalesce(m.quantas, 0) as quantas_mensagens,
  coalesce(m.da_pessoa, 0) as mensagens_da_pessoa,
  coalesce(m.da_ia, 0) as mensagens_da_ia,
  coalesce(m.da_equipe, 0) as mensagens_da_equipe,
  coalesce(ch.quantas, 0) as quantas_vezes_chegou,
  c.arquivada_em is not null as foi_concluida,
  c.arquivada_em as concluida_em,
  c.bloqueada_em is not null as foi_bloqueada,
  c.id as codigo_da_conversa,
  c.organization_id as codigo_da_ficha,
  c.responsavel_id as codigo_do_responsavel
from {{ ref('stg_conversas') }} c
left join mensagens m on m.conversation_id = c.id
left join chegadas ch on ch.conversation_id = c.id
left join {{ ref('stg_perfis') }} p on p.organization_id = c.organization_id
where not coalesce(c.de_teste, false)
