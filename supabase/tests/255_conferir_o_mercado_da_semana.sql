-- =====================================================================
-- pgTAP — Conferir o mercado da semana (migrações 20261210140000 e 20261210170000,
-- os consertos da revisão; Imova, 10/12/2026)
--
-- Prova:
--   1. a amostra da semana chega à tela só para a equipe, com os anúncios que
--      sustentam vantagens (estrato B) primeiro;
--   2. "Para decidir" tem o grupo `mercado` enquanto ninguém conferiu nada da
--      semana, e ele sai na primeira conferência, que deixa a amostra em dia;
--   3. o aviso no celular vai a admin e gestor, um por pessoa por dia, e não sai
--      depois da conferência; o tipo novo está no catálogo;
--   4. o nome do mês no texto não conta como texto novo;
--   5. ninguém chama o aviso de fora;
--   6. (consertos) a cobrança segue a próxima coleta: "não consegui" não conta, a
--      conferência de uma semana ainda vale na quinta seguinte e o aviso diz o prazo
--      e o dia da coleta; o SDR vê a amostra e o grupo; o aviso sai também no fim de
--      semana.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(25);

insert into public.allowed_users (email, role, note) values
  ('h255.g@teste.local', 'gestor', 'pgTAP 255'),
  ('h255.l@teste.local', 'leitura', 'pgTAP 255'),
  ('h255.s@teste.local', 'sdr', 'pgTAP 255');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025501'::uuid, 'h255.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000025502'::uuid, 'h255.l@teste.local', '{"full_name":"Leo Leitura"}'),
  ('a0000000-0000-4000-8000-000000025503'::uuid, 'h255.s@teste.local', '{"full_name":"Sara SDR"}');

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

-- Só a amostra deste teste: a desta semana, com 3 anúncios (um que sustenta vantagem).
-- A conferência não se apaga (gatilho): no banco com amostra recente, o teste tira as
-- de perto com os gatilhos desligados, só dentro da transação.
set local session_replication_role = replica;
delete from public.mercado_conferencias where semana >= app.mercado_semana() - 14;
set local session_replication_role = origin;
-- Uma hora conhecida: a quinta desta semana às 10h e o sábado às 8h, em Natal.
create function pg_temp.dia(p_mais int, p_hora int) returns timestamptz language sql as $$
  select (app.mercado_semana() + p_mais)::timestamp at time zone 'America/Fortaleza' + make_interval(hours => p_hora)
$$;
-- O dia do fim de semana para o aviso: sábado, ou domingo se o teste roda no sábado
-- (o aviso de hoje já saiu, e é um por pessoa por dia).
create function pg_temp.fds() returns int language sql as $$
  select case when app.mercado_hoje() = app.mercado_semana() + 5 then 6 else 5 end
$$;
insert into public.mercado_conferencias
  (semana, hash_rodada, estrato, ordem, item_tipo, item_ref, fonte, link, resumo, vence_em)
select app.mercado_semana(), md5('pgtap255'), x.estrato, x.ordem, 'anuncio', 'pgtap255-' || x.ordem,
       (select f.id from public.mercado_fontes f order by f.id limit 1),
       'https://exemplo.com/anuncio/' || x.ordem,
       jsonb_build_object('tipo', 'terreno', 'bairro', 'Pipa', 'area', 600, 'preco', 300000),
       app.mercado_semana() + 7
  from (values ('A', 1), ('B', 2), ('A', 3)) x (estrato, ordem);
-- Uma amostra antiga, vencida e sem conferência (como em produção): sem ela, a folga do
-- começo (antes da primeira conferência) deixaria a amostra "em dia".
insert into public.mercado_conferencias
  (semana, hash_rodada, estrato, ordem, item_tipo, item_ref, fonte, link, resumo, vence_em)
select app.mercado_semana() - 21, md5('pgtap255-velha'), 'A', 1, 'anuncio', 'pgtap255-velha',
       (select f.id from public.mercado_fontes f order by f.id limit 1),
       'https://exemplo.com/anuncio/velho', '{}'::jsonb, app.mercado_semana() - 14;

-- 1. A amostra na tela
select pg_temp.entrar('a0000000-0000-4000-8000-000000025502'::uuid, 'leitura');
select is(public.mercado_amostra_da_semana(), null, 'quem não é da equipe não vê a amostra');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000025501'::uuid, 'gestor');
select is((public.mercado_amostra_da_semana() ->> 'semana')::date, app.mercado_semana(), 'a amostra é a desta semana');
select is(public.mercado_amostra_da_semana() -> 'itens' -> 0 ->> 'estrato', 'B',
          'o anúncio que sustenta vantagem vem primeiro');
select is(jsonb_array_length(public.mercado_amostra_da_semana() -> 'itens'), 3, 'com os 3 itens');
select is(public.mercado_amostra_da_semana() ->> 'em_dia', 'false', 'sem conferência, não está em dia');

-- 2. Para decidir
select ok(public.para_decidir() -> 'grupos' @> '[{"tipo":"mercado","link":"/anuncios/mercado-da-semana"}]'::jsonb,
          '"Para decidir" pede para conferir o mercado da semana');
select pg_temp.sair();

-- 3. O aviso, antes da conferência
select ok(app.mercado_conferir_avisar(now()) >= 1, 'o aviso vai para admin e gestor');
select ok(exists (select 1 from app.push_fila f
                   where f.tipo = 'mercado' and f.pessoa_id = 'a0000000-0000-4000-8000-000000025501'::uuid
                     and f.caminho = '/anuncios/mercado-da-semana'),
          'o gestor recebe o aviso que abre a tela');
select is(app.mercado_conferir_avisar(now()), 0, 'um aviso por pessoa por dia');

-- 6. A conta da próxima coleta, antes da conferência
select is(app.mercado_conferencia_pendente(pg_temp.dia(3, 10)),
          jsonb_build_object('pendente', true, 'proxima_coleta', app.mercado_semana() + 7,
                             'prazo', app.mercado_semana() + 6, 'semana', app.mercado_semana(), 'itens', 3),
          'na quinta, falta conferir até domingo para a coleta de segunda');
select ok(app.mercado_conferir_avisar(pg_temp.dia(pg_temp.fds(), 8)) >= 1, 'o aviso sai também no fim de semana');
select ok((select f.corpo from app.push_fila f
            where f.tipo = 'mercado' and f.pessoa_id = 'a0000000-0000-4000-8000-000000025501'::uuid
              and f.chave like 'mercado:' || to_char(app.mercado_semana() + pg_temp.fds(), 'YYYYMMDD') || ':%')
          like '%até domingo, ' || to_char(app.mercado_semana() + 6, 'DD/MM') || '. Sem isso, %na coleta de segunda.',
          'o aviso diz o prazo com o dia da semana e o dia da coleta');
select ok(char_length((select max(f.corpo) from app.push_fila f where f.tipo = 'mercado')) <= 240,
          'o aviso cabe no celular');

-- O SDR vê a amostra e o grupo
select pg_temp.entrar('a0000000-0000-4000-8000-000000025503'::uuid, 'sdr');
select is(jsonb_array_length(public.mercado_amostra_da_semana() -> 'itens'), 3, 'o SDR vê a amostra');
select ok(public.para_decidir() -> 'grupos' @> '[{"tipo":"mercado"}]'::jsonb, 'e o grupo no "Para decidir"');
-- "Não consegui" não conta como conferência
select is(public.mercado_conferir((select id from public.mercado_conferencias where item_ref = 'pgtap255-1'), 'nao_consegui') ->> 'ok',
          'true', 'o SDR diz que não conseguiu abrir um anúncio');
select ok((public.mercado_amostra_da_semana() ->> 'pendente')::boolean, '"não consegui" não conta: continua faltando');
select pg_temp.sair();

-- A conferência
select pg_temp.entrar('a0000000-0000-4000-8000-000000025501'::uuid, 'gestor');
select is(public.mercado_conferir((select id from public.mercado_conferencias where item_ref = 'pgtap255-2'), 'confere') ->> 'ok',
          'true', 'o gestor confere um anúncio');
select ok(not (public.para_decidir() -> 'grupos' @> '[{"tipo":"mercado"}]'::jsonb),
          'depois de uma conferência, o grupo sai do "Para decidir"');
select pg_temp.sair();
select ok(app.mercado_amostra_em_dia(), 'e a amostra fica em dia: as aprovadas se renovam');
select is(app.mercado_conferir_avisar(now() + interval '1 day'), 0, 'com a semana conferida, não há aviso');
select ok(not (app.mercado_conferencia_pendente(pg_temp.dia(7, 8)) ->> 'pendente')::boolean,
          'na segunda seguinte não cobra: a conferência desta semana ainda vale na coleta de quinta');
select ok((app.mercado_conferencia_pendente(pg_temp.dia(10, 8)) ->> 'pendente')::boolean,
          'na quinta seguinte cobra de novo, para a coleta da outra segunda');

-- 4 e 5
select ok(app.mercado_texto_molde('Dos 32 terrenos acompanhados em dezembro, 31 pedem mais')
            = app.mercado_texto_molde('Dos 30 terrenos acompanhados em novembro, 29 pedem mais')
          and exists (select 1 from app.avisos_catalogo() where tipo = 'mercado')
          and not has_function_privilege('authenticated', 'app.mercado_conferir_avisar(timestamptz)', 'execute'),
          'o mês não conta como texto novo, o tipo está no catálogo e ninguém chama o aviso de fora');
select ok(not exists (select 1 from pg_namespace where nspname = 'cron')
          or (select j.schedule from cron.job j where j.jobname = 'mercado_conferir_aviso') = '0 11 * * 0,1,4,6',
          'o aviso das 8h sai na segunda, na quinta, no sábado e no domingo');

select * from finish();
rollback;
