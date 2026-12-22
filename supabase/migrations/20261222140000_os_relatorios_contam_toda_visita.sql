-- =====================================================================
-- Os relatórios da Imova contam toda visita (22/12/2026)
-- =====================================================================
-- A visita que o admin aprova vira tarefa (`tasks`, tipo visita); os relatórios só
-- liam `reunioes`. Resultado: "0 visitas" no painel, com uma visita marcada em 09/12.
-- Quem só LÊ para contar passa a ler `app.visitas_todas` (20261222120000), que tem as
-- mesmas colunas. Nada mais muda: os filtros de cada relatório continuam os mesmos.
--
-- Ficam como estão, de propósito, as funções que GRAVAM ou cuidam da reunião em si
-- (agenda, Calendly, lembrete, remarcar, confirmar), as que já leem as duas tabelas
-- (`funil_etapa_calcular`, `corretor_trava`, `lembrete_visitas_do_periodo`) e a entrada
-- da IA que atende (`ia_entrada_do_atendente`), que só muda com a bateria inteira.
--
-- A leitura do cliente (`app.ia_entrada_do_cliente`) passa a saber da visita aprovada:
-- antes, a ficha dizia "visitas: nenhuma" para quem tinha visita marcada.
--
-- Só na Imova. Não toca no WhatsApp e não custa nada.
-- COMO DESFAZER: rodar o mesmo bloco trocando os dois nomes de lugar.
-- =====================================================================
do $imova$
declare
  f        record;
  v_def    text;
  v_n      int := 0;
  v_nomes  constant text[] := array[
    'app.imova_funil_periodo', 'app.imova_ia_semanas', 'app.imova_leads_agora', 'app.imova_mesa_agora',
    'app.imova_numeros_do_imovel', 'app.imova_previsao', 'app.imova_trava', 'app.origem_chegadas',
    'app.ia_entrada_do_cliente',
    'public.meu_dia_painel',
    'public.relatorio_imova_anuncios', 'public.relatorio_imova_ia', 'public.relatorio_imova_mensagens',
    'public.relatorio_imova_painel_funil', 'public.relatorio_imova_painel_ia',
    'public.relatorio_imova_painel_origem', 'public.relatorio_imova_painel_visao',
    'public.relatorio_imova_quentes', 'public.relatorio_imova_visao_geral', 'public.relatorio_por_canal'];
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'KOMUNE: os relatórios de visita são só da Imova';
    return;
  end if;

  for f in
    select p.oid, n.nspname || '.' || p.proname as nome, p.prosecdef
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prokind = 'f' and n.nspname || '.' || p.proname = any (v_nomes)
       and p.prosrc like '%public.reunioes%'
     order by 2
  loop
    if not f.prosecdef then
      raise exception '% não é security definer: não leria app.visitas_todas', f.nome;
    end if;
    v_def := pg_get_functiondef(f.oid);
    if v_def ~* '(insert into|update|delete from)\s+public\.reunioes' then
      raise exception '% grava em reunioes: não pode ler a visão', f.nome;
    end if;
    execute replace(v_def, 'public.reunioes', 'app.visitas_todas');
    v_n := v_n + 1;
  end loop;
  if v_n <> cardinality(v_nomes) then
    raise exception 'esperava trocar % funções e troquei %: alguma mudou de nome ou já não lê reunioes',
      cardinality(v_nomes), v_n;
  end if;
end $imova$;
