-- =====================================================================
-- pgTAP — O retorno combinado: a IA chama o cliente no dia que ele pediu
-- (migração 20261230150000, Imova)
--
-- Prova, com datas fixas (quarta, 02/12/2026, e a segunda seguinte, 07/12):
--   1. o que é e o que não é um retorno que a IA cumpre sozinha;
--   2. marcar: só quando o cliente falou do dia e foi a IA quem combinou;
--   3. a hora: 9h, a que ele disse, e o domingo e o feriado que passam para a frente;
--   4. enquanto está marcado: a equipe não é cobrada, a retomada e o Corretor esperam, e a
--      próxima ação diz o dia certo;
--   5. no dia: o modelo com a janela fechada, o texto com ela aberta, uma vez só;
--   6. o que cancela, e o que não saiu voltando para a equipe com aviso aos admins;
--   7. a tela: ver, mudar, cancelar, e quem não pode.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 306 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(76);

insert into public.allowed_users (email, role, note) values
  ('a306@teste.local', 'admin', 'pgTAP 306'), ('l306@teste.local', 'leitura', 'pgTAP 306'), ('s306@teste.local', 'sdr', 'pgTAP 306');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000030601'::uuid, 'a306@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000030602'::uuid, 'l306@teste.local', '{"full_name":"Lia Leitura"}'),
  ('a0000000-0000-4000-8000-000000030603'::uuid, 's306@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030601'::uuid $$;
create function pg_temp.lia() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030602'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030603'::uuid $$;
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
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b3060000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c3060000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Só o que este teste cria.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.app_settings set value = value || '{"ligado": false}' where key in ('atendimento', 'whatsapp.bot_de_entrada');
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'Cliente' || n || ' Teste', '+558493060' || lpad(n::text, 3, '0') || '0',
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from generate_series(1, 30) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+558499930600', '+558493060' || lpad(n::text, 3, '0') || '0', pg_temp.o(n), 'Cliente' || n || ' Teste', pg_temp.ari()
  from generate_series(1, 30) n;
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
-- O cliente pede, a IA combina e passa para a equipe, e a leitura anota o compromisso.
create function pg_temp.combina(n int, p_pedido text, p_ia text, p_o_que text, p_prazo timestamptz,
                                p_em timestamptz default '2026-12-02 11:00-03', p_acao text default 'passou_para_pessoa')
returns void language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.msg(n, 'cliente', p_pedido, p_em);
  v := pg_temp.msg(n, 'bot_ai', p_ia, p_em + interval '1 minute');
  set local session_replication_role = replica;
  insert into public.ia_respostas (conversation_id, message_id, corpo, acao, detalhes, criada_em)
  values (pg_temp.c(n), v, p_ia, p_acao, '{"motivo": "Cliente prefere conversar em outro dia"}', p_em + interval '1 minute');
  set local session_replication_role = origin;
  insert into public.compromissos_da_conversa (conversation_id, organization_id, quem, o_que, prazo, message_id, created_at)
  values (pg_temp.c(n), pg_temp.o(n), 'equipe', p_o_que, p_prazo, v, p_em + interval '4 minutes');
end $$;
-- "marcado 07/12 09:00", "cancelado visita_marcada 07/12 09:00", "enviado …"; vazio = não marcou.
create function pg_temp.r(n int) returns text language sql as $$
  select coalesce((select concat_ws(' ', x.situacao, x.motivo, to_char(x.quando at time zone 'America/Fortaleza', 'DD/MM HH24:MI'))
                     from public.ia_retornos x where x.conversation_id = pg_temp.c(n) order by x.pedido_em desc limit 1), '') $$;

delete from public.ia_respostas;
delete from app.push_fila;
delete from public.ia_retornos;
delete from public.holidays where date between '2026-11-25' and '2026-12-20';
insert into public.holidays (date, name) values ('2026-12-08', 'pgTAP 306');
delete from public.channel_windows where channel = 'whatsapp'::app.channel;
insert into public.channel_windows (channel, dow, de, ate, requires_reply, "position")
select 'whatsapp'::app.channel, d, 8, 19, false, 1 from generate_series(1, 5) d
union all select 'whatsapp'::app.channel, 6, 10, 12, true, 1;
update public.app_settings set value = value || '{"ligada": true, "modo": "clientes", "segue_apos_passar": true, "segue_desde": "2026-12-01T00:00:00-03:00"}'
 where key = 'ia.atendente';
insert into public.app_settings (key, value, description) values ('ia.retomada', '{"ligada": true, "ligada_em": "2026-01-01T00:00:00-03:00"}', 'pgTAP 306')
on conflict (key) do update set value = excluded.value;

-- ---------- 1. o que a IA cumpre com uma saudação ----------
select ok(app.ia_retorno_e_so_conversar(x), 'sim: ' || x) from unnest(array[
  'Retornar ao cliente na segunda-feira para acertar dia e horário da visita ao terreno em Pipa.',
  'Entrar em contato com o cliente em janeiro',
  'A equipe deve chamar o cliente na semana que vem para confirmar o dia da visita']) x;
select ok(not app.ia_retorno_e_so_conversar(x), 'não: ' || x) from unnest(array[
  'Verificar a disponibilidade do terreno e retornar ao cliente',
  'Retornar com a resposta do proprietário sobre a permuta',
  'Retornar ao cliente com o valor da escritura',
  'Retornar ao cliente com a busca de sala mobiliada com ar-condicionado em Ponta Negra',
  'Retornar para informar se aceita financiamento',
  'Ligar para o cliente na segunda-feira às 10h',
  'Visita aos lotes 5 e 6 em Pipa na segunda-feira às 15h',
  'Enviar fotos do terreno amanhã',
  'Conversar com o cliente na segunda sobre a proposta',
  null]) x;
select is(array[app.ia_retorno_dia_confere('melhor na segunda-feira', '2026-12-02', '2026-12-07'),
                app.ia_retorno_dia_confere('melhor na segunda-feira', '2026-12-02', '2026-12-08'),
                app.ia_retorno_dia_confere('me chama amanhã', '2026-12-02', '2026-12-03'),
                app.ia_retorno_dia_confere('me chama amanhã', '2026-12-02', '2026-12-04'),
                app.ia_retorno_dia_confere('depois de amanhã', '2026-12-02', '2026-12-04'),
                app.ia_retorno_dia_confere('só em janeiro', '2026-12-02', '2027-01-04')],
          array[true, false, true, false, true, true], 'o dia anotado tem de ser o que ele disse');

-- ---------- 2. marcar ----------
select pg_temp.combina(1, 'Acho que seria melhor se conversássemos na segunda-feira para agendar um dia e horário.',
  'Combinado, a gente conversa na segunda-feira. Vou deixar anotado para a equipe retornar com você nesse dia.',
  'Retornar ao cliente na segunda-feira para acertar dia e horário da visita ao terreno em Pipa.', '2026-12-07 00:00-03');
-- Fora: a leitura anotou, mas não é da IA cumprir.
select pg_temp.combina(2, 'Qual o valor da escritura? Preciso até segunda', 'Vou verificar com a equipe e te retorno.',
  'Verificar o valor da escritura e retornar', '2026-12-07 00:00-03');
select pg_temp.combina(3, 'Tem financiamento?', 'A equipe fala com você na segunda.', 'Retornar ao cliente na segunda-feira', '2026-12-07 00:00-03');
select pg_temp.combina(4, 'Me liga na segunda', 'Combinado, a equipe fala com você.', 'Entrar em contato com o cliente na segunda-feira', '2026-12-07 00:00-03');
select pg_temp.combina(5, 'Pode ser na terça', 'Combinado, até terça!', 'Conversar com o cliente na segunda-feira', '2026-12-07 00:00-03');
select pg_temp.combina(6, 'Vamos falar na segunda', 'Combinado. Vou verificar o horário e a gente se fala.', 'Conversar com o cliente na segunda-feira', '2026-12-07 00:00-03');
select pg_temp.combina(7, 'Vamos falar na segunda', 'Combinado!', 'Conversar com o cliente na segunda-feira', '2026-12-07 00:00-03');
select pg_temp.msg(7, 'human', 'Oi! Aqui é o Ari, eu te chamo na segunda.', '2026-12-02 11:03-03');
select pg_temp.combina(8, 'Vamos falar na segunda', 'Combinado!', 'Conversar com o cliente na segunda-feira', '2026-12-07 00:00-03');
insert into public.ia_atendimento (conversation_id, estado, motivo, mudou_em, mudou_por) values (pg_temp.c(8), 'parada', 'ícone', '2026-12-02 11:05-03', pg_temp.ari())
on conflict (conversation_id) do update set estado = 'parada', mudou_por = excluded.mudou_por;
select is(app.ia_retornos_marcar('2026-12-02 11:10-03'), 1, 'marca só o da cliente que pediu para conversar na segunda');
select is(pg_temp.r(1), 'marcado 07/12 09:00', 'segunda, às 9h');
select is((select string_agg(n || ':' || pg_temp.r(n), ',' order by n) from generate_series(2, 8) n where pg_temp.r(n) <> ''), null,
          'fora: vou verificar, dia que ele não falou, ligação, dia trocado, promessa junto, equipe que entrou, IA parada pelo ícone');
select is(app.ia_retornos_marcar('2026-12-02 11:15-03'), 0, 'a rodada seguinte não repete');
insert into public.compromissos_da_conversa (conversation_id, organization_id, quem, o_que, prazo, message_id, created_at)
select k.conversation_id, k.organization_id, 'equipe', 'Retomar contato na segunda-feira', k.prazo, k.message_id, '2026-12-02 12:00-03'
  from public.compromissos_da_conversa k where k.conversation_id = pg_temp.c(1);
select is(app.ia_retornos_marcar('2026-12-02 12:05-03'), 0, 'nem a leitura que anota o mesmo pedido com outras palavras');

-- ---------- 3. a hora ----------
select is(to_char(app.ia_retorno_quando(pg_temp.c(1), x.prazo::timestamptz, '2026-12-02 11:10-03') at time zone 'America/Fortaleza', 'DD/MM HH24:MI'), x.sai, x.diz)
  from (values ('2026-12-07 15:30-03', '07/12 15:30', 'a hora que ele disse'),
               ('2026-12-07 23:59-03', '07/12 09:00', 'o fim do dia não é uma hora dita'),
               ('2026-12-06 00:00-03', '07/12 09:00', 'domingo: segunda às 9h'),
               ('2026-12-08 00:00-03', '09/12 09:00', 'feriado: o dia seguinte às 9h'),
               ('2026-12-07 07:15-03', '07/12 08:00', 'cedo demais: quando abre'),
               ('2026-12-07 19:30-03', '08/12 09:00', null)) x(prazo, sai, diz) where x.diz is not null;
select is(to_char(app.ia_retorno_quando(pg_temp.c(1), '2026-12-02 19:30-03', '2026-12-02 11:10-03') at time zone 'America/Fortaleza', 'DD/MM HH24:MI'),
          '02/12 19:30', 'com a janela ainda aberta, até as 20h');

-- ---------- 4. enquanto está marcado ----------
select is((select r.como from app.retornos_da_ia('2026-12-01', '2026-12-02 11:09-03', pg_temp.c(1)) r), null, 'antes de marcar, a equipe devia o retorno');
select is((select r.como from app.retornos_da_ia('2026-12-01', '2026-12-03 10:00-03', pg_temp.c(1)) r), 'combinado', 'marcado, não deve mais');
select is((select r.como from app.retornos_da_ia('2026-12-01', '2026-12-03 10:00-03', pg_temp.c(2)) r), null, 'e quem perguntou o valor continua cobrando');
-- "Esperando a gente": o aviso de espera, o Meu dia e o cabeçalho da conversa.
create function pg_temp.espera(p_agora timestamptz, variadic p_n int[]) returns text language sql as $$
  select coalesce(string_agg(n || ' ' || to_char(e.desde at time zone 'America/Fortaleza', 'DD/MM HH24:MI'), ', ' order by n), 'ninguém')
    from unnest(p_n) n join app.esperas_de_resposta(p_agora) e on e.conversation_id = pg_temp.c(n) $$;
select is(pg_temp.espera('2026-12-02 11:09-03', 1, 2), '1 02/12 11:00, 2 02/12 11:00', 'antes de marcar, os dois esperavam');
select is(pg_temp.espera('2026-12-03 10:00-03', 1, 2), '2 02/12 11:00', 'marcado, só espera quem perguntou o valor');
select pg_temp.msg(1, 'cliente', 'Obrigada!', '2026-12-02 11:20-03');
select is(pg_temp.espera('2026-12-03 10:00-03', 1), 'ninguém', 'o "obrigada" de depois não reabre a cobrança');
select is((select string_agg(n::text, ',' order by n) from generate_series(1, 2) n join app.conversas_esperando_gente() g on g.conversation_id = pg_temp.c(n)), '2', 'nem o resumo do dia conta');
insert into public.compromissos_da_conversa (id, conversation_id, organization_id, quem, o_que, message_id, created_at)
select pg_temp.o(903), pg_temp.c(1), pg_temp.o(1), 'equipe', 'Verificar o valor do condomínio', n.id, '2026-12-02 11:07-03'
  from (select m.id from public.messages m where m.conversation_id = pg_temp.c(1) and m.author_kind = 'bot_ai' limit 1) n;
select is(pg_temp.espera('2026-12-03 10:00-03', 1), '1 02/12 11:20', 'se a equipe também ficou de descobrir algo, o "obrigada" espera');
delete from public.compromissos_da_conversa where id = pg_temp.o(903);
select ok(app.ia_retomada_impedimento(pg_temp.c(1)) is not null, 'nem com o "obrigada" a retomada chama antes');
delete from public.messages where conversation_id = pg_temp.c(1) and body = 'Obrigada!';
update public.conversations set last_inbound_at = '2026-12-02 11:00-03', last_message_at = '2026-12-02 11:01-03' where id = pg_temp.c(1);
select is(app.ia_retomada_impedimento(pg_temp.c(1)), 'retorno_combinado', 'a retomada não chama antes do dia');
insert into public.ia_retornos (conversation_id, pedido_em, assunto, combinado_para, quando)
values (pg_temp.c(22), '2026-12-02 11:00-03', 'Conversar com o cliente na segunda-feira', '2026-12-07', '2026-12-07 09:00-03');
select pg_temp.msg(22, 'cliente', 'Combinado, obrigada!', '2026-12-02 11:20-03');
select is(app.corretor_trava(pg_temp.c(22), (select m.id from public.messages m where m.conversation_id = pg_temp.c(22))), 'retorno_combinado', 'o Corretor não conclui');
delete from public.ia_retornos where conversation_id = pg_temp.c(22);
insert into public.deals (organization_id, pipeline_id, stage_id, owner_id)
select pg_temp.o(1), p.id, s.id, pg_temp.ari() from public.pipelines p join public.stages s on s.pipeline_id = p.id
 where p.slug = 'produtor' and s.slug = 'respondeu'
on conflict do nothing;
select is((select a.texto || ' | ' || to_char(a.em at time zone 'America/Fortaleza', 'DD/MM HH24:MI')
             from public.deals d, app.proxima_acao_da_ia(d.id, '2026-12-03 10:00-03') a where d.organization_id = pg_temp.o(1) limit 1),
          'A IA vai chamar em 07/12, às 09h00. Combinado: Retornar ao cliente na segunda-feira para acertar dia e horário da visita ao terreno em Pipa. | 07/12 09:00',
          'a próxima ação diz o dia certo');

-- ---------- 5. no dia ----------
-- Daqui em diante a mensagem passa pela porteira de verdade, que olha o relógio de verdade.
-- Para o arquivo valer a qualquer hora do dia, a janela abre inteira (só dentro desta transação).
alter table public.channel_windows drop constraint channel_windows_teto_legal;
delete from public.channel_windows where channel = 'whatsapp'::app.channel;
insert into public.channel_windows (channel, dow, de, ate, requires_reply, "position")
select 'whatsapp'::app.channel, d, 0, 24, false, 1 from generate_series(0, 6) d;
delete from public.holidays where date = (now() at time zone 'America/Fortaleza')::date;
update public.message_templates set is_active = true where template_code like 'GEN-ABR-OLA-%';
create or replace function app.wa_modelo_da_meta(p_template_id integer) returns jsonb language sql stable set search_path = '' as $$ select '{"aprovado": true}'::jsonb $$;
select is(app.ia_retornos_rodar('2026-12-07 08:55-03') ->> 'enviado', null, 'cinco minutos antes, nada');
select is(app.ia_retornos_rodar('2026-12-07 09:00-03') ->> 'enviado', '1', 'às 9h, sai');
select is(pg_temp.r(1), 'enviado 07/12 09:00', 'fica registrado');
select is((select concat_ws(' ', m.type, m.status, m.author_kind, t.template_code, m.body) from public.ia_retornos n join public.messages m on m.id = n.message_id
             join public.message_templates t on t.id = m.template_id where n.conversation_id = pg_temp.c(1)),
          'template queued bot_fixed GEN-ABR-OLA-MANHA Bom dia!', 'o modelo "Bom dia!", porque a janela fechou');
select is((select k.status from public.compromissos_da_conversa k join public.ia_retornos n on n.compromisso_id = k.id where n.conversation_id = pg_temp.c(1)), 'cumprido', 'o compromisso fica cumprido');
select is(app.ia_retornos_rodar('2026-12-07 09:05-03') ->> 'enviado', null, 'uma vez só');
select is((select r.como from app.retornos_da_ia('2026-12-01', '2026-12-08 10:00-03', pg_temp.c(1)) r), 'combinado', 'e a equipe não é cobrada depois');
select is(app.ia_retomada_impedimento(pg_temp.c(1)), 'retorno_combinado', 'nem a retomada insiste por cima');
select matches((select x ->> 'texto' from jsonb_array_elements(public.ia_entrada_do_atendente(pg_temp.c(1)) -> 'mensagens') x where x ->> 'texto' like '%Bom dia!'),
               '^\[você chamou o cliente no dia que ele pediu\. O combinado: Retornar ao cliente .*\] Bom dia!$', 'quando ele responder, a IA lê qual era o combinado');
-- Janela aberta: a mesma frase, sem modelo pago. "Me chama às 15h", no mesmo dia.
select pg_temp.combina(9, 'Me chama mais tarde, às 15h', 'Combinado, até as 15h!', 'Chamar o cliente hoje às 15h', '2026-12-02 15:00-03', '2026-12-02 11:00-03', 'respondeu');
select is(app.ia_retornos_marcar('2026-12-02 11:10-03'), 1, 'no mesmo dia, com hora dita');
select is(pg_temp.r(9), 'marcado 02/12 15:00', 'às 15h');
update public.conversations set window_expires_at = now() + interval '20 hours' where id = pg_temp.c(9);
do $$ begin perform app.ia_retornos_rodar('2026-12-02 15:00-03'); end $$;
select is((select concat_ws(' ', m.type, m.body, n.com_modelo) from public.ia_retornos n join public.messages m on m.id = n.message_id where n.conversation_id = pg_temp.c(9)),
          'text Boa tarde! f', 'aberta: texto comum, com a saudação da hora');

-- ---------- 6. o que cancela e o que não sai ----------
create function pg_temp.segunda(n int) returns void language sql as $$
  select pg_temp.combina(n, 'Vamos conversar na segunda', 'Combinado, até segunda!', 'Conversar com o cliente na segunda-feira', '2026-12-07 08:00-03') $$;
select pg_temp.msg(19, 'cliente', 'Tenho interesse no terreno. Dá para visitar?', '2026-12-02 10:50-03');
select pg_temp.segunda(n) from generate_series(10, 19) n;
select is(app.ia_retornos_marcar('2026-12-02 11:10-03'), 10, 'dez combinados para segunda, às 9h: ninguém falou nas 8h que a leitura anotou');
select pg_temp.combina(10, 'Melhor na quarta', 'Fechado, quarta então!', 'Conversar com o cliente na quarta-feira', '2026-12-09 00:00-03', '2026-12-03 10:00-03');
select pg_temp.msg(11, 'cliente', 'Oi, bom dia', '2026-12-07 08:20-03');
select pg_temp.msg(12, 'human', 'Bom dia, Cliente12!', '2026-12-07 08:30-03');
insert into public.visita_pedidos (conversation_id, organization_id, situacao, data, criado_em) values (pg_temp.c(13), pg_temp.o(13), 'pendente', '2026-12-09', '2026-12-04 10:00-03');
-- Como `app.visita_pedidos_completar` abre, minutos depois, para quem só falou em visitar.
insert into public.visita_pedidos (conversation_id, organization_id, situacao, prompt_version, criado_em) values (pg_temp.c(19), pg_temp.o(19), 'pendente', 'regra: visita sem dia', '2026-12-02 11:20-03');
insert into public.ia_atendimento (conversation_id, estado, motivo, mudou_em, mudou_por) values (pg_temp.c(14), 'parada', 'ícone', '2026-12-04 10:00-03', pg_temp.ari())
on conflict (conversation_id) do update set estado = 'parada', mudou_por = excluded.mudou_por;
select pg_temp.msg(15, 'cliente', 'E o condomínio, quanto é?', '2026-12-04 09:00-03');
select pg_temp.msg(15, 'bot_ai', 'É R$ 100 por mês.', '2026-12-04 09:01-03');
update public.conversations set bloqueada_em = '2026-12-04 10:00-03' where id = pg_temp.c(16);
update public.conversations set arquivada_em = '2026-12-04 10:00-03', arquivada_por = pg_temp.ari() where id = pg_temp.c(17);
do $$ begin perform app.ia_retornos_rodar('2026-12-07 09:00-03'); end $$;
select is(pg_temp.r(10), 'marcado 09/12 09:00', 'combinaram outro dia: vale o último');
select is((select motivo from public.ia_retornos where conversation_id = pg_temp.c(10) and situacao = 'cancelado'), 'combinaram_outro_dia', 'e o primeiro sai de cena');
select is(pg_temp.r(11), 'cancelado cliente_ja_escreveu 07/12 09:00', 'ele escreveu antes, no dia');
select is(pg_temp.r(12), 'cancelado a_equipe_ja_chamou 07/12 09:00', 'a equipe chamou antes, no dia');
select is(pg_temp.r(13), 'cancelado pediu_visita 07/12 09:00', 'ele pediu a visita, com dia, no meio do caminho');
select is((select concat_ws(' ', v.situacao, v.prompt_version, v.data) from public.visita_pedidos v where v.conversation_id = pg_temp.c(19)) || ' / ' || pg_temp.r(19),
          'pendente regra: visita sem dia / enviado 07/12 09:00', 'o pedido sem dia, que o CRM abre sozinho, não desfaz o combinado');
select is(pg_temp.r(14), 'nao_saiu a_ia_nao_atende 07/12 09:00', 'a IA foi parada nesta conversa: não sai');
select is(pg_temp.r(15), 'enviado 07/12 09:00', 'uma dúvida respondida na sexta não desfaz o combinado de segunda');
select is(pg_temp.r(16) || ' / ' || pg_temp.r(17), 'cancelado conversa_bloqueada 07/12 09:00 / cancelado conversa_concluida 07/12 09:00', 'bloqueada e concluída');
select is((select r.como from app.retornos_da_ia('2026-12-01', '2026-12-07 10:00-03', pg_temp.c(14)) r), null, 'o que não saiu volta a ser cobrado da equipe');
select is(pg_temp.espera('2026-12-07 10:00-03', 14, 15, 18), '14 02/12 11:00', 'e volta a esperar; quem a IA chamou, não');
select pg_temp.msg(18, 'cliente', 'E tem escritura?', '2026-12-04 09:00-03');
select is(pg_temp.espera('2026-12-04 10:00-03', 18), '18 04/12 09:00', 'pergunta nova no meio do caminho conta, a partir dela');
delete from public.messages where conversation_id = pg_temp.c(18) and body = 'E tem escritura?';
select is((select string_agg(distinct f.corpo, '|') from app.push_fila f where f.chave like 'retorno_nao_saiu:%'),
          'Chame você · Cliente14 Teste: o combinado era para hoje e a mensagem da IA não saiu. Conversar com o cliente na segunda-feira', 'e os admins ficam sabendo');
-- A Meta recusou depois de sair da fila.
set local session_replication_role = replica;
update public.messages set status = 'failed', error_code = '131026' where id = (select message_id from public.ia_retornos where conversation_id = pg_temp.c(18));
set local session_replication_role = origin;
do $$ begin perform app.ia_retornos_rodar('2026-12-07 09:05-03'); end $$;
select is(pg_temp.r(18) || ' ' || (select k.status from public.compromissos_da_conversa k where k.conversation_id = pg_temp.c(18)),
          'nao_saiu nao_entregue 07/12 09:00 aberto', 'recusada pela Meta: não saiu, e o compromisso reabre');
-- O robô parado o dia inteiro não manda "Bom dia!" na terça.
do $$ begin perform app.ia_retornos_rodar('2026-12-10 09:00-03'); end $$;
select is(pg_temp.r(10), 'nao_saiu passou_do_dia 09/12 09:00', 'passou do dia: não sai atrasada');

-- ---------- 7. a tela ----------
insert into public.ia_retornos (id, conversation_id, pedido_em, assunto, combinado_para, quando)
values (pg_temp.o(901), pg_temp.c(20), now() - interval '1 hour', 'Conversar na semana que vem', current_date + 7, now() + interval '7 days'),
       (pg_temp.o(902), pg_temp.c(21), now() - interval '1 hour', 'Conversar na semana que vem', current_date + 7, now() + interval '7 days');
update public.app_settings set value = value || '{"ligada": true}' where key = 'ficha_automatica';
insert into public.deals (organization_id, pipeline_id, stage_id, owner_id)
select pg_temp.o(n), p.id, s.id, pg_temp.ari() from generate_series(20, 21) n, public.pipelines p join public.stages s on s.pipeline_id = p.id
 where p.slug = 'produtor' and s.slug = 'respondeu' on conflict do nothing;
do $$ begin perform app.proxima_acao_gravar(d.id) from public.deals d where d.organization_id in (pg_temp.o(20), pg_temp.o(21)); end $$;
select pg_temp.entrar(pg_temp.sol(), 'sdr');
select is((select concat_ws(' ', x ->> 'assunto', x ->> 'com_modelo', x ->> 'pode_mudar') from public.ia_retorno_da_conversa(pg_temp.c(20)) x), 'Conversar na semana que vem true true', 'a equipe vê o combinado');
select is(public.ia_retorno_mudar(pg_temp.o(901), now() - interval '1 day') ->> 'motivo', 'data_invalida', 'não dá para marcar no passado');
select is(public.ia_retorno_mudar(pg_temp.o(901), now() + interval '3 days') ->> 'ok', 'true', 'muda o dia');
select is((select d.next_action ~ '^A IA vai chamar em' and d.next_action_at > now() + interval '2 days' from public.deals d where d.organization_id = pg_temp.o(20)), true, 'e a próxima ação muda na hora');
select is(public.ia_retorno_cancelar(pg_temp.o(902)) ->> 'ok', 'true', 'cancela');
select is((select d.next_action ~ '^A IA vai chamar' from public.deals d where d.organization_id = pg_temp.o(21)), false, 'e a próxima ação deixa de dizer que a IA chama');
select is(public.ia_retorno_cancelar(pg_temp.o(902)) ->> 'motivo', 'ja_saiu', 'uma vez');
select pg_temp.sair();
select is((select situacao || ' ' || motivo || ' ' || vale from public.ia_retornos where id = pg_temp.o(902)), 'cancelado cancelado_pela_equipe false', 'e o retorno volta a ser da equipe');
select pg_temp.entrar(pg_temp.lia(), 'leitura');
select is(public.ia_retorno_mudar(pg_temp.o(901), now() + interval '4 days') ->> 'motivo', 'sem_permissao', 'quem só lê não muda');
select throws_ok($$ update public.ia_retornos set quando = now() $$, '42501', null, 'e ninguém escreve direto na tabela');
select pg_temp.sair();
update public.app_settings set value = value || '{"ligado": false}' where key = 'ia.retorno_combinado';
select is(app.ia_retornos_rodar() ->> 'motivo', 'desligado', 'a chave desliga tudo');

select * from finish();
rollback;
