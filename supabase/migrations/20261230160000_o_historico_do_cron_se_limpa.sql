-- =====================================================================
-- O histórico das tarefas automáticas se limpa sozinho (30/12/2026)
-- =====================================================================
-- O pg_cron escreve uma linha em `cron.job_run_details` a cada execução, e nunca apaga. Com
-- tarefas de 10 em 10 segundos, a Imova soma cerca de 50 mil linhas por dia: em 30/12/2026
-- eram 2,1 milhões, 436 dos 582 MB do banco. Na KOMUNE, 1,1 milhão, 181 de 310 MB.
--
-- O QUE FICA: os últimos 7 dias de tudo e os últimos 30 das execuções que falharam (é o que
-- serve para investigar). O resto é registro de "rodou, deu certo", sem uso.
--
-- O QUE FAZ:
--   1. agora, uma vez: guarda o que fica, esvazia a tabela e devolve o que fica. Um `delete`
--      apagaria as linhas sem devolver o espaço ao banco; o `truncate` devolve na hora. As
--      tarefas esperam alguns segundos enquanto isso, e voltam sozinhas. Se a tabela não
--      ficar livre em 5 segundos, a migração para, e nada muda;
--   2. todo dia às 4h50 de Natal: `app.cron_historico_limpar` apaga o que venceu.
--
-- O QUE NÃO MUDA: as tarefas, os horários delas e o dado de cliente. Nada no CRM lê esta
-- tabela. Vale nas duas empresas.
--
-- COMO DESFAZER: select cron.unschedule('cron_historico_limpar'); drop function
-- app.cron_historico_limpar(integer, integer). O que foi apagado não volta.
-- =====================================================================

create or replace function app.cron_historico_limpar(
  p_dias        integer default 7,
  p_dias_falhas integer default 30
) returns bigint
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_n bigint;
begin
  if p_dias is null or p_dias < 1 or p_dias_falhas is null or p_dias_falhas < p_dias then
    raise exception 'Prazo inválido: % dias, % para as falhas', p_dias, p_dias_falhas
      using errcode = '22023';
  end if;
  -- `start_time` nulo é execução que ainda não começou: fica.
  delete from cron.job_run_details d
   where d.start_time < now() - make_interval(days => p_dias)
     and (d.status is distinct from 'failed'
          or d.start_time < now() - make_interval(days => p_dias_falhas));
  get diagnostics v_n = row_count;
  return v_n;
end $f$;
revoke all on function app.cron_historico_limpar(integer, integer) from public, anon, authenticated;
comment on function app.cron_historico_limpar(integer, integer) is
  'Apaga o histórico do pg_cron (cron.job_run_details) com mais de p_dias; das execuções que falharam, com mais de p_dias_falhas. Devolve quantas linhas saíram. Roda todo dia (30/12/2026).';

do $limpeza$
declare
  v_antes  bigint;
  v_depois bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'Sem pg_cron neste banco: não há histórico para limpar.';
    return;
  end if;

  set local lock_timeout = '5s';
  -- Trava antes de copiar: nenhuma execução entra entre a cópia e o truncate.
  lock table cron.job_run_details in access exclusive mode;
  set local lock_timeout = default;

  select count(*) into v_antes from cron.job_run_details;
  create temporary table cron_historico_que_fica on commit drop as
    select * from cron.job_run_details d
     where d.start_time is null
        or d.start_time >= now() - interval '7 days'
        or (d.status = 'failed' and d.start_time >= now() - interval '30 days');
  truncate table cron.job_run_details;
  insert into cron.job_run_details select * from cron_historico_que_fica;
  get diagnostics v_depois = row_count;
  raise notice 'Histórico do cron: de % para % linhas.', v_antes, v_depois;

  perform cron.schedule('cron_historico_limpar', '50 7 * * *',
                        $cron$select app.cron_historico_limpar()$cron$);
end
$limpeza$;
