-- =====================================================================
-- pgTAP — a chamada que a Meta recusou volta para a equipe (migração 20261222210000, Imova)
--
-- Prova: o lead do portal chamado sozinho, cuja mensagem a Meta recusou, volta a "Novo",
-- com a anotação na ficha; não é chamado de novo; se a pessoa escreveu, ou alguém da
-- equipe pegou, o lead fica como está; a mensagem que chegou não muda nada; nada é enviado.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 289 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(16);

insert into public.allowed_users (email, role, note) values ('a289@teste.local', 'admin', 'pgTAP 289');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028901'::uuid, 'a289@teste.local', '{"full_name":"Ana Admin"}');
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2890000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2890000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('d2890000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m(n int) returns uuid language sql immutable as $$ select ('e2890000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.lead(n int) returns text language sql stable as $$ select situacao from public.portal_leads where id = pg_temp.l(n) $$;
create function pg_temp.chamada(n int) returns text language sql stable as $$
  select situacao || coalesce(':' || motivo, '') from public.portal_lead_chamadas_sozinhas where lead_id = pg_temp.l(n) $$;

-- 1 recusada · 2 recusada, mas a pessoa escreveu · 3 recusada, e a equipe já pegou ·
-- 4 chegou · 5 recusada há 40 dias
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'pgTAP289 ' || n, '+558490028900' || n, (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 5) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp', '+5584999928900', '+558490028900' || n, pg_temp.o(n), 'Pessoa ' || n from generate_series(1, 5) n;
set local session_replication_role = replica;
insert into public.messages (id, conversation_id, organization_id, direction, type, status, body, author_kind, origin,
                             template_id, created_at, failed_at, error_code)
select pg_temp.m(n), pg_temp.c(n), pg_temp.o(n), 'out', 'template', case when n = 4 then 'delivered' else 'failed' end::app.msg_status,
       'Olá! Aqui é da Imova.', 'bot_fixed', 'crm',
       (select t.id from public.message_templates t where t.template_code = 'IMV-LEAD-PORTAL' limit 1),
       now() - interval '1 hour', case when n = 4 then null else now() - interval '59 minutes' end,
       case when n = 4 then null else '131042' end
  from generate_series(1, 5) n;
insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.c(2), pg_temp.o(2), 'in', 'text', 'received', 'Oi, vi o terreno', 'system', 'crm', now() - interval '10 minutes');
insert into public.portal_leads (id, origem, origin_lead_id, tipos, transacao, situacao, recebido_em, recebido_no_portal_em,
                                 conversation_id, organization_id, responsavel_id)
select pg_temp.l(n), 'grupo_olx', 'pgtap-289-' || n, '{PHONE_VIEW}', 'SELL', 'em_atendimento', now() - interval '2 hours',
       now() - interval '2 hours', pg_temp.c(n), pg_temp.o(n), case when n = 3 then 'a0000000-0000-4000-8000-000000028901'::uuid end
  from generate_series(1, 5) n;
insert into public.portal_lead_chamadas_sozinhas (lead_id, situacao, tentativas, ultima_em, conversation_id, message_id)
select pg_temp.l(n), 'enviado', 1, case when n = 5 then now() - interval '40 days' else now() - interval '1 hour' end,
       pg_temp.c(n), pg_temp.m(n) from generate_series(1, 5) n;
set local session_replication_role = origin;
create temp table saidas289 as select count(*)::int as n from public.messages where direction = 'out';

update public.app_settings set value = value || '{"ligada": true}' where key = 'ia.chamar_sozinha';
create temp table roda289 as select app.chamar_sozinha_rodar() as r;
select is((select (r ->> 'erros')::int from roda289), 0, 'a rotina de sempre confere, sem erro');

select is(pg_temp.lead(1), 'novo', 'a chamada recusada: o lead volta a Novo');
select is(pg_temp.chamada(1), 'desistiu:meta_recusou', 'e a chamada deixa de contar como enviada');
select is((select a.body from public.activities a where a.organization_id = pg_temp.o(1) and a.metadata ->> 'origin' = 'chamada_recusada'),
          'A mensagem automática para este lead do portal não chegou: a Meta recusou o envio (problema no pagamento da conta da Meta). O lead voltou para Novo.',
          'a ficha conta o que houve');
select is(pg_temp.lead(2), 'em_atendimento', 'a pessoa escreveu: continua em atendimento');
select is(pg_temp.chamada(2), 'desistiu:meta_recusou', 'mas a chamada fica marcada como recusada');
select is(pg_temp.lead(3), 'em_atendimento', 'a equipe já pegou: continua com ela');
select is(pg_temp.lead(4), 'em_atendimento', 'a mensagem que chegou não muda nada');
select is(pg_temp.chamada(4), 'enviado', 'nem a chamada dela');
select is(pg_temp.chamada(5), 'enviado', 'o que é de mais de 30 dias fica como está');

select is(app.chamadas_que_a_meta_recusou(), 0, 'a volta seguinte não acha mais nada');
select is((select count(*)::int from public.activities a where a.metadata ->> 'origin' = 'chamada_recusada' and a.organization_id in (select pg_temp.o(n) from generate_series(1, 5) n)), 3,
          'uma anotação por lead, sem repetir');
select app.chamar_sozinha_rodar();
select is(pg_temp.chamada(1), 'desistiu:meta_recusou', 'e o lead não é chamado de novo sozinho');
select is((select count(*)::int from public.messages where direction = 'out'), (select n from saidas289), 'nenhuma mensagem saiu');
select is((select count(*)::int from public.audit_log where table_name = 'portal_leads' and row_id = pg_temp.l(1)::text
            and new_data ->> 'chamada_sozinha' = 'meta_recusou'), 1, 'a auditoria registra');
select ok(not has_function_privilege('authenticated', 'app.chamadas_que_a_meta_recusou()', 'execute'), 'ninguém chama por fora');

select * from finish();
rollback;
