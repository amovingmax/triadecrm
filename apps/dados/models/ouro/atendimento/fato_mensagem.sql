-- Uma mensagem por linha (sem o texto: ele não sai do CRM), de conversa que não é de teste.
-- Serve para as perguntas do dia a dia sem descer à prata: quem falou hoje, quantas mensagens
-- a IA mandou, quanto a equipe respondeu.
--
-- `chegada_id` liga a mensagem ao lead (fato_lead): a chegada mais recente da mesma conversa que
-- começou antes dela. Mensagem de antes da primeira chegada fica sem lead.
with conversas as (
  select c.id, c.organization_id, coalesce(pf.perfil, 'cliente') as perfil
  from {{ ref('stg_conversas') }} c
  left join {{ ref('stg_perfis') }} pf on pf.organization_id = c.organization_id
  where not coalesce(c.de_teste, false)
), mensagens as (
  select m.*, c.organization_id, c.perfil, timezone('America/Fortaleza', m.em) as em_local
  from {{ ref('stg_mensagens') }} m
  join conversas c on c.id = m.conversation_id
)
select
  m.id as mensagem_id,
  m.conversation_id,
  m.organization_id,
  ch.id as chegada_id,
  m.perfil,
  m.perfil = 'cliente' as e_cliente,
  m.sentido,
  case when m.sentido = 'in' then 'contato' else coalesce(m.quem, m.autor) end as quem,
  m.enviada_por_id,
  m.tipo,
  m.situacao,
  m.resposta as e_resposta,
  coalesce(m.de_modelo, false) as de_modelo,
  coalesce(m.primeiro_contato, false) as primeiro_contato,
  m.custo_usd,
  m.em,
  cast(m.em_local as date) as dia,
  cast(date_trunc('week', m.em_local) as date) as semana,
  hour(m.em_local) as hora,
  m.created_at as criada_em,
  m.sent_at as enviada_em,
  m.delivered_at as entregue_em,
  m.read_at as lida_em,
  m.failed_at as falhou_em,
  m.apagada_em,
  m.apagada_em is not null as apagada
from mensagens m
asof left join {{ ref('stg_chegadas') }} ch
  on ch.conversation_id = m.conversation_id and m.em >= ch.inicio_em
