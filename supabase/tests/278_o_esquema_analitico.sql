-- =====================================================================
-- pgTAP — O esquema analítico (migrações 20261218150000 e 20261218170000)
--
-- Prova que o laboratório de dados lê só o que deve: o papel
-- analitica_leitura lê as views de `analitica` e nada de `public`; não
-- escreve; anon e authenticated não enxergam o esquema; e nenhuma coluna
-- das views carrega telefone, nome de pessoa, texto de mensagem ou endereço.
-- =====================================================================
begin;
select plan(19);

select has_schema('analitica', 'o esquema analitica existe');
select has_role('analitica_leitura', 'o papel analitica_leitura existe');

select ok(not r.rolsuper and not r.rolbypassrls and not r.rolcreaterole and not r.rolcreatedb,
          'o papel não tem nenhum poder de administração')
  from pg_roles r where r.rolname = 'analitica_leitura';

select ok((select r.rolconnlimit from pg_roles r where r.rolname = 'analitica_leitura') = 3,
          'no máximo 3 conexões');

select ok(exists (select 1 from pg_db_role_setting s
                  where s.setrole = 'analitica_leitura'::regrole and s.setdatabase = 0
                    and 'default_transaction_read_only=on' = any (s.setconfig)),
          'toda sessão do papel nasce só de leitura');

select is((select count(*)::int from pg_class c
            where c.relnamespace = 'analitica'::regnamespace and c.relkind <> 'v'),
          0, 'o esquema só tem views (nenhuma tabela, nenhum dado guardado)');

select is((select count(*)::int from pg_class c
            where c.relnamespace = 'analitica'::regnamespace and c.relkind = 'v'
              and not has_table_privilege('analitica_leitura', c.oid, 'select')),
          0, 'o papel lê todas as views');

select is((select count(*)::int from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
              and has_table_privilege('analitica_leitura', c.oid, 'select')),
          0, 'o papel não lê nada de public');

select ok(not has_schema_privilege('analitica_leitura', 'app', 'usage'),
          'o papel não entra no esquema app (só na porta analitica.conversas_de_teste)');

select ok(not has_schema_privilege('anon', 'analitica', 'usage')
          and not has_schema_privilege('authenticated', 'analitica', 'usage'),
          'anon e authenticated não entram no esquema');

select is((select count(*)::int from pg_class c
            where c.relnamespace = 'analitica'::regnamespace
              and (has_table_privilege('anon', c.oid, 'select')
                   or has_table_privilege('authenticated', c.oid, 'select'))),
          0, 'anon e authenticated não leem nenhuma view');

-- Nenhuma coluna com dado pessoal direto ou texto livre.
select is((select coalesce(string_agg(table_name || '.' || column_name, ', '), '')
             from information_schema.columns
            where table_schema = 'analitica'
              and (column_name ~ '(phone|telefone|e164|email|instagram|body|corpo|transcri|endereco|logradouro|complemento|cep|proprietario|summary|resumo|descricao|observacao|evidencia|como_disse|resposta_do_cliente|bruto|url|link|lat|lng|latitude|longitude|geog|foto)'
                   or column_name in ('full_name', 'first_name', 'peer_nome', 'titulo', 'local', 'motivo', 'notes', 'conteudo', 'media_path', 'media_nome'))),
          '', 'nenhuma coluna com telefone, nome, texto, endereço ou link');

-- O papel na prática (o grant de teste é desfeito no rollback do fim).
grant analitica_leitura to postgres with inherit false, set true;
-- Só para o pgTAP (que mora em extensions) funcionar dentro do papel; também desfeito no fim.
grant usage on schema extensions to analitica_leitura;
set local role analitica_leitura;

select lives_ok('select count(*) from analitica.mensagens',
                'lê as mensagens (sem texto)');
select lives_ok('select count(*) from analitica.conversas where not de_teste',
                'lê as conversas e a marca de teste');
select throws_ok('select count(*) from public.messages', '42501', null,
                 'não lê a tabela de mensagens');
select throws_ok('select count(*) from public.contacts', '42501', null,
                 'não lê os contatos');
select throws_ok('update analitica.imoveis set preco_venda = 1', '42501', null,
                 'não escreve, nem pela view');

select lives_ok('select count(*) from analitica.perfis',
                'lê o perfil (Parceiro e a tag) pelo id');

reset role;

select is((select string_agg(column_name::text, ',' order by ordinal_position)
             from information_schema.columns
            where table_schema = 'analitica' and table_name = 'perfis'),
          'organization_id,tipo,desde', 'o perfil tem só o id, a tag e a data');

select * from finish();
rollback;
