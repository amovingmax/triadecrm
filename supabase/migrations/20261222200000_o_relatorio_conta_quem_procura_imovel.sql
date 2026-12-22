-- =====================================================================
-- Os relatórios contam só quem procura imóvel — só na Imova (22/12/2026)
--
-- O DEFEITO. Os 11 inquilinos e 6 colaboradores marcados como Parceiro entravam em
-- todos os relatórios como se fossem leads: nos leads novos, no tempo de resposta,
-- na origem, nos mais quentes e no ranking dos imóveis (um cadastro de teste de um
-- colaborador era o "líder" de dois terrenos). E a procura por bairro lia o texto
-- da IA ao pé da letra: Pipa aparecia em seis linhas ("Pipa", "Região de Pipa
-- (vizinhança do Parque...)", "Pipa (citado como Pioa)..."), com 1 ou 2 clientes em
-- cada, e perdia para Ponta Negra.
--
-- O QUE MUDA:
--   1. quem é só Parceiro (`app.so_parceiro`, 20261222190000) sai da base dos
--      relatórios. Quem comprou ou alugou pela Imova continua contando;
--   2. `app.imova_lugares_do_texto`: o texto da IA vira o nome do lugar, pelo
--      cadastro das regiões do mercado e pelos bairros dos anúncios. Um cliente
--      conta uma vez em cada lugar. Sem lugar conhecido, fica o texto, curto e sem
--      parênteses.
--
-- A IA GASTA MENOS, nunca mais: o conselheiro de vendas lê a mesma lista de leads,
-- então deixa de aconselhar sobre inquilino e colaborador. Nenhum texto de prompt
-- muda.
--
-- KOMUNE: nada (estes relatórios são só da Imova).
--
-- COMO DESFAZER: trocar os trechos de volta nas funções da lista abaixo; drop
-- function app.imova_lugares_do_texto(text).
-- =====================================================================

do $x$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Os relatórios que vendem são só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  execute $ddl$
create or replace function app.imova_lugares_do_texto(p_texto text)
returns table (lugar text, chave text)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    -- Só letras e números: "(região de Pipa/Cordeiro)" também é Pipa.
    select ' ' || btrim(regexp_replace(app.mercado_texto_chave(p_texto), '[^a-z0-9]+', ' ', 'g')) || ' ' as c
     where nullif(btrim(coalesce(p_texto, '')), '') is not null
  ),
  -- O nome que aparece é o curto ("Pipa", e não "Pipa, Tibau do Sul"). A região que
  -- junta muitos bairros (a da BONOR, em Parnamirim) aparece pelo bairro citado.
  conhecidos as (
    select case when cardinality(r.chaves) > 3 then initcap(k.chave) else r.curto end as nome,
           app.mercado_texto_chave(k.chave) as chave,
           case when cardinality(r.chaves) > 3 then r.id || ':' || k.chave else r.id end as grupo, 1 as ordem
      from public.mercado_regioes r
     cross join lateral unnest(r.chaves) as k (chave)
     where r.ativa
    union all
    select max(btrim(a.bairro)), app.mercado_texto_chave(a.bairro), 'b:' || app.mercado_texto_chave(a.bairro), 2
      from public.anuncios a
     where a.excluido_em is null and char_length(btrim(coalesce(a.bairro, ''))) >= 4
       -- "Centro" sozinho não é lugar nenhum: há um em cada cidade.
       and app.mercado_texto_chave(a.bairro) <> 'centro'
     group by app.mercado_texto_chave(a.bairro)
  ),
  achados as (
    select distinct on (k.grupo) k.nome, k.chave, k.grupo, k.ordem
      from conhecidos k cross join t
     where k.chave <> '' and strpos(t.c, ' ' || k.chave || ' ') > 0
     order by k.grupo, char_length(k.chave) desc
  ),
  -- "Praia de Tabatinga" (bairro do anúncio) é a mesma Tabatinga da região; "Parnamirim"
  -- dentro de "Nova Parnamirim" também não conta duas vezes.
  unicos as (
    select a.nome, a.chave, a.grupo
      from achados a
     where not exists (select 1 from achados b
                        where b.grupo <> a.grupo
                          and ((b.ordem < a.ordem
                                and (strpos(' ' || a.chave || ' ', ' ' || b.chave || ' ') > 0))
                               or (b.ordem = a.ordem and char_length(b.chave) > char_length(a.chave)
                                   and strpos(' ' || b.chave || ' ', ' ' || a.chave || ' ') > 0)))
  ),
  soltos as (
    select left(btrim(p), 40) as nome
      from t cross join lateral regexp_split_to_table(regexp_replace(p_texto, '\([^)]*\)?', ' ', 'g'),
                                                      '\s*(,|;|/|\se\s|\sou\s)\s*') p
     where not exists (select 1 from unicos)
  )
  select u.nome, 'lugar:' || u.grupo from unicos u
  union all
  select distinct on (app.mercado_texto_chave(s.nome)) s.nome, 'texto:' || app.mercado_texto_chave(s.nome)
    from soltos s where char_length(s.nome) >= 3
$$
  $ddl$;
  execute $ddl$
comment on function app.imova_lugares_do_texto(text) is
  'Os lugares citados num texto livre de bairro ("Região de Pipa (vizinhança...)" vira Pipa), pelo cadastro das regiões do mercado e pelos bairros dos anúncios; sem lugar conhecido, o próprio texto, curto. Uma linha por lugar (22/12/2026).'
  $ddl$;
  revoke all on function app.imova_lugares_do_texto(text) from public, anon, authenticated;

  for t in
    select * from (values
      -- A base de quase todos os painéis (e do conselheiro).
      ('app.imova_leads_agora()',
       'and not app.is_suppressed(c.peer_phone_e164, null, null)',
       'and not app.is_suppressed(c.peer_phone_e164, null, null)
       and not app.so_parceiro(c.organization_id)', 1),
      ('app.imova_funil_periodo(timestamptz, timestamptz)',
       'and (o.id is null or o.kind::text <> ''fornecedor'')',
       'and (o.id is null or o.kind::text <> ''fornecedor'')
       and not app.so_parceiro(c.organization_id)', 1),
      ('app.imova_primeiras_respostas(timestamptz, timestamptz)',
       'and (o.id is null or o.kind::text <> ''fornecedor'')',
       'and (o.id is null or o.kind::text <> ''fornecedor'')
     and not app.so_parceiro(c.organization_id)', 1),
      ('app.origem_chegadas(timestamptz, timestamptz)',
       'and c.conversation_id is distinct from app.ia_conversa_de_treino()',
       'and c.conversation_id is distinct from app.ia_conversa_de_treino()
     and not app.so_parceiro(cv.organization_id)', 1),
      ('public.relatorio_imova_quentes(integer)',
       'and not app.is_suppressed(c.peer_phone_e164, null, null)',
       'and not app.is_suppressed(c.peer_phone_e164, null, null)
       and not app.so_parceiro(c.organization_id)', 1),
      -- A visão geral: leads novos, o agora, as objeções e a procura (duas vezes).
      ('public.relatorio_imova_visao_geral(date, date)',
       'and m.conversation_id is distinct from v_treino',
       'and m.conversation_id is distinct from v_treino
       and not exists (select 1 from public.conversations cp
                        where cp.id = m.conversation_id and app.so_parceiro(cp.organization_id))', 1),
      ('public.relatorio_imova_visao_geral(date, date)',
       'where c.id is distinct from v_treino
     and c.arquivada_em is null',
       'where c.id is distinct from v_treino
     and not app.so_parceiro(c.organization_id)
     and c.arquivada_em is null', 1),
      ('public.relatorio_imova_visao_geral(date, date)',
       'where c.last_inbound_at >= v_de and c.created_at < v_fim and c.id is distinct from v_treino',
       'where c.last_inbound_at >= v_de and c.created_at < v_fim and c.id is distinct from v_treino
       and not app.so_parceiro(c.organization_id)', 1),
      ('public.relatorio_imova_visao_geral(date, date)',
       'and coalesce(o.kind::text, ''produtor'') <> ''fornecedor''',
       'and coalesce(o.kind::text, ''produtor'') <> ''fornecedor''
       and not app.so_parceiro(c.organization_id)', 2),
      ('public.relatorio_imova_visao_geral(date, date)',
       'select btrim(b) as bairro, lower(extensions.unaccent(btrim(b))) as chave
      from perfis p
      cross join lateral regexp_split_to_table(coalesce(p.d -> ''bairros'' ->> ''valor'', ''''), ''\s*(,|;|/|\se\s|\sou\s)\s*'') b
     where char_length(btrim(b)) >= 3',
       'select l.lugar as bairro, l.chave
      from perfis p
      cross join lateral app.imova_lugares_do_texto(p.d -> ''bairros'' ->> ''valor'') l', 1),
      ('public.relatorio_imova_visao_geral(date, date)',
       'select lower(extensions.unaccent(btrim(a.bairro))) as chave, count(*) as n
      from public.anuncios a
     where a.excluido_em',
       'select l.chave, count(*) as n
      from public.anuncios a
      cross join lateral app.imova_lugares_do_texto(a.bairro) l
     where a.excluido_em', 1),
      ('public.relatorio_imova_visao_geral(date, date)',
       'select lower(extensions.unaccent(btrim(m.bairro))), count(*)
      from public.anuncios_no_canal_pro m',
       'select l.chave, count(*)
      from public.anuncios_no_canal_pro m
      cross join lateral app.imova_lugares_do_texto(m.bairro) l', 1)
    ) as x (funcao, de, para, vezes)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> t.vezes then
      raise exception 'Em %, esperava % vez(es) o trecho "%" e achei %: nada foi trocado.', t.funcao, t.vezes, t.de, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end
$x$;
