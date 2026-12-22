-- =====================================================================
-- pgTAP — Uma temperatura só: a do Funil (migração 20261201180000, Imova)
--
-- Prova:
--   1. no funil Clientes, o negócio passa a ter a temperatura do Funil na
--      rodada dele (a cada minuto, sem gatilho), e a ficha acompanha; se ler o
--      Funil der erro, o negócio grava com a regra de sempre;
--   2. a atenção segue os prazos de antes (quente > 5 dias, morno > 7);
--   3. o que fica na regra de sempre: a marca da equipe, negócio fechado,
--      opt-out, pausado, sem conversa no Funil, proprietário ("fora") e o funil
--      de Captação de imóveis; em Nutrição, vale o Funil;
--   4. com duas conversas, a mais quente;
--   5. o recálculo diário não desfaz, e o "Reengajar" segue a temperatura nova;
--   6. o negócio só é tocado quando muda; só o banco roda as funções.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 222 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(35);

-- Alguém ativo: conversa sem dono é recusada (RF-CON-04), e num banco novo não há ninguém.
insert into public.allowed_users (email, role, note) values ('h222.g@teste.local', 'gestor', 'pgTAP 222');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022201'::uuid, 'h222.g@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.etapa(p_slug text, p_funil text default 'produtor') returns int language sql stable as
  $$ select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = p_funil and s.slug = p_slug $$;
create function pg_temp.funil(p_slug text) returns int language sql stable as
  $$ select id from public.pipelines where slug = p_slug $$;
create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002220' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002220' || lpad(n::text, 2, '0'))::uuid $$;

insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente ' || n, '+55849002220' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 20) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999922200', '+55849002220' || lpad(n::text, 2, '0'),
       pg_temp.o(n), 'Fulano ' || n
  from generate_series(1, 20) n;
-- A segunda conversa da ficha 12.
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
values (pg_temp.c(42), 'whatsapp'::app.channel, '+5584999922201', '+5584900222012', pg_temp.o(12), 'Fulano 12');

-- Um negócio por ficha, com a última atividade há N dias.
create function pg_temp.negocio(n int, p_etapa text, p_dias int default 0, p_funil text default 'produtor')
returns uuid language sql as $$
  insert into public.deals (organization_id, pipeline_id, stage_id, last_activity_at)
  values (pg_temp.o(n), pg_temp.funil(p_funil), pg_temp.etapa(p_etapa, p_funil), now() - make_interval(days => p_dias))
  returning id
$$;
create function pg_temp.temp(n int, p_funil text default 'produtor') returns text language sql stable as $$
  select d.temperature::text from public.deals d where d.organization_id = pg_temp.o(n) and d.pipeline_id = pg_temp.funil(p_funil)
$$;
create function pg_temp.atencao(n int) returns boolean language sql stable as $$
  select d.needs_attention from public.deals d where d.organization_id = pg_temp.o(n) and d.pipeline_id = pg_temp.funil('produtor')
$$;
create function pg_temp.ficha(n int) returns text language sql stable as
  $$ select o.temperature::text from public.organizations o where o.id = pg_temp.o(n) $$;
-- O Funil muda a temperatura e a rodada dele leva ao negócio (o passo da rodada).
create function pg_temp.so_no_funil(p_conv uuid, p_t text) returns void language sql as $$
  insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde)
  values (p_conv, p_t, 0, '{}', now())
  on conflict (conversation_id) do update set temperatura = excluded.temperatura, atualizada_em = now()
$$;
create function pg_temp.no_funil(p_conv uuid, p_t text) returns void language plpgsql as $$
begin
  perform pg_temp.so_no_funil(p_conv, p_t);
  perform app.funil_temperatura_nos_negocios();
end $$;

-- =====================================================================
-- 1. O Funil manda no funil Clientes, na hora
-- =====================================================================
select pg_temp.negocio(1, 'respondeu');
select is(pg_temp.temp(1), 'morno', 'sem o Funil, a regra de sempre: "Respondeu" é morno');
select pg_temp.no_funil(pg_temp.c(1), 'frio');
select is(pg_temp.temp(1), 'frio', 'o Funil chegou frio: na rodada, o negócio fica frio');
select is(pg_temp.ficha(1), 'frio', 'e a ficha acompanha');
select pg_temp.no_funil(pg_temp.c(1), 'quente');
select is(pg_temp.temp(1), 'quente', 'o Funil esquentou: na rodada, o negócio esquenta');
select is(pg_temp.ficha(1), 'quente', 'e a ficha também');

select pg_temp.no_funil(pg_temp.c(2), 'quente');
select pg_temp.negocio(2, 'respondeu');
select is(pg_temp.temp(2), 'quente', 'o negócio que nasce depois do Funil já nasce com a temperatura dele');



-- =====================================================================
-- 2. A atenção
-- =====================================================================
select pg_temp.negocio(3, 'respondeu', 10);
select pg_temp.no_funil(pg_temp.c(3), 'morno');
select ok(pg_temp.atencao(3), 'morno há 10 dias sem atividade: precisa de atenção');
select pg_temp.negocio(4, 'respondeu', 6);
select pg_temp.no_funil(pg_temp.c(4), 'quente');
select ok(pg_temp.atencao(4), 'quente há 6 dias: precisa de atenção');
select pg_temp.negocio(5, 'respondeu', 3);
select pg_temp.no_funil(pg_temp.c(5), 'quente');
select ok(not pg_temp.atencao(5), 'quente há 3 dias: ainda não');
select pg_temp.negocio(6, 'respondeu', 30);
select pg_temp.no_funil(pg_temp.c(6), 'frio');
select is(pg_temp.temp(6) || ' ' || pg_temp.atencao(6)::text, 'frio false', 'frio não pede atenção');
select is((select temperature::text from public.deals where organization_id = pg_temp.o(4)), 'quente',
  'quente continua quente com dias sem atividade: quem esfria é o Funil');

-- =====================================================================
-- 3. O que fica na regra de sempre
-- =====================================================================
select pg_temp.negocio(7, 'respondeu');
select pg_temp.no_funil(pg_temp.c(7), 'quente');
update public.organizations set temperature_override = 1, temperature_override_reason = 'pgTAP 222' where id = pg_temp.o(7);
select is(pg_temp.temp(7), 'frio', 'a marca da equipe (1 estrela) vence o Funil quente');
update public.organizations set temperature_override = null, temperature_override_reason = null where id = pg_temp.o(7);
select is(pg_temp.temp(7), 'quente', 'tirada a marca, volta a do Funil');

select pg_temp.negocio(8, 'ativado');
select pg_temp.no_funil(pg_temp.c(8), 'quente');
select is(pg_temp.temp(8), 'cliente', 'negócio fechado continua cliente');

select pg_temp.negocio(9, 'optout');
select pg_temp.no_funil(pg_temp.c(9), 'quente');
select is(pg_temp.temp(9), 'frio', 'opt-out continua frio');

select pg_temp.negocio(10, 'respondeu');
update public.deals set status = 'paused', paused_until = now() + interval '10 days' where organization_id = pg_temp.o(10);
select pg_temp.no_funil(pg_temp.c(10), 'quente');
select is(pg_temp.temp(10), 'frio', 'pausado continua frio');

select pg_temp.negocio(11, 'nutricao');
select is((select status::text from public.deals where organization_id = pg_temp.o(11)), 'nurturing', 'o negócio está em Nutrição');
select pg_temp.no_funil(pg_temp.c(11), 'quente');
select is(pg_temp.temp(11), 'quente', 'em Nutrição vale o Funil: o cliente que volta aparece');

select pg_temp.negocio(13, 'respondeu');
select pg_temp.no_funil(pg_temp.c(13), 'fora');
select is(pg_temp.temp(13), 'morno', 'proprietário ("fora"): a regra de sempre');

select pg_temp.negocio(14, 'respondeu', 0, 'fornecedor');
select pg_temp.no_funil(pg_temp.c(14), 'quente');
select is(pg_temp.temp(14, 'fornecedor'), 'morno', 'o funil de Captação de imóveis fica na regra de sempre');

select pg_temp.negocio(15, 'respondeu');
select is(pg_temp.temp(15), 'morno', 'cliente sem conversa no Funil: a regra de sempre');

-- Qualquer gravação do negócio (a equipe muda a próxima ação) passa pela mesma regra.
update public.deals set next_action = 'Ligar amanhã'
 where organization_id in (pg_temp.o(8), pg_temp.o(9), pg_temp.o(10), pg_temp.o(14));
select is(pg_temp.temp(8) || ' ' || pg_temp.temp(9) || ' ' || pg_temp.temp(10) || ' ' || pg_temp.temp(14, 'fornecedor'),
  'cliente frio frio morno',
  'regravados com o Funil quente, fechado, opt-out, pausado e Captação continuam na regra de sempre');

-- =====================================================================
-- 4. Duas conversas: a mais quente
-- =====================================================================
select pg_temp.negocio(12, 'respondeu');
select pg_temp.no_funil(pg_temp.c(12), 'frio');
select pg_temp.no_funil(pg_temp.c(42), 'morno');
select is(pg_temp.temp(12), 'morno', 'a ficha com duas conversas fica com a mais quente');
select is(app.funil_temperatura_da_ficha(pg_temp.o(12))::text, 'morno', 'e a função da ficha diz o mesmo');

-- =====================================================================
-- 5. O recálculo diário e o "Reengajar"
-- =====================================================================
-- O Reengajar nasce desligado desde 09/12/2026 (20261209250000); aqui ele liga, como no 32.
update public.app_settings set value = jsonb_set(value, '{reengajar}', 'true')
 where key = 'tarefas.automaticas';
select pg_temp.negocio(16, 'respondeu', 10);
select pg_temp.no_funil(pg_temp.c(16), 'frio');
-- Dentro do teste, `updated_at` é sempre o mesmo instante: quem diz se a linha foi
-- regravada é o `ctid`, que muda a cada gravação.
create temp table t222_antes as select ctid::text as linha from public.deals where organization_id = pg_temp.o(5);
select app.recompute_temperatures();
select is((select ctid::text from public.deals where organization_id = pg_temp.o(5)), (select linha from t222_antes),
  'o recálculo diário não regrava o negócio que já está com a temperatura do Funil');
select is(pg_temp.temp(1) || ' ' || pg_temp.temp(3) || ' ' || pg_temp.temp(16) || ' ' || pg_temp.temp(15),
  'quente morno frio morno', 'o recálculo diário não desfaz o Funil e mantém a regra de sempre onde ela vale');
select is((select count(*)::int from public.tasks t join public.deals d on d.id = t.deal_id
            where d.organization_id = pg_temp.o(3) and t.title like 'Reengajar%'), 1,
  'o morno do Funil há 10 dias ganha o "Reengajar"');
select is((select count(*)::int from public.tasks t join public.deals d on d.id = t.deal_id
            where d.organization_id = pg_temp.o(16) and t.title like 'Reengajar%'), 0,
  'o frio do Funil, que a regra de sempre deixaria morno, não ganha');

-- =====================================================================
-- 6. Só toca quando muda; só o banco roda
-- =====================================================================
create temp table t222 as select ctid::text as linha from public.deals where organization_id = pg_temp.o(1);
select pg_temp.no_funil(pg_temp.c(1), 'quente');
select is((select ctid::text from public.deals where organization_id = pg_temp.o(1)), (select linha from t222),
  'o Funil regravado com a mesma temperatura não regrava o negócio');
select is(app.funil_temperatura_nos_negocios(), 0, 'e a rodada sem mudança não regrava nada');
-- Por último, porque a rodada recalcula as temperaturas de mentira dos outros casos:
-- a rodada inteira do Funil leva a temperatura ao negócio.
select pg_temp.negocio(17, 'respondeu');
select pg_temp.so_no_funil(pg_temp.c(17), 'frio');
select is(pg_temp.temp(17), 'morno', 'sem a rodada, o negócio ainda não mudou (o Funil não tem gatilho)');
create temp table t222_rodada as select app.funil_rodar() as r;
select ok((select (r ->> 'negocios')::int >= 1 from t222_rodada) and pg_temp.temp(17) = 'frio',
  'a rodada do Funil leva a temperatura ao negócio e conta quantos mudaram');

-- O Funil com problema não segura o negócio: grava com a regra de sempre.
create or replace function app.funil_temperatura_da_ficha(p_organization_id uuid) returns app.temperature
language plpgsql as $$ begin raise exception 'o Funil quebrou (teste)'; end $$;
select lives_ok($$ select pg_temp.negocio(18, 'respondeu') $$, 'com o Funil quebrado, o negócio grava mesmo assim');
select is(pg_temp.temp(18), 'morno', 'e com a regra de sempre');
select ok(not has_function_privilege('service_role', 'app.temperatura_do_negocio(integer, uuid, text, timestamptz, smallint, app.deal_status)', 'execute')
          and not has_function_privilege('authenticated', 'app.funil_temperatura_nos_negocios()', 'execute')
          and not has_function_privilege('authenticated', 'app.funil_temperatura_da_ficha(uuid)', 'execute'),
  'só o banco roda as funções novas');

select * from finish();
rollback;
