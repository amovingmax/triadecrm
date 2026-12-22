-- =====================================================================
-- "Precisa de você": uma linha por cliente, e a janela que fecha antes sobe (22/12/2026)
-- =====================================================================
-- Medido em 22/12: o cliente que mais importava (visita pedida, janela fechando) era o
-- 5º de 6, e o mesmo cliente ocupava várias linhas (a espera e as tarefas dele).
--
-- O QUE MUDA no bloco do Meu dia (`public.meu_dia_painel`, só na Imova):
--   1. uma linha por cliente: vale o motivo mais urgente, e `outros` diz quantas
--      pendências dele ficaram atrás dessa linha (a lista completa continua inteira);
--   2. quem espera resposta e tem a janela de 24 h fechando nas próximas 4 horas vem
--      primeiro: depois disso, só com modelo pago. O resto continua na regra do dono
--      de 09/12 ("ninguém fica sem volta"): o que espera há mais tempo antes;
--   3. cada espera leva `janela_ate`, para a tela dizer até quando dá para responder.
--
-- Só leitura. Não toca no WhatsApp e não custa.
-- COMO DESFAZER: reaplicar `public.meu_dia_painel` da 20261214 ou a última anterior a
-- esta, e depois a 20261222140000 (que troca a fonte das visitas).
-- =====================================================================
do $imova$
declare
  v text;
  v_antes text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'KOMUNE: o painel do dia dela não muda';
    return;
  end if;
  v := pg_get_functiondef('public.meu_dia_painel(text, uuid)'::regprocedure);

  v_antes := v;
  v := replace(v, 'select e.conversation_id, e.desde, c.organization_id, c.peer_nome,',
                  'select e.conversation_id, e.desde, c.organization_id, c.peer_nome, c.window_expires_at as janela,');
  if v = v_antes then raise exception 'meu_dia_painel mudou: passagens'; end if;

  v_antes := v;
  v := replace(v,
$a$           app.caminho_da_conversa(p.conversation_id) as caminho,
           'responder'::text as acao
      from passagens p$a$,
$b$           app.caminho_da_conversa(p.conversation_id) as caminho,
           'responder'::text as acao,
           case when p.janela > now() then p.janela end as janela,
           -- De quem é a linha: a ficha, ou a conversa que ainda não tem ficha.
           coalesce(p.organization_id, p.conversation_id)::text as de_quem
      from passagens p$b$);
  if v = v_antes then raise exception 'meu_dia_painel mudou: espera'; end if;

  v_antes := v;
  v := replace(v,
$a$           case when t.kind = 'call'::app.task_kind then 'ligar' else 'abrir' end
      from public.tasks t$a$,
$b$           case when t.kind = 'call'::app.task_kind then 'ligar' else 'abrir' end,
           null::timestamptz,
           coalesce(t.organization_id, t.id)::text
      from public.tasks t$b$);
  if v = v_antes then raise exception 'meu_dia_painel mudou: tarefas'; end if;

  v_antes := v;
  v := replace(v,
$a$                where p2.organization_id = t.organization_id))
  )
  select jsonb_build_object(
           'total', (select count(*) from itens),$a$,
$b$                where p2.organization_id = t.organization_id))
  ),
  -- 22/12/2026: uma linha por cliente, com o motivo mais urgente dele.
  linhas as (
    select x.*
      from (select i.*,
                   case when i.ordem = 0 and i.janela <= now() + interval '4 hours' then -1 else i.ordem end as vez,
                   row_number() over (partition by i.de_quem
                                      order by i.ordem, i.quando, i.titulo) as linha,
                   (count(*) over (partition by i.de_quem) - 1)::int as outros
              from itens i) x
     where x.linha = 1
  )
  select jsonb_build_object(
           'total', (select count(*) from linhas),$b$);
  if v = v_antes then raise exception 'meu_dia_painel mudou: o total'; end if;

  v_antes := v;
  v := replace(v,
$a$                                'caminho', i.caminho, 'acao', i.acao)
                              order by i.ordem, extract(epoch from i.quando))
                         from (select * from itens
                                order by ordem, extract(epoch from quando)
                                limit 5) i), '[]'::jsonb))$a$,
$b$                                'caminho', i.caminho, 'acao', i.acao,
                                'janela_ate', i.janela, 'outros', i.outros)
                              order by i.vez, case when i.vez = -1 then i.janela else i.quando end)
                         from (select * from linhas
                                order by vez, case when vez = -1 then janela else quando end
                                limit 5) i), '[]'::jsonb))$b$);
  if v = v_antes then raise exception 'meu_dia_painel mudou: a ordem'; end if;
  execute v;
end $imova$;
