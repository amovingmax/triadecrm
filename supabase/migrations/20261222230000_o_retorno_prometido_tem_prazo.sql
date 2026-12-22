-- =====================================================================
-- O retorno que a IA prometeu tem prazo e é medido — só na Imova (22/12/2026)
--
-- Continua a 20261222220000 (a promessa da IA não é resposta). Aqui entram:
--   1. o prazo: 240 minutos de expediente (`retorno_min`, em
--      `app.primeira_resposta_config`, trocável em `app_settings`);
--   2. `app.retornos_prometidos`: cada retorno do período, com a situação
--      (no_prazo, atrasado, vencido, esperando, sem_retorno) e de quem é. Promessas
--      seguidas pagas pela mesma resposta contam como um retorno só;
--   3. "Precisa de você" passa a mandar a conversa (para o botão "Já resolvi"), o
--      que o cliente pediu, desde quando o retorno foi prometido e se venceu;
--   4. Relatórios, Funil e equipe: o bloco `retornos`, e "promessas em dia" por
--      pessoa passa a ser essa conta. A de antes lia o "cumprido" que ninguém marca
--      (2 de 68 em 22/12) e dava 0% para todos.
--
-- O QUE NÃO MUDA: o WhatsApp, a IA e a KOMUNE. Tudo aqui só lê.
--
-- COMO DESFAZER: trocar os trechos de volta nas duas funções da seção 3;
-- drop function app.retornos_prometidos(timestamptz, timestamptz, timestamptz);
-- tirar "retorno_min" de app.primeira_resposta_config.
-- =====================================================================

do $x$
declare
  t        record;
  v_def    text;
  v_n      int;
  v_funcao text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O retorno prometido é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1 e 3 e 4. As trocas: o prazo, a tela e o relatório
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      (1, 'app.primeira_resposta_config()',
       E'"expediente_fim": "18:00"}',
       E'"expediente_fim": "18:00", "retorno_min": 240}', 1),

      (10, 'public.meu_dia_painel(text,uuid)',
       E'             order by x.criada_em desc limit 1) as motivo\n      from app.esperas_de_resposta() e\n      join public.conversations c on c.id = e.conversation_id\n',
       E'             order by x.criada_em desc limit 1) as motivo,\n'
       || E'           -- 22/12/2026: o retorno que a IA prometeu e ninguém deu, e o que o\n'
       || E'           -- cliente pediu (a última mensagem dele com conteúdo).\n'
       || E'           dv.em as prometido_em,\n'
       || E'           (select left(btrim(regexp_replace(m.body, ''\\s+'', '' '', ''g'')), 160)\n'
       || E'              from public.messages m\n'
       || E'             where m.conversation_id = e.conversation_id\n'
       || E'               and m.direction = ''in''::app.msg_direction and m.type = ''text''::app.msg_type\n'
       || E'               and nullif(btrim(m.body), '''') is not null\n'
       || E'               and case when dv.em is null then m.created_at >= e.desde else m.created_at <= dv.em end\n'
       || E'               and not app.corretor_despedida(m.body) and not app.so_saudacao(m.body)\n'
       || E'             order by m.created_at desc limit 1) as pediu\n'
       || E'      from app.esperas_de_resposta() e\n'
       || E'      join public.conversations c on c.id = e.conversation_id\n'
       || E'      left join app.retornos_devidos() dv on dv.conversation_id = e.conversation_id\n', 1),
      (11, 'public.meu_dia_painel(text,uuid)',
       E'           coalesce(p.organization_id, p.conversation_id)::text as de_quem\n',
       E'           coalesce(p.organization_id, p.conversation_id)::text as de_quem,\n'
       || E'           p.conversation_id as conversa, p.prometido_em, p.pediu,\n'
       || E'           coalesce(app.minutos_no_expediente(p.prometido_em, now())\n'
       || E'                    >= (app.primeira_resposta_config() ->> ''retorno_min'')::numeric, false) as vencida\n', 1),
      (12, 'public.meu_dia_painel(text,uuid)',
       E'           coalesce(t.organization_id, t.id)::text\n',
       E'           coalesce(t.organization_id, t.id)::text,\n'
       || E'           null::uuid, null::timestamptz, null::text, false\n', 1),
      (13, 'public.meu_dia_painel(text,uuid)',
       E'''janela_ate'', i.janela, ''outros'', i.outros)',
       E'''janela_ate'', i.janela, ''outros'', i.outros,\n'
       || E'                                ''conversa'', i.conversa, ''prometido_em'', i.prometido_em,\n'
       || E'                                ''pediu'', i.pediu, ''vencida'', i.vencida)', 1),

      (20, 'public.relatorio_imova_painel_funil(date,date)',
       E'  leads_agora as (select * from app.imova_leads_agora()),\n',
       E'  leads_agora as (select * from app.imova_leads_agora()),\n'
       || E'  -- 22/12/2026: os retornos que a IA prometeu no período.\n'
       || E'  rets as materialized (select * from app.retornos_prometidos(v_de, v_fim)),\n', 1),
      (21, 'public.relatorio_imova_painel_funil(date,date)',
       E'                              (select round(100.0 * count(*) filter (where cc.status = ''cumprido'' and cc.cumprido_em <= cc.prazo) / nullif(count(*), 0), 1)\n'
       || E'                                 from public.compromissos_da_conversa cc\n'
       || E'                                 join public.conversations c on c.id = cc.conversation_id\n'
       || E'                                where cc.quem = ''equipe'' and c.assignee_id = pe.id\n'
       || E'                                  and cc.prazo >= v_de and cc.prazo < least(v_fim, now())) as promessas,\n',
       E'                              (select round(100.0 * count(*) filter (where rt.situacao = ''no_prazo'') / nullif(count(*), 0), 1)\n'
       || E'                                 from rets rt where rt.de_quem = pe.id and rt.situacao <> ''esperando'') as promessas,\n'
       || E'                              (select count(*) from rets rt where rt.de_quem = pe.id and rt.situacao <> ''esperando'')::int as retornos,\n', 1),
      (22, 'public.relatorio_imova_painel_funil(date,date)',
       E'''promessas_em_dia_pct'', e.promessas,\n',
       E'''promessas_em_dia_pct'', e.promessas, ''retornos'', e.retornos,\n', 1),
      (23, 'public.relatorio_imova_painel_funil(date,date)',
       E'    ''mensagens'', v_msgs,\n',
       E'    ''retornos'', (select jsonb_build_object(\n'
       || E'                   ''total'', count(*),\n'
       || E'                   ''no_prazo'', count(*) filter (where rt.situacao = ''no_prazo''),\n'
       || E'                   ''atrasados'', count(*) filter (where rt.situacao = ''atrasado''),\n'
       || E'                   ''vencidos'', count(*) filter (where rt.situacao = ''vencido''),\n'
       || E'                   ''esperando'', count(*) filter (where rt.situacao = ''esperando''),\n'
       || E'                   ''sem_retorno'', count(*) filter (where rt.situacao = ''sem_retorno''),\n'
       || E'                   ''em_dia_pct'', round(100.0 * count(*) filter (where rt.situacao = ''no_prazo'')\n'
       || E'                                       / nullif(count(*) filter (where rt.situacao <> ''esperando''), 0), 1),\n'
       || E'                   ''tempo_min'', round((percentile_cont(0.5) within group (order by rt.minutos)\n'
       || E'                                       filter (where rt.situacao in (''no_prazo'', ''atrasado'')))::numeric, 0),\n'
       || E'                   ''prazo_min'', (app.primeira_resposta_config() ->> ''retorno_min'')::int)\n'
       || E'                   from rets rt),\n'
       || E'    ''mensagens'', v_msgs,\n', 1)
    ) as x (ordem, funcao, de, para, vezes)
    order by x.ordem
  loop
    -- As trocas de uma função entram juntas: uma sem a outra pode não fechar.
    if v_funcao is distinct from t.funcao then
      if v_funcao is not null then
        execute v_def;
      end if;
      v_funcao := t.funcao;
      v_def := pg_get_functiondef(t.funcao::regprocedure);
    end if;
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> t.vezes then
      raise exception 'Troca % em %: esperava % vez(es) e achei %. Nada foi trocado.', t.ordem, t.funcao, t.vezes, v_n;
    end if;
    v_def := replace(v_def, t.de, t.para);
  end loop;
  execute v_def;

  -- -------------------------------------------------------------------
  -- 2. Cada retorno do período, com a situação e de quem é
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.retornos_prometidos(
  p_de timestamptz, p_ate timestamptz, p_agora timestamptz default now())
returns table (conversation_id uuid, prometido_em timestamptz, caminho text, pago_em timestamptz,
               como text, de_quem uuid, minutos numeric, situacao text)
language sql
stable
security definer
set search_path = ''
as $$
  with um as (
    -- Promessas seguidas, pagas pela mesma resposta (ou ainda por pagar), são um
    -- retorno só, contado desde a primeira. A folga de 60 dias acha a primeira.
    select r.conversation_id, r.pago_em, min(r.em) as em,
           (array_agg(r.caminho order by r.em))[1] as caminho,
           (array_agg(r.como order by r.em))[1] as como,
           (array_agg(r.por order by r.em))[1] as por
      from app.retornos_da_ia(p_de - interval '60 days', p_agora) r
     group by r.conversation_id, r.pago_em
  ),
  conta as (
    select u.*, coalesce(u.por, c.assignee_id) as de_quem,
           app.minutos_no_expediente(u.em, coalesce(u.pago_em, p_agora)) as minutos,
           (app.primeira_resposta_config() ->> 'retorno_min')::numeric as prazo
      from um u
      join public.conversations c on c.id = u.conversation_id
     where u.em >= p_de and u.em < p_ate
       and not (c.id = any (app.ia_conversas_de_teste()))
  )
  select k.conversation_id, k.em, k.caminho, k.pago_em, k.como, k.de_quem, k.minutos,
         case
           -- Encerrada (ou o aviso ignorado) sem ninguém responder o cliente.
           when k.como in ('concluida', 'dispensada') then 'sem_retorno'
           when k.pago_em is null then case when k.minutos >= k.prazo then 'vencido' else 'esperando' end
           when k.minutos <= k.prazo then 'no_prazo'
           else 'atrasado'
         end
    from conta k
$$
  $ddl$;
  execute $c$comment on function app.retornos_prometidos(timestamptz, timestamptz, timestamptz) is
    'Os retornos que a IA prometeu no período: situação (no_prazo, atrasado, vencido, esperando, sem_retorno), minutos de expediente e de quem é (quem respondeu ou, sem resposta, o responsável da conversa) (22/12/2026, Imova).'$c$;
  revoke all on function app.retornos_prometidos(timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
end
$x$;
