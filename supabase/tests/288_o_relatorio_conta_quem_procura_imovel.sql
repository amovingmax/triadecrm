-- =====================================================================
-- pgTAP — os relatórios contam quem procura imóvel (migração 20261222200000, Imova)
--
-- Prova: o bairro em texto livre vira o lugar ("Região de Pipa (vizinhança...)" é Pipa) e
-- a procura casa com a oferta; inquilino, colaborador e proprietário saem das contas de
-- lead; o Parceiro que já comprou pela Imova continua contando.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 288 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(27);

create function pg_temp.lugares(p text) returns text language sql stable as $$
  select coalesce(string_agg(l.lugar, ' + ' order by l.lugar), 'nenhum') from app.imova_lugares_do_texto(p) l $$;

-- ---------- 1. o lugar no texto livre ----------
select is(pg_temp.lugares(x.texto), x.lugar, x.texto) from (values
  ('Pipa', 'Pipa'),
  ('Região de Pipa (vizinhança do Parque Estadual Mata da Pipa)', 'Pipa'),
  ('Pipa (citado como Pioa), Rua do Cordeiro', 'Pipa'),
  ('Cliente afirma morar na mesma área dos lotes (região de Pipa/Cordeiro)', 'Pipa'),
  ('Praia de Tabatinga, Nísia Floresta', 'Tabatinga'),
  ('Lagoa Nova ou Ponta Negra', 'Lagoa Nova + Ponta Negra'),
  ('Cidade Jardim, região da Etelvino Cunha', 'Cidade Jardim'),
  ('Nova Parnamirim', 'Nova Parnamirim'),
  ('Ribeira (perto do porto, no centro)', 'Ribeira')) x (texto, lugar);
select is(pg_temp.lugares(null), 'nenhum', 'sem texto, nenhum lugar');
select is(pg_temp.lugares('  '), 'nenhum', 'texto em branco, nenhum lugar');
select is((select count(distinct l.chave)::int from unnest(array['Pipa', 'região de PIPA', 'pipa/cordeiro']) t
            cross join lateral app.imova_lugares_do_texto(t) l), 1, 'as três formas de escrever Pipa são a mesma linha');

-- ---------- o cenário ----------
insert into public.allowed_users (email, role, note) values ('a288@teste.local', 'admin', 'pgTAP 288');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028801'::uuid, 'a288@teste.local', '{"full_name":"Ana Admin"}');
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('b2880000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('c2880000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.visao() returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000028801', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'admin'))::text, true);
  execute 'set local role authenticated';
  v := public.relatorio_imova_visao_geral((now() at time zone 'America/Fortaleza')::date - 7, (now() at time zone 'America/Fortaleza')::date);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function pg_temp.quentes() returns uuid[] language plpgsql as $$
declare v uuid[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000028801', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'admin'))::text, true);
  execute 'set local role authenticated';
  select array_agg(q.conversation_id) into v from public.relatorio_imova_quentes(200) q;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create temp table antes288 as select pg_temp.visao() as r;

-- 1 cliente · 2 inquilino · 3 colaborador que comprou pela Imova · 4 cliente
insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select pg_temp.o(n), 'produtor', 'pgTAP288 ' || n, '+558490028800' || n,
       (select id from public.sources where slug = 'captura_campo'), 'a0000000-0000-4000-8000-000000028801'::uuid
  from generate_series(1, 4) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+5584999928800', '+558490028800' || n, pg_temp.o(n), 'Pessoa ' || n,
       'a0000000-0000-4000-8000-000000028801'::uuid from generate_series(1, 4) n;
set local session_replication_role = replica;
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
select pg_temp.c(n), 'in', 'text', 'received', 'Quero um terreno', 'system', 'crm', now() - interval '1 hour' from generate_series(1, 4) n;
update public.conversations set last_inbound_at = now() - interval '1 hour', last_message_at = now() - interval '1 hour',
       created_at = now() - interval '1 hour'
 where id in (select pg_temp.c(n) from generate_series(1, 4) n);
insert into public.consultoria (organization_id, tipo) values (pg_temp.o(2), 'inquilino'), (pg_temp.o(3), 'colaborador');
insert into public.deals (organization_id, pipeline_id, stage_id, status, entered_stage_at)
select pg_temp.o(3), s.pipeline_id, s.id, 'won', now() - interval '60 days'
  from public.stages s join public.pipelines p on p.id = s.pipeline_id
 where p.kind = 'fornecedor' and s.is_won and s.retired_at is null limit 1;
insert into public.ficha_da_conversa (conversation_id, dados_extraidos)
select pg_temp.c(n), jsonb_build_object('bairros', jsonb_build_object('valor',
         (array['Pipa', 'Pipa', 'Capim Macio', 'Região de Pipa (perto da mata)'])[n]))
  from generate_series(1, 4) n
on conflict (conversation_id) do update set dados_extraidos = excluded.dados_extraidos;
set local session_replication_role = origin;
create temp table depois288 as select pg_temp.visao() as r;

-- ---------- 2. quem conta como lead ----------
select ok(app.so_parceiro(pg_temp.o(2)), 'o inquilino é só Parceiro');
select ok(not app.so_parceiro(pg_temp.o(3)), 'o colaborador que comprou não');
select ok(not app.so_parceiro(pg_temp.o(1)) and not app.so_parceiro(null), 'nem o cliente, nem a conversa sem ficha');
create temp table leads288 as select conversation_id from app.imova_leads_agora();
select ok(exists (select 1 from leads288 where conversation_id = pg_temp.c(1)), 'o cliente está nos leads de agora');
select ok(not exists (select 1 from leads288 where conversation_id = pg_temp.c(2)), 'o inquilino, não');
select ok(exists (select 1 from app.imova_primeiras_respostas(now() - interval '1 day', now()) p where p.conversation_id = pg_temp.c(3)),
          'o colaborador que comprou pela Imova continua na conta do período');
select ok(not (pg_temp.c(2) = any (coalesce(pg_temp.quentes(), '{}'))), 'o inquilino não aparece nos quentes');
select ok(not exists (select 1 from app.imova_primeiras_respostas(now() - interval '1 day', now()) p where p.conversation_id = pg_temp.c(2)),
          'nem na conta do tempo de primeira resposta');
select ok(exists (select 1 from app.imova_primeiras_respostas(now() - interval '1 day', now()) p where p.conversation_id = pg_temp.c(1)),
          'o cliente está nela');
select is((select sum(f.leads)::int from app.imova_funil_periodo(now() - interval '2 hours', now()) f where f.posicao = 1),
          (select count(*)::int from public.conversations c left join public.organizations o on o.id = c.organization_id
            where c.id in (pg_temp.c(1), pg_temp.c(3), pg_temp.c(4))),
          'o funil do período conta três dos quatro');

-- ---------- 3. a procura por bairro ----------
create function pg_temp.pede(p_bairro text, p_quando text) returns int language sql stable as $$
  select coalesce((select (x ->> 'procurando')::int
                     from (select r from depois288 where p_quando = 'depois' union all select r from antes288 where p_quando = 'antes') t,
                          jsonb_array_elements(t.r -> 'procura_e_oferta') x where x ->> 'bairro' = p_bairro), 0) $$;
select is(pg_temp.pede('Pipa', 'depois') - pg_temp.pede('Pipa', 'antes'), 2,
          'os dois clientes de Pipa ficam na mesma linha, e o inquilino não conta');
select is(pg_temp.pede('Região de Pipa (perto da mata)', 'depois'), 0, 'não sobra linha com o texto comprido');
select is((select (d.r -> 'procura' ->> 'clientes')::int - (a.r -> 'procura' ->> 'clientes')::int from depois288 d, antes288 a), 3,
          'três clientes com ficha lida, não quatro');

-- ---------- 4. o formato do relatório ----------
select ok((select r ? 'procura_e_oferta' and r ? 'procura' and r ? 'anuncios' from depois288), 'o formato do relatório não mudou');
select is((select array_agg(k order by k) from depois288, jsonb_object_keys(r) k), (select array_agg(k order by k) from antes288, jsonb_object_keys(r) k),
          'nem as chaves de cima');

select * from finish();
rollback;
