-- =====================================================================
-- O lote da Prospecção (Imova, 09/12/2026) — passo 6 das funções dos agentes
-- =====================================================================
-- Decisão 8 da entrevista de 04/12 e a ficha aprovada da Prospecção: "Deixo
-- pronto, na aba Lotes, o lote com esses clientes" e "Não mando mensagem nem
-- ligo para ninguém: o lote só sai quando a equipe manda".
--
--   1. Quando a Prospecção indica alguém para um anúncio que está no ar
--      ("Quem na base combina", `anuncio_publico_combina`), ela cria na aba
--      Lotes o lote daquele anúncio (`lotes_de_clientes.feito_por =
--      'prospeccao'`, `anuncio_id`). Também quando um rascunho com indicados
--      vai ao ar. Um lote por anúncio.
--   2. O lote guarda uma característica nova, `publico` ("indicados pela
--      Prospecção para TE0007"): quem ela indica entra sozinho; quem ela deixa
--      de indicar, ou a equipe marca "Não combina" na ficha do anúncio, sai.
--      Quem a equipe tira do lote não volta, como nos outros lotes.
--   3. Os Parceiros que ela indica entram no lote e podem receber a mensagem
--      (até aqui os Lotes só tinham clientes com temperatura do Funil).
--   4. Lote excluído pela equipe não volta: a Prospecção não monta de novo o
--      lote do mesmo anúncio.
--
-- Nada sai sozinho: a mensagem ao lote continua sendo da equipe
-- (`lote_de_clientes_mandar`). A IA que atende não muda; o worker não muda.
--
-- As colunas e a característica valem nos dois bancos (a tabela de lotes
-- existe nos dois); a FK para os anúncios e o resto, só na Imova (os anúncios
-- e a Prospecção não existem na KOMUNE).
--
-- Revisão de 09/12 (antes de publicar): só entra sem temperatura quem é
-- Parceiro; o Parceiro sem temperatura só entra no lote da Prospecção (não nos
-- lotes da equipe); só conta indicação de anúncio no ar; {imóvel} no lote da
-- Prospecção é o anúncio do lote; o anúncio que volta da lixeira ganha o lote;
-- o SDR não vê o telefone inteiro no lugar do nome.
--
-- COMO DESFAZER: drop trigger anuncio_publico_combina_lote on
-- public.anuncio_publico_combina; drop trigger anuncios_lote_da_prospeccao on
-- public.anuncios; drop function app.prospeccao_lote_do_gatilho(),
-- app.prospeccao_lote_do_anuncio_no_ar(), app.prospeccao_lote_garantir(uuid);
-- update lotes_de_clientes set excluido_em = now() where feito_por =
-- 'prospeccao'; reaplicar `app.lote_criterios_validos` e
-- `public.clientes_para_lotes` de 20261203160000 e
-- `public.lote_de_clientes_mandar` de 20261203170000. As colunas podem ficar.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Quem montou o lote e de que anúncio (nos dois bancos)
-- ---------------------------------------------------------------------
alter table public.lotes_de_clientes
  add column if not exists feito_por text check (feito_por in ('prospeccao')),
  -- A FK para `anuncios` fica no bloco da Imova: a tabela de anúncios não existe na KOMUNE.
  add column if not exists anuncio_id uuid;
comment on column public.lotes_de_clientes.feito_por is
  'Quem montou o lote quando não foi a equipe: prospeccao = a Prospecção, com os indicados de um anúncio (09/12/2026).';
comment on column public.lotes_de_clientes.anuncio_id is
  'O anúncio do lote da Prospecção. Um lote por anúncio, mesmo excluído (não volta).';
create unique index if not exists lotes_de_clientes_um_por_anuncio
  on public.lotes_de_clientes (anuncio_id) where feito_por = 'prospeccao';

-- ---------------------------------------------------------------------
-- 2. A característica nova: indicados pela Prospecção (nos dois bancos)
-- ---------------------------------------------------------------------
create or replace function app.lote_criterios_validos(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) <= 12
     and length(p::text) <= 8000
     and (select count(distinct k ->> 'campo') = count(*) from jsonb_array_elements(p) k)
     and not exists (
       select 1 from jsonb_array_elements(p) k
        where jsonb_typeof(k) <> 'object'
           or not (
             (k ->> 'campo' in ('temp', 'imovel', 'tipo', 'regiao', 'etapa', 'origem', 'fin', 'resp', 'publico')
              and jsonb_typeof(k -> 'valores') = 'array'
              and jsonb_array_length(k -> 'valores') between 1 and 60)
             or (k ->> 'campo' in ('m2', 'preco')
              and k ->> 'modo' in ('min', 'max', 'exato', 'entre')
              and coalesce(jsonb_typeof(k -> 'de'), 'null') in ('number', 'null')
              and coalesce(jsonb_typeof(k -> 'ate'), 'null') in ('number', 'null')
              and (k -> 'de' is not null and jsonb_typeof(k -> 'de') = 'number'
                   or k -> 'ate' is not null and jsonb_typeof(k -> 'ate') = 'number'))
             or (k ->> 'campo' = 'ultima'
              and k ->> 'modo' in ('dentro', 'mais')
              and jsonb_typeof(k -> 'dias') = 'number'
              and (k ->> 'dias')::numeric between 1 and 365)
           )
     )
$$;

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O lote da Prospecção é da Imova: só as colunas mudam no banco da KOMUNE.';
    return;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'lotes_de_clientes_anuncio_id_fkey') then
    alter table public.lotes_de_clientes
      add constraint lotes_de_clientes_anuncio_id_fkey
      foreign key (anuncio_id) references public.anuncios (id) on delete set null;
  end if;

  -- -------------------------------------------------------------------
  -- 3. A Prospecção monta o lote do anúncio
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.prospeccao_lote_garantir(p_anuncio uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a    record;
  v_nome text;
  v_id uuid;
begin
  select an.id, an.codigo, an.titulo into a
    from public.anuncios an
   where an.id = p_anuncio and an.excluido_em is null and an.situacao = 'no_ar';
  if not found then
    return null;
  end if;
  if not exists (select 1 from public.anuncio_publico_combina k
                  where k.anuncio_id = p_anuncio and k.situacao = 'aberta') then
    return null;
  end if;
  v_nome := a.codigo || coalesce(' · ' || nullif(btrim(a.titulo), ''), '');
  if char_length(v_nome) > 80 then
    v_nome := left(v_nome, 77) || '...';
  end if;
  insert into public.lotes_de_clientes (nome, criterios, feito_por, anuncio_id, criado_por, atualizado_por)
  values (v_nome, jsonb_build_array(jsonb_build_object('campo', 'publico', 'valores', jsonb_build_array(a.codigo))),
          'prospeccao', p_anuncio, null, null)
  on conflict (anuncio_id) where feito_por = 'prospeccao' do nothing
  returning id into v_id;
  return v_id;
end $$;
comment on function app.prospeccao_lote_garantir(uuid) is
  'A Prospecção deixa pronto na aba Lotes o lote de um anúncio no ar que tem indicados (09/12/2026). Um por anúncio; o excluído pela equipe não volta. Devolve o id quando cria.';
revoke all on function app.prospeccao_lote_garantir(uuid) from public, anon, authenticated;

create or replace function app.prospeccao_lote_do_gatilho()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.prospeccao_lote_garantir(new.anuncio_id);
  return null;
end $$;
revoke all on function app.prospeccao_lote_do_gatilho() from public, anon, authenticated;

drop trigger if exists anuncio_publico_combina_lote on public.anuncio_publico_combina;
create trigger anuncio_publico_combina_lote
  after insert or update of situacao on public.anuncio_publico_combina
  for each row when (new.situacao = 'aberta')
  execute function app.prospeccao_lote_do_gatilho();

create or replace function app.prospeccao_lote_do_anuncio_no_ar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.prospeccao_lote_garantir(new.id);
  return null;
end $$;
revoke all on function app.prospeccao_lote_do_anuncio_no_ar() from public, anon, authenticated;

-- Vai ao ar, ou volta da lixeira já no ar.
drop trigger if exists anuncios_lote_da_prospeccao on public.anuncios;
create trigger anuncios_lote_da_prospeccao
  after update of situacao, excluido_em on public.anuncios
  for each row when (new.situacao = 'no_ar' and new.excluido_em is null
                     and (old.situacao is distinct from 'no_ar' or old.excluido_em is not null))
  execute function app.prospeccao_lote_do_anuncio_no_ar();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. Os clientes dos lotes, com os indicados pela Prospecção
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.clientes_para_lotes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tel_inteiro boolean := app.admin_ou_gestor();
  v_lista jsonb;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;

  -- Desde 09/12 entram também os Parceiros que a Prospecção indicou para um
  -- anúncio no ar (o Funil não lê Parceiro, então eles não têm temperatura).
  -- Na tela, quem não tem temperatura só entra no lote da Prospecção.
  with indicados as (
    select k.conversation_id,
           array_agg(a.codigo order by a.codigo) as codigos,
           jsonb_object_agg(a.codigo, k.porque) as porques
      from public.anuncio_publico_combina k
      join public.anuncios a on a.id = k.anuncio_id and a.excluido_em is null and a.situacao = 'no_ar'
     where k.situacao = 'aberta'
     group by k.conversation_id
  ),
  base as (
    select c.id, c.organization_id, c.peer_phone_e164, c.peer_nome, c.deal_id, c.assignee_id,
           c.last_inbound_at, c.last_outbound_at, c.bloqueada_em,
           case when f.temperatura in ('quente', 'morno', 'frio') then f.temperatura end as temperatura,
           ind.codigos as indicado_para, ind.porques as indicado_porque
      from public.conversations c
      left join public.funil_clientes f on f.conversation_id = c.id
      left join indicados ind on ind.conversation_id = c.id
     where c.channel = 'whatsapp'::app.channel
       and (f.temperatura in ('quente', 'morno', 'frio')
            or (f.conversation_id is null and ind.conversation_id is not null
                and exists (select 1 from public.consultoria k where k.organization_id = c.organization_id)))
  ),
  interesse as (
    select i.conversation_id,
           array_agg(i.codigo order by case i.nivel when 'muito' then 0 when 'interessado' then 1 else 2 end,
                                       i.atualizado_em desc) as codigos
      from public.interesse_no_imovel i
     where i.conversation_id in (select id from base)
     group by i.conversation_id
  ),
  linhas as (
    select b.*, app.telefone_legivel(b.peer_phone_e164) as tel_legivel, o.name as org_nome, coalesce(o.do_not_contact, false) as nao_contatar,
           i.codigos,
           a.codigo as a_codigo, a.titulo as a_titulo, a.tipo as a_tipo, a.negocio as a_negocio,
           a.area_total as a_area, coalesce(a.preco_venda, a.preco_aluguel) as a_preco,
           a.bairro as a_bairro, a.cidade as a_cidade,
           (select f.caminho from public.anuncio_fotos f
             where f.anuncio_id = a.id order by f.posicao, f.criada_em limit 1) as a_capa,
           fc.dados_extraidos as dados, cl.perfil
      from base b
      left join public.organizations o on o.id = b.organization_id
      left join interesse i on i.conversation_id = b.id
      left join public.anuncios a on a.codigo = i.codigos[1] and a.excluido_em is null
      left join public.ficha_da_conversa fc on fc.conversation_id = b.id
      left join public.ia_conselho_do_lead cl on cl.conversation_id = b.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id,
           'organizacao', l.organization_id,
           -- Sem nome, o telefone, mascarado para o SDR como no campo abaixo.
           'nome', coalesce(nullif(btrim(l.org_nome), ''), nullif(btrim(l.peer_nome), ''),
                            case when v_tel_inteiro or length(l.tel_legivel) < 10 then l.tel_legivel
                                 else left(l.tel_legivel, 5)
                                      || regexp_replace(substr(l.tel_legivel, 6, length(l.tel_legivel) - 9), '\d', '•', 'g')
                                      || right(l.tel_legivel, 4) end),
           -- O SDR vê o começo e os 4 últimos números, como no resto do CRM.
           'telefone', case when v_tel_inteiro or length(l.tel_legivel) < 10 then l.tel_legivel
                            else left(l.tel_legivel, 5)
                                 || regexp_replace(substr(l.tel_legivel, 6, length(l.tel_legivel) - 9), '\d', '•', 'g')
                                 || right(l.tel_legivel, 4) end,
           'temperatura', l.temperatura,
           'parceiro', exists (select 1 from public.consultoria k where k.organization_id = l.organization_id),
           'indicado_para', coalesce(to_jsonb(l.indicado_para), '[]'::jsonb),
           'indicado_porque', coalesce(l.indicado_porque, '{}'::jsonb),
           'imoveis', coalesce(to_jsonb(l.codigos), '[]'::jsonb),
           'imovel', l.codigos[1],
           'imovel_titulo', l.a_titulo,
           'imovel_capa', l.a_capa,
           'tipo', coalesce(l.a_tipo,
                            app.lote_tipo_do_texto(l.dados -> 'tipo_imovel' ->> 'valor'),
                            app.lote_tipo_do_texto(l.perfil -> 'tipos' ->> 0)),
           'regiao', coalesce(l.a_bairro, l.perfil -> 'bairros' ->> 0),
           'cidade', l.a_cidade,
           'metragem', l.a_area,
           'preco', coalesce(case when jsonb_typeof(l.dados -> 'valor_maximo' -> 'valor') = 'number'
                                  then (l.dados -> 'valor_maximo' ->> 'valor')::numeric end,
                             l.a_preco),
           'preco_do_cliente', jsonb_typeof(l.dados -> 'valor_maximo' -> 'valor') = 'number',
           'finalidade', coalesce(app.lote_finalidade_do_texto(l.dados -> 'finalidade' ->> 'valor'),
                                  app.lote_finalidade_do_texto(l.perfil ->> 'finalidade'),
                                  case l.a_negocio when 'aluguel' then 'alugar'
                                                   when 'venda' then 'comprar' end),
           'etapa', (select s.name
                       from public.deals d join public.stages s on s.id = d.stage_id
                      where (d.id = l.deal_id
                             or (l.deal_id is null and d.organization_id = l.organization_id
                                 and d.pipeline_id = (select p.id from public.pipelines p
                                                       where p.slug = 'produtor')))
                      order by (d.id = l.deal_id) desc, d.updated_at desc
                      limit 1),
           'origem', (select case ch.canal
                               when 'anuncios' then
                                 case coalesce(ch.subcanal_marcado, ch.subcanal_automatico)
                                   when 'portal_olx' then 'OLX'
                                   when 'portal_zap' then 'ZAP'
                                   when 'portal_vivareal' then 'Viva Real'
                                   when 'meta_anuncio' then 'Instagram e Facebook'
                                   else 'Outro anúncio' end
                               when 'placa' then 'Placa'
                               when 'redes_sociais' then 'Redes sociais'
                               when 'outros' then 'Outros'
                               else null end
                        from public.chegadas ch
                       where ch.conversation_id = l.id
                       order by ch.inicio_em desc
                       limit 1),
           'ia_atende', app.ia_atende(l.id),
           'responsavel', l.assignee_id,
           'responsavel_nome', (select p.full_name from public.profiles p where p.id = l.assignee_id),
           'ultima_do_cliente', l.last_inbound_at,
           'ultima_nossa', l.last_outbound_at,
           'nao_contatar', l.nao_contatar or l.bloqueada_em is not null
         ) order by l.last_inbound_at desc nulls last), '[]'::jsonb)
    into v_lista
    from linhas l;

  return jsonb_build_object('ok', true, 'clientes', v_lista);
end $$;
comment on function public.clientes_para_lotes() is
  'Os clientes da Imova com as características que um lote compara (temperatura, imóvel, tipo, região, metragem, preço, etapa, origem, quem atende, o que quer, última conversa) e os anúncios para os quais a Prospecção os indicou, com o porquê. Entram também os Parceiros indicados (sem temperatura). O SDR recebe o telefone mascarado. Lotes de clientes, 03/12/2026; indicados, 09/12/2026.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A mensagem ao lote aceita o Parceiro indicado
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.lote_de_clientes_mandar(
  p_lote uuid, p_conversas uuid[], p_texto text, p_modelo_id int default null, p_depois text default 'ia'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu     uuid := auth.uid();
  l        public.lotes_de_clientes%rowtype;
  t        public.message_templates%rowtype;
  v_texto  text := btrim(coalesce(p_texto, ''));
  v_id     uuid;
  v_conv   uuid;
  c        record;
  v_jeito  text;
  v_pos    int := 0;
  v_txt    int := 0;
  v_mod    int := 0;
  v_fora   int := 0;
  -- No lote da Prospecção, {imóvel} é o anúncio do lote (09/12/2026).
  v_texto_item text;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into l from public.lotes_de_clientes where id = p_lote and excluido_em is null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'lote_inexistente');
  end if;
  if char_length(v_texto) not between 1 and 1000 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_invalido');
  end if;
  if coalesce(p_depois, '') not in ('ia', 'equipe') then
    return jsonb_build_object('ok', false, 'motivo', 'depois_invalido');
  end if;
  if coalesce(cardinality(p_conversas), 0) = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'ninguem_recebe');
  end if;
  if cardinality(p_conversas) > 2000 then
    return jsonb_build_object('ok', false, 'motivo', 'lote_grande_demais');
  end if;
  -- Uma mensagem ao lote por vez: duas na fila mandariam duas ao mesmo cliente.
  if exists (select 1 from public.lotes_de_clientes_envios e
              where e.lote_id = p_lote and e.status in ('enviando', 'pausado')) then
    return jsonb_build_object('ok', false, 'motivo', 'envio_em_andamento');
  end if;

  if p_modelo_id is not null then
    select * into t from public.message_templates
     where id = p_modelo_id and is_active and channel = 'whatsapp'::app.channel;
    if not found or t.template_code like 'GEN-SYS-%' or t.template_code like 'IMV-LEAD-%' then
      return jsonb_build_object('ok', false, 'motivo', 'modelo_inexistente');
    end if;
    if not coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false) then
      return jsonb_build_object('ok', false, 'motivo', 'modelo_nao_aprovado_na_meta');
    end if;
    -- O modelo sai igual para todos: só aceita o cumprimento e quem assina.
    if exists (select 1 from unnest(coalesce(app.modelo_variaveis(t.body), '{}'::text[])) v
                where v not in ('saudacao', 'atendente')) then
      return jsonb_build_object('ok', false, 'motivo', 'modelo_com_variavel');
    end if;
  end if;

  v_texto_item := v_texto;
  if l.feito_por = 'prospeccao' then
    -- As barras do título são escapadas: na troca, \1 e \& são especiais.
    select regexp_replace(v_texto, '\{im[oó]vel\}',
                          replace(coalesce(nullif(btrim(a.titulo), ''), a.codigo), '\', '\\'), 'gi')
      into v_texto_item
      from public.anuncios a where a.id = l.anuncio_id;
    v_texto_item := coalesce(v_texto_item, v_texto);
  end if;

  insert into public.lotes_de_clientes_envios (lote_id, texto, modelo_id, depois, criado_por)
  values (p_lote, v_texto, p_modelo_id, p_depois, v_eu)
  returning id into v_id;

  foreach v_conv in array p_conversas loop
    continue when v_conv = any (l.tirados);
    select cv.id, cv.organization_id, cv.contact_id, cv.peer_phone_e164, cv.bloqueada_em,
           cv.last_inbound_at, coalesce(o.do_not_contact, false) as nao_contatar
      into c
      from public.conversations cv
      left join public.funil_clientes f on f.conversation_id = cv.id
      left join public.organizations o on o.id = cv.organization_id
     where cv.id = v_conv and cv.channel = 'whatsapp'::app.channel
       and (f.temperatura in ('quente', 'morno', 'frio')
            -- O Parceiro que a Prospecção indicou (09/12/2026), sem temperatura: só no
            -- lote de um anúncio no ar para o qual ele está indicado.
            or (f.conversation_id is null
                and exists (select 1 from public.consultoria pc where pc.organization_id = cv.organization_id)
                and exists (select 1 from public.anuncio_publico_combina k
                              join public.anuncios a on a.id = k.anuncio_id
                             where k.conversation_id = cv.id and k.situacao = 'aberta'
                               and a.excluido_em is null and a.situacao = 'no_ar'
                               and a.codigo in (select jsonb_array_elements_text(x -> 'valores')
                                                  from jsonb_array_elements(l.criterios) x
                                                 where x ->> 'campo' = 'publico'))));
    continue when not found;
    continue when exists (select 1 from public.lotes_de_clientes_envios_itens x
                           where x.envio_id = v_id and x.conversation_id = v_conv);

    -- Pediu para não receber, ou recebeu nossa mensagem e não respondeu em 72 h.
    if c.nao_contatar or c.bloqueada_em is not null
       or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null
       or app.lote_cortesia(v_conv) then
      v_fora := v_fora + 1;
      continue;
    end if;

    if app.janela_de_24h_aberta(v_conv, now()) then
      v_jeito := 'texto';
    elsif p_modelo_id is not null then
      v_jeito := 'modelo';
    else
      v_fora := v_fora + 1;   -- "Só os de graça": quem está fora das 24 h fica de fora.
      continue;
    end if;

    insert into public.lotes_de_clientes_envios_itens
      (envio_id, conversation_id, posicao, jeito, texto, ia_continua)
    values (v_id, v_conv,
            -- Quem está dentro das 24 h vai primeiro: a janela dele pode fechar.
            v_pos + case when v_jeito = 'texto' then 0 else 100000 end,
            v_jeito, left(app.lote_texto_para(v_texto_item, v_conv), 1200),
            p_depois = 'ia' and app.ia_atende(v_conv));
    v_pos := v_pos + 1;
    if v_jeito = 'texto' then v_txt := v_txt + 1; else v_mod := v_mod + 1; end if;
  end loop;

  if v_txt + v_mod = 0 then
    delete from public.lotes_de_clientes_envios where id = v_id;
    return jsonb_build_object('ok', false, 'motivo', 'ninguem_recebe', 'fora', v_fora);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'texto', v_txt, 'modelo', v_mod, 'fora', v_fora);
end $$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. Os lotes dos anúncios que já têm indicados
  -- -------------------------------------------------------------------
  perform app.prospeccao_lote_garantir(an.id)
     from public.anuncios an
    where an.situacao = 'no_ar' and an.excluido_em is null
      and exists (select 1 from public.anuncio_publico_combina k
                   where k.anuncio_id = an.id and k.situacao = 'aberta');
end $imova$;
