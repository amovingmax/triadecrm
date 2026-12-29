-- =====================================================================
-- Todo pedido de visita vira pendência, com horário livre sugerido (Imova, 29/12/2026)
-- =====================================================================
-- A varredura de 29/12: 6 clientes pediram visita desde 15/11 e só 2 chegaram à agenda. O
-- pedido só virava aviso quando a IA entendia o dia. "Podemos marcar uma visita?" sem dia
-- era um item do Para decidir que sumia em 7 dias, ou assim que alguém da equipe
-- escrevesse qualquer coisa: o do Anderson sumiu com a proposta que ele não respondeu, o
-- do Diniz ("QQ dia") com um "Boa tarde!". E o Thiago ficou com duas visitas marcadas.
--
-- Decisões do dono (29/12): a IA NÃO marca sozinha; o sistema cobra a equipe e sugere um
-- horário livre, para aprovar em um toque.
--
-- O QUE MUDA:
--   1. `app.visita_pedidos_completar` (a cada minuto): quem falou em visitar e, em 10
--      minutos, não disse o dia, ou disse "qualquer dia", ganha um pedido em
--      `visita_pedidos`, igual ao que a IA abre. Fica aberto até um admin decidir. Se
--      depois o cliente diz o dia, o pedido da IA substitui este, como sempre.
--      Fica de fora: quem a equipe já respondeu de verdade (o "Boa tarde!" não conta),
--      quem já tem visita, quem o Funil leu como sem interesse, teste, bloqueado, suprimido.
--   2. `app.visita_sugestoes`: até 3 horários livres na agenda de quem vai decidir, em dia
--      útil, com 3 horas de antecedência: primeiro o que o cliente pediu, depois um dia em
--      que já há visita ao mesmo imóvel, depois o mais próximo. `visita_pedidos_abertos`
--      leva as sugestões para o aviso, e o celular diz a primeira.
--   3. Sem decisão em 30 minutos de expediente (`passagem_min`), cobra uma vez. O lembrete
--      de antes (janela fechando, ou o dia seguinte) continua.
--   4. Uma visita por imóvel: aprovar outro horário (ou o cliente confirmar a proposta)
--      tira da agenda a visita anterior ao MESMO anúncio que tenha nascido de um pedido
--      desta conversa. Imóvel diferente, ou sem anúncio conhecido, fica: apagar uma visita
--      de verdade é pior que uma repetida.
--   5. "Preciso remarcar", no lembrete da véspera, abre um pedido com sugestões.
--
-- O QUE NÃO MUDA: nada é mandado ao cliente sem o toque de um admin; os textos, a
-- porteira, o worker, e a KOMUNE, onde esta migração não faz nada.
--
-- COMO DESFAZER: select cron.unschedule('visita_pedidos_completar'); os pedidos abertos por
-- aqui têm prompt_version = 'regra: visita sem dia'.
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O pedido de visita é da Imova: nada muda neste banco.';
    return;
  end if;

  execute $ddl$
-- -------------------------------------------------------------------
-- 1. Os horários livres para sugerir
-- -------------------------------------------------------------------
create or replace function app.visita_sugestoes(
  p_dono uuid, p_anuncio uuid default null, p_data date default null, p_periodo text default null,
  p_hora time default null, p_agora timestamptz default now(), p_quantas integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $f$
  with base as (
    select (p_agora at time zone 'America/Fortaleza')::date as hoje,
           app.visita_duracao() as dura,
           case when p_data >= (p_agora at time zone 'America/Fortaleza')::date then p_data end as pedido
  ),
  dias as (
    select g.d::date as dia
      from base b
     cross join generate_series(coalesce(b.pedido, b.hoje)::timestamp,
                                (coalesce(b.pedido, b.hoje) + 14)::timestamp, interval '1 day') g(d)
     where app.eh_dia_util(g.d::date)
  ),
  horas as (
    -- As seis de sempre, na ordem de preferência; a que o cliente disse entra no dia dele.
    select d.dia, h.hora, h.ordem
      from dias d
     cross join (values ('10:00'::time, 1), ('15:00', 2), ('09:00', 3), ('14:00', 4), ('11:00', 5), ('16:00', 6)) h(hora, ordem)
    union
    select b.pedido, p_hora, 0
      from base b
     where p_hora is not null and b.pedido is not null and app.eh_dia_util(b.pedido)
       and p_hora between '08:00'::time and '17:30'::time
  ),
  slots as (
    select h.dia, h.hora, h.ordem,
           (h.dia + h.hora) at time zone 'America/Fortaleza' as inicio,
           h.dia is not distinct from b.pedido and h.hora is not distinct from p_hora as exato,
           case when h.hora < '12:00'::time then 'manha' else 'tarde' end as turno,
           -- Já há visita a este imóvel nesse dia: uma viagem só.
           h.dia <= b.hoje + 5 and p_anuncio is not null and exists (
             select 1 from public.tasks t
               join public.visita_imoveis v on v.task_id = t.id and v.anuncio_id = p_anuncio
              where t.kind = 'visit'::app.task_kind
                and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
                and (t.due_at at time zone 'America/Fortaleza')::date = h.dia) as junto,
           b.dura
      from horas h cross join base b
     where p_periodo is null or p_periodo not in ('manha', 'tarde')
        or p_periodo = case when h.hora < '12:00'::time then 'manha' else 'tarde' end
  ),
  livres as (
    select s.*, row_number() over (partition by s.dia, s.turno order by s.exato desc, s.ordem) as no_turno
      from slots s
     where s.inicio >= p_agora + interval '3 hours'
       and not exists (select 1 from app.agenda_ocupada(p_dono, s.inicio, s.inicio + s.dura))
  ),
  escolhidos as (
    select l.* from livres l
     where l.no_turno = 1
     order by l.exato desc, l.junto desc, l.dia, l.turno
     limit greatest(1, least(coalesce(p_quantas, 3), 6))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'dia', e.dia, 'hora', to_char(e.hora, 'HH24:MI'), 'inicio', e.inicio,
           'texto', app.visita_pedido_texto('quando', e.inicio, null, null, null, null),
           'junto', e.junto)
         order by e.exato desc, e.junto desc, e.dia, e.turno), '[]'::jsonb)
    from escolhidos e
$f$;
comment on function app.visita_sugestoes(uuid, uuid, date, text, time, timestamptz, integer) is
  'Horários livres para propor uma visita (Imova, 29/12/2026): dia útil, na agenda de quem decide, com 3 h de antecedência; primeiro o que o cliente pediu, depois um dia com visita ao mesmo imóvel, depois o mais próximo. Um por turno.';
revoke all on function app.visita_sugestoes(uuid, uuid, date, text, time, timestamptz, integer) from public, anon, authenticated;

-- -------------------------------------------------------------------
-- 2. O pedido sem dia vira pedido
-- -------------------------------------------------------------------
create or replace function app.visita_pedidos_completar(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  x         record;
  v_codigo  text;
  v_anuncio uuid;
  v_n       integer := 0;
begin
  for x in
    with achados as (
      -- (a) A IA passou a conversa por causa de uma visita, e o pedido não nasceu junto.
      select r.conversation_id, r.criada_em as em, r.em_resposta_a as message_id, r.ai_run_id,
             (select coalesce(m.body, m.transcript) from public.messages m where m.id = r.em_resposta_a) as frase,
             nullif(btrim(substring(r.detalhes ->> 'motivo' from '^[Vv]isita: *([A-Z]{2}[0-9]{4}(?:_[A-Z]+)?)')), '') as codigo
        from public.ia_respostas r
       where r.acao = 'passou_para_pessoa'
         and r.detalhes ->> 'motivo' ~* '^visita'
         and r.criada_em > p_agora - interval '7 days'
         and r.criada_em <= p_agora - interval '2 minutes'
      union all
      -- (b) O cliente falou em visitar e não disse o dia. Dez minutos para ele dizer.
      select c.id, v.em, v.message_id, null, v.frase, null
        from public.conversations c
       cross join lateral app.visita_sem_dia(c.id) v
       where c.channel = 'whatsapp'::app.channel
         and c.last_inbound_at > p_agora - interval '7 days'
         and v.em <= p_agora - interval '10 minutes'
    )
    select distinct on (a.conversation_id) a.*, c.organization_id
      from achados a
      join public.conversations c on c.id = a.conversation_id
     where (c.arquivada_em is null or c.arquivada_por is null)
       and c.bloqueada_em is null
       and app.diario_com_quem(c.id) = 'cliente'
       and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
       and not exists (select 1 from public.funil_clientes f
                        where f.conversation_id = c.id and 'sem_interesse' = any (f.motivos))
       and not exists (select 1 from public.visita_pedidos p
                        where p.conversation_id = c.id
                          and (p.situacao = 'pendente' or p.criado_em >= a.em - interval '10 minutes'))
       and not exists (select 1 from app.visitas_todas t
                        where (t.conversation_id = c.id
                               or (c.organization_id is not null and t.organization_id = c.organization_id))
                          and t.estado <> 'cancelada'
                          and (t.inicio >= p_agora or t.criada_em >= a.em - interval '10 minutes'))
       -- A equipe já respondeu de verdade: está combinando com ele.
       and not exists (select 1 from public.messages m
                        where m.conversation_id = c.id
                          and m.direction = 'out'::app.msg_direction and m.author_kind = 'human'
                          and m.type <> 'template'::app.msg_type and m.status <> 'failed'::app.msg_status
                          and m.created_at > a.em and not app.so_saudacao(m.body))
     order by a.conversation_id, a.em desc
  loop
    -- Uma conversa com problema não segura as outras.
    begin
      v_codigo := coalesce(x.codigo, app.ia_retomada_imovel(x.conversation_id) ->> 'codigo');
      v_anuncio := app.agenda_anuncio_do_codigo(v_codigo);
      insert into public.visita_pedidos (conversation_id, organization_id, anuncio_id, imovel_codigo,
                                         como_disse, em_resposta_a, ai_run_id, prompt_version)
      values (x.conversation_id, x.organization_id, v_anuncio,
              left(coalesce((select a.codigo from public.anuncios a where a.id = v_anuncio), v_codigo), 60),
              left(nullif(btrim(regexp_replace(coalesce(x.frase, ''), '\s+', ' ', 'g')), ''), 120),
              x.message_id, x.ai_run_id, 'regra: visita sem dia')
      on conflict do nothing;
      if found then v_n := v_n + 1; end if;
    exception when others then
      raise warning 'visita_pedidos_completar (%): % (%)', x.conversation_id, sqlerrm, sqlstate;
    end;
  end loop;
  return v_n;
end $f$;
comment on function app.visita_pedidos_completar(timestamptz) is
  'Todo pedido de visita vira pendência (Imova, 29/12/2026): abre em visita_pedidos o pedido de quem falou em visitar e não disse o dia. Rodada de 1 minuto; nada vai ao cliente.';
revoke all on function app.visita_pedidos_completar(timestamptz) from public, anon, authenticated;

-- -------------------------------------------------------------------
-- 3. Uma visita por imóvel
-- -------------------------------------------------------------------
create or replace function app.visita_tirar_anteriores(p_pedido uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  p   public.visita_pedidos%rowtype;
  v_n integer;
begin
  select * into p from public.visita_pedidos where id = p_pedido;
  if not found or p.task_id is null then
    return 0;
  end if;
  with alvo as (
    select t.id, t.due_at, t.title
      from public.tasks t
     where t.id <> p.task_id
       and t.kind = 'visit'::app.task_kind
       and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
       and t.due_at > now()
       and (exists (
              select 1 from public.visita_pedidos o
               where o.task_id = t.id and o.conversation_id = p.conversation_id and o.id <> p.id
                 and o.situacao in ('aprovada', 'outro_dia')
                 and o.anuncio_id = p.anuncio_id)
            -- A que ele pediu para remarcar, no lembrete da véspera, seja de onde for.
            or exists (select 1 from public.visita_lembretes l
                        where l.task_id = t.id and l.resposta = 'remarcar'
                          and l.resposta_message_id = p.em_resposta_a))
  ), feito as (
    update public.tasks t set status = 'cancelled'::app.task_status
      from alvo where t.id = alvo.id
    returning t.id
  )
  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, old_data, new_data)
  select auth.uid(), app.role()::text, 'VISITA_SUBSTITUIDA', 'tasks', a.id::text,
         jsonb_build_object('title', a.title, 'due_at', a.due_at),
         jsonb_build_object('motivo', 'o cliente tem outro horário para o mesmo imóvel', 'nova', p.task_id)
    from alvo a join feito f on f.id = a.id;
  get diagnostics v_n = row_count;
  return v_n;
end $f$;
comment on function app.visita_tirar_anteriores(uuid) is
  'Marcado outro horário, a visita anterior ao mesmo anúncio sai da agenda (Imova, 29/12/2026). Só a que nasceu de pedido desta conversa, ou a que ele pediu para remarcar no lembrete.';
revoke all on function app.visita_tirar_anteriores(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. As trocas, no texto da função que está no banco
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      -- O aviso na tela leva as sugestões de quem está olhando.
      ('public.visita_pedidos_abertos()',
       E'             ''como_disse'', p.como_disse,\n',
       E'             ''como_disse'', p.como_disse,\n'
       || E'             -- 29/12/2026: até 3 horários livres na agenda de quem está olhando.\n'
       || E'             ''sugestoes'', app.visita_sugestoes(auth.uid(), p.anuncio_id, p.data, p.periodo, p.hora),\n'),

      -- O celular diz a primeira.
      ('app.avisos_push_varrer_visitas()',
       E'              || '' · '' || coalesce(nullif(p.como_disse, ''''), app.visita_pedido_texto(''pedido'', null, p.data, p.periodo, null)),\n'
       || E'              240),\n',
       E'              || '' · '' || coalesce(nullif(p.como_disse, ''''), app.visita_pedido_texto(''pedido'', null, p.data, p.periodo, null))\n'
       || E'              -- 29/12/2026: um horário livre de quem recebe, para aprovar em um toque.\n'
       || E'              || coalesce('' · livre: '' || (app.visita_sugestoes(t.id, p.anuncio_id, p.data, p.periodo, p.hora, now(), 1) -> 0 ->> ''texto''), ''''),\n'
       || E'              240),\n'),

      -- A cobrança aos 30 minutos de expediente, uma vez.
      ('app.avisos_push_varrer_visitas()',
       E'  -- 22/12/2026: o pedido que ninguém decidiu ganha UM lembrete',
       E'  -- 29/12/2026: sem decisão em `passagem_min` minutos de expediente, cobra uma vez.\n'
       || E'  if app.minutos_no_expediente(now() - interval ''1 minute'', now()) > 0 then\n'
       || E'    insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)\n'
       || E'    select t.id, ''visita_pedida'', ''visita_cobranca:'' || p.id || '':'' || t.id,\n'
       || E'           left(''Visita ainda sem resposta: '' || coalesce(app.nome_da_conversa(p.conversation_id), ''um cliente'')\n'
       || E'                || '' quer ver '' || coalesce(app.visita_pedido_imovel(p.anuncio_id), ''um imóvel'')\n'
       || E'                || coalesce('' · livre: '' || (app.visita_sugestoes(t.id, p.anuncio_id, p.data, p.periodo, p.hora, now(), 1) -> 0 ->> ''texto''), ''''), 240),\n'
       || E'           app.caminho_da_conversa(p.conversation_id), p.conversation_id\n'
       || E'      from public.visita_pedidos p\n'
       || E'      join public.conversations c on c.id = p.conversation_id\n'
       || E'     cross join public.team_directory t\n'
       || E'     where p.situacao = ''pendente''\n'
       || E'       and p.criado_em > now() - interval ''4 days''\n'
       || E'       -- Com a conversa para fechar, vale o lembrete de baixo, que diz até quando dá.\n'
       || E'       and not (p.criado_em < now() - interval ''1 hour''\n'
       || E'                and c.window_expires_at > now() and c.window_expires_at <= now() + interval ''3 hours'')\n'
       || E'       and app.minutos_no_expediente(p.criado_em, now())\n'
       || E'           >= coalesce(nullif(app.primeira_resposta_config() ->> ''passagem_min'', '''')::numeric, 30)\n'
       || E'       and t.is_active and t.role = ''admin''\n'
       || E'       and not exists (select 1 from app.push_fila f where f.chave = ''visita_lembrete:'' || p.id || '':'' || t.id)\n'
       || E'    on conflict (chave) do nothing;\n'
       || E'  end if;\n\n'
       || E'  -- 22/12/2026: o pedido que ninguém decidiu ganha UM lembrete'),
      ('app.avisos_push_varrer_visitas()',
       E'       and t.is_active and t.role = ''admin''\n       -- A fila guarda 7 dias',
       E'       and t.is_active and t.role = ''admin''\n'
       || E'       -- Não em cima da cobrança dos 30 minutos.\n'
       || E'       and not exists (select 1 from app.push_fila f where f.chave = ''visita_cobranca:'' || p.id || '':'' || t.id\n'
       || E'                          and f.criado_em > now() - interval ''1 hour'')\n'
       || E'       -- A fila guarda 7 dias'),

      -- Aprovou outro horário: o anterior sai.
      ('public.visita_pedido_decidir(uuid, text, timestamptz, text)',
       E'  v_dia    uuid;\n', E'  v_dia    uuid;\n  v_tirou  integer := 0;\n'),
      ('public.visita_pedido_decidir(uuid, text, timestamptz, text)',
       E'         mensagem_id = v_msg\n   where id = p.id;\n',
       E'         mensagem_id = v_msg\n   where id = p.id;\n'
       || E'  -- 29/12/2026: uma visita por imóvel. A proposta só tira a anterior quando ele confirma.\n'
       || E'  if p_decisao = ''aprovada'' and v_task is not null then\n'
       || E'    v_tirou := app.visita_tirar_anteriores(p.id);\n'
       || E'  end if;\n'),
      ('public.visita_pedido_decidir(uuid, text, timestamptz, text)',
       E'    ''na_agenda'', v_task is not null, ''task_id'', v_task,\n',
       E'    ''na_agenda'', v_task is not null, ''task_id'', v_task, ''tirou_anteriores'', v_tirou,\n'),
      ('public.visita_pedido_cliente_respondeu(uuid, boolean)',
       E'         task_id = coalesce(v_task, task_id)\n   where id = p.id;\n',
       E'         task_id = coalesce(v_task, task_id)\n   where id = p.id;\n'
       || E'  if p_confirmou and v_task is not null then\n'
       || E'    perform app.visita_tirar_anteriores(p.id);\n'
       || E'  end if;\n'),

      -- "Preciso remarcar" abre o pedido, com as sugestões.
      ('app.lembrete_de_visita_resposta(uuid)',
       E'    update public.visita_lembretes set tarefa_remarcar_id = v_task where id = l.id;\n',
       E'    update public.visita_lembretes set tarefa_remarcar_id = v_task where id = l.id;\n'
       || E'    -- 29/12/2026: e o pedido no aviso dos admins, com horários livres.\n'
       || E'    begin\n'
       || E'      insert into public.visita_pedidos (conversation_id, organization_id, anuncio_id, imovel_codigo,\n'
       || E'                                         como_disse, em_resposta_a, prompt_version)\n'
       || E'      select m.conversation_id, l.organization_id, vi.anuncio_id, left(vi.codigo, 60),\n'
       || E'             ''precisa remarcar a visita de '' || to_char(l.marcada_para at time zone ''America/Fortaleza'', ''DD/MM''),\n'
       || E'             m.id, ''regra: remarcar''\n'
       || E'        from (select 1) um left join public.visita_imoveis vi on vi.task_id = l.task_id\n'
       || E'      on conflict do nothing;\n'
       || E'    exception when others then\n'
       || E'      raise warning ''lembrete_de_visita_resposta: o pedido de remarcar não abriu (%): %'', m.conversation_id, sqlerrm;\n'
       || E'    end;\n')
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('visita_pedidos_completar', '* * * * *', $cron$select app.visita_pedidos_completar()$cron$);
  end if;
end
$imova$;
