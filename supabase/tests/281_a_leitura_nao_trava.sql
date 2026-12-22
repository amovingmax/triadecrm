-- =====================================================================
-- pgTAP — A leitura dos clientes não trava (migração 20261222130000)
--
-- Prova:
--   1. 25 conversas só com foto depois do último texto não ocupam a rodada: a
--      conversa nova, a mais recente de todas, é a que vai para a fila;
--   2. a janela que já foi para a fila não volta a ocupar vaga;
--   3. o áudio transcrito depois da leitura abre uma janela nova;
--   4. gravar a ficha solta a conversa que só recebeu foto depois do texto, e
--      mantém a que tem áudio esperando transcrição;
--   5. (Imova) o vigia: abre uma tarefa com 3 paradas, uma só, e nenhuma se
--      alguma ficha foi gravada nas últimas 2 h;
--   6. privilégios.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(17);

-- Sem gatilhos: o teste monta o estado e mede só as funções da leitura.
set local session_replication_role = replica;
update public.conversations set ia_pendente_desde = null;
delete from public.ficha_da_conversa;
insert into public.app_settings (key, value) values ('ia.crm_inteligente', '{}'::jsonb) on conflict (key) do nothing;
update public.app_settings
   set value = jsonb_set(jsonb_set(value, '{modulos}', coalesce(value -> 'modulos', '{}'::jsonb) || '{"ficha": true}'),
                         '{ficha}', coalesce(value -> 'ficha', '{}'::jsonb) || '{"debounce_min": 10, "teto_min": 30}')
 where key = 'ia.crm_inteligente';

insert into public.profiles (id, full_name, role, is_active)
values ('b2810000-0000-4000-8000-000000000001', 'Ada Admin', 'admin', true);
create function pg_temp.dono() returns uuid language sql immutable as
  $$ select 'b2810000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c2810000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m(n int) returns uuid language sql immutable as
  $$ select ('a2810000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- 25 presas (1 a 25): o texto já foi lido, e depois dele só há foto.
insert into public.conversations (id, assignee_id, channel, business_number, peer_phone_e164, last_message_at,
                                  ia_pendente_desde, ia_analisada_em)
select pg_temp.c(n), pg_temp.dono(), 'whatsapp', '+5584999928100', '+55849002810' || lpad(n::text, 2, '0'),
       now() - interval '20 days', now() - interval '30 days' + n * interval '1 minute', now() - interval '31 days'
  from generate_series(1, 25) n;
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
select pg_temp.m(n), pg_temp.c(n), 'in', 'text', 'received', 'Tem fotos?', 'system', now() - interval '31 days'
  from generate_series(1, 25) n;
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
select pg_temp.m(100 + n), pg_temp.c(n), 'out', 'image', 'sent', null, 'human', now() - interval '20 days'
  from generate_series(1, 25) n;
insert into public.ficha_da_conversa (conversation_id, resumo, intencao, score_intencao, analisada_em,
                                      ultima_mensagem_analisada, updated_at)
select pg_temp.c(n), 'Pediu fotos', 'AMBIGUO', 10, now() - interval '31 days', pg_temp.m(n), now() - interval '31 days'
  from generate_series(1, 25) n;

-- A nova (50): escreveu há 3 h e nunca foi lida.
insert into public.conversations (id, assignee_id, channel, business_number, peer_phone_e164, last_message_at, ia_pendente_desde)
values (pg_temp.c(50), pg_temp.dono(), 'whatsapp', '+5584999928100', '+5584900281050', now() - interval '3 hours', now() - interval '3 hours');
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.m(50), pg_temp.c(50), 'in', 'text', 'received', 'Vou ver um horário para visitar os terrenos', 'system',
        now() - interval '3 hours');

select is((select count(*)::int from app.ia_conversas_para_analisar(20)), 1,
          'as 25 só com foto não ocupam vaga nenhuma da rodada');
select is((select conversation_id from app.ia_conversas_para_analisar(20)), pg_temp.c(50),
          'quem vai para a leitura é a conversa nova, a mais recente de todas');
select ok(app.ia_tem_o_que_ler(pg_temp.c(1)) is null, 'foto depois do texto lido não é o que ler');
select ok(app.ia_tem_o_que_ler(pg_temp.c(50)) is not null, 'texto nunca lido é');

-- 2. A janela que já foi para a fila.
insert into public.ingest_dedup (queue, idempotency_key, msg_id)
values ('ai_jobs', 'analisar_conversa:' || app.ia_chave_da_janela(pg_temp.c(50)), 1);
select is((select count(*)::int from app.ia_conversas_para_analisar(20)), 0,
          'a janela que já foi para a fila não volta a ocupar vaga (mesmo que a leitura tenha falhado)');
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.m(51), pg_temp.c(50), 'in', 'text', 'received', 'Perfeito, obrigado', 'system', now() - interval '2 hours 50 minutes');
select is((select count(*)::int from app.ia_conversas_para_analisar(20)), 1,
          'a mensagem seguinte abre janela nova');

-- 3. O áudio transcrito depois da leitura.
insert into public.conversations (id, assignee_id, channel, business_number, peer_phone_e164, last_message_at,
                                  ia_pendente_desde, ia_analisada_em)
values (pg_temp.c(60), pg_temp.dono(), 'whatsapp', '+5584999928100', '+5584900281060', now() - interval '4 hours',
        now() - interval '4 hours', now() - interval '5 hours');
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at) values
  (pg_temp.m(60), pg_temp.c(60), 'in', 'text', 'received', 'Boa tarde', 'system', now() - interval '5 hours'),
  (pg_temp.m(61), pg_temp.c(60), 'in', 'audio', 'received', null, 'system', now() - interval '4 hours');
insert into public.ficha_da_conversa (conversation_id, resumo, intencao, score_intencao, analisada_em,
                                      ultima_mensagem_analisada, updated_at)
values (pg_temp.c(60), 'Cumprimentou', 'AMBIGUO', 5, now() - interval '5 hours', pg_temp.m(60), now() - interval '5 hours');
insert into public.ingest_dedup (queue, idempotency_key, msg_id)
values ('ai_jobs', 'analisar_conversa:' || app.ia_chave_da_janela(pg_temp.c(60)), 2);
select ok(not exists (select 1 from app.ia_conversas_para_analisar(20) where conversation_id = pg_temp.c(60)),
          'áudio sem transcrição ainda não é o que ler');
update public.messages set transcript = 'Quero ver o terreno de Pipa' where id = pg_temp.m(61);
select ok(exists (select 1 from app.ia_conversas_para_analisar(20) where conversation_id = pg_temp.c(60)),
          'transcrito depois da leitura, o áudio abre uma janela nova');

-- 4. Gravar a ficha: a foto não segura a marca; o áudio sem transcrição segura.
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.m(52), pg_temp.c(50), 'out', 'image', 'sent', null, 'human', now() - interval '2 hours 40 minutes');
select lives_ok($$ select app.ia_gravar_ficha(pg_temp.c(50),
  '{"resumo":"Quer visitar","intencao":"PEDIU_VISITA","scoreIntencao":70,"motivo":"pediu","sentimento":"positivo","confianca":0.8,"dadosInsuficientes":false}'::jsonb,
  null, 'leitura-do-cliente@v3', pg_temp.m(51)) $$, 'a ficha grava');
select ok((select ia_pendente_desde is null from public.conversations where id = pg_temp.c(50)),
          'só chegou foto depois do texto lido: a conversa sai da fila');
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
values (pg_temp.m(62), pg_temp.c(60), 'in', 'audio', 'received', null, 'system', now() - interval '3 hours');
select app.ia_gravar_ficha(pg_temp.c(60),
  '{"resumo":"Quer ver Pipa","intencao":"PEDIU_VISITA","scoreIntencao":70,"motivo":"pediu","sentimento":"positivo","confianca":0.8,"dadosInsuficientes":false}'::jsonb,
  null, 'leitura-do-cliente@v3', pg_temp.m(61)) into temp gravou60;
select ok((select ia_pendente_desde is not null from public.conversations where id = pg_temp.c(60)),
          'áudio que espera a transcrição mantém a conversa na fila');

-- 5. O vigia (só na Imova).
insert into public.conversations (id, assignee_id, channel, business_number, peer_phone_e164, last_message_at, ia_pendente_desde)
select pg_temp.c(n), pg_temp.dono(), 'whatsapp', '+5584999928100', '+55849002810' || n, now() - interval '3 hours', now() - interval '3 hours'
  from generate_series(70, 72) n;
insert into public.messages (id, conversation_id, direction, type, status, body, author_kind, created_at)
select pg_temp.m(n), pg_temp.c(n), 'in', 'text', 'received', 'Qual o valor?', 'system', now() - interval '3 hours'
  from generate_series(70, 72) n;
create function pg_temp.vigia() returns boolean language plpgsql as $$
declare v uuid;
begin
  if to_regprocedure('app.ia_leitura_vigiar(timestamptz)') is null then return null; end if;
  execute 'select app.ia_leitura_vigiar()' into v;
  return v is not null;
end $$;
create function pg_temp.imova() returns boolean language sql as
  $$ select (select i.empresa from app.identidade i) is distinct from 'komune' $$;

select case when pg_temp.imova() then ok(not pg_temp.vigia(), 'com ficha gravada há pouco, o vigia fica quieto')
            else pass('KOMUNE: sem vigia') end;
update public.ficha_da_conversa set updated_at = now() - interval '3 hours';
select case when pg_temp.imova() then ok(pg_temp.vigia(), 'três paradas há mais de 2 h e nenhuma ficha: abre a tarefa')
            else pass('KOMUNE: sem vigia') end;
select case when pg_temp.imova() then ok(not pg_temp.vigia(), 'uma tarefa só')
            else pass('KOMUNE: sem vigia') end;
select is((select count(*)::int from public.messages where direction = 'out' and created_at > now() - interval '1 minute'), 0,
          'nada sai no WhatsApp');

-- 6. Privilégios.
select ok(not has_function_privilege('authenticated', 'app.ia_tem_o_que_ler(uuid)', 'execute'), 'authenticated não lê a janela');
select ok(not has_function_privilege('authenticated', 'app.ia_chave_da_janela(uuid)', 'execute'), 'nem a chave');

select * from finish();
rollback;
