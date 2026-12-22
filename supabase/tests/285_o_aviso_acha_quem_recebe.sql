-- =====================================================================
-- pgTAP — o aviso de quem espera acha quem recebe (migração 20261222170000, Imova)
--
-- Prova: quando o responsável da conversa não tem celular nem navegador, o aviso de
-- cliente esperando vai também para admin e gestor que têm; quando ele tem, fica só com
-- ele; quem silenciou a conversa continua sem aviso; a mensagem nova não muda.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 285 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(17);

insert into public.allowed_users (email, role, note) values
  ('a285.r@teste.local', 'admin', 'pgTAP 285'), ('a285.j@teste.local', 'admin', 'pgTAP 285'),
  ('a285.g@teste.local', 'gestor', 'pgTAP 285'), ('a285.s@teste.local', 'sdr', 'pgTAP 285');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028501'::uuid, 'a285.r@teste.local', '{"full_name":"Rui Responsável"}'),
  ('a0000000-0000-4000-8000-000000028502'::uuid, 'a285.j@teste.local', '{"full_name":"Jo Admin"}'),
  ('a0000000-0000-4000-8000-000000028503'::uuid, 'a285.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000028504'::uuid, 'a285.s@teste.local', '{"full_name":"Sam Sdr"}');
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-00000002850' || n)::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$
  select ('c2850000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Um navegador liberado, visto agora (ou há `p_ha`).
create function pg_temp.navegador(n int, p_ha interval default '0', p_silenciado boolean default false) returns void
language sql as $$
  insert into app.avisos_navegadores (pessoa_id, aparelho_id, permissao, silenciado, rotulo, visto_em)
  values (pg_temp.p(n), gen_random_uuid(), 'liberada', p_silenciado, 'pgTAP 285', now() - p_ha) $$;
-- Só as pessoas deste teste (o banco local pode ter outras).
create function pg_temp.destino(n int) returns text language sql stable as $$
  select coalesce(string_agg(right(d.pessoa::text, 1), '' order by d.pessoa), 'ninguém')
    from app.avisos_destino_de_quem_espera(pg_temp.c(n), true) as d (pessoa)
   where d.pessoa in (select pg_temp.p(g) from generate_series(1, 4) g) $$;

insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select ('b2850000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'produtor', 'Cliente ' || n, '+558490028500' || n,
       (select id from public.sources where slug = 'captura_campo'), pg_temp.p(1)
  from generate_series(1, 2) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, assignee_id)
select pg_temp.c(n), 'whatsapp', '+5584999928500', '+558490028500' || n,
       ('b2850000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'Cliente ' || n, pg_temp.p(1)
  from generate_series(1, 2) n;
set local session_replication_role = replica;
-- A equipe já respondeu a primeira vez: dali em diante o aviso é só do responsável.
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, sent_by, created_at)
select pg_temp.c(n), 'out', 'text', 'read', 'Oi! Sou da Imova', 'human', 'crm', pg_temp.p(1), now() - interval '2 days'
  from generate_series(1, 2) n;
set local session_replication_role = origin;

-- ---------- 1. quem tem por onde receber ----------
select ok(not app.avisos_alcanca(pg_temp.p(1)), 'sem celular nem navegador: não recebe');
select pg_temp.navegador(2);
select ok(app.avisos_alcanca(pg_temp.p(2)), 'navegador liberado e visto agora: recebe');
select pg_temp.navegador(3, interval '31 days');
select ok(not app.avisos_alcanca(pg_temp.p(3)), 'navegador que não aparece há 31 dias: não recebe');
select pg_temp.navegador(3, interval '1 hour', true);
select ok(not app.avisos_alcanca(pg_temp.p(3)), 'navegador silenciado: não recebe');
select pg_temp.navegador(4);
select ok(app.avisos_alcanca(pg_temp.p(4)), 'a regra vale para qualquer pessoa');

-- ---------- 2. o destino do aviso de quem espera ----------
select is(pg_temp.destino(1), '12', 'o responsável não recebe: vai também para o admin que recebe');
select is((select string_agg(right(d::text, 1), '') from app.avisos_destino_da_conversa(pg_temp.c(1), true) d), '1',
          'a regra do aviso de mensagem nova não muda: só o responsável');
select ok(position('2' in pg_temp.destino(1)) > 0 and position('4' in pg_temp.destino(1)) = 0,
          'o SDR não entra: a sobra vai para a gestão');
select pg_temp.navegador(3);
select is(pg_temp.destino(1), '123', 'todo admin e gestor que recebe entra');

insert into public.conversa_preferencias (profile_id, conversation_id, silenciada_ate)
values (pg_temp.p(3), pg_temp.c(1), now() + interval '1 day');
select is(pg_temp.destino(1), '12', 'o gestor que silenciou esta conversa fica de fora');
insert into public.conversa_preferencias (profile_id, conversation_id, silenciada_ate)
values (pg_temp.p(1), pg_temp.c(2), now() + interval '1 day');
select is(pg_temp.destino(2), 'ninguém', 'a conversa que o responsável silenciou continua em silêncio');

-- ---------- 3. o aviso de 15 minutos chega ----------
create or replace function app.esperas_de_resposta(p_agora timestamptz default now())
returns table (conversation_id uuid, organization_id uuid, assignee_id uuid, desde timestamptz, minutos numeric)
language sql stable set search_path = '' as $$
  select 'c2850000-0000-4000-8000-000000000001'::uuid, 'b2850000-0000-4000-8000-000000000001'::uuid,
         'a0000000-0000-4000-8000-000000028501'::uuid, date_trunc('second', p_agora) - interval '20 minutes', 20::numeric
$$;
select ok(app.avisos_push_varrer_espera(now()) >= 2, 'a varredura põe o aviso na fila');
select is((select string_agg(right(f.pessoa_id::text, 1), '' order by f.pessoa_id) from app.push_fila f
            where f.conversa_id = pg_temp.c(1) and f.tipo = 'espera'), '12',
          'o aviso de 15 min chega ao responsável e ao admin que tem aparelho');
select is(app.avisos_push_varrer_espera(now()), 0, 'e não repete na volta seguinte');
select ok(exists (select 1 from app.esperas_da_pessoa(pg_temp.p(2), now()) x where x.conversa_id = pg_temp.c(1) and x.degrau = 'espera'),
          'o computador do admin também mostra a espera');

-- ---------- 4. com aparelho, volta a ser só do responsável ----------
select pg_temp.navegador(1);
select is(pg_temp.destino(1), '1', 'o responsável liga o aviso no navegador: só ele recebe');
select ok(not exists (select 1 from app.esperas_da_pessoa(pg_temp.p(2), now()) x where x.conversa_id = pg_temp.c(1) and x.degrau = 'espera'),
          'e a espera sai do computador do admin');

select * from finish();
rollback;
