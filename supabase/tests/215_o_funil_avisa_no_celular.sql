-- =====================================================================
-- pgTAP — O Funil, parte 3: o aviso no celular (migração 20261130200000, Imova)
--
-- Prova:
--   1. o tipo novo aparece em "Avisos no celular" e ninguém de fora chama as funções;
--   2. o texto: o motivo certo, e o de quem voltou a escrever;
--   3. quem recebe, e que o mesmo fato não vira dois avisos;
--   4. no máximo um por cliente em 24 horas, mesmo com duas conversas;
--   5. a conversa concluída só avisa quando o cliente volta a escrever;
--   6. o que não avisa: marca da equipe, bloqueio, quem pediu para sair, fato
--      antigo, conversa silenciada, visita e proposta que já têm aviso;
--   7. pelo relógio do Funil: o aviso com erro não desfaz a temperatura, e nada
--      sai para o cliente.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 215 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(42);

insert into public.allowed_users (email, role, note) values
  ('a215@teste.local', 'admin', 'pgTAP 215'), ('b215@teste.local', 'admin', 'pgTAP 215'),
  ('i215@teste.local', 'admin', 'pgTAP 215'), ('g215@teste.local', 'gestor', 'pgTAP 215');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021501'::uuid, 'a215@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000021502'::uuid, 'b215@teste.local', '{"full_name":"Beto Admin"}'),
  ('a0000000-0000-4000-8000-000000021503'::uuid, 'i215@teste.local', '{"full_name":"Ivo Inativo"}'),
  ('a0000000-0000-4000-8000-000000021504'::uuid, 'g215@teste.local', '{"full_name":"Gil Gestor"}');
update public.profiles set is_active = false where id = 'a0000000-0000-4000-8000-000000021503';

create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002150' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002150' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.organizations (id, name, phone_e164, source_id)
select pg_temp.o(n), 'Ficha ' || n, '+55849002150' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from unnest(array[1, 20, 30, 40]) n;
-- A 20 e a 21 são duas conversas da mesma ficha.
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999921500', '+55849002150' || lpad(n::text, 2, '0'),
       case when n in (1, 30, 40) then pg_temp.o(n) when n in (20, 21) then pg_temp.o(20) end, 'Cliente ' || n
  from generate_series(1, 50) n;

-- O que já existia no banco de teste não pode entrar na conta.
delete from public.funil_clientes;
delete from public.funil_mudancas;

set local session_replication_role = replica;

-- Uma temperatura do Funil, com a mudança que a trouxe.
create function pg_temp.mudou(n int, p_de text, p_para text, p_motivos text[], p_ha interval default '1 minute')
returns void language plpgsql as $$
begin
  insert into public.funil_clientes as f (conversation_id, temperatura, pontos, motivos, desde)
  values (pg_temp.c(n), p_para, 6, p_motivos, now() - p_ha)
  on conflict (conversation_id) do update
    set temperatura = excluded.temperatura, motivos = excluded.motivos, desde = excluded.desde;
  insert into public.funil_mudancas (conversation_id, de, para, pontos, motivos, em)
  values (pg_temp.c(n), p_de, p_para, 6, p_motivos, now() - p_ha);
end $$;
create function pg_temp.fala(n int, p_ha interval, p_tipo text default 'text') returns void language plpgsql as $$
begin
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(n), 'in', p_tipo::app.msg_type, 'segredo do cliente', 'received', 'system', now() - p_ha);
  update public.conversations
     set last_inbound_at = greatest(last_inbound_at, now() - p_ha), arquivada_em = null
   where id = pg_temp.c(n);
end $$;
-- Conclui pelo caminho de verdade, com o gatilho que grava o audit_log.
create function pg_temp.conclui(n int, p_ha interval) returns void language plpgsql as $$
begin
  set local session_replication_role = origin;
  update public.conversations set arquivada_em = now() - p_ha where id = pg_temp.c(n);
  set local session_replication_role = replica;
end $$;
create function pg_temp.avisa(p_mais interval default '0') returns int language sql volatile as
  $$ select app.funil_avisar(now() + p_mais) $$;
create function pg_temp.quantos(n int) returns int language sql stable as
  $$ select count(*)::int from app.push_fila where conversa_id = pg_temp.c(n) and tipo = 'cliente_quente' $$;
create function pg_temp.texto(n int) returns text language sql stable as
  $$ select min(corpo) from app.push_fila where conversa_id = pg_temp.c(n) and tipo = 'cliente_quente' $$;
create function pg_temp.admins() returns int language sql stable as
  $$ select count(*)::int from public.team_directory where is_active and role = 'admin' $$;

-- ---------------------------------------------------------------------
-- 1. O tipo novo e quem chama
-- ---------------------------------------------------------------------
select is((select c.nome from app.avisos_catalogo() c where c.tipo = 'cliente_quente'), 'Cliente quente',
          'o tipo novo aparece em "Avisos no celular"');
-- Pelo menos: depois vieram outros tipos (a oportunidade de captação, 01/12/2026).
select ok((select count(*)::int from app.avisos_catalogo()) >= 14, 'e os outros 13 da Imova continuam lá');
select is((select count(*)::int from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and p.proname in ('funil_avisar', 'funil_aviso_texto', 'funil_aviso_motivos', 'funil_rodar')
              and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
          0, 'a tela não chama nenhuma das funções');

-- ---------------------------------------------------------------------
-- 2. O texto
-- ---------------------------------------------------------------------
select is(app.funil_aviso_texto('Ana', array['pediu_visita', 'orcamento', 'achou_caro'], array['orcamento'], false),
          'Cliente quente: Ana · pediu visita', 'o que deixa quente na hora aparece sozinho');
select is(app.funil_aviso_texto('Ana', array['pediu_visita', 'fez_proposta'], array['pediu_visita'], false),
          'Cliente quente: Ana · fez proposta', 'e, entre eles, o que é novo');
select is(app.funil_aviso_texto('Ana', array['preco', 'bairro', 'voltou_em_outro_dia', 'orcamento', 'achou_caro',
                                             'quer_comprar_alugar_ou_negociar'], null, false),
          'Cliente quente: Ana · quer comprar, alugar ou negociar, informou o orçamento e escreveu em mais de um dia',
          'pelos pontos, os três que mais pesam, sem o que esfria');
select is(app.funil_aviso_texto('Ana', array['orcamento', 'prazo', 'bairro', 'preco'], '{}', false),
          'Cliente quente: Ana · informou o orçamento, o prazo e o bairro'
          , 'o que ele informou fica junto');
select is(app.funil_aviso_texto('Ana', array['pediu_visita', 'voltou_em_outro_dia'], array['pediu_visita'], true),
          'Cliente quente voltou a escrever: Ana · antes: pediu visita', 'quem voltou: o que já se sabia');
select is(app.funil_aviso_texto('Ana', array['orcamento', 'preco', 'voltou_em_outro_dia', 'mandou_5_mensagens'],
                                array['orcamento', 'voltou_em_outro_dia', 'mandou_5_mensagens'], true),
          'Cliente quente voltou a escrever: Ana · antes: informou o orçamento',
          'e nada que só mudou porque ele escreveu de novo');
select is(app.funil_aviso_texto(' ', array['codigo_novo'], null, false), 'Cliente quente: um cliente',
          'sem nome e sem motivo conhecido, o texto continua inteiro');
select ok((select max(length(app.funil_aviso_texto(repeat('N', 60), array(select codigo from app.funil_aviso_motivos() where na_hora = x.b), null, x.v)))
             from (values (true, true), (true, false), (false, true), (false, false)) x (b, v)) <= 240,
          'o texto mais comprido cabe no aviso');

-- ---------------------------------------------------------------------
-- 3. Quem recebe
-- ---------------------------------------------------------------------
select pg_temp.mudou(1, 'morno', 'quente', array['pediu_proposta', 'preco']);
select is(pg_temp.avisa(), pg_temp.admins(), 'ficou quente: um aviso para cada admin ativo');
select results_eq(
  $$select p.full_name from app.push_fila f join public.profiles p on p.id = f.pessoa_id
     where f.conversa_id = pg_temp.c(1) and p.full_name in ('Ana Admin', 'Beto Admin', 'Ivo Inativo', 'Gil Gestor') order by 1$$,
  $$values ('Ana Admin'::text), ('Beto Admin')$$, 'nem o gestor, nem quem está inativo');
select results_eq(
  $$select distinct corpo, caminho from app.push_fila where conversa_id = pg_temp.c(1)$$,
  $$select 'Cliente quente: Ficha 1 · pediu proposta'::text, '/conversas?org=' || pg_temp.o(1) || '&conversa=' || pg_temp.c(1)$$,
  'com o nome, o motivo e a conversa que o toque abre');
select is(pg_temp.avisa(), 0, 'a rodada seguinte não repete');

-- ---------------------------------------------------------------------
-- 4. No máximo um por cliente em 24 horas
-- ---------------------------------------------------------------------
select pg_temp.mudou(1, 'quente', 'morno', array['preco'], '50 seconds'),
       pg_temp.mudou(1, 'morno', 'quente', array['fez_proposta', 'preco'], '40 seconds');
select is(pg_temp.avisa(), 0, 'esfriou e esquentou no mesmo dia: não avisa de novo');
update app.push_fila set criado_em = now() - interval '23 hours 59 minutes' where conversa_id = pg_temp.c(1);
select is(pg_temp.avisa('20 minutes'), 0, 'a espera não vira aviso atrasado quando as 24 horas passam');
update app.push_fila set criado_em = now() - interval '25 hours' where conversa_id = pg_temp.c(1);
select is(pg_temp.avisa(), pg_temp.admins(), 'mais de 24 horas depois do último: avisa');

select pg_temp.mudou(20, 'morno', 'quente', array['marcou_visita']),
       pg_temp.mudou(21, 'morno', 'quente', array['marcou_visita']);
select is(pg_temp.avisa(), pg_temp.admins(), 'duas conversas da mesma ficha são um cliente só');
select is(pg_temp.avisa(), 0, 'e a outra conversa não avisa na rodada seguinte');

-- ---------------------------------------------------------------------
-- 5. A conversa concluída
-- ---------------------------------------------------------------------
-- Ficou quente depois de concluída, e o cliente não escreveu mais.
select pg_temp.fala(2, '10 minutes');
select pg_temp.conclui(2, '5 minutes');
select pg_temp.mudou(2, 'frio', 'quente', array['pediu_visita']);
select is(pg_temp.avisa(), 0, 'concluída, sem o cliente escrever: não avisa');
select pg_temp.fala(2, '30 seconds');
select is(pg_temp.avisa(), pg_temp.admins(), 'ele voltou a escrever: avisa');
select is(pg_temp.texto(2), 'Cliente quente: Cliente 2 · pediu visita', 'com o motivo de ter ficado quente');

-- Já estava quente há dias: a temperatura não muda quando ele volta.
select pg_temp.mudou(3, 'morno', 'quente', array['pediu_visita', 'preco'], '5 days');
select pg_temp.fala(3, '5 days');
select is(pg_temp.avisa(), 0, 'quente há dias, com a conversa aberta: não avisa');
select pg_temp.conclui(3, '2 days');
select pg_temp.fala(3, '3 minutes', 'reaction');
select is(pg_temp.avisa(), 0, 'uma reação não é voltar a escrever');
select pg_temp.fala(3, '2 minutes');
select is(pg_temp.avisa(), pg_temp.admins(), 'quente, concluída, e voltou a escrever: avisa sem a temperatura mudar');
select is(pg_temp.texto(3), 'Cliente quente voltou a escrever: Cliente 3 · antes: pediu visita', 'e diz que ele voltou');
select is(pg_temp.avisa(), 0, 'uma vez só');

-- Voltou há mais de 30 minutos: a mensagem de agora não é a da volta.
select pg_temp.mudou(4, 'morno', 'quente', array['pediu_visita'], '5 days');
select pg_temp.conclui(4, '2 days');
select pg_temp.fala(4, '1 hour'), pg_temp.fala(4, '1 minute');
select is(pg_temp.avisa(), 0, 'só a primeira mensagem depois de concluir conta como volta');

-- Parado há mais de 14 dias, voltou sem nada novo.
select pg_temp.mudou(5, 'quente', 'morno', array['mais_de_14_dias_sem_escrever', 'pediu_visita'], '3 days'),
       pg_temp.mudou(5, 'morno', 'quente', array['pediu_visita', 'voltou_em_outro_dia']);
select pg_temp.mudou(6, 'quente', 'morno', array['mais_de_14_dias_sem_escrever', 'pediu_visita'], '3 days'),
       pg_temp.mudou(6, 'morno', 'quente', array['fez_proposta', 'pediu_visita']);
select is(pg_temp.avisa(), 2 * pg_temp.admins(), 'voltar depois de parado também é ficar quente');
select is(pg_temp.texto(5) || ' | ' || pg_temp.texto(6),
          'Cliente quente voltou a escrever: Cliente 5 · antes: pediu visita | Cliente quente: Cliente 6 · fez proposta',
          'o texto diz que voltou, a não ser que haja um fato novo');

-- ---------------------------------------------------------------------
-- 6. O que não avisa
-- ---------------------------------------------------------------------
select pg_temp.mudou(7, 'frio', 'quente', array['marcado_pela_equipe', 'preco']),
       pg_temp.mudou(8, 'frio', 'quente', array['pediu_visita'], '31 minutes'),
       pg_temp.mudou(9, 'frio', 'morno', array['preco']),
       pg_temp.mudou(10, 'frio', 'quente', array['pediu_visita']),
       pg_temp.mudou(30, 'frio', 'quente', array['pediu_visita']);
update public.conversations set bloqueada_em = now() where id = pg_temp.c(10);
update public.organizations set do_not_contact = true where id = pg_temp.o(30);
select is(pg_temp.avisa(), 0,
          'nem a marca da equipe, nem o fato antigo, nem o morno, nem a conversa bloqueada, nem quem pediu para sair');

-- A visita e a proposta já têm aviso próprio; a pergunta à equipe é outro fato.
insert into public.visita_pedidos (conversation_id, criado_em) values (pg_temp.c(11), now() - interval '90 seconds');
insert into public.ia_decisoes (conversation_id, tipo, valor_proposto, pergunta, criado_em)
values (pg_temp.c(12), 'proposta', 500000, 'segredo', now() - interval '90 seconds'),
       (pg_temp.c(13), 'pergunta', null, 'segredo', now() - interval '90 seconds');
select pg_temp.mudou(11, 'frio', 'quente', array['pediu_visita']),
       pg_temp.mudou(12, 'frio', 'quente', array['fez_proposta']);
select is(pg_temp.avisa(), 0, 'visita e proposta que acabaram de ser avisadas não viram outro aviso');
select pg_temp.mudou(13, 'morno', 'quente', array['orcamento', 'prazo', 'preco']);
select is(pg_temp.avisa(), pg_temp.admins(), 'mas a pergunta à equipe não segura o aviso');
insert into public.avisos_desligados (pessoa_id, tipo)
values ('a0000000-0000-4000-8000-000000021502', 'visita_pedida');
select pg_temp.avisa();
select results_eq(
  $$select p.full_name from app.push_fila f join public.profiles p on p.id = f.pessoa_id
     where f.conversa_id in (pg_temp.c(11), pg_temp.c(12)) and f.tipo = 'cliente_quente'$$,
  $$values ('Beto Admin'::text)$$, 'só quem desligou o aviso de visita recebe o de cliente quente');

insert into public.conversa_preferencias (profile_id, conversation_id, silenciada_ate)
values ('a0000000-0000-4000-8000-000000021501', pg_temp.c(14), now() + interval '1 hour');
select pg_temp.mudou(14, 'frio', 'quente', array['pediu_proposta']);
select is(pg_temp.avisa(), pg_temp.admins() - 1, 'quem silenciou a conversa não recebe; os outros, sim');

insert into public.app_settings (key, value, description) values ('avisos.push', '{"ativo": false}', 'pgTAP 215')
on conflict (key) do update set value = excluded.value;
select pg_temp.mudou(15, 'frio', 'quente', array['pediu_proposta']);
select is(pg_temp.avisa(), 0, 'com os avisos desligados para todos, nada entra na fila');
update public.app_settings set value = '{"ativo": true}' where key = 'avisos.push';

-- ---------------------------------------------------------------------
-- 7. Pelo relógio do Funil
-- ---------------------------------------------------------------------
delete from public.funil_clientes;
delete from public.funil_mudancas;
delete from app.push_fila where tipo = 'cliente_quente';
create temp table t_saida as select count(*) as n from public.messages where direction = 'out';

select pg_temp.fala(40, '10 minutes');
do $$ begin perform app.funil_rodar(); end $$;
select is(pg_temp.quantos(40), 0, 'o cliente novo entra frio e não avisa');
insert into public.funil_leituras (conversation_id, ai_run_id, lida_em, intencao)
values (pg_temp.c(40), -215001, now() - interval '30 seconds', 'PEDIU_PROPOSTA');
create temp table t_rodada as select app.funil_rodar() as r;
select is((select (r ->> 'avisos')::int || '/' || (r ->> 'erros') from t_rodada), pg_temp.admins() || '/0',
          'a leitura que deixa quente avisa na mesma rodada');
select is(pg_temp.texto(40), 'Cliente quente: Ficha 40 · pediu proposta', 'com o texto certo');
select is((select count(*) from public.messages where direction = 'out'), (select n from t_saida),
          'nenhuma mensagem sai para o cliente');

-- O aviso com erro não desfaz a temperatura.
create or replace function app.funil_avisar(p_agora timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$ begin raise exception 'problema de teste'; end $$;
select pg_temp.fala(41, '10 minutes');
insert into public.funil_leituras (conversation_id, ai_run_id, lida_em, intencao)
values (pg_temp.c(41), -215002, now() - interval '30 seconds', 'PEDIU_PROPOSTA');
set local client_min_messages = error;
create temp table t_erro as select app.funil_rodar() as r;
set local client_min_messages = notice;
select is((select r ->> 'erros' from t_erro) || ' '
          || (select f.temperatura from public.funil_clientes f where f.conversation_id = pg_temp.c(41)),
          '1 quente', 'se o aviso falhar, a temperatura fica salva');

select * from finish();
rollback;
