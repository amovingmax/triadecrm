-- =====================================================================
-- O caderno da IA em fichas (Imova, 17/12/2026)
-- =====================================================================
-- Pedido de 17/12: as instruções da IA estavam num caderno só, bagunçado.
-- Agora cada imóvel tem a ficha dele (com as fotos e os dados do anúncio), e o
-- que vale para todos fica em "Instruções gerais". Nada se perde e a IA
-- funciona do mesmo jeito: NENHUM TEXTO DO CADERNO MUDA. O que muda é só o
-- endereço de cada nota (`ia_caderno.anuncio_ids`), que a IA não lê.
--
--   - Nota com `anuncio_ids` mora na ficha desses anúncios; sem, nas gerais.
--     Uma ficha junta os anúncios que dividem notas (os três de Pipa: TE0005,
--     TE0007 e TE0008).
--   - `papel = 'ficha'` continua marcando só a nota onde o próximo item entra
--     (`app.ia_nota_alvo`): as notas MERCADO e as avulsas de Pipa ganham o
--     endereço, mas não o papel.
--
-- 1. O endereço das notas do caderno de 17/12 (46 ativas): as 12 notas MERCADO
--    e as 4 avulsas de Pipa (64, 82, 87, 88) ganham o anúncio delas, e as
--    FICHAS de Pipa (54, 79, 85) ganham também o TE0005 (pausado). Cada
--    update confere o id E o começo do texto: se a nota tiver mudado, fica
--    nas gerais e a equipe a move pela tela. Num banco sem essas notas (o
--    local, o de teste), não faz nada.
-- 2. `public.ia_ficha_ensinar`: "Ensinar" de dentro da ficha. Entra como o
--    próximo item da ficha do imóvel, do mesmo jeito que a resposta guardada
--    com "vale para este imóvel" ("(i) ... (equipe, 17/12)."); sem ficha,
--    nasce a "FICHA n." do imóvel. O texto passa pela trava das notas.
-- 3. `public.ia_caderno_arquivar`: "Mover para a ficha" (ou de volta às
--    gerais). Só o endereço muda, nunca o texto. A nota marcada (ficha,
--    geral, lições) não se move: é onde as respostas guardadas entram.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: drop de `public.ia_ficha_ensinar(uuid[], text)` e de
-- `public.ia_caderno_arquivar(bigint, uuid[])`; o endereço pode ficar (a IA
-- não o lê; só a tela e `app.ia_nota_alvo`, que olha papel = 'ficha'). Para
-- voltar o endereço exato: `anuncio_ids = null` nas notas 60–71, 64, 82, 87
-- e 88, e tirar o TE0005 de 54, 79 e 85.
-- =====================================================================

do $imova$
declare
  -- Os três anúncios de Pipa (TE0007, TE0008 e o TE0005, pausado).
  v_pipa uuid[] := array['f23a2fa1-5d2b-4566-9f7f-3f77d54e4174',
                         'cc131a74-8c59-44ff-8187-a01f0a1dd002',
                         '6ff28690-8f8c-4de9-955b-bda12148f150']::uuid[];
  v_n    integer := 0;
  v_k    integer;
  r      record;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O caderno em fichas é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O endereço das notas (só o endereço; o texto não muda)
  -- -------------------------------------------------------------------
  -- As FICHAS de Pipa: o TE0005 (pausado) é o mesmo terreno.
  update public.ia_caderno c
     set anuncio_ids = v_pipa
   where c.id in (54, 79, 85) and c.ativo and c.papel = 'ficha'
     and c.texto like 'FICHA 4. TERRENO%PIPA%'
     and c.anuncio_ids is distinct from v_pipa
     and c.anuncio_ids <@ v_pipa;
  get diagnostics v_k = row_count;
  v_n := v_n + v_k;

  for r in
    select * from (values
      -- As notas MERCADO de cada imóvel.
      (60, 'MERCADO · TERRENO DE 900 M² EM NATAL',               array['0b11da35-ece5-4531-82fa-fefe20e4bf3c']::uuid[]),
      (61, 'MERCADO · CASA NA AV. ESTRELA DO MAR',                array['59c71cdb-6779-4ed2-948d-94c0cc470197']::uuid[]),
      (62, 'MERCADO · REPASSE DA LOJA DE PLANTAS',                array['03aa40de-e51a-4553-8645-53de33fd7286']::uuid[]),
      (63, 'MERCADO · TERRENO DE 3.000 M² EM CAPIM MACIO',        array['76d2e4c4-030e-4c48-8c0a-96939764330a']::uuid[]),
      (64, 'MERCADO · TERRENOS EM PIPA',                          v_pipa),
      (65, 'MERCADO · TERRENO FRENTE-MAR NA PRAIA DE TABATINGA',  array['ff4b7fbe-7939-4cf0-b1a0-18ef4a5cc330']::uuid[]),
      (66, 'MERCADO · CASA DE 2 QUARTOS EM EXTREMOZ',             array['24ab74c4-5d36-434c-a03b-a233185ac116']::uuid[]),
      (67, 'MERCADO · CASA DE 3 QUARTOS NO POTENGI',              array['f74d90de-9fc1-4c2e-a152-228e26926c32']::uuid[]),
      (68, 'MERCADO · TERRENO COMERCIAL DE ESQUINA NA BONOR',     array['efa94f06-e162-4b18-94f8-a6fec8b99f54']::uuid[]),
      (69, 'MERCADO · TERRENO DE 10.000 M² NA BONOR',             array['ac7b5dfa-0221-4ce7-899e-350f5bc23c32']::uuid[]),
      (70, 'MERCADO · APARTAMENTO DE 2 QUARTOS EM LAGOA NOVA',    array['ef1d0b92-ee58-42a1-9c2d-2ed8c45b2622']::uuid[]),
      (71, 'MERCADO · SALA DE 19 M² NO BRISA MALL',               array['0c379bfc-fea5-4cfb-8853-3840c8da8ce0']::uuid[]),
      -- As avulsas de Pipa: o link do mapa, a novidade dos lotes e a certidão.
      (82, 'Já foi enviado o documento de certidão de ocupação do solo', v_pipa),
      (87, '18. NOVIDADE DOS LOTES DE PIPA',                      v_pipa),
      (88, 'FICHA 4. TERRENOS EM PIPA, LINK DO MAPA',             v_pipa)
    ) as t(id, comeco, ids)
  loop
    update public.ia_caderno c
       set anuncio_ids = r.ids
     where c.id = r.id and c.ativo and c.papel is null
       and c.anuncio_ids is null
       and left(c.texto, char_length(r.comeco)) = r.comeco
       -- O anúncio tem de existir (o banco local não tem os da produção).
       and not exists (select 1 from unnest(r.ids) as x(id)
                        where not exists (select 1 from public.anuncios a where a.id = x.id));
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  raise notice 'O caderno em fichas: % notas ganharam o endereço do imóvel (texto intacto).', v_n;

  -- -------------------------------------------------------------------
  -- 2. "Ensinar" de dentro da ficha
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_ficha_ensinar(p_anuncio_ids uuid[], p_texto text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_eu       uuid := auth.uid();
  v_ids      uuid[];
  v_texto    text := app.ia_nota_limpa(p_texto);
  v_problema text;
  v_alvo     bigint;
  k          public.ia_caderno;
  v_letra    text;
  v_novo     text;
  v_titulo   text;
  v_num      integer;
  v_id       bigint;
  v_nova     boolean := false;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_anuncio_ids, '{}'::uuid[])) as x where x is not null;
  if v_ids is null
     or exists (select 1 from unnest(v_ids) as x(id)
                 where not exists (select 1 from public.anuncios a where a.id = x.id)) then
    return jsonb_build_object('ok', false, 'motivo', 'anuncio_inexistente');
  end if;
  v_problema := app.ia_nota_problema(v_texto);
  if v_problema is not null then
    return jsonb_build_object('ok', false, 'motivo', 'texto_' || v_problema);
  end if;

  -- A mesma fila das respostas guardadas: duas escritas na mesma ficha ao
  -- mesmo tempo não ganham a mesma letra.
  perform pg_advisory_xact_lock(hashtext('ia_caderno_aprende'));
  select c.id into v_alvo
    from public.ia_caderno c
   where c.ativo and c.papel = 'ficha'
     and coalesce(c.anuncio_ids, '{}'::uuid[]) && v_ids
   order by c.id desc
   limit 1;

  if v_alvo is not null then
    select * into k from public.ia_caderno where id = v_alvo for update;
    v_letra := app.ia_nota_proxima_letra(k.texto);
    v_novo := rtrim(k.texto) || ' ' || app.ia_nota_item(v_letra, v_texto, now());
    v_titulo := app.ia_nota_titulo(k.texto);
    if char_length(btrim(v_novo)) <= 2000 then
      update public.ia_caderno
         set texto = v_novo, atualizado_por = v_eu, atualizado_em = now()
       where id = k.id;
      v_id := k.id;
    else
      -- A ficha cheia ganha uma continuação, com o mesmo endereço.
      if v_titulo !~ ', CONTINUAÇÃO$' then
        v_titulo := left(v_titulo, 105) || ', CONTINUAÇÃO';
      end if;
      insert into public.ia_caderno (texto, origem, criado_por, papel, anuncio_ids)
      values (v_titulo || ': ' || app.ia_nota_item('a', v_texto, now()), 'tela', v_eu, 'ficha', k.anuncio_ids)
      returning id into v_id;
      v_nova := true;
    end if;
  else
    -- O imóvel ainda não tem ficha: nasce a "FICHA n.", com o nome do imóvel,
    -- para a IA saber de qual imóvel é.
    select coalesce(max((regexp_match(c.texto, '^FICHA ([0-9]+)'))[1]::integer), 0) + 1
      into v_num from public.ia_caderno c;
    v_titulo := 'FICHA ' || v_num || '. ' || coalesce(app.ia_nota_titulo_do_anuncio(v_ids[1]), 'IMÓVEL');
    insert into public.ia_caderno (texto, origem, criado_por, papel, anuncio_ids)
    values (v_titulo || ': ' || app.ia_nota_item('a', v_texto, now()), 'tela', v_eu, 'ficha', v_ids)
    returning id into v_id;
    v_nova := true;
  end if;

  return jsonb_build_object('ok', true, 'caderno_id', v_id, 'nova', v_nova, 'onde', v_titulo);
end $$;
comment on function public.ia_ficha_ensinar(uuid[], text) is
  'Ensinar de dentro da ficha do imóvel (Imova, 17/12/2026): entra como o próximo item da ficha desses anúncios ("(i) ... (equipe, 17/12)."), com continuação quando a ficha passaria de 2.000 letras; sem ficha, nasce a "FICHA n." com o nome do imóvel. Mesma trava das notas guardadas. Gestão.';
revoke all on function public.ia_ficha_ensinar(uuid[], text) from public, anon;
grant execute on function public.ia_ficha_ensinar(uuid[], text) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. "Mover para a ficha" (ou de volta às gerais)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_caderno_arquivar(p_id bigint, p_anuncio_ids uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  k     public.ia_caderno;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into k from public.ia_caderno where id = p_id and ativo for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'linha_inexistente');
  end if;
  -- A ficha, a nota geral e a das lições são onde as respostas guardadas
  -- entram: mudar o endereço delas mudaria para onde vai a próxima resposta.
  if k.papel is not null then
    return jsonb_build_object('ok', false, 'motivo', 'nota_marcada');
  end if;
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_anuncio_ids, '{}'::uuid[])) as x where x is not null;
  if v_ids is not null
     and exists (select 1 from unnest(v_ids) as x(id)
                  where not exists (select 1 from public.anuncios a where a.id = x.id)) then
    return jsonb_build_object('ok', false, 'motivo', 'anuncio_inexistente');
  end if;
  -- Só o endereço; o texto (o que a IA lê) não muda, nem a data da nota.
  update public.ia_caderno set anuncio_ids = v_ids where id = k.id;
  return jsonb_build_object('ok', true, 'id', k.id, 'anuncio_ids', to_jsonb(v_ids));
end $$;
comment on function public.ia_caderno_arquivar(bigint, uuid[]) is
  'Muda a nota de lugar (Imova, 17/12/2026): para a ficha destes anúncios, ou de volta às Instruções gerais (nulo). Só o endereço; o texto que a IA lê não muda. A nota marcada (ficha, geral, lições) não se move. Gestão.';
revoke all on function public.ia_caderno_arquivar(bigint, uuid[]) from public, anon;
grant execute on function public.ia_caderno_arquivar(bigint, uuid[]) to authenticated;
  $ddl$;

  execute $ddl$
comment on column public.ia_caderno.anuncio_ids is
  'Em qual ficha a nota mora (17/12/2026): a dos imóveis destes anúncios; nulo = Instruções gerais. Com papel = ''ficha'', é também onde a resposta guardada com "vale para este imóvel" entra (27/11/2026). A IA não lê este campo, só o texto.';
  $ddl$;
end $imova$;
