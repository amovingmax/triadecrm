-- =====================================================================
-- pgTAP — O histórico das tarefas automáticas se limpa sozinho
-- (migração 20261230120000, nas duas empresas)
--
-- Prova: sai o que passou de 7 dias; a falha fica 30; o recente e o que ainda não começou
-- ficam; o prazo não aceita apagar tudo; a tarefa está agendada uma vez; ninguém de fora chama.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(10);

-- Só as linhas do teste: o banco local pode ter as execuções dele.
create temporary table t307 (nome text primary key, runid bigint);
insert into t307 select v.nome, 900000000 + v.n from (values
  ('velha', 1), ('recente', 2), ('falha_de_20_dias', 3), ('falha_de_40_dias', 4),
  ('sem_comeco', 5), ('quase_7', 6)) v(nome, n);
insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, start_time, end_time)
select 1, t.runid, 1, current_database(), 'postgres', 'select 1',
       case when t.nome like 'falha%' then 'failed' else 'succeeded' end, x.em, x.em
  from t307 t
  join (values ('velha', now() - interval '8 days'), ('recente', now() - interval '1 hour'),
               ('falha_de_20_dias', now() - interval '20 days'),
               ('falha_de_40_dias', now() - interval '40 days'),
               ('sem_comeco', null::timestamptz),
               ('quase_7', now() - interval '6 days 23 hours')) x(nome, em) using (nome);
create function pg_temp.existe(p text) returns boolean language sql as $$
  select exists (select 1 from cron.job_run_details d join t307 t using (runid) where t.nome = p) $$;

select cmp_ok(app.cron_historico_limpar(), '>=', 2::bigint, 'apaga e diz quantas linhas saíram');
select ok(not pg_temp.existe('velha'), 'a execução de 8 dias saiu');
select ok(pg_temp.existe('recente') and pg_temp.existe('quase_7'), 'as dos últimos 7 dias ficam');
select ok(pg_temp.existe('falha_de_20_dias'), 'a falha de 20 dias fica, para investigar');
select ok(not pg_temp.existe('falha_de_40_dias'), 'a falha de 40 dias saiu');
select ok(pg_temp.existe('sem_comeco'), 'a que ainda não começou fica');

select throws_ok('select app.cron_historico_limpar(0)', '22023', null, 'prazo de zero dias é recusado');
select throws_ok('select app.cron_historico_limpar(7, 3)', '22023', null,
                 'as falhas não podem ficar menos tempo que o resto');

select is((select count(*)::int from cron.job j
            where j.jobname = 'cron_historico_limpar' and j.schedule = '50 7 * * *' and j.active),
          1, 'agendada uma vez, todo dia às 4h50 de Natal');
select ok(not has_function_privilege('authenticated', 'app.cron_historico_limpar(integer,integer)', 'execute')
          and not has_function_privilege('anon', 'app.cron_historico_limpar(integer,integer)', 'execute'),
          'ninguém de fora chama');

select * from finish();
rollback;
