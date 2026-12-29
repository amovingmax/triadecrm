-- =====================================================================
-- As visitas e reuniões da Imova no Google Agenda de cada pessoa (30/12/2026)
-- =====================================================================
-- Pedido do dono (29/12): "dentro da aba de agenda deve ser possível a pessoa integrar com a
-- conta pessoal do Google Agenda, dessa forma toda visita e reunião que for marcada lá na
-- Imova chega no Google Agenda da pessoa que fez a integração".
--
-- O QUE MUDA:
--   1. Cada pessoa liga a PRÓPRIA conta Google, na Agenda. O CRM cria nela uma agenda
--      separada, "Imova", e só enxerga essa (escopo calendar.app.created): os compromissos
--      pessoais nunca são lidos.
--   2. `app.google_agenda_desejado`: o que deve estar lá. As mesmas visitas e reuniões que a
--      Agenda do CRM mostra, de toda a equipe ou só as da pessoa (`alcance`). Desmarcou,
--      excluiu a ficha ou mudou a hora: sai ou muda no Google também.
--   3. `app.google_agenda_rotina` (a cada minuto): havendo diferença, chama a Edge Function
--      google-agenda-rotina, que grava e apaga no Google e responde aqui.
--
-- O ADR-15 CONTINUA VALENDO: o CRM é o calendário e não lê nada do Google. É uma cópia de ida:
-- com o Google fora do ar, a Agenda funciona igual.
--
-- O QUE VAI AO GOOGLE: nome do cliente, data, endereço e código do imóvel, quem atende e o
-- link do CRM. Telefone e e-mail do cliente não vão, e ninguém é convidado (nenhum e-mail sai).
-- Quem deixa a equipe (`profiles.is_active`) para de receber, e o que era dos últimos 180 dias
-- em diante sai do Google da pessoa sozinho.
--
-- O QUE NÃO MUDA: o WhatsApp, o worker, o Calendly e o espelho "Ocupado" (20261111205000), que
-- é da empresa e não leva nome. Na KOMUNE nada entra.
--
-- PARA LIGAR: os segredos GOOGLE_AGENDA_CLIENT_ID e GOOGLE_AGENDA_CLIENT_SECRET nas Edge
-- Functions. Guia: docs/operacao/google-agenda-pessoal.md.
--
-- COMO DESFAZER: select cron.unschedule('google_agenda_rotina'); drop das funções
-- google_agenda_* (public e app); drop table app.google_agenda_itens, app.google_agendas;
-- delete from vault.secrets where name like 'google_agenda:%'; delete de
-- app_settings['google.agenda']. As agendas "Imova" ficam no Google de cada um.
-- =====================================================================

do $imova$
declare
  v_funcoes text;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O Google Agenda de cada um é da Imova: nada muda neste banco.';
    return;
  end if;

  execute $ddl$
-- -------------------------------------------------------------------
-- 1. A ligação de cada pessoa e o que já foi copiado
-- -------------------------------------------------------------------
create table if not exists app.google_agendas (
  pessoa_id     uuid primary key references public.profiles (id) on delete cascade,
  -- vault.secrets.id da chave de longa duração. A chave nunca aparece aqui.
  segredo_id    uuid not null,
  -- A conta Google que a pessoa escolheu: pode não ser a do login do CRM.
  email         text not null check (char_length(email) between 3 and 320),
  -- A agenda "Imova" que o CRM criou nessa conta.
  calendario_id text not null check (char_length(calendario_id) between 3 and 1024),
  alcance       text not null default 'todos' check (alcance in ('todos', 'meus')),
  -- De quando em diante copiar: o que já tinha passado ao ligar não vai.
  desde         timestamptz not null default now(),
  ligada_em     timestamptz not null default now(),
  -- Parou até a pessoa ligar de novo: ela tirou o acesso, ou apagou a agenda "Imova".
  parada        text check (parada in ('acesso_revogado', 'agenda_apagada')),
  copiou_em     timestamptz,
  erro          text check (char_length(erro) <= 500),
  tentativas    integer not null default 0,
  depois_de     timestamptz
);
alter table app.google_agendas enable row level security;
revoke all on app.google_agendas from anon, authenticated;
comment on table app.google_agendas is
  'A conta Google que cada pessoa da equipe ligou à Agenda (só Imova). A chave fica no Vault; aqui só o id. Sem política de RLS: quem toca são as funções google_agenda_*.';

create table if not exists app.google_agenda_itens (
  pessoa_id  uuid not null references app.google_agendas (pessoa_id) on delete cascade,
  item_id    uuid not null,
  -- O resumo do que está no Google; diferente do desejado = gravar de novo. Nulo = nunca gravou.
  marca      text,
  fim        timestamptz not null,
  tentativas integer not null default 0,
  depois_de  timestamptz,
  erro       text check (char_length(erro) <= 500),
  primary key (pessoa_id, item_id)
);
alter table app.google_agenda_itens enable row level security;
revoke all on app.google_agenda_itens from anon, authenticated;
comment on table app.google_agenda_itens is
  'O que o CRM já copiou para o Google Agenda de cada pessoa: uma linha por visita ou reunião. O evento no Google é o item_id sem hífens.';

-- A chave sai do Vault junto com a ligação, inclusive quando o perfil é apagado.
create or replace function app.google_agenda_apagar_chave()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.segredo_id;
  return old;
end $$;
drop trigger if exists google_agendas_apagar_chave on app.google_agendas;
create trigger google_agendas_apagar_chave after delete on app.google_agendas
  for each row execute function app.google_agenda_apagar_chave();

-- Quem pode ter a cópia: a equipe que vê a Agenda, enquanto estiver ativa.
create or replace function app.google_agenda_pode(p_pessoa uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p
                  where p.id = p_pessoa and p.is_active
                    and p.role in ('admin'::app.user_role, 'gestor'::app.user_role, 'sdr'::app.user_role))
$$;

-- -------------------------------------------------------------------
-- 2. O que deve estar no Google de uma pessoa
-- -------------------------------------------------------------------
-- A mesma régua da tela (`buscarCompromissos`): a tarefa é a espinha, a reunião dá a hora.
-- A reunião "a marcar" não vai, porque não tem hora; a visita sem hora combinada vai como dia
-- inteiro. O que foi fechado ANTES da hora não aconteceu naquela hora, e sai.
create or replace function app.google_agenda_desejado(p_pessoa uuid)
returns table (item_id uuid, inicio timestamptz, fim timestamptz, sem_hora boolean,
               da_pessoa boolean, titulo text, lugar text, descricao text, marca text)
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select l.pessoa_id, l.alcance, greatest(l.desde, now() - interval '180 days') as de,
           rtrim(coalesce((select s.value ->> 'crm_url' from public.app_settings s
                            where s.key = 'google.agenda'), ''), '/') as crm
      from app.google_agendas l
     where l.pessoa_id = p_pessoa and app.google_agenda_pode(l.pessoa_id)
  ), c as (
    select t.id, t.status, t.completed_at, t.assignee_id, g.pessoa_id, g.de, g.crm,
           t.kind = 'visit'::app.task_kind as visita,
           t.kind = 'visit'::app.task_kind and t.origin not in ('manual', 'calendly') as sem_hora,
           o.name as cliente,
           coalesce(r.inicio, t.due_at) as inicio,
           coalesce(r.fim, ca.fim,
                    t.due_at + make_interval(mins => case when t.kind = 'visit'::app.task_kind
                      then coalesce((app.reuniao_config() ->> 'duracao_visita_min')::int, 45)
                      else coalesce((app.reuniao_config() ->> 'duracao_min')::int, 40) end)) as fim,
           case when t.kind = 'visit'::app.task_kind then coalesce(vi.endereco, ca.local)
                else coalesce(r.link, r.local, ca.link, ca.local) end as lugar,
           nullif(concat_ws(', ', vi.codigo, nullif(btrim(a.titulo), '')), '') as imovel,
           nullif(btrim(p.full_name), '') as atende
      from g
      join public.tasks t
        on t.kind in ('meeting'::app.task_kind, 'visit'::app.task_kind)
       and t.status in ('todo'::app.task_status, 'doing'::app.task_status, 'done'::app.task_status)
       and t.due_at is not null
       and t.assignee_id is not null
       and (g.alcance = 'todos' or t.assignee_id = g.pessoa_id)
      join public.organizations o on o.id = t.organization_id and o.deleted_at is null
      left join public.profiles p on p.id = t.assignee_id
      left join public.deals d on d.id = t.deal_id
      left join lateral (select r1.inicio, r1.fim, r1.link, r1.local
                           from public.reunioes r1
                          where r1.task_id = t.id and r1.dono_id = t.assignee_id
                            and r1.estado in ('a_confirmar', 'marcada', 'confirmada', 'realizada', 'nao_compareceu')
                          order by r1.criada_em desc limit 1) r on true
      left join lateral (select ca1.fim, ca1.local, ca1.link
                           from public.calendly_agendamentos ca1
                          where ca1.task_id = t.id and t.origin = 'calendly'
                          limit 1) ca on true
      left join public.visita_imoveis vi on vi.task_id = t.id
      left join public.anuncios a on a.id = vi.anuncio_id
     where t.kind = 'visit'::app.task_kind
        or r.inicio is not null
        or (not exists (select 1 from public.reunioes r2 where r2.task_id = t.id)
            and (t.origin = 'calendly'
                 or exists (select 1 from public.stages st
                             where st.id = d.stage_id
                               and exists (select 1
                                             from jsonb_array_elements(coalesce(st.required_fields, '[]'::jsonb)) e
                                            where e.value ->> 'field' = 'meeting_at'))))
  ), h as (
    -- A visita sem hora ocupa o dia, de meia-noite a meia-noite em Natal.
    select c.*,
           case when c.sem_hora
                then date_trunc('day', c.inicio at time zone 'America/Fortaleza') at time zone 'America/Fortaleza'
                else c.inicio end as de_hora,
           case when c.sem_hora
                then (date_trunc('day', c.inicio at time zone 'America/Fortaleza') + interval '1 day')
                       at time zone 'America/Fortaleza'
                else c.fim end as ate_hora
      from c
  ), e as (
    select h.id, h.de_hora, h.ate_hora, h.sem_hora, h.assignee_id = h.pessoa_id as da_pessoa,
           left(case when not h.visita then 'Reunião: '
                     when h.sem_hora then 'Visita sem hora: '
                     else 'Visita: ' end
                || h.cliente
                || case when h.assignee_id <> h.pessoa_id and h.atende is not null
                        then ' (' || split_part(h.atende, ' ', 1) || ')' else '' end, 300) as titulo,
           left(nullif(btrim(h.lugar), ''), 500) as lugar,
           concat_ws(E'\n',
             'Imóvel: ' || h.imovel,
             'Quem atende: ' || h.atende,
             case when h.crm <> '' then
               'Abrir no CRM: ' || h.crm || '/agenda?dia='
               || to_char(h.de_hora at time zone 'America/Fortaleza', 'YYYY-MM-DD')
               || case when h.assignee_id <> h.pessoa_id then '&pessoa=' || h.assignee_id else '' end end,
             'Cópia do CRM: o que mudar aqui não muda lá.') as descricao
      from h
     where h.ate_hora >= h.de
       and h.de_hora < now() + interval '365 days'
       and (h.status <> 'done'::app.task_status
            or h.completed_at >= h.de_hora - interval '30 minutes')
  )
  select e.id, e.de_hora, e.ate_hora, e.sem_hora, e.da_pessoa, e.titulo, e.lugar, e.descricao,
         md5(jsonb_build_array(extract(epoch from e.de_hora), extract(epoch from e.ate_hora), e.sem_hora,
                               e.da_pessoa, e.titulo, e.lugar, e.descricao)::text)
    from e
$$;
comment on function app.google_agenda_desejado(uuid) is
  'As visitas e reuniões que devem estar na agenda "Imova" do Google de uma pessoa: as da equipe ou só as dela, de quando ela ligou (no máximo 180 dias atrás) até um ano à frente. Vazio para quem saiu da equipe.';

-- O que falta gravar e o que sobrou para apagar. O que passou dos 180 dias fica no Google como
-- história: não entra em nenhuma das duas listas.
create or replace function app.google_agenda_lista(p_pessoa uuid, p_limite integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as materialized (
    select * from app.google_agenda_desejado(p_pessoa)
  ), gravar as (
    select d.* from d
      left join app.google_agenda_itens i on i.pessoa_id = p_pessoa and i.item_id = d.item_id
     where i.marca is distinct from d.marca
       and (i.depois_de is null or i.depois_de <= now())
     order by d.fim < now(), d.inicio
     limit p_limite
  ), apagar as (
    select i.item_id from app.google_agenda_itens i
     where i.pessoa_id = p_pessoa
       and i.fim >= now() - interval '180 days'
       and not exists (select 1 from d where d.item_id = i.item_id)
       and (i.depois_de is null or i.depois_de <= now())
     limit p_limite
  )
  select jsonb_build_object(
    'gravar', coalesce((select jsonb_agg(jsonb_build_object(
                 'item_id', g.item_id, 'evento_id', replace(g.item_id::text, '-', ''), 'marca', g.marca,
                 'inicio', g.inicio, 'fim', g.fim, 'da_pessoa', g.da_pessoa,
                 -- Dia inteiro: o Google quer a data, com o fim no dia seguinte.
                 'dia', case when g.sem_hora then to_char(g.inicio at time zone 'America/Fortaleza', 'YYYY-MM-DD') end,
                 'ate', case when g.sem_hora then to_char(g.fim at time zone 'America/Fortaleza', 'YYYY-MM-DD') end,
                 'titulo', g.titulo, 'lugar', g.lugar, 'descricao', g.descricao)
                 order by g.inicio) from gravar g), '[]'::jsonb),
    'apagar', coalesce((select jsonb_agg(jsonb_build_object(
                 'item_id', a.item_id, 'evento_id', replace(a.item_id::text, '-', ''))) from apagar a), '[]'::jsonb))
$$;

-- -------------------------------------------------------------------
-- 3. As portas da Edge Function (service_role)
-- -------------------------------------------------------------------
create or replace function public.google_agenda_guardar(
  p_pessoa uuid, p_chave text, p_email text, p_calendario text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nome    text := 'google_agenda:' || p_pessoa::text;
  v_segredo uuid;
begin
  if not app.google_agenda_pode(p_pessoa) then
    raise exception 'Esta pessoa não usa a Agenda do CRM.' using errcode = '42501';
  end if;
  if nullif(btrim(p_chave), '') is null then
    raise exception 'O Google não mandou a chave de longa duração.' using errcode = '22023';
  end if;

  select s.id into v_segredo from vault.secrets s where s.name = v_nome;
  if v_segredo is null then
    v_segredo := vault.create_secret(p_chave, v_nome, 'Google Agenda de uma pessoa da equipe');
  else
    perform vault.update_secret(v_segredo, p_chave);
  end if;

  -- Agenda nova no Google: começa vazia, então tudo vai de novo.
  delete from app.google_agenda_itens i
   using app.google_agendas l
   where l.pessoa_id = p_pessoa and i.pessoa_id = p_pessoa and l.calendario_id <> p_calendario;

  insert into app.google_agendas as l (pessoa_id, segredo_id, email, calendario_id)
  values (p_pessoa, v_segredo, lower(btrim(p_email)), p_calendario)
  on conflict (pessoa_id) do update
     set segredo_id = excluded.segredo_id, email = excluded.email, ligada_em = now(),
         desde = case when l.calendario_id = excluded.calendario_id then l.desde else now() end,
         calendario_id = excluded.calendario_id,
         parada = null, erro = null, tentativas = 0, depois_de = null;

  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, new_data)
  select p_pessoa, p.role::text, 'INSERT', 'google_agendas', p_pessoa::text,
         jsonb_build_object('email', lower(btrim(p_email)))
    from public.profiles p where p.id = p_pessoa;
end $$;

-- Para onde o Google volta e onde fica o CRM.
create or replace function public.google_agenda_enderecos()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select s.value from public.app_settings s where s.key = 'google.agenda'
$$;

create or replace function public.google_agenda_credencial(p_pessoa uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('chave', s.decrypted_secret, 'email', l.email, 'calendario', l.calendario_id)
    from app.google_agendas l
    join vault.decrypted_secrets s on s.id = l.segredo_id
   where l.pessoa_id = p_pessoa
$$;

create or replace function public.google_agenda_esquecer(p_pessoa uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from app.google_agendas where pessoa_id = p_pessoa;
  if found then
    insert into public.audit_log (actor_id, actor_role, action, table_name, row_id)
    select p_pessoa, p.role::text, 'DELETE', 'google_agendas', p_pessoa::text
      from public.profiles p where p.id = p_pessoa;
  end if;
end $$;

-- O trabalho da vez: uma linha por pessoa que tem o que gravar ou apagar.
create or replace function public.google_agenda_pendencias(p_pessoa uuid default null, p_limite integer default 40)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lista jsonb;
begin
  delete from app.google_agenda_itens where fim < now() - interval '180 days';
  select coalesce(jsonb_agg(jsonb_build_object('pessoa', l.pessoa_id, 'chave', s.decrypted_secret,
                                               'calendario', l.calendario_id) || x.lista), '[]'::jsonb)
    into v_lista
    from app.google_agendas l
    join vault.decrypted_secrets s on s.id = l.segredo_id
    cross join lateral (select app.google_agenda_lista(l.pessoa_id, greatest(1, least(p_limite, 200))) as lista) x
   where (p_pessoa is null or l.pessoa_id = p_pessoa)
     and l.parada is null
     and (l.depois_de is null or l.depois_de <= now())
     and x.lista <> '{"gravar": [], "apagar": []}'::jsonb;
  return v_lista;
end $$;

-- O que aconteceu no Google. O calendário vai junto: se a pessoa desligou ou trocou de conta no
-- meio da passada, a resposta é de outra agenda e não vale.
create or replace function public.google_agenda_resultado(
  p_pessoa uuid, p_calendario text, p_gravados jsonb default '[]', p_apagados uuid[] default '{}',
  p_falhas jsonb default '[]', p_erro text default null, p_parada text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from app.google_agendas l
    where l.pessoa_id = p_pessoa and l.calendario_id = p_calendario for update;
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

  update app.google_agendas l
     set parada = p_parada,
         erro = left(p_erro, 500),
         tentativas = case when p_erro is null then 0 else l.tentativas + 1 end,
         depois_de = case when p_erro is null then null
                          else now() + make_interval(mins => least(60, (2 ^ least(l.tentativas, 6))::int)) end,
         copiou_em = case when p_erro is null and p_parada is null then now() else l.copiou_em end
   where l.pessoa_id = p_pessoa;
end $$;

-- -------------------------------------------------------------------
-- 4. As portas da tela (a própria pessoa)
-- -------------------------------------------------------------------
-- Quem está logado e pode ligar. A Edge Function chama com a sessão da pessoa.
create or replace function public.google_agenda_pedir()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.google_agenda_pode(auth.uid()) then
    raise exception 'Seu perfil não usa a Agenda.' using errcode = '42501';
  end if;
  return auth.uid();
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
  if not found then return jsonb_build_object('ligada', false); end if;
  v_lista := app.google_agenda_lista(l.pessoa_id, 500);
  return jsonb_build_object(
    'ligada', true, 'email', l.email, 'alcance', l.alcance, 'parada', l.parada,
    -- Uma recusa solta se resolve sozinha em um minuto; três seguidas, a tela conta.
    'com_erro', l.tentativas >= 3
                or exists (select 1 from app.google_agenda_itens i
                            where i.pessoa_id = l.pessoa_id and i.tentativas >= 3),
    'copiados', (select count(*) from app.google_agenda_itens i
                  where i.pessoa_id = l.pessoa_id and i.marca is not null and i.fim >= now()),
    'pendentes', jsonb_array_length(v_lista -> 'gravar') + jsonb_array_length(v_lista -> 'apagar'));
end $$;
comment on function public.google_agenda_estado() is
  'A ligação da PRÓPRIA pessoa com o Google Agenda, em linguagem de tela. Nunca devolve a chave.';

create or replace function public.google_agenda_alcance(p_alcance text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_alcance is null or p_alcance not in ('todos', 'meus') then
    raise exception 'Escolha todas as visitas e reuniões ou só as suas.' using errcode = '22023';
  end if;
  update app.google_agendas set alcance = p_alcance where pessoa_id = auth.uid();
  if not found then
    raise exception 'Seu Google Agenda não está ligado.' using errcode = 'P0002';
  end if;
  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, new_data)
  select p.id, p.role::text, 'UPDATE', 'google_agendas', p.id::text, jsonb_build_object('alcance', p_alcance)
    from public.profiles p where p.id = auth.uid();
end $$;

-- -------------------------------------------------------------------
-- 5. A cada minuto
-- -------------------------------------------------------------------
create or replace function app.google_agenda_rotina()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url text;
begin
  -- Quem saiu da equipe: primeiro os eventos saem do Google (a lista dela fica vazia e tudo vira
  -- "apagar"); sem mais nada lá, ou sem acesso, a chave é esquecida.
  perform public.google_agenda_esquecer(l.pessoa_id)
     from app.google_agendas l
    where not app.google_agenda_pode(l.pessoa_id)
      and (l.parada is not null
           or not exists (select 1 from app.google_agenda_itens i
                           where i.pessoa_id = l.pessoa_id and i.fim >= now() - interval '180 days'));

  if not exists (select 1 from app.google_agendas l
                  where l.parada is null and (l.depois_de is null or l.depois_de <= now())
                    and app.google_agenda_lista(l.pessoa_id, 1) <> '{"gravar": [], "apagar": []}'::jsonb) then
    return jsonb_build_object('chamou', false);
  end if;
  select s.value ->> 'funcao_url' into v_url from public.app_settings s where s.key = 'google.agenda';
  if v_url is null or v_url !~ '^https?://[A-Za-z0-9.:_-]+(/[A-Za-z0-9/_-]*)?$' then
    return jsonb_build_object('chamou', false, 'motivo', 'sem_url');
  end if;
  perform net.http_post(url := rtrim(v_url, '/') || '/google-agenda-rotina',
                        headers := jsonb_build_object('Content-Type', 'application/json'),
                        body := '{}'::jsonb, timeout_milliseconds := 55000);
  return jsonb_build_object('chamou', true);
end $$;

revoke all on function app.google_agenda_apagar_chave(), app.google_agenda_pode(uuid),
  app.google_agenda_desejado(uuid), app.google_agenda_lista(uuid, integer), app.google_agenda_rotina()
  from public, anon, authenticated;
revoke all on function public.google_agenda_guardar(uuid, text, text, text), public.google_agenda_enderecos(),
  public.google_agenda_credencial(uuid),
  public.google_agenda_esquecer(uuid), public.google_agenda_pendencias(uuid, integer),
  public.google_agenda_resultado(uuid, text, jsonb, uuid[], jsonb, text, text),
  public.google_agenda_pedir(), public.google_agenda_estado(), public.google_agenda_alcance(text)
  from public, anon, authenticated;
grant execute on function public.google_agenda_guardar(uuid, text, text, text), public.google_agenda_enderecos(),
  public.google_agenda_credencial(uuid),
  public.google_agenda_esquecer(uuid), public.google_agenda_pendencias(uuid, integer),
  public.google_agenda_resultado(uuid, text, jsonb, uuid[], jsonb, text, text)
  to service_role;
grant execute on function public.google_agenda_pedir(), public.google_agenda_estado(),
  public.google_agenda_alcance(text) to authenticated;
  $ddl$;

  -- O endereço das funções é o mesmo que o direct do Instagram já usa.
  select s.value ->> 'funcao_url' into v_funcoes from public.app_settings s where s.key = 'instagram.direct';
  insert into public.app_settings (key, value, description) values
    ('google.agenda',
     jsonb_build_object('funcao_url', v_funcoes, 'crm_url', 'https://imova-crm.vercel.app'),
     'O Google Agenda de cada pessoa (30/12/2026). funcao_url: as Edge Functions deste projeto (…/functions/v1); crm_url: o endereço do CRM, para o link em cada evento e a volta do Google.')
  on conflict (key) do nothing;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('google_agenda_rotina', '* * * * *', $cron$select app.google_agenda_rotina()$cron$);
  end if;
end
$imova$;
