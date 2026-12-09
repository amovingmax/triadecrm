-- =====================================================================
-- Como terminou a conversa (Imova, 09/12/2026)
-- =====================================================================
-- Pedido do dono (09/12): "pode começar pelo 3", item 3 da varredura ("o funil
-- não mostra resultado").
--
-- O QUE A VARREDURA ACHOU (produção, 09/12): o funil Clientes tem 66 negócios,
-- TODOS abertos. Em 6 semanas de histórico (`deal_stage_history`), nenhum
-- passou de "Visita marcada": 0 visita realizada, 0 proposta, 0 fechado,
-- 0 perdido. Enquanto isso a equipe concluiu 24 conversas de clientes, e o
-- negócio de todas ficou em "Respondeu". O resultado existe (na conversa: "acima
-- do que posso pagar", "fora do meu alcance", "vou conversar com minha esposa"),
-- mas o único lugar onde a equipe diz "terminei aqui" é o Concluir, e ele não
-- pergunta como terminou.
--
-- O QUE MUDA:
--   Concluir a conversa de um cliente com negócio aberto no funil Clientes
--   pergunta "Como ficou?", com quatro respostas:
--     * "Fechou negócio"     → etapa Negócio fechado;
--     * "Desistiu"           → etapa Perdido, com o motivo (a lista de sempre:
--                              fora do orçamento, imóvel não atende...);
--     * "Pode voltar depois" → etapa Nutrição (se o cliente escrever de novo,
--                              volta a Respondeu sozinho, como já era);
--     * "Só concluir"        → como hoje, a etapa não muda.
--   A etapa muda por `public.move_deal` (as mesmas regras da folha de mover) e a
--   conclusão é a de sempre (`public.conversa_arquivar`), na mesma transação.
--   O "Desfazer" do aviso desfaz as duas coisas por 30 minutos.
--
--   * `public.conversa_desfechos`: o registro de cada resposta (quem, quando, de
--     que etapa para qual), para o relatório e para o Desfazer;
--   * `public.conversa_desfecho_negocio(conversa)`: o negócio que a pergunta
--     muda, ou nada (sem negócio aberto no funil Clientes, não pergunta);
--   * `public.conversa_concluir_com_desfecho(conversa, desfecho, motivo)`;
--   * `public.conversa_desfecho_desfazer(conversa)`.
--
-- Fica como está: a conclusão pelo Corretor (sem pessoa, não pergunta), as
-- conversas concluídas antes de hoje, a folha de mover, o quadro e a KOMUNE.
-- O WhatsApp, a IA e o worker não mudam.
--
-- COMO DESFAZER:
--   drop function public.conversa_desfecho_desfazer(uuid);
--   drop function public.conversa_concluir_com_desfecho(uuid, text, integer);
--   drop function public.conversa_desfecho_negocio(uuid);
--   drop table public.conversa_desfechos;
--   (as etapas já mudadas ficam; o site volta para a versão anterior.)
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Como terminou a conversa é só da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O registro das respostas
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.conversa_desfechos (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  deal_id         uuid not null references public.deals (id) on delete cascade,
  desfecho        text not null check (desfecho in ('fechou', 'desistiu', 'pode_voltar')),
  lost_reason_id  integer references public.lost_reasons (id),
  de_etapa        integer not null references public.stages (id),
  para_etapa      integer not null references public.stages (id),
  quem            uuid not null,
  em              timestamptz not null default now(),
  desfeito_em     timestamptz,
  desfeito_por    uuid
)
$ddl$;
  execute $ddl$
comment on table public.conversa_desfechos is
  'Como terminou a conversa (09/12/2026): a resposta dada ao concluir a conversa de um cliente (fechou, desistiu, pode voltar), com a etapa de antes e a de depois.'
$ddl$;
  execute $ddl$
create index if not exists conversa_desfechos_conversa on public.conversa_desfechos (conversation_id, em desc)
$ddl$;
  execute 'alter table public.conversa_desfechos enable row level security';
  execute 'drop policy if exists conversa_desfechos_select on public.conversa_desfechos';
  execute $ddl$
create policy conversa_desfechos_select on public.conversa_desfechos
  for select to authenticated using ((select app.is_manager()))
$ddl$;
  execute 'revoke all on public.conversa_desfechos from anon, authenticated, service_role';
  execute 'grant select on public.conversa_desfechos to authenticated, service_role';

  -- -------------------------------------------------------------------
  -- 2. O negócio que a pergunta muda
  -- -------------------------------------------------------------------
  -- O negócio aberto do funil Clientes (slug `produtor`) da ficha da conversa, numa
  -- etapa de trabalho (nem ganho, nem perdido, nem nutrição). Sem ele, a tela
  -- conclui direto, como sempre. Mesmo recorte de visão de `conversa_arquivar`.
  execute $ddl$
create or replace function app.conversa_desfecho_alvo(p_conversation_id uuid)
returns table (deal_id uuid, stage_id integer, etapa text, pipeline_id integer)
language sql
stable
security definer
set search_path = ''
as $function$
  select d.id, d.stage_id, s.name, d.pipeline_id
    from public.conversations c
    join public.deals d on d.organization_id = c.organization_id
    join public.pipelines p on p.id = d.pipeline_id and p.slug = 'produtor'
    join public.stages s on s.id = d.stage_id
    join public.organizations o on o.id = d.organization_id and o.deleted_at is null
   where c.id = p_conversation_id
     and d.status = 'open'::app.deal_status
     and not (s.is_won or s.is_lost or s.is_dormant or s.is_terminal)
   order by d.updated_at desc
   limit 1
$function$
$ddl$;
  execute 'revoke all on function app.conversa_desfecho_alvo(uuid) from public, anon, authenticated';

  execute $ddl$
create or replace function public.conversa_desfecho_negocio(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  c public.conversations%rowtype;
  a record;
begin
  if auth.uid() is null or not app.can_write() then
    return null;
  end if;
  select * into c from public.conversations where id = p_conversation_id;
  if not found
     or not (app.sees_all() or c.assignee_id = auth.uid()) then
    return null;
  end if;
  select * into a from app.conversa_desfecho_alvo(p_conversation_id);
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'deal_id', a.deal_id,
    'etapa', a.etapa,
    'motivos', coalesce((select jsonb_agg(jsonb_build_object('id', lr.id, 'nome', lr.name)
                                          order by lr.position, lr.id)
                           from public.lost_reasons lr where lr.is_active), '[]'::jsonb));
end
$function$
$ddl$;
  execute 'revoke all on function public.conversa_desfecho_negocio(uuid) from public, anon';
  execute 'grant execute on function public.conversa_desfecho_negocio(uuid) to authenticated';

  -- -------------------------------------------------------------------
  -- 3. Concluir com a resposta
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.conversa_concluir_com_desfecho(
  p_conversation_id uuid,
  p_desfecho        text,
  p_motivo          integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  a        record;
  v_slug   text;
  v_para   public.stages%rowtype;
  v_motivo text;
  v_razao  text;
  v_mover  jsonb;
  v_fim    jsonb;
  v_id     bigint;
begin
  if auth.uid() is null or not app.can_write() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;

  -- "Só concluir": a conclusão de sempre.
  if p_desfecho is null or p_desfecho = 'so_concluir' then
    return public.conversa_arquivar(p_conversation_id, true);
  end if;

  v_slug := case p_desfecho
              when 'fechou'      then 'ativado'
              when 'desistiu'    then 'perdido'
              when 'pode_voltar' then 'nutricao'
            end;
  if v_slug is null then
    return jsonb_build_object('ok', false, 'motivo', 'desfecho_invalido');
  end if;
  if public.conversa_desfecho_negocio(p_conversation_id) is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_negocio');
  end if;
  select * into a from app.conversa_desfecho_alvo(p_conversation_id);

  select s.* into v_para
    from public.stages s
   where s.pipeline_id = a.pipeline_id and s.slug = v_slug and s.retired_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'etapa_inexistente');
  end if;

  if p_desfecho = 'desistiu' then
    select lr.name into v_motivo from public.lost_reasons lr where lr.id = p_motivo and lr.is_active;
    if v_motivo is null then
      return jsonb_build_object('ok', false, 'motivo', 'motivo_de_perda_invalido');
    end if;
  end if;

  v_razao := 'Conversa concluída: ' || case p_desfecho
               when 'fechou'      then 'fechou negócio'
               when 'desistiu'    then 'desistiu (' || v_motivo || ')'
               when 'pode_voltar' then 'pode voltar depois'
             end;

  v_mover := public.move_deal(
    a.deal_id, v_para.id, a.stage_id, v_razao,
    case when p_desfecho = 'desistiu' then jsonb_build_object('lost_reason_id', p_motivo)
         else '{}'::jsonb end,
    null);
  if not coalesce((v_mover ->> 'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'motivo', coalesce(v_mover ->> 'reason', 'etapa_recusada'));
  end if;

  insert into public.conversa_desfechos
    (conversation_id, deal_id, desfecho, lost_reason_id, de_etapa, para_etapa, quem)
  values (p_conversation_id, a.deal_id, p_desfecho,
          case when p_desfecho = 'desistiu' then p_motivo end,
          a.stage_id, v_para.id, auth.uid())
  returning id into v_id;

  v_fim := public.conversa_arquivar(p_conversation_id, true);
  if not coalesce((v_fim ->> 'ok')::boolean, false) then
    -- Sem a conclusão, a etapa também não muda: desfaz tudo.
    raise exception 'Não deu para concluir a conversa (%).', coalesce(v_fim ->> 'motivo', '?')
      using errcode = '42501';
  end if;

  return v_fim || jsonb_build_object('desfecho', p_desfecho, 'etapa', v_para.name,
                                     'desfecho_id', v_id);
end
$function$
$ddl$;
  execute 'revoke all on function public.conversa_concluir_com_desfecho(uuid, text, integer) from public, anon';
  execute 'grant execute on function public.conversa_concluir_com_desfecho(uuid, text, integer) to authenticated';

  -- -------------------------------------------------------------------
  -- 4. O Desfazer do aviso (30 minutos)
  -- -------------------------------------------------------------------
  -- Volta a etapa de antes (se ninguém mexeu nela depois) e reabre a conversa.
  -- A etapa de trabalho volta sem pedir próxima ação: `app.proxima_acao_gravar`
  -- escreve a que a regra calcular, como depois de uma mudança do Funil.
  execute $ddl$
create or replace function public.conversa_desfecho_desfazer(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  f       public.conversa_desfechos%rowtype;
  d       public.deals%rowtype;
  v_razao text := 'Desfeito: a conversa foi reaberta logo depois de concluída';
  v_antes text;
  v_fim   jsonb;
  v_volta boolean := false;
begin
  if auth.uid() is null or not app.can_write() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into f
    from public.conversa_desfechos x
   where x.conversation_id = p_conversation_id
     and x.desfeito_em is null
     and x.em > now() - interval '30 minutes'
   order by x.em desc
   limit 1
   for update;

  -- Sem resposta para desfazer: só reabre, como antes.
  if not found then
    return public.conversa_arquivar(p_conversation_id, false);
  end if;

  v_fim := public.conversa_arquivar(p_conversation_id, false);
  if not coalesce((v_fim ->> 'ok')::boolean, false) then
    return v_fim;
  end if;

  select * into d from public.deals y where y.id = f.deal_id for update;
  v_volta := found and d.stage_id = f.para_etapa;
  if v_volta then
    v_antes := current_setting('app.stage_reason', true);
    perform set_config('app.stage_reason', v_razao, true);
    update public.deals y
       set stage_id = f.de_etapa,
           stage_change_reason = v_razao
     where y.id = d.id;
    perform set_config('app.stage_reason', coalesce(v_antes, ''), true);
    begin
      perform app.proxima_acao_gravar(d.id);
    exception when others then
      raise warning 'proxima_acao_gravar (%): % (%)', d.id, sqlerrm, sqlstate;
    end;
  end if;

  update public.conversa_desfechos x
     set desfeito_em = now(), desfeito_por = auth.uid()
   where x.id = f.id;

  return v_fim || jsonb_build_object('etapa_voltou', v_volta);
end
$function$
$ddl$;
  execute 'revoke all on function public.conversa_desfecho_desfazer(uuid) from public, anon';
  execute 'grant execute on function public.conversa_desfecho_desfazer(uuid) to authenticated';
end
$imova$;
