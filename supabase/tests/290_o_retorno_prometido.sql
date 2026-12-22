-- =====================================================================
-- pgTAP — O retorno que a IA prometeu (migrações 20261222220000 e 20261222230000, Imova)
--
-- Prova:
--   1. o que é promessa e o que é só saudação;
--   2. quem ouviu "vou verificar" espera, mesmo que a IA responda outra coisa
--      depois, que o cliente diga "ok" ou que a equipe mande só "Boa tarde!"; sai
--      quando a equipe responde. A passagem em duas mensagens também espera. A
--      pergunta aos admins e o pedido de visita não entram (já têm lista própria);
--   3. a conversa com retorno devendo não é concluída sozinha;
--   4. "Já resolvi": tira da espera, fecha a tarefa da passagem, cumpre as
--      promessas anotadas; o cliente que escreve de novo volta; dá para desfazer;
--      nenhuma mensagem sai;
--   5. o lembrete antes de a janela de 24 h fechar: um só, no expediente, a quem
--      atende;
--   6. "Precisa de você" diz o que foi pedido, desde quando e se venceu;
--   7. a conta dos retornos por situação e por pessoa, e o relatório;
--   8. privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 290 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(67);

insert into public.allowed_users (email, role, note) values
  ('a290@teste.local', 'admin', 'pgTAP 290'), ('s290@teste.local', 'sdr', 'pgTAP 290');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029001'::uuid, 'a290@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000029002'::uuid, 's290@teste.local', '{"full_name":"Sol Sdr"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029001'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029002'::uuid $$;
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

-- Só as esperas deste teste.
update public.conversations set arquivada_em = now() where arquivada_em is null;
update public.tasks set status = 'cancelled' where status in ('todo', 'doing');
delete from public.ia_respostas;
delete from public.holidays where date between '2026-11-25' and '2026-12-20';

create temp table t290(chave text primary key, valor uuid);
grant select on t290 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t290 where chave = p_chave $$;
create function pg_temp.cliente(p_chave text, p_n int) returns void language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_tel  text := '+55849888290' || lpad(p_n::text, 2, '0');
  v_conv uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, initcap(p_chave), v_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ari());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id, assignee_id, status)
  values ('whatsapp', '+5584999929000', v_tel, initcap(p_chave), v_org, pg_temp.ari(), 'aguardando_nos')
  returning id into v_conv;
  insert into t290 values (p_chave, v_conv);
end $$;
create function pg_temp.msg(p_chave text, p_autor text, p_texto text, p_em timestamptz, p_quem uuid default null)
returns uuid language plpgsql as $$
declare
  v uuid;
  v_dir app.msg_direction := case when p_autor = 'cliente' then 'in' else 'out' end;
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin,
                               sent_by, created_at, sent_at)
  select c.id, c.organization_id, v_dir, 'text', case when v_dir = 'in' then 'received' else 'sent' end::app.msg_status,
         p_texto, case when p_autor = 'cliente' then 'system' else p_autor end, 'crm',
         case when p_autor = 'human' then coalesce(p_quem, pg_temp.ari()) end, p_em, case when v_dir = 'out' then p_em end
    from public.conversations c where c.id = pg_temp.id(p_chave)
  returning id into v;
  update public.conversations c
     set last_inbound_at   = case when v_dir = 'in' then greatest(coalesce(c.last_inbound_at, p_em), p_em) else c.last_inbound_at end,
         window_expires_at = case when v_dir = 'in' then greatest(coalesce(c.last_inbound_at, p_em), p_em) + interval '24 hours'
                                  else c.window_expires_at end,
         last_outbound_at  = case when v_dir = 'out' then greatest(coalesce(c.last_outbound_at, p_em), p_em) else c.last_outbound_at end,
         last_message_at   = greatest(coalesce(c.last_message_at, p_em), p_em)
   where c.id = pg_temp.id(p_chave);
  set local session_replication_role = origin;
  return v;
end $$;
-- Uma fala da IA: a mensagem e a linha em ia_respostas (sem mensagem, se ela calou).
create function pg_temp.ia(p_chave text, p_acao text, p_texto text, p_em timestamptz, p_run bigint default null,
                           p_a uuid default null) returns uuid language plpgsql as $$
declare v_msg uuid; v uuid;
begin
  if p_acao <> 'nao_respondeu' then
    v_msg := pg_temp.msg(p_chave, 'bot_ai', p_texto, p_em);
  end if;
  set local session_replication_role = replica;
  insert into public.ia_respostas (conversation_id, em_resposta_a, message_id, corpo, acao, detalhes, ai_run_id, criada_em)
  values (pg_temp.id(p_chave), p_a, v_msg, p_texto, p_acao, '{}', p_run, p_em) returning id into v;
  set local session_replication_role = origin;
  return v;
end $$;
create function pg_temp.espera(p_chave text, p_agora timestamptz default now()) returns timestamptz language sql stable as $$
  select e.desde from app.esperas_de_resposta(p_agora) e where e.conversation_id = pg_temp.id(p_chave) $$;
create function pg_temp.na_lista(p_chave text) returns boolean language sql stable as $$
  select exists (select 1 from app.conversas_esperando_gente() g where g.conversation_id = pg_temp.id(p_chave)) $$;

-- ---------- 1. o texto ----------
select ok(app.ia_texto_promete('Sobre as fotos, vou verificar e já te retorno.'), '"vou verificar" promete');
select ok(app.ia_texto_promete('Ainda estou verificando as fotos da sala.'), '"ainda estou verificando" promete');
select ok(app.ia_texto_promete('As medidas eu te dou um retorno hoje.'), '"te dou um retorno" promete');
select ok(not app.ia_texto_promete('Vou verificar a disponibilidade para a visita. Qual dia fica melhor?'),
          'a disponibilidade para a visita não: a vez é do cliente');
select ok(app.ia_texto_promete('Vou verificar a disponibilidade para a visita. Sobre o financiamento, vou verificar e te retorno.'),
          'mas o resto da mesma fala conta');
select ok(not app.ia_texto_promete('Se mudar de ideia, é só me avisar que vou verificar outras opções.'), 'a condição não é promessa');
select ok(not app.ia_texto_promete('O terreno tem 12 por 30.') and not app.ia_texto_promete(null), 'a resposta não promete');
select ok(app.so_saudacao(E'*Rafael:*\nBoa tarde!') and app.so_saudacao(E'*Rafael:*\nOi, Dora! Tudo bem?')
          and app.so_saudacao('Olá, boa tarde!!') and app.so_saudacao('Bom dia Camila, tudo bem?'), 'só saudação');
select ok(not app.so_saudacao(E'*Rafael:*\nBoa tarde! O terreno mede 20 por 50.') and not app.so_saudacao('Boa tarde, vendido')
          and not app.so_saudacao(null) and not app.so_saudacao('Sim, tem escritura'), 'saudação com resposta não é só saudação');

-- ---------- 2. quem espera ----------
-- Fotos: a IA só prometeu.
select pg_temp.cliente('fotos', 1);
select pg_temp.msg('fotos', 'cliente', 'Tem fotos da frente do lote?', now() - interval '5 hours');
select pg_temp.ia('fotos', 'respondeu', 'O lote fica em Pipa. Sobre as fotos, vou verificar e te retorno.', now() - interval '5 hours' + interval '1 minute');
select is(pg_temp.espera('fotos'), now() - interval '5 hours', 'a fala que só promete: o cliente espera, desde a pergunta dele');
select ok(pg_temp.na_lista('fotos'), 'e está na lista do Meu dia');
select pg_temp.msg('fotos', 'cliente', 'E o valor do condomínio?', now() - interval '4 hours');
select pg_temp.ia('fotos', 'respondeu', 'O condomínio é R$ 188 por mês.', now() - interval '4 hours' + interval '1 minute');
select is(pg_temp.espera('fotos'), now() - interval '5 hours', 'a IA respondeu outra coisa: a promessa continua devendo');
select ok(pg_temp.na_lista('fotos'), 'e continua na lista');
select pg_temp.msg('fotos', 'cliente', 'Ok, obrigado', now() - interval '3 hours');
select pg_temp.ia('fotos', 'nao_respondeu', 'O cliente só agradeceu.', now() - interval '3 hours' + interval '1 minute');
select is(pg_temp.espera('fotos'), now() - interval '5 hours', 'o "ok, obrigado" não apaga a promessa');
select pg_temp.msg('fotos', 'human', E'*Ari:*\nBoa tarde!', now() - interval '2 hours');
select is(pg_temp.espera('fotos'), now() - interval '5 hours', 'nem o "Boa tarde!" sozinho da equipe');
select is(app.corretor_trava(pg_temp.id('fotos'), (select m.id from public.messages m
            where m.conversation_id = pg_temp.id('fotos') order by m.created_at desc limit 1)), 'retorno_prometido',
          'com retorno devendo, a conversa não é concluída sozinha');

-- Duas: a passagem em duas mensagens.
select pg_temp.cliente('duas', 2);
select pg_temp.msg('duas', 'cliente', 'Aceita carro na troca?', now() - interval '30 hours');
select pg_temp.ia('duas', 'passou_para_pessoa', 'Boa pergunta! Já verifico com a equipe.', now() - interval '30 hours' + interval '1 minute') as duas \gset
select pg_temp.msg('duas', 'bot_ai', 'Enquanto isso, quer ver o mapa?', now() - interval '30 hours' + interval '2 minutes') as parte2 \gset
insert into public.ia_ritmo (message_id, conversation_id, resposta_id, parte, de, digitar_s, enviar_em)
values (:'parte2', pg_temp.id('duas'), :'duas', 2, 2, 3, now() - interval '30 hours');
select is(pg_temp.espera('duas'), now() - interval '30 hours', 'a segunda parte da passagem não conta como resposta');

-- Mario: a equipe respondeu de fato.
select pg_temp.cliente('mario', 3);
select pg_temp.msg('mario', 'cliente', 'Quais as medidas?', now() - interval '26 hours');
select pg_temp.ia('mario', 'respondeu', 'Vou conferir as medidas e te retorno.', now() - interval '26 hours' + interval '1 minute');
select pg_temp.msg('mario', 'human', E'*Ari:*\nO lote mede 20 por 50.', now() - interval '1 hour');
select ok(pg_temp.espera('mario') is null and not pg_temp.na_lista('mario'), 'a equipe respondeu: não espera mais');

-- Nina: resposta comum.
select pg_temp.cliente('nina', 4);
select pg_temp.msg('nina', 'cliente', 'Tem escritura?', now() - interval '2 hours');
select pg_temp.ia('nina', 'respondeu', 'Tem, sim.', now() - interval '2 hours' + interval '1 minute');
select ok(pg_temp.espera('nina') is null and not pg_temp.na_lista('nina'), 'a resposta de verdade da IA continua sendo resposta');

-- Paula: a IA perguntou aos admins; Vera: pediu visita. Já estão em "Para decidir".
select pg_temp.cliente('paula', 5);
select pg_temp.msg('paula', 'cliente', 'Faz por 200 mil?', now() - interval '2 hours');
select pg_temp.ia('paula', 'respondeu', 'Vou verificar com a equipe e te retorno.', now() - interval '2 hours' + interval '1 minute', 290001);
select pg_temp.cliente('vera', 6);
select pg_temp.msg('vera', 'cliente', 'Posso ver no sábado?', now() - interval '2 hours');
select pg_temp.ia('vera', 'respondeu', 'Vou confirmar o horário e te retorno.', now() - interval '2 hours' + interval '1 minute', 290002);
set local session_replication_role = replica;
insert into public.ia_decisoes (conversation_id, tipo, pergunta, situacao, ai_run_id, criado_em)
values (pg_temp.id('paula'), 'pergunta', 'Aceita 200 mil?', 'aberta', 290001, now() - interval '2 hours' + interval '1 minute');
insert into public.visita_pedidos (conversation_id, situacao, ai_run_id, criado_em)
values (pg_temp.id('vera'), 'pendente', 290002, now() - interval '2 hours' + interval '1 minute');
set local session_replication_role = origin;
select ok(pg_temp.espera('paula') is null and pg_temp.espera('vera') is null, 'pergunta aos admins e visita: a cobrança é em "Para decidir"');
select results_eq($$ select r.caminho from app.retornos_da_ia() r where r.conversation_id in (pg_temp.id('paula'), pg_temp.id('vera')) order by 1 $$,
                  array['pergunta', 'visita'], 'mas são retornos prometidos, com o caminho certo');
select pg_temp.msg('paula', 'cliente', 'Alguma novidade?', now() - interval '1 hour');
select pg_temp.ia('paula', 'respondeu', 'Ainda estou verificando, Paula.', now() - interval '59 minutes');
select ok(pg_temp.espera('paula') is null, '"ainda estou verificando", com a pergunta aberta, não vira outra promessa');

-- Caio: passado para a equipe, e a IA só repetiu que está verificando. Vale até a IA responder de fato.
select pg_temp.cliente('caio', 12);
select pg_temp.msg('caio', 'cliente', 'Fica perto da praia?', now() - interval '26 hours');
select pg_temp.ia('caio', 'passou_para_pessoa', 'Vou verificar e te retorno.', now() - interval '26 hours' + interval '1 minute');
select pg_temp.msg('caio', 'bot_ai', 'Boa tarde! Ainda estou verificando e já te retorno.', now() - interval '3 hours');
select is(pg_temp.espera('caio'), now() - interval '26 hours', 'a IA repetir que está verificando não é o retorno');
select pg_temp.ia('caio', 'respondeu', 'Fica a 8 minutos da praia.', now() - interval '2 hours');
select ok(pg_temp.espera('caio') is null, 'a IA que voltou a atender e respondeu de fato, sim');

-- ---------- 3. a tarefa da passagem ----------
insert into public.tasks (title, kind, priority, due_at, assignee_id, organization_id, origin, created_at)
select 'A IA passou o cliente para você: Duas', 'message', 1, now(), pg_temp.ari(), c.organization_id, 'system',
       now() - interval '30 hours' + interval '1 minute'
  from public.conversations c where c.id = pg_temp.id('duas');
select is(app.passagens_respondidas_fechar(), 0, 'a tarefa da passagem não fecha pela segunda parte da fala');

-- ---------- 6. "Precisa de você" ----------
select pg_temp.entrar(pg_temp.ari(), 'admin');
create temp table p290 as select i.* from jsonb_array_elements(public.meu_dia_painel('hoje') -> 'precisa' -> 'itens') i (j);
select pg_temp.sair();
select is((select j ->> 'pediu' from p290 where j ->> 'titulo' = 'Fotos'), 'Tem fotos da frente do lote?',
          'mostra o que o cliente pediu, e não o "ok" de depois');
select is((select (j ->> 'prometido_em')::timestamptz from p290 where j ->> 'titulo' = 'Fotos'),
          now() - interval '5 hours' + interval '1 minute', 'desde quando o retorno foi prometido');
select is((select (j ->> 'conversa')::uuid from p290 where j ->> 'titulo' = 'Fotos'), pg_temp.id('fotos'), 'e a conversa, para o "Já resolvi"');
select is((select (j ->> 'vencida')::boolean from p290 where j ->> 'titulo' = 'Duas'),
          app.minutos_no_expediente(now() - interval '30 hours' + interval '1 minute', now()) >= 240, 'vencida = passou de 4 h de expediente');
select is((select count(*)::int from p290 where j ->> 'titulo' in ('Mario', 'Nina', 'Paula', 'Vera')), 0, 'quem não espera não aparece');

-- ---------- 4. "Já resolvi" ----------
insert into public.compromissos_da_conversa (conversation_id, quem, o_que, status) values
  (pg_temp.id('duas'), 'equipe', 'Dizer se aceita carro', 'aberto'),
  (pg_temp.id('duas'), 'parceiro', 'Mandar a foto do carro', 'aberto');
create temp table n290 as select count(*) as n from public.messages;
select pg_temp.entrar(pg_temp.sol(), 'sdr');
select is(public.espera_resolver(pg_temp.id('duas')) ->> 'ok', 'true', 'SDR marca que já resolveu');
select is(public.espera_resolver(pg_temp.id('duas')) ->> 'motivo', 'nao_espera', 'de novo: já não espera');
select is(public.espera_resolver(gen_random_uuid()) ->> 'motivo', 'conversa_inexistente', 'conversa que não existe');
select is((select count(*)::int from public.esperas_resolvidas e where e.conversation_id = pg_temp.id('duas')), 1, 'a equipe lê quem resolveu');
select throws_ok($$ insert into public.esperas_resolvidas (conversation_id) select pg_temp.id('fotos') $$, '42501', null, 'mas só a função grava');
select pg_temp.sair();
select ok(pg_temp.espera('duas') is null and not pg_temp.na_lista('duas'), 'sai da espera e da lista');
select results_eq($$ select k.quem || ' ' || k.status from public.compromissos_da_conversa k where k.conversation_id = pg_temp.id('duas') order by 1 $$,
                  array['equipe cumprido', 'parceiro aberto'], 'a promessa da equipe fica cumprida; a do cliente, não');
select is(app.passagens_respondidas_fechar(), 1, 'e a tarefa da passagem fecha');
select is((select count(*) from public.messages), (select n from n290), 'nenhuma mensagem saiu');
select ok(exists (select 1 from public.audit_log a where a.table_name = 'esperas_resolvidas' and a.actor_id = pg_temp.sol()), 'fica auditado');
select pg_temp.entrar(pg_temp.ari(), 'admin');
select is(public.espera_resolver(pg_temp.id('duas'), true) ->> 'motivo', 'nada_a_desfazer', 'outra pessoa não desfaz');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.sol(), 'sdr');
select is(public.espera_resolver(pg_temp.id('duas'), true) ->> 'ok', 'true', 'quem marcou desfaz');
select pg_temp.sair();
select is(pg_temp.espera('duas'), now() - interval '30 hours', 'e a espera volta como era');
select is((select k.status from public.compromissos_da_conversa k where k.conversation_id = pg_temp.id('duas') and k.quem = 'equipe'), 'aberto',
          'com a promessa aberta de novo');
select pg_temp.entrar(pg_temp.sol(), 'sdr');
select public.espera_resolver(pg_temp.id('duas'));
select pg_temp.sair();
select pg_temp.msg('duas', 'cliente', 'E a moto, aceita?', now() + interval '1 second');
select is(pg_temp.espera('duas', now() + interval '2 seconds'), now() + interval '1 second', 'o cliente escreveu de novo: volta a esperar, da mensagem nova');

-- ---------- 5. o lembrete antes de a janela fechar ----------
insert into app.avisos_navegadores (pessoa_id, aparelho_id, permissao, silenciado, rotulo, visto_em)
values (pg_temp.ari(), gen_random_uuid(), 'liberada', false, 'pgTAP 290', now());
create function pg_temp.lembretes(p_chave text) returns bigint language sql stable as $$
  select count(*) from app.push_fila f where f.conversa_id = pg_temp.id(p_chave) and f.pessoa_id = pg_temp.ari() and f.chave like 'espera_janela:%' $$;
-- Lia: ter 01/12 às 10h; a janela fecha qua 02/12 às 10h.
select pg_temp.cliente('lia', 7);
select pg_temp.msg('lia', 'cliente', 'Tem planta do lote?', '2026-12-01 10:00:00-03');
select pg_temp.ia('lia', 'respondeu', 'Vou verificar a planta e te retorno.', '2026-12-01 10:01:00-03');
select app.avisos_push_varrer_janela('2026-12-01 16:00:00-03');
select is(pg_temp.lembretes('lia'), 0::bigint, 'às 16h ainda restam 4 h de expediente: nada');
select app.avisos_push_varrer_janela('2026-12-01 21:00:00-03');
select is(pg_temp.lembretes('lia'), 0::bigint, 'à noite, nada');
select app.avisos_push_varrer_janela('2026-12-02 08:05:00-03');
select is(pg_temp.lembretes('lia'), 1::bigint, 'na abertura, com menos de 2 h, um lembrete a quem atende');
select is((select count(*) from app.push_fila f where f.conversa_id = pg_temp.id('lia') and f.chave like 'espera_janela:%'), 1::bigint,
          'depois da primeira resposta, só o responsável recebe');
select app.avisos_push_varrer_janela('2026-12-02 09:30:00-03');
select is(pg_temp.lembretes('lia'), 1::bigint, 'e só um');
select matches((select f.corpo from app.push_fila f where f.conversa_id = pg_temp.id('lia') and f.chave like 'espera_janela:%'),
               '^Lia ainda espera resposta.*modelo pago$', 'o texto diz quem espera e o que acontece depois');
-- Téo: sex 04/12 às 11h; a janela fecha no sábado, então o lembrete é na sexta.
select pg_temp.cliente('teo', 8);
select pg_temp.msg('teo', 'cliente', 'Aceita FGTS?', '2026-12-04 11:00:00-03');
select app.avisos_push_varrer_janela('2026-12-04 15:00:00-03');
select is(pg_temp.lembretes('teo'), 0::bigint, 'sexta às 15h: restam 3 h de expediente');
select app.avisos_push_varrer_janela('2026-12-04 16:30:00-03');
select is(pg_temp.lembretes('teo'), 1::bigint, 'sexta às 16h30: lembra antes do fim de semana');
-- Bia: respondida, não recebe.
select pg_temp.cliente('bia', 9);
select pg_temp.msg('bia', 'cliente', 'Tem água?', '2026-12-01 10:00:00-03');
select pg_temp.msg('bia', 'human', E'*Ari:*\nTem água e luz.', '2026-12-01 10:20:00-03');
select app.avisos_push_varrer_janela('2026-12-02 08:05:00-03');
select is(pg_temp.lembretes('bia'), 0::bigint, 'quem já foi respondido não gera lembrete');
select ok(pg_get_functiondef('app.avisos_push_rodar()'::regprocedure) like '%avisos_push_varrer_janela%', 'o relógio dos avisos chama o lembrete');

-- ---------- 7. a conta ----------
select pg_temp.msg('lia', 'human', E'*Sol:*\nSegue a planta do lote.', '2026-12-01 11:00:00-03', pg_temp.sol());
create temp table r290 as
  select initcap(t.chave) as quem, r.* from app.retornos_prometidos('2026-11-30 00:00-03', '2026-12-31 00:00-03', now()) r
    join t290 t on t.valor = r.conversation_id;
select is((select situacao || ' ' || round(minutos) from r290 where quem = 'Lia'), 'no_prazo 59', 'respondida em 59 min: no prazo');
select is((select de_quem from r290 where quem = 'Lia'), pg_temp.sol(), 'e é de quem respondeu');
select is((select de_quem from r290 where quem = 'Fotos'), pg_temp.ari(), 'sem resposta, é do responsável da conversa');
-- Rui: prometido seg 30/11 às 9h, uma cobrança às 10h, resposta na terça às 10h.
select pg_temp.cliente('rui', 10);
select pg_temp.msg('rui', 'cliente', 'Qual a testada?', '2026-11-30 09:00:00-03');
select pg_temp.ia('rui', 'respondeu', 'Vou verificar e te retorno.', '2026-11-30 09:00:00-03');
select pg_temp.ia('rui', 'respondeu', 'Ainda estou verificando.', '2026-11-30 10:00:00-03');
create function pg_temp.conta(p_chave text, p_agora timestamptz) returns text language sql stable as $$
  select string_agg(r.situacao || ' ' || round(r.minutos), ', ' order by r.prometido_em)
    from app.retornos_prometidos('2026-11-01 00:00-03', '2026-12-31 00:00-03', p_agora) r where r.conversation_id = pg_temp.id(p_chave) $$;
select is(pg_temp.conta('rui', '2026-11-30 11:00:00-03'), 'esperando 120', 'duas promessas seguidas são um retorno só, ainda no prazo');
select is(pg_temp.conta('rui', '2026-11-30 14:00:00-03'), 'vencido 300', 'depois de 4 h de expediente, vencido');
select pg_temp.msg('rui', 'human', E'*Ari:*\nTem 20 metros de frente.', '2026-12-01 10:00:00-03');
select is(pg_temp.conta('rui', '2026-12-01 12:00:00-03'), 'atrasado 660', 'respondido no dia seguinte: atrasado (a noite não conta)');
-- Gil: encerrada sem retorno.
select pg_temp.cliente('gil', 11);
select pg_temp.msg('gil', 'cliente', 'Tem vídeo?', '2026-12-02 09:00:00-03');
select pg_temp.ia('gil', 'respondeu', 'Vou verificar e te retorno.', '2026-12-02 09:01:00-03');
update public.conversations set arquivada_em = '2026-12-02 12:00:00-03' where id = pg_temp.id('gil');
select is(pg_temp.conta('gil', '2026-12-03 12:00:00-03'), 'sem_retorno 179', 'concluída sem ninguém responder: sem retorno');
select pg_temp.entrar(pg_temp.ari(), 'admin');
create temp table f290 as select public.relatorio_imova_painel_funil('2026-11-30', '2026-12-02') as j;
select pg_temp.sair();
select is((select j -> 'retornos' ->> 'total' || ' ' || (j -> 'retornos' ->> 'no_prazo') || ' ' || (j -> 'retornos' ->> 'atrasados')
                  || ' ' || (j -> 'retornos' ->> 'sem_retorno') || ' ' || (j -> 'retornos' ->> 'em_dia_pct') || ' ' || (j -> 'retornos' ->> 'prazo_min')
             from f290), '3 1 1 1 33.3 240', 'o relatório: 3 retornos, 1 no prazo, 1 atrasado, 1 sem retorno, 33,3%');
select is((select (e ->> 'promessas_em_dia_pct') || ' de ' || (e ->> 'retornos') from f290, jsonb_array_elements(j -> 'equipe') e
            where e ->> 'nome' = 'Sol Sdr'), '100.0 de 1', 'e por pessoa: quem respondeu a Lia fica com 100% de 1');

-- ---------- 8. privilégios ----------
select ok(not has_function_privilege('anon', 'public.espera_resolver(uuid,boolean)', 'execute')
          and has_function_privilege('authenticated', 'public.espera_resolver(uuid,boolean)', 'execute'), '"Já resolvi" só para quem entrou');
select ok(not has_function_privilege('authenticated', 'app.retornos_da_ia(timestamptz,timestamptz,uuid)', 'execute')
          and not has_function_privilege('authenticated', 'app.retornos_prometidos(timestamptz,timestamptz,timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.avisos_push_varrer_janela(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.ia_falas_que_prometem(timestamptz)', 'execute'), 'as contas são internas');
select ok(not has_table_privilege('anon', 'public.esperas_resolvidas', 'select')
          and not has_table_privilege('authenticated', 'public.esperas_resolvidas', 'insert')
          and (select relrowsecurity from pg_class where oid = 'public.esperas_resolvidas'::regclass), 'a tabela tem RLS e só leitura');

select * from finish();
rollback;
