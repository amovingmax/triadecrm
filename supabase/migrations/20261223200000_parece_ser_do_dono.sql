-- =====================================================================
-- "Parece ser do dono": o anunciante de um anúncio só (Imova, 23/12/2026) · RF-RAD
-- =====================================================================
-- Pedido do dono: "Apenas quero que o agente identifique e prospecte esses terrenos e
-- liste para a gente". Quase ninguém marca "direto com proprietário" no portal: em
-- 23/12/2026, nenhum dos cerca de 1.500 terrenos do RN. O outro sinal é a conta de quem
-- anuncia: imobiliária tem dezenas de anúncios, e o dono costuma ter um só.
--
-- O CIENTISTA (`dono-provavel.ts`) lê os terrenos do RN inteiro e marca com
-- `anunciante_unico` o que é o único anúncio da conta e não tem um igual em outra conta.
-- A OPORTUNIDADES põe na mesma aba, separado dos confirmados (`dono_provavel`), dizendo que
-- é suspeita e pedindo para conferir no anúncio. Sem IA e sem falar com ninguém.
--
-- E CORRIGE a 20261223150000: o terreno do dono fora das 18 regiões era recusado na coleta,
-- e aqui exigia região. Agora entra sem região: aparece na lista, com "não há com o que
-- comparar", e não entra em mediana nem em célula do mercado (todas são por região).
--
-- Sai da lista sozinho quando o Cientista lê o estado inteiro e não marca mais
-- (`anunciante_com_outros`) ou quando o anúncio sai do ar. O que alguém já foi atrás fica.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: apagar as linhas com `dono_provavel` ou com o descarte novo; reaplicar as
-- cinco funções de 20261223150000 (`app.oportunidades_do_dono`, `app.oportunidade_cartao`,
-- `public.oportunidades_lista`, `public.oportunidade_decidir`, `app.oportunidades_avisar`);
-- drop de `app.oportunidade_porque_do_dono`, `app.oportunidade_onde` e
-- `app.mercado_deixou_de_parecer_do_dono`; devolver a restrição do descarte e tirar a coluna `dono_provavel`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O terreno que parece ser do dono é da Imova: nada a fazer na KOMUNE.';
    return;
  end if;

  execute $ddl$
alter table public.mercado_oportunidades
  add column if not exists dono_provavel boolean not null default false;
comment on column public.mercado_oportunidades.dono_provavel is
  'Parece ser do dono (23/12/2026): o anunciante tem um anúncio só no portal e ninguém mais anuncia o terreno. É suspeita, e só existe com do_dono. Falso quando o portal confirma "direto com proprietário".';
comment on column public.mercado_oportunidades.do_dono is
  'Veio pela via do dono (23/12/2026): o portal confirma "direto com proprietário" ou, com dono_provavel, só parece. Entra sem precisar ser barato e sem passar pela IA.';
alter table public.mercado_oportunidades drop constraint if exists mercado_oportunidades_provavel_check;
alter table public.mercado_oportunidades add constraint mercado_oportunidades_provavel_check
  check (do_dono or not dono_provavel);
alter table public.mercado_oportunidades drop constraint if exists mercado_oportunidades_descarte_check;
alter table public.mercado_oportunidades add constraint mercado_oportunidades_descarte_check
  check (descarte in ('outro_municipio', 'area_inconsistente', 'gleba_ou_rural', 'sem_documento',
                      'fracao_ou_permuta', 'nao_e_terreno', 'preco_suspeito', 'nao_comparavel',
                      'ja_com_imobiliaria', 'anunciante_com_outros', 'outro'));
  $ddl$;

  -- -------------------------------------------------------------------
  -- 1. As frases e a rodada
  -- -------------------------------------------------------------------
  execute $ddl$
-- Por que está na lista: quem anuncia, e o preço contra os parecidos quando há com quem comparar.
create or replace function app.oportunidade_porque_do_dono(
  p_provavel boolean, p_repasse boolean, p_tem_regiao boolean, p_n integer, p_razao numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(
    case when p_provavel
         then 'O anunciante só tem este anúncio no portal, e ninguém mais anuncia o terreno: parece ser do dono. '
         else 'Anunciado pelo próprio dono. ' end
    || case
         when p_repasse then 'É repasse: além do preço, há parcelas a assumir.'
         when not p_tem_regiao then 'Fica fora das regiões que acompanhamos, então não há com o que comparar o preço.'
         when p_n < 6 or p_razao is null then 'Há poucos terrenos parecidos na região para dizer se o preço é bom.'
         when p_razao <= 0.90 then 'Pede ' || abs(round((1 - p_razao) * 100)) || '% menos por m² que os ' || p_n || ' parecidos da região.'
         when p_razao <= 1.10 then 'O preço está na faixa dos ' || p_n || ' parecidos da região.'
         else 'Pede ' || abs(round((1 - p_razao) * 100)) || '% a mais por m² que os ' || p_n
              || ' parecidos da região: vale se ele aceitar rever o preço.'
       end, 300)
$$;
revoke all on function app.oportunidade_porque_do_dono(boolean, boolean, boolean, integer, numeric)
  from public, anon, authenticated;

-- O lugar numa frase: o bairro ou a região; fora das regiões, com a cidade junto.
create or replace function app.oportunidade_onde(p_anuncio uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when g.id is not null then coalesce(nullif(btrim(a.bairro), ''), g.nome)
           else nullif(concat_ws(', ',
                  case when lower(btrim(a.bairro)) is distinct from lower(btrim(a.cidade)) then nullif(btrim(a.bairro), '') end,
                  nullif(btrim(a.cidade), '')), '')
         end
    from public.mercado_anuncios a
    left join public.mercado_regioes g on g.id = a.regiao_id
   where a.id = p_anuncio
$$;
revoke all on function app.oportunidade_onde(uuid) from public, anon, authenticated;

-- O Cientista viu o anúncio numa coleta que leu o estado inteiro e não o marcou: a conta tem
-- outros anúncios, ou mais alguém anuncia o terreno. Com a leitura pela metade não se sabe.
create or replace function app.mercado_deixou_de_parecer_do_dono(p_anuncio uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.mercado_anuncios a
      join public.mercado_coletas c on c.id = a.ultima_coleta_id
     where a.id = p_anuncio
       and not (a.marcas_do_coletor && array['direto_com_dono', 'anunciante_unico'])
       and c.detalhes ->> 'estado_lido_inteiro' = 'true')
$$;
revoke all on function app.mercado_deixou_de_parecer_do_dono(uuid) from public, anon, authenticated;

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
  v_n      integer := 0;
  c_dono   constant text := 'Perguntar primeiro se algum corretor ou imobiliária já está vendendo, e se há exclusividade. Depois, a escritura e a área real.';
  c_parece constant text := 'Abrir o anúncio e ver quem anuncia: o dono ou um corretor. Se for corretor, marque "Não serve".';
begin
  -- 1. O que o portal passou a confirmar: o barato que já estava na lista, ou o que só parecia.
  -- O texto só é refeito no que entrou por esta via (o da IA fica).
  update public.mercado_oportunidades o
     set do_dono = true, dono_provavel = false,
         porque = case when o.dono_provavel and o.enfileirado_em is null
                       then app.oportunidade_porque_do_dono(false, 'repasse' = any (a.marcas_do_coletor),
                                                            a.regiao_id is not null, o.n_parecidos, o.razao)
                       else o.porque end,
         conferir = case when o.dono_provavel and o.enfileirado_em is null then c_dono else o.conferir end
    from public.mercado_anuncios a
   where a.id = o.anuncio_id and (not o.do_dono or o.dono_provavel)
     and o.situacao in ('na_fila', 'aberta', 'vamos_atras')
     and 'direto_com_dono' = any (a.marcas_do_coletor);

  -- 2. O barato que já estava na lista e agora se vê que é de anunciante único.
  update public.mercado_oportunidades o
     set do_dono = true, dono_provavel = true
    from public.mercado_anuncios a
   where a.id = o.anuncio_id and not o.do_dono and o.situacao in ('na_fila', 'aberta')
     and 'anunciante_unico' = any (a.marcas_do_coletor);

  -- 3. Parecia, e não parece mais. O que entrou pelo preço continua na lista, sem o selo; o que
  -- só entrou por parecer do dono sai.
  update public.mercado_oportunidades o
     set do_dono = false, dono_provavel = false
   where o.dono_provavel and o.enfileirado_em is not null and o.situacao in ('na_fila', 'aberta')
     and app.mercado_deixou_de_parecer_do_dono(o.anuncio_id);
  update public.mercado_oportunidades o
     set situacao = 'descartada_ia', descarte = 'anunciante_com_outros', conferir = null, avaliado_em = p_agora,
         porque = 'O anunciante tem outros anúncios, ou mais alguém anuncia o terreno: não parece ser do dono.'
   where o.dono_provavel and o.enfileirado_em is null and o.situacao = 'aberta'
     and app.mercado_deixou_de_parecer_do_dono(o.anuncio_id);

  -- 4. O terreno apareceu com uma imobiliária antes de alguém ir atrás.
  update public.mercado_oportunidades o
     set situacao = 'descartada_ia', descarte = 'ja_com_imobiliaria', conferir = null, avaliado_em = p_agora,
         porque = 'O mesmo terreno já aparece em anúncio de imobiliária.'
   where o.do_dono and o.situacao in ('na_fila', 'aberta')
     and (app.oportunidade_na_imobiliaria(o.anuncio_id) ->> 'mesmo')::integer > 0;

  -- 5. Os novos: todo terreno à venda anunciado pelo dono, ou que parece ser. Os confirmados
  -- primeiro: se o mesmo terreno vier dos dois jeitos, fica o confirmado.
  for r in
    select a.id, a.preco, a.area_ref, a.m2, a.regiao_id, a.cidade, p.n, p.mediana,
           not ('direto_com_dono' = any (a.marcas_do_coletor)) as provavel,
           'repasse' = any (a.marcas_do_coletor) as repasse
      from public.mercado_anuncios a
      cross join lateral app.oportunidade_parecidos(a.id) p
     where a.marcas_do_coletor && array['direto_com_dono', 'anunciante_unico']
       and a.modo = 'venda' and a.tipo = 'terreno' and a.estado = 'ok'
       and a.m2 is not null and a.area_ref is not null and a.preco is not null
       and not coalesce(a.nosso_imovel, false) and not coalesce(a.possivel_mesmo_imovel, false)
       and not exists (select 1 from public.mercado_oportunidades o where o.anuncio_id = a.id)
     order by provavel, a.primeira_vez_visto, a.id
     limit 120
  loop
    v_ja := (app.oportunidade_na_imobiliaria(r.id) ->> 'mesmo')::integer > 0;
    -- O dono que anunciou o mesmo terreno duas vezes: uma oportunidade só. Sem região, vale a cidade.
    if not v_ja and exists (select 1 from public.mercado_oportunidades o2
                              join public.mercado_anuncios a2 on a2.id = o2.anuncio_id
                             where o2.do_dono and a2.area_ref = r.area_ref and a2.preco = r.preco
                               and (a2.regiao_id = r.regiao_id
                                    or (a2.regiao_id is null and r.regiao_id is null
                                        and a2.cidade is not distinct from r.cidade))) then
      continue;
    end if;
    -- No repasse o preço é só a entrada: não se compara.
    v_razao := case when not r.repasse and r.n >= 1 and r.mediana > 0
                    then greatest(round(r.m2 / r.mediana, 2), 0.01) end;
    insert into public.mercado_oportunidades
      (anuncio_id, do_dono, dono_provavel, preco, area_ref, m2, mediana_parecidos, n_parecidos, razao, situacao,
       descarte, porque, conferir, avaliado_em)
    values
      (r.id, true, r.provavel, r.preco, r.area_ref, r.m2,
       case when v_razao is not null then round(r.mediana, 2) end, coalesce(r.n, 0), v_razao,
       case when v_ja then 'descartada_ia' else 'aberta' end,
       case when v_ja then 'ja_com_imobiliaria' end,
       case when v_ja then 'O mesmo terreno já aparece em anúncio de imobiliária.'
            else app.oportunidade_porque_do_dono(r.provavel, r.repasse, r.regiao_id is not null,
                                                 coalesce(r.n, 0), v_razao) end,
       case when v_ja then null when r.provavel then c_parece else c_dono end,
       p_agora);
    if not v_ja then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
comment on function app.oportunidades_do_dono(timestamptz) is
  'Terreno do dono (Imova, 23/12/2026): põe na lista, sem IA, todo terreno à venda que o portal confirma ser direto com o dono e os que parecem ser (anunciante de um anúncio só, dono_provavel), do RN inteiro; reconfere a cada rodada e tira o que apareceu com imobiliária ou deixou de parecer do dono. Chamada por app.oportunidades_rodar. Devolve quantos novos foram para a equipe.';
revoke all on function app.oportunidades_do_dono(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A tela, a tarefa e o aviso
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
           -- NOVO: anunciante de um anúncio só. Parece ser o dono; quem confere é a equipe.
           'dono_provavel', o.dono_provavel,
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
      select jsonb_agg(x.item order by x.do_dono desc, x.dono_provavel, x.conferido desc, x.razao, x.criado_em) from (
        select app.oportunidade_cartao(o.id) as item, a.verificado_em is not null as conferido,
               o.razao, o.criado_em, o.do_dono, o.dono_provavel
          from public.mercado_oportunidades o
          join public.mercado_anuncios a on a.id = o.anuncio_id
         where o.situacao = 'aberta') x), '[]'::jsonb),
    'em_andamento', coalesce((
      select jsonb_agg(app.oportunidade_cartao(o.id) order by o.decidido_em desc)
        from public.mercado_oportunidades o
       where o.situacao = 'vamos_atras'), '[]'::jsonb));
end $$;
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
    v_titulo := left(case when o.dono_provavel then 'Captação: conferir se é do dono o terreno de '
                          when o.do_dono then 'Captação: falar com o dono do terreno de '
                          else 'Captação: procurar o dono do terreno de ' end
                     || replace(to_char(round(a.area_ref), 'FM999G999G999'), ',', '.') || ' m²'
                     || coalesce(' em ' || app.oportunidade_onde(a.id), '')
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
  v_parece   integer;
  v_corpo    text;
  v_melhor   record;
  v_n        integer := 0;
begin
  select count(*),
         count(*) filter (where coalesce((app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean, false)),
         count(*) filter (where o.do_dono and not o.dono_provavel),
         count(*) filter (where o.dono_provavel)
    into v_novas, v_melhores, v_do_dono, v_parece
    from public.mercado_oportunidades o
   where o.situacao = 'aberta' and o.avisado_em is null;
  if v_novas = 0 then
    return 0;
  end if;
  -- A melhor do aviso: a melhor de fato (a mais abaixo dos de mesmo tamanho), quando há; senão,
  -- como antes (a conferida pelo Cientista, a mais abaixo dos parecidos).
  select a.area_ref, app.oportunidade_onde(a.id) as onde, round(a.m2) as m2,
         round(o.mediana_parecidos) as mediana,
         coalesce((x.pv ->> 'melhor')::boolean, false) as melhor,
         (x.pv ->> 'mediana')::numeric as mediana_perto, a.preco
    into v_melhor
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join lateral (select app.oportunidade_prova(a.id) as pv) x on true
   where o.situacao = 'aberta' and o.avisado_em is null
   order by o.do_dono desc, o.dono_provavel, coalesce((x.pv ->> 'melhor')::boolean, false) desc,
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
  -- NOVO: sem nenhum confirmado, o que parece ser do dono, dito assim.
  elsif v_parece > 0 then
    v_corpo := left(
      case when v_parece = 1 then 'Terreno que parece ser do dono: '
           else v_parece || ' terrenos que parecem ser do dono. O primeiro: ' end
      || replace(to_char(round(v_melhor.area_ref), 'FM999G999G999'), ',', '.') || ' m²'
      || coalesce(' em ' || v_melhor.onde, '')
      || ', R$ ' || replace(to_char(v_melhor.preco, 'FM999G999G999'), ',', '.') || '.'
      || case when v_novas - v_parece = 1 then ' E mais 1 oportunidade nova.'
              when v_novas > v_parece then ' E mais ' || (v_novas - v_parece) || ' oportunidades novas.'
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
         case when v_do_dono + v_parece > 0 then '/anuncios/oportunidades?aba=dono'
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
revoke all on function app.oportunidades_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;
end
$imova$;
