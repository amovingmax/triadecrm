-- =====================================================================
-- Captação de verdade (Imova, 10/12/2026)
-- =====================================================================
-- Item 5 da varredura de 09/12/2026 ("pode montar", 09/12). O funil de Captação
-- estava cheio de quem não é dono: 10 dos 11 cartões abertos eram inquilinos do
-- Brisa Mall e colaboradores, que entraram sozinhos porque o funil anda com o
-- WhatsApp (20260915130000) e eles conversam com a Imova sobre boleto e aluguel.
-- E as oportunidades de captação (20261201230000) paravam no "Vamos atrás": o dono
-- achado não virava ficha nem cartão, e "Captado" não deixava nada pronto.
--
-- TRÊS PARTES:
--
--   1. O FUNIL DE CAPTAÇÃO SÓ COM DONO.
--      * `app.wa_avancar_negocio` não leva para a frente, no funil de Captação
--        (fornecedor), a ficha marcada como Inquilino ou Colaborador
--        (`consultoria.tipo`). Quem é Proprietário ou não tem etiqueta segue como antes.
--      * Marcar alguém como Inquilino ou Colaborador devolve o negócio aberto de
--        Captação que esteja em Contatado ou Respondeu (as etapas que o WhatsApp
--        preenche sozinho) para a etapa de entrada, Prospectado, que não é coluna
--        do quadro desde 07/10/2026. O que uma pessoa pôs mais adiante fica.
--      * Uma vez, agora: os cartões de hoje nessa situação voltam para Prospectado,
--        com o motivo no histórico. A ficha, a conversa, a etiqueta e a próxima
--        ação continuam iguais: só sai do quadro.
--
--   2. "ACHEI O DONO" NA OPORTUNIDADE (`public.oportunidade_achei_o_dono`).
--      Depois do "Vamos atrás", quem achou o dono informa o nome e o WhatsApp:
--        * o número precisa do DDD e passa pela mesma regra do cadastro rápido
--          (normaliza, recusa número suprimido, reaproveita a ficha que já tem esse
--          número);
--        * ficha nova nasce como Proprietário (consultoria 'proprietario'),
--          categoria Terreno, origem nova "Oportunidade de captação"; a ficha que já
--          existia fica com o perfil que tem (um Cliente continua Cliente);
--        * recusa a ficha de Inquilino ou Colaborador (a etiqueta muda antes, na
--          ficha), a que pediu para não receber contato (nunca reabre o opt-out) e a
--          de quem já teve um imóvel captado (o negócio ganho não reabre);
--        * o negócio de Captação fica em Contatado (o que já está mais adiante fica;
--          perdido, pausado ou em nutrição volta a andar em Contatado);
--        * a tarefa "procurar o dono" é concluída e a ficha ganha uma anotação com o
--          terreno e o link do anúncio de origem, para a equipe consultar.
--
--   3. O FIM COM RESULTADO (gatilho em `deals`).
--      Quando o negócio ligado a uma oportunidade chega a "Imóvel captado"
--      (etapa ganha), a oportunidade fecha como captada e nasce um RASCUNHO de
--      anúncio do terreno (código TE seguinte, área, preço pedido no portal,
--      bairro, cidade, dono), para a equipe completar e publicar. As fotos e o
--      texto do anúncio de outra imobiliária NÃO são copiados: só o link fica na
--      ficha. Quando o negócio é perdido, a oportunidade fecha como "Não deu
--      (o dono não quis)"; se o negócio reabrir e ganhar, ela vira captada. Se o
--      rascunho não puder ser criado, o cartão chega a "Imóvel captado" do mesmo
--      jeito e a ficha ganha um aviso. Com o dono no funil, "Captado" e "Não deu" da
--      tela de Oportunidades passam a ser do funil (excluída a ficha do dono, voltam
--      para a tela).
--
-- Nada vai ao cliente; nenhuma IA é chamada.
--
-- COMO DESFAZER:
--   * reaplicar `app.wa_avancar_negocio` da 20260915130000 e
--     `public.oportunidade_decidir` da 20261201230000 e `app.oportunidade_cartao`
--     da 20261201233000;
--   * drop trigger consultoria_sai_da_captacao on public.consultoria;
--     drop trigger zz_deals_fecha_a_oportunidade on public.deals;
--     drop function app.consultoria_sai_da_captacao(), app.deals_fecha_a_oportunidade(),
--       public.oportunidade_achei_o_dono(uuid, text, text, text),
--       app.parceiro_fora_da_captacao(uuid);
--   * os cartões devolvidos: o histórico guarda de onde saíram (reason
--     'Captação de verdade: ...'); voltar com update em deals se for preciso;
--   * alter table public.mercado_oportunidades drop column deal_id,
--     drop column organization_id, drop column anuncio_crm_id;
--   * a origem 'oportunidade_captacao' pode ficar (é catálogo).
-- Na KOMUNE não faz nada.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Captação de verdade é da Imova: nada a fazer na KOMUNE';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O funil de Captação só com dono
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.parceiro_fora_da_captacao(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.consultoria k
                  where k.organization_id = p_organization_id
                    and k.tipo in ('inquilino', 'colaborador'))
$$;
comment on function app.parceiro_fora_da_captacao(uuid) is
  'Captação de verdade (Imova, 10/12/2026): a ficha é Parceiro marcado como Inquilino ou Colaborador, que não tem lugar no funil de Captação.';
revoke all on function app.parceiro_fora_da_captacao(uuid) from public, anon, authenticated;

create or replace function app.wa_avancar_negocio(p_deal_id uuid, p_para text, p_de text[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  d       public.deals%rowtype;
  v_atual text;
  v_alvo  int;
begin
  select * into d from public.deals where id = p_deal_id and status = 'open'::app.deal_status;
  if not found then
    return false;
  end if;
  select s.slug into v_atual from public.stages s where s.id = d.stage_id;
  if not (v_atual = any (p_de)) then
    return false;
  end if;
  -- NOVO (10/12/2026): inquilino e colaborador conversam com a Imova sem ter imóvel
  -- para captar; a conversa não os põe no funil de Captação.
  if exists (select 1 from public.pipelines p where p.id = d.pipeline_id and p.slug = 'fornecedor')
     and app.parceiro_fora_da_captacao(d.organization_id) then
    return false;
  end if;
  select s.id into v_alvo from app.stage_for(d.pipeline_id, p_para) s;
  if v_alvo is null or v_alvo = d.stage_id then
    return false;
  end if;
  update public.deals set stage_id = v_alvo, updated_at = now() where id = d.id;
  return true;
end $$;
comment on function app.wa_avancar_negocio(uuid, text, text[]) is
  'Leva o negócio aberto para a etapa p_para (resolvida no funil dele) só quando ele está numa das etapas p_de. É o "só para a frente, só do começo" do WhatsApp que anda sozinho. Desde 10/12/2026 (Imova) não mexe no funil de Captação de quem é Inquilino ou Colaborador.';
revoke all on function app.wa_avancar_negocio(uuid, text, text[]) from public, anon, authenticated;

-- Marcou como Inquilino ou Colaborador: o cartão que o WhatsApp pôs no quadro volta
-- para a entrada.
create or replace function app.consultoria_sai_da_captacao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rotulo text;
begin
  if new.tipo is null or new.tipo not in ('inquilino', 'colaborador') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.tipo is not distinct from new.tipo then
    return new;
  end if;
  v_rotulo := case new.tipo when 'inquilino' then 'Inquilino' else 'Colaborador' end;
  update public.deals d
     set stage_id = (select e.id from public.stages e
                      where e.pipeline_id = d.pipeline_id and e.is_entry and e.retired_at is null
                      order by e.position limit 1),
         stage_change_reason = 'Captação de verdade: marcado como ' || v_rotulo
                               || ', saiu do funil de Captação'
    from public.pipelines p, public.stages s
   where p.id = d.pipeline_id and p.slug = 'fornecedor'
     and s.id = d.stage_id and s.slug in ('contatado', 'respondeu')
     and d.organization_id = new.organization_id
     and d.status = 'open'::app.deal_status;
  return new;
end $$;
revoke all on function app.consultoria_sai_da_captacao() from public, anon, authenticated;

drop trigger if exists consultoria_sai_da_captacao on public.consultoria;
create trigger consultoria_sai_da_captacao after insert or update of tipo on public.consultoria
  for each row execute function app.consultoria_sai_da_captacao();
  $ddl$;

  -- Uma vez: os cartões de hoje.
  update public.deals d
     set stage_id = (select e.id from public.stages e
                      where e.pipeline_id = d.pipeline_id and e.is_entry and e.retired_at is null
                      order by e.position limit 1),
         stage_change_reason = 'Captação de verdade: marcado como '
                               || (select case k.tipo when 'inquilino' then 'Inquilino' else 'Colaborador' end
                                     from public.consultoria k where k.organization_id = d.organization_id)
                               || ', saiu do funil de Captação'
    from public.pipelines p, public.stages s
   where p.id = d.pipeline_id and p.slug = 'fornecedor'
     and s.id = d.stage_id and s.slug in ('contatado', 'respondeu')
     and d.status = 'open'::app.deal_status
     and app.parceiro_fora_da_captacao(d.organization_id);

  -- -------------------------------------------------------------------
  -- 2. A oportunidade sabe do dono, do negócio e do rascunho
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.mercado_oportunidades
  add column if not exists deal_id         uuid references public.deals (id) on delete set null,
  add column if not exists organization_id uuid references public.organizations (id) on delete set null,
  add column if not exists anuncio_crm_id  uuid references public.anuncios (id) on delete set null;
create index if not exists mercado_oportunidades_deal_idx on public.mercado_oportunidades (deal_id)
  where deal_id is not null;
comment on column public.mercado_oportunidades.deal_id is
  'O negócio de Captação do dono achado ("Achei o dono", 10/12/2026). Com ele, o fim da oportunidade é o do funil.';
comment on column public.mercado_oportunidades.organization_id is
  'A ficha do dono achado ("Achei o dono", 10/12/2026).';
comment on column public.mercado_oportunidades.anuncio_crm_id is
  'O rascunho de anúncio nascido quando o negócio chegou a "Imóvel captado" (10/12/2026).';
  $ddl$;

  insert into public.sources (slug, name, kind, base_url, legal_basis, terms_notes, robots_ok,
                              rate_limit_seconds, is_enabled, config)
  values ('oportunidade_captacao', 'Oportunidade de captação', 'manual', null, 'legitimo_interesse',
          'A equipe achou o dono de um terreno anunciado (Anúncios → Oportunidades) e falou com ele para captar o imóvel. O contato é de quem anunciou o terreno à venda.',
          null, 0.00, true,
          '{"collector": {"kind": "manual", "phase": "mvp", "enabled": true}}')
  on conflict (slug) do nothing;

  execute $ddl$
create or replace function app.oportunidade_tem_dono(p_deal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.deals d
                   join public.organizations f on f.id = d.organization_id
                  where d.id = p_deal_id and f.deleted_at is null)
$$;
comment on function app.oportunidade_tem_dono(uuid) is
  'Captação de verdade (Imova, 10/12/2026): a oportunidade tem dono achado, com a ficha dele ainda existindo (excluída a ficha, a oportunidade volta a aceitar "Achei o dono", Captado e Não deu).';
revoke all on function app.oportunidade_tem_dono(uuid) from public, anon, authenticated;
  $ddl$;

  execute $ddl$
create or replace function public.oportunidade_achei_o_dono(p_id uuid, p_nome text, p_whatsapp text,
                                                            p_nota text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o          public.mercado_oportunidades%rowtype;
  a          public.mercado_anuncios%rowtype;
  v_eu       uuid := auth.uid();
  v_nome     text := left(nullif(btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')), ''), 120);
  v_nota     text := left(nullif(btrim(regexp_replace(coalesce(p_nota, ''), '\s+', ' ', 'g')), ''), 300);
  v_fone     text;
  v_org      uuid;
  v_nova     boolean := false;
  v_funil    int;
  v_contato  record;
  v_deal     public.deals%rowtype;
  v_fonte    int;
  v_onde     text;
  v_terreno  text;
  v_tipo     text;
  v_slug     text;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into o from public.mercado_oportunidades where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if o.situacao <> 'vamos_atras' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_esta_em_andamento', 'situacao', o.situacao);
  end if;
  -- O dono já informado conta enquanto a ficha dele existe; excluída a ficha, dá para
  -- informar outro.
  if app.oportunidade_tem_dono(o.deal_id) then
    return jsonb_build_object('ok', false, 'motivo', 'ja_tem_dono');
  end if;
  if v_nome is null then
    return jsonb_build_object('ok', false, 'motivo', 'nome_obrigatorio');
  end if;
  -- Com DDD: sem ele o número ganharia o 84 e poderia cair na ficha de outra pessoa.
  if p_whatsapp is null
     or (btrim(p_whatsapp) not like '+%' and length(regexp_replace(p_whatsapp, '\D', '', 'g')) < 10) then
    return jsonb_build_object('ok', false, 'motivo', 'telefone_invalido');
  end if;
  v_fone := app.normalize_phone_br(p_whatsapp);
  if v_fone is null then
    return jsonb_build_object('ok', false, 'motivo', 'telefone_invalido');
  end if;
  if app.is_suppressed(v_fone) then
    return jsonb_build_object('ok', false, 'motivo', 'telefone_suprimido');
  end if;
  select * into a from public.mercado_anuncios where id = o.anuncio_id;

  -- A ficha que já tem esse número (como a ficha ou como pessoa ligada a ela).
  select f.id into v_org from public.organizations f
   where f.phone_e164 = v_fone and f.deleted_at is null limit 1;
  if v_org is null then
    select oc.organization_id into v_org
      from public.contacts c
      join public.organization_contacts oc on oc.contact_id = c.id
      join public.organizations f on f.id = oc.organization_id and f.deleted_at is null
     where c.phone_e164 = v_fone and c.deleted_at is null
     order by oc.is_primary desc
     limit 1;
  end if;

  select s.id into v_fonte from public.sources s where s.slug = 'oportunidade_captacao';
  select p.id into v_funil from public.pipelines p where p.slug = 'fornecedor';

  if v_org is not null then
    -- Ficha que pediu para não receber contato: nunca volta ao funil por aqui.
    if exists (select 1 from public.organizations f where f.id = v_org and f.do_not_contact) then
      return jsonb_build_object('ok', false, 'motivo', 'telefone_suprimido');
    end if;
    -- Inquilino e Colaborador não entram na Captação: a etiqueta muda antes, na ficha.
    select k.tipo into v_tipo from public.consultoria k where k.organization_id = v_org;
    if v_tipo in ('inquilino', 'colaborador') then
      return jsonb_build_object('ok', false, 'motivo', 'ficha_de_parceiro', 'tipo', v_tipo,
                                'link', '/parceiros/' || v_org);
    end if;
    select * into v_deal from public.deals d where d.organization_id = v_org and d.pipeline_id = v_funil
     for update;
    if found then
      select s.slug into v_slug from public.stages s where s.id = v_deal.stage_id;
      if v_slug = 'optout' then
        return jsonb_build_object('ok', false, 'motivo', 'telefone_suprimido');
      end if;
      -- Já captamos um imóvel dele: o negócio ganho não reabre (sairia dos relatórios).
      if v_deal.status = 'won'::app.deal_status then
        return jsonb_build_object('ok', false, 'motivo', 'dono_ja_captado', 'link', '/parceiros/' || v_org);
      end if;
    end if;
  end if;

  if v_org is null then
    v_nova := true;
    begin
      insert into public.organizations (kind, name, phone_e164, source_id, collected_at, collector, owner_id)
      values ('fornecedor', v_nome, v_fone, v_fonte, now(),
              coalesce((select pr.full_name from public.profiles pr where pr.id = v_eu), 'Oportunidade de captação'),
              v_eu)
      returning id into v_org;
    exception when unique_violation then
      -- Outra pessoa cadastrou o mesmo número no mesmo instante.
      return jsonb_build_object('ok', false, 'motivo', 'tente_de_novo');
    end;
    insert into public.organization_categories (organization_id, category_id, is_primary)
    select v_org, c.id, true from public.categories c
     where c.is_active and lower(c.name) = 'terreno' order by c.id limit 1;
    -- Proprietário só na ficha nova. A ficha que já existia fica com o perfil que tem
    -- (um Cliente que também é dono continua Cliente, e a IA continua respondendo).
    insert into public.consultoria (organization_id, desde, por, tipo)
    values (v_org, now(), v_eu, 'proprietario')
    on conflict (organization_id) do nothing;
    insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, new_data)
    values (v_eu, app.role()::text, 'ACHEI_O_DONO', 'consultoria', v_org::text,
            jsonb_build_object('tipo', 'proprietario', 'oportunidade_id', o.id));
  end if;

  -- O negócio de Captação (um por ficha e funil): em Contatado, ou onde já está se
  -- for mais adiante.
  if v_deal.id is null then
    insert into public.deals (organization_id, pipeline_id, stage_id, owner_id, source_id,
                              next_action, next_action_at, stage_change_reason)
    values (v_org, v_funil, (select s.id from app.stage_for(v_funil, 'contatado') s), v_eu,
            coalesce(v_fonte, (select f.source_id from public.organizations f where f.id = v_org)),
            'Falar com o dono do terreno', now(),
            'Achei o dono, pela oportunidade de captação')
    returning * into v_deal;
  elsif v_deal.status <> 'open'::app.deal_status
        or v_slug = 'nutricao'
        or (select s.position from public.stages s where s.id = v_deal.stage_id)
           < (select s.position from public.stages s where s.id = (select x.id from app.stage_for(v_funil, 'contatado') x)) then
    -- Perdido, pausado, em nutrição ou antes de Contatado: volta a andar, em Contatado.
    update public.deals
       set stage_id = (select s.id from app.stage_for(v_funil, 'contatado') s),
           status = 'open'::app.deal_status,
           stage_change_reason = 'Achei o dono, pela oportunidade de captação'
     where id = v_deal.id
    returning * into v_deal;
  end if;

  -- A área e o preço da oportunidade (nunca nulos): o anúncio do portal pode ter perdido os dele.
  v_onde := coalesce(nullif(btrim(a.bairro), ''), (select g.nome from public.mercado_regioes g where g.id = a.regiao_id));
  v_terreno := 'terreno de ' || replace(to_char(round(coalesce(a.area_ref, o.area_ref)), 'FM999G999G999'), ',', '.') || ' m²'
               || coalesce(' em ' || v_onde, '')
               || coalesce(', pedem R$ ' || replace(to_char(coalesce(a.preco, o.preco), 'FM999G999G999'), ',', '.'), '');
  insert into public.activities (type, organization_id, deal_id, user_id, author_kind, body, metadata)
  values ('note', v_org, v_deal.id, v_eu, 'human',
          left('Dono achado pela oportunidade de captação: ' || v_terreno || '.'
               || coalesce(' Anúncio de origem: ' || a.url || '.', '')
               || coalesce(' ' || v_nota, ''), 2000),
          jsonb_build_object('origin', 'oportunidade_achei_o_dono', 'oportunidade_id', o.id,
                             'anuncio_url', a.url, 'ficha_nova', v_nova));

  update public.mercado_oportunidades
     set deal_id = v_deal.id, organization_id = v_org, nota = coalesce(v_nota, nota)
   where id = o.id;
  update public.tasks set status = 'done', completed_at = now()
   where id = o.task_id and status in ('todo', 'doing');

  return jsonb_build_object('ok', true, 'organization_id', v_org, 'deal_id', v_deal.id,
                            'ficha_nova', v_nova, 'link', '/parceiros/' || v_org);
end $$;
comment on function public.oportunidade_achei_o_dono(uuid, text, text, text) is
  'Oportunidades, "Achei o dono" (Imova, 10/12/2026): o nome e o WhatsApp do dono viram ficha de Proprietário (ou reaproveitam a que tem o número) e negócio no funil de Captação em Contatado; conclui a tarefa de procurar o dono e anota o terreno e o link do anúncio de origem na ficha. Gestão.';
revoke all on function public.oportunidade_achei_o_dono(uuid, text, text, text) from public, anon;
grant execute on function public.oportunidade_achei_o_dono(uuid, text, text, text) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. O fim com resultado: o funil fecha a oportunidade
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.deals_fecha_a_oportunidade()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o       record;
  a       public.mercado_anuncios%rowtype;
  v_uf    text;
  v_onde  text;
  v_cod   text;
  v_anun  uuid;
  v_area  numeric;
  v_preco numeric;
begin
  if new.status is not distinct from old.status
     or new.status not in ('won'::app.deal_status, 'lost'::app.deal_status) then
    return new;
  end if;
  -- Em andamento; e, quando ganha, também a que o funil tinha fechado como "Não deu"
  -- (perdeu, o negócio reabriu e agora ganhou).
  for o in select * from public.mercado_oportunidades m
            where m.deal_id = new.id
              and (m.situacao = 'vamos_atras'
                   or (new.status = 'won'::app.deal_status and m.situacao = 'nao_deu'
                       and m.motivo = 'dono_nao_quis'))
            for update
  loop
    if new.status = 'lost'::app.deal_status then
      update public.mercado_oportunidades
         set situacao = 'nao_deu', motivo = 'dono_nao_quis', concluido_por = auth.uid(), concluido_em = now()
       where id = o.id;
      continue;
    end if;

    -- Captado: o rascunho do anúncio, com o que o anúncio do portal diz do terreno.
    select * into a from public.mercado_anuncios where id = o.anuncio_id;
    v_uf := upper(btrim(coalesce(a.uf, '')));
    v_onde := coalesce(nullif(btrim(a.bairro), ''), nullif(btrim(a.cidade), ''));
    v_anun := o.anuncio_crm_id;
    v_area := coalesce(a.area_ref, o.area_ref);
    v_preco := coalesce(a.preco, o.preco);
    if v_anun is null then
      -- O rascunho nunca impede o cartão de chegar a "Imóvel captado": se não der para
      -- criá-lo, fica a anotação na ficha e o anúncio é feito à mão.
      begin
        -- A mesma trava do salvar anúncio, para dois TE não saírem com o mesmo código.
        perform pg_advisory_xact_lock(hashtext('public.anuncios.codigo'));
        v_cod := app.anuncio_proximo_codigo('TE');
        insert into public.anuncios (codigo, situacao, titulo, tipo, negocio, preco_venda, area_total,
                                     bairro, cidade, estado, mostrar_endereco, proprietario_id,
                                     criado_por, atualizado_por, origem)
        values (v_cod, 'rascunho',
                left('Terreno à venda' || coalesce(' com ' || replace(to_char(round(v_area), 'FM999G999G999'), ',', '.')
                     || ' m²', '') || coalesce(' em ' || v_onde, ''), 100),
                'terreno', 'venda', nullif(v_preco, 0), case when v_area >= 1 then v_area end,
                left(nullif(btrim(a.bairro), ''), 80), left(nullif(btrim(a.cidade), ''), 80),
                case when v_uf ~ '^[A-Z]{2}$' then v_uf end, 'bairro', new.organization_id,
                auth.uid(), auth.uid(), 'crm')
        returning id into v_anun;
        insert into public.activities (type, organization_id, deal_id, user_id, author_kind, body, metadata)
        values ('system', new.organization_id, new.id, auth.uid(), 'system',
                'Imóvel captado: o rascunho do anúncio ' || v_cod
                || ' foi criado com a área, o preço pedido e o bairro. Faltam as fotos, a descrição e conferir o preço com o dono.',
                jsonb_build_object('origin', 'captacao_de_verdade', 'oportunidade_id', o.id,
                                   'anuncio_id', v_anun, 'codigo', v_cod));
      exception when others then
        v_anun := null;
        insert into public.activities (type, organization_id, deal_id, user_id, author_kind, body, metadata)
        values ('system', new.organization_id, new.id, auth.uid(), 'system',
                'Imóvel captado. Não consegui criar o rascunho do anúncio sozinho: crie o anúncio em Anúncios.',
                jsonb_build_object('origin', 'captacao_de_verdade', 'oportunidade_id', o.id,
                                   'erro', sqlerrm));
      end;
    end if;
    update public.mercado_oportunidades
       set situacao = 'captado', motivo = null, anuncio_crm_id = v_anun,
           concluido_por = auth.uid(), concluido_em = now()
     where id = o.id;
  end loop;
  return new;
end $$;
comment on function app.deals_fecha_a_oportunidade() is
  'Captação de verdade (Imova, 10/12/2026): o negócio do dono achado numa oportunidade chegou a "Imóvel captado" (a oportunidade fecha como captada e nasce o rascunho do anúncio) ou foi perdido (fecha como "Não deu", o dono não quis).';
revoke all on function app.deals_fecha_a_oportunidade() from public, anon, authenticated;

drop trigger if exists zz_deals_fecha_a_oportunidade on public.deals;
create trigger zz_deals_fecha_a_oportunidade after update of stage_id, status on public.deals
  for each row execute function app.deals_fecha_a_oportunidade();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A tela: o cartão mostra o dono; Captado e Não deu passam a ser do funil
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
                     where dl.id = o.deal_id and fo.deleted_at is null))
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join public.mercado_fontes f on f.id = a.fonte
    left join public.mercado_regioes g on g.id = a.regiao_id
    left join lateral (select app.oportunidade_prova(a.id) as pv) x on true
   where o.id = p_id
$$;
revoke all on function app.oportunidade_cartao(uuid) from public, anon, authenticated;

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
    v_titulo := left('Captação: procurar o dono do terreno de '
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
comment on function public.oportunidade_decidir(uuid, text, text, text) is
  'As decisões da equipe numa oportunidade (Imova, 01/12/2026): vamos_atras (vira tarefa no Meu dia de quem decidiu), nao_serve (com o motivo), e depois captado ou nao_deu (fecham a tarefa). Desde 10/12/2026, com o dono achado, captado e nao_deu são do funil de Captação. Gestão.';
revoke all on function public.oportunidade_decidir(uuid, text, text, text) from public, anon;
grant execute on function public.oportunidade_decidir(uuid, text, text, text) to authenticated;
  $ddl$;
end $imova$;
