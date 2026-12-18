-- =====================================================================
-- O esquema analítico (Imova primeiro, 18/12/2026)
-- =====================================================================
-- O laboratório de dados (`apps/dados`) tira os dados do CRM para um armazém
-- próprio (DuckDB) e calcula as métricas fora do banco de produção. Esta
-- migração é a PORTA dele: o esquema `analitica`, só com views, e o usuário
-- `analitica_leitura`, que lê esse esquema e nada mais.
--
-- O QUE NÃO SAI (LGPD): nome, telefone, e-mail, Instagram, texto de mensagem,
-- transcrição, mídia, resumo da IA, anotação livre, endereço e proprietário do
-- imóvel. As pessoas aparecem só pelo id interno (pseudônimo). Texto livre que
-- possa carregar nome ou telefone (motivo, observação, evidência) também fica.
--
-- COMO LÊ: as views são do dono das tabelas e leem como ele (sem
-- `security_invoker`), porque o `analitica_leitura` não tem nenhum acesso às
-- tabelas de `public`. O esquema `analitica` não é exposto pela API (não está
-- em `[api].schemas`) e anon e authenticated não recebem nada nele.
--
-- A SENHA não fica aqui: o usuário nasce com LOGIN e sem senha (não entra) e
-- quem administra define a senha uma vez, fora do git:
--   alter role analitica_leitura password '...';
-- Só leitura no próprio papel (`default_transaction_read_only`), tempo máximo
-- por consulta e no máximo 3 conexões.
--
-- Só na Imova: as views leem tabelas que a KOMUNE não tem (pedidos de visita,
-- chegadas, desfechos, imóveis, anúncios, mercado). Na KOMUNE não faz nada; quando
-- ela entrar no laboratório, uma migração própria cria a porta dela.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O esquema analítico é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create schema if not exists analitica;
revoke all on schema analitica from public, anon, authenticated;
comment on schema analitica is
  'Views só de leitura para o laboratório de dados (apps/dados), sem dado pessoal direto. Lido pelo papel analitica_leitura.';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'analitica_leitura') then
    create role analitica_leitura login noinherit;
  end if;
end
$$;
alter role analitica_leitura connection limit 3;
alter role analitica_leitura set default_transaction_read_only = on;
alter role analitica_leitura set statement_timeout = '120s';
alter role analitica_leitura set search_path = analitica;
alter role analitica_leitura set timezone = 'America/Fortaleza';

-- ---------------------------------------------------------------------
-- 1. Atendimento
-- ---------------------------------------------------------------------
-- A lista das conversas de teste da IA. O Postgres confere a permissão de uma
-- função chamada numa view contra QUEM LÊ, e o papel de leitura não entra no
-- esquema `app` (onde há funções que leem muito mais). Esta porta devolve só
-- a lista de ids, com os poderes do dono.
create or replace function analitica.conversas_de_teste()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select app.ia_conversas_de_teste()
$$;
revoke all on function analitica.conversas_de_teste() from public, anon, authenticated;

create or replace view analitica.conversas as
select
  c.id,
  c.channel::text                                   as canal_de_mensagem,
  c.organization_id,
  c.contact_id,
  c.deal_id,
  c.assignee_id                                     as responsavel_id,
  c.setor_id,
  c.status,
  c.created_at,
  c.introducao_em,
  c.last_message_at,
  c.last_inbound_at,
  c.last_outbound_at,
  c.arquivada_em,
  c.bloqueada_em,
  c.id = any (analitica.conversas_de_teste())    as de_teste,
  c.updated_at
from public.conversations c;
comment on view analitica.conversas is
  'Uma linha por conversa, sem telefone, nome nem resumo. de_teste = conversa de teste da IA (fica fora das métricas).';

create or replace view analitica.mensagens as
select
  m.id,
  m.conversation_id,
  m.direction::text                                 as sentido,
  m.type::text                                      as tipo,
  m.tipo_na_meta,
  m.status::text                                    as situacao,
  m.author_kind                                     as autor,
  m.sent_by                                         as enviada_por_id,
  m.origin                                          as origem,
  m.is_first_contact                                as primeiro_contato,
  m.business_initiated                              as iniciada_pela_empresa,
  m.billable_category                               as categoria_cobrada,
  m.cost_usd                                        as custo_usd,
  m.template_id is not null                         as de_modelo,
  m.created_at,
  m.sent_at,
  m.delivered_at,
  m.read_at,
  m.failed_at,
  m.apagada_em
from public.messages m;
comment on view analitica.mensagens is
  'Cada mensagem: sentido (in/out), autor (IA, equipe, sistema), tipo e horários. Nunca o texto, a transcrição nem a mídia.';

create or replace view analitica.chegadas as
select
  ch.id,
  ch.conversation_id,
  ch.inicio_em,
  ch.situacao,
  ch.canal,
  coalesce(ch.subcanal_marcado, ch.subcanal_automatico) as subcanal,
  ch.canal_automatico,
  ch.canal_marcado,
  ch.decidido_por,
  ch.regra_slug,
  ch.confianca,
  ch.codigo_do_anuncio,
  ch.marcado_em,
  ch.fechada_em,
  ch.created_at
from public.chegadas ch;
comment on view analitica.chegadas is
  'O canal de chegada de cada episódio de conversa (Placa, Anúncios, Redes sociais...), sem as evidências em texto.';

create or replace view analitica.desfechos as
select
  d.id,
  d.conversation_id,
  d.deal_id,
  d.desfecho,
  d.lost_reason_id                                  as motivo_de_perda_id,
  d.de_etapa,
  d.para_etapa,
  d.quem                                            as por_id,
  d.em,
  d.desfeito_em
from public.conversa_desfechos d;
comment on view analitica.desfechos is 'Como cada conversa terminou (fechou, desistiu, pode voltar).';

-- ---------------------------------------------------------------------
-- 2. Funil
-- ---------------------------------------------------------------------
create or replace view analitica.funis as
select p.id, p.slug, p.name as nome, p.kind as tipo, p.position as posicao
from public.pipelines p;

create or replace view analitica.etapas as
select
  s.id, s.pipeline_id, s.slug, s.name as nome, s.position as posicao,
  s.temperature::text as temperatura, s.is_won as ganho, s.is_lost as perda,
  s.is_entry as entrada, s.is_terminal as final, s.sla_hours as sla_horas, s.retired_at as aposentada_em
from public.stages s;

create or replace view analitica.negocios as
select
  d.id,
  d.organization_id,
  d.pipeline_id,
  d.stage_id,
  d.status::text                                    as situacao,
  d.owner_id                                        as responsavel_id,
  d.temperature::text                               as temperatura,
  d.tier,
  d.score,
  d.source_id                                       as fonte_id,
  d.last_channel::text                              as ultimo_canal,
  d.created_at,
  d.entered_stage_at                                as entrou_na_etapa_em,
  d.last_activity_at                                as ultima_atividade_em,
  d.won_at                                          as ganho_em,
  d.lost_at                                         as perdido_em,
  d.lost_reason_id                                  as motivo_de_perda_id,
  d.updated_at
from public.deals d;
comment on view analitica.negocios is 'Cada negócio: etapa, temperatura, datas de ganho e perda. Sem resumo nem próxima ação em texto.';

create or replace view analitica.etapas_historico as
select h.id, h.deal_id, h.from_stage_id as de_etapa_id, h.to_stage_id as para_etapa_id,
       h.changed_by as por_id, h.changed_at as em
from public.deal_stage_history h;
comment on view analitica.etapas_historico is 'Cada mudança de etapa, com data (por_id nulo = automação).';

-- ---------------------------------------------------------------------
-- 3. Visitas
-- ---------------------------------------------------------------------
create or replace view analitica.visitas as
select
  t.id,
  t.deal_id,
  t.organization_id,
  t.status::text                                    as situacao,
  t.origin                                          as origem,
  t.assignee_id                                     as responsavel_id,
  t.due_at                                          as marcada_para,
  t.completed_at                                    as concluida_em,
  t.created_at,
  vi.codigo                                         as imovel_codigo,
  vi.anuncio_id,
  vi.origem                                         as origem_do_imovel
from public.tasks t
left join public.visita_imoveis vi on vi.task_id = t.id
where t.kind = 'visit'::app.task_kind;
comment on view analitica.visitas is 'As visitas da Agenda (tarefa de visita) com o código do imóvel; sem endereço.';

create or replace view analitica.visita_pedidos as
select
  v.id, v.conversation_id, v.organization_id, v.anuncio_id, v.imovel_codigo,
  v.data, v.periodo, v.hora, v.situacao, v.marcada_para, v.decidido_em,
  v.respondido_em, v.task_id, v.criado_em
from public.visita_pedidos v;
comment on view analitica.visita_pedidos is 'Pedidos de visita que a IA combinou com o cliente; sem o que o cliente disse.';

create or replace view analitica.reunioes as
select
  r.id, r.organization_id, r.deal_id, r.conversation_id, r.dono_id,
  r.formato, r.inicio, r.fim, r.estado, r.marcada_por, r.confirmada_em,
  r.remarcada_de, r.task_id, r.criada_em, r.atualizada_em
from public.reunioes r;
comment on view analitica.reunioes is 'Reuniões e visitas da Agenda (ADR-15); sem título, local, link nem observação.';

-- ---------------------------------------------------------------------
-- 4. Imóveis da casa
-- ---------------------------------------------------------------------
create or replace view analitica.imoveis as
select
  a.id, a.codigo, a.situacao, a.tipo, a.negocio,
  a.preco_venda, a.preco_aluguel, a.periodo_aluguel, a.condominio,
  a.area_util, a.area_total, a.quartos, a.suites, a.banheiros, a.vagas,
  a.cidade, a.bairro, a.origem,
  a.criado_em, a.publicado_em, a.saiu_do_ar_em, a.excluido_em, a.updated_at
from public.anuncios a;
comment on view analitica.imoveis is 'Os imóveis anunciados pela casa (Canal Pro); sem proprietário, endereço, coordenadas nem descrição.';

-- ---------------------------------------------------------------------
-- 5. Mercado (anúncios de terceiros coletados pelo Cientista)
-- ---------------------------------------------------------------------
create or replace view analitica.mercado_anuncios as
select
  a.id, a.fonte, a.modo, a.tipo, a.subtipo, a.sub, a.preco,
  a.area_util, a.area_total, a.area_ref, a.m2, a.quartos, a.suites, a.vagas,
  a.bairro, a.cidade, a.regiao_id,
  a.primeira_vez_visto, a.ultima_vez_visto, a.saiu_do_ar_em, a.faltas, a.estado,
  a.grupo_dup, a.representante, a.nosso_imovel, a.nosso_imovel_codigo,
  a.consulta_completa, a.primeira_coleta_id, a.ultima_coleta_id
from public.mercado_anuncios a;

create or replace view analitica.mercado_anuncio_precos as
select p.id, p.anuncio_id, p.visto_em, p.preco, p.coleta_id
from public.mercado_anuncio_precos p;

create or replace view analitica.mercado_coletas as
select c.id, c.fonte, c.regiao_id, c.origem, c.inicio, c.fim, c.situacao, c.quantos, c.novos, c.recusados
from public.mercado_coletas c;

create or replace view analitica.mercado_regioes as
select r.id, r.nome, r.curto, r.cidade, r.uf, r.papel, r.litoral, r.ativa
from public.mercado_regioes r;

create or replace view analitica.mercado_celulas as
select c.regiao_id, c.modo, c.sub, c.n, c.q1, c.mediana, c.q3, c.n_anterior,
       c.mediana_anterior, c.estado, c.salto, c.calculada_em
from public.mercado_celulas c;

-- ---------------------------------------------------------------------
-- 6. Quem lê
-- ---------------------------------------------------------------------
grant usage on schema analitica to analitica_leitura;
grant select on all tables in schema analitica to analitica_leitura;
grant execute on function analitica.conversas_de_teste() to analitica_leitura;
revoke all on all tables in schema analitica from public, anon, authenticated;
  $ddl$;
end $imova$;
