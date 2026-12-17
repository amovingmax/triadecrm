-- =====================================================================
-- pgTAP — A lista para a Meta (migração 20261217200000)
--
-- Pedido do dono em 17/12/2026 ("Faça isso!"): baixar os melhores leads (ou
-- todos os clientes) para subir como lista de clientes no Gerenciador de
-- Anúncios e criar o público semelhante. Este arquivo prova:
--
--   1. QUEM ENTRA: cliente do Funil e quem veio por anúncio; os melhores são
--      os quentes e quem está de Visita marcada a Negócio fechado;
--   2. QUEM NÃO ENTRA: 'fora' (proprietário), anúncio "de fora", número
--      suprimido, ficha "não contatar", ficha excluída, conversa bloqueada e a
--      conversa do treino; o mesmo número em duas conversas vira uma linha;
--   3. A TELA: a prévia só conta; a lista traz número e nome, e cada pedido fica
--      em pii_access_log; escolha inválida é recusada;
--   4. QUEM PODE: quem vê tudo; embaixador e sem login, não.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 273 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(22);

insert into public.allowed_users (email, role, note) values
  ('h273.g@teste.local', 'gestor', 'pgTAP 273'),
  ('h273.e@teste.local', 'embaixador', 'pgTAP 273');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000027301'::uuid, 'h273.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000027302'::uuid, 'h273.e@teste.local', '{"full_name":"Eva Embaixadora"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

create function pg_temp.entrar(p_uid uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

-- O banco local pode ter clientes e anúncios de demonstração: começa limpo (a
-- transação desfaz).
delete from public.funil_clientes;
delete from public.anuncio_da_meta_pessoas;

create function pg_temp.o(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-0000000273' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$
  select ('c0000000-0000-4000-8000-0000000273' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.tel(n int) returns text language sql immutable as $$
  select '+55849027300' || lpad(n::text, 2, '0') $$;
create function pg_temp.etapa(p_slug text) returns integer language sql stable as $$
  select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id
   where p.slug = 'produtor' and s.slug = p_slug $$;
create function pg_temp.na_lista(n int) returns boolean language sql stable as $$
  select exists (select 1 from app.lista_para_a_meta_pessoas() l where l.telefone = pg_temp.tel(n)) $$;
create function pg_temp.melhor(n int) returns boolean language sql stable as $$
  select l.melhor from app.lista_para_a_meta_pessoas() l where l.telefone = pg_temp.tel(n) $$;

--  1 quente · 2 frio · 3 frio com negócio em Visita marcada · 4 'fora' (proprietário)
--  5 só pelo anúncio da Imova · 6 pelo anúncio "de fora" · 7 suprimido · 8 não contatar
--  9 ficha excluída · 10 bloqueada · 11 conversa do treino
-- 12 frio, e 13 = o mesmo número do 12 numa conversa quente
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente 273-' || n, pg_temp.tel(n),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 12) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome, last_message_at)
select pg_temp.c(n), 'whatsapp'::app.channel, case when n = 13 then '+5584999927399' else '+5584999927300' end,
       pg_temp.tel(case when n = 13 then 12 else n end),
       pg_temp.o(case when n = 13 then 12 else n end), 'Perfil ' || n, now() - n * interval '1 minute'
  from generate_series(1, 13) n;
insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
select pg_temp.c(n),
       case when n in (1, 13) then 'quente' when n = 4 then 'fora' else 'frio' end, 0, now()
  from generate_series(1, 13) n
 where n not in (5, 6);

insert into public.deals (organization_id, pipeline_id, stage_id, next_action_at)
values (pg_temp.o(3), (select id from public.pipelines where slug = 'produtor'),
        pg_temp.etapa('demonstracao_marcada'), now() + interval '1 day');

insert into public.anuncios_da_meta (anuncio_id, da_imova, titulo, tipo, primeira_em, ultima_em) values
  ('9990273001', true,  'Lotes em Pipa', 'ad', now(), now()),
  ('9990273002', false, 'Outra marca',   'ad', now(), now());
insert into public.anuncio_da_meta_pessoas (anuncio_id, conversation_id, primeira_em, ultima_em) values
  ('9990273001', pg_temp.c(5), now(), now()),
  ('9990273002', pg_temp.c(6), now(), now());

insert into public.suppression_list (hash, kind, reason)
values (app.sha256_hex(app.normalize_phone_br(pg_temp.tel(7))), 'phone', 'pgTAP 273');
update public.organizations set do_not_contact = true where id = pg_temp.o(8);
update public.organizations set deleted_at = now() where id = pg_temp.o(9);
update public.conversations set bloqueada_em = now() where id = pg_temp.c(10);
insert into public.app_settings (key, value) values ('ia.atendente', jsonb_build_object('conversa_de_treino', pg_temp.c(11)))
on conflict (key) do update set value = public.app_settings.value || excluded.value;

-- =====================================================================
-- 1. Quem entra
-- =====================================================================
select ok(pg_temp.melhor(1), 'cliente quente: entra entre os melhores');
select is(pg_temp.melhor(2), false, 'cliente frio: entra, mas não é dos melhores');
select ok(pg_temp.melhor(3), 'negócio em Visita marcada: é dos melhores');
select is(pg_temp.melhor(5), false, 'quem veio só pelo anúncio da Imova entra');
select is((select nome from app.lista_para_a_meta_pessoas() where telefone = pg_temp.tel(1)), 'Cliente 273-1',
  'o nome é o da ficha');

-- =====================================================================
-- 2. Quem não entra
-- =====================================================================
select is(pg_temp.na_lista(4), false, '''fora'' (proprietário) não entra');
select is(pg_temp.na_lista(6), false, 'anúncio "de fora" não entra');
select is(pg_temp.na_lista(7), false, 'número suprimido não entra');
select is(pg_temp.na_lista(8), false, 'ficha "não contatar" não entra');
select is(pg_temp.na_lista(9), false, 'ficha excluída não entra');
select is(pg_temp.na_lista(10), false, 'conversa bloqueada não entra');
select is(pg_temp.na_lista(11), false, 'a conversa do treino não entra');
select is((select count(*)::int from app.lista_para_a_meta_pessoas() where telefone = pg_temp.tel(12)), 1,
  'o mesmo número em duas conversas vira uma linha');
select ok(pg_temp.melhor(12), 'e é dos melhores se uma das conversas for');

-- =====================================================================
-- 3 e 4. A tela e quem pode
-- =====================================================================
select pg_temp.entrar('a0000000-0000-4000-8000-000000027301'::uuid, 'gestor');
select is(public.lista_para_a_meta_previa(), '{"melhores": 3, "todos": 5}'::jsonb,
  'a prévia conta os melhores (1, 3, 12) e todos (1, 2, 3, 5, 12)');
select is(jsonb_array_length(public.lista_para_a_meta('melhores') -> 'pessoas'), 3, 'a lista dos melhores');
select is((public.lista_para_a_meta('todos') -> 'pessoas' -> 0), jsonb_build_object('telefone', pg_temp.tel(1), 'nome', 'Cliente 273-1'),
  'cada pessoa com o número inteiro e o nome');
select throws_ok($$select public.lista_para_a_meta('quentes')$$, '22023', 'Escolha "melhores" ou "todos"',
  'escolha inválida é recusada');
select pg_temp.sair();

select is((select count(*)::int from public.pii_access_log
            where actor_id = 'a0000000-0000-4000-8000-000000027301'::uuid and action = 'export_csv' and entity_type = 'lista_para_a_meta'), 2,
  'cada lista baixada fica registrada');
select is((select scope from public.pii_access_log
            where actor_id = 'a0000000-0000-4000-8000-000000027301'::uuid and action = 'export_csv' and entity_type = 'lista_para_a_meta'
            order by id limit 1), '{"destino": "meta", "quais": "melhores", "quantos": 3}'::jsonb,
  'com qual lista e quantas pessoas');

select pg_temp.entrar('a0000000-0000-4000-8000-000000027302'::uuid, 'embaixador');
select throws_ok($$select public.lista_para_a_meta('todos')$$, '42501', null, 'embaixador não baixa');
select pg_temp.sair();

set local role anon;
select throws_ok($$select public.lista_para_a_meta('todos')$$, '42501', null, 'sem login, nada');
reset role;

select * from finish();
rollback;
