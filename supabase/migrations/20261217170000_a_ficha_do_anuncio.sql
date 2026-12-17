-- =====================================================================
-- A ficha do anúncio: o que o cliente pergunta — só na Imova (17/12/2026)
--
-- O usuário aprovou o protótipo do "Novo anúncio" com a ficha que mostra
-- tudo o que o cliente costuma perguntar antes de comprar ou alugar
-- (topografia do terreno, nascente ou poente, documentação, garantia do
-- aluguel...). As respostas ficam numa coluna só:
--
--   * `anuncios.ficha` (jsonb, objeto): chave = a pergunta (`topografia`,
--     `sol`, `documentacao`...), valor = um texto ou uma lista de textos.
--     Quais perguntas existem é a tela que diz (muda por tipo de imóvel);
--     o banco só guarda e limpa (`app.anuncio_ficha_limpa`).
--   * `public.anuncio_salvar` passa a gravá-la. Quem não manda `ficha` (o
--     importador, por exemplo) não a apaga: a coluna fica como estava.
--
-- Não entra nas pendências nem no arquivo do Canal Pro: fica no CRM. O
-- anônimo (o robô do Grupo OLX) não lê `public.anuncios` (20261104150000),
-- então as respostas internas (documentação, matrícula) não saem daqui.
--
-- Fora o `ficha = ...`, `public.anuncio_salvar` é a de 20261119120000,
-- linha por linha.
--
-- Na KOMUNE não cria nada.
--
-- COMO DESFAZER: reaplicar `public.anuncio_salvar` de 20261119120000,
-- `drop function app.anuncio_ficha_limpa(jsonb)` e
-- `alter table public.anuncios drop column ficha`.
-- =====================================================================

do $ficha$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Os anúncios são só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A coluna
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.anuncios
  add column if not exists ficha jsonb not null default '{}'::jsonb
    constraint anuncios_ficha_objeto check (jsonb_typeof(ficha) = 'object' and pg_column_size(ficha) <= 16384)
  $ddl$;
  execute $ddl$
comment on column public.anuncios.ficha is
  'As respostas ao que o cliente pergunta (17/12/2026): chave = a pergunta, valor = texto ou lista de textos. Fica no CRM, não vai ao portal. Limpa por app.anuncio_ficha_limpa.'
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A limpeza
  -- -------------------------------------------------------------------
  -- Só chave de pergunta (minúscula, número e _, até 40); texto aparado até
  -- 500 caracteres; lista de até 20 textos de até 80, sem vazio nem repetido.
  -- O que ficar vazio sai. Nulo (o formulário não mandou) continua nulo.
  execute $ddl$
create or replace function app.anuncio_ficha_limpa(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $f$
  select case when p is null or jsonb_typeof(p) <> 'object' then null else
    coalesce((
      select jsonb_object_agg(k, v)
      from (
        select e.key as k,
               case jsonb_typeof(e.value)
                 when 'string' then to_jsonb(nullif(left(btrim(e.value #>> '{}'), 500), ''))
                 when 'number' then to_jsonb(left(e.value::text, 30))
                 when 'array' then (
                   select case when count(*) = 0 then null else jsonb_agg(x order by o) end
                   from (
                     select distinct on (x) x, o
                     from (
                       select left(btrim(a.value #>> '{}'), 80) as x, a.o
                       from jsonb_array_elements(e.value) with ordinality a(value, o)
                       where jsonb_typeof(a.value) = 'string'
                     ) s
                     where x <> ''
                     order by x, o
                   ) d
                   where o <= 20
                 )
               end as v
        from jsonb_each(p) e
        where e.key ~ '^[a-z][a-z0-9_]{0,39}$'
      ) t
      where v is not null and v <> 'null'::jsonb
    ), '{}'::jsonb)
  end
$f$
  $ddl$;
  execute $ddl$
comment on function app.anuncio_ficha_limpa(jsonb) is
  'Limpa a ficha do anúncio antes de gravar: só chaves de pergunta, textos aparados (500), listas de até 20 textos (80), vazios fora. Nulo continua nulo (17/12/2026).'
  $ddl$;
  execute 'revoke all on function app.anuncio_ficha_limpa(jsonb) from public, anon, authenticated';

  -- -------------------------------------------------------------------
  -- 3. O salvar grava a ficha
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.anuncio_salvar(p_dados jsonb, p_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
  r       public.anuncios;
  a       public.anuncios;
  v_id    uuid := p_id;
  v_pend  text[];
  v_tag   text;
  v_cod   text;
  v_outro_lugar boolean := false;
begin
  if not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  r := jsonb_populate_record(null::public.anuncios, coalesce(p_dados, '{}'::jsonb));

  if r.proprietario_id is not null and not exists (
       select 1 from public.organizations o where o.id = r.proprietario_id and o.deleted_at is null) then
    return jsonb_build_object('ok', false, 'motivo', 'proprietario_invalido');
  end if;

  if v_id is not null then
    select * into a from public.anuncios where id = v_id for update;
    if not found then
      return jsonb_build_object('ok', false, 'motivo', 'nao_encontrado');
    end if;
    if a.excluido_em is not null then
      return jsonb_build_object('ok', false, 'motivo', 'excluido');
    end if;
    if not app.anuncio_editavel(a) then
      return jsonb_build_object('ok', false, 'motivo', 'so_gestao_mexe_no_ar');
    end if;
    -- No rascunho do CRM que nunca foi ao ar, o código segue o tipo: troca só
    -- quando o tipo pede outra tag (ou quando ainda é um IMV-… antigo).
    if a.origem = 'crm' and a.situacao = 'rascunho' and a.publicado_em is null then
      v_tag := app.anuncio_tag_do_tipo(coalesce(r.tipo, a.tipo));
      if v_tag is not distinct from app.anuncio_tag_do_codigo(a.codigo) then
        v_tag := null;
      end if;
    end if;
  else
    v_tag := app.anuncio_tag_do_tipo(coalesce(r.tipo, 'apartamento'));
  end if;

  -- Um código de cada vez: dois salvares ao mesmo tempo não pegam o mesmo
  -- número (a trava vai até o fim da transação).
  if v_tag is not null then
    perform pg_advisory_xact_lock(hashtext('public.anuncios.codigo'));
    v_cod := app.anuncio_proximo_codigo(v_tag);
  end if;

  -- O pino do mapa é do endereço (19/11/2026): mudou o CEP, o estado, a cidade,
  -- o bairro, a rua, o número ou o complemento, as coordenadas saem e o portal
  -- acha o lugar pelo endereço novo. Salvar sem mudar o endereço não as toca.
  -- Os valores novos são os mesmos que o UPDATE grava logo abaixo.
  v_outro_lugar := a.id is not null
    and (a.cep, a.estado, a.cidade, a.bairro, a.endereco, a.numero, a.complemento)
        is distinct from
        (nullif(regexp_replace(coalesce(r.cep, ''), '[^0-9]', '', 'g'), ''),
         nullif(upper(btrim(coalesce(r.estado, ''))), ''),
         nullif(btrim(coalesce(r.cidade, '')), ''),
         nullif(btrim(coalesce(r.bairro, '')), ''),
         nullif(btrim(coalesce(r.endereco, '')), ''),
         nullif(btrim(coalesce(r.numero, '')), ''),
         nullif(btrim(coalesce(r.complemento, '')), ''));

  begin
    if v_id is null then
      insert into public.anuncios (codigo, criado_por, atualizado_por, tipo)
      values (v_cod, auth.uid(), auth.uid(), coalesce(r.tipo, 'apartamento'))
      returning id into v_id;
    end if;

    update public.anuncios set
      codigo           = coalesce(v_cod, codigo),
      titulo           = btrim(coalesce(r.titulo, '')),
      descricao        = btrim(coalesce(r.descricao, '')),
      tipo             = coalesce(r.tipo, tipo),
      negocio          = coalesce(r.negocio, negocio),
      preco_venda      = case when coalesce(r.negocio, negocio) = 'aluguel' then null else r.preco_venda end,
      preco_aluguel    = case when coalesce(r.negocio, negocio) = 'venda' then null else r.preco_aluguel end,
      periodo_aluguel  = coalesce(r.periodo_aluguel, 'mensal'),
      condominio       = r.condominio,
      iptu             = r.iptu,
      iptu_periodo     = coalesce(r.iptu_periodo, 'anual'),
      area_util        = r.area_util,
      area_total       = r.area_total,
      largura_terreno     = r.largura_terreno,
      comprimento_terreno = r.comprimento_terreno,
      quartos          = r.quartos,
      suites           = r.suites,
      banheiros        = r.banheiros,
      vagas            = r.vagas,
      caracteristicas  = coalesce((select array_agg(distinct btrim(c) order by btrim(c))
                                     from unnest(r.caracteristicas) c
                                    where nullif(btrim(c), '') is not null), '{}'),
      cep              = nullif(regexp_replace(coalesce(r.cep, ''), '[^0-9]', '', 'g'), ''),
      estado           = nullif(upper(btrim(coalesce(r.estado, ''))), ''),
      cidade           = nullif(btrim(coalesce(r.cidade, '')), ''),
      bairro           = nullif(btrim(coalesce(r.bairro, '')), ''),
      endereco         = nullif(btrim(coalesce(r.endereco, '')), ''),
      numero           = nullif(btrim(coalesce(r.numero, '')), ''),
      complemento      = nullif(btrim(coalesce(r.complemento, '')), ''),
      mostrar_endereco = coalesce(r.mostrar_endereco, 'rua'),
      video_youtube    = nullif(btrim(coalesce(r.video_youtube, '')), ''),
      latitude         = case when v_outro_lugar then null else latitude end,
      longitude        = case when v_outro_lugar then null else longitude end,
      ficha            = coalesce(app.anuncio_ficha_limpa(p_dados -> 'ficha'), ficha),
      proprietario_id  = r.proprietario_id,
      atualizado_por   = auth.uid(),
      updated_at       = now()
    where id = v_id
    returning * into a;

    v_pend := app.anuncio_pendencias(v_id);
    if a.situacao = 'no_ar' and cardinality(v_pend) > 0 then
      raise exception using errcode = 'P0001', message = 'no_ar_com_pendencias';
    end if;
  exception when sqlstate 'P0001' then
    -- O bloco desfaz o que gravou; as pendências ficam para a resposta.
    return jsonb_build_object('ok', false, 'motivo', 'no_ar_com_pendencias', 'pendencias', to_jsonb(v_pend));
  end;

  return jsonb_build_object('ok', true, 'id', v_id, 'codigo', a.codigo,
                            'situacao', a.situacao, 'pendencias', to_jsonb(v_pend));
end $f$
  $ddl$;
  execute $ddl$
comment on function public.anuncio_salvar(jsonb, uuid) is
  'Cria (p_id nulo) ou salva o anúncio com o formulário inteiro. Equipe toda em rascunho e fora do ar; no ar, só admin e gestor, e só sem pendência. O código sai da tag do tipo (TE, SA, IM, CO) e do próximo número livre: ao criar e, no rascunho do CRM que nunca foi ao ar, quando o tipo pede outra tag; nos outros, o código fica. Não publica nada: devolve o que falta para ir ao ar. Mudou o endereço, as coordenadas saem (19/11/2026). Grava a ficha do que o cliente pergunta; sem `ficha` nos dados, a ficha fica (17/12/2026).'
  $ddl$;
  execute 'revoke all on function public.anuncio_salvar(jsonb, uuid) from public, anon';
  execute 'grant execute on function public.anuncio_salvar(jsonb, uuid) to authenticated';
end $ficha$;
