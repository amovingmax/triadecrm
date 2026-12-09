-- =====================================================================
-- pgTAP — Como terminou a conversa (migração 20261209260000, Imova)
--
-- Prova:
--   1. a pergunta só aparece para cliente com negócio aberto no funil Clientes,
--      numa etapa de trabalho, e traz os motivos de perda;
--   2. "Fechou negócio", "Desistiu" (com motivo) e "Pode voltar depois" mudam a
--      etapa e concluem a conversa juntos, com o registro e o histórico;
--   3. "Desistiu" sem motivo não muda nada (nem conclui); "Só concluir" conclui
--      sem mexer na etapa;
--   4. o Desfazer volta a etapa e reabre por 30 minutos, e não passa por cima de
--      quem mexeu na etapa depois;
--   5. privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 252 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(30);

insert into public.allowed_users (email, role, note) values ('g252@teste.local', 'gestor', 'pgTAP 252');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025201'::uuid, 'g252@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.eu() returns uuid language sql immutable as
  $$ select 'a0000000-0000-4000-8000-000000025201'::uuid $$;
create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.eu(), 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'gestor'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.etapa_id(p text) returns int language sql stable as
  $$ select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = 'produtor' and s.slug = $1 $$;

-- Um cliente por caso: ficha, conversa e negócio em Respondeu.
create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002520' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002520' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.d(n int) returns uuid language sql immutable as
  $$ select ('d0000000-0000-4000-8000-0000002520' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente ' || n, '+55849002520' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 12) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999925200', '+55849002520' || lpad(n::text, 2, '0'),
       pg_temp.o(n), 'Fulano ' || n
  from generate_series(1, 12) n;

-- Os dados de prova não passam pelas portas do CRM. O 9 não tem negócio; o 10 está em Nutrição.
set local session_replication_role = replica;
insert into public.deals (id, organization_id, pipeline_id, stage_id, status, entered_stage_at, updated_at, created_at)
select pg_temp.d(n), pg_temp.o(n), (select id from public.pipelines where slug = 'produtor'),
       pg_temp.etapa_id(case when n = 10 then 'nutricao' else 'respondeu' end),
       case when n = 10 then 'nurturing' else 'open' end::app.deal_status,
       now() - interval '20 days', now() - interval '1 day', now() - interval '20 days'
  from generate_series(1, 12) n
 where n <> 9;
set local session_replication_role = origin;

create function pg_temp.etapa(n int) returns text language sql security definer as $$
  select s.slug || ' ' || d.status::text from public.deals d join public.stages s on s.id = d.stage_id where d.id = pg_temp.d(n)
$$;
create function pg_temp.concluida(n int) returns boolean language sql security definer as $$
  select arquivada_em is not null from public.conversations where id = pg_temp.c(n)
$$;
create function pg_temp.motivo_id(p text) returns int language sql stable as
  $$ select id from public.lost_reasons where slug = p $$;

-- ---------------------------------------------------------------------
-- 1. Quando pergunta
-- ---------------------------------------------------------------------
select pg_temp.entrar();
select is(public.conversa_desfecho_negocio(pg_temp.c(1)) ->> 'etapa', 'Respondeu',
  'cliente com negócio em Respondeu: a pergunta aparece, com a etapa de agora');
select ok(jsonb_array_length(public.conversa_desfecho_negocio(pg_temp.c(1)) -> 'motivos') >= 5,
  'e traz a lista dos motivos de perda');
select is(public.conversa_desfecho_negocio(pg_temp.c(9)), null, 'sem negócio: não pergunta');
select is(public.conversa_desfecho_negocio(pg_temp.c(10)), null, 'cliente em Nutrição: não pergunta');
select pg_temp.sair();
select is(public.conversa_desfecho_negocio(pg_temp.c(1)), null, 'sem login: nada');
select pg_temp.entrar();

-- ---------------------------------------------------------------------
-- 2. As três respostas que mudam a etapa
-- ---------------------------------------------------------------------
select is(public.conversa_concluir_com_desfecho(pg_temp.c(1), 'fechou') ->> 'etapa', 'Negócio fechado',
  '"Fechou negócio": devolve a etapa nova');
select is(pg_temp.etapa(1), 'ativado won', 'o negócio fica ganho');
select ok(pg_temp.concluida(1), 'e a conversa fica concluída');

select is(public.conversa_concluir_com_desfecho(pg_temp.c(2), 'desistiu', pg_temp.motivo_id('fora_do_orcamento')) ->> 'ok',
  'true', '"Desistiu" com motivo');
select is(pg_temp.etapa(2), 'perdido lost', 'o negócio fica perdido');
select is((select lost_reason_id from public.deals where id = pg_temp.d(2)), pg_temp.motivo_id('fora_do_orcamento'),
  'com o motivo escolhido');
select is((select reason from public.deal_stage_history where deal_id = pg_temp.d(2) order by id desc limit 1),
  'Conversa concluída: desistiu (Fora do orçamento)', 'o histórico da etapa diz o porquê');

select is(public.conversa_concluir_com_desfecho(pg_temp.c(3), 'pode_voltar') ->> 'etapa', 'Nutrição / dormente',
  '"Pode voltar depois": Nutrição');
select is(pg_temp.etapa(3), 'nutricao nurturing', 'o negócio fica em nutrição');

select pg_temp.sair();
select is((select string_agg(desfecho || ' ' || (quem = pg_temp.eu())::text, ', ' order by id)
             from public.conversa_desfechos where conversation_id in (pg_temp.c(1), pg_temp.c(2), pg_temp.c(3))),
  'fechou true, desistiu true, pode_voltar true', 'cada resposta fica registrada, com quem respondeu');
select pg_temp.entrar();

-- ---------------------------------------------------------------------
-- 3. O que não muda a etapa
-- ---------------------------------------------------------------------
select is(public.conversa_concluir_com_desfecho(pg_temp.c(4), 'desistiu') ->> 'motivo', 'motivo_de_perda_invalido',
  '"Desistiu" sem motivo é recusado');
select is(pg_temp.etapa(4), 'respondeu open', 'e a etapa não muda');
select ok(not pg_temp.concluida(4), 'nem a conversa é concluída');

select is(public.conversa_concluir_com_desfecho(pg_temp.c(5), 'so_concluir') ->> 'ok', 'true', '"Só concluir"');
select ok(pg_temp.concluida(5) and pg_temp.etapa(5) = 'respondeu open', 'conclui e a etapa fica');

select is(public.conversa_concluir_com_desfecho(pg_temp.c(6), 'sumiu') ->> 'motivo', 'desfecho_invalido',
  'resposta que não existe é recusada');
select is(public.conversa_concluir_com_desfecho(pg_temp.c(9), 'fechou') ->> 'motivo', 'sem_negocio',
  'sem negócio, "Fechou" é recusado (a tela só conclui)');

-- ---------------------------------------------------------------------
-- 4. O Desfazer
-- ---------------------------------------------------------------------
select is(public.conversa_desfecho_desfazer(pg_temp.c(2)) ->> 'etapa_voltou', 'true', 'Desfazer logo depois');
select is(pg_temp.etapa(2), 'respondeu open', 'a etapa volta e o negócio reabre');
select ok(not pg_temp.concluida(2) and (select lost_reason_id from public.deals where id = pg_temp.d(2)) is null,
  'a conversa reabre e o motivo da perda sai');

-- Passados 30 minutos, o Desfazer só reabre.
select public.conversa_concluir_com_desfecho(pg_temp.c(7), 'pode_voltar');
select pg_temp.sair();
update public.conversa_desfechos set em = now() - interval '31 minutes' where conversation_id = pg_temp.c(7);
select pg_temp.entrar();
select public.conversa_desfecho_desfazer(pg_temp.c(7));
select ok(not pg_temp.concluida(7) and pg_temp.etapa(7) = 'nutricao nurturing',
  'depois de 30 minutos: reabre a conversa e a etapa fica');

-- Alguém mudou a etapa depois: o Desfazer não passa por cima.
select public.conversa_concluir_com_desfecho(pg_temp.c(8), 'pode_voltar');
select pg_temp.sair();
update public.deals set stage_id = pg_temp.etapa_id('perdido'), lost_reason_id = pg_temp.motivo_id('desistiu')
 where id = pg_temp.d(8);
select pg_temp.entrar();
select is(public.conversa_desfecho_desfazer(pg_temp.c(8)) ->> 'etapa_voltou', 'false',
  'etapa mudada por outra pessoa depois: o Desfazer não volta a etapa');
select ok(not pg_temp.concluida(8) and pg_temp.etapa(8) = 'perdido lost', 'mas reabre a conversa');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 5. Privilégios
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.conversa_concluir_com_desfecho(uuid, text, integer)', 'execute')
          and not has_function_privilege('anon', 'public.conversa_desfecho_desfazer(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.conversa_desfecho_negocio(uuid)', 'execute'),
  'quem não entrou não chama as funções');
select ok(not has_function_privilege('authenticated', 'app.conversa_desfecho_alvo(uuid)', 'execute')
          and not has_table_privilege('authenticated', 'public.conversa_desfechos', 'insert'),
  'o recorte interno e a gravação direta ficam fechados');

select * from finish();
rollback;
