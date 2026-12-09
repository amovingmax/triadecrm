-- =====================================================================
-- Tarefa só do que é preciso fazer (Imova, 09/12/2026)
-- =====================================================================
-- Pedido do dono (09/12): "pode começar pelo 2", item 2 da varredura ("a lista
-- de tarefas virou um depósito").
--
-- O QUE A VARREDURA ACHOU (produção, 09/12, depois de "ninguém fica sem volta"):
-- 29 tarefas abertas, quase todas vencidas, 25 no nome do Rafael. Em todo o
-- histórico, NENHUMA tarefa automática foi feita à mão: as 127 "Reengajar" e as
-- 10 "Follow-up D+3" feitas só fecharam quando alguém concluiu a conversa.
--   * 11 "Reengajar: X está morno há N dias" (`app.recompute_temperatures`, todo
--     dia), inclusive do próprio Janio. A IA já retoma o cliente sozinha, uma
--     vez, e quem espera resposta aparece na lista de espera;
--   * 8 "IA bloqueada pelo guardrail de PII" e 1 "O robô parou nesta conversa":
--     avisos técnicos, que ninguém da equipe resolve;
--   * 5 "Follow-up D+3" (nasce a cada primeira mensagem da tela): 3 repetidas da
--     mesma ficha (NEIL), e 2 de parceiros que já responderam.
--
-- O QUE MUDA:
--   1. "Reengajar" deixa de nascer (`tarefas.automaticas.reengajar` = false;
--      `app.reengajar_ligado()`). A temperatura continua igual.
--   2. Aviso técnico nasce fechado (cancelada): "IA bloqueada pelo guardrail de
--      PII" e "O robô parou nesta conversa". O registro continua em `ai_runs`.
--   3. "Follow-up D+3" fecha sozinha quando o parceiro responde (feita), e a
--      repetida da mesma ficha sai (cancelada; fica a mais antiga).
--   4. Uma rotina só a cada 5 minutos (`app.tarefas_automaticas_fechar`, cron
--      `tarefas_automaticas_fechar`) faz o 3 e a passagem respondida
--      (`app.passagens_respondidas_fechar`, de 20261209230000), e roda uma vez
--      agora; as "Reengajar" e os avisos técnicos abertos são cancelados agora.
--
-- Fica como está: tarefa criada por pessoa, visita, reunião, "A IA passou o
-- cliente para você" de quem espera, e o aviso de orçamento da IA.
-- O WhatsApp, a IA e o worker não mudam. Na KOMUNE não faz nada.
--
-- COMO RELIGAR O REENGAJAR:
--   update public.app_settings set value = jsonb_set(value, '{reengajar}', 'true')
--    where key = 'tarefas.automaticas';
-- COMO DESFAZER:
--   select cron.unschedule('tarefas_automaticas_fechar');
--   select cron.schedule('passagens_respondidas_fechar', '*/5 * * * *',
--                        $$select app.passagens_respondidas_fechar()$$);
--   drop trigger tasks_aviso_tecnico_nasce_fechado on public.tasks;
--   drop function app.tasks_aviso_tecnico_nasce_fechado();
--   drop function app.tarefas_automaticas_fechar();
--   reaplicar app.recompute_temperatures de 20261201180000;
--   drop function app.reengajar_ligado();
--   delete from public.app_settings where key = 'tarefas.automaticas';
--   (as tarefas fechadas ficam fechadas: `updated_at` de 09/12 em diante.)
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Tarefa só do que é preciso fazer é só da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O Reengajar deixa de nascer
  -- -------------------------------------------------------------------
  insert into public.app_settings (key, value, description)
  values ('tarefas.automaticas', '{"reengajar": false}'::jsonb,
          'Tarefas automáticas (09/12/2026): reengajar = cria "Reengajar: X está morno há N dias" no recálculo diário da temperatura.')
  on conflict (key) do nothing;

  execute $ddl$
create or replace function app.reengajar_ligado()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((select (s.value ->> 'reengajar')::boolean
                     from public.app_settings s where s.key = 'tarefas.automaticas'), true)
$function$;
$ddl$;
  execute $ddl$ revoke all on function app.reengajar_ligado() from public, anon, authenticated $ddl$;

  execute $ddl$
CREATE OR REPLACE FUNCTION app.recompute_temperatures()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
     -- 09/12/2026 (Imova): desligado por padrão (`tarefas.automaticas.reengajar`).
     -- Das 127 feitas desde setembro, nenhuma foi feita à mão: a IA retoma o
     -- cliente sozinha e a lista de espera mostra quem espera resposta.
     and app.reengajar_ligado()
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
end $function$;
$ddl$;

  -- -------------------------------------------------------------------
  -- 2. Aviso técnico nasce fechado
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.tasks_aviso_tecnico_nasce_fechado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
-- O aviso que a IA ou o sistema abrem para dizer que uma chamada foi segurada
-- (guardrail de PII) ou que o robô antigo parou não é trabalho de uma pessoa:
-- nasce cancelado. O que aconteceu continua em `ai_runs` e no log do worker.
begin
  if new.status in ('todo'::app.task_status, 'doing'::app.task_status)
     and new.origin in ('ai', 'system')
     and (starts_with(new.title, 'IA bloqueada pelo guardrail de PII')
          or starts_with(new.title, 'O robô parou nesta conversa')) then
    new.status := 'cancelled'::app.task_status;
  end if;
  return new;
end
$function$;
$ddl$;
  execute $ddl$ revoke all on function app.tasks_aviso_tecnico_nasce_fechado() from public, anon, authenticated $ddl$;
  execute $ddl$ drop trigger if exists tasks_aviso_tecnico_nasce_fechado on public.tasks $ddl$;
  execute $ddl$
create trigger tasks_aviso_tecnico_nasce_fechado
  before insert on public.tasks
  for each row execute function app.tasks_aviso_tecnico_nasce_fechado()
$ddl$;

  -- -------------------------------------------------------------------
  -- 3 e 4. A rotina que fecha o que já se resolveu
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.tarefas_automaticas_fechar()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
-- A cada 5 minutos: a passagem respondida (app.passagens_respondidas_fechar) e o
-- "Follow-up D+3" (nasce a cada primeira mensagem pela tela): feito quando o
-- parceiro responde em qualquer conversa da ficha; a repetida da mesma ficha sai
-- (fica a mais antiga aberta).
declare
  v_total integer;
  v_n     integer;
begin
  v_total := app.passagens_respondidas_fechar();

  update public.tasks t
     set status = 'done'::app.task_status
   where t.status in ('todo'::app.task_status, 'doing'::app.task_status)
     and t.origin = 'system'
     and t.title = 'Follow-up D+3'
     and t.organization_id is not null
     and exists (select 1
                   from public.conversations c
                   join public.messages m on m.conversation_id = c.id
                  where c.organization_id = t.organization_id
                    and m.direction = 'in'::app.msg_direction
                    and m.type <> 'reaction'::app.msg_type
                    and m.created_at > t.created_at);
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  update public.tasks t
     set status = 'cancelled'::app.task_status
   where t.status in ('todo'::app.task_status, 'doing'::app.task_status)
     and t.origin = 'system'
     and t.title = 'Follow-up D+3'
     and t.organization_id is not null
     and exists (select 1 from public.tasks o
                  where o.organization_id = t.organization_id
                    and o.id <> t.id
                    and o.origin = 'system'
                    and o.title = 'Follow-up D+3'
                    and o.status in ('todo'::app.task_status, 'doing'::app.task_status)
                    and (o.created_at, o.id) < (t.created_at, t.id));
  get diagnostics v_n = row_count;
  return v_total + v_n;
end
$function$;
$ddl$;
  execute $ddl$ revoke all on function app.tarefas_automaticas_fechar() from public, anon, authenticated $ddl$;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j
     where j.jobname in ('passagens_respondidas_fechar', 'tarefas_automaticas_fechar');
    perform cron.schedule('tarefas_automaticas_fechar', '*/5 * * * *',
                          $cron$select app.tarefas_automaticas_fechar()$cron$);
  end if;

  -- -------------------------------------------------------------------
  -- 5. A limpeza de agora
  -- -------------------------------------------------------------------
  update public.tasks t
     set status = 'cancelled'::app.task_status
   where t.status in ('todo'::app.task_status, 'doing'::app.task_status)
     and t.origin in ('ai', 'system')
     and (starts_with(t.title, 'Reengajar')
          or starts_with(t.title, 'IA bloqueada pelo guardrail de PII')
          or starts_with(t.title, 'O robô parou nesta conversa'));
  perform app.tarefas_automaticas_fechar();
end
$imova$;
