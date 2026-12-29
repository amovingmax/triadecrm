-- =====================================================================
-- pgTAP — Depois da visita, o CRM pergunta ao cliente como foi
-- (migração 20261229170000, Imova)
--
-- Prova:
--   1. nasce desligado, com o modelo inativo; a hora de falar é segunda a sábado, 8h às 20h;
--   2. ligado: conversa aberta recebe a mensagem comum com três botões, sem modelo; fechada,
--      só com o modelo aprovado; uma vez por visita; não pergunta por cima de quem já falou;
--   3. o toque grava o resultado e o próximo passo, a casa responde, a IA não responde por cima;
--   4. quem escreve fica guardado e aparece em "Como foi a visita?"; o toque depois vale;
--   5. o que a equipe já disse não é trocado; os admins recebem no celular;
--   6. Ajustes: só admin e gestor; privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 299 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(33);

insert into public.allowed_users (email, role, note) values
  ('a299@teste.local', 'admin', 'pgTAP 299'), ('b299@teste.local', 'admin', 'pgTAP 299'),
  ('s299@teste.local', 'sdr', 'pgTAP 299');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029901'::uuid, 'a299@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000029902'::uuid, 'b299@teste.local', '{"full_name":"Bia Admin"}'),
  ('a0000000-0000-4000-8000-000000029903'::uuid, 's299@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029901'::uuid $$;
create function pg_temp.bia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029902'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029903'::uuid $$;
create function pg_temp.entrar(p_quem uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_quem, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2990000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2990000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558492990' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 8) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499929900', '+558492990' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
  from generate_series(1, 8) n;
-- Uma mensagem já no passado, sem passar pelas portas do CRM.
create function pg_temp.msg(n int, p_autor text, p_texto text, p_em timestamptz) returns uuid language plpgsql as $$
declare v uuid; v_in boolean := p_autor = 'cliente'; v_role text := current_setting('session_replication_role');
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin, sent_by, created_at, sent_at)
  values (pg_temp.c(n), pg_temp.o(n), case when v_in then 'in' else 'out' end::app.msg_direction, 'text',
          case when v_in then 'received' else 'sent' end::app.msg_status, p_texto,
          case when v_in then 'system' else p_autor end, 'crm', case when p_autor = 'human' then pg_temp.ari() end,
          p_em, case when not v_in then p_em end)
  returning id into v;
  update public.conversations c
     set last_message_at = greatest(coalesce(c.last_message_at, p_em), p_em),
         last_inbound_at = case when v_in then greatest(coalesce(c.last_inbound_at, p_em), p_em) else c.last_inbound_at end,
         window_expires_at = case when v_in then greatest(coalesce(c.last_inbound_at, p_em), p_em) + interval '24 hours' else c.window_expires_at end
   where c.id = pg_temp.c(n);
  if v_role <> 'replica' then set local session_replication_role = origin; end if;
  return v;
end $$;
delete from app.push_fila;
-- A hora em que a suíte roda não decide o resultado.
create or replace function app.janela_do_canal(p_channel app.channel, p_at timestamptz default now(), p_respondeu boolean default false)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('aberta', true, 'motivo', null, 'abre_em', null, 'fecha_em', p_at + interval '4 hours') $$;

-- ---------- 1. desligado, e a hora de falar ----------
select is((app.visita_como_foi_config() ->> 'ligado')::boolean, false, 'nasce desligado');
select is((select is_active from public.message_templates where template_code = 'IMV-VIS-COMOFOI'), false, 'e o modelo não vai à Meta sozinho');
select is((select variables from public.message_templates where template_code = 'IMV-VIS-COMOFOI'), '["dia", "nome"]'::jsonb,
  'e a lista de variáveis é a que o corpo usa');
select is(app.visita_como_foi_rodar() ->> 'motivo', 'desligado', 'desligado, a rodada não faz nada');
delete from public.holidays where date between '2027-03-01' and '2027-03-20';
insert into public.holidays (date, name) values ('2027-03-04', 'pgTAP 299');
select is((select string_agg(app.hora_de_falar(x.em)::text, ' ' order by o) from unnest(array[
             '2027-03-02 07:59-03', '2027-03-02 08:00-03', '2027-03-02 19:59-03', '2027-03-02 20:00-03',
             '2027-03-04 10:00-03', '2027-03-06 19:00-03', '2027-03-07 10:00-03']::timestamptz[]) with ordinality x(em, o)),
          'false true true false false true false', 'das 8h às 20h; feriado não; sábado sim; domingo não');
create or replace function app.hora_de_falar(p_em timestamptz default now()) returns boolean language sql stable set search_path = '' as $$ select true $$;
create or replace function app.eh_dia_util(p_dia date) returns boolean language sql stable set search_path = '' as $$ select true $$;

-- ---------- 2. a pergunta ----------
update public.app_settings set value = value || '{"ligado": true}' where key = 'visita.como_foi';
create function pg_temp.visita(n int, p_ha interval) returns uuid language plpgsql as $$
declare v uuid := pg_temp.o(800 + n); v_role text := current_setting('session_replication_role');
begin
  set local session_replication_role = replica;
  insert into public.tasks (id, title, kind, status, due_at, assignee_id, organization_id, origin, created_at)
  values (v, 'Visita: Cliente' || n, 'visit', 'todo', now() - p_ha, pg_temp.bia(), pg_temp.o(n), 'manual', now() - interval '4 days');
  set local session_replication_role = origin;
  return v;
end $$;
create function pg_temp.pergunta(n int) returns text language sql as $$
  select concat_ws(' ', q.situacao, q.motivo, case when q.com_modelo then 'modelo' end, q.resposta) from public.visita_perguntas q where q.task_id = pg_temp.o(800 + n) $$;
-- 1 aberta; 2 fechada; 3 a equipe já falou; 4 ele já escreveu; 5 há 1 hora; 6 há 5 dias; 7 a proposta que ele não confirmou.
select pg_temp.msg(n, 'cliente', 'Combinado', now() - case n when 2 then interval '30 hours' else interval '10 hours' end) from generate_series(1, 7) n;
select pg_temp.visita(1, '3 hours'), pg_temp.visita(2, '3 hours'), pg_temp.visita(3, '5 hours'), pg_temp.visita(4, '5 hours'),
       pg_temp.visita(5, '1 hour'), pg_temp.visita(6, '5 days'), pg_temp.visita(7, '3 hours');
select pg_temp.msg(3, 'human', 'E aí, o que achou?', now() - interval '1 hour'), pg_temp.msg(4, 'cliente', 'Adorei!', now() - interval '1 hour');
insert into public.visita_pedidos (conversation_id, organization_id, situacao, marcada_para, decidido_em, decidido_por, task_id)
values (pg_temp.c(7), pg_temp.o(7), 'outro_dia', now() - interval '3 hours', now() - interval '1 day', pg_temp.ari(), pg_temp.o(807));
select is(app.visita_como_foi_rodar(), '{"rodou": true, "enviadas": 1, "nao_enviadas": 1}'::jsonb, 'sai a da conversa aberta; a fechada espera o modelo');
select is(pg_temp.pergunta(1), 'enviada', 'a conversa aberta, sem modelo');
select is(pg_temp.pergunta(2), 'nao_enviada modelo_nao_aprovado_na_meta', 'a fechada, com o motivo');
select is((select count(*)::int from public.visita_perguntas where task_id in (pg_temp.o(803), pg_temp.o(804), pg_temp.o(805), pg_temp.o(806), pg_temp.o(807))), 0,
          'fora: a equipe já perguntou, ele já escreveu, faz só 1 hora, faz 5 dias, e a proposta que ele não confirmou');
select ok((select m.type = 'interactive' and m.status = 'queued' and m.author_kind = 'bot_fixed'
                  and m.body = 'Olá, Cliente1! Obrigado pela visita de ' || (app.lembrete_parametros(pg_temp.o(1), 'x', now() - interval '3 hours', null) ->> 'dia') || '. O que você achou do imóvel?'
                  and m.conteudo -> 'interativo' = '{"tipo": "botoes", "botoes": ["Gostei", "Não gostei", "Não pude ir"]}'::jsonb
             from public.messages m join public.visita_perguntas q on q.message_id = m.id where q.task_id = pg_temp.o(801)), 'com o nome, o dia e os três botões');
select is(app.visita_como_foi_rodar(), '{"rodou": true, "enviadas": 0, "nao_enviadas": 1}'::jsonb, 'uma vez por visita');
create or replace function app.wa_modelo_da_meta(p_template_id integer) returns jsonb language sql stable set search_path = '' as $$ select '{"aprovado": true}'::jsonb $$;
update public.message_templates set is_active = true where template_code = 'IMV-VIS-COMOFOI';
do $$ begin perform app.visita_como_foi_rodar(); end $$;
select is(pg_temp.pergunta(2), 'enviada modelo', 'aprovado o modelo, a fechada recebe');
select is((select m.type::text || ' ' || (m.template_params ? 'dia')::text || ' ' || (m.template_params ? 'local')::text from public.messages m join public.visita_perguntas q on q.message_id = m.id where q.task_id = pg_temp.o(802)),
          'template true false', 'pelo modelo, só com as variáveis dele');

-- ---------- 3. o toque ----------
update public.app_settings set value = value || '{"ligada": true, "modo": "clientes"}' where key = 'ia.atendente';
create function pg_temp.escreve(n int, p_id int, p_texto text) returns void language sql as $$
  insert into public.messages (id, conversation_id, organization_id, direction, type, status, body, author_kind, origin)
  values (pg_temp.o(p_id), pg_temp.c(n), pg_temp.o(n), 'in', 'text', 'received', p_texto, 'system', 'crm') $$;
select pg_temp.escreve(1, 601, 'Gostei');
select is((select resultado || ' ' || coalesce(registrado_por::text, 'cliente') from public.visita_resultados where task_id = pg_temp.o(801)), 'gostou cliente', '"Gostei" grava o resultado, dito pelo cliente');
select is((select status::text from public.tasks where id = pg_temp.o(801)), 'done', 'a visita fica feita');
select is((select t.title || '|' || (t.assignee_id = pg_temp.bia()) from public.tasks t join public.visita_resultados r on r.proxima_task_id = t.id where r.task_id = pg_temp.o(801)),
          'Ligar para Cliente: gostou da visita. Perguntar se quer fazer proposta|true', 'com a ligação na lista de quem fez a visita');
select is((select count(*)::int from public.messages m join public.message_templates t on t.id = m.template_id where m.conversation_id = pg_temp.c(1) and t.template_code = 'IMV-VIS-GOSTEI' and m.type = 'text'), 1, 'a casa responde, uma vez');
select is((select r.acao || ' ' || (r.detalhes ->> 'motivo') from public.ia_respostas r where r.em_resposta_a = pg_temp.o(601)), 'nao_respondeu resposta sobre a visita', 'e a IA não responde por cima');
select pg_temp.escreve(1, 602, 'Gostei');
select is((select count(*)::int from public.messages m join public.message_templates t on t.id = m.template_id where m.conversation_id = pg_temp.c(1) and t.template_code = 'IMV-VIS-GOSTEI'), 1, 'o segundo toque não repete nada');

-- ---------- 4. quem escreve ----------
select pg_temp.escreve(2, 611, 'Achei o acesso ruim, mas o preço é bom');
select is(pg_temp.pergunta(2), 'enviada modelo texto', 'a frase fica guardada');
select is((select count(*)::int from public.visita_resultados where task_id = pg_temp.o(802)), 0, 'e o resultado continua com a equipe');
select pg_temp.entrar(pg_temp.ari(), 'admin');
create temp table decidir as select i from jsonb_array_elements(public.para_decidir() -> 'grupos') g, jsonb_array_elements(g -> 'itens') i where g ->> 'tipo' = 'visita_como_foi';
select pg_temp.sair();
select ok((select i ->> 'detalhe' like '%o cliente disse: “Achei o acesso ruim, mas o preço é bom”' from decidir where i ->> 'id' = pg_temp.o(802)::text), 'e aparece em "Como foi a visita?"');
select is((select count(*)::int from public.ia_respostas r where r.em_resposta_a = pg_temp.o(611)), 0, 'a IA responde a frase como sempre');
select pg_temp.escreve(2, 612, 'Não gostei');
select is((select resultado from public.visita_resultados where task_id = pg_temp.o(802)), 'nao_gostou', 'o toque depois da frase vale');

-- ---------- 5. a equipe manda, e o celular ----------
select pg_temp.msg(8, 'cliente', 'Combinado', now() - interval '10 hours'); select pg_temp.visita(8, '3 hours');
do $$ begin perform app.visita_como_foi_rodar(); end $$;
select pg_temp.entrar(pg_temp.ari(), 'admin');
select is(public.visita_resultado(pg_temp.o(808), 'nao_foi', 'não apareceu') ->> 'ok', 'true', 'a equipe diz pela tela, como antes');
select pg_temp.sair();
select pg_temp.escreve(8, 621, 'Gostei');
select is((select resultado || ' ' || observacao from public.visita_resultados where task_id = pg_temp.o(808)), 'nao_foi não apareceu', 'o toque não troca o que a equipe gravou');
do $$ begin perform app.avisos_push_varrer_visita_respostas(); perform app.avisos_push_varrer_visita_respostas(); end $$;
select is((select count(*)::int from app.push_fila where tipo = 'visita_resposta' and conversa_id = pg_temp.c(1) and pessoa_id in (pg_temp.ari(), pg_temp.bia(), pg_temp.sol())), 2, 'os dois admins recebem, uma vez');
select is((select corpo from app.push_fila where tipo = 'visita_resposta' and conversa_id = pg_temp.c(1) and pessoa_id = pg_temp.ari()), 'Cliente1 Teste gostou da visita: ligar para falar de proposta', 'e sabem o que fazer');

-- ---------- 6. Ajustes e privilégios ----------
select pg_temp.entrar(pg_temp.sol(), 'sdr');
select is(public.visita_como_foi_ligar(false) ->> 'motivo', 'sem_permissao', 'SDR não liga nem desliga');
select is(public.visita_como_foi_painel() ->> 'motivo', 'sem_permissao', 'nem vê os números');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.ari(), 'admin');
select is(public.visita_como_foi_painel() -> 'ultimos_30_dias', '{"enviadas": 3, "com_modelo": 1, "gostaram": 2, "nao_gostaram": 1, "nao_foram": 0, "escreveram": 0, "sem_resposta": 0, "nao_sairam": 0}'::jsonb, 'o painel conta');
select is(public.visita_como_foi_ligar(false) ->> 'ligado', 'false', 'admin desliga');
select pg_temp.sair();
select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace
            and (p.proname like 'visita_como_foi%' or p.proname in ('hora_de_falar', 'visita_resultado_gravar', 'avisos_push_varrer_visita_respostas'))
            and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'o miolo, só o banco chama');

select * from finish();
rollback;
