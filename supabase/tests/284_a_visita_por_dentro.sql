-- =====================================================================
-- pgTAP — os casos da revisão de 22/12/2026 (migrações 20261222120000 a 160000, Imova)
--
-- Prova: a regra de "falou em visitar" lê oração por oração; a visita fechada junto com a
-- conversa continua perguntando como foi; captação não conta como visita de comprador; o
-- dia proposto que passou sem resposta não é visita marcada; "não foi" não solta a
-- retomada automática; a mensagem que a equipe cancelou não vira "não chegou"; a leitura
-- que falhou tenta de novo, e o vigia não dá alarme falso.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 284 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(45);

-- ---------- 1. a regra, oração por oração ----------
select ok(app.fala_de_visita(f), 'quer visitar: ' || f) from unnest(array[
  'Já conheço Pipa, quero visitar o terreno sábado',
  'Já conheço Pipa e quero visitar o terreno',
  'Hoje não consigo ir, posso visitar amanhã?',
  'Quero visitar sábado, domingo não posso ir',
  'Não podemos marcar uma visita?',
  'Não daria para visitar no sábado?',
  'Ainda não fui visitar, dá pra ir sábado?',
  'Não sei quando posso visitar',
  'Quero conhecer a casa',
  'Posso ver o apartamento amanhã?',
  'Já fui aí em Tabatinga, mas queria visitar o lote',
  'Estou em Pipa, consigo ver hoje?']) f;
select ok(not app.fala_de_visita(f), 'não quer visitar agora: ' || f) from unnest(array[
  'Obrigado pela visita de hoje',
  'Gostei muito da visita',
  'Cancela a visita',
  'Deixa pra lá, desisti da visita',
  'Estou em Natal, quanto custa o aluguel?',
  'Tenho uma visita aqui em casa, falo depois',
  'Já fui visitar o terreno',
  'Já conheço o terreno',
  'Não quero visitar',
  'Neste momento não pois estou em mobilidade e só poderia passar aí fazendo um desvio']) f;

-- ---------- o cenário ----------
insert into public.allowed_users (email, role, note) values ('a284@teste.local', 'admin', 'pgTAP 284');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028401'::uuid, 'a284@teste.local', '{"full_name":"Ana Admin"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028401'::uuid $$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2840000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2840000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('e2840000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.ana(), 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'admin'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.tem(p_tipo text, p_id uuid) returns boolean language plpgsql as $$
declare v boolean;
begin
  perform pg_temp.entrar();
  select exists (select 1 from jsonb_array_elements(public.para_decidir() -> 'grupos') g,
                               jsonb_array_elements(coalesce(g -> 'itens', '[]'::jsonb)) i
                  where g ->> 'tipo' = p_tipo and i ->> 'id' = p_id::text) into v;
  perform pg_temp.sair();
  return v;
end $$;
create function pg_temp.resultado(p_task uuid, p_res text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar();
  v := public.visita_resultado(p_task, p_res, null);
  perform pg_temp.sair();
  return v;
end $$;
create function pg_temp.estado(n int) returns text language sql as $$
  select v.estado from app.visitas_todas v where v.task_id = pg_temp.t(n) $$;

insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), (case when n = 2 then 'fornecedor' else 'produtor' end)::app.org_kind,
       (array['Alice', 'Dono do Lote', 'Caio', 'Davi', 'Eva', 'Fred', 'Gil'])[n],
       '+558490028400' || n, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana()
  from generate_series(1, 7) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+5584999928400', '+558490028400' || n, pg_temp.o(n),
       (array['Alice', 'Dono do Lote', 'Caio', 'Davi', 'Eva', 'Fred', 'Gil'])[n], pg_temp.ana()
  from generate_series(1, 7) n;

set local session_replication_role = replica;
update public.conversations set last_message_at = now() - interval '6 hours', last_inbound_at = now() - interval '6 hours',
       window_expires_at = now() + interval '18 hours', ia_pendente_desde = null
 where id in (select pg_temp.c(n) from generate_series(1, 7) n);
insert into public.tasks (id, title, kind, status, due_at, assignee_id, organization_id, created_by, origin, created_at, concluida_com_conversa) values
  -- Alice: a visita passou e a conversa foi concluída antes de alguém dizer como foi.
  (pg_temp.t(1), 'Visita Alice', 'visit', 'done', now() - interval '1 day', pg_temp.ana(), pg_temp.o(1), pg_temp.ana(), 'manual', now() - interval '3 days', pg_temp.c(1)),
  -- Dono do Lote: captação.
  (pg_temp.t(2), 'Visita ao proprietário', 'visit', 'todo', now() - interval '1 day', pg_temp.ana(), pg_temp.o(2), pg_temp.ana(), 'manual', now() - interval '3 days', null),
  -- Caio: outro dia proposto, sem resposta, e o dia passou. Davi: ainda vai chegar.
  (pg_temp.t(3), 'Visita a confirmar', 'visit', 'todo', now() - interval '1 day', pg_temp.ana(), pg_temp.o(3), pg_temp.ana(), 'manual', now() - interval '3 days', null),
  (pg_temp.t(4), 'Visita a confirmar', 'visit', 'todo', now() + interval '1 day', pg_temp.ana(), pg_temp.o(4), pg_temp.ana(), 'manual', now() - interval '3 days', null),
  -- Eva: a visita de hoje, que ela não fez.
  (pg_temp.t(5), 'Visita Eva', 'visit', 'todo', now() - interval '2 hours', pg_temp.ana(), pg_temp.o(5), pg_temp.ana(), 'manual', now() - interval '3 days', null),
  -- Fred: a visita das 15h que acabou às 14h50; e uma de amanhã.
  (pg_temp.t(6), 'Visita Fred', 'visit', 'todo', now() + interval '10 minutes', pg_temp.ana(), pg_temp.o(6), pg_temp.ana(), 'manual', now() - interval '3 days', null),
  (pg_temp.t(7), 'Visita Fred 2', 'visit', 'todo', now() + interval '1 day', pg_temp.ana(), pg_temp.o(6), pg_temp.ana(), 'manual', now() - interval '3 days', null);
insert into public.visita_pedidos (conversation_id, organization_id, situacao, marcada_para, task_id, decidido_por, decidido_em, criado_em) values
  (pg_temp.c(3), pg_temp.o(3), 'outro_dia', now() - interval '1 day', pg_temp.t(3), pg_temp.ana(), now() - interval '3 days', now() - interval '3 days'),
  (pg_temp.c(4), pg_temp.o(4), 'outro_dia', now() + interval '1 day', pg_temp.t(4), pg_temp.ana(), now() - interval '3 days', now() - interval '3 days');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at) values
  (pg_temp.c(1), 'in', 'text', 'received', 'Podemos marcar uma visita para conversar melhor?', 'system', now() - interval '6 hours'),
  (pg_temp.c(7), 'in', 'text', 'received', 'Bom dia', 'system', now() - interval '6 hours');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, sent_by, origin, created_at, error_code, apagada_em) values
  (pg_temp.c(7), 'out', 'text', 'failed', 'mandei errado', 'human', pg_temp.ana(), 'crm', now() - interval '5 hours', 'cancelada', now() - interval '5 hours');
set local session_replication_role = origin;

-- ---------- 2. a visita ----------
select ok(pg_temp.tem('visita_como_foi', pg_temp.t(1)), 'concluir a conversa não apaga a pergunta de como foi');
select is(pg_temp.estado(1), 'marcada', 'e, sem resposta, ela não conta como feita');
select ok(not pg_temp.tem('visita_sem_dia', pg_temp.c(1)), 'quem acabou de visitar não está "sem data" por falar da visita');
select is((pg_temp.resultado(pg_temp.t(1), 'gostou')) ->> 'ok', 'true', 'dá para responder depois de concluída');
select is(pg_temp.estado(1), 'realizada', 'e aí conta como feita');
select ok(not pg_temp.tem('visita_como_foi', pg_temp.t(2)), 'visita ao proprietário não pergunta se quer fazer proposta');
select is(pg_temp.estado(2), null, 'nem entra na conta de visitas de comprador');
select is(pg_temp.estado(3), 'cancelada', 'o dia proposto que passou sem resposta não é visita marcada');
select is(pg_temp.estado(4), 'a_confirmar', 'o que ainda vai chegar está a confirmar');
select is((pg_temp.resultado(pg_temp.t(6), 'gostou')) ->> 'ok', 'true', 'a visita que acabou 10 minutos antes da hora pode ser respondida');
select is((pg_temp.resultado(pg_temp.t(7), 'gostou')) ->> 'motivo', 'ainda_nao_aconteceu', 'a de amanhã, não');

-- ---------- 3. a retomada automática não fala com quem a equipe vai chamar ----------
select ok(app.ia_retomada_tem_visita(pg_temp.c(5), now() - interval '6 hours'), 'com a visita na agenda, a retomada espera');
select is((pg_temp.resultado(pg_temp.t(5), 'nao_foi')) ->> 'ok', 'true', 'a equipe diz que ela não foi');
select ok(app.ia_retomada_tem_visita(pg_temp.c(5), now() - interval '6 hours'), 'e a retomada continua esperando: a equipe já tem o próximo passo');
select ok(not app.ia_retomada_tem_visita(pg_temp.c(5), now() + interval '1 minute'), 'se a cliente escreve depois, vale a regra de sempre');
select is((select count(*)::int from public.messages m where m.conversation_id = pg_temp.c(5) and m.direction = 'out'), 0,
          'responder como foi não manda mensagem nenhuma');

-- ---------- 4. a mensagem cancelada ----------
select ok(not pg_temp.tem('mensagem_falhou', pg_temp.c(7)), 'a mensagem que a equipe cancelou não aparece como "não chegou"');

-- ---------- 5. a leitura: três tentativas, e o vigia sem alarme falso ----------
set local session_replication_role = replica;
update public.app_settings
   set value = value || jsonb_build_object('modulos', coalesce(value -> 'modulos', '{}'::jsonb) || '{"ficha": true}'::jsonb)
 where key = 'ia.crm_inteligente';
update public.conversations set ia_pendente_desde = null;
update public.conversations set ia_pendente_desde = now() - interval '6 hours' where id in (pg_temp.c(1), pg_temp.c(7));
insert into public.messages (conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.c(6), 'in', 'text', 'received', 'Tem lote menor?', 'system', now() - interval '6 hours');
update public.conversations set ia_pendente_desde = now() - interval '6 hours' where id = pg_temp.c(6);
delete from public.tasks where title like 'A leitura dos clientes parou%';
delete from public.ficha_da_conversa where updated_at > now() - interval '2 hours';
set local session_replication_role = origin;

create temp table fila284 as select app.ia_enfileirar_analises(20) as n;
select is((select n from fila284), 3, 'as três conversas vão para a leitura');
select ok((select bool_and(message ->> 'chave' = app.ia_chave_da_janela((message ->> 'conversation_id')::uuid))
             from pgmq.q_ai_jobs where message ->> 'purpose' = 'analisar_conversa'
              and (message ->> 'conversation_id')::uuid in (pg_temp.c(1), pg_temp.c(6), pg_temp.c(7))),
          'cada trabalho leva a chave da janela');
select is((select app.esteira_falhar('ai_jobs', q.msg_id, 'analisar_conversa:' || (q.message ->> 'chave'), 'timeout') ->> 'acao'
             from pgmq.q_ai_jobs q where (q.message ->> 'conversation_id')::uuid = pg_temp.c(6)
              and q.message ->> 'purpose' = 'analisar_conversa' limit 1),
          'reagendado', 'uma falha passageira tenta de novo, em vez de matar a janela');
select isnt(app.ia_leitura_vigiar(), null, 'três esperando há horas, sem ficha gravada: o vigia avisa');
delete from public.tasks where title like 'A leitura dos clientes parou%';
update public.ingest_dedup set processed_at = now() - interval '2 days'
 where queue = 'ai_jobs' and idempotency_key = 'analisar_conversa:' || app.ia_chave_da_janela(pg_temp.c(6));
select is(app.ia_leitura_vigiar(), null, 'a que falhou de vez há dias não é leitura parada');
update public.ingest_dedup set processed_at = null
 where queue = 'ai_jobs' and idempotency_key = 'analisar_conversa:' || app.ia_chave_da_janela(pg_temp.c(6));
set local session_replication_role = replica;
update public.organizations set do_not_contact = true where id = pg_temp.o(7);
set local session_replication_role = origin;
select is(app.ia_leitura_vigiar(), null, 'nem quem pediu para sair');

select * from finish();
rollback;
