-- =====================================================================
-- O robô cria e compartilha a agenda "Imova" no Google (30/12/2026)
-- =====================================================================
-- A 20261230100000 pedia a cada pessoa que autorizasse o CRM na conta Google dela. Isso exige
-- um acesso criado na tela do Google Cloud, que desde 20/11/2026 só abre com verificação em
-- duas etapas, e o dono não a quer agora (29/12: "não quero que tenhamos 2FA no momento").
--
-- O QUE MUDA: a pessoa só diz o e-mail. O robô da Imova (`imova-worker-wa`), que já tem a conta
-- de serviço do Google por causa do espelho do Calendly, cria a agenda "Imova", compartilha com
-- esse e-mail SÓ PARA LER e mantém a cópia. A pessoa toca em "Adicionar" uma vez.
--   1. `app.google_agendas` perde a chave por pessoa: não há mais segredo de ninguém guardado.
--   2. Desligar, trocar de conta ou sair da equipe apaga a agenda INTEIRA no Google. O que falta
--      apagar mora em `app.google_agendas_a_apagar`, preenchida pelo gatilho da exclusão.
--   3. Quem trabalha é o robô, que pergunta (`google_agenda_pendencias`): saem a rotina do cron e
--      o endereço das Edge Functions, que deixam de existir.
--
-- O QUE NÃO MUDA: o que vai ao Google (`app.google_agenda_desejado`): nome, data, endereço e
-- código; nunca telefone nem e-mail. Continua cópia de ida (ADR-15), só da Imova.
--
-- A 20261230100000 foi ao ar em 29/12 sem tela: nenhuma pessoa ligou nada. Se houver linha, ela
-- é da forma antiga e sai, com a chave dela.
--
-- COMO DESFAZER: drop das funções google_agenda_* (public e app) e das tabelas app.google_agenda*;
-- delete de app_settings['google.agenda'].
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O Google Agenda de cada um é da Imova: nada muda neste banco.';
    return;
  end if;

  if exists (select 1 from cron.job where jobname = 'google_agenda_rotina') then
    perform cron.unschedule('google_agenda_rotina');
  end if;

  execute $ddl$
-- -------------------------------------------------------------------
-- 1. Sai a forma antiga
-- -------------------------------------------------------------------
drop function if exists app.google_agenda_rotina();
drop function if exists public.google_agenda_guardar(uuid, text, text, text);
drop function if exists public.google_agenda_enderecos();
drop function if exists public.google_agenda_credencial(uuid);
drop function if exists public.google_agenda_esquecer(uuid);
drop function if exists public.google_agenda_pedir();
drop function if exists public.google_agenda_pendencias(uuid, integer);
drop function if exists public.google_agenda_resultado(uuid, text, jsonb, uuid[], jsonb, text, text);

delete from app.google_agendas where to_jsonb(google_agendas) ? 'segredo_id';
drop trigger if exists google_agendas_apagar_chave on app.google_agendas;
drop function if exists app.google_agenda_apagar_chave();
alter table app.google_agendas drop column if exists segredo_id;
alter table app.google_agendas drop column if exists parada;
-- Nulo = o robô ainda não criou a agenda.
alter table app.google_agendas alter column calendario_id drop not null;
comment on table app.google_agendas is
  'Quem da equipe pediu a cópia das visitas e reuniões no Google Agenda (só Imova), e a agenda que o robô criou e compartilhou com o e-mail dela. Sem política de RLS: quem toca são as funções google_agenda_*.';

-- -------------------------------------------------------------------
-- 2. A agenda que ficou sem dono sai do Google
-- -------------------------------------------------------------------
create table if not exists app.google_agendas_a_apagar (
  calendario_id text primary key,
  desde         timestamptz not null default now(),
  tentativas    integer not null default 0,
  depois_de     timestamptz,
  erro          text check (char_length(erro) <= 500)
);
alter table app.google_agendas_a_apagar enable row level security;
revoke all on app.google_agendas_a_apagar from anon, authenticated;
comment on table app.google_agendas_a_apagar is
  'Agendas "Imova" que ainda existem no Google e não são mais de ninguém: o robô apaga e tira daqui.';

create or replace function app.google_agenda_sem_dono()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.calendario_id is not null then
    insert into app.google_agendas_a_apagar (calendario_id) values (old.calendario_id)
    on conflict do nothing;
  end if;
  return old;
end $$;
drop trigger if exists google_agendas_sem_dono on app.google_agendas;
create trigger google_agendas_sem_dono after delete on app.google_agendas
  for each row execute function app.google_agenda_sem_dono();

-- -------------------------------------------------------------------
-- 3. As portas da tela (a própria pessoa)
-- -------------------------------------------------------------------
create or replace function public.google_agenda_ligar(p_email text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not app.google_agenda_pode(auth.uid()) then
    raise exception 'Seu perfil não usa a Agenda.' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$' or char_length(v_email) > 320 then
    raise exception 'Confira o e-mail: falta alguma parte.' using errcode = '22023';
  end if;
  if exists (select 1 from app.google_agendas l where l.pessoa_id = auth.uid() and l.email = v_email) then
    return;
  end if;
  -- Outro e-mail: a agenda compartilhada com o antigo sai do Google.
  delete from app.google_agendas where pessoa_id = auth.uid();
  insert into app.google_agendas (pessoa_id, email) values (auth.uid(), v_email);
  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, new_data)
  select p.id, p.role::text, 'INSERT', 'google_agendas', p.id::text, jsonb_build_object('email', v_email)
    from public.profiles p where p.id = auth.uid();
end $$;

create or replace function public.google_agenda_desligar()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from app.google_agendas where pessoa_id = auth.uid();
  if found then
    insert into public.audit_log (actor_id, actor_role, action, table_name, row_id)
    select p.id, p.role::text, 'DELETE', 'google_agendas', p.id::text
      from public.profiles p where p.id = auth.uid();
  end if;
end $$;

create or replace function public.google_agenda_estado()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l       app.google_agendas%rowtype;
  v_lista jsonb;
begin
  if not app.google_agenda_pode(auth.uid()) then
    raise exception 'Seu perfil não usa a Agenda.' using errcode = '42501';
  end if;
  select * into l from app.google_agendas x where x.pessoa_id = auth.uid();
  if not found then
    -- O login do CRM já é uma conta Google: é o palpite do campo.
    return jsonb_build_object('ligada', false, 'sugestao', app.email_de(auth.uid()));
  end if;
  v_lista := app.google_agenda_lista(l.pessoa_id, 500);
  return jsonb_build_object(
    'ligada', true, 'email', l.email, 'alcance', l.alcance, 'calendario', l.calendario_id,
    -- Uma recusa solta se resolve sozinha; três seguidas, ou o robô sem criar a agenda em
    -- cinco minutos, a tela conta.
    'com_erro', l.tentativas >= 3
                or (l.calendario_id is null and l.ligada_em < now() - interval '5 minutes')
                or exists (select 1 from app.google_agenda_itens i
                            where i.pessoa_id = l.pessoa_id and i.tentativas >= 3),
    'copiados', (select count(*) from app.google_agenda_itens i
                  where i.pessoa_id = l.pessoa_id and i.marca is not null and i.fim >= now()),
    'pendentes', jsonb_array_length(v_lista -> 'gravar') + jsonb_array_length(v_lista -> 'apagar'));
end $$;
comment on function public.google_agenda_estado() is
  'A cópia da PRÓPRIA pessoa no Google Agenda, em linguagem de tela.';

-- -------------------------------------------------------------------
-- 4. As portas do robô (service_role)
-- -------------------------------------------------------------------
-- O trabalho da vez: agendas a criar, a copiar e a apagar.
create or replace function public.google_agenda_pendencias(p_limite integer default 20)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limite integer := greatest(1, least(coalesce(p_limite, 20), 200));
begin
  -- Quem saiu da equipe perde a agenda inteira.
  delete from app.google_agendas l where not app.google_agenda_pode(l.pessoa_id);
  delete from app.google_agenda_itens where fim < now() - interval '180 days';
  return jsonb_build_object(
    'criar', (select coalesce(jsonb_agg(jsonb_build_object('pessoa', l.pessoa_id, 'email', l.email)), '[]'::jsonb)
                from app.google_agendas l
               where l.calendario_id is null and (l.depois_de is null or l.depois_de <= now())),
    'copiar', (select coalesce(jsonb_agg(jsonb_build_object('pessoa', l.pessoa_id, 'calendario', l.calendario_id)
                                         || x.lista), '[]'::jsonb)
                 from app.google_agendas l
                 cross join lateral (select app.google_agenda_lista(l.pessoa_id, v_limite) as lista) x
                where l.calendario_id is not null and (l.depois_de is null or l.depois_de <= now())
                  and x.lista <> '{"gravar": [], "apagar": []}'::jsonb),
    'apagar', (select coalesce(jsonb_agg(a.calendario_id), '[]'::jsonb)
                 from app.google_agendas_a_apagar a
                where a.depois_de is null or a.depois_de <= now()));
end $$;

-- A agenda foi criada e compartilhada. Se nesse meio-tempo a pessoa desligou ou trocou de e-mail,
-- a agenda nova não é de ninguém e entra na fila para sair.
create or replace function public.google_agenda_criada(p_pessoa uuid, p_email text, p_calendario text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update app.google_agendas l
     set calendario_id = p_calendario, erro = null, tentativas = 0, depois_de = null
   where l.pessoa_id = p_pessoa and l.email = p_email and l.calendario_id is null;
  if found then return true; end if;
  insert into app.google_agendas_a_apagar (calendario_id) values (p_calendario) on conflict do nothing;
  return false;
end $$;

-- O que aconteceu com uma pessoa. `p_calendario` nulo: a criação falhou. `p_sumiu`: a agenda não
-- existe mais no Google, e o robô cria outra.
create or replace function public.google_agenda_resultado(
  p_pessoa uuid, p_calendario text, p_gravados jsonb default '[]', p_apagados uuid[] default '{}',
  p_falhas jsonb default '[]', p_erro text default null, p_sumiu boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Desligou ou trocou de e-mail no meio da passada: a resposta é de outra agenda e não vale.
  perform 1 from app.google_agendas l
    where l.pessoa_id = p_pessoa and l.calendario_id is not distinct from p_calendario for update;
  if not found then return; end if;

  insert into app.google_agenda_itens as i (pessoa_id, item_id, marca, fim)
  select p_pessoa, x.item_id, x.marca, x.fim
    from jsonb_to_recordset(p_gravados) as x (item_id uuid, marca text, fim timestamptz)
  on conflict (pessoa_id, item_id) do update
     set marca = excluded.marca, fim = excluded.fim, tentativas = 0, depois_de = null, erro = null;

  delete from app.google_agenda_itens where pessoa_id = p_pessoa and item_id = any (p_apagados);

  -- A falha de um item espera cada vez mais (até 1 h) e não segura os outros.
  insert into app.google_agenda_itens as i (pessoa_id, item_id, marca, fim, tentativas, depois_de, erro)
  select p_pessoa, x.item_id, null, coalesce(x.fim, now()), 1, now() + interval '1 minute', left(x.erro, 500)
    from jsonb_to_recordset(p_falhas) as x (item_id uuid, fim timestamptz, erro text)
  on conflict (pessoa_id, item_id) do update
     set tentativas = i.tentativas + 1, erro = excluded.erro,
         depois_de = now() + make_interval(mins => least(60, (2 ^ least(i.tentativas, 6))::int));

  if p_sumiu then
    delete from app.google_agenda_itens where pessoa_id = p_pessoa;
  end if;
  update app.google_agendas l
     set calendario_id = case when p_sumiu then null else l.calendario_id end,
         erro = left(p_erro, 500),
         tentativas = case when p_erro is null then 0 else l.tentativas + 1 end,
         depois_de = case when p_erro is null then null
                          else now() + make_interval(mins => least(60, (2 ^ least(l.tentativas, 6))::int)) end,
         copiou_em = case when p_erro is null then now() else l.copiou_em end
   where l.pessoa_id = p_pessoa;
end $$;

create or replace function public.google_agenda_apagada(p_calendario text, p_erro text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_erro is null then
    delete from app.google_agendas_a_apagar where calendario_id = p_calendario;
  else
    update app.google_agendas_a_apagar a
       set tentativas = a.tentativas + 1, erro = left(p_erro, 500),
           depois_de = now() + make_interval(mins => least(60, (2 ^ least(a.tentativas, 6))::int))
     where a.calendario_id = p_calendario;
  end if;
end $$;

revoke all on function app.google_agenda_sem_dono(), public.google_agenda_ligar(text), public.google_agenda_desligar(),
  public.google_agenda_estado(), public.google_agenda_pendencias(integer),
  public.google_agenda_criada(uuid, text, text),
  public.google_agenda_resultado(uuid, text, jsonb, uuid[], jsonb, text, boolean),
  public.google_agenda_apagada(text, text)
  from public, anon, authenticated;
grant execute on function public.google_agenda_ligar(text), public.google_agenda_desligar(),
  public.google_agenda_estado() to authenticated;
grant execute on function public.google_agenda_pendencias(integer), public.google_agenda_criada(uuid, text, text),
  public.google_agenda_resultado(uuid, text, jsonb, uuid[], jsonb, text, boolean),
  public.google_agenda_apagada(text, text) to service_role;
  $ddl$;

  update public.app_settings
     set value = value - 'funcao_url',
         description = 'O Google Agenda de cada pessoa (30/12/2026). crm_url: o endereço do CRM, para o link em cada evento.'
   where key = 'google.agenda';
end
$imova$;
