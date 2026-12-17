-- =====================================================================
-- O imóvel dos modelos da retomada vai SEM o código — só na Imova (17/12/2026)
--
-- Decisão do dono (17/12/2026): a IA nunca fala o código do imóvel ao lead,
-- porque ele não sabe de qual anúncio é o código. O {{imovel}} dos modelos da
-- retomada (IMV-RETOMADA-DIA3 e DIA7) era "de Ponta Negra (código AP0012)";
-- passa a ser "de Ponta Negra". Sem bairro, null, e o modelo usa o texto
-- genérico ("que você estava vendo"). O texto aprovado pela Meta não muda (o
-- código só vinha na variável). O resto da função é o da 20261125150000,
-- linha por linha.
--
-- KOMUNE: nada (a retomada é só da Imova).
--
-- COMO DESFAZER: recriar a função como está na 20261125150000.
-- =====================================================================

do $x$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A retomada é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  execute $ddl$
create or replace function app.ia_retomada_imovel(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_imoveis jsonb := app.ia_atendente_imoveis();
  v_codigo  text;
  v_qtd     int := 0;
  i         jsonb;
begin
  if to_regclass('public.interesse_no_imovel') is not null then
    begin
      execute $q$
        with n as (
          select x.codigo, case x.nivel when 'muito' then 0 when 'interessado' then 1 else 2 end as g
            from public.interesse_no_imovel x where x.conversation_id = $1)
        select case when count(*) = 1 then min(n.codigo) end, count(*)::int
          from n where n.g = (select min(g) from n)
      $q$ into v_codigo, v_qtd using p_conversation_id;
    exception when others then
      v_codigo := null;
      v_qtd := 0;
    end;
    if v_qtd > 1 then
      return null;
    end if;
  end if;

  if v_codigo is null then
    select r.detalhes ->> 'imovel' into v_codigo
      from public.ia_respostas r
     where r.conversation_id = p_conversation_id
       and r.message_id is not null
       and nullif(r.detalhes ->> 'imovel', '') is not null
     order by r.criada_em desc
     limit 1;
  end if;

  if v_codigo is null then
    with citados as (
      select x.codigo, u.em
        from (select e ->> 'codigo' as codigo from jsonb_array_elements(v_imoveis) e) x
        cross join lateral (
          select max(m.created_at) as em
            from public.messages m
           where m.conversation_id = p_conversation_id
             and m.created_at > now() - interval '30 days'
             and x.codigo is not null and char_length(x.codigo) >= 3
             and position(lower(x.codigo) in lower(coalesce(m.body, ''))) > 0) u
       where u.em is not null)
    select case when count(*) = 1 then min(c.codigo) end, count(*)::int
      into v_codigo, v_qtd
      from citados c where c.em = (select max(em) from citados);
    if v_qtd > 1 then
      return null;
    end if;
  end if;

  if v_codigo is null then
    return null;
  end if;
  select e into i from jsonb_array_elements(v_imoveis) e where e ->> 'codigo' = v_codigo limit 1;
  if i is null then
    return null;
  end if;
  return jsonb_build_object(
    'codigo', v_codigo,
    'titulo', i ->> 'titulo',
    'tipo', i ->> 'tipo',
    'bairro', i ->> 'bairro',
    -- 25/11/2026 (retomar-conversa@v2): o texto do anúncio, de onde sai o gancho do
    -- imóvel. O worker tira preço, código e telefone antes de mandar ao modelo.
    'descricao', left(i ->> 'descricao', 1500),
    'caracteristicas', coalesce(i -> 'caracteristicas', '[]'::jsonb),
    'disponivel', coalesce(i ->> 'situacao', '') = 'no_ar',
    -- O pedaço do modelo: "no imóvel {{imovel}}".
    -- 17/12/2026: SEM o código. O cliente não sabe de qual anúncio é o código
    -- (decisão do dono): o imóvel é dito pelo bairro. Sem bairro, null, e o
    -- modelo usa o texto genérico ("que você estava vendo").
    'frase', case when coalesce(i ->> 'situacao', '') = 'no_ar' then
                    left('de ' || nullif(btrim(i ->> 'bairro'), ''), 200)
                  end);
end $$;
  $ddl$;

  execute $ddl$
comment on function app.ia_retomada_imovel(uuid) is
  'O imóvel de que o cliente e a IA falavam (interesse lido pelo conselheiro, visita marcada pela IA ou código citado na conversa), se ainda está na base; empate devolve null. frase = o pedaço do {{imovel}} do modelo, pelo bairro e SEM o código ("de Ponta Negra"; decisão de 17/12/2026), só para imóvel no ar e com bairro.'
  $ddl$;
  revoke all on function app.ia_retomada_imovel(uuid) from public, anon, authenticated;
end
$x$;
