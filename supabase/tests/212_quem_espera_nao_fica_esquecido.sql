-- =====================================================================
-- pgTAP — Quem espera a nossa resposta não fica esquecido
-- (migração 20261130140000, Imova)
--
-- Prova:
--   1. os lembretes: aos 10, 30 e 60 min de expediente e depois de hora em hora;
--   2. cada admin ativo recebe cada lembrete uma vez (o gestor não); quem estava
--      atrasado recebe só o atual; fora do expediente nada sai e o tempo não anda;
--   3. o lembrete para quando a equipe escreve, um admin vai consultar o
--      proprietário ou a conversa é concluída;
--   4. a mensagem de espera: uma vez, com 2 h sem fala nossa, só no expediente;
--      não cruza com o cliente que acabou de escrever; recusada, não repete;
--      pergunta nova no mesmo dia não manda outra;
--   5. a fala da IA ao passar a conversa não encerra a espera; a resposta encerra;
--   6. a retomada não chama quem espera uma decisão;
--   7. o cartão recebe o número do lembrete; privilégios e relógio.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 212 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(46);

insert into public.allowed_users (email, role, note) values
  ('a212@teste.local', 'admin', 'pgTAP 212'),
  ('g212@teste.local', 'gestor', 'pgTAP 212');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021201'::uuid, 'a212@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000021202'::uuid, 'g212@teste.local', '{"full_name":"Gil Gestor"}');
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000021201'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000021202'::uuid $$;
create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.ana(), 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'admin'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999921200"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
insert into public.app_settings (key, value, description) values
  ('ia.atendente', '{"ligada": true, "modo": "clientes", "assinatura": "Imova"}'::jsonb, 'pgTAP 212'),
  ('ia.retomada', '{"ligada": true}'::jsonb, 'pgTAP 212')
on conflict (key) do update set value = public.app_settings.value || excluded.value;
-- Os tempos padrão, mesmo que o banco local tenha outros, e só as decisões deste teste.
delete from public.app_settings where key in ('primeira_resposta', 'ia.decisao_lembrete');
update public.ia_decisoes set situacao = 'substituida' where situacao in ('aberta', 'consultando');
delete from public.holidays where date in ('2026-11-27', '2026-11-30');

create temp table t212(chave text primary key, valor uuid);
grant select on t212 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t212 where chave = p_chave
$$;
create function pg_temp.msg(p_chave text, p_dir text, p_autor text, p_texto text, p_em timestamptz) returns uuid
language plpgsql as $$
declare v uuid;
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, sent_by,
                               created_at, sent_at)
  values (pg_temp.id(p_chave), p_dir::app.msg_direction, 'text'::app.msg_type,
          (case when p_dir = 'in' then 'received' else 'sent' end)::app.msg_status, p_texto, p_autor, 'crm',
          case when p_autor = 'human' then pg_temp.ana() end, p_em, case when p_dir = 'out' then p_em end)
  returning id into v;
  set local session_replication_role = origin;
  return v;
end $$;
-- Cliente com ficha e conversa (janela de 24 h aberta), a pergunta dele, o "vou
-- verificar" da IA e a decisão aberta em `p_em`.
create function pg_temp.espera(p_chave text, p_nome text, p_n int, p_em timestamptz) returns void
language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_tel  text := '+55849888212' || lpad(p_n::text, 2, '0');
  v_conv uuid;
  v_dec  uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, v_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999921200', v_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos', now())
  returning id into v_conv;
  insert into t212 values (p_chave, v_conv);
  perform pg_temp.msg(p_chave, 'in', 'system', 'Ainda tem a casa vizinha para vender?', p_em - interval '1 minute');
  perform pg_temp.msg(p_chave, 'out', 'bot_ai', 'Vou verificar e te retorno.', p_em);
  v_dec := (public.ia_atendente_pedir_decisao(v_conv, null, 'pergunta', 'Ainda tem a casa vizinha para vender?')
              ->> 'decisao_id')::uuid;
  update public.ia_decisoes set criado_em = p_em where id = v_dec;
  insert into t212 values ('dec_' || p_chave, v_dec);
end $$;
create function pg_temp.lembretes(p_chave text, p_pessoa uuid) returns bigint language sql stable as $$
  select count(*) from app.push_fila
   where conversa_id = pg_temp.id(p_chave) and pessoa_id = p_pessoa and chave like 'decisao_lembrete:%'
$$;
-- O que a IA disse pela fila de verdade (as do cenário não passam por ia_respostas).
create function pg_temp.disse(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.ia_respostas r
   where r.conversation_id = pg_temp.id(p_chave) and r.message_id is not null and r.detalhes ->> 'espera' = 'true'
$$;

-- ---------------------------------------------------------------------
-- 1. Os tempos
-- ---------------------------------------------------------------------
select is((select string_agg(app.ia_decisao_lembrete_numero(m)::text, ',' order by m)
             from unnest(array[0, 9.9, 10, 29, 30, 59, 60, 119, 120, 180]::numeric[]) as m),
          '0,0,1,1,2,2,3,3,4,5', 'aos 10, 30 e 60 minutos, e depois de hora em hora');
insert into public.app_settings (key, value, description)
values ('ia.decisao_lembrete', '{"minutos": [5]}'::jsonb, 'pgTAP 212');
select is(app.ia_decisao_lembrete_numero(5)::text || (app.ia_decisao_lembrete_config() ->> 'cliente_min'), '1120',
          'a chave muda os tempos, e o que falta nela vale o padrão');
delete from public.app_settings where key = 'ia.decisao_lembrete';

-- ---------------------------------------------------------------------
-- 2. O lembrete (segunda, 30/11/2026; o pedido é das 9h56)
-- ---------------------------------------------------------------------
select pg_temp.espera('joao', 'João Lima', 1, '2026-11-30 09:56-03');
select app.avisos_push_varrer_lembretes('2026-11-30 10:05-03');
select is(pg_temp.lembretes('joao', pg_temp.ana()), 0::bigint, 'aos 9 min, nenhum lembrete');
select app.avisos_push_varrer_lembretes('2026-11-30 10:06-03');
select is(pg_temp.lembretes('joao', pg_temp.ana()), 1::bigint, 'aos 10 min, o primeiro lembrete');
select is(pg_temp.lembretes('joao', pg_temp.gil()), 0::bigint, 'o gestor não decide e não recebe');
select is((select f.corpo from app.push_fila f where f.conversa_id = pg_temp.id('joao')
             and f.pessoa_id = pg_temp.ana() and f.chave like 'decisao_lembrete:%'),
          'Cliente esperando desde 09:56 · Pergunta de ' || app.nome_da_conversa(pg_temp.id('joao'))
            || ': “Ainda tem a casa vizinha para vender?”',
          'o lembrete diz desde quando e o que o cliente perguntou');
select is((select f.tipo from app.push_fila f where f.conversa_id = pg_temp.id('joao')
             and f.pessoa_id = pg_temp.ana() and f.chave like 'decisao_lembrete:%'),
          'decisao_pedida', 'é o mesmo tipo do primeiro aviso (o mesmo liga e desliga)');
select app.avisos_push_varrer_lembretes('2026-11-30 10:06:10-03');
select app.avisos_push_varrer_lembretes('2026-11-30 10:20-03');
select is(pg_temp.lembretes('joao', pg_temp.ana()), 1::bigint, 'as rodadas seguintes não repetem');
select app.avisos_push_varrer_lembretes('2026-11-30 10:26-03');
select app.avisos_push_varrer_lembretes('2026-11-30 10:56-03');
select app.avisos_push_varrer_lembretes('2026-11-30 11:56-03');
select is(pg_temp.lembretes('joao', pg_temp.ana()), 4::bigint, 'aos 30 min, a 1 h e às 2 h sai mais um de cada vez');

select pg_temp.espera('tarde', 'Tânia Tarde', 2, '2026-11-30 09:56-03');
select app.avisos_push_varrer_lembretes('2026-11-30 13:06-03');
select is(pg_temp.lembretes('tarde', pg_temp.ana()), 1::bigint,
          'quem estava atrasado recebe só o lembrete atual, não todos de uma vez');

-- Sexta 17h55: 5 min na sexta e o resto na segunda.
select pg_temp.espera('sexta', 'Sônia Sexta', 3, '2026-11-27 17:55-03');
select is(app.avisos_push_varrer_lembretes('2026-11-27 20:00-03'), 0, 'à noite nada sai');
select is(app.avisos_push_varrer_lembretes('2026-11-28 10:00-03'), 0, 'no sábado nada sai');
select app.avisos_push_varrer_lembretes('2026-11-30 08:04-03');
select is(pg_temp.lembretes('sexta', pg_temp.ana()), 0::bigint, 'na segunda às 8h04 ainda são 9 min');
select app.avisos_push_varrer_lembretes('2026-11-30 08:05-03');
select ok((select f.corpo like 'Cliente esperando desde 27/11 17:55 · %' from app.push_fila f
            where f.conversa_id = pg_temp.id('sexta') and f.pessoa_id = pg_temp.ana()
              and f.chave like 'decisao_lembrete:%'),
          'às 8h05 o lembrete sai e, em outro dia, leva a data');

-- ---------------------------------------------------------------------
-- 3. Quando para
-- ---------------------------------------------------------------------
select pg_temp.espera('gente', 'Gabi Gente', 4, '2026-11-30 09:00-03');
select pg_temp.msg('gente', 'out', 'human', 'Oi, Gabi! Já te explico.', '2026-11-30 09:05-03');
select pg_temp.espera('consulta', 'Caio Consulta', 5, '2026-11-30 09:00-03');
update public.ia_decisoes set situacao = 'consultando' where id = pg_temp.id('dec_consulta');
select pg_temp.espera('fim', 'Flávia Fim', 6, '2026-11-30 09:00-03');
update public.conversations set arquivada_em = '2026-11-30 09:02-03' where id = pg_temp.id('fim');
select pg_temp.espera('bloq', 'Bruno Bloqueado', 7, '2026-11-30 09:00-03');
update public.conversations set bloqueada_em = '2026-11-30 09:02-03' where id = pg_temp.id('bloq');
select app.avisos_push_varrer_lembretes('2026-11-30 10:30-03');
select is(pg_temp.lembretes('gente', pg_temp.ana()), 0::bigint, 'a equipe escreveu na conversa: para');
select is(pg_temp.lembretes('consulta', pg_temp.ana()), 0::bigint, 'um admin foi consultar o proprietário: para');
select is(pg_temp.lembretes('fim', pg_temp.ana()) + pg_temp.lembretes('bloq', pg_temp.ana()), 0::bigint,
          'conversa concluída ou bloqueada: para');

-- ---------------------------------------------------------------------
-- 4. A mensagem de espera
-- ---------------------------------------------------------------------
-- 23/12/2026 (migração 20261223210000): a mensagem diz o assunto.
select is(app.ia_decisao_texto_da_espera('Paula', 'pergunta', 'Se pagar à vista, tem desconto?'),
          'Paula, não esqueci da sua pergunta sobre o desconto. Ainda estou verificando e te retorno por aqui.',
          'o texto, com o nome e o assunto');
select is(app.ia_decisao_texto_da_espera(null, 'pergunta', null),
          'Não esqueci da sua pergunta. Ainda estou verificando e te retorno por aqui.', 'e sem nenhum dos dois');
select is(app.ia_decisao_texto_da_espera('Paula', 'proposta', 'Aceita 450 mil? Tem desconto?'),
          'Paula, não esqueci da sua proposta. Ainda estou verificando e te retorno por aqui.', 'na proposta, a proposta');
select is((select string_agg(coalesce(app.ia_decisao_assunto(p), '-'), '|' order by n)
             from unnest(array['Dá pra usar o FGTS?', 'Como é a condição de construção dentro do lote',
                               'Queria saber a localização exata dos lotes', 'O terreno tem matrícula?',
                               'É de uma construtora?', 'Fica no térreo?',
                               'A foto aérea não mostra o muro. Foi vendido?',
                               'Teria imagens do local? E o valor do condomínio?']) with ordinality as x(p, n)),
          'o financiamento|a construção|a localização|a documentação|-|-|-|-',
          'o assunto só quando é um e está claro');
select ok(app.ia_texto_promete(app.ia_decisao_texto_da_espera('Paula', 'pergunta', 'Tem desconto?')),
          'a mensagem nova continua contando como retorno devido');

select app.ia_decisoes_avisar_espera('2026-11-30 11:55-03');
select is(pg_temp.disse('joao'), 0::bigint, 'com 1 h 59 min, nada sai');
select is((select espera_em from public.ia_decisoes where id = pg_temp.id('dec_joao')), null,
          'e nenhuma tentativa fica registrada');
select app.ia_decisoes_avisar_espera('2026-11-30 11:56-03');
select is(pg_temp.disse('joao'), 1::bigint, 'com 2 h de expediente, a IA avisa o cliente');
select is((select m.body || '|' || m.author_kind from public.messages m
             join public.ia_decisoes d on d.espera_mensagem_id = m.id where d.id = pg_temp.id('dec_joao')),
          '*Imova:*' || E'\n' || 'João, não esqueci da sua pergunta. Ainda estou verificando e te retorno por aqui.|bot_ai',
          'a mensagem é da IA, com o nome do cliente');
select is((select situacao from public.ia_decisoes where id = pg_temp.id('dec_joao')), 'aberta',
          'a decisão continua aberta para os admins');
select app.ia_decisoes_avisar_espera('2026-11-30 16:00-03');
select is(pg_temp.disse('joao'), 1::bigint, 'sai uma vez só');
select is(pg_temp.disse('gente') + pg_temp.disse('consulta') + pg_temp.disse('fim') + pg_temp.disse('bloq'), 0::bigint,
          'não sai onde a equipe escreveu, na consulta, na concluída nem na bloqueada');

-- 23/12/2026: palavra de cadastro e sigla não são nome de gente.
create function pg_temp.chamado(p_nome text) returns text language plpgsql as $$
declare v text;
begin
  set local session_replication_role = replica;
  update public.organizations o set name = p_nome
    from public.conversations c where c.id = pg_temp.id('joao') and o.id = c.organization_id;
  v := app.ia_decisao_primeiro_nome(pg_temp.id('joao'));
  update public.organizations o set name = 'João Lima'
    from public.conversations c where c.id = pg_temp.id('joao') and o.id = c.organization_id;
  set local session_replication_role = origin;
  return v;
end $$;
select is(coalesce(pg_temp.chamado('Cliente do WhatsApp'), '-') || coalesce(pg_temp.chamado('MCF'), '-')
          || coalesce(pg_temp.chamado('RAISSA Melo'), '-') || coalesce(pg_temp.chamado('Ícaro'), '-'),
          '--RaissaÍcaro', '"Cliente" e "MCF" não são nome; "RAISSA" e "Ícaro" são');
-- A pergunta nova no mesmo dia substitui a anterior e não manda outra.
select public.ia_atendente_pedir_decisao(pg_temp.id('joao'), null, 'pergunta', 'E a outra casa?');
update public.ia_decisoes set criado_em = '2026-11-30 12:00-03'
 where conversation_id = pg_temp.id('joao') and situacao = 'aberta';
select app.ia_decisoes_avisar_espera('2026-11-30 17:00-03');
select is(pg_temp.disse('joao'), 1::bigint, 'pergunta nova no mesmo dia: não manda outra');

select pg_temp.espera('falou', 'Fábio Falou', 8, '2026-11-30 09:00-03');
select pg_temp.msg('falou', 'out', 'bot_ai', 'A casa tem 450 m².', '2026-11-30 10:30-03');
select app.ia_decisoes_avisar_espera('2026-11-30 11:30-03');
select is(pg_temp.disse('falou'), 0::bigint, 'a IA falou com ele há 1 h: ainda não');
select app.ia_decisoes_avisar_espera('2026-11-30 12:30-03');
select is(pg_temp.disse('falou'), 1::bigint, 'conta da última fala nossa');

select pg_temp.espera('escreveu', 'Élida Escreveu', 9, '2026-11-30 09:00-03');
select pg_temp.msg('escreveu', 'in', 'system', 'Alguma novidade?', '2026-11-30 11:28-03');
select app.ia_decisoes_avisar_espera('2026-11-30 11:30-03');
select ok(pg_temp.disse('escreveu') = 0
          and (select espera_em is null from public.ia_decisoes where id = pg_temp.id('dec_escreveu')),
          'o cliente acabou de escrever: a IA responde a ele, e a espera fica para depois');

select pg_temp.espera('noite', 'Nina Noite', 10, '2026-11-30 09:00-03');
select app.ia_decisoes_avisar_espera('2026-11-30 21:00-03');
select is(pg_temp.disse('noite'), 0::bigint, 'fora do expediente nada sai');

-- A IA não atende mais ali: nada sai, o motivo fica, e não tenta de novo.
select pg_temp.espera('parada', 'Paulo Parado', 11, '2026-11-30 09:00-03');
update public.conversations set bot_paused = true where id = pg_temp.id('parada');
select app.ia_decisoes_avisar_espera('2026-11-30 12:00-03');
select is((select row(espera_mensagem_id is null, espera_motivo, espera_em is not null)::text
             from public.ia_decisoes where id = pg_temp.id('dec_parada')),
          row(true, 'ia_nao_atende', true)::text, 'recusada: o motivo fica registrado e não há nova tentativa');

-- ---------------------------------------------------------------------
-- 5. A passagem não encerra a espera
-- ---------------------------------------------------------------------
create function pg_temp.conversa(p_chave text, p_n int) returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status,
                                    last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999921200', '+55849888213' || lpad(p_n::text, 2, '0'), p_chave,
          pg_temp.ana(), 'aguardando_nos', '2026-11-30 10:00-03')
  returning id into v;
  insert into t212 values (p_chave, v);
  perform pg_temp.msg(p_chave, 'in', 'system', 'Quero falar com uma pessoa', '2026-11-30 10:00-03');
end $$;
select pg_temp.conversa('passou', 1);
select pg_temp.conversa('respondeu', 2);
insert into public.ia_respostas (conversation_id, message_id, corpo, acao)
select pg_temp.id('passou'), pg_temp.msg('passou', 'out', 'bot_ai', 'Já te retorno por aqui.', '2026-11-30 10:01-03'),
       'Já te retorno por aqui.', 'passou_para_pessoa';
insert into public.ia_respostas (conversation_id, message_id, corpo, acao)
select pg_temp.id('respondeu'), pg_temp.msg('respondeu', 'out', 'bot_ai', 'Claro!', '2026-11-30 10:01-03'),
       'Claro!', 'respondeu';
select is((select desde from app.esperas_de_resposta('2026-11-30 10:30-03') where conversation_id = pg_temp.id('passou')),
          '2026-11-30 10:00-03'::timestamptz, 'a IA passou a conversa: o cliente espera desde a mensagem dele');
select ok(not exists (select 1 from app.esperas_de_resposta('2026-11-30 10:30-03')
                       where conversation_id = pg_temp.id('respondeu')),
          'a IA respondeu de verdade: não é espera');
select app.avisos_push_varrer_espera('2026-11-30 10:15-03');
select app.avisos_push_varrer_espera('2026-11-30 11:00-03');
select ok(exists (select 1 from app.push_fila where conversa_id = pg_temp.id('passou') and tipo = 'espera')
          and exists (select 1 from app.push_fila where conversa_id = pg_temp.id('passou') and tipo = 'espera_gestao'),
          'depois da passagem, os alertas de 15 min e de 1 h saem');
select pg_temp.msg('passou', 'out', 'human', 'Oi! Sou a Ana.', '2026-11-30 11:05-03');
select ok(not exists (select 1 from app.esperas_de_resposta('2026-11-30 11:10-03')
                       where conversation_id = pg_temp.id('passou')),
          'uma pessoa respondeu: a espera acaba');

-- ---------------------------------------------------------------------
-- 6. A retomada não chama quem espera uma decisão
-- ---------------------------------------------------------------------
select pg_temp.espera('retoma', 'Rosa Retoma', 12, now() - interval '20 hours');
update public.conversations set last_inbound_at = now() - interval '21 hours' where id = pg_temp.id('retoma');
insert into public.ia_respostas (conversation_id, message_id, corpo, acao, criada_em)
select pg_temp.id('retoma'), m.id, m.body, 'respondeu', m.created_at
  from public.messages m
 where m.conversation_id = pg_temp.id('retoma') and m.author_kind = 'bot_ai';
select is(app.ia_retomada_impedimento(pg_temp.id('retoma')), 'esperando_decisao', 'decisão aberta: a retomada não sai');
update public.ia_decisoes set situacao = 'consultando' where id = pg_temp.id('dec_retoma');
select is(app.ia_retomada_impedimento(pg_temp.id('retoma')), 'esperando_decisao', 'nem durante a consulta ao proprietário');
update public.ia_decisoes set situacao = 'respondida' where id = pg_temp.id('dec_retoma');
select is(app.ia_retomada_impedimento(pg_temp.id('retoma')), null, 'respondida, a retomada volta a valer');

-- ---------------------------------------------------------------------
-- 7. O cartão, os privilégios e o relógio
-- ---------------------------------------------------------------------
select pg_temp.entrar();
select ok((select bool_and(jsonb_typeof(x -> 'lembrete') = 'number') and count(*) > 0
             from jsonb_array_elements(public.ia_decisoes_abertas()) as x),
          'cada decisão aberta leva o número do lembrete');
select pg_temp.sair();
select ok(not has_function_privilege('authenticated', 'app.ia_decisoes_avisar_espera(timestamptz)', 'execute')
          and not has_function_privilege('anon', 'app.ia_decisoes_avisar_espera(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.avisos_push_varrer_lembretes(timestamptz)', 'execute'),
          'ninguém logado dispara a mensagem nem o lembrete');

select is((select count(*)::int from cron.job where jobname = 'ia_decisoes_espera' and schedule = '* * * * *'), 1,
          'o relógio da mensagem de espera está ligado, de minuto em minuto');

select * from finish();
rollback;
