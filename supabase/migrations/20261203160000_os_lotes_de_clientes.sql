-- Lotes de clientes — Imova, 03/12/2026 (proposta C, escolhida pelo dono)
--
-- "Os lotes serão grupos de pessoas que terão uma característica ou mais de uma
-- característica iguais. Por exemplo, lotes de clientes com tal temperatura, em
-- tal terreno/imóvel, tal metragem ou a partir de tal metragem." Protótipo:
-- https://claude.ai/artifact/1Cdx1iAr58oPuBu3LFyJ45 (proposta C, "Passo a passo").
--
-- O lote guarda as CARACTERÍSTICAS, não a lista: quem entra é recalculado a cada
-- leitura (cliente novo que combina entra; quem deixa de combinar sai). Quem a
-- equipe tira à mão fica em `tirados` e não volta sozinho.
--
-- Esta migração cria a tabela, as três portas de escrita e a leitura dos clientes
-- com as características que o lote compara. A comparação em si mora no site
-- (`components/lotes-de-clientes/regras.ts`), porque é a mesma conta da tela de
-- montar, que mostra o número mudando enquanto a pessoa marca.
--
-- Na KOMUNE a tabela nasce vazia e o módulo fica desligado (`lotesDeClientes`);
-- `clientes_para_lotes` não devolve ninguém lá (o Funil de clientes não roda).
--
-- COMO DESFAZER: drop function public.clientes_para_lotes(),
-- public.lote_de_clientes_salvar(uuid, text, jsonb, uuid[]),
-- public.lote_de_clientes_excluir(uuid); drop table public.lotes_de_clientes.

-- =====================================================================
-- 1. A tabela
-- =====================================================================
create table if not exists public.lotes_de_clientes (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null check (char_length(btrim(nome)) between 1 and 80),
  -- [{campo, valores?, modo?, de?, ate?, dias?}] — ver `app.lote_criterios_validos`.
  criterios     jsonb not null default '[]'::jsonb check (jsonb_typeof(criterios) = 'array'),
  -- Conversas tiradas à mão (`conversations.id`). Sem FK: a conversa apagada some sozinha da conta.
  tirados       uuid[] not null default '{}' check (cardinality(tirados) <= 2000),
  criado_por    uuid references public.profiles (id) on delete set null default auth.uid(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.profiles (id) on delete set null,
  excluido_em   timestamptz,
  excluido_por  uuid references public.profiles (id) on delete set null
);
comment on table public.lotes_de_clientes is
  'Lotes de clientes da Imova (03/12/2026): um nome e as características que quem entra tem de ter. Guarda o filtro, não a lista; tirados = conversas tiradas à mão, que não voltam sozinhas. Escrita só por lote_de_clientes_salvar e lote_de_clientes_excluir.';

alter table public.lotes_de_clientes enable row level security;
drop policy if exists lotes_de_clientes_select on public.lotes_de_clientes;
create policy lotes_de_clientes_select on public.lotes_de_clientes
  for select to authenticated using ((select app.is_manager()) and excluido_em is null);
revoke all on public.lotes_de_clientes from anon, authenticated;
grant select on public.lotes_de_clientes to authenticated;

drop trigger if exists audit_lotes_de_clientes on public.lotes_de_clientes;
create trigger audit_lotes_de_clientes after insert or update or delete on public.lotes_de_clientes
  for each row execute function app.audit();

-- =====================================================================
-- 2. As características aceitas
-- =====================================================================
-- Listas: temp, imovel, tipo, regiao, etapa, origem, fin, resp (valores: texto).
-- Faixas: m2, preco (modo min|max|exato|entre, de, ate). Última conversa: ultima
-- (modo dentro|mais, dias). Cada característica aparece uma vez só.
create or replace function app.lote_criterios_validos(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) <= 11
     and length(p::text) <= 8000
     and (select count(distinct k ->> 'campo') = count(*) from jsonb_array_elements(p) k)
     and not exists (
       select 1 from jsonb_array_elements(p) k
        where jsonb_typeof(k) <> 'object'
           or not (
             (k ->> 'campo' in ('temp', 'imovel', 'tipo', 'regiao', 'etapa', 'origem', 'fin', 'resp')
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

-- =====================================================================
-- 3. Salvar e excluir
-- =====================================================================
create or replace function public.lote_de_clientes_salvar(
  p_id uuid, p_nome text, p_criterios jsonb, p_tirados uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu   uuid := auth.uid();
  v_nome text := btrim(coalesce(p_nome, ''));
  v_id   uuid;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if char_length(v_nome) not between 1 and 80 then
    return jsonb_build_object('ok', false, 'motivo', 'nome_invalido');
  end if;
  if p_criterios is null or not app.lote_criterios_validos(p_criterios) then
    return jsonb_build_object('ok', false, 'motivo', 'criterios_invalidos');
  end if;
  if cardinality(coalesce(p_tirados, '{}')) > 2000 then
    return jsonb_build_object('ok', false, 'motivo', 'tirados_demais');
  end if;

  if p_id is null then
    insert into public.lotes_de_clientes (nome, criterios, tirados, criado_por, atualizado_por)
    values (v_nome, p_criterios, coalesce(p_tirados, '{}'), v_eu, v_eu)
    returning id into v_id;
  else
    update public.lotes_de_clientes
       set nome = v_nome, criterios = p_criterios, tirados = coalesce(p_tirados, '{}'),
           atualizado_em = now(), atualizado_por = v_eu
     where id = p_id and excluido_em is null
    returning id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'motivo', 'lote_inexistente');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.lote_de_clientes_excluir(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu uuid := auth.uid();
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update public.lotes_de_clientes
     set excluido_em = now(), excluido_por = v_eu
   where id = p_id and excluido_em is null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'lote_inexistente');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
-- 4. Os clientes, com as características que o lote compara
-- =====================================================================
-- Cliente = conversa de WhatsApp com temperatura no Funil de clientes (fora
-- "fora": proprietário ou quem deixou de ser cliente). O imóvel principal é o de
-- interesse mais forte e mais recente. Tipo, região, metragem, preço e o que
-- quer vêm do imóvel; sem imóvel, do que a IA leu da conversa.
create or replace function app.lote_tipo_do_texto(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when t is null then null
    when t ~* 'terreno|lote' then 'terreno'
    when t ~* 'cobertura' then 'cobertura'
    when t ~* 'apart|flat' then 'apartamento'
    when t ~* 'casa' then 'casa'
    when t ~* 'sala' then 'sala_comercial'
    when t ~* 'loja|ponto' then 'loja'
    when t ~* 'galp' then 'galpao'
    else null
  end
$$;

create or replace function app.lote_finalidade_do_texto(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when t is null then null
    when t ~* 'alug|tempor|loca' then 'alugar'
    when t ~* 'compr|venda|invest|adquir' then 'comprar'
    else null
  end
$$;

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

  with base as (
    select c.id, c.organization_id, c.peer_phone_e164, c.peer_nome, c.deal_id, c.assignee_id,
           c.last_inbound_at, c.last_outbound_at, c.bloqueada_em, f.temperatura
      from public.conversations c
      join public.funil_clientes f on f.conversation_id = c.id
     where f.temperatura in ('quente', 'morno', 'frio')
       and c.channel = 'whatsapp'::app.channel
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
           'nome', coalesce(nullif(btrim(l.org_nome), ''), nullif(btrim(l.peer_nome), ''),
                            l.tel_legivel),
           -- O SDR vê o começo e os 4 últimos números, como no resto do CRM.
           'telefone', case when v_tel_inteiro or length(l.tel_legivel) < 10 then l.tel_legivel
                            else left(l.tel_legivel, 5)
                                 || regexp_replace(substr(l.tel_legivel, 6, length(l.tel_legivel) - 9), '\d', '•', 'g')
                                 || right(l.tel_legivel, 4) end,
           'temperatura', l.temperatura,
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
  'Os clientes da Imova com as características que um lote compara (temperatura, imóvel, tipo, região, metragem, preço, etapa, origem, quem atende, o que quer, última conversa). O SDR recebe o telefone mascarado. Lotes de clientes, 03/12/2026.';

revoke all on function public.lote_de_clientes_salvar(uuid, text, jsonb, uuid[]) from public, anon;
revoke all on function public.lote_de_clientes_excluir(uuid) from public, anon;
revoke all on function public.clientes_para_lotes() from public, anon;
grant execute on function public.lote_de_clientes_salvar(uuid, text, jsonb, uuid[]) to authenticated;
grant execute on function public.lote_de_clientes_excluir(uuid) to authenticated;
grant execute on function public.clientes_para_lotes() to authenticated;
