-- =====================================================================
-- Terreno direto com o dono (Imova, 23/12/2026) · RF-RAD
-- =====================================================================
-- Pedido do dono: "prospectar terrenos que ainda não têm parceria com imobiliárias,
-- terrenos em que são anunciados somente pelo próprio proprietário [...] feitos por
-- agentes, o agente de oportunidade que temos lá no nosso CRM".
--
-- A CIENTISTA passa a pedir ao Chaves na Mão, pela porta oficial, os terrenos do RN com o
-- filtro "direto com proprietário" (coletor `chavesnamao.ts`), e marca cada um com
-- `direto_com_dono` em `mercado_anuncios.marcas_do_coletor`. A OPORTUNIDADES, na rodada de
-- segunda e quinta (`app.oportunidades_rodar`):
--
--   1. olha TODO terreno do dono, e não só os baratos: o que importa aqui é ainda não ter
--      imobiliária, e o preço se conversa;
--   2. descarta o que já está com imobiliária: o mesmo terreno (o grupo de repetidos do
--      Cientista: mesma foto, ou mesma área, preço e rua) num anúncio de outra conta que
--      não é do dono. Confere de novo a cada rodada, enquanto ninguém foi atrás;
--   3. compara o m² com o dos parecidos e escreve se está barato, na faixa ou caro. É conta
--      do banco: nenhuma IA é chamada, nenhum custo;
--   4. põe na lista, na aba "Direto com o dono", com o que há de parecido em imobiliária
--      para a equipe comparar, e avisa os admins no celular (o aviso que já existe).
--
-- O QUE NÃO FAZ: não fala com o dono. A porta oficial não dá nome nem telefone, e a Meta
-- exige permissão antes da primeira mensagem de uma empresa. A tela deixa a mensagem
-- pronta; quem abre o anúncio e fala é uma pessoa. "Achei o dono" segue como em 10/12.
--
-- "Parecido" não é prova: metade dos terrenos da base se parece com o de outro anunciante.
-- Por isso só o MESMO terreno descarta, e a primeira pergunta ao dono é se já tem corretor.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.oportunidades_rodar` e `public.oportunidades_lista` de
-- 20261201230000, `app.oportunidades_avisar` de 20261201233000, `app.oportunidade_cartao` e
-- `public.oportunidade_decidir` de 20261210150000; drop de `app.oportunidades_do_dono`,
-- `app.oportunidade_na_imobiliaria` e `app.mercado_conta_do_anunciante`; apagar as linhas
-- com `do_dono` sem mediana ou com o descarte novo, e só então devolver as restrições e
-- tirar a coluna `do_dono`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Terreno direto com o dono é da Imova: nada a fazer na KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A oportunidade sabe que é do dono, e pode não ter com quem comparar
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.mercado_oportunidades
  add column if not exists do_dono boolean not null default false;
comment on column public.mercado_oportunidades.do_dono is
  'Anunciado pelo próprio dono (23/12/2026): achado com o filtro "direto com proprietário" do portal. Entra sem precisar ser barato e sem passar pela IA.';

-- Terreno do dono entra mesmo onde não há parecidos: sem conta, sem mediana nem razão.
alter table public.mercado_oportunidades alter column mediana_parecidos drop not null;
alter table public.mercado_oportunidades alter column razao drop not null;
alter table public.mercado_oportunidades drop constraint if exists mercado_oportunidades_n_parecidos_check;
alter table public.mercado_oportunidades add constraint mercado_oportunidades_n_parecidos_check
  check (n_parecidos >= 0);
alter table public.mercado_oportunidades drop constraint if exists mercado_oportunidades_conta_check;
alter table public.mercado_oportunidades add constraint mercado_oportunidades_conta_check
  check (do_dono or (n_parecidos >= 1 and mediana_parecidos is not null and razao is not null));
alter table public.mercado_oportunidades drop constraint if exists mercado_oportunidades_descarte_check;
alter table public.mercado_oportunidades add constraint mercado_oportunidades_descarte_check
  check (descarte in ('outro_municipio', 'area_inconsistente', 'gleba_ou_rural', 'sem_documento',
                      'fracao_ou_permuta', 'nao_e_terreno', 'preco_suspeito', 'nao_comparavel',
                      'ja_com_imobiliaria', 'outro'));
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. Já está com imobiliária?
  -- -------------------------------------------------------------------
  execute $ddl$
-- O número da conta de quem anuncia no Chaves na Mão, que vem no caminho da foto
-- ("conta/anúncio/arquivo.jpg"). Não é nome nem telefone: só diz se dois anúncios são
-- da mesma conta. Nulo nas outras fontes.
create or replace function app.mercado_conta_do_anunciante(p_bruto jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select substring(p_bruto ->> 'imageUrl' from '(?:^|/)([0-9]+)/[0-9]+/')
$$;
revoke all on function app.mercado_conta_do_anunciante(jsonb) from public, anon, authenticated;

-- Os anúncios de imobiliária do mesmo terreno (`mesmo`: o grupo de repetidos do Cientista) e
-- os que só se parecem (`parecidos`: mesma região e tipo, área até 3%, preço até 15%), com o
-- link do mais próximo.
create or replace function app.oportunidade_na_imobiliaria(p_anuncio uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select m.*, app.mercado_conta_do_anunciante(m.bruto) as conta
      from public.mercado_anuncios m where m.id = p_anuncio
  ),
  b as (
    select o.url, o.preco, o.area_ref,
           coalesce(o.grupo_dup = a.grupo_dup, false) as mesmo,
           abs(o.area_ref / a.area_ref - 1) + abs(o.preco::numeric / a.preco - 1) as distancia
      from a
      join public.mercado_anuncios o
        on o.regiao_id = a.regiao_id and o.modo = a.modo and o.id <> a.id and o.estado = 'ok'
       and not ('direto_com_dono' = any (o.marcas_do_coletor))
       -- A mesma conta com outro anúncio é o próprio dono, não uma imobiliária.
       and not (o.fonte = a.fonte and app.mercado_conta_do_anunciante(o.bruto) is not distinct from a.conta
                and a.conta is not null)
       and (o.grupo_dup = a.grupo_dup
            or (coalesce(o.sub, o.tipo) = coalesce(a.sub, a.tipo)
                and o.area_ref between a.area_ref * 0.97 and a.area_ref * 1.03
                and o.preco between a.preco * 0.85 and a.preco * 1.15))
  )
  select jsonb_build_object(
           'mesmo', (select count(*) from b where b.mesmo),
           'parecidos', (select count(*) from b where not b.mesmo),
           'url', (select b.url from b order by b.mesmo desc, b.distancia, b.url limit 1))
$$;
revoke all on function app.oportunidade_na_imobiliaria(uuid) from public, anon, authenticated;
comment on function app.oportunidade_na_imobiliaria(uuid) is
  'Terreno direto com o dono (Imova, 23/12/2026): quantos anúncios de imobiliária são do mesmo terreno (grupo de repetidos do Cientista), quantos só se parecem (área até 3%, preço até 15%) e o link do mais próximo. Só o mesmo terreno descarta; parecido é para a equipe comparar.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A rodada dos terrenos do dono
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.oportunidades_do_dono(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r        record;
  v_razao  numeric;
  v_ja     boolean;
  v_pct    integer;
  v_porque text;
  v_n      integer := 0;
begin
  -- 1. O que já era oportunidade (pelo preço) e agora se sabe que é do dono.
  update public.mercado_oportunidades o
     set do_dono = true
    from public.mercado_anuncios a
   where a.id = o.anuncio_id and not o.do_dono and o.situacao in ('na_fila', 'aberta', 'vamos_atras')
     and 'direto_com_dono' = any (a.marcas_do_coletor);

  -- 2. O dono fechou com uma imobiliária antes de alguém ir atrás.
  update public.mercado_oportunidades o
     set situacao = 'descartada_ia', descarte = 'ja_com_imobiliaria', conferir = null, avaliado_em = p_agora,
         porque = 'O mesmo terreno já aparece em anúncio de imobiliária.'
   where o.do_dono and o.situacao in ('na_fila', 'aberta')
     and (app.oportunidade_na_imobiliaria(o.anuncio_id) ->> 'mesmo')::integer > 0;

  -- 3. Os novos: todo terreno à venda anunciado pelo dono. O quase gêmeo não é barrado aqui:
  -- se o outro for de imobiliária, é o passo 2 em forma de regra; se for do dono, o "já visto".
  for r in
    select a.id, a.preco, a.area_ref, a.m2, a.regiao_id, p.n, p.mediana
      from public.mercado_anuncios a
      cross join lateral app.oportunidade_parecidos(a.id) p
     where 'direto_com_dono' = any (a.marcas_do_coletor)
       and a.modo = 'venda' and a.tipo = 'terreno' and a.estado = 'ok'
       and a.m2 is not null and a.area_ref is not null and a.preco is not null and a.regiao_id is not null
       and not coalesce(a.nosso_imovel, false) and not coalesce(a.possivel_mesmo_imovel, false)
       and not exists (select 1 from public.mercado_oportunidades o where o.anuncio_id = a.id)
     order by a.primeira_vez_visto, a.id
     limit 120
  loop
    v_ja := (app.oportunidade_na_imobiliaria(r.id) ->> 'mesmo')::integer > 0;
    -- O dono que anunciou o mesmo terreno duas vezes: uma oportunidade só.
    if not v_ja and exists (select 1 from public.mercado_oportunidades o2
                              join public.mercado_anuncios a2 on a2.id = o2.anuncio_id
                             where o2.do_dono and a2.regiao_id = r.regiao_id and a2.area_ref = r.area_ref
                               and a2.preco = r.preco) then
      continue;
    end if;
    v_razao := case when r.n >= 1 and r.mediana > 0 then greatest(round(r.m2 / r.mediana, 2), 0.01) end;
    v_pct := abs(round((1 - v_razao) * 100));
    v_porque := case
      when v_ja then 'O mesmo terreno já aparece em anúncio de imobiliária.'
      when r.n < 6 or v_razao is null then
        'Anunciado pelo próprio dono. Há poucos terrenos parecidos na região para dizer se o preço é bom.'
      when v_razao <= 0.90 then
        'Anunciado pelo próprio dono, e pede ' || v_pct || '% menos por m² que os ' || r.n || ' parecidos da região.'
      when v_razao <= 1.10 then
        'Anunciado pelo próprio dono, com preço na faixa dos ' || r.n || ' parecidos da região.'
      else
        'Anunciado pelo próprio dono, mas pede ' || v_pct || '% a mais por m² que os ' || r.n
        || ' parecidos da região: vale se ele aceitar rever o preço.'
    end;
    insert into public.mercado_oportunidades
      (anuncio_id, do_dono, preco, area_ref, m2, mediana_parecidos, n_parecidos, razao, situacao, descarte,
       porque, conferir, avaliado_em)
    values
      (r.id, true, r.preco, r.area_ref, r.m2, case when v_razao is not null then round(r.mediana, 2) end, r.n,
       v_razao, case when v_ja then 'descartada_ia' else 'aberta' end,
       case when v_ja then 'ja_com_imobiliaria' end, v_porque,
       case when not v_ja then
         'Perguntar primeiro se algum corretor ou imobiliária já está vendendo, e se há exclusividade. Depois, a escritura e a área real.' end,
       p_agora);
    if not v_ja then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
comment on function app.oportunidades_do_dono(timestamptz) is
  'Terreno direto com o dono (Imova, 23/12/2026): põe na lista todo terreno à venda marcado `direto_com_dono`, barato ou não, com a conta contra os parecidos e sem IA; descarta (e volta a conferir a cada rodada) o que já está com imobiliária. Chamada por app.oportunidades_rodar. Devolve quantos novos foram para a equipe.';
revoke all on function app.oportunidades_do_dono(timestamptz) from public, anon, authenticated;

create or replace function app.oportunidades_rodar(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r       record;
  v_id    uuid;
  v_chave text;
  v_n     integer := 0;
begin
  -- 1. O que saiu do ar (ou deixou de contar) antes de alguém decidir.
  update public.mercado_oportunidades o
     set situacao = 'saiu_do_ar', saiu_em = p_agora
    from public.mercado_anuncios a
   where a.id = o.anuncio_id and o.situacao in ('na_fila', 'aberta')
     and a.estado is distinct from 'ok';

  -- 2. O que ficou na fila (o freio do orçamento, uma resposta ilegível):
  -- mais uma tentativa por rodada, até três. Depois disso, erro.
  update public.mercado_oportunidades o
     set situacao = 'erro', avaliado_em = p_agora, porque = 'A IA não respondeu depois de três tentativas.'
   where o.situacao = 'na_fila' and o.tentativas >= 3 and o.enfileirado_em < p_agora - interval '20 hours';
  for r in
    select o.id, o.tentativas from public.mercado_oportunidades o
     where o.situacao = 'na_fila' and o.tentativas < 3 and o.enfileirado_em < p_agora - interval '20 hours'
     order by o.criado_em
     limit 60
  loop
    v_chave := 'avaliar_oportunidade:' || r.id || ':' || (r.tentativas + 1);
    perform app.esteira_enfileirar('ai_jobs',
      jsonb_build_object('purpose', 'avaliar_oportunidade', 'chave', v_chave, 'oportunidade_id', r.id), v_chave);
    update public.mercado_oportunidades set tentativas = tentativas + 1, enfileirado_em = p_agora where id = r.id;
    v_n := v_n + 1;
  end loop;

  -- NOVO (23/12/2026): os terrenos direto com o dono. Vêm antes dos baratos, para o
  -- anúncio do dono nunca ir à IA (a conta dele é toda do banco).
  perform app.oportunidades_do_dono(p_agora);

  -- 3. Os novos: terreno à venda, de 25% a 60% abaixo dos parecidos (6 ou mais).
  for r in
    select a.id, a.preco, a.area_ref, a.m2, p.n, p.mediana
      from public.mercado_anuncios a
      cross join lateral app.oportunidade_parecidos(a.id) p
     where a.modo = 'venda' and a.tipo = 'terreno' and a.estado = 'ok' and coalesce(a.representante, true)
       and a.m2 is not null and a.area_ref is not null and a.preco is not null
       and a.regiao_id is not null
       and not coalesce(a.nosso_imovel, false) and not coalesce(a.possivel_mesmo_imovel, false)
       and not exists (select 1 from public.mercado_oportunidades o where o.anuncio_id = a.id)
       and p.n >= 6 and p.mediana > 0
       and a.m2 between 0.40 * p.mediana and 0.75 * p.mediana
     order by a.m2 / p.mediana, a.id
     limit 120
  loop
    -- O mesmo lote anunciado de novo (mesma região, mesma área, mesmo preço):
    -- uma oportunidade só. Conferido a cada volta, porque a rodada pode trazer os dois.
    if exists (select 1 from public.mercado_oportunidades o2
                 join public.mercado_anuncios a2 on a2.id = o2.anuncio_id
                 join public.mercado_anuncios a3 on a3.id = r.id
                where a2.regiao_id = a3.regiao_id and a2.area_ref = a3.area_ref and a2.preco = a3.preco) then
      continue;
    end if;
    insert into public.mercado_oportunidades (anuncio_id, preco, area_ref, m2, mediana_parecidos, n_parecidos,
                                              razao, tentativas, enfileirado_em)
    values (r.id, r.preco, r.area_ref, r.m2, round(r.mediana, 2), r.n, round(r.m2 / r.mediana, 2), 1, p_agora)
    returning id into v_id;
    v_chave := 'avaliar_oportunidade:' || v_id || ':1';
    perform app.esteira_enfileirar('ai_jobs',
      jsonb_build_object('purpose', 'avaliar_oportunidade', 'chave', v_chave, 'oportunidade_id', v_id), v_chave);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.oportunidades_rodar(timestamptz) is
  'O relógio das Oportunidades (Imova, 01/12/2026): marca as que saíram do ar, devolve à fila as que a IA não respondeu (até três vezes), põe na lista os terrenos direto com o dono (app.oportunidades_do_dono, 23/12/2026, sem IA) e separa os terrenos novos que pedem por m² de 25% a 60% menos que os parecidos (pelo menos 6), mandando cada um à IA (ai_jobs, avaliar_oportunidade). Devolve quantos foram à fila.';
revoke all on function app.oportunidades_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A tela, a tarefa e o aviso
  -- -------------------------------------------------------------------
  execute $ddl$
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
           'task_id', o.task_id,
           -- NOVO (10/12/2026): o dono achado e onde o negócio dele está.
           'dono', (select jsonb_build_object('nome', fo.name, 'etapa', st.name,
                                              'link', '/parceiros/' || fo.id)
                      from public.deals dl
                      join public.organizations fo on fo.id = dl.organization_id
                      join public.stages st on st.id = dl.stage_id
                     where dl.id = o.deal_id and fo.deleted_at is null),
           -- NOVO (23/12/2026): anunciado pelo próprio dono, e o que há de parecido em
           -- anúncio de imobiliária (para a equipe comparar antes de falar com ele).
           'do_dono', o.do_dono,
           'na_imobiliaria', case when o.do_dono then app.oportunidade_na_imobiliaria(a.id) end)
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join public.mercado_fontes f on f.id = a.fonte
    left join public.mercado_regioes g on g.id = a.regiao_id
    left join lateral (select app.oportunidade_prova(a.id) as pv) x on true
   where o.id = p_id
$$;
revoke all on function app.oportunidade_cartao(uuid) from public, anon, authenticated;

create or replace function public.oportunidades_lista()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('abertas', '[]'::jsonb, 'em_andamento', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'abertas', coalesce((
      select jsonb_agg(x.item order by x.do_dono desc, x.conferido desc, x.razao, x.criado_em) from (
        select app.oportunidade_cartao(o.id) as item, a.verificado_em is not null as conferido,
               o.razao, o.criado_em, o.do_dono
          from public.mercado_oportunidades o
          join public.mercado_anuncios a on a.id = o.anuncio_id
         where o.situacao = 'aberta') x), '[]'::jsonb),
    'em_andamento', coalesce((
      select jsonb_agg(app.oportunidade_cartao(o.id) order by o.decidido_em desc)
        from public.mercado_oportunidades o
       where o.situacao = 'vamos_atras'), '[]'::jsonb));
end $$;
comment on function public.oportunidades_lista() is
  'Anúncios → Oportunidades (Imova, 01/12/2026): as abertas (as direto com o dono primeiro, desde 23/12/2026; depois as conferidas pelo Cientista e as mais abaixo dos parecidos) e as que alguém foi atrás. Só para gestão.';
revoke all on function public.oportunidades_lista() from public, anon;
grant execute on function public.oportunidades_lista() to authenticated;

create or replace function public.oportunidade_decidir(p_id uuid, p_acao text, p_motivo text default null,
                                                       p_nota text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o       public.mercado_oportunidades%rowtype;
  a       public.mercado_anuncios%rowtype;
  v_eu    uuid := auth.uid();
  v_nota  text := left(nullif(btrim(regexp_replace(coalesce(p_nota, ''), '\s+', ' ', 'g')), ''), 300);
  v_task  uuid;
  v_titulo text;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into o from public.mercado_oportunidades where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  select * into a from public.mercado_anuncios where id = o.anuncio_id;

  if p_acao = 'vamos_atras' then
    if o.situacao <> 'aberta' then
      return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', o.situacao,
                                'por', (select t.full_name from public.team_directory t where t.id = o.decidido_por));
    end if;
    v_titulo := left(case when o.do_dono then 'Captação: falar com o dono do terreno de '
                          else 'Captação: procurar o dono do terreno de ' end
                     || replace(to_char(round(a.area_ref), 'FM999G999G999'), ',', '.') || ' m²'
                     || coalesce(' em ' || coalesce(nullif(btrim(a.bairro), ''), (select g.nome from public.mercado_regioes g where g.id = a.regiao_id)), '')
                     || ', pedem R$ ' || replace(to_char(a.preco, 'FM999G999G999'), ',', '.')
                     || ' (o anúncio está em Anúncios → Oportunidades)', 200);
    insert into public.tasks (title, kind, due_at, assignee_id, created_by, origin, priority)
    values (v_titulo, 'follow_up'::app.task_kind, now(), v_eu, v_eu, 'system', 2)
    returning id into v_task;
    update public.mercado_oportunidades
       set situacao = 'vamos_atras', task_id = v_task, decidido_por = v_eu, decidido_em = now(), nota = coalesce(v_nota, nota)
     where id = o.id;
    return jsonb_build_object('ok', true, 'situacao', 'vamos_atras', 'task_id', v_task);

  elsif p_acao = 'nao_serve' then
    if o.situacao <> 'aberta' then
      return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', o.situacao,
                                'por', (select t.full_name from public.team_directory t where t.id = o.decidido_por));
    end if;
    if p_motivo is null or p_motivo not in ('erro_no_anuncio', 'nao_vendemos_isso', 'ja_conhecemos', 'nao_e_barato', 'outro') then
      return jsonb_build_object('ok', false, 'motivo', 'motivo_invalido');
    end if;
    update public.mercado_oportunidades
       set situacao = 'nao_serve', motivo = p_motivo, nota = v_nota, decidido_por = v_eu, decidido_em = now()
     where id = o.id;
    return jsonb_build_object('ok', true, 'situacao', 'nao_serve');

  elsif p_acao in ('captado', 'nao_deu') then
    if o.situacao <> 'vamos_atras' then
      return jsonb_build_object('ok', false, 'motivo', 'nao_esta_em_andamento', 'situacao', o.situacao);
    end if;
    -- NOVO (10/12/2026): com o dono no funil, quem fecha é o funil de Captação.
    if app.oportunidade_tem_dono(o.deal_id) then
      return jsonb_build_object('ok', false, 'motivo', 'segue_no_funil');
    end if;
    if p_acao = 'nao_deu' and p_motivo is not null
       and p_motivo not in ('dono_nao_quis', 'erro_no_anuncio', 'nao_e_barato', 'ja_conhecemos', 'outro') then
      return jsonb_build_object('ok', false, 'motivo', 'motivo_invalido');
    end if;
    update public.mercado_oportunidades
       set situacao = p_acao, motivo = case when p_acao = 'nao_deu' then p_motivo else motivo end,
           nota = coalesce(v_nota, nota), concluido_por = v_eu, concluido_em = now()
     where id = o.id;
    update public.tasks set status = 'done', completed_at = now()
     where id = o.task_id and status in ('todo', 'doing');
    return jsonb_build_object('ok', true, 'situacao', p_acao);
  end if;
  return jsonb_build_object('ok', false, 'motivo', 'acao_invalida');
end $$;
revoke all on function public.oportunidade_decidir(uuid, text, text, text) from public, anon;
grant execute on function public.oportunidade_decidir(uuid, text, text, text) to authenticated;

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
  v_do_dono  integer;
  v_corpo    text;
  v_melhor   record;
  v_n        integer := 0;
begin
  select count(*),
         count(*) filter (where coalesce((app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean, false)),
         count(*) filter (where o.do_dono)
    into v_novas, v_melhores, v_do_dono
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
         (x.pv ->> 'mediana')::numeric as mediana_perto, a.preco
    into v_melhor
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join public.mercado_regioes g on g.id = a.regiao_id
    left join lateral (select app.oportunidade_prova(a.id) as pv) x on true
   where o.situacao = 'aberta' and o.avisado_em is null
   order by o.do_dono desc, coalesce((x.pv ->> 'melhor')::boolean, false) desc,
            case when (x.pv ->> 'melhor')::boolean then (x.pv ->> 'razao')::numeric end,
            (a.verificado_em is not null) desc, o.razao, o.criado_em
   limit 1;
  -- NOVO (23/12/2026): terreno direto com o dono é a notícia; os outros vêm contados.
  if v_do_dono > 0 then
    v_corpo := left(
      case when v_do_dono = 1 then 'Terreno direto com o dono: '
           else v_do_dono || ' terrenos direto com o dono. O primeiro: ' end
      || replace(to_char(round(v_melhor.area_ref), 'FM999G999G999'), ',', '.') || ' m²'
      || coalesce(' em ' || v_melhor.onde, '')
      || ', R$ ' || replace(to_char(v_melhor.preco, 'FM999G999G999'), ',', '.') || '.'
      || case when v_novas - v_do_dono = 1 then ' E mais 1 oportunidade nova.'
              when v_novas > v_do_dono then ' E mais ' || (v_novas - v_do_dono) || ' oportunidades novas.'
              else '' end, 240);
  else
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
  end if;

  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho)
  select t.id, 'oportunidade',
         'oportunidade:' || to_char(p_agora at time zone 'America/Fortaleza', 'YYYYMMDDHH24') || ':' || t.id,
         v_corpo,
         case when v_do_dono > 0 then '/anuncios/oportunidades?aba=dono'
              when v_melhores > 0 then '/anuncios/oportunidades?aba=melhores' else '/anuncios/oportunidades' end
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
  'O aviso das Oportunidades (Imova, 01/12/2026): para cada admin ativo, um aviso no celular com quantas oportunidades novas há e a melhor delas. Desde 23/12/2026, terreno direto com o dono vem primeiro e abre a aba dele. Roda segunda e quinta às 11h; quem desligou o tipo "oportunidade" não recebe.';
revoke all on function app.oportunidades_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;
end
$imova$;
