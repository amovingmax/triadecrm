-- =====================================================================
-- Dias de visita — só na Imova (22/12/2026)
--
-- O DEFEITO. Em 30 dias chegaram 58 clientes, 55 conversaram e 1 marcou visita. Quem
-- pergunta por um terreno ouve "vou verificar a agenda": não existe um dia aberto para
-- oferecer. E ninguém vê, num lugar só, quem já demonstrou interesse naquele terreno.
-- Por Pipa passaram 35 pessoas desde 03/12, 12 delas quentes ou mornas.
--
-- O QUE ENTRA:
--   1. `public.visita_dias` (o dia, os horários, quantos por horário, quem atende e um
--      recado para o convite), `visita_dia_imoveis` (os imóveis daquele dia) e
--      `visita_dia_chamados` (quem já foi chamado, e quem disse que não pode);
--   2. as visitas do dia NÃO moram aqui: são as mesmas tarefas de visita da Agenda,
--      achadas pelo dia e pelo imóvel. A visita marcada por qualquer caminho (o pedido
--      que a IA anotou, o Calendly, "Novo compromisso") ocupa o horário dela;
--   3. `public.visita_dia_quem_chamar`: os clientes ligados aos imóveis do dia (o
--      interesse lido, o anúncio da Meta por onde chegaram, o pedido de visita), em
--      quatro grupos, sem quem já tem visita, não tem interesse ou pediu para sair;
--   4. `public.visita_dia_chamar`: devolve o convite pronto, com os horários livres.
--      A pessoa lê, muda e envia pela conversa: NADA é enviado por aqui;
--   5. `public.visita_dia_marcar`: põe o cliente num horário, na agenda de quem atende
--      o dia, mesmo que outra pessoa marque;
--   6. o pedido de visita aprovado num horário do dia entra nele
--      (`visita_pedido_decidir`), e o aviso do pedido mostra os horários livres
--      (`public.visita_horarios_abertos`);
--   7. "Para decidir", no Meu dia: o dia aberto com horário livre e gente por chamar;
--   8. o dia ocupa a agenda de quem atende (`app.agenda_ocupada`): o Calendly não
--      oferece uma reunião para quem está no terreno.
--
-- O QUE NÃO MUDA: sábado, domingo e feriado continuam sem visita (30/09/2026); a IA não
-- marca nem oferece dia; o WhatsApp não é tocado; a KOMUNE não ganha nada.
--
-- COMO DESFAZER: tirar os trechos marcados "dias de visita" de
-- public.visita_pedido_decidir, public.para_decidir e app.agenda_ocupada; drop das
-- funções public.visita_dia*, public.visita_horarios_abertos e app.visita_dia*; drop
-- das tabelas public.visita_dia_chamados, visita_dia_imoveis e visita_dias.
-- =====================================================================

do $x$
declare
  t        record;
  v_def    text;
  v_n      int;
  v_funcao text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Os dias de visita são só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. As tabelas
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.visita_dias (
  id             uuid primary key default gen_random_uuid(),
  dia            date not null,
  -- Quando cada visita começa, no relógio de Natal, em ordem.
  horarios       time[] not null,
  por_horario    smallint not null default 1,
  responsavel_id uuid references public.profiles (id) on delete set null,
  -- Uma frase que entra no convite ("Agora são 6 lotes, a partir de 1.072 m²").
  recado         text,
  criado_por     uuid references public.profiles (id) on delete set null,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  cancelado_em   timestamptz,
  cancelado_por  uuid references public.profiles (id) on delete set null,
  constraint visita_dias_horarios_check
    check (cardinality(horarios) between 1 and 12 and array_position(horarios, null) is null),
  constraint visita_dias_por_horario_check check (por_horario between 1 and 6),
  constraint visita_dias_recado_check check (recado is null or char_length(recado) between 1 and 300)
)
  $ddl$;
  execute $c$comment on table public.visita_dias is
    'Dia de visita aberto pela equipe: os horários e quem atende. As visitas são as tarefas da Agenda (22/12/2026, Imova).'$c$;

  execute $ddl$
create table if not exists public.visita_dia_imoveis (
  dia_id     uuid not null references public.visita_dias (id) on delete cascade,
  anuncio_id uuid not null references public.anuncios (id) on delete cascade,
  primary key (dia_id, anuncio_id)
)
  $ddl$;
  execute $c$comment on table public.visita_dia_imoveis is
    'Os imóveis que a equipe mostra naquele dia de visita (22/12/2026, Imova).'$c$;

  execute $ddl$
create table if not exists public.visita_dia_chamados (
  dia_id          uuid not null references public.visita_dias (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  situacao        text not null default 'chamado',
  em              timestamptz not null default now(),
  por             uuid references public.profiles (id) on delete set null,
  primary key (dia_id, conversation_id),
  constraint visita_dia_chamados_situacao_check check (situacao in ('chamado', 'nao_pode'))
)
  $ddl$;
  execute $c$comment on table public.visita_dia_chamados is
    'Quem a equipe chamou para o dia de visita, e quem disse que não pode nesse dia (22/12/2026, Imova).'$c$;

  execute 'create unique index if not exists visita_dias_um_por_pessoa on public.visita_dias (responsavel_id, dia) where cancelado_em is null';
  execute 'create index if not exists visita_dias_abertos on public.visita_dias (dia) where cancelado_em is null';
  execute 'create index if not exists visita_dias_criado_por on public.visita_dias (criado_por)';
  execute 'create index if not exists visita_dias_cancelado_por on public.visita_dias (cancelado_por)';
  execute 'create index if not exists visita_dia_imoveis_anuncio on public.visita_dia_imoveis (anuncio_id)';
  execute 'create index if not exists visita_dia_chamados_conversa on public.visita_dia_chamados (conversation_id)';
  execute 'create index if not exists visita_dia_chamados_por on public.visita_dia_chamados (por)';

  for t in select unnest(array['visita_dias', 'visita_dia_imoveis', 'visita_dia_chamados']) as tabela loop
    execute format('alter table public.%I enable row level security', t.tabela);
    execute format('drop policy if exists %I on public.%I', t.tabela || '_select', t.tabela);
    execute format('create policy %I on public.%I for select to authenticated using ((select app.sees_all()))',
                   t.tabela || '_select', t.tabela);
    -- Quem escreve são as funções, que conferem quem pode.
    execute format('revoke all on public.%I from anon, authenticated', t.tabela);
    execute format('grant select on public.%I to authenticated', t.tabela);
    execute format('drop trigger if exists %I on public.%I', 'audit_' || t.tabela, t.tabela);
    execute format('create trigger %I after insert or delete or update on public.%I for each row execute function app.audit()',
                   'audit_' || t.tabela, t.tabela);
  end loop;

  -- -------------------------------------------------------------------
  -- 2. O que o dia diz de si
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.visita_duracao()
returns interval
language sql
stable
set search_path = ''
as $$
  select make_interval(mins => coalesce((app.reuniao_config() ->> 'duracao_visita_min')::int, 45))
$$
  $ddl$;

  execute $ddl$
create or replace function app.visita_dia_lugar(p_dia uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- "o terreno em Pipa", "os terrenos em Pipa": como o cliente reconhece, sem o código
  -- do anúncio (17/12/2026: o código nunca vai ao cliente).
  with a as (
    select x.id, x.tipo::text as tipo, nullif(btrim(x.bairro), '') as bairro
      from public.visita_dia_imoveis di
      join public.anuncios x on x.id = di.anuncio_id
     where di.dia_id = p_dia
  ), g as (
    select a.tipo, a.bairro, count(*) as n, min(a.id::text)::uuid as um from a group by 1, 2
  ), f as (
    select g.bairro,
           case when g.n = 1 then app.visita_pedido_imovel(g.um)
                else case g.tipo when 'terreno' then 'os terrenos' when 'casa' then 'as casas'
                                 when 'apartamento' then 'os apartamentos' when 'sala_comercial' then 'as salas'
                                 when 'loja' then 'as lojas' else 'os imóveis' end
                     || coalesce(' em ' || g.bairro, '') end as frase
      from g
  )
  select case when count(*) > 1
              then string_agg(f.frase, ', ' order by f.frase) filter (where f.frase <> u.ultima) || ' e ' || max(u.ultima)
              else max(f.frase) end
    from f cross join (select max(f2.frase) as ultima from f f2) u
$$
  $ddl$;

  execute $ddl$
create or replace function app.visita_dia_bairros(p_dia uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(b.bairro, ' e ' order by b.bairro)
    from (select distinct coalesce(nullif(btrim(x.bairro), ''), x.codigo) as bairro
            from public.visita_dia_imoveis di
            join public.anuncios x on x.id = di.anuncio_id
           where di.dia_id = p_dia) b
$$
  $ddl$;

  execute $ddl$
create or replace function app.visita_dia_visitas(p_dia uuid)
returns table (task_id uuid, organization_id uuid, conversation_id uuid, inicio timestamptz, hora time,
               no_horario time, estado text, dono_id uuid, titulo text, resultado text)
language sql
stable
security definer
set search_path = ''
as $$
  -- As visitas da Agenda naquele dia, nos imóveis dele. A visita sem imóvel conta
  -- quando é de quem atende o dia.
  select v.task_id, v.organization_id, v.conversation_id, v.inicio, l.hora,
         (select max(h.hora) from unnest(d.horarios) as h(hora)
           where h.hora <= l.hora and l.hora < h.hora + app.visita_duracao()),
         v.estado, v.dono_id, v.titulo, vr.resultado
    from public.visita_dias d
    join app.visitas_todas v
      on v.inicio >= (d.dia::timestamp at time zone 'America/Fortaleza')
     and v.inicio < ((d.dia + 1)::timestamp at time zone 'America/Fortaleza')
   cross join lateral (select (v.inicio at time zone 'America/Fortaleza')::time as hora) l
    left join public.visita_imoveis vi on vi.task_id = v.task_id
    left join public.visita_resultados vr on vr.task_id = v.task_id
   where d.id = p_dia
     and v.formato = 'presencial'
     and v.estado <> 'cancelada'
     and case when vi.anuncio_id is not null
              then exists (select 1 from public.visita_dia_imoveis di
                            where di.dia_id = d.id and di.anuncio_id = vi.anuncio_id)
              else vi.task_id is null and v.dono_id = d.responsavel_id end
$$
  $ddl$;

  execute $ddl$
create or replace function app.visita_dia_horarios(p_dia uuid)
returns table (hora time, inicio timestamptz, marcadas int, livres int, ocupado text)
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select * from public.visita_dias where id = p_dia),
  vis as materialized (select * from app.visita_dia_visitas(p_dia))
  select h.hora, i.inicio, m.n::int,
         case when d.cancelado_em is not null or i.inicio <= now() or o.titulo is not null then 0
              else greatest(0, d.por_horario - m.n)::int end,
         o.titulo
    from d
   cross join lateral unnest(d.horarios) as h(hora)
   cross join lateral (select (d.dia + h.hora) at time zone 'America/Fortaleza' as inicio) i
   cross join lateral (select count(*) as n from vis where vis.no_horario = h.hora) m
    -- Outro compromisso de quem atende, que não é visita deste dia.
    left join lateral (
      select a.titulo
        from app.agenda_ocupada(d.responsavel_id, i.inicio, i.inicio + app.visita_duracao()) a
       where a.item_id <> d.id
         and not exists (select 1 from vis where vis.task_id = a.item_id)
       order by a.inicio limit 1) o on true
   order by h.hora
$$
  $ddl$;

  execute $ddl$
create or replace function app.visita_dia_do_horario(p_anuncio uuid, p_quando timestamptz)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  -- O dia aberto que tem ESSE horário para ESSE imóvel. Sem imóvel (o cliente não
  -- disse qual), só quando um dia só serve.
  with s as (
    select d.id
      from public.visita_dias d
     where d.cancelado_em is null
       and d.dia = (p_quando at time zone 'America/Fortaleza')::date
       and (p_quando at time zone 'America/Fortaleza')::time = any (d.horarios)
       and (p_anuncio is null
            or exists (select 1 from public.visita_dia_imoveis di
                        where di.dia_id = d.id and di.anuncio_id = p_anuncio))
  )
  select case when count(*) = 1 or p_anuncio is not null then min(s.id::text)::uuid end from s
$$
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. Pôr alguém num horário
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.visita_dia_encaixar(p_dia uuid, p_organization_id uuid, p_inicio timestamptz, p_anuncio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
-- A visita na agenda de quem atende o dia. `visita_marcar` não serve: ela só deixa
-- marcar para si ou para quem se acompanha, e um admin não acompanha outro admin.
-- Quem abriu o dia já pôs essa pessoa nele.
declare
  d         public.visita_dias%rowtype;
  h         record;
  v_anuncio uuid;
  v_nome    text;
  v_titulo  text;
  v_task    uuid;
begin
  if auth.uid() is null or not app.can_write() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into d from public.visita_dias where id = p_dia for update;
  if not found or d.cancelado_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'dia_fechado');
  end if;
  if d.responsavel_id is null
     or not exists (select 1 from public.profiles p where p.id = d.responsavel_id and p.is_active) then
    return jsonb_build_object('ok', false, 'motivo', 'sem_responsavel');
  end if;
  if p_organization_id is null or not app.org_is_visible(p_organization_id) then
    return jsonb_build_object('ok', false, 'motivo', 'sem_ficha');
  end if;
  if app.is_suppressed_target(p_organization_id, null) then
    return jsonb_build_object('ok', false, 'motivo', 'suprimido');
  end if;
  if p_inicio is null or p_inicio <= now() then
    return jsonb_build_object('ok', false, 'motivo', 'no_passado');
  end if;
  if not app.eh_dia_util(d.dia) then
    return jsonb_build_object('ok', false, 'motivo', 'dia_nao_util');
  end if;
  -- A mesma chave de `visita_marcar`: duas pessoas não ocupam o mesmo horário juntas.
  perform pg_advisory_xact_lock(hashtextextended(d.responsavel_id::text || d.dia::text, 0));

  if exists (select 1 from app.visita_dia_visitas(d.id) v where v.organization_id = p_organization_id) then
    return jsonb_build_object('ok', false, 'motivo', 'ja_marcado');
  end if;
  select * into h from app.visita_dia_horarios(d.id) x where x.inicio = p_inicio;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'horario_fora_do_dia');
  end if;
  if h.livres <= 0 then
    return jsonb_build_object('ok', false,
             'motivo', case when h.ocupado is not null then 'horario_ocupado' else 'horario_cheio' end,
             'conflitos', case when h.ocupado is not null
                               then jsonb_build_array(jsonb_build_object('tipo', 'visita', 'titulo', h.ocupado, 'inicio', p_inicio))
                               else '[]'::jsonb end);
  end if;

  select a.id into v_anuncio
    from public.visita_dia_imoveis di
    join public.anuncios a on a.id = di.anuncio_id
   where di.dia_id = d.id
   order by (a.id = p_anuncio_id) desc nulls last, a.codigo
   limit 1;

  select o.name into v_nome from public.organizations o where o.id = p_organization_id;
  v_titulo := 'Visita: ' || coalesce(v_nome, 'cliente');
  insert into public.tasks (title, kind, status, priority, due_at, assignee_id, created_by, organization_id, origin)
  values (v_titulo, 'visit'::app.task_kind, 'todo'::app.task_status, 2, p_inicio, d.responsavel_id, auth.uid(),
          p_organization_id, 'manual')
  returning id into v_task;
  if v_anuncio is not null then
    perform app.visita_imovel_gravar(v_task, v_anuncio, (select a.codigo from public.anuncios a where a.id = v_anuncio),
              coalesce(app.anuncio_endereco(v_anuncio), app.visita_dia_lugar(d.id), 'Endereço a confirmar'), 'crm', auth.uid());
  end if;
  if d.responsavel_id <> auth.uid() then
    insert into public.agenda_avisos (dono_id, marcado_por, tipo, task_id, titulo, quando)
    values (d.responsavel_id, auth.uid(), 'visita', v_task, v_titulo, p_inicio);
  end if;
  return jsonb_build_object('ok', true, 'task_id', v_task, 'dono_id', d.responsavel_id, 'inicio', p_inicio,
                            'fim', p_inicio + app.visita_duracao(), 'dia_id', d.id, 'anuncio_id', v_anuncio);
end $$
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. Quem chamar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.visita_dia_interessados(p_dia uuid)
returns table (conversation_id uuid, organization_id uuid, grupo int, temperatura text, motivos text[],
               frase text, frase_em timestamptz, ultima_em timestamptz, janela_ate timestamptz,
               anuncio_id uuid, pedido_pendente boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select x.* from public.visita_dias x where x.id = p_dia),
  im as materialized (
    select a.id, a.codigo from public.visita_dia_imoveis di
      join public.anuncios a on a.id = di.anuncio_id where di.dia_id = p_dia
  ),
  cods as (select coalesce(array_agg(im.codigo), '{}') as c from im),
  -- De onde se sabe que a pessoa olhou um imóvel do dia. O interesse lido na conversa
  -- pega poucos: quem chegou pelo anúncio da Meta também entra.
  sinais as (
    select i.conversation_id, i.codigo, i.nivel, 1 as forca
      from app.imova_interesses() i where i.codigo in (select im.codigo from im)
    union all
    select v.conversation_id, im.codigo, null, 0
      from public.visita_pedidos v join im on im.id = v.anuncio_id
    union all
    select r.conversation_id, r.detalhes ->> 'imovel', null, 2
      from public.ia_respostas r where r.detalhes ->> 'imovel' in (select im.codigo from im)
    union all
    select p.conversation_id, null, null, 3
      from public.anuncio_da_meta_pessoas p
      join public.anuncios_da_meta m on m.anuncio_id = p.anuncio_id
     cross join cods
     where m.imoveis && cods.c and m.da_imova is not false
  ),
  por_conversa as (
    select s.conversation_id,
           (array_agg(s.codigo order by s.forca, s.codigo) filter (where s.codigo is not null))[1] as codigo,
           coalesce(bool_or(s.nivel = 'muito'), false) as muito,
           coalesce(bool_or(s.nivel = 'interessado'), false) as interessado
      from sinais s group by 1
  ),
  base as (
    select c.id, c.organization_id, c.last_inbound_at, c.window_expires_at, pc.codigo, pc.muito, pc.interessado,
           coalesce(f.temperatura, 'frio') as temperatura, coalesce(f.motivos, '{}') as motivos,
           fv.frase, fv.em as frase_em,
           exists (select 1 from public.visita_pedidos v
                    where v.conversation_id = c.id and v.situacao = 'pendente') as pedido_pendente,
           exists (select 1 from public.visita_pedidos v
                    where v.conversation_id = c.id and v.criado_em > now() - interval '45 days'
                      and v.situacao <> 'substituida') as pediu
      from por_conversa pc
      join public.conversations c on c.id = pc.conversation_id
      left join public.funil_clientes f on f.conversation_id = c.id
      left join public.organizations o on o.id = c.organization_id
      left join lateral app.cliente_falou_em_visita(c.id, 45) fv on true
     where c.channel = 'whatsapp'::app.channel
       and c.last_inbound_at is not null
       and c.bloqueada_em is null
       and (o.id is null or (o.deleted_at is null and o.kind <> 'fornecedor'::app.org_kind))
       and coalesce(f.temperatura, '') <> 'fora'
       and not (coalesce(f.motivos, '{}') && array['sem_interesse', 'proprietario'])
       and app.diario_com_quem(c.id) = 'cliente'
       and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
       -- O negócio que já terminou (fechou, perdeu ou pediu para sair).
       and not exists (select 1 from public.deals dl
                         join public.stages st on st.id = dl.stage_id
                        where (dl.id = c.deal_id or (c.deal_id is null and c.organization_id is not null
                                                     and dl.organization_id = c.organization_id))
                          and (st.is_won or st.is_lost or st.is_optout))
       -- Quem já tem visita pela frente, ou já foi ver um imóvel deste dia.
       and not exists (
             select 1 from app.visitas_todas v
               left join public.visita_imoveis vi on vi.task_id = v.task_id
              where (v.conversation_id = c.id
                     or (c.organization_id is not null and v.organization_id = c.organization_id))
                and v.estado not in ('cancelada', 'nao_compareceu')
                and (v.inicio > now()
                     or (v.inicio > now() - interval '90 days' and vi.anuncio_id in (select im.id from im))))
  ),
  -- Uma linha por pessoa: a conversa em que ela escreveu por último.
  uma as (
    select distinct on (coalesce(b.organization_id, b.id)) b.*
      from base b
     order by coalesce(b.organization_id, b.id), b.last_inbound_at desc
  )
  select u.id, u.organization_id,
         case
           when 'nao_gostou_do_local' = any (u.motivos) then 4
           when u.pedido_pendente or u.pediu or u.frase is not null or 'pediu_visita' = any (u.motivos) then 1
           when u.temperatura = 'quente' or u.muito then 2
           when u.temperatura = 'morno' or u.interessado then 3
           else 4
         end,
         u.temperatura, u.motivos, u.frase, u.frase_em, u.last_inbound_at, u.window_expires_at,
         (select im.id from im where im.codigo = u.codigo), u.pedido_pendente
    from uma u
$$
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O convite
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.visita_dia_hora_texto(p_hora time)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when extract(minute from p_hora) = 0 then to_char(p_hora, 'FMHH24') || 'h'
              else to_char(p_hora, 'FMHH24"h"MI') end
$$
  $ddl$;

  execute $ddl$
create or replace function app.visita_dia_data_texto(p_dia date)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira',
                'sexta-feira', 'sábado'])[extract(dow from p_dia)::int + 1] || ', ' || to_char(p_dia, 'DD/MM')
$$
  $ddl$;

  execute $ddl$
create or replace function app.visita_dia_convite(p_dia uuid, p_conversa uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d        public.visita_dias%rowtype;
  v_nome   text;
  v_lugar  text := app.visita_dia_lugar(p_dia);
  v_horas  text[];
  v_lista  text;
  v_recado text;
  v_hoje   date := (now() at time zone 'America/Fortaleza')::date;
  v_quando text;
begin
  select * into d from public.visita_dias where id = p_dia;
  if not found then
    return null;
  end if;
  select app.chamado_primeiro_nome(coalesce(o.name, c.peer_nome)) into v_nome
    from public.conversations c left join public.organizations o on o.id = c.organization_id
   where c.id = p_conversa;
  select array_agg('às ' || app.visita_dia_hora_texto(h.hora) order by h.hora) into v_horas
    from app.visita_dia_horarios(p_dia) h where h.livres > 0;
  if v_horas is null then
    return null;
  end if;
  v_lista := case when cardinality(v_horas) = 1 then v_horas[1]
                  else array_to_string(v_horas[1:cardinality(v_horas) - 1], ', ') || ' e ' || v_horas[cardinality(v_horas)] end;
  v_recado := nullif(btrim(coalesce(d.recado, '')), '');
  v_quando := case when d.dia = v_hoje then 'Hoje'
                   when d.dia = v_hoje + 1 then 'Amanhã, ' || to_char(d.dia, 'DD/MM') || ','
                   else 'Na ' || app.visita_dia_data_texto(d.dia) || ',' end;
  -- "terça-feira" pede "na"; sábado e domingo pediriam "no", mas não são dia de visita.
  return 'Oi' || coalesce(', ' || v_nome, '') || '! ' || v_quando || ' vamos mostrar '
         || coalesce(v_lugar, 'o imóvel') || ' de perto.'
         || coalesce(' ' || v_recado || case when v_recado ~ '[.!?…]$' then '' else '.' end, '')
         || case when cardinality(v_horas) = 1 then ' Tenho um horário livre, ' else ' Tenho horário ' end
         || v_lista
         || case when cardinality(v_horas) = 1 then '. Fica bom para você?' else '. Qual fica melhor para você?' end;
end $$
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O que a tela chama
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.visita_dia_salvar(
  p_dia date, p_horarios text[], p_por_horario integer, p_responsavel uuid, p_anuncios uuid[],
  p_recado text default null, p_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu       uuid := auth.uid();
  v_hoje     date := (now() at time zone 'America/Fortaleza')::date;
  d          public.visita_dias%rowtype;
  v_horas    time[];
  v_anuncios uuid[];
  v_recado   text := left(nullif(btrim(regexp_replace(coalesce(app.sem_cpf(p_recado), ''), '\s+', ' ', 'g')), ''), 300);
  v_id       uuid;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  begin
    select array_agg(distinct h.x::time order by h.x::time) into v_horas
      from unnest(coalesce(p_horarios, '{}')) as h(x) where nullif(btrim(h.x), '') is not null;
  exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'horario_invalido');
  end;
  if v_horas is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_horario');
  end if;
  if cardinality(v_horas) > 12 or v_horas[1] < '06:00'::time or v_horas[cardinality(v_horas)] > '20:00'::time then
    return jsonb_build_object('ok', false, 'motivo', 'horario_invalido');
  end if;
  if p_por_horario is null or p_por_horario not between 1 and 6 then
    return jsonb_build_object('ok', false, 'motivo', 'por_horario_invalido');
  end if;
  if p_dia is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_dia');
  end if;
  if ((p_dia + v_horas[cardinality(v_horas)]) at time zone 'America/Fortaleza') <= now() then
    return jsonb_build_object('ok', false, 'motivo', 'no_passado');
  end if;
  if p_dia > v_hoje + 90 then
    return jsonb_build_object('ok', false, 'motivo', 'longe_demais');
  end if;
  -- Sábado, domingo e feriado: nunca (decisão de 30/09/2026).
  if not app.eh_dia_util(p_dia) then
    return jsonb_build_object('ok', false, 'motivo', 'dia_nao_util');
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = p_responsavel and p.is_active
                    and p.role in ('admin'::app.user_role, 'gestor'::app.user_role, 'sdr'::app.user_role)) then
    return jsonb_build_object('ok', false, 'motivo', 'sem_responsavel');
  end if;
  select array_agg(distinct a.id) into v_anuncios
    from public.anuncios a
   where a.id = any (coalesce(p_anuncios, '{}')) and a.excluido_em is null and a.vendido_em is null;
  if v_anuncios is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_imovel');
  end if;
  if cardinality(v_anuncios) <> (select count(distinct x) from unnest(p_anuncios) x) then
    return jsonb_build_object('ok', false, 'motivo', 'imovel_invalido');
  end if;
  if cardinality(v_anuncios) > 10 then
    return jsonb_build_object('ok', false, 'motivo', 'imoveis_demais');
  end if;

  if p_id is not null then
    select * into d from public.visita_dias where id = p_id for update;
    if not found or d.cancelado_em is not null then
      return jsonb_build_object('ok', false, 'motivo', 'dia_fechado');
    end if;
    -- Com visita marcada, o cliente já tem data, hora e pessoa: isso se muda na visita.
    if exists (select 1 from app.visita_dia_visitas(d.id) v
                where d.dia <> p_dia or d.responsavel_id is distinct from p_responsavel
                   or (v.no_horario is not null and v.no_horario <> all (v_horas))
                   or exists (select 1 from public.visita_imoveis vi
                               where vi.task_id = v.task_id and vi.anuncio_id is not null
                                 and vi.anuncio_id <> all (v_anuncios))) then
      return jsonb_build_object('ok', false, 'motivo', 'tem_visitas');
    end if;
  end if;

  begin
    if p_id is null then
      insert into public.visita_dias (dia, horarios, por_horario, responsavel_id, recado, criado_por)
      values (p_dia, v_horas, p_por_horario, p_responsavel, v_recado, v_eu) returning id into v_id;
    else
      v_id := p_id;
      update public.visita_dias
         set dia = p_dia, horarios = v_horas, por_horario = p_por_horario, responsavel_id = p_responsavel,
             recado = v_recado, atualizado_em = now()
       where id = v_id;
      delete from public.visita_dia_imoveis x where x.dia_id = v_id and x.anuncio_id <> all (v_anuncios);
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'motivo', 'ja_tem_dia');
  end;
  insert into public.visita_dia_imoveis (dia_id, anuncio_id)
  select v_id, x from unnest(v_anuncios) x on conflict do nothing;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$
  $ddl$;

  execute $ddl$
create or replace function public.visita_dia_cancelar(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visitas int;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  -- As visitas já marcadas continuam na Agenda: o cliente conta com elas.
  select count(*) into v_visitas from app.visita_dia_visitas(p_id) v where v.inicio > now();
  update public.visita_dias set cancelado_em = now(), cancelado_por = auth.uid(), atualizado_em = now()
   where id = p_id and cancelado_em is null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'dia_fechado');
  end if;
  return jsonb_build_object('ok', true, 'visitas', v_visitas);
end $$
  $ddl$;

  execute $ddl$
create or replace function public.visita_dias_lista()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
begin
  if auth.uid() is null or not app.is_manager() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', d.id,
             'dia', d.dia,
             'data', app.visita_dia_data_texto(d.dia),
             'por_horario', d.por_horario,
             'recado', d.recado,
             'lugar', app.visita_dia_lugar(d.id),
             'bairros', app.visita_dia_bairros(d.id),
             'responsavel_id', d.responsavel_id,
             'responsavel', (select p.full_name from public.team_directory p where p.id = d.responsavel_id),
             'imoveis', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'codigo', a.codigo, 'titulo', a.titulo)
                                                   order by a.codigo), '[]'::jsonb)
                           from public.visita_dia_imoveis di join public.anuncios a on a.id = di.anuncio_id
                          where di.dia_id = d.id),
             'horarios', (select coalesce(jsonb_agg(jsonb_build_object(
                                    'hora', to_char(h.hora, 'HH24:MI'), 'inicio', h.inicio, 'marcadas', h.marcadas,
                                    'livres', h.livres, 'ocupado', h.ocupado) order by h.hora), '[]'::jsonb)
                            from app.visita_dia_horarios(d.id) h),
             'visitas', (select coalesce(jsonb_agg(jsonb_build_object(
                                    'task_id', v.task_id,
                                    'hora', to_char(v.hora, 'HH24:MI'),
                                    'no_horario', to_char(v.no_horario, 'HH24:MI'),
                                    'inicio', v.inicio,
                                    'cliente', coalesce(app.nome_da_conversa(v.conversation_id),
                                                        (select o.name from public.organizations o where o.id = v.organization_id),
                                                        v.titulo),
                                    'conversa', v.conversation_id,
                                    'caminho', coalesce(app.caminho_da_conversa(v.conversation_id),
                                                        '/parceiros/' || v.organization_id::text, '/agenda'),
                                    'estado', v.estado,
                                    'resultado', v.resultado,
                                    'janela_aberta', coalesce((select c.window_expires_at > now() from public.conversations c
                                                                where c.id = v.conversation_id), false),
                                    'confirmar', case when v.inicio > now() then
                                      'Oi' || coalesce(', ' || app.chamado_primeiro_nome(
                                                (select coalesce(o.name, c.peer_nome) from public.conversations c
                                                   left join public.organizations o on o.id = c.organization_id
                                                  where c.id = v.conversation_id)), '')
                                      || '! Passando para confirmar a nossa visita '
                                      || case when d.dia = v_hoje then 'de hoje' when d.dia = v_hoje + 1 then 'de amanhã'
                                              else 'de ' || app.visita_dia_data_texto(d.dia) end
                                      || ', às ' || app.visita_dia_hora_texto(v.hora) || '. Está tudo certo para você?' end)
                                    order by v.inicio), '[]'::jsonb)
                           from app.visita_dia_visitas(d.id) v),
             'chamados', (select count(*) from public.visita_dia_chamados k
                           where k.dia_id = d.id and k.situacao = 'chamado'))
             order by d.dia, d.criado_em)
      from public.visita_dias d
     where d.cancelado_em is null and d.dia >= v_hoje - 14), '[]'::jsonb);
end $$
  $ddl$;

  execute $ddl$
create or replace function public.visita_dia_quem_chamar(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if not exists (select 1 from public.visita_dias d where d.id = p_id and d.cancelado_em is null) then
    return jsonb_build_object('ok', false, 'motivo', 'dia_fechado');
  end if;
  return jsonb_build_object('ok', true, 'pessoas', coalesce((
    select jsonb_agg(jsonb_build_object(
             'conversa', i.conversation_id,
             'cliente', app.nome_da_conversa(i.conversation_id),
             'caminho', app.caminho_da_conversa(i.conversation_id),
             'grupo', i.grupo,
             'temperatura', i.temperatura,
             'motivos', to_jsonb(i.motivos),
             'frase', i.frase,
             'frase_em', i.frase_em,
             'ultima_em', i.ultima_em,
             'janela_ate', i.janela_ate,
             'pedido_pendente', i.pedido_pendente,
             'tem_ficha', i.organization_id is not null,
             'situacao', k.situacao,
             'situacao_em', k.em,
             'por', (select p.full_name from public.team_directory p where p.id = k.por),
             -- Abrir o convite não é enviar: só conta como enviado se saiu mensagem depois.
             'enviado', k.situacao = 'chamado' and exists (
                 select 1 from public.messages m
                  where m.conversation_id = i.conversation_id and m.direction = 'out'::app.msg_direction
                    and m.author_kind = 'human' and m.status <> 'failed'::app.msg_status and m.created_at >= k.em),
             'respondeu', k.situacao = 'chamado' and i.ultima_em > k.em)
             order by i.grupo, (coalesce(i.janela_ate, '-infinity') > now()) desc,
                      case i.temperatura when 'quente' then 0 when 'morno' then 1 else 2 end, i.ultima_em desc)
      from app.visita_dia_interessados(p_id) i
      left join public.visita_dia_chamados k on k.dia_id = p_id and k.conversation_id = i.conversation_id), '[]'::jsonb));
end $$
  $ddl$;

  execute $ddl$
create or replace function public.visita_dia_chamar(p_id uuid, p_conversa uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d       public.visita_dias%rowtype;
  c       public.conversations%rowtype;
  v_texto text;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into d from public.visita_dias where id = p_id;
  if not found or d.cancelado_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'dia_fechado');
  end if;
  select * into c from public.conversations where id = p_conversa;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_inexistente');
  end if;
  if app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null then
    return jsonb_build_object('ok', false, 'motivo', 'suprimido');
  end if;
  v_texto := app.visita_dia_convite(p_id, p_conversa);
  if v_texto is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_vaga');
  end if;
  insert into public.visita_dia_chamados (dia_id, conversation_id, situacao, por)
  values (p_id, p_conversa, 'chamado', auth.uid())
  on conflict (dia_id, conversation_id) do update
     set situacao = 'chamado', em = now(), por = excluded.por;
  return jsonb_build_object('ok', true, 'texto', v_texto, 'caminho', app.caminho_da_conversa(p_conversa),
                            'janela_aberta', coalesce(c.window_expires_at > now(), false));
end $$
  $ddl$;

  execute $ddl$
create or replace function public.visita_dia_nao_pode(p_id uuid, p_conversa uuid, p_desfazer boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if not exists (select 1 from public.visita_dias d where d.id = p_id and d.cancelado_em is null) then
    return jsonb_build_object('ok', false, 'motivo', 'dia_fechado');
  end if;
  if coalesce(p_desfazer, false) then
    delete from public.visita_dia_chamados k
     where k.dia_id = p_id and k.conversation_id = p_conversa and k.situacao = 'nao_pode';
  else
    insert into public.visita_dia_chamados (dia_id, conversation_id, situacao, por)
    select p_id, c.id, 'nao_pode', auth.uid() from public.conversations c where c.id = p_conversa
    on conflict (dia_id, conversation_id) do update
       set situacao = 'nao_pode', em = now(), por = excluded.por;
  end if;
  return jsonb_build_object('ok', true);
end $$
  $ddl$;

  execute $ddl$
create or replace function public.visita_dia_marcar(p_id uuid, p_conversa uuid, p_hora text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d         public.visita_dias%rowtype;
  c         public.conversations%rowtype;
  v_inicio  timestamptz;
  v_anuncio uuid;
  v_r       jsonb;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into d from public.visita_dias where id = p_id;
  if not found or d.cancelado_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'dia_fechado');
  end if;
  if coalesce(p_hora, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    return jsonb_build_object('ok', false, 'motivo', 'horario_fora_do_dia');
  end if;
  select * into c from public.conversations where id = p_conversa;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_inexistente');
  end if;
  -- O pedido que espera um admin se decide no aviso dele, que também avisa o cliente.
  if exists (select 1 from public.visita_pedidos v where v.conversation_id = p_conversa and v.situacao = 'pendente') then
    return jsonb_build_object('ok', false, 'motivo', 'tem_pedido');
  end if;
  v_inicio := (d.dia + p_hora::time) at time zone 'America/Fortaleza';
  select i.anuncio_id into v_anuncio from app.visita_dia_interessados(p_id) i where i.conversation_id = p_conversa;
  v_r := app.visita_dia_encaixar(p_id, c.organization_id, v_inicio, v_anuncio);
  if not coalesce((v_r ->> 'ok')::boolean, false) then
    return v_r;
  end if;
  insert into public.visita_dia_chamados (dia_id, conversation_id, situacao, por)
  values (p_id, p_conversa, 'chamado', auth.uid()) on conflict (dia_id, conversation_id) do nothing;
  return v_r || jsonb_build_object(
    'confirmacao', app.visita_pedido_texto('aprovada', v_inicio, null, null,
                     app.visita_pedido_imovel((v_r ->> 'anuncio_id')::uuid), null),
    'caminho', app.caminho_da_conversa(p_conversa),
    'janela_aberta', coalesce(c.window_expires_at > now(), false));
end $$
  $ddl$;

  execute $ddl$
create or replace function public.visita_horarios_abertos(p_anuncio uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Os dias abertos pela frente que mostram este imóvel (sem imóvel, todos), com os
  -- horários que ainda cabem alguém. É o que o aviso do pedido de visita oferece.
  if auth.uid() is null or not app.is_manager() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'dia_id', d.id, 'dia', d.dia, 'data', app.visita_dia_data_texto(d.dia),
             'bairros', app.visita_dia_bairros(d.id),
             'responsavel', (select p.full_name from public.team_directory p where p.id = d.responsavel_id),
             'horas', h.horas) order by d.dia, d.criado_em)
      from public.visita_dias d
     cross join lateral (select jsonb_agg(to_char(x.hora, 'HH24:MI') order by x.hora) as horas
                           from app.visita_dia_horarios(d.id) x where x.livres > 0) h
     where d.cancelado_em is null
       and d.dia >= (now() at time zone 'America/Fortaleza')::date
       and h.horas is not null
       and (p_anuncio is null
            or exists (select 1 from public.visita_dia_imoveis di where di.dia_id = d.id and di.anuncio_id = p_anuncio))),
    '[]'::jsonb);
end $$
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. Quem pode chamar o quê
  -- -------------------------------------------------------------------
  for t in
    select p.oid::regprocedure::text as f, n.nspname as onde, p.proname as nome
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'app' and (p.proname like 'visita\_dia\_%' or p.proname = 'visita_duracao')
            and p.proname <> 'visita_dia_com_o_ano_certo')
        or (n.nspname = 'public' and (p.proname like 'visita\_dia\_%'
                                      or p.proname in ('visita_dias_lista', 'visita_horarios_abertos')))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', t.f);
    if t.onde = 'public' then
      execute format('grant execute on function %s to authenticated', t.f);
    end if;
  end loop;
  execute $c$comment on function public.visita_dias_lista() is
    'Os dias de visita abertos (de 14 dias atrás em diante), com horários, visitas e quantos foram chamados (22/12/2026, Imova).'$c$;
  execute $c$comment on function public.visita_dia_quem_chamar(uuid) is
    'Os clientes ligados aos imóveis do dia, em ordem: quer visitar, quente, morno e quem parou (22/12/2026, Imova).'$c$;
  execute $c$comment on function public.visita_dia_chamar(uuid, uuid) is
    'O convite pronto para a pessoa ler e enviar pela conversa. Não envia nada (22/12/2026, Imova).'$c$;
  execute $c$comment on function public.visita_dia_marcar(uuid, uuid, text) is
    'Põe o cliente num horário do dia, na agenda de quem atende. Não avisa o cliente (22/12/2026, Imova).'$c$;
  execute $c$comment on function public.visita_dia_salvar(date, text[], integer, uuid, uuid[], text, uuid) is
    'Abre ou muda um dia de visita. Com visita marcada, dia, pessoa e o horário dela não mudam (22/12/2026, Imova).'$c$;
  execute $c$comment on function public.visita_dia_cancelar(uuid) is
    'Fecha o dia de visita. As visitas marcadas continuam na Agenda (22/12/2026, Imova).'$c$;
  execute $c$comment on function public.visita_dia_nao_pode(uuid, uuid, boolean) is
    'O cliente disse que não pode nesse dia; dá para desfazer (22/12/2026, Imova).'$c$;
  execute $c$comment on function public.visita_horarios_abertos(uuid) is
    'Os horários livres dos dias de visita que mostram este imóvel (22/12/2026, Imova).'$c$;

  -- -------------------------------------------------------------------
  -- 8. As funções que já existem
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      (1, 'public.visita_pedido_decidir(uuid,text,timestamptz,text)',
       E'    v_visita := public.visita_marcar_com_imovel(p.organization_id, p_quando, null, v_eu, p.anuncio_id, null);\n',
       E'    -- 22/12/2026, dias de visita: num horário aberto pela equipe, a visita entra no dia,\n'
       || E'    -- na agenda de quem atende. Fora dele, na de quem decidiu, como sempre.\n'
       || E'    v_dia := app.visita_dia_do_horario(p.anuncio_id, p_quando);\n'
       || E'    if v_dia is not null then\n'
       || E'      v_visita := app.visita_dia_encaixar(v_dia, p.organization_id, p_quando, p.anuncio_id);\n'
       || E'    else\n'
       || E'      v_visita := public.visita_marcar_com_imovel(p.organization_id, p_quando, null, v_eu, p.anuncio_id, null);\n'
       || E'    end if;\n', 1),
      (2, 'public.visita_pedido_decidir(uuid,text,timestamptz,text)',
       E'  v_task   uuid;\n',
       E'  v_task   uuid;\n  v_dia    uuid;\n', 1),

      (10, 'public.para_decidir()',
       E'    select 7, ''lotes'', l.criado_em,',
       E'    -- 22/12/2026, dias de visita: o dia aberto com horário livre e gente por chamar.\n'
       || E'    select 3, ''dia_de_visita'', d.criado_em, d.id::text, app.visita_dia_bairros(d.id),\n'
       || E'           app.visita_dia_data_texto(d.dia) || '' · ''\n'
       || E'             || q.livres || case when q.livres = 1 then '' horário livre'' else '' horários livres'' end || '' · ''\n'
       || E'             || q.faltam || case when q.faltam = 1 then '' cliente por chamar'' else '' clientes por chamar'' end,\n'
       || E'           ''/agenda?visao=visitas&dia_de_visita='' || d.id, true\n'
       || E'      from public.visita_dias d\n'
       || E'     cross join lateral (\n'
       || E'       select (select coalesce(sum(h.livres), 0) from app.visita_dia_horarios(d.id) h) as livres,\n'
       || E'              (select count(*) from app.visita_dia_interessados(d.id) i\n'
       || E'                where i.grupo <= 3 and not i.pedido_pendente\n'
       || E'                  and not exists (select 1 from public.visita_dia_chamados k\n'
       || E'                                   where k.dia_id = d.id and k.conversation_id = i.conversation_id)) as faltam\n'
       || E'       -- Sem o offset, a conta seria refeita a cada uso (ficava 3 vezes mais lento).\n'
       || E'       offset 0) q\n'
       || E'     where d.cancelado_em is null and d.dia between v_hoje and v_hoje + 14\n'
       || E'       and q.livres > 0 and q.faltam > 0\n'
       || E'    union all\n'
       || E'    select 7, ''lotes'', l.criado_em,', 1),

      (20, 'app.agenda_ocupada(uuid,timestamptz,timestamptz)',
       E'  union all\n  -- Visita aberta, e reunião sem objeto',
       E'  union all\n'
       || E'  -- 22/12/2026, dias de visita: quem atende o dia está no terreno, da primeira visita\n'
       || E'  -- ao fim da última. O Calendly não oferece reunião para ela nesse meio-tempo.\n'
       || E'  select d.id, ''dia_de_visita'', ''Dia de visita: '' || coalesce(app.visita_dia_bairros(d.id), ''imóvel''),\n'
       || E'         x.de, x.ate, ''crm''\n'
       || E'    from public.visita_dias d\n'
       || E'    cross join lateral (select (d.dia + d.horarios[1]) at time zone ''America/Fortaleza'' as de,\n'
       || E'                               (d.dia + d.horarios[cardinality(d.horarios)]) at time zone ''America/Fortaleza''\n'
       || E'                                 + app.visita_duracao() as ate) x\n'
       || E'   where d.responsavel_id = p_pessoa and d.cancelado_em is null\n'
       || E'     and x.de < p_ate and x.ate > p_de\n'
       || E'  union all\n  -- Visita aberta, e reunião sem objeto', 1)
    ) as x (ordem, funcao, de, para, vezes)
    order by x.ordem
  loop
    -- As trocas de uma função entram juntas: uma sem a outra pode não fechar.
    if v_funcao is distinct from t.funcao then
      if v_funcao is not null then
        execute v_def;
      end if;
      v_funcao := t.funcao;
      v_def := pg_get_functiondef(t.funcao::regprocedure);
    end if;
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> t.vezes then
      raise exception 'Troca % em %: esperava % vez(es) e achei %. Nada foi trocado.', t.ordem, t.funcao, t.vezes, v_n;
    end if;
    v_def := replace(v_def, t.de, t.para);
  end loop;
  execute v_def;
end
$x$;
