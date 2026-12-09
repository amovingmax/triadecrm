-- =====================================================================
-- pgTAP — Para decidir, num lugar só (migração 20261209270000, Imova)
--
-- Prova:
--   1. só quem decide vê (sem login e embaixador: nada);
--   2. cada fila aberta entra no seu grupo, com o nome do cliente e o endereço;
--      o que já foi decidido sai;
--   3. a ordem dos grupos (a pergunta da IA antes da etapa sugerida) e o total;
--   4. privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 253 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(14);

insert into public.allowed_users (email, role, note) values ('g253@teste.local', 'gestor', 'pgTAP 253');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025301'::uuid, 'g253@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.eu() returns uuid language sql immutable as
  $$ select 'a0000000-0000-4000-8000-000000025301'::uuid $$;
create function pg_temp.entrar(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.eu(), 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
-- Quantos no grupo, como o gestor vê.
create function pg_temp.n(p_tipo text) returns int language plpgsql as $$
declare v int;
begin
  perform pg_temp.entrar('admin');
  select coalesce((select (g ->> 'n')::int from jsonb_array_elements(public.para_decidir() -> 'grupos') g
                    where g ->> 'tipo' = p_tipo), 0) into v;
  perform pg_temp.sair();
  return v;
end $$;
create function pg_temp.grupo(p_tipo text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar('admin');
  select g into v from jsonb_array_elements(public.para_decidir() -> 'grupos') g where g ->> 'tipo' = p_tipo;
  perform pg_temp.sair();
  return v;
end $$;

-- O que já existe no banco de prévia entra na conta: o teste mede o que muda.
create temp table antes as
select t, pg_temp.n(t) as n
  from unnest(array['pergunta_ia', 'visita', 'etapa', 'regua', 'notas']) t;
create function pg_temp.mais(p_tipo text) returns int language sql as $$
  select pg_temp.n(p_tipo) - (select n from antes where t = p_tipo)
$$;

-- Um cliente: ficha, conversa e negócio em Respondeu.
insert into public.organizations (id, kind, name, phone_e164, source_id)
values ('b0000000-0000-4000-8000-000000025301', 'produtor', 'Ana Prado', '+5584900253001',
        (select id from public.sources where slug = 'captura_campo'));
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
values ('c0000000-0000-4000-8000-000000025301', 'whatsapp', '+5584999925300', '+5584900253001',
        'b0000000-0000-4000-8000-000000025301', 'Ana Prado');
set local session_replication_role = replica;
insert into public.deals (id, organization_id, pipeline_id, stage_id, status)
select 'd0000000-0000-4000-8000-000000025301', 'b0000000-0000-4000-8000-000000025301', p.id, s.id, 'open'
  from public.pipelines p join public.stages s on s.pipeline_id = p.id and s.slug = 'respondeu'
 where p.slug = 'produtor';

-- Uma de cada fila.
insert into public.ia_decisoes (id, conversation_id, tipo, pergunta, situacao, criado_em)
values ('e0000000-0000-4000-8000-000000025301', 'c0000000-0000-4000-8000-000000025301', 'pergunta',
        'Aceita permuta?', 'aberta', now() - interval '2 hours');
insert into public.ia_decisoes (conversation_id, tipo, pergunta, situacao)
values ('c0000000-0000-4000-8000-000000025301', 'pergunta', 'Já respondida', 'respondida');
insert into public.visita_pedidos (conversation_id, situacao) values ('c0000000-0000-4000-8000-000000025301', 'pendente');
insert into public.visita_pedidos (conversation_id, situacao) values ('c0000000-0000-4000-8000-000000025301', 'recusada');
insert into public.funil_sugestoes (deal_id, conversation_id, de_etapa, para_etapa, motivo, texto, fato_em, quando, situacao)
select 'd0000000-0000-4000-8000-000000025301', 'c0000000-0000-4000-8000-000000025301',
       (select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = 'produtor' and s.slug = 'respondeu'),
       (select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = 'produtor' and s.slug = 'nutricao'),
       'parou_de_escrever', 'Parou de escrever', now(), now(), 'aberta';
-- Só uma régua aberta por vez (índice único): se o banco de prévia já tem uma, ela serve.
insert into public.funil_regua_sugestoes (de, para, quentes, certos, situacao)
select 6, 7, 5, 1, 'aberta' where not exists (select 1 from public.funil_regua_sugestoes where situacao = 'aberta');
insert into public.ia_notas_sugeridas (decisao_id, origem, pergunta, resposta, escopo_sugerido, texto_geral, situacao)
values ('e0000000-0000-4000-8000-000000025301', 'resposta', 'Aceita permuta?', 'Não aceitamos permuta.', 'geral',
        'A Imova não aceita permuta nos imóveis.', 'sugerida');
set local session_replication_role = origin;

-- ---------------------------------------------------------------------
-- 1. Quem vê
-- ---------------------------------------------------------------------
select is(public.para_decidir() ->> 'total', '0', 'sem login: nada');
select pg_temp.entrar('embaixador');
select is(public.para_decidir() ->> 'total', '0', 'embaixador não decide: nada');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 2. Cada fila no seu grupo
-- ---------------------------------------------------------------------
select is(pg_temp.mais('pergunta_ia'), 1, 'a pergunta aberta da IA entra; a respondida, não');
select is(pg_temp.mais('visita'), 1, 'o pedido de visita pendente entra; o recusado, não');
select is(pg_temp.mais('etapa'), 1, 'a etapa sugerida pelo Funil entra');
select is(pg_temp.n('regua'), 1, 'o ajuste da régua entra (uma aberta por vez)');
select is(pg_temp.mais('notas'), 1, 'a nota sugerida para o caderno entra');
select ok(pg_temp.grupo('pergunta_ia') -> 'nomes' ? 'Ana', 'com o primeiro nome do cliente');
select ok(jsonb_array_length(pg_temp.grupo('etapa') -> 'nomes') <= 3, 'no máximo 3 nomes por grupo');
select ok((pg_temp.grupo('regua') ->> 'link') = '/agentes/temperatura'
          and (pg_temp.grupo('notas') ->> 'link') = '/ia?aba=caderno',
          'cada grupo leva para onde se decide');

update public.visita_pedidos set situacao = 'aprovada'
 where conversation_id = 'c0000000-0000-4000-8000-000000025301' and situacao = 'pendente';
select is(pg_temp.mais('visita'), 0, 'decidido, sai da lista');

-- ---------------------------------------------------------------------
-- 3. Ordem e total
-- ---------------------------------------------------------------------
select pg_temp.entrar('admin');
select ok((select min(o) filter (where g ->> 'tipo' = 'pergunta_ia') < min(o) filter (where g ->> 'tipo' = 'etapa')
             from jsonb_array_elements(public.para_decidir() -> 'grupos') with ordinality x(g, o)),
          'a pergunta da IA vem antes da etapa sugerida');
select is((public.para_decidir() ->> 'total')::int,
          (select sum((g ->> 'n')::int)::int from jsonb_array_elements(public.para_decidir() -> 'grupos') g),
          'o total é a soma dos grupos');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 4. Privilégios
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.para_decidir()', 'execute'),
          'quem não entrou não chama');

select * from finish();
rollback;
