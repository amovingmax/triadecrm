-- =====================================================================
-- Uma temperatura só: a do Funil (Imova, 01/12/2026)
-- =====================================================================
-- Proposta aprovada pelo dono em 01/12/2026 ("Sim"). Até aqui, cada cliente
-- tinha duas temperaturas: a do Funil (`funil_clientes`, desde 30/11, na conversa
-- e no aviso no celular) e a antiga do CRM (`deals.temperature`, no quadro, na
-- lista de conversas, na ficha, na Agenda, no Meu dia, na ligação e nos
-- relatórios). Para cliente, a antiga só olha a etapa ("Respondeu" = morno) e os
-- dias sem atividade; as intenções que ela lê são as da KOMUNE, vazias na Imova.
-- Em 01/12, 11 dos 30 clientes tinham as duas diferentes (um quente no Funil
-- aparecia frio no quadro).
--
-- O QUE MUDA: nos negócios do funil Clientes (slug `produtor` na Imova), abertos
-- ou em Nutrição, a temperatura é a do Funil para a ficha
-- (`app.funil_temperatura_da_ficha`; com mais de uma conversa, a mais quente).
-- A atenção segue os prazos de antes: quente com mais de 5 dias sem atividade,
-- morno com mais de 7 (e é ela que abre a tarefa "Reengajar" do recálculo
-- diário). A rodada do Funil, a cada minuto, leva a temperatura aos negócios
-- (`app.funil_temperatura_nos_negocios`, o último passo de `app.funil_rodar`,
-- sem gatilho: o Funil continua fora das tabelas dos outros); o gatilho de
-- sempre de `deals` e o recálculo das 3h usam a mesma regra. Se ler o Funil der
-- erro, o negócio fica com a regra de sempre: a gravação dele nunca falha por isso.
--
-- O QUE NÃO MUDA (fica a regra de sempre, `app.compute_temperature`): a marca da
-- equipe (`temperature_override`), negócio fechado ("cliente"), perdido, opt-out
-- e pausado, cliente sem conversa no Funil, proprietário ("fora"), o funil de
-- Captação de imóveis e a KOMUNE. As telas não mudam: leem a mesma coluna.
--
-- COMO DESFAZER: reaplicar `app.deals_apply_temperature` e
-- `app.recompute_temperatures` da 20260905000801 e `app.funil_rodar` da
-- 20261130233000, apagar as três funções novas e rodar
-- `select app.recompute_temperatures()` (os abertos voltam na hora; os em
-- Nutrição, no próximo toque).
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O Funil é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- A temperatura do Funil para a ficha: a mais quente das conversas dela.
  execute $ddl$
create or replace function app.funil_temperatura_da_ficha(p_organization_id uuid)
returns app.temperature
language sql
stable
security definer
set search_path = ''
as $$
  select (array_agg(f.temperatura order by case f.temperatura when 'quente' then 3 when 'morno' then 2 else 1 end desc))[1]::app.temperature
    from public.funil_clientes f
    join public.conversations c on c.id = f.conversation_id
   where c.organization_id = p_organization_id
     and f.temperatura in ('frio', 'morno', 'quente')
$$;
  $ddl$;

  -- A temperatura do negócio: a regra de sempre e, no funil Clientes, o Funil.
  execute $ddl$
create or replace function app.temperatura_do_negocio(
  p_stage_id integer, p_organization_id uuid, p_last_intent text, p_last_activity_at timestamptz,
  p_override smallint, p_status app.deal_status,
  out temperature app.temperature, out needs_attention boolean)
returns record
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s       record;
  v_funil app.temperature;
  v_dias  numeric;
begin
  select st.temperature, p.slug into s
    from public.stages st
    join public.pipelines p on p.id = st.pipeline_id
   where st.id = p_stage_id;
  select r.temperature, r.needs_attention into temperature, needs_attention
    from app.compute_temperature(s.temperature, p_last_intent, p_last_activity_at, p_override, p_status) r;

  -- O Funil vale só no funil Clientes ("produtor" na Imova), sem a marca da
  -- equipe, aberto ou em Nutrição. Fechado (won), perdido e opt-out (lost) e
  -- pausado ficam fora pela situação: `app.deals_before_write` a põe pela etapa.
  if s.slug is distinct from 'produtor'
     or p_override is not null
     or p_status not in ('open'::app.deal_status, 'nurturing'::app.deal_status) then
    return;
  end if;
  -- O Funil com problema não segura o negócio: fica a regra de sempre.
  begin
    v_funil := app.funil_temperatura_da_ficha(p_organization_id);
  exception when others then
    return;
  end;
  if v_funil is null then
    return;
  end if;

  temperature := v_funil;
  v_dias := case when p_last_activity_at is null then 0
                 else extract(epoch from (now() - p_last_activity_at)) / 86400 end;
  needs_attention := (v_funil = 'quente'::app.temperature and v_dias > 5)
                  or (v_funil = 'morno'::app.temperature and v_dias > 7);
end $$;
  $ddl$;

  execute $ddl$
create or replace function app.deals_apply_temperature()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_override   smallint;
  r record;
begin
  select o.temperature_override into v_override from public.organizations o where o.id = new.organization_id;
  -- coalesce(last_activity_at, created_at): sem contato registrado, a recência é
  -- contada desde que o negócio existe (laudo §3.12j).
  -- Desde 01/12/2026 (Imova): no funil Clientes, a temperatura é a do Funil
  -- (`app.temperatura_do_negocio`); no resto, a regra de sempre.
  select * into r from app.temperatura_do_negocio(new.stage_id, new.organization_id, new.last_intent,
                                                  coalesce(new.last_activity_at, new.created_at),
                                                  v_override, new.status);
  new.temperature := r.temperature;
  new.needs_attention := r.needs_attention;
  return new;
end $$
  $ddl$;

  execute $ddl$
create or replace function app.recompute_temperatures()
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  n int;
begin
  -- Desde 01/12/2026 (Imova): a mesma regra do gatilho, com o Funil no funil Clientes.
  with calc as (
    select d.id,
           (app.temperatura_do_negocio(d.stage_id, d.organization_id, d.last_intent,
                                       coalesce(d.last_activity_at, d.created_at),
                                       o.temperature_override, d.status)).*
      from public.deals d
      join public.organizations o on o.id = d.organization_id
     where d.status = 'open'
  )
  update public.deals d
     set temperature = c.temperature,
         needs_attention = c.needs_attention
    from calc c
   where d.id = c.id
     and (d.temperature is distinct from c.temperature or d.needs_attention is distinct from c.needs_attention);
  get diagnostics n = row_count;

  -- A tarefa de reengajar (PRD §5.6).
  insert into public.tasks (title, kind, due_at, assignee_id, organization_id,
                            deal_id, contact_id, origin, priority)
  select left('Reengajar: ' || o.name || ' está morno há '
              || floor(extract(epoch from (now() - coalesce(d.last_activity_at, d.created_at))) / 86400)::int
              || ' dias sem contato', 200),
         'follow_up'::app.task_kind,
         now(),
         -- Dono: o do negócio; sem ele, o da ficha. Tarefa sem dono só aparece
         -- para gestor e admin, e aí é ele quem a distribui.
         coalesce(d.owner_id, o.owner_id),
         d.organization_id,
         d.id,
         d.primary_contact_id,
         'system',
         2
    from public.deals d
    join public.organizations o on o.id = d.organization_id
   where d.status = 'open'
     and d.temperature = 'morno'::app.temperature
     and d.needs_attention
     and o.deleted_at is null
     and not app.is_suppressed_target(d.organization_id, d.primary_contact_id)
     and not exists (select 1 from public.tasks t
                      where t.deal_id = d.id
                        and t.origin = 'system'
                        and t.title like 'Reengajar%'
                        and t.status in ('todo'::app.task_status, 'doing'::app.task_status));

  return n;
end $$
  $ddl$;

  -- A rodada do Funil (a cada minuto) leva a temperatura aos negócios do funil
  -- Clientes. Sem gatilho: o Funil não entra em tabela nenhuma (20261130180000).
  -- Só regrava o negócio que muda de verdade (a gravação muda `updated_at` e vai
  -- ao `audit_log`).
  execute $ddl$
create or replace function app.funil_temperatura_nos_negocios()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.deals d
     set temperature = x.temperature, needs_attention = x.needs_attention
    from (select d2.id,
                 (app.temperatura_do_negocio(d2.stage_id, d2.organization_id, d2.last_intent,
                                             coalesce(d2.last_activity_at, d2.created_at),
                                             o.temperature_override, d2.status)).*
            from public.deals d2
            join public.organizations o on o.id = d2.organization_id
           where d2.pipeline_id = (select p.id from public.pipelines p where p.slug = 'produtor')
             and d2.status in ('open'::app.deal_status, 'nurturing'::app.deal_status)) x
   where d.id = x.id
     and (d.temperature is distinct from x.temperature or d.needs_attention is distinct from x.needs_attention);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
  $ddl$;

  execute $ddl$
create or replace function app.funil_rodar()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_leituras  int := 0;
  v_mudancas  int := 0;
  v_avisos    int := 0;
  v_sugestoes int := 0;
  v_negocios  int := 0;
  v_erros     int := 0;
  r           record;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    return jsonb_build_object('ligado', false);
  end if;
  -- Uma rodada de cada vez: a que chegar no meio de outra sai sem fazer nada.
  if not pg_try_advisory_xact_lock(hashtextextended('app.funil_rodar', 0)) then
    return jsonb_build_object('ocupado', true);
  end if;
  begin
    v_leituras := app.funil_guardar_leituras();
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_guardar_leituras: % (%)', sqlerrm, sqlstate;
  end;

  for r in
    select c.id, f.conversation_id is null as nova
      from public.conversations c
      left join public.funil_clientes f on f.conversation_id = c.id
     where (c.last_inbound_at > now() - interval '35 days' and (f.conversation_id is not null or app.diario_com_quem(c.id) = 'cliente'))
        or f.temperatura in ('morno', 'quente')
        or (f.conversation_id is not null
            and exists (select 1 from public.organizations o
                         where o.id = c.organization_id and o.temperature_override is not null))
        or (f.conversation_id is null and exists (select 1 from public.funil_leituras l where l.conversation_id = c.id))
     order by c.last_inbound_at desc nulls last
     limit 1000
  loop
    -- Uma conversa com problema não segura as outras.
    begin
      if r.nova then
        v_mudancas := v_mudancas + app.funil_refazer(r.id);
      end if;
      if app.funil_anotar(r.id, now(), 'funil') then
        v_mudancas := v_mudancas + 1;
      end if;
    exception when others then
      v_erros := v_erros + 1;
      raise warning 'funil_rodar (%): % (%)', r.id, sqlerrm, sqlstate;
    end;
  end loop;

  -- O aviso com problema não desfaz a temperatura. Na próxima rodada ele tenta de novo.
  begin
    v_avisos := app.funil_avisar(now());
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_avisar: % (%)', sqlerrm, sqlstate;
  end;
  -- Nem a sugestão de etapa desfaz a temperatura ou o aviso.
  begin
    v_sugestoes := app.funil_sugerir_etapas(now());
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_sugerir_etapas: % (%)', sqlerrm, sqlstate;
  end;
  -- A temperatura no negócio do funil Clientes (01/12/2026), por último: um
  -- problema aqui não desfaz a temperatura, o aviso nem a sugestão.
  begin
    v_negocios := app.funil_temperatura_nos_negocios();
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_temperatura_nos_negocios: % (%)', sqlerrm, sqlstate;
  end;
  return jsonb_build_object('leituras', v_leituras, 'mudancas', v_mudancas,
                            'avisos', v_avisos, 'sugestoes', v_sugestoes, 'negocios', v_negocios,
                            'erros', v_erros);
end $$

  $ddl$;

  execute $ddl$
comment on function app.temperatura_do_negocio(integer, uuid, text, timestamptz, smallint, app.deal_status) is
  'A temperatura de um negócio (Imova, 01/12/2026): a regra de sempre (app.compute_temperature) e, no funil Clientes, aberto ou em Nutrição, sem a marca da equipe e fora de perda e de cliente, a temperatura do Funil para a ficha, com a atenção pelos prazos de antes (quente > 5 dias, morno > 7).';
revoke all on function app.funil_temperatura_da_ficha(uuid) from public, anon, authenticated, service_role;
revoke all on function app.temperatura_do_negocio(integer, uuid, text, timestamptz, smallint, app.deal_status) from public, anon, authenticated, service_role;
revoke all on function app.funil_temperatura_nos_negocios() from public, anon, authenticated, service_role;
  $ddl$;

  -- Os negócios de hoje passam a ter a temperatura do Funil.
  perform app.funil_temperatura_nos_negocios();
end
$imova$;
