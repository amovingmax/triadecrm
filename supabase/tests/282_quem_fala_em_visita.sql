-- =====================================================================
-- pgTAP — Quem fala em visita não se perde, e a visita conta
-- (migrações 20261222120000, 20261222140000 e 20261222150000, Imova)
--
-- Prova:
--   1. a regra que lê "quer visitar" acerta as falas reais de dezembro e não pega
--      recusa, quem já foi, nem "conhecer a imobiliária";
--   2. o caso de 21/12: falou em visitar e disse "obrigado", e a conversa não é
--      concluída sozinha; quem o Funil leu como sem interesse, pode;
--   3. "Para decidir" mostra quem falou em visitar (com a hora da janela), a visita
--      sem resultado e a mensagem que não chegou; some quando a equipe escreve;
--   4. a visita aprovada conta: na visão comum, no painel e na leitura do cliente;
--   5. o resultado da visita: os quatro, a correção, o próximo passo e quem pode;
--   6. o pedido parado ganha um lembrete, um só, no expediente;
--   7. "outro dia" com a janela fechada não gasta o pedido;
--   8. nada sai no WhatsApp; privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 282 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(55);

insert into public.allowed_users (email, role, note) values
  ('a282@teste.local', 'admin', 'pgTAP 282'), ('s282@teste.local', 'sdr', 'pgTAP 282');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028201'::uuid, 'a282@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000028202'::uuid, 's282@teste.local', '{"full_name":"Sol Vende"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028201'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028202'::uuid $$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2820000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2820000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m(n int) returns uuid language sql immutable as $$ select ('d2820000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('e2820000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.entrar(p_id uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.grupo(p_tipo text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(pg_temp.ana(), 'admin');
  select g into v from jsonb_array_elements(public.para_decidir() -> 'grupos') g where g ->> 'tipo' = p_tipo;
  perform pg_temp.sair();
  return coalesce(v, '{}'::jsonb);
end $$;
create function pg_temp.tem(p_tipo text, p_id uuid) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(coalesce(pg_temp.grupo(p_tipo) -> 'itens', '[]'::jsonb)) i
                  where i ->> 'id' = p_id::text)
$$;
create function pg_temp.resultado(p_quem uuid, p_papel text, p_task uuid, p_res text, p_obs text default null)
returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(p_quem, p_papel);
  v := public.visita_resultado(p_task, p_res, p_obs);
  perform pg_temp.sair();
  return v;
end $$;

-- ---------- 1. a regra, nas falas reais ----------
select ok(app.fala_de_visita('Certo, vou ver essa semana um horario para visitar os terrenos'), 'visitar os terrenos');
select ok(app.fala_de_visita('Posso visitar esse terreno amanhã de manhã?'), 'visitar amanhã');
select ok(app.fala_de_visita('Ótimo, bom dia estarei indo a pipa na próxima semana'), 'estarei indo a Pipa');
select ok(app.fala_de_visita('Podemos  marcar uma visita?'), 'marcar uma visita, com espaço dobrado');
select ok(app.fala_de_visita('quero ir ao terreno amanha as 10hr da manhã'), 'ir ao terreno');
select ok(app.fala_de_visita('Posso ir ver o terreno no sábado?'), 'ir ver no sábado');
select ok(app.fala_de_visita('Dá pra ver o lote no domingo?'), 'ver o lote no domingo');
select ok(not app.fala_de_visita('Vou ver o terreno na internet'), 'ver na internet não conta');
select ok(not app.fala_de_visita('Dá para ir ver o vídeo depois?'), 'ir ver o vídeo não conta');
select ok(not app.fala_de_visita('Neste momento não pois estou em mobilidade e só poderia passar aí fazendo um desvio'), 'recusa não conta');
select ok(not app.fala_de_visita('Gostaria de conhecer a Imobiliária?'), 'conhecer a imobiliária não é visita');
select ok(not app.fala_de_visita('Já visitei o terreno no mês passado'), 'quem já foi não conta');
select ok(not app.fala_de_visita('Não vou conseguir visitar'), 'não vou conseguir não conta');
select ok(not app.fala_de_visita(null), 'vazio não conta');

-- ---------- o cenário ----------
insert into public.anuncios (id, codigo, titulo, tipo, bairro, cidade, endereco)
values (pg_temp.o(900), 'PGT282', 'Terreno em Pipa', 'terreno', 'Pipa', 'Tibau do Sul', 'Rua do Céu');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', (array['Alice Um', 'Bia Dois', 'Caio Três', 'Davi Quatro', 'Eva Cinco'])[n],
       '+558490028200' || n, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana()
  from generate_series(1, 5) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id,
                                  last_message_at, last_inbound_at, window_expires_at)
select pg_temp.c(n), 'whatsapp', '+5584999928200', '+558490028200' || n, pg_temp.o(n),
       (array['Alice Um', 'Bia Dois', 'Caio Três', 'Davi Quatro', 'Eva Cinco'])[n], pg_temp.ana(),
       now() - interval '2 hours', now() - interval '2 hours', now() + interval '22 hours'
  from generate_series(1, 5) n;
-- Daqui em diante sem gatilhos: o teste monta o passado e mede as funções.
set local session_replication_role = replica;
update public.conversations set last_message_at = now() - interval '2 hours', last_inbound_at = now() - interval '2 hours',
       window_expires_at = now() + interval '22 hours'
 where id in (select pg_temp.c(n) from generate_series(1, 5) n);
-- Alice é o caso de 21/12: "vou ver um horário para visitar" e, um minuto depois, "obrigado".
-- Bia só agradece.
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at) values
  (pg_temp.m(1), pg_temp.c(1), 'in', 'text', 'received', 'Certo, vou ver essa semana um horario para visitar os terrenos', 'system', now() - interval '2 hours 1 minute'),
  (pg_temp.m(2), pg_temp.c(1), 'in', 'text', 'received', 'Perfeito obrigado', 'system', now() - interval '2 hours'),
  (pg_temp.m(3), pg_temp.c(2), 'in', 'text', 'received', 'Tem fotos?', 'system', now() - interval '2 hours 1 minute'),
  (pg_temp.m(4), pg_temp.c(2), 'in', 'text', 'received', 'Perfeito obrigado', 'system', now() - interval '2 hours');

-- ---------- 2. a conclusão automática espera ----------
select is(app.corretor_trava(pg_temp.c(2), pg_temp.m(4)), null, 'quem só agradeceu pode ser concluído, como antes');
select is(app.corretor_trava(pg_temp.c(1), pg_temp.m(2)), 'falou_em_visita', 'quem falou em visitar, não');
insert into public.funil_clientes (conversation_id, temperatura, motivos, pontos, desde, atualizada_em)
values (pg_temp.c(1), 'frio', array['sem_interesse'], 1, now(), now());
select is(app.corretor_trava(pg_temp.c(1), pg_temp.m(2)), null, 'se depois perdeu o interesse, pode');
delete from public.funil_clientes where conversation_id = pg_temp.c(1);

-- ---------- 3. Para decidir ----------
select ok(pg_temp.tem('visita_sem_dia', pg_temp.c(1)), 'quem falou em visitar aparece em Para decidir');
select ok(not pg_temp.tem('visita_sem_dia', pg_temp.c(2)), 'quem só pediu foto, não');
select matches((select i ->> 'detalhe' from jsonb_array_elements(pg_temp.grupo('visita_sem_dia') -> 'itens') i
                 where i ->> 'id' = pg_temp.c(1)::text),
               '^responder até [0-9]{2}/[0-9]{2} às [0-9]{2}h[0-9]{2} · “Certo, vou ver', 'com a hora da janela e a fala dele');
update public.conversations set window_expires_at = now() - interval '1 minute' where id = pg_temp.c(1);
select matches((select i ->> 'detalhe' from jsonb_array_elements(pg_temp.grupo('visita_sem_dia') -> 'itens') i
                 where i ->> 'id' = pg_temp.c(1)::text),
               '^a janela de 24 h fechou: só com modelo', 'e avisa quando a janela já fechou');
update public.conversations set arquivada_em = now(), arquivada_por = null where id = pg_temp.c(1);
select ok(pg_temp.tem('visita_sem_dia', pg_temp.c(1)), 'a conversa que o sistema concluiu sozinho continua na lista');
update public.conversations set arquivada_por = pg_temp.ana() where id = pg_temp.c(1);
select ok(not pg_temp.tem('visita_sem_dia', pg_temp.c(1)), 'a que uma pessoa concluiu, não');
update public.conversations set arquivada_em = null, arquivada_por = null where id = pg_temp.c(1);
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.m(5), pg_temp.c(1), 'out', 'text', 'sent', 'Que bom!', 'bot_ai', now() - interval '1 hour 59 minutes');
select ok(pg_temp.tem('visita_sem_dia', pg_temp.c(1)), 'a fala da IA não tira da lista');
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, sent_by, origin, created_at)
values (pg_temp.m(6), pg_temp.c(1), 'out', 'text', 'sent', 'Segunda ou quarta?', 'human', pg_temp.ana(), 'crm', now() - interval '1 hour');
select ok(not pg_temp.tem('visita_sem_dia', pg_temp.c(1)), 'a resposta da equipe tira');
delete from public.messages where id in (pg_temp.m(5), pg_temp.m(6));
insert into public.visita_pedidos (id, conversation_id, organization_id, anuncio_id, imovel_codigo, situacao, criado_em)
values (pg_temp.t(90), pg_temp.c(1), pg_temp.o(1), pg_temp.o(900), 'PGT282', 'pendente', now() - interval '110 minutes');
select ok(not pg_temp.tem('visita_sem_dia', pg_temp.c(1)), 'com o pedido de visita aberto, quem aparece é o pedido');

-- A mensagem que não chegou.
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, origin, created_at, error_code)
values (pg_temp.m(7), pg_temp.c(3), 'out', 'text', 'failed', 'Oi, Caio!', 'bot_ai', 'crm', now() - interval '1 day', '131042');
select ok(pg_temp.tem('mensagem_falhou', pg_temp.c(3)), 'a última mensagem que falhou aparece');
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.m(8), pg_temp.c(3), 'out', 'text', 'delivered', 'Oi de novo', 'bot_ai', 'crm', now() - interval '20 hours');
select ok(not pg_temp.tem('mensagem_falhou', pg_temp.c(3)), 'se outra chegou depois, some');

-- ---------- 4. a visita aprovada conta ----------
-- Davi: pedido da IA aprovado, visita ontem às 15h. Eva: visita marcada à mão, anteontem.
insert into public.tasks (id, title, kind, status, due_at, assignee_id, organization_id, created_by, origin, created_at) values
  (pg_temp.t(4), 'Visita · Davi', 'visit', 'todo', now() - interval '1 day', pg_temp.ana(), pg_temp.o(4), pg_temp.ana(), 'manual', now() - interval '1 hour'),
  (pg_temp.t(5), 'Visita · Eva', 'visit', 'todo', now() - interval '2 days', pg_temp.sol(), pg_temp.o(5), pg_temp.sol(), 'manual', now() - interval '3 days'),
  (pg_temp.t(6), 'Visita futura', 'visit', 'todo', now() + interval '5 days', pg_temp.sol(), pg_temp.o(5), pg_temp.sol(), 'manual', now() - interval '3 days');
insert into public.visita_pedidos (conversation_id, organization_id, anuncio_id, situacao, marcada_para, task_id, decidido_por, criado_em)
values (pg_temp.c(4), pg_temp.o(4), pg_temp.o(900), 'aprovada', now() - interval '1 day', pg_temp.t(4), pg_temp.ana(), now() - interval '3 days');
insert into public.visita_imoveis (task_id, anuncio_id, codigo, endereco, origem)
values (pg_temp.t(4), pg_temp.o(900), 'PGT282', 'Rua do Céu', 'crm');
select results_eq($$ select estado, marcada_por, conversation_id from app.visitas_todas where task_id = pg_temp.t(4) $$,
                  $$ values ('marcada'::text, 'robo'::text, pg_temp.c(4)) $$, 'a visita que a IA trouxe e o admin aprovou é uma visita');
select is((select marcada_por from app.visitas_todas where task_id = pg_temp.t(5)), 'pessoa', 'a marcada à mão, também');
create function pg_temp.painel() returns int language plpgsql as $$
declare v int;
begin
  perform pg_temp.entrar(pg_temp.ana(), 'admin');
  v := (public.meu_dia_painel('hoje') #>> '{numeros,visitas,agora}')::int;
  perform pg_temp.sair();
  return v;
end $$;
select cmp_ok(pg_temp.painel(), '>=', 1, 'o painel do dia conta a visita marcada hoje');
select is(jsonb_array_length(app.ia_entrada_do_cliente(pg_temp.c(4)) -> 'visitas'), 1, 'a leitura do cliente sabe da visita');
select ok(pg_temp.tem('visita_como_foi', pg_temp.t(4)), 'a visita de ontem sem resultado pergunta como foi');
select ok(not pg_temp.tem('visita_como_foi', pg_temp.t(6)), 'a futura, não');
select matches((select i ->> 'detalhe' from jsonb_array_elements(pg_temp.grupo('visita_como_foi') -> 'itens') i
                 where i ->> 'id' = pg_temp.t(4)::text), '^visita de .* · PGT282$', 'com o dia e o imóvel');

-- ---------- 5. o resultado ----------
set local session_replication_role = origin;
select is(pg_temp.resultado(pg_temp.ana(), 'admin', pg_temp.t(6), 'gostou') ->> 'motivo', 'ainda_nao_aconteceu', 'visita futura não tem resultado');
select is(pg_temp.resultado(pg_temp.ana(), 'admin', pg_temp.t(4), 'adorou') ->> 'motivo', 'resultado_invalido', 'só os quatro resultados');
select is(pg_temp.resultado(pg_temp.ana(), 'embaixador', pg_temp.t(4), 'gostou') ->> 'motivo', 'sem_permissao', 'embaixador não responde');
select is(pg_temp.resultado(pg_temp.sol(), 'sdr', pg_temp.t(4), 'gostou', 'Quer proposta com 30% de entrada') ->> 'ok', 'true', 'o SDR responde que gostou');
select is((select status::text from public.tasks where id = pg_temp.t(4)), 'done', 'a visita fica feita');
select is((select estado from app.visitas_todas where task_id = pg_temp.t(4)), 'realizada', 'e conta como realizada');
select results_eq($$ select t.title, t.kind::text, t.assignee_id from public.visita_resultados r join public.tasks t on t.id = r.proxima_task_id
                      where r.task_id = pg_temp.t(4) $$,
                  $$ values ('Ligar para Davi: gostou da visita. Perguntar se quer fazer proposta'::text, 'call'::text, pg_temp.sol()) $$,
                  'com a ligação da proposta para quem respondeu');
select ok(not pg_temp.tem('visita_como_foi', pg_temp.t(4)), 'e sai de Para decidir');
create temp table antiga as select proxima_task_id as id from public.visita_resultados where task_id = pg_temp.t(4);
select is(pg_temp.resultado(pg_temp.ana(), 'admin', pg_temp.t(4), 'nao_foi') ->> 'ok', 'true', 'dá para corrigir');
select is((select status::text from public.tasks where id = (select id from antiga)), 'cancelled', 'a correção troca o próximo passo');
select is((select estado from app.visitas_todas where task_id = pg_temp.t(4)), 'nao_compareceu', 'e a conta: não compareceu');
select is(pg_temp.resultado(pg_temp.ana(), 'admin', pg_temp.t(5), 'remarcou') ->> 'proximo_passo', null,
          'remarcou, e a visita nova já está na agenda: sem tarefa à toa');
select is((select estado from app.visitas_todas where task_id = pg_temp.t(5)), 'cancelada', 'a remarcada não conta duas vezes');

-- ---------- 6. um lembrete ----------
create function pg_temp.expediente() returns boolean language sql stable as $$
  select app.eh_dia_util((now() at time zone 'America/Fortaleza')::date)
     and (now() at time zone 'America/Fortaleza')::time between time '08:00' and time '18:00' $$;
create function pg_temp.lembretes() returns int language sql as $$
  select count(*)::int from app.push_fila where chave = 'visita_lembrete:' || pg_temp.t(90) || ':' || pg_temp.ana() $$;
set local session_replication_role = replica;
update public.conversations set window_expires_at = now() + interval '20 hours' where id = pg_temp.c(1);
update public.visita_pedidos set criado_em = greatest(now() - interval '110 minutes', date_trunc('day', now() at time zone 'America/Fortaleza') at time zone 'America/Fortaleza')
 where id = pg_temp.t(90);
select app.avisos_push_varrer_visitas() into temp v1;
select is(pg_temp.lembretes(), 0, 'pedido de hoje, com a janela longe de fechar: sem lembrete');
-- A cobrança dos 30 minutos (29/12/2026) saiu há duas horas.
update app.push_fila set criado_em = now() - interval '2 hours' where chave like 'visita_cobranca:%';
update public.conversations set window_expires_at = now() + interval '2 hours' where id = pg_temp.c(1);
update public.visita_pedidos set criado_em = now() - interval '110 minutes' where id = pg_temp.t(90);
select app.avisos_push_varrer_visitas() into temp v2;
select is(pg_temp.lembretes(), case when pg_temp.expediente() then 1 else 0 end, 'a janela fecha em 2 h: um lembrete (no expediente)');
select app.avisos_push_varrer_visitas() into temp v3;
select is(pg_temp.lembretes(), case when pg_temp.expediente() then 1 else 0 end, 'e só um');

-- ---------- 7. outro dia com a janela fechada ----------
update public.conversations set window_expires_at = now() - interval '1 minute' where id = pg_temp.c(1);
create function pg_temp.decidir(p_dec text, p_quando timestamptz) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(pg_temp.ana(), 'admin');
  v := public.visita_pedido_decidir(pg_temp.t(90), p_dec, p_quando, null);
  perform pg_temp.sair();
  return v;
end $$;
select is(pg_temp.decidir('outro_dia', now() + interval '6 days') ->> 'motivo', 'janela_fechada', 'a proposta não chegaria ao cliente');
select is((select situacao from public.visita_pedidos where id = pg_temp.t(90)), 'pendente', 'o pedido continua aberto');

-- ---------- 8. nada sai, e privilégios ----------
select is((select count(*)::int from public.messages where status = 'queued'), 0, 'nenhuma mensagem foi para a fila do WhatsApp');
select ok(not has_function_privilege('anon', 'public.visita_resultado(uuid, text, text)', 'execute')
          and not has_table_privilege('authenticated', 'public.visita_resultados', 'insert')
          and not has_function_privilege('authenticated', 'app.visita_sem_dia(uuid, int)', 'execute'),
          'só a função grava, e só quem entrou chama');

select * from finish();
rollback;
