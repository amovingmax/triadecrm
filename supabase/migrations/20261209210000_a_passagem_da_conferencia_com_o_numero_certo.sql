-- =====================================================================
-- A passagem da conferência da temperatura com o número certo (Imova, 09/12/2026)
-- =====================================================================
-- A primeira rodada da conferência (20261209190000, 14h59) anotou na passagem
-- do Diretor que a Avaliadora conferiu 39 temperaturas. A correção de 15h37
-- (20261209200000) apagou as conferências que não eram palpite do Funil e
-- ficaram 6; a passagem continuou dizendo 39 no fluxo da aba Agentes. Aqui ela
-- passa a contar as conferências que existem daquela rodada (as de até 2
-- minutos antes ou depois da passagem). Se não sobrar nenhuma, a passagem sai.
--
-- Só mexe nas passagens `conferir_temperatura` de 09/12/2026. Na KOMUNE não faz
-- nada (a tabela da conferência não existe lá).
--
-- COMO DESFAZER: update public.diretor_passagens set quantos = 39 where id = <a
-- passagem das 14h59 de 09/12>. Não há função nem tela nova.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A conferência da temperatura é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  update public.diretor_passagens p
     set quantos = x.n
    from (select q.id,
                 (select count(*) from public.funil_conferencias k
                   where k.conferida_em between q.em - interval '2 minutes' and q.em + interval '2 minutes')::int as n
            from public.diretor_passagens q
           where q.tarefa = 'conferir_temperatura'
             and (q.em at time zone 'America/Fortaleza')::date = date '2026-12-09') x
   where p.id = x.id and x.n >= 1 and p.quantos <> x.n;

  delete from public.diretor_passagens q
   where q.tarefa = 'conferir_temperatura'
     and (q.em at time zone 'America/Fortaleza')::date = date '2026-12-09'
     and not exists (select 1 from public.funil_conferencias k
                      where k.conferida_em between q.em - interval '2 minutes' and q.em + interval '2 minutes');
end
$imova$;
