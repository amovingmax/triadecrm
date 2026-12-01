-- =====================================================================
-- Oportunidades: a aba "As melhores" (Imova, 01/12/2026)
-- =====================================================================
-- Pedido do dono, no dia em que as Oportunidades foram ao ar: "Quero que
-- dentro da aba oportunidades tenhamos uma outra aba com o nome 'as
-- melhores'. Nessa aba deve conter somente aquelas que apresentam as
-- melhores oportunidades de fato."
--
-- A primeira passada deixou 85 abertas. Todas pedem por m² de 25% a 60% menos
-- que os parecidos, mas "parecido" ali é área entre a metade e o dobro: um
-- lote de 360 m² se mede com os de 180 a 720 m², e o m² de terreno muda muito
-- com o tamanho. Em vários cartões a própria IA avisou ("os de mesma área
-- pedem entre R$ 222 e R$ 389, então o preço está dentro dessa faixa").
--
-- "De fato", aqui, são duas provas, só com número (nada de IA, nada de custo):
--
--   1. Comparado só com os de TAMANHO QUASE IGUAL (área de 20% a menos a 25% a
--      mais: 0,8x a 1,25x; mesma região, tipo refinado e modo; só os que o
--      Cientista conta), ainda pede pelo menos 35% menos (m² até 0,65 da
--      mediana deles), e são pelo menos 4 para comparar.
--   2. No máximo UM outro desse mesmo tamanho pede tão pouco (m² até 20%
--      acima do dele). Quando vários pedem o mesmo, é o preço do lugar, não
--      uma oportunidade (o caso dos cinco lotes de 360 m² entre R$ 100 mil e
--      R$ 140 mil no Parque das Nações). Um só passa: pode ser o mesmo lote
--      com outro corretor, ou outra boa.
--
-- Em 01/12, com as 85: 13 passam.
--
-- O que muda:
--   - `app.oportunidade_perto` (os de tamanho quase igual) e
--     `app.oportunidade_prova` (a conta e a regra, num lugar só);
--   - `app.oportunidade_cartao` ganha `perto` (quantos, a mediana, a razão,
--     quantos pedem tão pouco) e `melhor`; a tela separa a aba pelo `melhor`;
--   - `app.oportunidades_avisar`: a "melhor" do aviso passa a ser a melhor de
--     fato, quando há; o aviso diz quantas novas estão entre as melhores e
--     abre a aba delas.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.oportunidade_cartao` e
-- `app.oportunidades_avisar` de 20261201230000; drop de
-- `app.oportunidade_prova(uuid)` e `app.oportunidade_perto(uuid)`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'As oportunidades de captação são da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
-- Os de tamanho quase igual: mesma região, mesmo tipo refinado, mesmo modo,
-- área de 0,8x a 1,25x, entre os que o Cientista conta (estado ok, e só o
-- representante de cada grupo de quase gêmeos). `iguais`: quantos deles pedem
-- por m² no máximo 20% acima deste.
create or replace function app.oportunidade_perto(p_anuncio uuid)
returns table (n integer, mediana numeric, iguais integer)
language sql
stable
security definer
set search_path = ''
as $$
  select count(b.id)::integer,
         percentile_cont(0.5) within group (order by b.m2)::numeric,
         (count(b.id) filter (where b.m2 <= a.m2 * 1.2))::integer
    from public.mercado_anuncios a
    join public.mercado_anuncios b
      on b.regiao_id = a.regiao_id
     and coalesce(b.sub, b.tipo) = coalesce(a.sub, a.tipo)
     and b.modo = a.modo
     and b.id <> a.id
     and b.estado = 'ok'
     and coalesce(b.representante, true)
     and b.m2 is not null
     and b.area_ref between a.area_ref * 0.8 and a.area_ref * 1.25
   where a.id = p_anuncio
$$;
revoke all on function app.oportunidade_perto(uuid) from public, anon, authenticated;

-- A conta e a regra de "As melhores", num lugar só.
create or replace function app.oportunidade_prova(p_anuncio uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'n', p.n,
           'mediana', round(p.mediana),
           'razao', round(a.m2 / nullif(p.mediana, 0), 2),
           'iguais', p.iguais,
           'melhor', coalesce(p.n >= 4 and a.m2 <= 0.65 * p.mediana and p.iguais <= 1, false))
    from public.mercado_anuncios a
    cross join lateral app.oportunidade_perto(a.id) p
   where a.id = p_anuncio
$$;
revoke all on function app.oportunidade_prova(uuid) from public, anon, authenticated;
comment on function app.oportunidade_prova(uuid) is
  'Oportunidades, "As melhores" (Imova, 01/12/2026): o anúncio contra os de tamanho quase igual (0,8x a 1,25x da área). É das melhores quando há pelo menos 4 deles, pede no máximo 0,65 da mediana deles e no máximo um outro desse tamanho pede tão pouco (até 20% acima).';

-- Um cartão: o anúncio com o preço de agora, a conta, a conta do mesmo
-- tamanho, o que a IA disse e quem decidiu.
create or replace function app.oportunidade_cartao(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'id', o.id,
           'situacao', o.situacao,
           'titulo', a.titulo,
           'fonte', f.nome,
           'url', a.url,
           'sub', coalesce(a.sub, a.tipo),
           'regiao', g.nome,
           'bairro', a.bairro,
           'cidade', a.cidade,
           'area', a.area_ref,
           'preco', a.preco,
           'm2', round(a.m2),
           'mediana', round(o.mediana_parecidos),
           'parecidos', o.n_parecidos,
           'razao', round(a.m2 / nullif(o.mediana_parecidos, 0), 2),
           'perto', x.pv - 'melhor',
           'melhor', coalesce((x.pv ->> 'melhor')::boolean, false),
           'porque', o.porque,
           'conferir', o.conferir,
           'conferido', a.verificado_em is not null,
           'no_ar_desde', a.primeira_vez_visto,
           'achada_em', o.criado_em,
           'decidido_por', (select t.full_name from public.team_directory t where t.id = o.decidido_por),
           'decidido_em', o.decidido_em,
           'task_id', o.task_id)
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join public.mercado_fontes f on f.id = a.fonte
    left join public.mercado_regioes g on g.id = a.regiao_id
    left join lateral (select app.oportunidade_prova(a.id) as pv) x on true
   where o.id = p_id
$$;
revoke all on function app.oportunidade_cartao(uuid) from public, anon, authenticated;

create or replace function app.oportunidades_avisar(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_novas    integer;
  v_melhores integer;
  v_corpo    text;
  v_melhor   record;
  v_n        integer := 0;
begin
  select count(*),
         count(*) filter (where coalesce((app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean, false))
    into v_novas, v_melhores
    from public.mercado_oportunidades o
   where o.situacao = 'aberta' and o.avisado_em is null;
  if v_novas = 0 then
    return 0;
  end if;
  -- A melhor do aviso: a melhor de fato (a mais abaixo dos de mesmo tamanho), quando há; senão,
  -- como antes (a conferida pelo Cientista, a mais abaixo dos parecidos).
  select a.area_ref, coalesce(nullif(btrim(a.bairro), ''), g.nome) as onde, round(a.m2) as m2,
         round(o.mediana_parecidos) as mediana,
         coalesce((x.pv ->> 'melhor')::boolean, false) as melhor,
         (x.pv ->> 'mediana')::numeric as mediana_perto
    into v_melhor
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join public.mercado_regioes g on g.id = a.regiao_id
    left join lateral (select app.oportunidade_prova(a.id) as pv) x on true
   where o.situacao = 'aberta' and o.avisado_em is null
   order by coalesce((x.pv ->> 'melhor')::boolean, false) desc,
            case when (x.pv ->> 'melhor')::boolean then (x.pv ->> 'razao')::numeric end,
            (a.verificado_em is not null) desc, o.razao, o.criado_em
   limit 1;
  v_corpo := left(
    case
      when v_novas = 1 and v_melhores = 1 then 'Oportunidade de captação, entre as melhores: '
      when v_novas = 1 then 'Oportunidade de captação: '
      when v_melhores > 0 then v_novas || ' oportunidades de captação novas, ' || v_melhores
                               || ' entre as melhores. A melhor: '
      else v_novas || ' oportunidades de captação novas. A melhor: '
    end
    || 'terreno de ' || replace(to_char(round(v_melhor.area_ref), 'FM999G999G999'), ',', '.') || ' m²'
    || coalesce(' em ' || v_melhor.onde, '')
    || ', R$ ' || replace(to_char(v_melhor.m2, 'FM999G999G999'), ',', '.') || '/m² ('
    || case when v_melhor.melhor
            then 'os do mesmo tamanho pedem R$ ' || replace(to_char(v_melhor.mediana_perto, 'FM999G999G999'), ',', '.')
            else 'os parecidos pedem R$ ' || replace(to_char(v_melhor.mediana, 'FM999G999G999'), ',', '.')
       end
    || '/m²).', 240);

  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho)
  select t.id, 'oportunidade',
         'oportunidade:' || to_char(p_agora at time zone 'America/Fortaleza', 'YYYYMMDDHH24') || ':' || t.id,
         v_corpo,
         case when v_melhores > 0 then '/anuncios/oportunidades?aba=melhores' else '/anuncios/oportunidades' end
    from public.team_directory t
   where t.is_active and t.role = 'admin'
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;

  update public.mercado_oportunidades o
     set avisado_em = p_agora
   where o.situacao = 'aberta' and o.avisado_em is null;
  return v_n;
end $$;
comment on function app.oportunidades_avisar(timestamptz) is
  'O aviso das Oportunidades (Imova, 01/12/2026): para cada admin ativo, um aviso no celular com quantas oportunidades novas há, quantas estão entre as melhores e a melhor delas (a melhor de fato, quando há; o toque abre a aba "As melhores"). Roda segunda e quinta às 11h; quem desligou o tipo "oportunidade" não recebe.';
revoke all on function app.oportunidades_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;
end
$imova$;
