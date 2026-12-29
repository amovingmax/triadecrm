-- =====================================================================
-- pgTAP — A decisão pedida pela IA lembra uma vez (migração 20261217220000)
--
-- Prova, pela conta de `app.ia_decisao_lembrete_numero` (minutos de
-- expediente → quantos lembretes já valem), que há um lembrete só, aos 30
-- minutos (60 até 29/12/2026, migração 20261229150000), e que a mensagem ao cliente segue com 120.
-- =====================================================================
begin;
select plan(6);

select is(app.ia_decisao_lembrete_numero(10), 0, 'aos 10 min, nenhum lembrete (antes era o 1º)');
select is(app.ia_decisao_lembrete_numero(29), 0, 'aos 29 min, nenhum');
select is(app.ia_decisao_lembrete_numero(30), 1, 'aos 30 min, o lembrete');
select is(app.ia_decisao_lembrete_numero(600), 1, 'com 10 h de expediente, ainda um só');
select is(app.ia_decisao_lembrete_numero(100000), 1, 'nem semanas depois sai o segundo');
select is((app.ia_decisao_lembrete_config() ->> 'cliente_min')::int, 120,
  'o cliente continua ouvindo "ainda estou verificando" com 2 h');

select * from finish();
rollback;
