-- =====================================================================
-- Quem fala em visita não se perde, e a visita ganha um resultado (Imova, 22/12/2026)
-- =====================================================================
-- Caso real (21/12): o cliente escreveu "vou ver essa semana um horário para visitar
-- os terrenos" e "perfeito, obrigado". Uma hora depois a conversa foi concluída
-- sozinha: sem dia, não havia pedido de visita; sem leitura da IA, ele constava como
-- frio. E a única visita marcada do mês (09/12) nunca teve o resultado perguntado.
--
-- O QUE MUDA (só na Imova)
--   1. `app.visita_sem_dia(conversa)`: o cliente falou em visitar nos últimos 7 dias e,
--      desde então, não nasceu pedido nem visita.
--   2. A conclusão automática não conclui essa conversa (trava 'falou_em_visita' em
--      `app.corretor_trava`), a não ser que o Funil diga que ele perdeu o interesse.
--   3. O bloco "Para decidir" do Meu dia ganha três linhas:
--        visita_como_foi   a visita que já passou e ninguém disse como foi;
--        visita_sem_dia    quem falou em visitar e a equipe ainda não ofereceu um dia
--                          (some quando alguém da equipe escreve, ou nasce um pedido);
--        mensagem_falhou   a última mensagem ao cliente não chegou (em 07/12 um lead do
--                          portal ficou sem resposta por isso, e ninguém soube).
--      Cada item leva o `id` (a visita ou a conversa).
--   4. `public.visita_resultado(tarefa, resultado, observação)`: gostou, não gostou,
--      não foi ou remarcou, com UM próximo passo na lista de quem respondeu.
--   5. O pedido de visita parado ganha UM lembrete aos admins (push), além do aviso da
--      hora: 3 h antes de a janela de 24 h fechar ou no expediente seguinte, o que vier
--      primeiro. Um aviso e um lembrete, a regra que o dono pediu.
--   6. A retomada automática não fala com quem acabou de ter a visita respondida: "não
--      foi" e "remarcou" tiram a visita da agenda, e a IA voltaria a escrever sozinha
--      para quem a equipe já vai chamar. Só segura mais; nunca envia mais.
--   7. "Propor outro dia" com a janela fechada não gasta mais o pedido: a proposta não
--      chegaria ao cliente, então o pedido continua aberto e a tela explica.
--
-- Não envia nada ao cliente, não muda o caminho do WhatsApp, não chama IA e não custa.
--
-- COMO DESFAZER: reaplicar `app.corretor_trava` (20261210130000), `public.para_decidir`
-- (20261210170000), `app.avisos_push_varrer_visitas` (20261124190000),
-- `app.ia_retomada_tem_visita` (20261125150000), `public.visita_pedido_decidir` e `public.visita_pedidos_abertos` (20261125180000 ou a
-- última que os redefine); `drop function public.visita_resultado(uuid, text, text)`,
-- `app.visita_sem_dia(uuid, int)`, `app.proximo_expediente(timestamptz)`.
-- =====================================================================
do $imova$
declare
  v       text;
  v_antes text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'KOMUNE: a visita ao imóvel é só da Imova';
    return;
  end if;

  -- 1. Falou em visitar, e não há dia -----------------------------------------
  execute $ddl$
    create or replace function app.visita_sem_dia(p_conversation_id uuid, p_dias int default 7)
    returns table (em timestamptz, message_id uuid, frase text)
    language sql
    stable
    security definer
    set search_path = ''
    as $f$
      select v.em, v.message_id, v.frase
        from app.cliente_falou_em_visita(p_conversation_id, p_dias) v
        join public.conversations c on c.id = p_conversation_id
       -- O pedido pode nascer junto com a mensagem: a folga de 10 minutos é para isso.
       where not exists (select 1 from public.visita_pedidos p
                          where p.conversation_id = c.id
                            and (p.situacao = 'pendente' or p.criado_em >= v.em - interval '10 minutes'))
         and not exists (select 1 from app.visitas_todas t
                          where (t.conversation_id = c.id
                                 or (c.organization_id is not null and t.organization_id = c.organization_id))
                            and t.estado <> 'cancelada'
                            and (t.inicio >= now() or t.criada_em >= v.em - interval '10 minutes'
                                 -- Acabou de visitar: quem fala da visita fala da que houve.
                                 or t.inicio between v.em - interval '2 days' and v.em))
    $f$
  $ddl$;
  execute $ddl$ comment on function app.visita_sem_dia(uuid, int) is
    'O cliente falou em visitar nos últimos p_dias e, desde então, não nasceu pedido nem visita: a hora, a mensagem e a frase. Vazio se não é o caso (22/12/2026).' $ddl$;
  execute $ddl$ revoke all on function app.visita_sem_dia(uuid, int) from public, anon, authenticated $ddl$;

  execute $ddl$
    create or replace function app.proximo_expediente(p_agora timestamptz default now())
    returns timestamptz
    language plpgsql
    stable
    set search_path = ''
    as $f$
    declare
      v_dia date := (p_agora at time zone 'America/Fortaleza')::date + 1;
    begin
      -- As 9h do próximo dia útil (até 15 dias de feriado e fim de semana seguidos).
      for i in 1..15 loop
        exit when app.eh_dia_util(v_dia);
        v_dia := v_dia + 1;
      end loop;
      return (v_dia + time '09:00') at time zone 'America/Fortaleza';
    end $f$
  $ddl$;
  execute $ddl$ comment on function app.proximo_expediente(timestamptz) is
    'As 9h (Fortaleza) do próximo dia útil (22/12/2026).' $ddl$;
  execute $ddl$ revoke all on function app.proximo_expediente(timestamptz) from public, anon, authenticated $ddl$;

  -- 2. A conclusão automática espera ------------------------------------------
  v := pg_get_functiondef('app.corretor_trava(uuid, uuid)'::regprocedure);
  v_antes := v;
  v := replace(v,
$a$                    and f.temperatura = 'quente') then 'cliente_quente'$a$,
$b$                    and f.temperatura = 'quente') then 'cliente_quente'
    -- 22/12/2026: falou em visitar e ainda não há dia. Quem o Funil leu como sem
    -- interesse continua podendo ser concluído.
    when exists (select 1 from app.visita_sem_dia(p_conversation_id) v)
     and not exists (select 1 from public.funil_clientes f
                      where f.conversation_id = p_conversation_id
                        and 'sem_interesse' = any (f.motivos)) then 'falou_em_visita'$b$);
  if v = v_antes then
    raise exception 'app.corretor_trava mudou: o trecho do cliente quente não foi achado';
  end if;
  execute v;

  -- 3. Para decidir: três linhas novas ----------------------------------------
  v := pg_get_functiondef('public.para_decidir()'::regprocedure);
  v_antes := v;
  v := replace(v,
$a$    union all
    select 3, 'etapa', s.criada_em, s.conversation_id::text,$a$,
$b$    union all
    -- 22/12/2026: a visita que já passou, sem resultado.
    select 2, 'visita_como_foi', t.due_at, t.id::text,
           app.chamado_primeiro_nome(coalesce(o.name, t.title)),
           'visita de ' || to_char(t.due_at at time zone 'America/Fortaleza', 'DD/MM "às" HH24"h"MI')
             || coalesce(' · ' || nullif(vi.codigo, ''), ''),
           coalesce((select app.caminho_da_conversa(c2.id) from public.conversations c2
                      where c2.organization_id = t.organization_id
                      order by c2.last_message_at desc nulls last limit 1),
                    '/parceiros/' || t.organization_id::text, '/agenda'), true
      from public.tasks t
      left join public.organizations o on o.id = t.organization_id
      left join public.visita_imoveis vi on vi.task_id = t.id
     where t.kind = 'visit'::app.task_kind
       -- Concluir a conversa fecha a visita que passou junto; a pergunta continua valendo.
       and (t.status in ('todo'::app.task_status, 'doing'::app.task_status)
            or (t.status = 'done'::app.task_status and t.concluida_com_conversa is not null))
       and (o.id is null or o.kind <> 'fornecedor'::app.org_kind)
       and t.due_at < now() - interval '1 hour'
       and t.due_at > now() - interval '45 days'
       and (o.id is null or o.deleted_at is null)
       and not exists (select 1 from public.visita_resultados r where r.task_id = t.id)
       -- O outro dia que a equipe propôs e o cliente nunca confirmou não foi visita.
       and not exists (select 1 from public.visita_pedidos p
                        where p.task_id = t.id and p.situacao = 'outro_dia'
                          and p.resposta_do_cliente is null)
    union all
    -- Quem falou em visitar, e ninguém da equipe escreveu desde então. A conversa que
    -- o sistema concluiu sozinho entra; a que uma pessoa concluiu, não.
    select 2, 'visita_sem_dia', v.em, c.id::text,
           app.chamado_primeiro_nome(c.peer_nome),
           case when c.window_expires_at > now()
                then 'responder até ' || to_char(c.window_expires_at at time zone 'America/Fortaleza', 'DD/MM "às" HH24"h"MI')
                else 'a janela de 24 h fechou: só com modelo' end
             || ' · “' || left(v.frase, 90) || '”',
           app.caminho_da_conversa(c.id), true
      from public.conversations c
     cross join lateral app.visita_sem_dia(c.id) v
     where c.channel = 'whatsapp'::app.channel
       and c.last_inbound_at > now() - interval '7 days'
       and (c.arquivada_em is null or c.arquivada_por is null)
       and c.bloqueada_em is null
       and app.diario_com_quem(c.id) = 'cliente'
       and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
       and not exists (select 1 from public.funil_clientes f
                        where f.conversation_id = c.id and 'sem_interesse' = any (f.motivos))
       and not exists (select 1 from public.messages m
                        where m.conversation_id = c.id
                          and m.direction = 'out'::app.msg_direction
                          and m.author_kind = 'human'
                          and m.status <> 'failed'::app.msg_status
                          and m.created_at > v.em)
    union all
    -- A última mensagem ao cliente não chegou, e ele não escreveu depois.
    select 3, 'mensagem_falhou', u.created_at, c.id::text,
           app.chamado_primeiro_nome(c.peer_nome),
           'a mensagem de ' || to_char(u.created_at at time zone 'America/Fortaleza', 'DD/MM "às" HH24"h"MI')
             || ' não chegou',
           app.caminho_da_conversa(c.id), true
      from public.conversations c
     cross join lateral (select m.direction, m.status, m.created_at
                           from public.messages m
                          where m.conversation_id = c.id
                            and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                            -- A que a própria equipe cancelou não conta.
                            and m.apagada_em is null
                            and m.error_code is distinct from 'cancelada'
                          order by m.created_at desc, m.id desc
                          limit 1) u
     where c.channel = 'whatsapp'::app.channel
       and c.last_message_at > now() - interval '15 days'
       and (c.arquivada_em is null or c.arquivada_por is null)
       and c.bloqueada_em is null
       and u.direction = 'out'::app.msg_direction
       and u.status = 'failed'::app.msg_status
       and app.diario_com_quem(c.id) = 'cliente'
       and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
    union all
    select 3, 'etapa', s.criada_em, s.conversation_id::text,$b$);
  if v = v_antes then
    raise exception 'public.para_decidir mudou: o trecho da etapa não foi achado';
  end if;
  v_antes := v;
  -- Cada item com o seu id (a visita, a conversa, o lote).
  v := replace(v, $a$jsonb_build_object(
                     'nome', y.nome,$a$, $b$jsonb_build_object(
                     'id', y.chave, 'nome', y.nome,$b$);
  if v = v_antes then
    raise exception 'public.para_decidir mudou: o trecho dos itens não foi achado';
  end if;
  v_antes := v;
  v := replace(v, 'order by g.ordem)', 'order by g.ordem, g.tipo)');
  if v = v_antes then
    raise exception 'public.para_decidir mudou: o trecho da ordem não foi achado';
  end if;
  execute v;

  -- 4. Como foi a visita -------------------------------------------------------
  execute $ddl$
    create or replace function public.visita_resultado(
      p_task_id uuid, p_resultado text, p_observacao text default null)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $f$
    declare
      v_eu     uuid := auth.uid();
      t        public.tasks%rowtype;
      v_antes  public.visita_resultados%rowtype;
      v_nome   text;
      v_obs    text := left(nullif(btrim(regexp_replace(coalesce(app.sem_cpf(p_observacao), ''), '\s+', ' ', 'g')), ''), 500);
      v_conv   uuid;
      v_prox   uuid;
      v_quando timestamptz;
      v_titulo text;
      v_kind   app.task_kind;
    begin
      -- Admin, gestor e SDR (quem faz a visita e quem vende).
      if v_eu is null or not app.is_manager() then
        return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
      end if;
      if p_resultado is null or p_resultado not in ('gostou', 'nao_gostou', 'nao_foi', 'remarcou') then
        return jsonb_build_object('ok', false, 'motivo', 'resultado_invalido');
      end if;
      select * into t from public.tasks where id = p_task_id for update;
      if not found or t.kind <> 'visit'::app.task_kind
         or (t.organization_id is not null and not app.org_is_visible(t.organization_id)) then
        return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
      end if;
      -- Uma hora de folga: a visita das 15h às vezes termina às 14h50.
      if t.due_at is null or t.due_at > now() + interval '1 hour' then
        return jsonb_build_object('ok', false, 'motivo', 'ainda_nao_aconteceu');
      end if;
      select * into v_antes from public.visita_resultados where task_id = t.id;
      -- A visita cancelada antes de acontecer não tem resultado; corrigir um resultado, pode.
      if t.status = 'cancelled'::app.task_status and v_antes.task_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'cancelada');
      end if;

      select coalesce(app.chamado_primeiro_nome(o.name), 'o cliente') into v_nome
        from (select 1) um left join public.organizations o on o.id = t.organization_id;
      select coalesce((select p.conversation_id from public.visita_pedidos p where p.task_id = t.id
                        order by p.criado_em desc limit 1),
                      (select c.id from public.conversations c
                        where t.organization_id is not null and c.organization_id = t.organization_id
                        order by c.last_message_at desc nulls last limit 1)) into v_conv;

      -- Foi: a visita está feita (o Funil passa o negócio para "Visita realizada").
      -- Não foi ou remarcou: não houve visita, e a tarefa sai da agenda.
      update public.tasks
         set status = case when p_resultado in ('gostou', 'nao_gostou') then 'done'::app.task_status
                           else 'cancelled'::app.task_status end,
             concluida_com_conversa = null
       where id = t.id;

      -- Corrigir o resultado troca o próximo passo que ainda não foi feito.
      if v_antes.proxima_task_id is not null then
        update public.tasks set status = 'cancelled'::app.task_status
         where id = v_antes.proxima_task_id
           and status in ('todo'::app.task_status, 'doing'::app.task_status);
      end if;

      -- Um próximo passo, na lista de quem respondeu. Quem gostou é para hoje, se
      -- ainda há expediente; o resto, para o próximo dia útil às 9h.
      v_quando := app.proximo_expediente(now());
      if p_resultado = 'gostou' then
        v_kind := 'call';
        v_titulo := 'Ligar para ' || v_nome || ': gostou da visita. Perguntar se quer fazer proposta';
        if app.eh_dia_util((now() at time zone 'America/Fortaleza')::date)
           and (now() at time zone 'America/Fortaleza')::time between time '08:00' and time '16:30' then
          v_quando := now() + interval '1 hour';
        end if;
      elsif p_resultado = 'nao_gostou' then
        v_kind := 'follow_up';
        v_titulo := 'Perguntar a ' || v_nome || ' o que faltou no imóvel e oferecer outro';
      elsif p_resultado = 'nao_foi' then
        v_kind := 'follow_up';
        v_titulo := 'Oferecer duas datas novas de visita a ' || v_nome || ' (não foi à visita)';
      elsif not exists (select 1 from app.visitas_todas x
                         where x.inicio > now() and x.estado <> 'cancelada'
                           and ((t.organization_id is not null and x.organization_id = t.organization_id)
                                or (v_conv is not null and x.conversation_id = v_conv))) then
        v_kind := 'follow_up';
        v_titulo := 'Marcar na Agenda o novo dia da visita de ' || v_nome;
      end if;
      -- Quem pediu para não receber mensagem não volta para a fila de ninguém.
      if v_titulo is not null
         and (t.organization_id is null or not app.is_suppressed_target(t.organization_id, t.contact_id)) then
        insert into public.tasks (title, kind, due_at, assignee_id, organization_id, deal_id, contact_id,
                                  created_by, origin, priority)
        values (v_titulo, v_kind, v_quando, v_eu, t.organization_id, t.deal_id, t.contact_id,
                v_eu, 'manual', case when p_resultado = 'gostou' then 1 else 2 end)
        returning id into v_prox;
      end if;

      insert into public.visita_resultados as r
        (task_id, organization_id, conversation_id, resultado, observacao, registrado_por, proxima_task_id)
      values (t.id, t.organization_id, v_conv, p_resultado, v_obs, v_eu, v_prox)
      on conflict (task_id) do update
        set resultado = excluded.resultado, observacao = excluded.observacao,
            registrado_por = excluded.registrado_por, registrado_em = now(),
            proxima_task_id = excluded.proxima_task_id;

      return jsonb_build_object('ok', true, 'resultado', p_resultado,
                                'proximo_passo', case when v_prox is not null then v_titulo end,
                                'proximo_passo_em', case when v_prox is not null then v_quando end);
    end $f$
  $ddl$;
  execute $ddl$ comment on function public.visita_resultado(uuid, text, text) is
    'Diz como foi a visita (gostou, nao_gostou, nao_foi, remarcou): fecha a tarefa, guarda o resultado e abre um próximo passo para quem respondeu. Pode ser corrigido. Nada sai ao cliente (22/12/2026).' $ddl$;
  execute $ddl$ revoke all on function public.visita_resultado(uuid, text, text) from public, anon $ddl$;
  execute $ddl$ grant execute on function public.visita_resultado(uuid, text, text) to authenticated $ddl$;

  -- 5. Um lembrete do pedido parado --------------------------------------------
  v := pg_get_functiondef('app.avisos_push_varrer_visitas()'::regprocedure);
  v_antes := v;
  v := replace(v,
$a$  get diagnostics v_n = row_count;
  return v_n;$a$,
$b$  get diagnostics v_n = row_count;

  -- 22/12/2026: o pedido que ninguém decidiu ganha UM lembrete, das 8h às 18h de dia
  -- útil: quando faltam 3 h ou menos para a janela fechar, ou no expediente seguinte.
  if app.eh_dia_util((now() at time zone 'America/Fortaleza')::date)
     and (now() at time zone 'America/Fortaleza')::time between time '08:00' and time '18:00' then
    insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
    select t.id, 'visita_pedida', 'visita_lembrete:' || p.id || ':' || t.id,
           left('Ainda sem resposta: ' || coalesce(app.nome_da_conversa(p.conversation_id), 'um cliente')
                || ' quer ver ' || coalesce(app.visita_pedido_imovel(p.anuncio_id), 'um imóvel')
                || case when c.window_expires_at > now()
                        then ' · dá para responder até ' || to_char(c.window_expires_at at time zone 'America/Fortaleza', 'DD/MM "às" HH24"h"MI')
                        else ' · a janela de 24 h fechou' end, 240),
           app.caminho_da_conversa(p.conversation_id),
           p.conversation_id
      from public.visita_pedidos p
      join public.conversations c on c.id = p.conversation_id
     cross join public.team_directory t
     where p.situacao = 'pendente'
       and p.criado_em < now() - interval '1 hour'
       -- Pedido velho não vira aviso novo no dia em que isto é publicado.
       and p.criado_em > now() - interval '4 days'
       and ((c.window_expires_at > now() and c.window_expires_at <= now() + interval '3 hours')
            or (p.criado_em at time zone 'America/Fortaleza')::date < (now() at time zone 'America/Fortaleza')::date)
       and t.is_active and t.role = 'admin'
       -- A fila guarda 7 dias, mais que os 4 daqui: a chave segura a repetição.
    on conflict (chave) do nothing;
    v_n := v_n + coalesce((select count(*)::int from app.push_fila f
                            where f.chave like 'visita_lembrete:%' and f.criado_em = now()), 0);
  end if;
  return v_n;$b$);
  if v = v_antes then
    raise exception 'app.avisos_push_varrer_visitas mudou: o fim não foi achado';
  end if;
  execute v;

  -- 6. A retomada espera quem acabou de ter a visita respondida ------------------
  v := pg_get_functiondef('app.ia_retomada_tem_visita(uuid, timestamptz)'::regprocedure);
  v_antes := v;
  v := replace(v,
$a$                and t.organization_id = any(v_fichas)) then
    return true;
  end if;$a$,
$b$                and t.organization_id = any(v_fichas)) then
    return true;
  end if;
  -- 22/12/2026: "não foi" e "remarcou" cancelam a tarefa, mas a equipe já tem o próximo
  -- passo na lista: a IA não escreve sozinha até o cliente falar de novo.
  if exists (select 1 from public.visita_resultados vr
              where vr.registrado_em >= p_desde
                and (vr.organization_id = any(v_fichas) or vr.conversation_id = p_conversation_id)) then
    return true;
  end if;$b$);
  if v = v_antes then
    raise exception 'app.ia_retomada_tem_visita mudou: o trecho da tarefa não foi achado';
  end if;
  execute v;

  -- 7. Propor outro dia só com a janela aberta ----------------------------------
  v := pg_get_functiondef('public.visita_pedido_decidir(uuid, text, timestamptz, text)'::regprocedure);
  v_antes := v;
  v := replace(v,
$a$    return jsonb_build_object('ok', false, 'motivo', 'quando_invalido');
  end if;
$a$,
$b$    return jsonb_build_object('ok', false, 'motivo', 'quando_invalido');
  end if;
  -- 22/12/2026: a proposta é uma pergunta ao cliente; com a janela de 24 h fechada ela
  -- não sai, e o pedido sumiria da lista sem ninguém ter perguntado nada.
  if p_decisao = 'outro_dia'
     and not exists (select 1 from public.conversations c
                      where c.id = p.conversation_id and c.window_expires_at > now()) then
    return jsonb_build_object('ok', false, 'motivo', 'janela_fechada');
  end if;
$b$);
  if v = v_antes then
    raise exception 'public.visita_pedido_decidir mudou: o trecho do dia inválido não foi achado';
  end if;
  execute v;

  v := pg_get_functiondef('public.visita_pedidos_abertos()'::regprocedure);
  v_antes := v;
  v := replace(v, $a$             'criado_em', p.criado_em)$a$,
$b$             'janela_ate', (select c.window_expires_at from public.conversations c where c.id = p.conversation_id),
             'criado_em', p.criado_em)$b$);
  if v = v_antes then
    raise exception 'public.visita_pedidos_abertos mudou: o trecho da data não foi achado';
  end if;
  execute v;
end $imova$;
