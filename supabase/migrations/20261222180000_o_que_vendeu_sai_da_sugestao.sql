-- =====================================================================
-- O imóvel vendido sai das sugestões — só na Imova (22/12/2026)
--
-- O DEFEITO. Não havia como dizer ao CRM que um imóvel foi vendido. O de 1.338 m²
-- de Pipa, vendido em 10/12, seguia sendo sugerido a 7 clientes ("quem na base
-- combina"), aparecia em "Para decidir" como lote a chamar, e a mesa de vendas
-- mandava oferecê-lo. O imóvel em rascunho também contava. Das 21 sugestões
-- abertas em 22/12, 17 eram de imóvel vendido, dividido ou indisponível.
--
-- O QUE ENTRA:
--   1. `anuncios.vendido_em` e `vendido_por`, e `public.anuncio_vendido`: marca e
--      desmarca, com a escolha de tirar o anúncio do ar junto ou não (o anúncio
--      pode continuar no ar de propósito, trazendo cliente para os vizinhos);
--   2. `app.imovel_a_oferecer(anuncio)`: no ar, sem exclusão e não vendido. As
--      sugestões, os lotes da Prospecção, o "Para decidir", o painel dos agentes e
--      a mesa de vendas passam a usar essa conta;
--   3. o vendido não pede público novo à IA (é gasto a menos, nunca a mais).
--
-- O QUE NÃO MUDA: o arquivo do Canal Pro (só muda se a pessoa mandar tirar do ar),
-- o que a IA que atende sabe do imóvel (isso é do caderno) e as sugestões já
-- gravadas: desmarcar traz todas de volta.
--
-- KOMUNE: as colunas não existem lá, porque a tabela de anúncios é usada só na
-- Imova. Nada muda.
--
-- COMO DESFAZER: trocar os trechos de volta nas funções da lista da seção 3;
-- drop function public.anuncio_vendido(uuid, boolean, boolean),
-- app.imovel_a_oferecer(uuid), app.imovel_vendido(text);
-- alter table public.anuncios drop column vendido_em, drop column vendido_por
-- (antes, recriar public.anuncios_na_lista sem `vendido_em`).
-- =====================================================================

do $x$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O imóvel vendido é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A marca
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.anuncios
  add column if not exists vendido_em  timestamptz,
  add column if not exists vendido_por uuid references public.profiles (id) on delete set null
  $ddl$;
  execute $ddl$
comment on column public.anuncios.vendido_em is
  'Quando a equipe marcou o imóvel como vendido ou alugado (22/12/2026). Ele deixa de ser sugerido a clientes; o anúncio só sai do ar se a pessoa pedir.'
  $ddl$;

  execute $ddl$
create or replace function app.imovel_a_oferecer(p_anuncio uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.anuncios a
                  where a.id = p_anuncio and a.excluido_em is null
                    and a.situacao = 'no_ar' and a.vendido_em is null)
$$
  $ddl$;
  execute $ddl$
comment on function app.imovel_a_oferecer(uuid) is
  'O imóvel pode ser oferecido a um cliente: anúncio no ar, sem exclusão e não marcado como vendido (22/12/2026).'
  $ddl$;
  revoke all on function app.imovel_a_oferecer(uuid) from public, anon, authenticated;

  execute $ddl$
create or replace function app.imovel_vendido(p_codigo text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.anuncios a
                  where a.codigo = p_codigo and a.excluido_em is null and a.vendido_em is not null)
$$
  $ddl$;
  revoke all on function app.imovel_vendido(text) from public, anon, authenticated;

  execute $ddl$
create or replace function public.anuncio_vendido(p_id uuid, p_vendido boolean, p_tirar_do_ar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a     public.anuncios%rowtype;
  v_ar  jsonb;
  v_sug int := 0;
begin
  if not app.admin_ou_gestor() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into a from public.anuncios where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_encontrado');
  end if;
  if a.excluido_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'excluido');
  end if;
  if p_vendido is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_escolha');
  end if;

  select count(*) into v_sug from public.anuncio_publico_combina k
   where k.anuncio_id = p_id and k.situacao = 'aberta';

  if p_vendido then
    update public.anuncios
       set vendido_em = coalesce(vendido_em, now()), vendido_por = coalesce(vendido_por, auth.uid()),
           atualizado_por = auth.uid(), updated_at = now()
     where id = p_id;
    if coalesce(p_tirar_do_ar, false) and a.situacao = 'no_ar' then
      v_ar := public.anuncio_tirar_do_ar(p_id);
      if not coalesce((v_ar ->> 'ok')::boolean, false) then
        raise exception 'Não deu para tirar o anúncio do ar: %', v_ar ->> 'motivo';
      end if;
    end if;
  else
    update public.anuncios
       set vendido_em = null, vendido_por = null, atualizado_por = auth.uid(), updated_at = now()
     where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'vendido', p_vendido, 'sugestoes', v_sug,
                            'no_ar', (select x.situacao = 'no_ar' from public.anuncios x where x.id = p_id));
end $$
  $ddl$;
  execute $ddl$
comment on function public.anuncio_vendido(uuid, boolean, boolean) is
  'Marca (ou desmarca) o imóvel como vendido ou alugado; só admin e gestor. Com p_tirar_do_ar, o anúncio sai do ar junto. O marcado sai das sugestões, dos lotes da Prospecção e do Para decidir; desmarcar traz tudo de volta. Não fala com cliente nem chama IA (22/12/2026).'
  $ddl$;
  revoke all on function public.anuncio_vendido(uuid, boolean, boolean) from public, anon;
  grant execute on function public.anuncio_vendido(uuid, boolean, boolean) to authenticated;

  -- -------------------------------------------------------------------
  -- 2. A lista de Anúncios mostra a marca (coluna nova, no fim)
  -- -------------------------------------------------------------------
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'anuncios_na_lista' and column_name = 'vendido_em') then
    v_def := pg_get_viewdef('public.anuncios_na_lista'::regclass, true);
    v_n := (char_length(v_def) - char_length(replace(v_def, 'AS falta_pino', ''))) / char_length('AS falta_pino');
    if v_n <> 1 then
      raise exception 'anuncios_na_lista não está no banco como esperado: nada foi trocado.';
    end if;
    execute 'create or replace view public.anuncios_na_lista with (security_invoker = true) as '
            || replace(v_def, 'AS falta_pino', 'AS falta_pino, a.vendido_em');
  end if;

  -- -------------------------------------------------------------------
  -- 3. Quem sugere passa a perguntar se o imóvel ainda pode ser oferecido
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      -- "Quem na base combina", na aba Clientes dos lotes
      ('public.clientes_para_lotes()',
       'join public.anuncios a on a.id = k.anuncio_id and a.excluido_em is null and a.situacao = ''no_ar''',
       'join public.anuncios a on a.id = k.anuncio_id and app.imovel_a_oferecer(a.id)', 1),
      -- O lote que a Prospecção cria sozinha
      ('app.prospeccao_lote_garantir(uuid)',
       'where an.id = p_anuncio and an.excluido_em is null and an.situacao = ''no_ar'';',
       'where an.id = p_anuncio and app.imovel_a_oferecer(an.id);', 1),
      -- O pedido de público à IA: vendido não pede
      ('app.publico_pedir(uuid, timestamptz)',
       'a.excluido_em is null and a.situacao in (''no_ar'', ''rascunho''))',
       'a.excluido_em is null and a.vendido_em is null and a.situacao in (''no_ar'', ''rascunho''))', 1),
      -- O painel dos agentes: o número e a lista do que espera
      ('public.agentes_painel()',
       'from public.anuncio_publico_combina k where k.situacao = ''aberta'')',
       'from public.anuncio_publico_combina k where k.situacao = ''aberta'' and app.imovel_a_oferecer(k.anuncio_id))', 1),
      ('app.agentes_painel_esperando(text)',
       'where p_agente = ''prospeccao'' and k.situacao = ''aberta''',
       'where p_agente = ''prospeccao'' and k.situacao = ''aberta'' and app.imovel_a_oferecer(a.id)', 1),
      ('app.agentes_painel_esperando(text)',
       'where p_agente = ''prospeccao'' and r.situacao = ''pronto'' and app.terreno_grande(a.id)',
       'where p_agente = ''prospeccao'' and r.situacao = ''pronto'' and app.imovel_a_oferecer(a.id) and app.terreno_grande(a.id)', 1),
      -- Para decidir: os lotes e as construtoras
      ('public.para_decidir()',
       'and a.situacao = ''no_ar'' and a.excluido_em is null',
       'and app.imovel_a_oferecer(a.id)', 2),
      -- A mesa de vendas ("combina com o X e não recebeu")
      ('app.imova_mesa_agora()',
       'where l.finalidade is not null and l.valor_max is not null',
       'where l.finalidade is not null and l.valor_max is not null and not app.imovel_vendido(k.codigo)', 1)
    ) as x (funcao, de, para, vezes)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> t.vezes then
      raise exception 'Em %, esperava % vez(es) o trecho "%" e achei %: nada foi trocado.', t.funcao, t.vezes, t.de, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;

  -- A ficha do anúncio diz que ele foi vendido, e não lista ninguém para chamar.
  v_def := pg_get_functiondef('public.publico_do_anuncio(uuid)'::regprocedure);
  if (char_length(v_def) - char_length(replace(v_def, 'where k.anuncio_id = p_anuncio and k.situacao = ''aberta''', '')))
     / char_length('where k.anuncio_id = p_anuncio and k.situacao = ''aberta''') <> 1 then
    raise exception 'public.publico_do_anuncio não está no banco como esperado: nada foi trocado.';
  end if;
  execute replace(v_def, 'where k.anuncio_id = p_anuncio and k.situacao = ''aberta''',
                  'where k.anuncio_id = p_anuncio and k.situacao = ''aberta''
         and not exists (select 1 from public.anuncios v where v.id = p_anuncio and v.vendido_em is not null)');
end
$x$;

notify pgrst, 'reload schema';
