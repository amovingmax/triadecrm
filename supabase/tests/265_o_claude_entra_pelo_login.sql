-- =====================================================================
-- pgTAP — O Claude entra pelo login (migração 20261216120000), nas duas empresas
--
-- Prova: o resumo da conexão é o mesmo que a função `mcp` calcula; a tela de
-- autorização diz quem pode conectar (só admin e gestor) e que permissões dar
-- (sem webhooks; "ler o sistema" só para admin); autorizar grava a conexão
-- em nome de quem está logado, recusa SDR, permissão a mais e aplicativo
-- torto, e renova sem duplicar; a API atende a conexão pelo resumo, com os
-- escopos escolhidos; Integrações mostra a conexão como login; Revogar barra
-- a conexão e desfaz o consentimento e as sessões no Supabase Auth; autorizar
-- de novo reabre; anon não chama nada disso.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(30);

insert into public.allowed_users (email, role, note) values
  ('g265@teste.local', 'gestor', 'pgTAP 265'),
  ('s265@teste.local', 'sdr', 'pgTAP 265'),
  ('a265@teste.local', 'admin', 'pgTAP 265');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026501'::uuid, 'g265@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000026502'::uuid, 's265@teste.local', '{"full_name":"Sol SDR"}'),
  ('a0000000-0000-4000-8000-000000026503'::uuid, 'a265@teste.local', '{"full_name":"Ada Admin"}');

create function pg_temp.g() returns uuid language sql as $$ select 'a0000000-0000-4000-8000-000000026501'::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select 'a0000000-0000-4000-8000-000000026502'::uuid $$;
create function pg_temp.a() returns uuid language sql as $$ select 'a0000000-0000-4000-8000-000000026503'::uuid $$;
-- O aplicativo que o Supabase Auth registrou para o Claude (DCR).
create function pg_temp.c() returns uuid language sql as $$ select 'c0000000-0000-4000-8000-000000026599'::uuid $$;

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

create temp table t265 (chave text primary key, v jsonb);
grant all on t265 to authenticated;
create function pg_temp.v(p text) returns jsonb language sql stable as $$ select v from t265 where chave = p $$;
create function pg_temp.guardar(p text, x jsonb) returns jsonb language sql as
  $$ insert into t265 values (p, x) on conflict (chave) do update set v = excluded.v returning v $$;

-- Uma chamada à API como a função `mcp` faz depois de conferir o token.
create function pg_temp.api(p_uid uuid, p_cliente text, p_caminho text) returns jsonb language sql as
  $$ select public.api_atender(app.mcp_resumo_da_conexao(p_uid, p_cliente), 'GET', p_caminho,
                               '{}'::jsonb, null, null) $$;

-- --- o resumo -----------------------------------------------------------
select is(app.mcp_resumo_da_conexao('00000000-0000-4000-8000-000000000001'::uuid, 'cliente-de-teste'),
          encode(extensions.digest('oauth:00000000-0000-4000-8000-000000000001:cliente-de-teste', 'sha256'), 'hex'),
          'o resumo da conexão é o SHA-256 de oauth:<usuário>:<cliente> (o mesmo da função mcp)');

-- --- quem chama o quê -----------------------------------------------------
select ok(not has_function_privilege('anon', 'public.mcp_conexao_opcoes()', 'execute'),
          'anon não lê a tela de autorização');
select ok(not has_function_privilege('anon', 'public.mcp_conexao_autorizar(text, text, text[])', 'execute'),
          'anon não autoriza');
select ok(not has_function_privilege('authenticated', 'app.mcp_resumo_da_conexao(uuid, text)', 'execute'),
          'ninguém logado calcula o resumo de uma conexão');

-- --- a tela de autorização ------------------------------------------------
select pg_temp.entrar(pg_temp.g(), 'gestor');
select pg_temp.guardar('op_g', public.mcp_conexao_opcoes());
select pg_temp.sair();
select is((pg_temp.v('op_g') ->> 'pode_conectar')::boolean, true, 'gestor pode conectar');
select is((select array_agg(e ->> 'id' order by e ->> 'id') from jsonb_array_elements(pg_temp.v('op_g') -> 'escopos') e),
          array['conversas:ler', 'fichas:escrever', 'fichas:ler', 'funil:escrever', 'funil:ler', 'mensagens:enviar'],
          'gestor escolhe entre seis permissões (sem webhooks e sem ler o sistema)');
select ok((pg_temp.v('op_g') -> 'escopos' -> 0) ? 'descricao' or (pg_temp.v('op_g') -> 'escopos' -> 0) ? 'nome',
          'cada permissão vem com o texto da tela');

select pg_temp.entrar(pg_temp.a(), 'admin');
select pg_temp.guardar('op_a', public.mcp_conexao_opcoes());
select pg_temp.sair();
select ok(pg_temp.v('op_a') -> 'escopos' @> '[{"id": "sistema:ler"}]'::jsonb, 'admin pode dar "ler o sistema"');

select pg_temp.entrar(pg_temp.s(), 'sdr');
select pg_temp.guardar('op_s', public.mcp_conexao_opcoes());
select pg_temp.guardar('aut_s', public.mcp_conexao_autorizar(pg_temp.c()::text, 'Claude', array['fichas:ler']));
select pg_temp.sair();
select is((pg_temp.v('op_s') ->> 'pode_conectar')::boolean, false, 'SDR não pode conectar');
select is(pg_temp.v('aut_s') ->> 'motivo', 'so_admin_e_gestor', 'SDR que tenta autorizar é recusado');

-- --- autorizar ------------------------------------------------------------
select pg_temp.entrar(pg_temp.g(), 'gestor');
select pg_temp.guardar('aut_web', public.mcp_conexao_autorizar(pg_temp.c()::text, 'Claude', array['webhooks']));
select pg_temp.guardar('aut_sis', public.mcp_conexao_autorizar(pg_temp.c()::text, 'Claude', array['sistema:ler']));
select pg_temp.guardar('aut_vazio', public.mcp_conexao_autorizar(pg_temp.c()::text, 'Claude', array[]::text[]));
select pg_temp.guardar('aut_torto', public.mcp_conexao_autorizar('../outro', 'Claude', array['fichas:ler']));
select pg_temp.guardar('aut_1', public.mcp_conexao_autorizar(pg_temp.c()::text, 'Claude',
                                                            array['fichas:ler', 'conversas:ler', 'fichas:ler']));
select pg_temp.sair();
select is(pg_temp.v('aut_web') ->> 'motivo', 'escopos_invalidos', 'webhooks não se dá pelo login');
select is(pg_temp.v('aut_sis') ->> 'motivo', 'escopos_invalidos', 'gestor não dá "ler o sistema"');
select is(pg_temp.v('aut_vazio') ->> 'motivo', 'escopos_invalidos', 'sem nenhuma permissão não conecta');
select is(pg_temp.v('aut_torto') ->> 'motivo', 'cliente_invalido', 'aplicativo com id torto é recusado');
select is((pg_temp.v('aut_1') ->> 'ok')::boolean, true, 'gestor autoriza');

select results_eq(
  $$ select nome, prefixo, em_nome_de, criada_por, conexao_cliente, conexao_cliente_nome, escopos, revogada_em
       from app.api_chaves where id = (pg_temp.v('aut_1') ->> 'id')::uuid $$,
  $$ values ('Claude (login)', 'login', pg_temp.g(), pg_temp.g(), pg_temp.c()::text, 'Claude',
             array['conversas:ler', 'fichas:ler'], null::timestamptz) $$,
  'a conexão fica em nome de quem autorizou, sem permissão repetida');
select is((select resumo from app.api_chaves where id = (pg_temp.v('aut_1') ->> 'id')::uuid),
          app.mcp_resumo_da_conexao(pg_temp.g(), pg_temp.c()::text), 'com o resumo da conexão');
select ok(exists (select 1 from public.audit_log where table_name = 'api_chaves'
                    and row_id = pg_temp.v('aut_1') ->> 'id' and new_data ->> 'conexao' = 'oauth'),
          'a autorização fica na auditoria');

-- --- a API atende pela conexão ----------------------------------------------
select pg_temp.guardar('quem', pg_temp.api(pg_temp.g(), pg_temp.c()::text, 'v1'));
select is((pg_temp.v('quem') ->> 'status')::int, 200, 'a API reconhece a conexão');
select is(pg_temp.v('quem') -> 'dados' -> 'em_nome_de' ->> 'id', pg_temp.g()::text, 'em nome do gestor');
select is((pg_temp.api(pg_temp.a(), pg_temp.c()::text, 'v1') ->> 'status')::int, 401,
          'o mesmo aplicativo com outra pessoa não entra (cada pessoa autoriza a sua)');

-- Autorizar de novo, com menos: a mesma linha, só com o que sobrou.
select pg_temp.entrar(pg_temp.g(), 'gestor');
select pg_temp.guardar('aut_2', public.mcp_conexao_autorizar(pg_temp.c()::text, 'Claude', array['funil:ler']));
select pg_temp.sair();
select is(pg_temp.v('aut_2') ->> 'id', pg_temp.v('aut_1') ->> 'id', 'autorizar de novo renova a mesma conexão');
select is((select count(*) from app.api_chaves where conexao_cliente = pg_temp.c()::text)::int, 1, 'sem duplicar');
select is(pg_temp.api(pg_temp.g(), pg_temp.c()::text, 'v1/fichas') -> 'erro' ->> 'codigo', 'sem_escopo',
          'o que a pessoa desmarcou a API recusa');

-- --- Integrações e o Revogar ------------------------------------------------
insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_name,
                                client_type, token_endpoint_auth_method)
values (pg_temp.c(), 'dynamic', 'https://claude.ai/api/mcp/auth_callback', 'authorization_code,refresh_token',
        'Claude', 'public', 'none');
insert into auth.oauth_consents (id, user_id, client_id, scopes)
values (gen_random_uuid(), pg_temp.g(), pg_temp.c(), 'email profile');
insert into auth.sessions (id, user_id, created_at, oauth_client_id)
values ('d0000000-0000-4000-8000-000000026501', pg_temp.g(), now(), pg_temp.c());

select pg_temp.entrar(pg_temp.g(), 'gestor');
select pg_temp.guardar('integ', public.api_integracoes());
select pg_temp.guardar('rev', public.api_chave_revogar((pg_temp.v('aut_1') ->> 'id')::uuid));
select pg_temp.sair();
select ok(pg_temp.v('integ') -> 'chaves' @> jsonb_build_array(jsonb_build_object(
            'id', pg_temp.v('aut_1') ->> 'id', 'login', true, 'cliente_nome', 'Claude')),
          'Integrações mostra a conexão como login, com o nome do aplicativo');
select is((pg_temp.v('rev') ->> 'ok')::boolean, true, 'gestor revoga a conexão');
select is((pg_temp.api(pg_temp.g(), pg_temp.c()::text, 'v1') -> 'erro' ->> 'codigo'), 'chave_revogada',
          'a conexão revogada não entra mais');
select ok((select revoked_at is not null from auth.oauth_consents
            where user_id = pg_temp.g() and client_id = pg_temp.c()),
          'o consentimento no Supabase Auth é desfeito (a tela pergunta de novo)');
select ok(not exists (select 1 from auth.sessions where id = 'd0000000-0000-4000-8000-000000026501'),
          'e as sessões do aplicativo caem (token e refresh param na hora)');

-- Conectar de novo pela tela reabre a mesma conexão.
select pg_temp.entrar(pg_temp.g(), 'gestor');
select pg_temp.guardar('aut_3', public.mcp_conexao_autorizar(pg_temp.c()::text, 'Claude', array['fichas:ler']));
select pg_temp.sair();
select is((pg_temp.api(pg_temp.g(), pg_temp.c()::text, 'v1') ->> 'status')::int, 200,
          'autorizar de novo pela tela reabre a conexão');

select * from finish();
rollback;
