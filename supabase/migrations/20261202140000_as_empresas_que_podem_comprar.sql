-- =====================================================================
-- Prospecção, Etapa 2: as empresas que podem comprar os terrenos grandes
-- (Imova, 02/12/2026)
-- =====================================================================
-- Proposta aprovada pelo dono em 02/12 ("Aprovo, pode começar"). Os três
-- terrenos grandes da Imova (TE0001, TE0002 e TE0003, R$ 11,8 milhões) não
-- têm comprador na base: o público é construtora e incorporadora, que não
-- chega pelo portal.
--
--   1. A lista: uma vez por mês, o worker lê no Minha Receita (espelho público
--      e aberto dos dados de CNPJ da Receita Federal; o site da Receita proíbe
--      acesso automático no robots.txt) as empresas ATIVAS da Grande Natal
--      cuja atividade principal é incorporação (4110-7/00) ou construção de
--      edifícios (4120-4/00). Sem MEI, sem empresário individual, sem sócios,
--      sem CPF: só o dado da empresa (nome, atividade, cidade, porte,
--      capital, abertura, telefone comercial). Grava por
--      `public.compradoras_gravar` e fecha por `public.compradoras_fechar`.
--      Cada prédio costuma ser uma empresa (SPE): o worker junta as da mesma
--      incorporadora num `grupo` (mesma raiz de CNPJ ou mesmo telefone).
--   2. Os terrenos de R$ 1 milhão ou mais (no ar ou em rascunho) ganham na
--      ficha "Empresas que podem comprar" (`public.compradoras_do_terreno`):
--      os 15 grupos com mais cara de comprar aquele terreno, pela conta
--      (`app.compradoras_para`): capital de R$ 1 milhão ou mais, prédios
--      abertos nos últimos 3 anos, quantas empresas, se constrói na mesma
--      cidade do terreno.
--   3. A IA escreve um roteiro curto de ligação por terreno
--      (`roteiro-do-terreno@v1`, trabalho `montar_roteiro`), refeito quando o
--      terreno ou o público dele muda.
--   4. A equipe escolhe: "Criar ficha" (`public.compradora_virar_ficha`)
--      cria a ficha de Comprador no funil Clientes pelo cadastro rápido de
--      sempre (que confere telefone repetido e bloqueado), e o "Ligar" de
--      sempre aparece; "Não serve" (`public.compradora_nao_serve`) tira o
--      grupo daquele terreno.
--   5. O acerto: a última ligação para a ficha terminou em "Interessado" ou
--      "Reunião marcada".
--
-- A IA não liga nem manda mensagem para ninguém; nada de WhatsApp para essas
-- empresas. Quem pedir para não ser procurado fica `do_not_contact` pela ficha
-- e o cadastro rápido recusa o telefone suprimido.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: `select cron.unschedule('compradoras_rodar')`; voltar o
-- worker; reaplicar `app.diario_tarefa` de 20261202100000; drop das funções
-- `app.compradoras_*`, `app.terreno_*`, `public.compradora*`,
-- `public.compradoras_*`, `public.roteiro_*` e das tabelas
-- `public.terreno_roteiro`, `public.terreno_compradoras`,
-- `public.compradoras`, `public.compradoras_cargas`; apagar a fonte
-- `receita_cnpj` (as fichas criadas ficam: são trabalho da equipe).
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A Prospecção é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A fonte e as tabelas
  -- -------------------------------------------------------------------
  insert into public.sources (slug, name, kind, base_url, legal_basis, terms_notes, robots_ok, is_enabled,
                              config, rate_limit_seconds)
  values ('receita_cnpj', 'Receita Federal (CNPJ, pelo Minha Receita)', 'api', 'https://minhareceita.org',
          'legitimo_interesse',
          'Dados abertos do CNPJ da Receita Federal (dado público por lei), lidos uma vez por mês pelo Minha Receita, espelho público e de código aberto; o site da Receita proíbe acesso automático (robots.txt "Disallow: /"). Só empresas ativas da Grande Natal com incorporação (4110-7/00) ou construção de edifícios (4120-4/00) como atividade principal; sem MEI, sem empresário individual, sem sócios e sem CPF. Uso: a equipe da Imova liga para oferecer terreno; nada de WhatsApp; quem pedir para não ser procurado sai.',
          true, true,
          jsonb_build_object('cnaes', jsonb_build_array(4110700, 4120400), 'uf', 'RN', 'mensal', true),
          1)
  on conflict (slug) do nothing;

  execute $ddl$
create table if not exists public.compradoras_cargas (
  id         uuid primary key default gen_random_uuid(),
  pedida_em  timestamptz not null default now(),
  inicio     timestamptz,
  fim        timestamptz,
  situacao   text not null default 'pedida' check (situacao in ('pedida', 'ok', 'erro')),
  empresas   integer,
  grupos     integer,
  erro       text check (char_length(erro) <= 300)
);

create table if not exists public.compradoras (
  cnpj          text primary key check (cnpj ~ '^[0-9]{14}$'),
  grupo         text not null check (char_length(grupo) between 1 and 40),
  razao_social  text not null check (char_length(razao_social) <= 200),
  nome_fantasia text check (char_length(nome_fantasia) <= 200),
  cnae          integer not null check (cnae in (4110700, 4120400)),
  municipio     text not null check (char_length(municipio) <= 80),
  bairro        text check (char_length(bairro) <= 120),
  porte         text check (char_length(porte) <= 60),
  capital       numeric(16, 2) check (capital >= 0),
  abertura      date,
  telefone_e164 text check (telefone_e164 ~ '^\+55[1-9][0-9]{9,10}$'),
  ativa         boolean not null default true,
  carga_id      uuid references public.compradoras_cargas (id) on delete set null,
  visto_em      timestamptz not null default now()
);
create index if not exists compradoras_grupo_idx on public.compradoras (grupo) where ativa;
comment on table public.compradoras is
  'Prospecção, Etapa 2 (Imova, 02/12/2026): construtoras e incorporadoras ativas da Grande Natal, dos dados abertos do CNPJ (pelo Minha Receita), uma vez por mês. Só dado da empresa: sem MEI, sem empresário individual, sem sócios, sem CPF. `grupo` junta as empresas (SPEs) da mesma incorporadora.';

create table if not exists public.terreno_compradoras (
  anuncio_id      uuid not null references public.anuncios (id) on delete cascade,
  grupo           text not null,
  -- ficha: a equipe criou a ficha (e pode ligar). nao_serve: a equipe tirou deste terreno.
  situacao        text not null check (situacao in ('ficha', 'nao_serve')),
  organization_id uuid references public.organizations (id) on delete set null,
  decidido_por    uuid references public.profiles (id) on delete set null,
  decidido_em     timestamptz not null default now(),
  primary key (anuncio_id, grupo)
);

create table if not exists public.terreno_roteiro (
  anuncio_id     uuid primary key references public.anuncios (id) on delete cascade,
  situacao       text not null default 'na_fila' check (situacao in ('na_fila', 'pronto', 'erro')),
  chave          text not null,
  tentativas     smallint not null default 0 check (tentativas between 0 and 9),
  enfileirado_em timestamptz,
  apresentacao   text check (char_length(apresentacao) <= 300),
  o_que_contar   text check (char_length(o_que_contar) <= 500),
  perguntas      text check (char_length(perguntas) <= 300),
  se_disser_nao  text check (char_length(se_disser_nao) <= 250),
  erro           text check (char_length(erro) <= 300),
  ai_run_id      bigint,
  prompt_version text check (char_length(prompt_version) <= 80),
  feito_em       timestamptz
);

alter table public.compradoras_cargas enable row level security;
alter table public.compradoras enable row level security;
alter table public.terreno_compradoras enable row level security;
alter table public.terreno_roteiro enable row level security;
drop policy if exists compradoras_cargas_select on public.compradoras_cargas;
create policy compradoras_cargas_select on public.compradoras_cargas for select to authenticated using ((select app.is_manager()));
drop policy if exists terreno_compradoras_select on public.terreno_compradoras;
create policy terreno_compradoras_select on public.terreno_compradoras for select to authenticated using ((select app.is_manager()));
drop policy if exists terreno_roteiro_select on public.terreno_roteiro;
create policy terreno_roteiro_select on public.terreno_roteiro for select to authenticated using ((select app.is_manager()));
-- A tabela das empresas fica só para as funções: o telefone vai à tela pela regra do CRM
-- (completo para admin e gestor; o SDR liga pela ficha).
revoke all on public.compradoras_cargas, public.compradoras, public.terreno_compradoras, public.terreno_roteiro
  from anon, authenticated, service_role;
grant select on public.compradoras_cargas, public.terreno_compradoras, public.terreno_roteiro to authenticated;
grant select on public.compradoras_cargas, public.compradoras, public.terreno_compradoras, public.terreno_roteiro to service_role;

drop trigger if exists audit_terreno_compradoras on public.terreno_compradoras;
create trigger audit_terreno_compradoras after update or delete on public.terreno_compradoras
  for each row execute function app.audit();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A carga (o worker escreve)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.compradoras_gravar(p_carga uuid, p_lote jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not exists (select 1 from public.compradoras_cargas where id = p_carga and situacao = 'pedida') then
    return jsonb_build_object('ok', false, 'motivo', 'carga_fechada');
  end if;
  update public.compradoras_cargas set inicio = coalesce(inicio, now()) where id = p_carga;
  insert into public.compradoras (cnpj, grupo, razao_social, nome_fantasia, cnae, municipio, bairro, porte, capital,
                                  abertura, telefone_e164, ativa, carga_id, visto_em)
  select e ->> 'cnpj', left(e ->> 'grupo', 40),
         -- O CPF que às vezes vem no nome (11 algarismos seguidos) não fica.
         left(btrim(regexp_replace(e ->> 'razao_social', '[0-9]{11}', '', 'g')), 200),
         left(nullif(btrim(regexp_replace(coalesce(e ->> 'nome_fantasia', ''), '[0-9]{11}', '', 'g')), ''), 200),
         (e ->> 'cnae')::integer, left(e ->> 'municipio', 80), left(nullif(btrim(e ->> 'bairro'), ''), 120),
         left(nullif(btrim(e ->> 'porte'), ''), 60), nullif(e ->> 'capital', '')::numeric,
         nullif(e ->> 'abertura', '')::date,
         case when (e ->> 'telefone') ~ '^\+55[1-9][0-9]{9,10}$' then e ->> 'telefone' end,
         true, p_carga, now()
    from jsonb_array_elements(case when jsonb_typeof(p_lote) = 'array' then p_lote else '[]'::jsonb end) e
   where (e ->> 'cnpj') ~ '^[0-9]{14}$' and (e ->> 'cnae') in ('4110700', '4120400')
     and nullif(btrim(e ->> 'razao_social'), '') is not null and nullif(btrim(e ->> 'municipio'), '') is not null
     and nullif(btrim(e ->> 'grupo'), '') is not null
  on conflict (cnpj) do update
     set grupo = excluded.grupo, razao_social = excluded.razao_social, nome_fantasia = excluded.nome_fantasia,
         cnae = excluded.cnae, municipio = excluded.municipio, bairro = excluded.bairro, porte = excluded.porte,
         capital = excluded.capital, abertura = excluded.abertura, telefone_e164 = excluded.telefone_e164,
         ativa = true, carga_id = excluded.carga_id, visto_em = excluded.visto_em;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'gravadas', v_n);
end $$;
revoke all on function public.compradoras_gravar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.compradoras_gravar(uuid, jsonb) to service_role;

-- Fecha a carga. Com sucesso (e uma lista de tamanho razoável), quem não veio nesta
-- carga deixou de ser ativa ou de ter a atividade: sai da lista.
create or replace function public.compradoras_fechar(p_carga uuid, p_ok boolean, p_erro text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_vistas integer;
begin
  if not exists (select 1 from public.compradoras_cargas where id = p_carga and situacao = 'pedida') then
    return jsonb_build_object('ok', false, 'motivo', 'carga_fechada');
  end if;
  select count(*) into v_vistas from public.compradoras where carga_id = p_carga;
  if p_ok and v_vistas >= 500 then
    update public.compradoras set ativa = false where ativa and carga_id is distinct from p_carga;
    update public.compradoras_cargas
       set situacao = 'ok', fim = now(), empresas = v_vistas,
           grupos = (select count(distinct grupo) from public.compradoras where carga_id = p_carga)
     where id = p_carga;
    return jsonb_build_object('ok', true, 'situacao', 'ok', 'empresas', v_vistas);
  end if;
  update public.compradoras_cargas
     set situacao = 'erro', fim = now(), empresas = v_vistas,
         erro = left(coalesce(p_erro, case when p_ok then 'poucas_empresas' else 'falhou' end), 300)
   where id = p_carga;
  return jsonb_build_object('ok', true, 'situacao', 'erro');
end $$;
revoke all on function public.compradoras_fechar(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.compradoras_fechar(uuid, boolean, text) to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A conta: os grupos com mais cara de comprar um terreno
  -- -------------------------------------------------------------------
  execute $ddl$
-- O terreno grande: terreno à venda de R$ 1 milhão ou mais, no ar ou em rascunho.
create or replace function app.terreno_grande(p_anuncio uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select a.tipo = 'terreno' and a.negocio in ('venda', 'venda_aluguel')
                          and a.preco_venda >= 1000000 and a.situacao in ('no_ar', 'rascunho')
                          and a.excluido_em is null
                     from public.anuncios a where a.id = p_anuncio), false)
$$;
revoke all on function app.terreno_grande(uuid) from public, anon, authenticated;

-- Texto sem acento e em maiúsculas, para comparar a cidade do anúncio com a da Receita.
create or replace function app.compradoras_cidade(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(btrim(translate(coalesce(p_texto, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')))
$$;

-- Os grupos para um terreno, na ordem da conta (os 15 primeiros), sem os que a equipe
-- tirou deste terreno.
create or replace function app.compradoras_para(p_anuncio uuid)
returns table (grupo text, nome text, empresas integer, recentes integer, capital numeric, cidades text[],
               mesma_cidade boolean, telefone_e164 text, cnpj text, pontos numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with a as (select app.compradoras_cidade(x.cidade) as cidade from public.anuncios x where x.id = p_anuncio),
  g as (
    select c.grupo,
           count(*)::integer as empresas,
           (count(*) filter (where c.abertura >= (now() - interval '3 years')::date))::integer as recentes,
           max(coalesce(c.capital, 0)) as capital,
           array_agg(distinct c.municipio order by c.municipio) as cidades,
           bool_or(c.municipio = (select cidade from a)) as mesma_cidade
      from public.compradoras c
     where c.ativa
     group by c.grupo),
  rep as (
    -- A empresa que fala pelo grupo: a de maior capital com telefone.
    select distinct on (c.grupo) c.grupo, coalesce(c.nome_fantasia, c.razao_social) as nome, c.telefone_e164, c.cnpj
      from public.compradoras c
     where c.ativa
     order by c.grupo, (c.telefone_e164 is null), c.capital desc nulls last, c.cnpj)
  select g.grupo, rep.nome, g.empresas, g.recentes, g.capital, g.cidades, coalesce(g.mesma_cidade, false),
         rep.telefone_e164, rep.cnpj,
         round((case when g.capital >= 1000000 then 3 else 0 end) + least(g.recentes, 5)
               + least(g.empresas, 10) * 0.5 + (case when g.mesma_cidade then 2 else 0 end), 1)
    from g join rep on rep.grupo = g.grupo
   where rep.telefone_e164 is not null
     and not exists (select 1 from public.terreno_compradoras t
                      where t.anuncio_id = p_anuncio and t.grupo = g.grupo and t.situacao = 'nao_serve')
   order by 10 desc, g.capital desc, g.grupo
   limit 15
$$;
revoke all on function app.compradoras_para(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O roteiro da ligação (a IA escreve)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.roteiro_entrada_bruta(p_anuncio uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'anuncio', jsonb_build_object(
             'codigo', a.codigo, 'situacao', a.situacao, 'preco_venda', a.preco_venda,
             'area_total', a.area_total, 'largura', a.largura_terreno, 'comprimento', a.comprimento_terreno,
             'bairro', a.bairro, 'cidade', a.cidade,
             'caracteristicas', to_jsonb(coalesce(a.caracteristicas[1:30], '{}'::text[])),
             'titulo', left(a.titulo, 200), 'descricao', left(a.descricao, 1500)),
           'publico', (select jsonb_build_object('quem_compra', p.quem_compra, 'por_que', p.por_que,
                                                 'perguntas', p.perguntas)
                         from public.anuncio_publico p where p.anuncio_id = a.id and p.quem_compra is not null),
           'mercado', (app.publico_entrada_bruta(a.id) -> 'mercado'))
    from public.anuncios a where a.id = p_anuncio
$$;
revoke all on function app.roteiro_entrada_bruta(uuid) from public, anon, authenticated;

create or replace function public.roteiro_entrada(p_anuncio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_bruta jsonb := app.roteiro_entrada_bruta(p_anuncio);
begin
  if v_bruta is null or not app.terreno_grande(p_anuncio) then
    return jsonb_build_object('existe', false);
  end if;
  return v_bruta || jsonb_build_object('existe', true, 'chave', md5(v_bruta::text),
           'situacao', (select r.situacao from public.terreno_roteiro r where r.anuncio_id = p_anuncio));
end $$;
revoke all on function public.roteiro_entrada(uuid) from public, anon, authenticated;
grant execute on function public.roteiro_entrada(uuid) to service_role;

create or replace function public.roteiro_gravar(
  p_anuncio uuid, p_chave text, p_apresentacao text default null, p_o_que_contar text default null,
  p_perguntas text default null, p_se_disser_nao text default null, p_ai_run_id bigint default null,
  p_prompt_version text default null, p_erro text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r public.terreno_roteiro%rowtype;
  v_ap text := left(nullif(btrim(regexp_replace(coalesce(p_apresentacao, ''), '\s+', ' ', 'g')), ''), 300);
  v_situacao text;
begin
  select * into r from public.terreno_roteiro where anuncio_id = p_anuncio for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if r.situacao <> 'na_fila' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_feito');
  end if;
  if p_erro is not null or v_ap is null then
    update public.terreno_roteiro
       set situacao = case when feito_em is null then 'erro' else 'pronto' end,
           erro = left(coalesce(p_erro, 'sem_apresentacao'), 300), ai_run_id = coalesce(p_ai_run_id, ai_run_id)
     where anuncio_id = p_anuncio
    returning situacao into v_situacao;
    return jsonb_build_object('ok', true, 'situacao', v_situacao, 'erro', true);
  end if;
  update public.terreno_roteiro
     set situacao = 'pronto', erro = null, chave = coalesce(p_chave, chave), apresentacao = v_ap,
         o_que_contar = left(nullif(btrim(regexp_replace(coalesce(p_o_que_contar, ''), '[ \t]+', ' ', 'g')), ''), 500),
         perguntas = left(nullif(btrim(regexp_replace(coalesce(p_perguntas, ''), '[ \t]+', ' ', 'g')), ''), 300),
         se_disser_nao = left(nullif(btrim(regexp_replace(coalesce(p_se_disser_nao, ''), '\s+', ' ', 'g')), ''), 250),
         ai_run_id = p_ai_run_id, prompt_version = left(p_prompt_version, 80), feito_em = now()
   where anuncio_id = p_anuncio;
  return jsonb_build_object('ok', true, 'situacao', 'pronto');
end $$;
revoke all on function public.roteiro_gravar(uuid, text, text, text, text, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.roteiro_gravar(uuid, text, text, text, text, text, bigint, text, text) to service_role;

-- O relógio: pede a carga do mês (quando a última boa tem mais de 28 dias e não há
-- outra pedida há menos de um dia) e manda à IA o roteiro de cada terreno grande que
-- falta ou cuja entrada mudou.
create or replace function app.compradoras_rodar(p_agora timestamptz default now())
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r        record;
  v_chave  text;
  v_job    text;
  v_carga  uuid;
  v_n      integer := 0;
begin
  -- A carga pedida que ficou parada vira erro depois de um dia.
  update public.compradoras_cargas set situacao = 'erro', fim = p_agora, erro = 'sem_resposta'
   where situacao = 'pedida' and pedida_em < p_agora - interval '1 day';
  if not exists (select 1 from public.compradoras_cargas
                  where (situacao = 'ok' and fim > p_agora - interval '28 days')
                     or (situacao = 'pedida')) then
    insert into public.compradoras_cargas (pedida_em) values (p_agora) returning id into v_carga;
    perform app.esteira_enfileirar('ai_jobs',
      jsonb_build_object('purpose', 'carregar_compradoras', 'chave', 'carregar_compradoras:' || v_carga,
                         'carga_id', v_carga), 'carregar_compradoras:' || v_carga);
  end if;

  update public.terreno_roteiro
     set situacao = case when feito_em is null then 'erro' else 'pronto' end,
         erro = 'A IA não respondeu depois de três tentativas.'
   where situacao = 'na_fila' and tentativas >= 3 and enfileirado_em < p_agora - interval '20 hours';
  for r in
    select a.id, t.situacao, t.chave as chave_antiga, t.tentativas, t.enfileirado_em
      from public.anuncios a
      left join public.terreno_roteiro t on t.anuncio_id = a.id
     where app.terreno_grande(a.id)
     order by a.codigo
     limit 20
  loop
    v_chave := md5(app.roteiro_entrada_bruta(r.id)::text);
    if r.situacao = 'na_fila' then
      if r.enfileirado_em >= p_agora - interval '20 hours' or r.tentativas >= 3 then
        continue;
      end if;
    elsif r.chave_antiga is not distinct from v_chave then
      continue;
    end if;
    insert into public.terreno_roteiro (anuncio_id, situacao, chave, tentativas, enfileirado_em)
    values (r.id, 'na_fila', v_chave, 1, p_agora)
    on conflict (anuncio_id) do update
       set situacao = 'na_fila', chave = excluded.chave, enfileirado_em = p_agora,
           tentativas = case when terreno_roteiro.situacao = 'na_fila' then terreno_roteiro.tentativas + 1 else 1 end;
    v_job := 'montar_roteiro:' || r.id || ':' || left(v_chave, 12) || ':'
             || (select tentativas from public.terreno_roteiro where anuncio_id = r.id);
    perform app.esteira_enfileirar('ai_jobs',
      jsonb_build_object('purpose', 'montar_roteiro', 'chave', v_job, 'anuncio_id', r.id), v_job);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('carga', v_carga, 'roteiros', v_n);
end $$;
revoke all on function app.compradoras_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A tela
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.compradoras_do_terreno(p_anuncio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tel boolean;
begin
  if auth.uid() is null or not app.is_manager() then
    return null;
  end if;
  if not app.terreno_grande(p_anuncio) then
    return jsonb_build_object('elegivel', false);
  end if;
  -- O telefone completo é de admin e gestor; o SDR liga pela ficha.
  v_tel := app.admin_ou_gestor();
  return jsonb_build_object(
    'elegivel', true,
    'carga_em', (select max(fim) from public.compradoras_cargas where situacao = 'ok'),
    'roteiro', (select jsonb_build_object('situacao', t.situacao, 'apresentacao', t.apresentacao,
                                          'o_que_contar', t.o_que_contar, 'perguntas', t.perguntas,
                                          'se_disser_nao', t.se_disser_nao, 'feito_em', t.feito_em)
                  from public.terreno_roteiro t where t.anuncio_id = p_anuncio),
    'empresas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'grupo', c.grupo, 'nome', c.nome, 'empresas', c.empresas, 'recentes', c.recentes,
               'capital', c.capital, 'cidades', to_jsonb(c.cidades), 'mesma_cidade', c.mesma_cidade,
               'telefone', case when v_tel then c.telefone_e164
                                else regexp_replace(c.telefone_e164, '^(\+55[0-9]{2})[0-9]+([0-9]{2})$', '\1•••••\2') end,
               'organization_id', t.organization_id,
               'ultima_ligacao', (select jsonb_build_object('em', ca.iniciada_em, 'resultado', io.name,
                                                            'acerto', io.slug in ('lig_interessado', 'lig_reuniao_marcada'))
                                    from public.call_attempts ca
                                    left join public.interaction_outcomes io on io.id = ca.outcome_id
                                   where t.organization_id is not null and ca.organization_id = t.organization_id
                                   order by ca.iniciada_em desc nulls last limit 1))
             order by c.pontos desc, c.capital desc, c.grupo)
        from app.compradoras_para(p_anuncio) c
        left join public.terreno_compradoras t on t.anuncio_id = p_anuncio and t.grupo = c.grupo
                                              and t.situacao = 'ficha'), '[]'::jsonb));
end $$;
comment on function public.compradoras_do_terreno(uuid) is
  'A ficha do terreno grande → Empresas que podem comprar (Imova, 02/12/2026): o roteiro da ligação e os 15 grupos de construtoras e incorporadoras com mais cara de comprar, com a ficha criada e a última ligação. Só para gestão; o telefone completo só para admin e gestor.';
revoke all on function public.compradoras_do_terreno(uuid) from public, anon;
grant execute on function public.compradoras_do_terreno(uuid) to authenticated;

create or replace function public.compradora_virar_ficha(p_anuncio uuid, p_grupo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c        record;
  v_fonte  integer := (select id from public.sources where slug = 'receita_cnpj');
  v_cat    integer := (select id from public.categories where name = 'Comprador' and is_active limit 1);
  v_r      jsonb;
  v_org    uuid;
  v_cod    text := (select codigo from public.anuncios where id = p_anuncio);
begin
  if auth.uid() is null or not app.is_manager() or not app.can_write() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if not app.terreno_grande(p_anuncio) then
    return jsonb_build_object('ok', false, 'motivo', 'terreno_invalido');
  end if;
  select t.organization_id into v_org from public.terreno_compradoras t
   where t.anuncio_id = p_anuncio and t.grupo = p_grupo and t.situacao = 'ficha';
  if v_org is not null then
    return jsonb_build_object('ok', true, 'organization_id', v_org, 'ja_tinha', true);
  end if;
  select * into c from app.compradoras_para(p_anuncio) x where x.grupo = p_grupo;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'grupo_inexistente');
  end if;
  -- O CNPJ já tem ficha (com outro telefone): usa a que existe.
  select o.id into v_org from public.organizations o where o.cnpj = c.cnpj and o.deleted_at is null;
  if v_org is not null then
    v_r := jsonb_build_object('created', false, 'existing_id', v_org);
  else
    v_r := public.quick_create_organization(c.nome, v_cat, c.telefone_e164, v_fonte, 'produtor'::app.org_kind);
  end if;
  if (v_r ->> 'created')::boolean then
    v_org := (v_r ->> 'organization_id')::uuid;
    update public.organizations
       set legal_name = (select left(razao_social, 200) from public.compradoras where cnpj = c.cnpj),
           cnpj = case when app.cnpj_is_valid(c.cnpj) then c.cnpj end, is_natural_person = false,
           description = left(format('Construtora/incorporadora achada pela Prospecção para o %s (Receita Federal: %s empresa%s, %s aberta%s nos últimos 3 anos, capital até R$ %s; %s).',
                                     v_cod, c.empresas, case when c.empresas = 1 then '' else 's' end,
                                     c.recentes, case when c.recentes = 1 then '' else 's' end,
                                     replace(to_char(round(c.capital), 'FM999G999G999G999'), ',', '.'),
                                     array_to_string(c.cidades, ', ')), 500)
     where id = v_org;
  elsif v_r ? 'existing_id' then
    v_org := (v_r ->> 'existing_id')::uuid;
  else
    return jsonb_build_object('ok', false, 'motivo', coalesce(v_r ->> 'reason', 'nao_criou'));
  end if;
  insert into public.terreno_compradoras (anuncio_id, grupo, situacao, organization_id, decidido_por)
  values (p_anuncio, p_grupo, 'ficha', v_org, auth.uid())
  on conflict (anuncio_id, grupo) do update
     set situacao = 'ficha', organization_id = excluded.organization_id, decidido_por = excluded.decidido_por,
         decidido_em = now();
  return jsonb_build_object('ok', true, 'organization_id', v_org, 'ja_tinha', not coalesce((v_r ->> 'created')::boolean, false));
end $$;
comment on function public.compradora_virar_ficha(uuid, text) is
  'Empresas que podem comprar → "Criar ficha" (Imova, 02/12/2026): cria a ficha de Comprador no funil Clientes pelo cadastro rápido (que confere telefone repetido e bloqueado), com o CNPJ e o porquê na descrição; se o telefone já tem ficha, usa a que existe. Daí a equipe liga pela ficha.';
revoke all on function public.compradora_virar_ficha(uuid, text) from public, anon;
grant execute on function public.compradora_virar_ficha(uuid, text) to authenticated;

create or replace function public.compradora_nao_serve(p_anuncio uuid, p_grupo text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if not exists (select 1 from public.compradoras where grupo = p_grupo) then
    return jsonb_build_object('ok', false, 'motivo', 'grupo_inexistente');
  end if;
  insert into public.terreno_compradoras (anuncio_id, grupo, situacao, decidido_por)
  values (p_anuncio, p_grupo, 'nao_serve', auth.uid())
  on conflict (anuncio_id, grupo) do update
     set situacao = 'nao_serve', decidido_por = excluded.decidido_por, decidido_em = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.compradora_nao_serve(uuid, text) from public, anon;
grant execute on function public.compradora_nao_serve(uuid, text) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O diário: as duas tarefas novas são da Prospecção
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diario_tarefa(p_purpose text, p_alvo text DEFAULT NULL::text)
 RETURNS TABLE(agente text, tarefa text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $$
  select v.agente, v.tarefa
    from (values
      ('draft_reply',         null,     'corretor',   'responder'),
      ('retomar_conversa',    null,     'corretor',   'retomar'),
      ('responder_decisao',   null,     'corretor',   'responder_decisao'),
      ('resumir_passagem',    null,     'corretor',   'resumir_passagem'),
      ('identificar_canal',   null,     'corretor',   'descobrir_chegada'),
      ('sugerir_nota',        null,     'corretor',   'sugerir_nota'),
      ('aconselhar_vendas',   'imovel', 'corretor',   'aconselhar_imovel'),
      ('analisar_conversa',   null,     'funil',      'ler_conversa'),
      ('aconselhar_vendas',   null,     'funil',      'sugerir_passo'),
      ('avaliar_atendimento', null,     'avaliadora', 'avaliar_atendimento'),
      ('aprender_acerto',     null,     'avaliadora', 'aprender_acerto'),
      ('avaliar_oportunidade', null,    'oportunidades', 'avaliar_oportunidade'),
      ('montar_publico',      null,     'prospeccao', 'montar_publico'),
      ('carregar_compradoras', null,    'prospeccao', 'carregar_empresas'),
      ('montar_roteiro',      null,     'prospeccao', 'montar_roteiro')
    ) v (purpose, alvo, agente, tarefa)
   where v.purpose = p_purpose and (v.alvo is null or v.alvo = p_alvo)
   order by v.alvo nulls last
   limit 1
$$;
revoke all on function app.diario_tarefa(text, text) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. O relógio: segunda e quinta, 10h45 em Natal (13h45 UTC)
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('compradoras_rodar', '45 13 * * 1,4', $cron$select app.compradoras_rodar()$cron$);
  end if;
end
$imova$;
