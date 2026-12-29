-- =====================================================================
-- pgTAP — O Google Agenda de cada um (migração 20261230100000, Imova)
--
-- Prova:
--   1. quem liga: admin, gestor e SDR ativos; leitura e quem saiu, não;
--   2. o que vai: visita com e sem hora, reunião com hora; a reunião "a marcar", a tarefa
--      comum, a cancelada, a ficha excluída e a fechada antes da hora ficam de fora;
--   3. o texto: cliente, imóvel, quem atende e o link; nunca telefone nem e-mail;
--   4. toda a equipe ou só as minhas;
--   5. o que falta gravar e o que sobrou para apagar; mudou a hora, grava de novo;
--   6. a falha espera e não segura as outras; a resposta de outra agenda não vale;
--   7. ligar de novo, desligar e apagar o perfil: a chave sai do Vault;
--   8. quem saiu da equipe: os eventos saem do Google antes de a chave ser esquecida;
--   9. a rotina só chama quando há o que fazer; privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 305 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select no_plan();

insert into public.allowed_users (email, role, note) values
  ('a305@teste.local', 'admin', 'pgTAP 305'), ('s305@teste.local', 'sdr', 'pgTAP 305'),
  ('l305@teste.local', 'leitura', 'pgTAP 305');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000030501'::uuid, 'a305@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000030502'::uuid, 's305@teste.local', '{"full_name":"Sol Souza"}'),
  ('a0000000-0000-4000-8000-000000030503'::uuid, 'l305@teste.local', '{"full_name":"Lu Leitura"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030501'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030502'::uuid $$;
create function pg_temp.lu()  returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000030503'::uuid $$;
create function pg_temp.entrar(p_quem uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_quem, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.estado(p_quem uuid, p_papel text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(p_quem, p_papel);
  v := public.google_agenda_estado();
  perform pg_temp.sair();
  return v;
end $$;

-- Os ids do teste: ...3051x são fichas, ...3052x são tarefas.
create function pg_temp.org(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-0000000305' || (10 + n))::uuid $$;
create function pg_temp.tar(n int) returns uuid language sql immutable as $$
  select ('c0000000-0000-4000-8000-0000000305' || (20 + n))::uuid $$;
-- Daqui a N dias, às H horas em Natal.
create function pg_temp.em(p_dias int, p_hora int) returns timestamptz language sql stable as $$
  select (((now() at time zone 'America/Fortaleza')::date + p_dias) + make_time(p_hora, 0, 0))
           at time zone 'America/Fortaleza' $$;
-- O que o banco quer no Google de alguém, só com as tarefas deste teste.
create function pg_temp.quer(p_quem uuid) returns table (n int, titulo text, lugar text, descricao text,
  inicio timestamptz, fim timestamptz, sem_hora boolean, da_pessoa boolean, marca text)
language sql as $$
  select x.n, d.titulo, d.lugar, d.descricao, d.inicio, d.fim, d.sem_hora, d.da_pessoa, d.marca
    from app.google_agenda_desejado(p_quem) d join generate_series(0, 20) x(n) on pg_temp.tar(x.n) = d.item_id $$;
create function pg_temp.numeros(p_quem uuid) returns text language sql as $$
  select coalesce(string_agg(n::text, ',' order by n), '') from pg_temp.quer(p_quem) $$;
-- As tarefas do teste numa das listas ('gravar' ou 'apagar') de uma pessoa.
create function pg_temp.lista(p_quem uuid, p_qual text) returns text language sql as $$
  select coalesce(string_agg(x.n::text, ',' order by x.n), '')
    from jsonb_array_elements(app.google_agenda_lista(p_quem, 200) -> p_qual) e
    join generate_series(0, 20) x(n) on pg_temp.tar(x.n)::text = e ->> 'item_id' $$;
-- O Google aceitou tudo o que estava na lista.
create function pg_temp.copiar(p_quem uuid, p_calendario text) returns void language sql as $$
  select public.google_agenda_resultado(p_quem, p_calendario, l -> 'gravar',
           array(select (e ->> 'item_id')::uuid from jsonb_array_elements(l -> 'apagar') e))
    from (select app.google_agenda_lista(p_quem, 200) as l) x $$;

update public.app_settings set value = value || '{"crm_url": "https://crm.invalid"}' where key = 'google.agenda';
insert into public.organizations (id, name, phone_e164, source_id, owner_id)
select pg_temp.org(x.n), x.nome, '+558499993050' || x.n,
       (select id from public.sources where slug = 'captura_campo'), pg_temp.ari()
  from (values (0, 'Paulo Dantas'), (1, 'Renata Azevedo'), (2, 'Ficha Excluída')) x(n, nome);
insert into public.anuncios (id, codigo, titulo, tipo, bairro, cidade)
values ('d0000000-0000-4000-8000-000000030501', 'PGT305', 'Casa na Estrela do Mar', 'casa', 'Pipa', 'Tibau do Sul');

insert into public.tasks (id, title, kind, status, due_at, assignee_id, organization_id, origin) values
  (pg_temp.tar(0), 'Visita com hora',      'visit',     'todo', pg_temp.em(2, 9),  pg_temp.ari(), pg_temp.org(0), 'manual'),
  (pg_temp.tar(1), 'Visita sem hora',      'visit',     'todo', pg_temp.em(3, 15), pg_temp.sol(), pg_temp.org(1), 'ai'),
  (pg_temp.tar(2), 'Reunião com hora',     'meeting',   'todo', pg_temp.em(4, 8),  pg_temp.sol(), pg_temp.org(1), 'manual'),
  (pg_temp.tar(3), 'Reunião a marcar',     'meeting',   'todo', pg_temp.em(4, 9),  pg_temp.sol(), pg_temp.org(1), 'manual'),
  (pg_temp.tar(4), 'Ligar',                'call',      'todo', pg_temp.em(2, 9),  pg_temp.ari(), pg_temp.org(0), 'manual'),
  (pg_temp.tar(5), 'Visita da excluída',   'visit',     'todo', pg_temp.em(2, 14), pg_temp.ari(), pg_temp.org(2), 'manual'),
  (pg_temp.tar(6), 'Visita de ontem',      'visit',     'todo', pg_temp.em(-1, 9), pg_temp.ari(), pg_temp.org(0), 'manual'),
  (pg_temp.tar(7), 'Visita muito à frente','visit',     'todo', pg_temp.em(400, 9), pg_temp.ari(), pg_temp.org(0), 'manual'),
  (pg_temp.tar(8), 'Visita sem dono',      'visit',     'todo', pg_temp.em(2, 16), null,          pg_temp.org(0), 'manual');
insert into public.visita_imoveis (task_id, anuncio_id, codigo, endereco, origem)
values (pg_temp.tar(0), 'd0000000-0000-4000-8000-000000030501', 'PGT305', 'Rua Estrela do Mar, 2243, Pipa', 'crm');
insert into public.reunioes (organization_id, dono_id, titulo, formato, inicio, fim, link, estado, marcada_por, marcada_por_id, task_id)
values (pg_temp.org(1), pg_temp.sol(), 'Reunião com Renata', 'online', pg_temp.em(4, 10), pg_temp.em(4, 11),
        'https://sala.invalid/305', 'marcada', 'pessoa', pg_temp.sol(), pg_temp.tar(2));
update public.organizations set deleted_at = now() where id = pg_temp.org(2);

-- =====================================================================
-- 1. Quem liga
-- =====================================================================
select pg_temp.entrar(pg_temp.sol(), 'sdr');
select is(public.google_agenda_pedir(), pg_temp.sol(), 'o SDR pode ligar a conta dele');
select is(public.google_agenda_estado(), '{"ligada": false}'::jsonb, 'antes de ligar, a tela sabe que não há nada');
select throws_ok($$select public.google_agenda_alcance('meus')$$, 'P0002', null, 'sem ligar, não há o que escolher');
select pg_temp.entrar(pg_temp.lu(), 'leitura');
select throws_ok($$select public.google_agenda_pedir()$$, '42501', null, 'o papel leitura não liga');
select throws_ok($$select public.google_agenda_estado()$$, '42501', null, 'nem consulta');
select pg_temp.sair();
select throws_ok(format($$select public.google_agenda_guardar(%L, 'chave', 'lu@pessoal.invalid', 'cal-lu')$$, pg_temp.lu()),
  '42501', null, 'e a função na nuvem também não consegue guardar por essa pessoa');
select throws_ok(format($$select public.google_agenda_guardar(%L, '  ', 'ari@pessoal.invalid', 'cal-ari')$$, pg_temp.ari()),
  '22023', null, 'sem a chave de longa duração não liga');

select public.google_agenda_guardar(pg_temp.ari(), 'chave-do-ari', 'Ari@Pessoal.invalid ', 'cal-ari');
select is((select count(*)::int from vault.decrypted_secrets
            where name = 'google_agenda:' || pg_temp.ari() and decrypted_secret = 'chave-do-ari'),
  1, 'a chave foi para o Vault');
select ok(not (select to_jsonb(l)::text like '%chave-do-ari%' from app.google_agendas l where pessoa_id = pg_temp.ari()),
  'e não aparece na tabela');
select is(pg_temp.estado(pg_temp.ari(), 'admin') ->> 'email', 'ari@pessoal.invalid', 'a tela mostra a conta ligada');
select ok(pg_temp.estado(pg_temp.ari(), 'admin')::text not like '%chave%', 'e nunca a chave');
select is(pg_temp.estado(pg_temp.sol(), 'sdr'), '{"ligada": false}'::jsonb, 'cada pessoa vê só a própria ligação');

-- =====================================================================
-- 2. O que vai, e o que não vai
-- =====================================================================
select is(pg_temp.numeros(pg_temp.ari()), '0,1,2',
  'vão a visita com hora, a sem hora e a reunião com hora; ficam fora a reunião a marcar, a ligação, a ficha excluída, a de ontem, a de daqui a 400 dias e a sem dono');
select is((select inicio from pg_temp.quer(pg_temp.ari()) where n = 0), pg_temp.em(2, 9), 'a visita vai na hora combinada');
select results_eq($$select inicio, fim from pg_temp.quer(pg_temp.ari()) where n = 1$$,
  $$select pg_temp.em(3, 0), pg_temp.em(4, 0)$$, 'a visita sem hora ocupa o dia inteiro, de meia-noite a meia-noite em Natal');
select results_eq($$select inicio, fim from pg_temp.quer(pg_temp.ari()) where n = 2$$,
  $$select pg_temp.em(4, 10), pg_temp.em(4, 11)$$, 'a reunião vai na hora da reunião, não na da tarefa');
select results_eq(
  $$select e ->> 'dia', e ->> 'ate' from jsonb_array_elements(app.google_agenda_lista(pg_temp.ari(), 200) -> 'gravar') e
     where e ->> 'item_id' = pg_temp.tar(1)::text$$,
  $$select to_char(pg_temp.em(3, 12), 'YYYY-MM-DD'), to_char(pg_temp.em(4, 12), 'YYYY-MM-DD')$$,
  'para o Google, o dia inteiro vai como data, com o fim no dia seguinte');

-- =====================================================================
-- 3. O texto
-- =====================================================================
select is((select titulo from pg_temp.quer(pg_temp.ari()) where n = 0), 'Visita: Paulo Dantas', 'a minha visita');
select is((select titulo from pg_temp.quer(pg_temp.ari()) where n = 1), 'Visita sem hora: Renata Azevedo (Sol)',
  'a de outra pessoa diz de quem é, e a sem hora diz que não tem hora');
select is((select titulo from pg_temp.quer(pg_temp.ari()) where n = 2), 'Reunião: Renata Azevedo (Sol)', 'a reunião');
select is((select lugar from pg_temp.quer(pg_temp.ari()) where n = 0), 'Rua Estrela do Mar, 2243, Pipa', 'o endereço do imóvel');
select is((select lugar from pg_temp.quer(pg_temp.ari()) where n = 2), 'https://sala.invalid/305', 'o link da reunião');
select ok((select descricao like '%Imóvel: PGT305, Casa na Estrela do Mar%' and descricao like '%Quem atende: Ari Admin%'
                  and descricao like '%Abrir no CRM: https://crm.invalid/agenda?dia=%'
             from pg_temp.quer(pg_temp.ari()) where n = 0), 'a descrição leva o imóvel, quem atende e o link do CRM');
select is((select count(*)::int from pg_temp.quer(pg_temp.ari()) q
            where concat_ws(' ', q.titulo, q.lugar, q.descricao) ~ '(99993050|@teste\.local|@pessoal)'),
  0, 'nunca o telefone do cliente nem e-mail de ninguém');

-- =====================================================================
-- 4. Toda a equipe ou só as minhas
-- =====================================================================
select pg_temp.entrar(pg_temp.ari(), 'admin');
select throws_ok($$select public.google_agenda_alcance('tudo')$$, '22023', null, 'escolha desconhecida é recusada');
select lives_ok($$select public.google_agenda_alcance('meus')$$, 'a pessoa escolhe só as dela');
select pg_temp.sair();
select is(pg_temp.numeros(pg_temp.ari()), '0', 'só as minhas: a visita e a reunião de outra pessoa saem');
update app.google_agendas set alcance = 'todos' where pessoa_id = pg_temp.ari();

-- =====================================================================
-- 5. O que falta gravar e o que sobrou para apagar
-- =====================================================================
select is(pg_temp.lista(pg_temp.ari(), 'gravar'), '0,1,2', 'nada copiado: tudo por gravar');
select is(pg_temp.lista(pg_temp.ari(), 'apagar'), '', 'e nada por apagar');
select ok((select p -> 'chave' = '"chave-do-ari"' and p ->> 'calendario' = 'cal-ari'
             from jsonb_array_elements(public.google_agenda_pendencias(pg_temp.ari())) p),
  'a função na nuvem recebe a chave e a agenda junto com a lista');
select pg_temp.copiar(pg_temp.ari(), 'cal-ari');
select is(pg_temp.lista(pg_temp.ari(), 'gravar'), '', 'copiou: nada por gravar');
select is(public.google_agenda_pendencias(pg_temp.ari()), '[]'::jsonb, 'e a pessoa sai da lista de trabalho');
select ok((pg_temp.estado(pg_temp.ari(), 'admin') ->> 'copiados')::int >= 3, 'a tela conta o que está lá');

update public.tasks set due_at = pg_temp.em(2, 11) where id = pg_temp.tar(0);
select is(pg_temp.lista(pg_temp.ari(), 'gravar'), '0', 'mudou a hora: só essa vai de novo');
update public.tasks set assignee_id = pg_temp.ari() where id = pg_temp.tar(1);
select is(pg_temp.lista(pg_temp.ari(), 'gravar'), '0,1', 'trocou quem atende: vai de novo');
select pg_temp.copiar(pg_temp.ari(), 'cal-ari');

update public.tasks set status = 'cancelled' where id = pg_temp.tar(0);
select is(pg_temp.lista(pg_temp.ari(), 'apagar'), '0', 'cancelada no CRM: sai do Google');
update public.tasks set status = 'todo' where id = pg_temp.tar(0);
select is(pg_temp.lista(pg_temp.ari(), 'apagar'), '', 'voltou: fica');
update public.tasks set status = 'done' where id = pg_temp.tar(0);
select is(pg_temp.lista(pg_temp.ari(), 'apagar'), '0', 'fechada dias antes da hora: não vai acontecer, sai');
update public.tasks set completed_at = pg_temp.em(2, 12) where id = pg_temp.tar(0);
select is(pg_temp.lista(pg_temp.ari(), 'apagar'), '', 'feita na hora: fica como história');
update public.organizations set deleted_at = now() where id = pg_temp.org(1);
select is(pg_temp.lista(pg_temp.ari(), 'apagar'), '1,2', 'ficha excluída: as visitas e reuniões dela saem do Google');
update public.organizations set deleted_at = null where id = pg_temp.org(1);

-- =====================================================================
-- 6. A falha espera; a resposta de outra agenda não vale
-- =====================================================================
update public.tasks set status = 'todo', due_at = pg_temp.em(2, 13) where id = pg_temp.tar(0);
update public.tasks set due_at = pg_temp.em(5, 9) where id = pg_temp.tar(1);
select public.google_agenda_resultado(pg_temp.ari(), 'cal-ari', '[]', '{}',
  jsonb_build_array(jsonb_build_object('item_id', pg_temp.tar(0), 'fim', pg_temp.em(2, 14), 'erro', 'recusou')));
select is(pg_temp.lista(pg_temp.ari(), 'gravar'), '1', 'a que falhou espera a vez; a outra segue');
select is((select marca is not null and tentativas = 1 from app.google_agenda_itens
            where pessoa_id = pg_temp.ari() and item_id = pg_temp.tar(0)),
  true, 'e o CRM não esquece que ela já está no Google');
select is(pg_temp.estado(pg_temp.ari(), 'admin') ->> 'com_erro', 'false', 'uma recusa solta não vira aviso na tela');
update app.google_agenda_itens set tentativas = 3 where pessoa_id = pg_temp.ari() and item_id = pg_temp.tar(0);
select is(pg_temp.estado(pg_temp.ari(), 'admin') ->> 'com_erro', 'true', 'três seguidas, sim');
update app.google_agenda_itens set depois_de = now() - interval '1 second' where pessoa_id = pg_temp.ari();
select is(pg_temp.lista(pg_temp.ari(), 'gravar'), '0,1', 'passada a espera, tenta de novo');

select pg_temp.copiar(pg_temp.ari(), 'outra-agenda');
select is(pg_temp.lista(pg_temp.ari(), 'gravar'), '0,1', 'resposta de outra agenda é ignorada');
select public.google_agenda_resultado(pg_temp.ari(), 'cal-ari', '[]', '{}', '[]', 'Google fora do ar');
select ok((select depois_de > now() and tentativas = 1 and parada is null from app.google_agendas where pessoa_id = pg_temp.ari()),
  'Google fora do ar: a pessoa espera e a ligação continua');
select is(public.google_agenda_pendencias(pg_temp.ari()), '[]'::jsonb, 'e não entra na próxima passada');
select public.google_agenda_resultado(pg_temp.ari(), 'cal-ari', '[]', '{}', '[]', null, 'acesso_revogado');
select is(pg_temp.estado(pg_temp.ari(), 'admin') ->> 'parada', 'acesso_revogado', 'tirou o acesso no Google: a tela pede para ligar de novo');
select is(public.google_agenda_pendencias(pg_temp.ari()), '[]'::jsonb, 'e o CRM para de tentar');

-- =====================================================================
-- 7. Ligar de novo, desligar e apagar o perfil
-- =====================================================================
select public.google_agenda_guardar(pg_temp.ari(), 'chave-nova', 'ari@pessoal.invalid', 'cal-ari');
select is((select count(*)::int from vault.secrets where name = 'google_agenda:' || pg_temp.ari()), 1,
  'ligar de novo troca a chave, sem deixar a antiga');
select is(pg_temp.estado(pg_temp.ari(), 'admin') ->> 'parada', null, 'e volta a copiar');
select ok(exists (select 1 from app.google_agenda_itens where pessoa_id = pg_temp.ari()), 'na mesma agenda, o que já estava lá é lembrado');
select public.google_agenda_guardar(pg_temp.ari(), 'chave-3', 'ari2@pessoal.invalid', 'cal-ari-2');
select ok(not exists (select 1 from app.google_agenda_itens where pessoa_id = pg_temp.ari()), 'numa agenda nova, tudo vai de novo');

select public.google_agenda_esquecer(pg_temp.ari());
select is((select count(*)::int from vault.secrets where name = 'google_agenda:' || pg_temp.ari()), 0, 'desligou: a chave saiu do Vault');
select is(pg_temp.estado(pg_temp.ari(), 'admin'), '{"ligada": false}'::jsonb, 'e a tela volta ao começo');
select is((select string_agg(distinct action, ',' order by action) from public.audit_log
            where table_name = 'google_agendas' and row_id = pg_temp.ari()::text), 'DELETE,INSERT,UPDATE',
  'ligar, escolher e desligar ficam na auditoria');
select ok(not exists (select 1 from public.audit_log where table_name = 'google_agendas' and new_data::text like '%chave%'),
  'sem a chave');

-- =====================================================================
-- 8. Quem saiu da equipe
-- =====================================================================
select public.google_agenda_guardar(pg_temp.sol(), 'chave-da-sol', 'sol@pessoal.invalid', 'cal-sol');
select pg_temp.copiar(pg_temp.sol(), 'cal-sol');
update public.profiles set is_active = false where id = pg_temp.sol();
select is(pg_temp.numeros(pg_temp.sol()), '', 'saiu da equipe: nada mais deve estar no Google dela');
select is(pg_temp.lista(pg_temp.sol(), 'apagar'), '0,1,2', 'e o que estava lá entra na lista para apagar');
select app.google_agenda_rotina();
select ok(exists (select 1 from app.google_agendas where pessoa_id = pg_temp.sol()), 'enquanto falta apagar, a chave fica');
select pg_temp.copiar(pg_temp.sol(), 'cal-sol');
select app.google_agenda_rotina();
select ok(not exists (select 1 from app.google_agendas where pessoa_id = pg_temp.sol())
          and not exists (select 1 from vault.secrets where name = 'google_agenda:' || pg_temp.sol()),
  'apagou tudo: a ligação e a chave são esquecidas');

-- =====================================================================
-- 9. A rotina e os privilégios
-- =====================================================================
delete from app.google_agendas;
select is(app.google_agenda_rotina(), '{"chamou": false}'::jsonb, 'ninguém ligou: a rotina não chama ninguém');
select public.google_agenda_guardar(pg_temp.ari(), 'chave-4', 'ari@pessoal.invalid', 'cal-ari');
update public.app_settings set value = value || '{"funcao_url": "http://funcoes.invalid/functions/v1"}' where key = 'google.agenda';
select is(app.google_agenda_rotina(), '{"chamou": true}'::jsonb, 'há o que gravar: chama a função na nuvem');
update public.app_settings set value = value || '{"funcao_url": null}' where key = 'google.agenda';
select is(app.google_agenda_rotina() ->> 'motivo', 'sem_url', 'sem o endereço, não chama e diz por quê');
select pg_temp.copiar(pg_temp.ari(), 'cal-ari');
select is(app.google_agenda_rotina(), '{"chamou": false}'::jsonb, 'tudo copiado: não chama');
select is((select count(*)::int from cron.job where jobname = 'google_agenda_rotina' and schedule = '* * * * *'), 1,
  'a rotina roda a cada minuto');

select is((select coalesce(string_agg(p.proname, ',' order by p.proname), '')
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('app', 'public') and p.proname like 'google_agenda%'
              and has_function_privilege('anon', p.oid, 'execute')), '', 'quem não entrou não executa nada');
select is((select string_agg(p.proname, ',' order by p.proname)
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('app', 'public') and p.proname like 'google_agenda%'
              and has_function_privilege('authenticated', p.oid, 'execute')),
  'google_agenda_alcance,google_agenda_estado,google_agenda_pedir', 'a tela só alcança as três portas da própria pessoa');
select pg_temp.entrar(pg_temp.ari(), 'admin');
select throws_ok('select * from app.google_agendas', '42501', null, 'nem admin lê a tabela das ligações');
select throws_ok('select * from app.google_agenda_itens', '42501', null, 'nem a do que foi copiado');
select pg_temp.sair();

select * from finish();
rollback;
