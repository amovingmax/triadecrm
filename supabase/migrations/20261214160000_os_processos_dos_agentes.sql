-- =====================================================================
-- A aba Agentes, versão 3: cada processo passo a passo (Imova, 14/12/2026)
-- =====================================================================
-- Pedido do dono (14/12): "a aba não está organizada nem agradável; quero ver
-- exatamente o que cada agente fez naquele processo, de forma clara e
-- explícita". Ele aprovou o protótipo (dados reais de 09 a 14/12) depois de
-- três conferências (cliques, dados contra o banco e textos) e disse "Pode
-- construir".
--
-- O QUE ENTRA: quatro leituras, só para admin e gestor (os outros recebem
-- nulo). Nada grava, nada chama a IA.
--   * `agentes_processos`: a lista dos processos dos últimos 7 dias. Processo
--     é uma conversa com cliente ou parceiro onde algum agente trabalhou, ou um
--     dia de "Mercado e anúncios" (coleta, estudos, conselhos, públicos,
--     oportunidades e roteiros, que não têm conversa). Traz também o que o
--     Diretor passou hoje (o crachá dele).
--   * `agentes_processo`: uma conversa inteira no período: as mensagens, as
--     tarefas de cada agente COM O CONTEÚDO (`ai_runs.output`), as passagens do
--     Diretor, as perguntas aos admins e as respostas, as mudanças de
--     temperatura e de etapa do Funil, as notas da Avaliadora e a conclusão.
--   * `agentes_mercado_do_dia`: um dia do mercado, com o mesmo detalhe.
--   * `agentes_do_agente`: tudo o que um agente fez no período, com o conteúdo
--     (a aba "Por agente").
-- Teste e Colaborador ficam de fora, como nos números do painel.
--
-- POR QUE O CONTEÚDO VEM DE `ai_runs.output`: o diário (`agentes_diario`) só
-- guarda ids e códigos; o que o agente escreveu, entendeu ou concluiu está na
-- chamada da IA ligada a cada tarefa (`ai_run_id`). A tela transforma esse
-- conteúdo em frases (`components/agentes/processo.ts`).
--
-- Custo de IA: zero. Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop function public.agentes_processos(timestamptz, timestamptz);
--   drop function public.agentes_processo(uuid, timestamptz, timestamptz);
--   drop function public.agentes_mercado_do_dia(date);
--   drop function public.agentes_do_agente(text, timestamptz, int);
--   drop function app.processo_saida(bigint);
--   drop function app.processo_quem(uuid);
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A aba Agentes é só da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. Pequenas ajudas
  -- -------------------------------------------------------------------
  execute $ddl$
-- O conteúdo de uma chamada da IA, só quando é um objeto (o resto vira nulo).
create or replace function app.processo_saida(p_ai_run_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when jsonb_typeof(r.output) = 'object' then r.output end
    from public.ai_runs r
   where r.id = p_ai_run_id
$$;
revoke all on function app.processo_saida(bigint) from public, anon, authenticated;
  $ddl$;

  execute $ddl$
-- O primeiro nome de quem é da equipe (perfil).
create or replace function app.processo_quem(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select app.chamado_primeiro_nome(p.full_name) from public.profiles p where p.id = p_user
$$;
revoke all on function app.processo_quem(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A lista dos processos
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.agentes_processos(p_desde timestamptz default null,
                                                    p_ate timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz := coalesce(p_desde, clock_timestamp() - interval '7 days');
  v_ate   timestamptz := coalesce(p_ate, 'infinity'::timestamptz);
  v_hoje  timestamptz := date_trunc('day', clock_timestamp() at time zone 'America/Fortaleza')
                           at time zone 'America/Fortaleza';
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return null;
  end if;
  return jsonb_build_object(
    'gerado_em', clock_timestamp(),
    'clientes', coalesce((
      with atividade as (
        select d.conversation_id as conversa, d.agente, d.comecou_em as em, d.imovel_codigo
          from public.agentes_diario d
         where d.conversation_id is not null and d.situacao <> 'parou'
           and d.comecou_em >= v_desde and d.comecou_em < v_ate
        union all
        select p.conversation_id, 'diretor', p.em, null
          from public.diretor_passagens p
         where p.conversation_id is not null and p.em >= v_desde and p.em < v_ate
        union all
        select m.conversation_id, 'funil', m.em, null
          from public.funil_mudancas m
         where m.origem = 'funil' and m.em >= v_desde and m.em < v_ate
        union all
        select s.conversation_id, 'funil', s.criada_em, null
          from public.funil_sugestoes s
         where s.conversation_id is not null and s.criada_em >= v_desde and s.criada_em < v_ate
      ),
      conversas as (
        select a.conversa, min(a.em) as comeco, max(a.em) as fim, count(*) as n
          from atividade a group by a.conversa
      ),
      escolhidas as (
        select c.*, app.diario_com_quem(c.conversa) as com_quem
          from conversas c
      )
      select jsonb_agg(jsonb_build_object(
               'conversation_id', e.conversa,
               'nome', app.chamado_primeiro_nome(cv.peer_nome),
               'com_quem', e.com_quem,
               'temperatura', fc.temperatura,
               'comeco', e.comeco, 'fim', e.fim, 'passos', e.n,
               'agentes', (select jsonb_agg(x.agente order by x.primeiro)
                             from (select a.agente, min(a.em) as primeiro from atividade a
                                    where a.conversa = e.conversa group by a.agente) x),
               'imoveis', (select jsonb_agg(distinct a.imovel_codigo) from atividade a
                            where a.conversa = e.conversa and a.imovel_codigo is not null),
               'ultima_entrada', cv.last_inbound_at,
               'ultima_saida', cv.last_outbound_at,
               'concluida', (select k.caso from public.corretor_conclusoes k
                              where k.conversation_id = e.conversa and k.resultado = 'concluiu'
                                and k.julgado_em >= coalesce(cv.last_inbound_at, '-infinity'::timestamptz)
                              order by k.julgado_em desc limit 1),
               -- O que o Funil anotou por último (o assunto do processo na lista).
               'funil', (select jsonb_build_object('perfil', x.saida -> 'perfil', 'imoveis', x.saida -> 'imoveis')
                           from (select app.processo_saida(d.ai_run_id) as saida
                                   from public.agentes_diario d
                                  where d.conversation_id = e.conversa and d.tarefa = 'sugerir_passo'
                                    and d.situacao = 'feito'
                                  order by d.comecou_em desc limit 1) x)
             ) order by e.fim desc)
        from escolhidas e
        join public.conversations cv on cv.id = e.conversa
        left join public.funil_clientes fc on fc.conversation_id = e.conversa
       where e.com_quem in ('cliente', 'parceiro')
    ), '[]'::jsonb),
    'mercado', coalesce((
      with trabalho as (
        select c.inicio as em, 'cientista' as agente from public.mercado_coletas c
         where c.inicio >= v_desde and c.inicio < v_ate
        union all
        select m.executado_em, 'cientista' from public.mercado_motor_execucoes m
         where m.executado_em >= v_desde and m.executado_em < v_ate
        union all
        select d.comecou_em, d.agente from public.agentes_diario d
         where d.conversation_id is null and d.situacao <> 'parou'
           and d.comecou_em >= v_desde and d.comecou_em < v_ate
        union all
        select p.em, 'diretor' from public.diretor_passagens p
         where p.conversation_id is null and p.em >= v_desde and p.em < v_ate
      ),
      dias as (
        select (t.em at time zone 'America/Fortaleza')::date as dia, t.agente, t.em from trabalho t
      )
      select jsonb_agg(jsonb_build_object(
               'dia', g.dia, 'comeco', g.comeco, 'fim', g.fim, 'passos', g.n,
               'coleta', exists (select 1 from public.mercado_coletas c
                                  where (c.inicio at time zone 'America/Fortaleza')::date = g.dia),
               'agentes', (select jsonb_agg(x.agente order by x.primeiro)
                             from (select d.agente, min(d.em) as primeiro from dias d
                                    where d.dia = g.dia group by d.agente) x)
             ) order by g.fim desc)
        from (select d.dia, min(d.em) as comeco, max(d.em) as fim, count(*) as n
                from dias d group by d.dia) g
    ), '[]'::jsonb),
    'titulos', coalesce((select jsonb_object_agg(a.codigo, a.titulo) from public.anuncios a), '{}'::jsonb),
    'diretor', jsonb_build_object(
      'hoje', (select count(*) from public.diretor_passagens p where p.em >= v_hoje),
      'ultima', (select jsonb_build_object('em', p.em, 'para', p.para, 'tarefa', p.tarefa, 'quantos', p.quantos)
                   from public.diretor_passagens p order by p.em desc, p.id desc limit 1))
  );
end $$;
comment on function public.agentes_processos(timestamptz, timestamptz) is
  'A aba Agentes (Imova): os processos do período (padrão: 7 dias). Cada conversa com cliente ou parceiro onde um agente trabalhou e cada dia de mercado e anúncios, do mais novo para o mais antigo. Só admin e gestor.';
revoke all on function public.agentes_processos(timestamptz, timestamptz) from public, anon;
grant execute on function public.agentes_processos(timestamptz, timestamptz) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. Uma conversa, passo a passo
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.agentes_processo(p_conversation_id uuid,
                                                   p_desde timestamptz default null,
                                                   p_ate timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz := coalesce(p_desde, clock_timestamp() - interval '7 days');
  v_ate   timestamptz := coalesce(p_ate, 'infinity'::timestamptz);
  v_quem  text;
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return null;
  end if;
  v_quem := app.diario_com_quem(p_conversation_id);
  if v_quem is null or v_quem not in ('cliente', 'parceiro') then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'conversation_id', cv.id,
      'nome', app.chamado_primeiro_nome(cv.peer_nome),
      'com_quem', v_quem,
      'temperatura', fc.temperatura,
      'mensagens', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'em', m.created_at, 'direcao', m.direction, 'autor', m.author_kind, 'tipo', m.type,
                 'quem', app.processo_quem(m.sent_by),
                 'texto', left(coalesce(nullif(m.body, ''), nullif(m.transcript, ''), m.media_nome, ''), 800))
               order by m.created_at, m.id)
          from (select * from public.messages m
                 where m.conversation_id = cv.id and m.created_at >= v_desde and m.created_at < v_ate
                   and m.apagada_em is null and m.reage_a is null
                 order by m.created_at desc limit 200) m
      ), '[]'::jsonb),
      'tarefas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', d.id, 'agente', d.agente, 'tarefa', d.tarefa, 'situacao', d.situacao,
                 'comecou_em', d.comecou_em, 'terminou_em', d.terminou_em,
                 'imovel_codigo', d.imovel_codigo, 'motivo', d.motivo,
                 'saida', case when d.situacao in ('feito', 'nada_a_fazer') then app.processo_saida(d.ai_run_id) end)
               order by d.comecou_em, d.id)
          from public.agentes_diario d
         where d.conversation_id = cv.id and d.situacao <> 'parou'
           and d.comecou_em >= v_desde and d.comecou_em < v_ate
      ), '[]'::jsonb),
      'passagens', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'em', p.em, 'para', p.para, 'tarefa', p.tarefa,
                                            'porque', p.porque, 'quantos', p.quantos) order by p.em, p.id)
          from public.diretor_passagens p
         where p.conversation_id = cv.id and p.em >= v_desde and p.em < v_ate
      ), '[]'::jsonb),
      'decisoes', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'pergunta', x.pergunta,
                                            'escolha', x.escolha, 'texto_decidido', x.texto_decidido,
                                            'valor_decidido', x.valor_decidido,
                                            'decidido_em', x.decidido_em, 'quem', app.processo_quem(x.decidido_por),
                                            'mensagem_id', x.mensagem_id, 'situacao', x.situacao)
               order by x.criado_em)
          from public.ia_decisoes x
         where x.conversation_id = cv.id and x.criado_em >= v_desde and x.criado_em < v_ate
      ), '[]'::jsonb),
      'mudancas', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'em', x.em, 'de', x.de, 'para', x.para,
                                            'pontos', x.pontos, 'motivos', to_jsonb(x.motivos)) order by x.em, x.id)
          from public.funil_mudancas x
         where x.conversation_id = cv.id and x.origem = 'funil' and x.em >= v_desde and x.em < v_ate
      ), '[]'::jsonb),
      'etapas', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'criada_em', s.criada_em, 'situacao', s.situacao,
                                            'texto', s.texto, 'motivo', s.motivo,
                                            'de', (select st.name from public.stages st where st.id = s.de_etapa),
                                            'para', (select st.name from public.stages st where st.id = s.para_etapa),
                                            'decidida_em', s.decidida_em, 'quem', app.processo_quem(s.decidida_por))
               order by s.criada_em, s.id)
          from public.funil_sugestoes s
         where s.conversation_id = cv.id and s.criada_em >= v_desde and s.criada_em < v_ate
      ), '[]'::jsonb),
      'notas', coalesce((
        select jsonb_agg(jsonb_build_object('id', n.id, 'criado_em', n.criado_em, 'situacao', n.situacao,
                                            'decidido_em', n.decidido_em, 'quem', app.processo_quem(n.decidido_por),
                                            'ai_run_id', n.ai_run_id) order by n.criado_em)
          from public.ia_notas_sugeridas n
         where n.conversation_id = cv.id and n.criado_em >= v_desde and n.criado_em < v_ate
      ), '[]'::jsonb),
      'concluida', (select k.caso from public.corretor_conclusoes k
                     where k.conversation_id = cv.id and k.resultado = 'concluiu'
                       and k.julgado_em >= coalesce(cv.last_inbound_at, '-infinity'::timestamptz)
                     order by k.julgado_em desc limit 1),
      'titulos', coalesce((select jsonb_object_agg(a.codigo, a.titulo) from public.anuncios a), '{}'::jsonb)
    )
      from public.conversations cv
      left join public.funil_clientes fc on fc.conversation_id = cv.id
     where cv.id = p_conversation_id
  );
end $$;
comment on function public.agentes_processo(uuid, timestamptz, timestamptz) is
  'A aba Agentes (Imova): uma conversa passo a passo no período (padrão: 7 dias): mensagens, tarefas de cada agente com o conteúdo, passagens do Diretor, decisões dos admins, temperatura, etapas, notas e conclusão. Só admin e gestor; teste e Colaborador recebem nulo.';
revoke all on function public.agentes_processo(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.agentes_processo(uuid, timestamptz, timestamptz) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. Um dia de mercado e anúncios
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.agentes_mercado_do_dia(p_dia date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_de  timestamptz := p_dia::timestamp at time zone 'America/Fortaleza';
  v_ate timestamptz := (p_dia + 1)::timestamp at time zone 'America/Fortaleza';
begin
  if auth.uid() is null or not app.admin_ou_gestor() or p_dia is null then
    return null;
  end if;
  return jsonb_build_object(
    'dia', p_dia,
    'coletas', coalesce((
      select jsonb_agg(jsonb_build_object('fonte', c.fonte, 'situacao', c.situacao, 'quantos', coalesce(c.quantos, 0),
                                          'novos', coalesce(c.novos, 0), 'inicio', c.inicio, 'fim', c.fim)
             order by c.inicio)
        from public.mercado_coletas c where c.inicio >= v_de and c.inicio < v_ate
    ), '[]'::jsonb),
    'estudos', coalesce((
      select jsonb_agg(jsonb_build_object('imovel_codigo', m.imovel_codigo, 'em', m.executado_em,
                                          'vantagens', coalesce(m.n_argumentos, 0)) order by m.executado_em, m.id)
        from public.mercado_motor_execucoes m where m.executado_em >= v_de and m.executado_em < v_ate
    ), '[]'::jsonb),
    -- O retrato de agora: as vantagens que ainda esperam um admin aprovar.
    'esperando', (select jsonb_build_object('vantagens', count(*), 'imoveis', count(distinct a.imovel_codigo),
                                            'desde', min(a.criado_em))
                    from public.mercado_argumentos a where a.status = 'proposto'),
    'passagens', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'em', p.em, 'para', p.para, 'tarefa', p.tarefa,
                                          'porque', p.porque, 'quantos', p.quantos) order by p.em, p.id)
        from public.diretor_passagens p
       where p.conversation_id is null and p.em >= v_de and p.em < v_ate
    ), '[]'::jsonb),
    'tarefas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'agente', d.agente, 'tarefa', d.tarefa, 'situacao', d.situacao,
               'comecou_em', d.comecou_em, 'terminou_em', d.terminou_em, 'motivo', d.motivo,
               'imovel_codigo', coalesce(d.imovel_codigo, an.codigo),
               'titulo', an.titulo,
               'oportunidade', case when op.id is null then null else jsonb_build_object(
                  'bairro', ma.bairro, 'cidade', ma.cidade, 'area', op.area_ref, 'preco', op.preco,
                  'm2', op.m2, 'mediana', op.mediana_parecidos, 'parecidos', op.n_parecidos,
                  'situacao', op.situacao) end,
               'saida', case when d.situacao in ('feito', 'nada_a_fazer') then app.processo_saida(d.ai_run_id) end)
             order by d.comecou_em, d.id)
        from public.agentes_diario d
        -- O público e o roteiro guardam o anúncio na chave; o conselho, no código.
        left join lateral (
          select a.codigo, a.titulo from public.anuncios a
           where a.id = app.uuid_seguro(split_part(d.chave, ':', 2))
              or (d.imovel_codigo is not null and a.codigo = d.imovel_codigo)
           limit 1) an on d.tarefa in ('montar_publico', 'montar_roteiro', 'aconselhar_imovel')
        left join public.mercado_oportunidades op
          on d.tarefa = 'avaliar_oportunidade' and op.id = app.uuid_seguro(split_part(d.chave, ':', 2))
        left join public.mercado_anuncios ma on ma.id = op.anuncio_id
       where d.conversation_id is null and d.situacao <> 'parou'
         and d.comecou_em >= v_de and d.comecou_em < v_ate
    ), '[]'::jsonb),
    'titulos', coalesce((
      select jsonb_object_agg(a.codigo, a.titulo) from public.anuncios a
       where a.codigo in (select m.imovel_codigo from public.mercado_motor_execucoes m
                           where m.executado_em >= v_de and m.executado_em < v_ate)
    ), '{}'::jsonb)
  );
end $$;
comment on function public.agentes_mercado_do_dia(date) is
  'A aba Agentes (Imova): um dia de mercado e anúncios (hora de Natal): coletas, estudos dos imóveis, vantagens esperando aprovação, passagens do Diretor e as tarefas sem conversa com o conteúdo. Só admin e gestor.';
revoke all on function public.agentes_mercado_do_dia(date) from public, anon;
grant execute on function public.agentes_mercado_do_dia(date) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. Tudo o que um agente fez
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.agentes_do_agente(p_agente text,
                                                    p_desde timestamptz default null,
                                                    p_limite int default 120)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desde  timestamptz := coalesce(p_desde, clock_timestamp() - interval '7 days');
  v_limite int := least(greatest(coalesce(p_limite, 120), 1), 300);
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return null;
  end if;
  return jsonb_build_object(
    'agente', p_agente,
    'tarefas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'agente', t.agente, 'tarefa', t.tarefa, 'situacao', t.situacao,
               'comecou_em', t.comecou_em, 'terminou_em', t.terminou_em, 'motivo', t.motivo,
               'imovel_codigo', t.imovel_codigo, 'conversation_id', t.conversation_id,
               'nome', t.nome, 'saida', t.saida) order by t.comecou_em desc, t.id desc)
        from (select d.id, d.agente, d.tarefa, d.situacao, d.comecou_em, d.terminou_em, d.motivo,
                     d.imovel_codigo, d.conversation_id,
                     (select app.chamado_primeiro_nome(c.peer_nome) from public.conversations c
                       where c.id = d.conversation_id) as nome,
                     case when d.situacao = 'feito' then app.processo_saida(d.ai_run_id) end as saida
                from public.agentes_diario d
               where d.agente = p_agente and d.situacao = 'feito' and d.comecou_em >= v_desde
                 and (d.conversation_id is null
                      or app.diario_com_quem(d.conversation_id) in ('cliente', 'parceiro'))
               order by d.comecou_em desc, d.id desc
               limit v_limite) t
    ), '[]'::jsonb),
    'passagens', case when p_agente = 'diretor' then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'em', p.em, 'para', p.para, 'tarefa', p.tarefa,
                                          'porque', p.porque, 'quantos', p.quantos,
                                          'conversation_id', p.conversation_id, 'nome', p.nome)
             order by p.em desc, p.id desc)
        from (select x.*, (select app.chamado_primeiro_nome(c.peer_nome) from public.conversations c
                             where c.id = x.conversation_id) as nome
                from public.diretor_passagens x
               where x.em >= v_desde
                 and (x.conversation_id is null
                      or app.diario_com_quem(x.conversation_id) in ('cliente', 'parceiro'))
               order by x.em desc, x.id desc
               limit v_limite) p
    ), '[]'::jsonb) else '[]'::jsonb end,
    'mudancas', case when p_agente = 'funil' then coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'em', x.em, 'de', x.de, 'para', x.para,
                                          'pontos', x.pontos, 'motivos', to_jsonb(x.motivos),
                                          'conversation_id', x.conversation_id,
                                          'nome', (select app.chamado_primeiro_nome(c.peer_nome)
                                                     from public.conversations c where c.id = x.conversation_id))
             order by x.em desc)
        from public.funil_mudancas x
       where x.origem = 'funil' and x.em >= v_desde
         and app.diario_com_quem(x.conversation_id) in ('cliente', 'parceiro')
    ), '[]'::jsonb) else '[]'::jsonb end,
    'etapas', case when p_agente = 'funil' then coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'criada_em', s.criada_em, 'situacao', s.situacao,
                                          'texto', s.texto, 'motivo', s.motivo,
                                          'de', (select st.name from public.stages st where st.id = s.de_etapa),
                                          'para', (select st.name from public.stages st where st.id = s.para_etapa),
                                          'decidida_em', s.decidida_em, 'quem', app.processo_quem(s.decidida_por),
                                          'conversation_id', s.conversation_id,
                                          'nome', (select app.chamado_primeiro_nome(c.peer_nome)
                                                     from public.conversations c where c.id = s.conversation_id))
             order by s.criada_em desc)
        from public.funil_sugestoes s
       where s.criada_em >= v_desde and s.conversation_id is not null
         and app.diario_com_quem(s.conversation_id) in ('cliente', 'parceiro')
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;
comment on function public.agentes_do_agente(text, timestamptz, int) is
  'A aba Agentes (Imova): tudo o que um agente fez no período (padrão: 7 dias, até 120 tarefas), com o conteúdo; o Diretor traz as passagens, o Funil também as temperaturas e as etapas. Sem teste nem Colaborador. Só admin e gestor.';
revoke all on function public.agentes_do_agente(text, timestamptz, int) from public, anon;
grant execute on function public.agentes_do_agente(text, timestamptz, int) to authenticated;
  $ddl$;
end $imova$;
