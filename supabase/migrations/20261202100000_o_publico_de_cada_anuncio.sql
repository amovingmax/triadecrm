-- =====================================================================
-- Prospecção, Etapa 1: o público de cada anúncio (Imova, 02/12/2026)
-- =====================================================================
-- Proposta aprovada pelo dono em 02/12 ("Aprovo, pode começar"). A
-- Prospecção é o agente que ele definiu em 27/11: "entende o público de cada
-- anúncio por preço, tamanho, região"; o acerto dela é "o público sugerido
-- respondeu".
--
--   1. Segunda e quinta às 10h30 de Natal (depois da coleta e das
--      Oportunidades), `app.publico_rodar` olha cada anúncio no ar ou em
--      rascunho. Quando o que a IA leria mudou (o anúncio, os parecidos do
--      mercado, quem perguntou dele, a base), vai à fila `ai_jobs`
--      (`montar_publico`). Sem mudança, não gasta nada.
--   2. O worker lê `public.publico_entrada` e a IA (`publico-do-anuncio@v1`)
--      diz quem compra, por quê, o que costuma perguntar e onde achar, e
--      quem da base combina (pessoas que já falaram com a Imova sobre OUTRO
--      imóvel). Grava por `public.publico_gravar`.
--   3. A equipe vê na ficha do anúncio (`public.publico_do_anuncio`): o
--      cartão "Público" e "Quem na base combina", com "Abrir a conversa" e
--      "Não combina" (`public.publico_nao_combina`).
--   4. O acerto: alguém da lista recebeu mensagem da equipe depois da
--      sugestão e respondeu em até 7 dias (`contato_em`, `respondeu_em`).
--
-- Ninguém é chamado sozinho: a Prospecção não manda mensagem, não muda etapa
-- e não fala com proprietário nem imobiliária. A IA que atende (o Corretor)
-- não muda. Na base entram as conversas com perfil, menos quem o Funil marcou
-- fora do assunto, conversa bloqueada e contato que pediu para não ser
-- chamado. Os Parceiros (`consultoria`: já fecharam algo com a Imova) entram
-- com essa marca no resumo: quem já é cliente e procura outro imóvel é dos
-- melhores contatos; o dono ou inquilino que não procura nada, a IA não sugere.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: `select cron.unschedule('publico_rodar')`; voltar o worker;
-- reaplicar `app.diario_tarefa` de 20261201230000; drop das funções
-- `app.publico_*`, `public.publico_*` e das tabelas
-- `public.anuncio_publico_combina` e `public.anuncio_publico`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A Prospecção é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. As tabelas
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.anuncio_publico (
  anuncio_id     uuid primary key references public.anuncios (id) on delete cascade,
  -- na_fila: esperando a IA (o público anterior continua à vista). pronto. erro.
  situacao       text not null default 'na_fila' check (situacao in ('na_fila', 'pronto', 'erro')),
  -- O md5 do que a IA leu: a rodada só manda de novo quando muda.
  chave          text not null,
  tentativas     smallint not null default 0 check (tentativas between 0 and 9),
  enfileirado_em timestamptz,
  quem_compra    text check (char_length(quem_compra) <= 300),
  finalidades    text[] not null default '{}',
  pagamentos     text[] not null default '{}',
  por_que        text check (char_length(por_que) <= 300),
  perguntas      text check (char_length(perguntas) <= 250),
  onde_achar     text check (char_length(onde_achar) <= 300),
  erro           text check (char_length(erro) <= 300),
  ai_run_id      bigint,
  prompt_version text check (char_length(prompt_version) <= 80),
  feito_em       timestamptz,
  criado_em      timestamptz not null default now()
);
comment on table public.anuncio_publico is
  'Prospecção (Imova, 02/12/2026): o público de cada anúncio, escrito pela IA (publico-do-anuncio@v1): quem compra, por quê, o que pergunta e onde achar. Gravado só pelas funções.';

create table if not exists public.anuncio_publico_combina (
  id              uuid primary key default gen_random_uuid(),
  anuncio_id      uuid not null references public.anuncios (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  porque          text not null check (char_length(porque) between 1 and 200),
  -- aberta: na lista. nao_combina: a equipe tirou (não volta). saiu: a IA não
  -- sugeriu mais e ninguém tinha chamado.
  situacao        text not null default 'aberta' check (situacao in ('aberta', 'nao_combina', 'saiu')),
  -- O acerto: a primeira mensagem da equipe depois da sugestão, e a resposta em até 7 dias.
  contato_em      timestamptz,
  respondeu_em    timestamptz,
  decidido_por    uuid references public.profiles (id) on delete set null,
  decidido_em     timestamptz,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  unique (anuncio_id, conversation_id)
);
create index if not exists anuncio_publico_combina_conversa_idx on public.anuncio_publico_combina (conversation_id);
comment on table public.anuncio_publico_combina is
  'Prospecção (Imova, 02/12/2026): quem da base combina com o público de um anúncio. Só lista para a equipe; ninguém é chamado sozinho. O acerto é a resposta em até 7 dias depois do contato da equipe.';

alter table public.anuncio_publico enable row level security;
alter table public.anuncio_publico_combina enable row level security;
drop policy if exists anuncio_publico_select on public.anuncio_publico;
create policy anuncio_publico_select on public.anuncio_publico
  for select to authenticated using ((select app.is_manager()));
drop policy if exists anuncio_publico_combina_select on public.anuncio_publico_combina;
create policy anuncio_publico_combina_select on public.anuncio_publico_combina
  for select to authenticated using ((select app.is_manager()));
revoke all on public.anuncio_publico, public.anuncio_publico_combina from anon, authenticated, service_role;
grant select on public.anuncio_publico, public.anuncio_publico_combina to authenticated, service_role;

drop trigger if exists audit_anuncio_publico_combina on public.anuncio_publico_combina;
create trigger audit_anuncio_publico_combina after update or delete on public.anuncio_publico_combina
  for each row execute function app.audit();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. O que a IA lê
  -- -------------------------------------------------------------------
  execute $ddl$
-- O que se sabe de um cliente, numa linha: se já é Parceiro, o perfil que o
-- Funil guarda (só o valor de cada campo) e os imóveis da Imova de que ele perguntou.
create or replace function app.publico_resumo_do_cliente(p_conversa uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(left(concat_ws('; ',
           (select 'já é Parceiro da Imova (fechou algo antes)'
              from public.conversations c
              join public.consultoria k on k.organization_id = c.organization_id
             where c.id = p_conversa),
           (select string_agg(r.rotulo || ': ' || left(btrim(f.dados_extraidos -> r.campo ->> 'valor'), 100), '; '
                              order by r.ordem)
              from (values (1, 'finalidade', 'finalidade'), (2, 'tipo_imovel', 'tipo'), (3, 'bairros', 'bairros'),
                           (4, 'quartos', 'quartos'), (5, 'valor_maximo', 'até quanto'),
                           (6, 'forma_pagamento', 'pagamento'), (7, 'prazo_mudanca', 'prazo'),
                           (8, 'imovel_de_interesse', 'perguntou de')) r (ordem, campo, rotulo)
             where nullif(btrim(f.dados_extraidos -> r.campo ->> 'valor'), '') is not null),
           (select 'códigos: ' || string_agg(distinct i.codigo, ', ')
              from public.interesse_no_imovel i where i.conversation_id = p_conversa)), 400), '')
    from public.ficha_da_conversa f
   where f.conversation_id = p_conversa
$$;
revoke all on function app.publico_resumo_do_cliente(uuid) from public, anon, authenticated;

-- A base que pode combinar com um anúncio: conversas com perfil, que não
-- perguntaram deste imóvel, não estão fora do assunto, nem bloqueadas, nem
-- pediram para não ser chamadas (Parceiros entram, com a marca no resumo). Os
-- 40 que escreveram por último.
create or replace function app.publico_base(p_anuncio uuid)
returns table (conversation_id uuid, resumo text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, app.publico_resumo_do_cliente(c.id)
    from public.conversations c
    join public.ficha_da_conversa f on f.conversation_id = c.id
    left join public.organizations o on o.id = c.organization_id
    left join public.funil_clientes fc on fc.conversation_id = c.id
   where jsonb_typeof(f.dados_extraidos) = 'object' and f.dados_extraidos <> '{}'::jsonb
     and c.bloqueada_em is null
     and c.last_inbound_at is not null
     and fc.temperatura is distinct from 'fora'
     and (o.id is null or (o.deleted_at is null and not coalesce(o.do_not_contact, false)))
     and not exists (select 1 from public.interesse_no_imovel i
                       join public.anuncios a on a.codigo = i.codigo
                      where i.conversation_id = c.id and a.id = p_anuncio)
     and app.publico_resumo_do_cliente(c.id) is not null
   order by c.last_inbound_at desc, c.id
   limit 40
$$;
revoke all on function app.publico_base(uuid) from public, anon, authenticated;

-- Tudo o que a IA lê de um anúncio. O md5 disto é a chave: sem mudança aqui, a
-- rodada não manda de novo.
create or replace function app.publico_entrada_bruta(p_anuncio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a        public.anuncios%rowtype;
  v_regiao text;
  v_tipo   text;
  v_modo   text;
  v_area   numeric;
  m        record;
begin
  select * into a from public.anuncios where id = p_anuncio;
  if not found then
    return null;
  end if;
  v_regiao := app.mercado_regiao_do_bairro(a.bairro, a.cidade);
  v_tipo := case a.tipo when 'sala_comercial' then 'sala' else a.tipo end;
  v_modo := case when a.negocio = 'aluguel' then 'aluguel' else 'venda' end;
  v_area := case when a.tipo = 'terreno' then coalesce(a.area_total, a.area_util)
                 else coalesce(a.area_util, a.area_total) end;
  -- Os parecidos do mercado: mesma região, tipo e modo, área entre a metade e o
  -- dobro (sem área, todos), só os que o Cientista conta.
  select count(b.id)::integer as n,
         round(percentile_cont(0.5) within group (order by b.m2)::numeric) as mediana_m2,
         round(percentile_cont(0.25) within group (order by b.m2)::numeric) as q1,
         round(percentile_cont(0.75) within group (order by b.m2)::numeric) as q3,
         round(percentile_cont(0.5) within group (order by b.preco)::numeric) as mediana_preco
    into m
    from public.mercado_anuncios b
   where v_regiao is not null and b.regiao_id = v_regiao and b.tipo = v_tipo and b.modo = v_modo
     and b.estado = 'ok' and coalesce(b.representante, true) and b.m2 is not null
     and (v_area is null or b.area_ref between v_area * 0.5 and v_area * 2);

  return jsonb_build_object(
    'anuncio', jsonb_build_object(
      'codigo', a.codigo, 'situacao', a.situacao, 'tipo', a.tipo, 'negocio', a.negocio,
      'preco_venda', a.preco_venda, 'preco_aluguel', a.preco_aluguel, 'condominio', a.condominio,
      'area_util', a.area_util, 'area_total', a.area_total, 'quartos', a.quartos, 'suites', a.suites,
      'vagas', a.vagas, 'largura', a.largura_terreno, 'comprimento', a.comprimento_terreno,
      'bairro', a.bairro, 'cidade', a.cidade,
      'caracteristicas', to_jsonb(coalesce(a.caracteristicas[1:30], '{}'::text[])),
      'titulo', left(a.titulo, 200), 'descricao', left(a.descricao, 1500)),
    'mercado', case when coalesce(m.n, 0) = 0 then null else jsonb_build_object(
      'regiao', (select g.nome from public.mercado_regioes g where g.id = v_regiao),
      'n', m.n, 'mediana_m2', m.mediana_m2, 'q1', m.q1, 'q3', m.q3, 'mediana_preco', m.mediana_preco) end,
    'procura', jsonb_build_object(
      'conversas', (select count(distinct i.conversation_id) from public.interesse_no_imovel i where i.codigo = a.codigo),
      'leads', (select count(*) from public.portal_leads l where l.anuncio_id = a.id and l.escondido_em is null),
      'compra', (select count(*) from public.portal_leads l where l.anuncio_id = a.id and l.escondido_em is null and l.transacao = 'SELL'),
      'aluguel', (select count(*) from public.portal_leads l where l.anuncio_id = a.id and l.escondido_em is null and l.transacao = 'RENT'),
      'mcmv', (select count(*) from public.portal_leads l where l.anuncio_id = a.id and l.escondido_em is null and l.mcmv is true),
      'perguntas', coalesce((select jsonb_agg(p order by p) from (
                     select distinct left(p, 150) as p from public.interesse_no_imovel i, unnest(i.perguntas) p
                      where i.codigo = a.codigo and nullif(btrim(p), '') is not null order by 1 limit 10) x), '[]'::jsonb),
      'perfis', coalesce((select jsonb_agg(r order by r) from (
                  select distinct app.publico_resumo_do_cliente(i.conversation_id) as r
                    from public.interesse_no_imovel i where i.codigo = a.codigo order by 1 limit 10) x
                  where r is not null), '[]'::jsonb)),
    'base', coalesce((select jsonb_agg(jsonb_build_object('conversation_id', b.conversation_id, 'resumo', b.resumo)
                                       order by b.conversation_id)
                        from app.publico_base(a.id) b), '[]'::jsonb));
end $$;
revoke all on function app.publico_entrada_bruta(uuid) from public, anon, authenticated;

-- A porta do worker.
create or replace function public.publico_entrada(p_anuncio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_bruta jsonb := app.publico_entrada_bruta(p_anuncio);
  p       public.anuncio_publico%rowtype;
begin
  if v_bruta is null then
    return jsonb_build_object('existe', false);
  end if;
  select * into p from public.anuncio_publico where anuncio_id = p_anuncio;
  return v_bruta || jsonb_build_object('existe', true, 'situacao', p.situacao, 'chave', md5(v_bruta::text));
end $$;
comment on function public.publico_entrada(uuid) is
  'Porta do worker de IA (Imova, 02/12/2026): o anúncio, os parecidos do mercado, quem perguntou dele e a base que pode combinar, para a Prospecção escrever o público. `chave` é o md5 do que foi lido.';
revoke all on function public.publico_entrada(uuid) from public, anon, authenticated;
grant execute on function public.publico_entrada(uuid) to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A gravação
  -- -------------------------------------------------------------------
  execute $ddl$
-- O acerto de cada sugestão: a primeira mensagem da equipe na conversa depois
-- da sugestão, e a primeira resposta do cliente em até 7 dias depois dela.
create or replace function app.publico_acerto(p_combina uuid)
returns table (contato_em timestamptz, respondeu_em timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with k as (select * from public.anuncio_publico_combina where id = p_combina),
  contato as (
    select min(m.created_at) as em
      from k join public.messages m on m.conversation_id = k.conversation_id
     where m.direction = 'out' and m.author_kind = 'human' and m.status <> 'failed'
       and m.created_at > k.criado_em)
  select contato.em,
         (select min(m.created_at) from k join public.messages m on m.conversation_id = k.conversation_id
           where m.direction = 'in' and m.created_at > contato.em and m.created_at <= contato.em + interval '7 days')
    from contato
$$;
revoke all on function app.publico_acerto(uuid) from public, anon, authenticated;

create or replace function public.publico_gravar(
  p_anuncio uuid, p_chave text, p_quem_compra text default null, p_finalidades text[] default '{}',
  p_pagamentos text[] default '{}', p_por_que text default null, p_perguntas text default null,
  p_onde_achar text default null, p_combina jsonb default '[]'::jsonb, p_ai_run_id bigint default null,
  p_prompt_version text default null, p_erro text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  p        public.anuncio_publico%rowtype;
  v_quem   text := left(nullif(btrim(regexp_replace(coalesce(p_quem_compra, ''), '\s+', ' ', 'g')), ''), 300);
  v_combina jsonb;
  v_situacao text;
  v_n      integer := 0;
begin
  select * into p from public.anuncio_publico where anuncio_id = p_anuncio for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if p.situacao <> 'na_fila' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_feito', 'situacao', p.situacao);
  end if;
  if p_erro is not null or v_quem is null then
    -- O público anterior, se havia, continua à vista.
    update public.anuncio_publico
       set situacao = case when feito_em is null then 'erro' else 'pronto' end,
           erro = left(coalesce(p_erro, 'sem_quem_compra'), 300), ai_run_id = coalesce(p_ai_run_id, ai_run_id)
     where anuncio_id = p_anuncio
    returning situacao into v_situacao;
    return jsonb_build_object('ok', true, 'situacao', v_situacao, 'erro', true);
  end if;

  update public.anuncio_publico
     -- A chave passa a ser a do que a IA leu: se algo mudou no meio, a rodada seguinte vê.
     set situacao = 'pronto', erro = null, quem_compra = v_quem, chave = coalesce(p_chave, chave),
         finalidades = coalesce((select array_agg(distinct f order by f) from unnest(p_finalidades) f
                                  where f in ('morar', 'investir', 'construir', 'incorporar', 'temporada',
                                              'uso_comercial', 'renda_aluguel')), '{}'),
         pagamentos = coalesce((select array_agg(distinct f order by f) from unnest(p_pagamentos) f
                                 where f in ('a_vista', 'financiamento', 'fgts', 'parcelado', 'permuta')), '{}'),
         por_que = left(nullif(btrim(regexp_replace(coalesce(p_por_que, ''), '\s+', ' ', 'g')), ''), 300),
         perguntas = left(nullif(btrim(regexp_replace(coalesce(p_perguntas, ''), '\s+', ' ', 'g')), ''), 250),
         onde_achar = left(nullif(btrim(regexp_replace(coalesce(p_onde_achar, ''), '\s+', ' ', 'g')), ''), 300),
         ai_run_id = p_ai_run_id, prompt_version = left(p_prompt_version, 80), feito_em = now()
   where anuncio_id = p_anuncio;

  -- Quem combina: só quem está na base deste anúncio agora.
  select coalesce(jsonb_agg(jsonb_build_object('conversation_id', b.conversation_id, 'porque', x.porque)), '[]'::jsonb)
    into v_combina
    from (select distinct on ((e ->> 'conversation_id'))
                 (e ->> 'conversation_id') as cid,
                 left(nullif(btrim(regexp_replace(coalesce(e ->> 'porque', ''), '\s+', ' ', 'g')), ''), 200) as porque
            from jsonb_array_elements(case when jsonb_typeof(p_combina) = 'array' then p_combina else '[]'::jsonb end) e
           where (e ->> 'conversation_id') ~ '^[0-9a-f-]{36}$') x
    join app.publico_base(p_anuncio) b on b.conversation_id = x.cid::uuid
   where x.porque is not null;

  -- A que a IA não sugere mais e ninguém chamou sai da lista; "Não combina" fica.
  update public.anuncio_publico_combina k
     set situacao = 'saiu', atualizado_em = now()
   where k.anuncio_id = p_anuncio and k.situacao = 'aberta' and k.contato_em is null
     -- O contato conta na hora, não só o que o relógio já anotou.
     and (select x.contato_em from app.publico_acerto(k.id) x) is null
     and not exists (select 1 from jsonb_array_elements(v_combina) e
                      where (e ->> 'conversation_id')::uuid = k.conversation_id);
  insert into public.anuncio_publico_combina (anuncio_id, conversation_id, porque)
  select p_anuncio, (e ->> 'conversation_id')::uuid, e ->> 'porque'
    from jsonb_array_elements(v_combina) e
  on conflict (anuncio_id, conversation_id) do update
     set porque = excluded.porque,
         situacao = case when anuncio_publico_combina.situacao = 'saiu' then 'aberta'
                         else anuncio_publico_combina.situacao end,
         atualizado_em = now();
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'situacao', 'pronto', 'combina', v_n);
end $$;
comment on function public.publico_gravar(uuid, text, text, text[], text[], text, text, text, jsonb, bigint, text, text) is
  'Porta do worker de IA (Imova, 02/12/2026): o público que a Prospecção escreveu e quem da base combina (só quem está na base do anúncio na hora de gravar). `p_chave` é o md5 do que a IA leu. Quem a equipe tirou ("Não combina") não volta.';
revoke all on function public.publico_gravar(uuid, text, text, text[], text[], text, text, text, jsonb, bigint, text, text)
  from public, anon, authenticated;
grant execute on function public.publico_gravar(uuid, text, text, text[], text[], text, text, text, jsonb, bigint, text, text)
  to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O relógio e o acerto
  -- -------------------------------------------------------------------
  execute $ddl$

create or replace function app.publico_rodar(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r       record;
  v_chave text;
  v_job   text;
  v_n     integer := 0;
begin
  -- 1. O acerto das sugestões abertas (conta para a Avaliadora).
  update public.anuncio_publico_combina k
     set contato_em = x.contato_em, respondeu_em = x.respondeu_em, atualizado_em = p_agora
    from public.anuncio_publico_combina k2
    cross join lateral app.publico_acerto(k2.id) x
   where k.id = k2.id and k.situacao = 'aberta' and k.respondeu_em is null
     and (x.contato_em is distinct from k.contato_em or x.respondeu_em is distinct from k.respondeu_em);

  -- 2. O que ficou na fila volta, até três vezes; depois, erro.
  update public.anuncio_publico
     set situacao = case when feito_em is null then 'erro' else 'pronto' end,
         erro = 'A IA não respondeu depois de três tentativas.'
   where situacao = 'na_fila' and tentativas >= 3 and enfileirado_em < p_agora - interval '20 hours';

  -- 3. Os anúncios no ar ou em rascunho cujo público falta, ou cuja entrada mudou.
  for r in
    select a.id, p.situacao, p.chave as chave_antiga, p.tentativas, p.enfileirado_em
      from public.anuncios a
      left join public.anuncio_publico p on p.anuncio_id = a.id
     where a.excluido_em is null and a.situacao in ('no_ar', 'rascunho')
     order by (a.situacao = 'no_ar') desc, a.codigo
     limit 40
  loop
    v_chave := md5(app.publico_entrada_bruta(r.id)::text);
    if r.situacao = 'na_fila' then
      -- Parado na fila há mais de 20 horas: mais uma tentativa.
      if r.enfileirado_em >= p_agora - interval '20 hours' or r.tentativas >= 3 then
        continue;
      end if;
    elsif r.chave_antiga is not distinct from v_chave then
      continue;
    end if;
    insert into public.anuncio_publico (anuncio_id, situacao, chave, tentativas, enfileirado_em)
    values (r.id, 'na_fila', v_chave, 1, p_agora)
    on conflict (anuncio_id) do update
       set situacao = 'na_fila', chave = excluded.chave, enfileirado_em = p_agora,
           tentativas = case when anuncio_publico.situacao = 'na_fila' then anuncio_publico.tentativas + 1 else 1 end;
    v_job := 'montar_publico:' || r.id || ':' || left(v_chave, 12) || ':'
             || (select tentativas from public.anuncio_publico where anuncio_id = r.id);
    perform app.esteira_enfileirar('ai_jobs',
      jsonb_build_object('purpose', 'montar_publico', 'chave', v_job, 'anuncio_id', r.id), v_job);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.publico_rodar(timestamptz) is
  'O relógio da Prospecção (Imova, 02/12/2026): atualiza o acerto das sugestões (resposta em até 7 dias depois do contato da equipe), devolve à fila o que a IA não respondeu (até três vezes) e manda à IA (ai_jobs, montar_publico) cada anúncio no ar ou em rascunho cujo público falta ou cuja entrada mudou. Devolve quantos foram à fila.';
revoke all on function app.publico_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A tela
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.publico_do_anuncio(p_anuncio uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.anuncio_publico%rowtype;
begin
  if auth.uid() is null or not app.is_manager() then
    return null;
  end if;
  select * into p from public.anuncio_publico where anuncio_id = p_anuncio;
  if not found then
    return jsonb_build_object('situacao', 'ainda_nao', 'combina', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'situacao', p.situacao,
    'feito_em', p.feito_em,
    'quem_compra', p.quem_compra,
    'finalidades', to_jsonb(p.finalidades),
    'pagamentos', to_jsonb(p.pagamentos),
    'por_que', p.por_que,
    'perguntas', p.perguntas,
    'onde_achar', p.onde_achar,
    'combina', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', k.id,
               'conversation_id', k.conversation_id,
               'nome', coalesce(nullif(btrim(c.peer_nome), ''), nullif(btrim(o.name), ''), 'Cliente sem nome'),
               'temperatura', fc.temperatura,
               'codigos', (select coalesce(jsonb_agg(distinct i.codigo), '[]'::jsonb)
                             from public.interesse_no_imovel i where i.conversation_id = k.conversation_id),
               'porque', k.porque,
               'contato_em', coalesce(k.contato_em, x.contato_em),
               'respondeu_em', coalesce(k.respondeu_em, x.respondeu_em),
               'ultima_do_cliente', c.last_inbound_at)
             order by coalesce(k.respondeu_em, x.respondeu_em) desc nulls last, c.last_inbound_at desc nulls last)
        from public.anuncio_publico_combina k
        join public.conversations c on c.id = k.conversation_id
        left join public.organizations o on o.id = c.organization_id
        left join public.funil_clientes fc on fc.conversation_id = k.conversation_id
        cross join lateral app.publico_acerto(k.id) x
       where k.anuncio_id = p_anuncio and k.situacao = 'aberta'), '[]'::jsonb));
end $$;
comment on function public.publico_do_anuncio(uuid) is
  'A ficha do anúncio → Público (Imova, 02/12/2026): o público que a Prospecção escreveu e quem da base combina, com o contato da equipe e a resposta. Só para gestão.';
revoke all on function public.publico_do_anuncio(uuid) from public, anon;
grant execute on function public.publico_do_anuncio(uuid) to authenticated;

create or replace function public.publico_nao_combina(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k public.anuncio_publico_combina%rowtype;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into k from public.anuncio_publico_combina where id = p_id for update;
  if not found or k.situacao <> 'aberta' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  update public.anuncio_publico_combina
     set situacao = 'nao_combina', decidido_por = auth.uid(), decidido_em = now(), atualizado_em = now()
   where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
comment on function public.publico_nao_combina(uuid) is
  'A ficha do anúncio → Público (Imova, 02/12/2026): a equipe tira alguém de "Quem na base combina". Não volta, mesmo que a IA sugira de novo.';
revoke all on function public.publico_nao_combina(uuid) from public, anon;
grant execute on function public.publico_nao_combina(uuid) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O diário: a tarefa nova é da Prospecção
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
      ('montar_publico',      null,     'prospeccao', 'montar_publico')
    ) v (purpose, alvo, agente, tarefa)
   where v.purpose = p_purpose and (v.alvo is null or v.alvo = p_alvo)
   order by v.alvo nulls last
   limit 1
$$;
revoke all on function app.diario_tarefa(text, text) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. O relógio: segunda e quinta, 10h30 em Natal (13h30 UTC)
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('publico_rodar', '30 13 * * 1,4', $cron$select app.publico_rodar()$cron$);
  end if;
end
$imova$;
