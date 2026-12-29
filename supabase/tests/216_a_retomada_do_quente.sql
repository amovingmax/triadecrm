-- =====================================================================
-- pgTAP — O Funil, parte 4: a retomada do cliente quente em 4 horas
-- (migração 20261130220000, Imova)
--
-- Prova:
--   1. ninguém de fora chama as funções novas, e sem `quente_desde` nada muda;
--   2. O HORÁRIO: 4 h depois da resposta da IA ou de ficar quente; fora do
--      horário, a próxima abertura; se não adiantar, a regra de todos;
--   3. mornos, frios e quem não está no Funil continuam nas 20 h;
--   4. quem espera a resposta de um pedido de visita não é retomado;
--   5. A RODADA põe na fila só a do quente, uma vez, e não mexe na regra de todos
--      antes da hora dela;
--   6. "agora não" às 4 h não cancela a das 20 h; a antecipada que saiu, sim;
--   7. o intervalo de 48 h vale mesmo quando o cliente responde no meio;
--   8. quem esfria antes de o texto ser escrito fica para a das 20 h.
--
-- As datas são fixas (a semana de terça, 01/12/2026), com a janela de envio da
-- produção: a hora em que a suíte roda não decide o resultado. Só na Imova.
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 216 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(44);

insert into public.allowed_users (email, role, note) values ('g216@teste.local', 'gestor', 'pgTAP 216');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021601'::uuid, 'g216@teste.local', '{"full_name":"Gil Gestor"}');

delete from public.app_settings where key in ('ia.atendente', 'ia.retomada');
do $$
begin
  perform set_config('request.jwt.claims', json_build_object(
    'sub', 'a0000000-0000-4000-8000-000000021601', 'role', 'authenticated',
    'app_metadata', json_build_object('app_role', 'gestor'))::text, true);
  perform public.ia_atendente_configurar('{"ligada": true, "modo": "clientes"}'::jsonb);
  perform set_config('request.jwt.claims', '', true);
end $$;
insert into public.app_settings (key, value, description)
values ('ia.retomada', '{"ligada": true, "ligada_em": "2026-01-01T00:00:00-03:00"}', 'pgTAP 216');

set local session_replication_role = replica;
-- O que já existia no banco de teste não entra na rodada.
update public.conversations set bot_paused = true;
-- A janela de envio da produção.
delete from public.channel_windows where channel = 'whatsapp'::app.channel;
insert into public.channel_windows (channel, dow, de, ate, requires_reply, "position")
select 'whatsapp'::app.channel, d, 8, 19, false, 1 from generate_series(1, 5) d
union all select 'whatsapp'::app.channel, 6, 10, 12, true, 1;

create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002160' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002160' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.temp(n int, p_temp text, p_desde timestamptz) returns void language sql as $$
  insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde)
  values (pg_temp.c(n), p_temp, 6, '{}', p_desde)
  on conflict (conversation_id) do update set temperatura = excluded.temperatura, desde = excluded.desde
$$;
-- O cliente escreve em `p_em`, e a IA responde em `p_resposta` (um minuto depois).
create function pg_temp.fala(n int, p_em timestamptz, p_resposta timestamptz default null) returns void
language plpgsql as $$
declare v uuid; v_r timestamptz := coalesce(p_resposta, p_em + interval '1 minute');
begin
  insert into public.messages (conversation_id, organization_id, direction, type, body, status, author_kind, origin, created_at)
  select c.id, c.organization_id, 'in', 'text', 'Oi', 'received', 'system', 'crm', p_em
    from public.conversations c where c.id = pg_temp.c(n);
  insert into public.messages (conversation_id, organization_id, direction, type, body, status, author_kind, origin, created_at)
  select c.id, c.organization_id, 'out', 'text', 'Resposta', 'sent', 'bot_ai', 'crm', v_r
    from public.conversations c where c.id = pg_temp.c(n)
  returning id into v;
  insert into public.ia_respostas (conversation_id, message_id, corpo, acao, criada_em)
  values (pg_temp.c(n), v, 'Resposta', 'respondeu', v_r);
  update public.conversations set last_inbound_at = p_em where id = pg_temp.c(n);
end $$;
create function pg_temp.caso(n int, p_em timestamptz, p_temp text, p_desde timestamptz default null,
                             p_resposta timestamptz default null) returns void language plpgsql as $$
begin
  insert into public.organizations (id, name, phone_e164, collector, source_id)
  select pg_temp.o(n), 'Cliente ' || n, '+55849002160' || lpad(n::text, 2, '0'), 'pgtap216', s.id
    from public.sources s where s.slug = 'captura_campo';
  insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome,
                                    assignee_id)
  values (pg_temp.c(n), 'whatsapp', '+5584999921600', '+55849002160' || lpad(n::text, 2, '0'),
          pg_temp.o(n), 'Cliente ' || n, 'a0000000-0000-4000-8000-000000021601');
  perform pg_temp.fala(n, p_em, p_resposta);
  if p_temp is not null then
    perform pg_temp.temp(n, p_temp, coalesce(p_desde, p_em));
  end if;
end $$;
create function pg_temp.config(p jsonb) returns void language sql as
  $$ update public.app_settings set value = value || p where key = 'ia.retomada' $$;
-- O plano numa linha: "aguardando ter 14:01 antecipada".
create function pg_temp.p(n int, p_agora timestamptz) returns text language sql as $$
  select concat_ws(' ', x.p ->> 'situacao', x.p ->> 'motivo',
                   to_char((x.p ->> 'quando')::timestamptz at time zone 'America/Fortaleza', 'DD/MM HH24:MI'),
                   case when (x.p ->> 'antecipada')::boolean then 'antecipada' end)
    from (select app.ia_retomada_plano(pg_temp.c(n), p_agora) as p) x
$$;
create function pg_temp.linhas(n int) returns text language sql as $$
  select coalesce(string_agg(r.situacao || case when r.antecipada then ' antecipada' else '' end
                             || case when r.encerra then ' encerra' else '' end
                             || coalesce(' ' || r.motivo, ''), ', ' order by r.criada_em, r.antecipada desc), 'nenhuma')
    from public.ia_retomadas r where r.conversation_id = pg_temp.c(n)
$$;
-- Só uma conversa por vez entra na rodada.
create function pg_temp.roda(n int, p_agora timestamptz) returns int language plpgsql as $$
declare v int;
begin
  update public.conversations set bot_paused = true where id <> pg_temp.c(n);
  update public.conversations set bot_paused = false where id = pg_temp.c(n);
  v := app.ia_retomadas_rodar(p_agora);
  -- A linha nova nasce na hora simulada: a rodada descarta o que está na fila há 2 h.
  update public.ia_retomadas set criada_em = p_agora where criada_em = now();
  update public.conversations set bot_paused = false where id::text like 'c0000000-0000-4000-8000-0000002160%';
  return v;
end $$;

-- Terça, 01/12/2026, às 10h: o cliente escreve. A IA responde às 10h01.
select pg_temp.caso(1, '2026-12-01 10:00-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(2, '2026-12-01 10:00-03', 'morno'),
       pg_temp.caso(3, '2026-12-01 10:00-03', 'frio'),
       pg_temp.caso(4, '2026-12-01 10:00-03', null);

-- ---------------------------------------------------------------------
-- 1. Quem chama, e desligada
-- ---------------------------------------------------------------------
select is((select count(*)::int from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and p.proname in ('ia_retomada_quente_em', 'ia_retomada_antecipar')
              and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
          0, 'a tela não chama as funções novas');
select is(pg_temp.p(1, '2026-12-01 14:05-03'), 'aguardando 02/12 08:00',
          'sem quente_desde, o cliente quente também espera as 20 h');
select is(pg_temp.roda(1, '2026-12-01 14:05-03'), 0, 'e a rodada não faz nada às 4 h');
select pg_temp.config('{"quente_desde": "2026-12-01T10:01:30-03:00"}');
select is(pg_temp.p(1, '2026-12-01 14:05-03'), 'aguardando 02/12 08:00',
          'a resposta da IA de antes de publicar continua nas 20 h');
select pg_temp.config('{"quente_desde": "2026-11-01T00:00:00-03:00"}');

-- ---------------------------------------------------------------------
-- 2. O horário
-- ---------------------------------------------------------------------
select is(pg_temp.p(1, '2026-12-01 12:00-03'), 'aguardando 01/12 14:01 antecipada', 'às 10h: sai às 14h01, e não na quarta');
select is(pg_temp.p(1, '2026-12-01 14:00-03'), 'aguardando 01/12 14:01 antecipada', 'um minuto antes, espera');
select is(pg_temp.p(1, '2026-12-01 14:05-03'), 'devida 01/12 14:05 antecipada', 'depois das 4 h, está na hora');

select pg_temp.caso(10, '2026-12-01 15:30-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(11, '2026-12-01 21:00-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(12, '2026-12-01 07:30-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(13, '2026-12-04 09:00-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(14, '2026-12-05 11:00-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(15, '2026-12-06 10:00-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(16, '2026-12-01 10:00-03', 'quente', '2026-12-01 13:00-03');
select is(pg_temp.p(10, '2026-12-01 16:00-03'), 'aguardando 01/12 19:31 antecipada',
          'às 15h30: sai às 19h31 do mesmo dia (o texto vai até as 20h desde 29/12)');
select is(pg_temp.p(11, '2026-12-01 22:00-03'), 'aguardando 02/12 08:00 antecipada', 'à noite: na abertura seguinte');
select is(pg_temp.p(12, '2026-12-01 08:00-03'), 'aguardando 01/12 11:31 antecipada',
          'cedo, quando a das 20 h não cabe no horário: agora cabe');
select is(pg_temp.p(13, '2026-12-04 10:00-03'), 'aguardando 04/12 13:01 antecipada', 'sexta de manhã: no mesmo dia');
select is(pg_temp.p(14, '2026-12-05 11:30-03'), 'aguardando 05/12 15:01 antecipada', 'sábado às 11h: no próprio sábado (desde 29/12)');
select is(pg_temp.p(15, '2026-12-06 11:00-03'), 'aguardando 07/12 08:00',
          'domingo: as duas sairiam segunda às 8h, então vale a de todos');
select is(pg_temp.p(16, '2026-12-01 14:30-03'), 'aguardando 01/12 17:00 antecipada',
          'ficou quente às 13h: as 4 h contam daí, e a equipe tem tempo de responder');

-- ---------------------------------------------------------------------
-- 3. Para os outros, nada muda
-- ---------------------------------------------------------------------
select is(pg_temp.p(2, '2026-12-01 14:05-03'), 'aguardando 02/12 08:00', 'morno: 20 h');
select is(pg_temp.p(3, '2026-12-01 14:05-03'), 'aguardando 02/12 08:00', 'frio: 20 h');
select is(pg_temp.p(4, '2026-12-01 14:05-03'), 'aguardando 02/12 08:00', 'fora do Funil: 20 h');
select is(pg_temp.roda(2, '2026-12-01 14:05-03') + pg_temp.roda(3, '2026-12-01 14:05-03')
          + pg_temp.roda(4, '2026-12-01 14:05-03'), 0, 'às 4 h, a rodada não põe nenhum deles na fila');
select is(pg_temp.roda(2, '2026-12-02 08:05-03'), 1, 'às 20 h, o morno entra como sempre');
select is(pg_temp.linhas(2), 'na_fila', 'e não é a antecipada');

-- ---------------------------------------------------------------------
-- 4. Quem espera a resposta de um pedido de visita
-- ---------------------------------------------------------------------
select pg_temp.caso(20, '2026-12-01 10:00-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(21, '2026-12-01 10:00-03', 'morno');
insert into public.visita_pedidos (conversation_id) values (pg_temp.c(20)), (pg_temp.c(21));
select is(pg_temp.p(20, '2026-12-01 14:05-03'), 'parada esperando_visita', 'o quente com pedido pendente não é retomado');
select is(pg_temp.p(21, '2026-12-02 08:05-03'), 'parada esperando_visita', 'nem às 20 h, seja qual for a temperatura');
select is(pg_temp.roda(20, '2026-12-01 14:05-03'), 0, 'e a rodada não põe na fila');
update public.visita_pedidos set situacao = 'outro_dia' where conversation_id = pg_temp.c(20);
select is(pg_temp.p(20, '2026-12-01 14:05-03'), 'devida 01/12 14:05 antecipada', 'respondido o pedido, volta a valer');

-- ---------------------------------------------------------------------
-- 5. A rodada
-- ---------------------------------------------------------------------
select is(pg_temp.roda(1, '2026-12-01 14:00-03'), 0, 'antes das 4 h, nada');
-- Sem orçamento, nada é gravado.
create temp table t_gasto as select pg_get_functiondef('app.ia_pode_gastar(text)'::regprocedure) as def;
do $$
begin
  execute replace((select def from t_gasto), (select prosrc from pg_proc where oid = 'app.ia_pode_gastar(text)'::regprocedure),
                  case (select l.lanname from pg_proc p join pg_language l on l.oid = p.prolang
                         where p.oid = 'app.ia_pode_gastar(text)'::regprocedure)
                    when 'sql' then ' select ''{"pode": false}''::jsonb '
                    else ' begin return ''{"pode": false}''::jsonb; end ' end);
end $$;
select is(pg_temp.roda(1, '2026-12-01 14:05-03') || ' ' || pg_temp.linhas(1), '0 nenhuma',
          'sem orçamento de IA, não grava nada: a das 20 h continua valendo');
do $$ begin execute (select def from t_gasto); end $$;

select is(pg_temp.roda(1, '2026-12-01 14:05-03'), 1, 'na hora, a do quente entra na fila');
select is(pg_temp.linhas(1), 'na_fila antecipada', 'marcada como antecipada');
select is((select count(*)::int from pgmq.q_ai_jobs q join public.ia_retomadas r on r.id::text = q.message ->> 'retomada_id'
            where r.conversation_id = pg_temp.c(1) and q.message ->> 'purpose' = 'retomar_conversa'), 1,
          'com uma tarefa para o worker');
select is(pg_temp.roda(1, '2026-12-01 14:10-03') || ' ' || pg_temp.p(1, '2026-12-01 14:10-03'),
          '0 na_fila 01/12 14:05', 'a rodada seguinte não repete');
select is((select public.ia_retomada_entrada(r.id) ->> 'antecipada' from public.ia_retomadas r where r.conversation_id = pg_temp.c(1)),
          'true', 'o worker sabe que é a antecipada');
select is((select public.ia_retomada_entrada(r.id) ->> 'antecipada' from public.ia_retomadas r where r.conversation_id = pg_temp.c(2)),
          'false', 'e que a das 20 h não é');

-- ---------------------------------------------------------------------
-- 6. "Agora não" não cancela a das 20 h
-- ---------------------------------------------------------------------
select public.ia_retomada_desistir(r.id, 'a_ia_decidiu_nao_retomar: hoje à noite ele fala', true)
  from public.ia_retomadas r where r.conversation_id = pg_temp.c(1);
select is(pg_temp.linhas(1), 'pulada antecipada a_ia_decidiu_nao_retomar: hoje à noite ele fala',
          'a IA achou cedo: pula, e não encerra o silêncio');
select is(pg_temp.p(1, '2026-12-01 15:00-03'), 'aguardando 02/12 08:00', 'a antecipada não se repete, e a das 20 h continua valendo');
select is(pg_temp.roda(1, '2026-12-02 08:05-03') || ' ' || pg_temp.linhas(1),
          '1 pulada antecipada a_ia_decidiu_nao_retomar: hoje à noite ele fala, na_fila', 'e sai na hora dela');
select public.ia_retomada_desistir(r.id, 'a_ia_decidiu_nao_retomar: já comprou', true)
  from public.ia_retomadas r where r.conversation_id = pg_temp.c(2);
select is(pg_temp.linhas(2), 'pulada encerra a_ia_decidiu_nao_retomar: já comprou', 'na das 20 h, a decisão da IA encerra, como sempre');

-- A IA respondeu 5 h depois do cliente: a das 20 h não cabe nas 24 h. Esse pulo só é
-- gravado na hora de sempre, mesmo com o quente entrando antes na rodada.
select pg_temp.caso(30, '2026-12-01 09:00-03', 'quente', '2026-11-28 10:00-03', '2026-12-01 14:00-03');
insert into public.ia_retomadas (conversation_id, ancora_em, etapa, dias, tipo, situacao, antecipada, motivo, criada_em, resolvida_em)
values (pg_temp.c(30), '2026-12-01 09:00-03', 1, 1, 'texto', 'pulada', true, 'teste', now(), now());
do $$ begin perform pg_temp.roda(30, '2026-12-01 18:30-03'); end $$;
select is(pg_temp.linhas(30), 'pulada antecipada teste', 'antes das 20 h, a rodada não grava o pulo da regra de todos');
do $$ begin perform pg_temp.roda(30, '2026-12-02 05:30-03'); end $$;
select is(pg_temp.linhas(30), 'pulada antecipada teste, pulada intervalo_minimo_entre_etapas', 'depois, grava como sempre');

-- ---------------------------------------------------------------------
-- 7. Saiu: a das 20 h não sai, e nenhuma outra por 48 h
-- ---------------------------------------------------------------------
select pg_temp.caso(40, '2026-12-01 10:00-03', 'quente', '2026-11-28 10:00-03'),
       pg_temp.caso(41, '2026-12-01 10:00-03', 'quente', '2026-11-28 10:00-03');
insert into public.ia_retomadas (conversation_id, ancora_em, etapa, dias, tipo, situacao, antecipada, resolvida_em)
values (pg_temp.c(40), '2026-12-01 10:00-03', 1, 1, 'texto', 'enviada', true, '2026-12-01 14:05-03'),
       (pg_temp.c(41), '2026-11-30 10:00-03', 1, 1, 'texto', 'enviada', false, '2026-12-01 08:00-03');
select is(pg_temp.p(40, '2026-12-02 08:05-03'), 'acabou', 'a antecipada saiu: a das 20 h não sai');
select is(pg_temp.p(41, '2026-12-01 14:05-03'), 'aguardando 02/12 08:00',
          'outra retomada saiu de manhã: a antecipada não sai, e vale a regra de todos');
-- Ele respondeu à antecipada e parou de novo.
select pg_temp.fala(40, '2026-12-01 15:00-03');
select is((select x ->> 'situacao' || ' ' || (x -> 'pular' -> 0 ->> 'motivo')
             from app.ia_retomada_plano(pg_temp.c(40), '2026-12-02 11:05-03') x),
          'acabou intervalo_minimo_entre_etapas', 'respondeu e parou de novo: nada por 48 h, nem a das 20 h');
select pg_temp.fala(40, '2026-12-03 12:00-03');
select is(pg_temp.p(40, '2026-12-03 13:00-03'), 'aguardando 03/12 16:01 antecipada', 'depois de 48 h, volta a valer');

-- ---------------------------------------------------------------------
-- 8. Esfriou antes de o texto ser escrito
-- ---------------------------------------------------------------------
do $$ begin perform pg_temp.roda(16, '2026-12-01 17:05-03'); end $$;
select pg_temp.temp(16, 'morno', '2026-12-01 17:06-03');
select is((select x ->> 'pode' || ' ' || (x ->> 'motivo') from public.ia_retomadas r, public.ia_retomada_entrada(r.id) x
            where r.conversation_id = pg_temp.c(16)),
          'false deixou_de_ser_quente', 'o worker não escreve para quem esfriou');
select public.ia_retomada_desistir(r.id, 'deixou_de_ser_quente', false)
  from public.ia_retomadas r where r.conversation_id = pg_temp.c(16);
select is(pg_temp.p(16, '2026-12-01 18:00-03'), 'aguardando 02/12 08:00', 'e ele fica para a das 20 h');

select * from finish();
rollback;
