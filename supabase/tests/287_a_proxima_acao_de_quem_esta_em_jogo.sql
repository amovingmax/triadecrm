-- =====================================================================
-- pgTAP — a próxima ação só de quem está em jogo (migração 20261222190000, Imova)
--
-- Prova: o cliente concluído e o Parceiro perdem a próxima ação automática e o cartão
-- deles diz por quê e vai para o fim da coluna; a ação escrita por uma pessoa fica; quem
-- volta a escrever volta a ter ação; a resposta da IA conta como resposta, e a promessa
-- da IA, não; quem comprou pela Imova não é "só Parceiro".
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 287 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(24);

insert into public.allowed_users (email, role, note) values ('a287@teste.local', 'admin', 'pgTAP 287');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028701'::uuid, 'a287@teste.local', '{"full_name":"Ana Admin"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000028701'::uuid $$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2870000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2870000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(n int) returns uuid language sql immutable as $$ select ('d2870000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.regra(n int) returns text language sql stable as $$
  select a.regra from public.proximas_acoes_automaticas a where a.deal_id = pg_temp.d(n) $$;
create function pg_temp.acao(n int) returns text language sql stable as $$
  select dl.next_action from public.deals dl where dl.id = pg_temp.d(n) $$;
create function pg_temp.fala(n int, p_dir text, p_autor text, p_texto text, p_ha interval) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, sent_by, created_at)
  values (pg_temp.c(n), p_dir::app.msg_direction, 'text', case when p_dir = 'in' then 'received' else 'read' end::app.msg_status,
          p_texto, p_autor, 'crm', case when p_autor = 'human' then pg_temp.ana() end, now() - p_ha)
  returning id into v;
  return v;
end $$;

-- 1 em jogo · 2 concluído · 3 inquilino · 4 parceiro que comprou · 5 concluído com ação
-- escrita por gente · 6 a IA respondeu · 7 a IA prometeu voltar
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'pgTAP287 cliente ' || n, '+558490028700' || n,
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ana()
  from generate_series(1, 7) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+5584999928700', '+558490028700' || n, pg_temp.o(n), 'Cliente ' || n, pg_temp.ana()
  from generate_series(1, 7) n;
set local session_replication_role = replica;
insert into public.deals (id, organization_id, pipeline_id, stage_id, owner_id, status, entered_stage_at)
select pg_temp.d(n), pg_temp.o(n), s.pipeline_id, s.id, pg_temp.ana(), 'open', now() - interval '3 days'
  from generate_series(1, 7) n
 cross join (select s.id, s.pipeline_id from public.stages s join public.pipelines p on p.id = s.pipeline_id
              where not s.is_terminal and not s.is_entry and s.retired_at is null and p.kind = 'produtor'
              order by s.position limit 1) s;
select pg_temp.fala(n, 'in', 'system', 'Qual o valor do terreno?', interval '3 hours') from generate_series(1, 7) n;
select pg_temp.fala(2, 'out', 'human', 'Combinado, obrigada!', interval '2 hours');
select pg_temp.fala(5, 'out', 'human', 'Combinado!', interval '2 hours');
insert into public.consultoria (organization_id, tipo) values (pg_temp.o(3), 'inquilino'), (pg_temp.o(4), 'colaborador');
insert into public.deals (organization_id, pipeline_id, stage_id, owner_id, status, entered_stage_at)
select pg_temp.o(4), s.pipeline_id, s.id, pg_temp.ana(), 'won', now() - interval '60 days'
  from public.stages s join public.pipelines p on p.id = s.pipeline_id
 where p.kind = 'fornecedor' and s.is_won and s.retired_at is null limit 1;
insert into public.ia_respostas (conversation_id, message_id, corpo, acao)
values (pg_temp.c(6), pg_temp.fala(6, 'out', 'bot_ai', 'Custa R$ 400 mil.', interval '2 hours'), 'Custa R$ 400 mil.', 'respondeu'),
       (pg_temp.c(7), pg_temp.fala(7, 'out', 'bot_ai', 'Vou verificar e te retorno.', interval '2 hours'), 'Vou verificar e te retorno.', 'passou_para_pessoa');
set local session_replication_role = origin;
update public.conversations set last_inbound_at = now() - interval '3 hours', window_expires_at = now() + interval '21 hours'
 where id in (select pg_temp.c(n) from generate_series(1, 7) n);

-- Antes de concluir: todos têm ação (o Parceiro nunca).
select app.proxima_acao_gravar(pg_temp.d(n)) from generate_series(1, 7) n;
select ok(pg_temp.acao(1) is not null, 'quem está em jogo tem próxima ação');
select ok(pg_temp.acao(2) is not null, 'e quem ainda não foi concluído também');

-- ---------- 1. quem está fora do jogo ----------
update public.deals set next_action = 'Ligar para a mãe dele', next_action_at = now() + interval '2 days' where id = pg_temp.d(5);
select app.proxima_acao_gravar(pg_temp.d(5));
set local session_replication_role = replica;
update public.conversations set arquivada_em = now() - interval '1 hour' where id in (pg_temp.c(2), pg_temp.c(5));
set local session_replication_role = origin;
select is(app.fora_do_jogo(pg_temp.o(1)), null, 'em jogo');
select is(app.fora_do_jogo(pg_temp.o(2)), 'concluido', 'a conversa concluída');
select is(app.fora_do_jogo(pg_temp.o(3)), 'parceiro', 'o inquilino');
select is(app.fora_do_jogo(pg_temp.o(4)), null, 'o colaborador que comprou pela Imova continua cliente');
select is(app.fora_do_jogo(null), null, 'sem ficha: em jogo');

select app.proxima_acao_gravar(pg_temp.d(n)) from generate_series(1, 7) n;
select ok(pg_temp.acao(2) is null and (select next_action_at from public.deals where id = pg_temp.d(2)) is null, 'concluído: a ação automática sai');
select is(pg_temp.regra(2), 'concluido', 'e fica anotado por quê');
select ok(pg_temp.acao(3) is null and pg_temp.regra(3) = 'parceiro', 'inquilino: sem próxima ação');
select ok(pg_temp.acao(4) is not null, 'o colaborador que comprou tem ação');
select is(pg_temp.acao(5), 'Ligar para a mãe dele', 'a ação que uma pessoa escreveu fica, mesmo concluído');
select ok(pg_temp.acao(1) is not null, 'quem está em jogo não perdeu nada');

-- ---------- 2. a resposta da IA ----------
select is((select x.regra from app.proxima_acao_calcular(pg_temp.d(1), now()) x), 'responder', 'sem resposta: responder');
select isnt((select x.regra from app.proxima_acao_calcular(pg_temp.d(6), now()) x), 'responder', 'a IA respondeu: não é mais "responder"');
select is((select x.regra from app.proxima_acao_calcular(pg_temp.d(7), now()) x), 'responder', 'a IA prometeu voltar: a vez é da equipe');

-- ---------- 3. o quadro do Funil ----------
create function pg_temp.cartoes() returns table (ordem bigint, org uuid, parada text) language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.ana(), 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'admin'))::text, true);
  execute 'set local role authenticated';
  v := public.pipeline_board((select p.pipeline_id from public.deals p where p.id = pg_temp.d(1)), p_q => 'pgTAP287', p_limit_per_stage => 200);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return query select k.n, (k.c ->> 'organization_id')::uuid, k.c ->> 'parada'
    from jsonb_array_elements(v -> 'stages') s
   cross join lateral jsonb_array_elements(s -> 'cards') with ordinality as k (c, n);
end $$;
create temp table quadro287 as select * from pg_temp.cartoes();
select is((select count(*)::int from quadro287), 7, 'os sete cartões continuam no quadro');
select is((select parada from quadro287 where org = pg_temp.o(2)), 'concluido', 'o cartão diz "concluído"');
select is((select parada from quadro287 where org = pg_temp.o(3)), 'parceiro', 'o cartão diz "parceiro"');
select ok((select parada is null from quadro287 where org = pg_temp.o(1)), 'o de quem está em jogo não diz nada');
select ok((select parada is null from quadro287 where org = pg_temp.o(5)), 'nem o que tem ação escrita por gente');
select ok((select min(ordem) from quadro287 where parada is not null) > (select max(ordem) from quadro287 where parada is null),
          'quem está fora do jogo fica no fim da coluna');

-- ---------- 4. voltar ao jogo ----------
select pg_temp.fala(2, 'in', 'system', 'Oi, pensei melhor: ainda tem o terreno?', interval '0');
select app.proxima_acao_gravar(pg_temp.d(2));
select is(pg_temp.regra(2), 'responder', 'o cliente voltou a escrever: a ação volta');
update public.proximas_acoes_automaticas set calculada_em = now() where deal_id = pg_temp.d(3);
delete from public.consultoria where organization_id = pg_temp.o(3);
select is((select calculada_em from public.proximas_acoes_automaticas where deal_id = pg_temp.d(3)), '-infinity'::timestamptz,
          'tirar a marca de Parceiro refaz a conta na próxima volta');

select * from finish();
rollback;
