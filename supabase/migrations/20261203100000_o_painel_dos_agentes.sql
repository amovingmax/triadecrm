-- =====================================================================
-- A aba Agentes, Etapa 1: o painel (Imova, 03/12/2026)
-- =====================================================================
-- Proposta aprovada pelo dono em 03/12 ("Aprovo, pode começar"): um cartão
-- por agente com o que faz agora, o que fez hoje e na semana, o que entregou,
-- o que deu certo e o que está ESPERANDO A EQUIPE. O escritório animado é a
-- Etapa 2.
--
-- Uma função só, `public.agentes_painel()`, só de LEITURA: junta o diário
-- (20261130160000, com o Funil de 20261130233000) e o que cada agente já
-- guarda nas próprias tabelas. Nada chama o modelo, nada é gravado, e a IA
-- que atende não muda. O banco devolve números e códigos; as frases ficam na
-- tela (`components/agentes/agentes-dados.ts`).
--
-- Teste e treino não contam (`app.diario_com_quem` = 'teste'); as tarefas
-- com o Colaborador também não entram nos números de cliente, como no
-- resumo do diário.
--
-- Quem vê: admin e gestor (`app.admin_ou_gestor()`), como prometido na
-- proposta. Outro papel recebe nulo, e a tela não aparece no menu dele.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: `drop function public.agentes_painel()` e
-- `drop function app.agentes_painel_esperando(text)`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A aba Agentes é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
-- O que cada agente deixou esperando a equipe: no máximo 5 itens, cada um com o
-- endereço da tela onde se resolve. `n` é o total (a lista pode cortar).
create or replace function app.agentes_painel_esperando(p_agente text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with itens as (
    -- Corretor: a pergunta ou proposta que espera os admins, o pedido de visita e a
    -- nota sugerida a partir de uma resposta do aviso.
    select 'decisao' as tipo, d.criado_em as em, app.chamado_primeiro_nome(c.peer_nome) as nome,
           d.tipo as detalhe, '/conversas?cliente=' || d.conversation_id as link
      from public.ia_decisoes d
      join public.conversations c on c.id = d.conversation_id
     where p_agente = 'corretor' and d.situacao in ('aberta', 'consultando')
       and app.diario_com_quem(d.conversation_id) <> 'teste'
    union all
    select 'visita', v.criado_em, app.chamado_primeiro_nome(c.peer_nome), null,
           '/conversas?cliente=' || v.conversation_id
      from public.visita_pedidos v
      join public.conversations c on c.id = v.conversation_id
     where p_agente = 'corretor' and v.situacao = 'pendente'
       and app.diario_com_quem(v.conversation_id) <> 'teste'
    union all
    select 'nota_resposta', max(n.criado_em), null, count(*)::text, '/ia?aba=caderno'
      from public.ia_notas_sugeridas n
     where p_agente = 'corretor' and n.situacao = 'sugerida' and n.origem <> 'acerto'
    having count(*) > 0
    union all
    -- Funil: a mudança de etapa que ele sugeriu e ninguém decidiu.
    select 'etapa', s.criada_em, app.chamado_primeiro_nome(c.peer_nome), null,
           '/conversas?cliente=' || s.conversation_id
      from public.funil_sugestoes s
      join public.conversations c on c.id = s.conversation_id
     where p_agente = 'funil' and s.situacao = 'aberta'
       and app.diario_com_quem(s.conversation_id) <> 'teste'
    union all
    -- Avaliadora: a lição do que deu certo, para alguém guardar ou descartar.
    select 'licao', max(n.criado_em), null, count(*)::text, '/ia?aba=caderno'
      from public.ia_notas_sugeridas n
     where p_agente = 'avaliadora' and n.situacao = 'sugerida' and n.origem = 'acerto'
    having count(*) > 0
    union all
    -- Oportunidades: as melhores de fato e as outras abertas, para decidir se vão atrás.
    select case when (app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean
                then 'melhores' else 'abertas' end,
           max(o.enfileirado_em), null, count(*)::text,
           case when (app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean
                then '/anuncios/oportunidades?aba=melhores' else '/anuncios/oportunidades' end
      from public.mercado_oportunidades o
     where p_agente = 'oportunidades' and o.situacao = 'aberta'
     group by 1, 5
    union all
    -- Prospecção: quem da base combina com um anúncio e ainda não foi chamado, e os
    -- terrenos grandes com construtoras para ligar e nenhuma ficha criada.
    select 'combina', max(k.criado_em), a.codigo, count(*)::text, '/anuncios/' || a.id
      from public.anuncio_publico_combina k
      join public.anuncios a on a.id = k.anuncio_id
     where p_agente = 'prospeccao' and k.situacao = 'aberta'
       and (select x.contato_em from app.publico_acerto(k.id) x) is null
     group by a.id, a.codigo
    union all
    select 'construtoras', r.feito_em, a.codigo, null, '/anuncios/' || a.id
      from public.terreno_roteiro r
      join public.anuncios a on a.id = r.anuncio_id
     where p_agente = 'prospeccao' and r.situacao = 'pronto' and app.terreno_grande(a.id)
       and not exists (select 1 from public.terreno_compradoras t
                        where t.anuncio_id = a.id and t.situacao = 'ficha')
  )
  select jsonb_build_object(
           'n', (select count(*) from itens),
           'itens', coalesce((select jsonb_agg(jsonb_build_object('tipo', i.tipo, 'nome', i.nome,
                                                                  'detalhe', i.detalhe, 'link', i.link)
                                               order by i.ordem)
                                from (select x.*, row_number() over (order by
                                               case x.tipo when 'melhores' then 0 when 'decisao' then 1
                                                           when 'visita' then 2 else 3 end,
                                               x.em desc nulls last) as ordem
                                        from itens x) i
                               where i.ordem <= 5), '[]'::jsonb))
$$;
revoke all on function app.agentes_painel_esperando(text) from public, anon, authenticated;

create or replace function public.agentes_painel()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_agora  timestamptz := clock_timestamp();
  v_semana timestamptz := clock_timestamp() - interval '7 days';
  v_hoje   timestamptz := date_trunc('day', clock_timestamp() at time zone 'America/Fortaleza')
                            at time zone 'America/Fortaleza';
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return null;
  end if;

  return (
    with t as (
      -- O diário dos últimos 7 dias, sem teste e sem treino.
      select x.* from app.diario_tudo(least(v_semana, v_hoje), 'infinity') x
       where x.com_quem is distinct from 'teste'
    ), c as (
      -- O que conta como trabalho: sem conversa, com cliente ou com parceiro.
      select * from t where t.com_quem is null or t.com_quem in ('cliente', 'parceiro')
    ), corretor_res as (
      -- O resultado das mensagens do Corretor aos clientes, na semana.
      select r ->> 'tipo' as tipo, count(distinct c.conversation_id) as n
        from c
        cross join lateral jsonb_array_elements(app.diario_resultados(c.diario_id)) r
       where c.agente = 'corretor' and c.diario_id is not null and c.com_quem = 'cliente'
         and c.comecou_em >= v_semana
       group by 1
    ), temperatura as (
      select f.temperatura, count(*) as n
        from public.funil_clientes f
       where app.diario_com_quem(f.conversation_id) = 'cliente'
       group by 1
    ), base as (
      select a.agente, a.ordem,
             (select count(*) from t f where f.agente = a.agente and f.situacao = 'fazendo') as agora,
             (select jsonb_build_object('tarefa', u.tarefa, 'situacao', u.situacao, 'em', u.terminou_em)
                from t u where u.agente = a.agente and u.terminou_em is not null
               order by u.terminou_em desc, u.id desc limit 1) as ultima,
             (select jsonb_build_object('feitas', count(*) filter (where h.situacao = 'feito'),
                                        'erros', count(*) filter (where h.situacao in ('erro', 'parou')))
                from c h where h.agente = a.agente and h.comecou_em >= v_hoje) as hoje,
             (select jsonb_build_object('feitas', count(*) filter (where s.situacao = 'feito'),
                                        'erros', count(*) filter (where s.situacao in ('erro', 'parou')))
                from c s where s.agente = a.agente and s.comecou_em >= v_semana) as semana,
             -- O último erro da semana: a tela diz "com problema" quando ele é o mais recente.
             (select max(coalesce(e.terminou_em, e.comecou_em)) from c e
               where e.agente = a.agente and e.situacao in ('erro', 'parou') and e.comecou_em >= v_semana) as ultimo_erro
        from (values ('corretor', 1), ('funil', 2), ('oportunidades', 3), ('prospeccao', 4),
                     ('avaliadora', 5), ('cientista', 6)) a (agente, ordem)
    )
    select jsonb_build_object(
             'gerado_em', v_agora,
             'agentes', jsonb_agg(jsonb_build_object(
               'agente', b.agente,
               'agora', b.agora,
               'ultima', b.ultima,
               'hoje', b.hoje,
               'semana', b.semana,
               'ultimo_erro', b.ultimo_erro,
               'entregas', case b.agente
                 when 'corretor' then jsonb_build_object(
                   'respostas', (select count(*) from c where c.agente = 'corretor' and c.situacao = 'feito'
                                    and c.com_quem = 'cliente' and c.comecou_em >= v_semana
                                    and c.tarefa in ('responder', 'retomar', 'responder_decisao')
                                    and app.diario_fala(c.motivo) = 'conversa'),
                   'conselhos', (select count(*) from c where c.agente = 'corretor' and c.situacao = 'feito'
                                    and c.comecou_em >= v_semana and c.tarefa = 'aconselhar_imovel'),
                   'passagens', (select count(*) from c where c.agente = 'corretor' and c.situacao = 'feito'
                                    and c.comecou_em >= v_semana and c.tarefa = 'resumir_passagem'))
                 when 'funil' then jsonb_build_object(
                   'lidas', (select count(*) from c where c.agente = 'funil' and c.situacao = 'feito'
                                and c.comecou_em >= v_semana and c.tarefa = 'ler_conversa'),
                   'quentes', coalesce((select n from temperatura where temperatura = 'quente'), 0),
                   'mornos', coalesce((select n from temperatura where temperatura = 'morno'), 0),
                   'frios', coalesce((select n from temperatura where temperatura = 'frio'), 0),
                   'sugestoes', (select count(*) from c where c.agente = 'funil' and c.situacao = 'feito'
                                    and c.comecou_em >= v_semana and c.tarefa in ('sugerir_etapa', 'sugerir_passo')))
                 when 'oportunidades' then jsonb_build_object(
                   'olhadas', (select count(*) from c where c.agente = 'oportunidades' and c.situacao = 'feito'
                                  and c.comecou_em >= v_semana),
                   'abertas', (select count(*) from public.mercado_oportunidades o where o.situacao = 'aberta'),
                   'descartadas_ia', (select count(*) from public.mercado_oportunidades o
                                       where o.situacao = 'descartada_ia'))
                 when 'prospeccao' then jsonb_build_object(
                   'publicos', (select count(*) from public.anuncio_publico p where p.situacao = 'pronto'),
                   'combinam', (select count(*) from public.anuncio_publico_combina k where k.situacao = 'aberta'),
                   'roteiros', (select count(*) from public.terreno_roteiro r where r.situacao = 'pronto'),
                   'construtoras', (select count(distinct m.grupo) from public.compradoras m where m.ativa))
                 when 'avaliadora' then jsonb_build_object(
                   'atendimentos', (select count(*) from c where c.agente = 'avaliadora' and c.situacao = 'feito'
                                       and c.comecou_em >= v_semana and c.tarefa = 'avaliar_atendimento'),
                   'acertos_olhados', (select count(*) from c where c.agente = 'avaliadora' and c.situacao = 'feito'
                                          and c.comecou_em >= v_semana and c.tarefa = 'aprender_acerto'))
                 when 'cientista' then jsonb_build_object(
                   'coletas', (select count(*) from c where c.agente = 'cientista' and c.tarefa = 'coletar'
                                  and c.situacao = 'feito' and c.comecou_em >= v_semana),
                   'novos', (select coalesce(sum((c.numeros ->> 'novos')::int), 0) from c
                              where c.agente = 'cientista' and c.tarefa = 'coletar' and c.comecou_em >= v_semana),
                   'estudos', (select count(*) from c where c.agente = 'cientista' and c.tarefa = 'estudar_imovel'
                                  and c.comecou_em >= v_semana))
               end,
               'acertos', case b.agente
                 when 'corretor' then jsonb_build_object(
                   'responderam', coalesce((select n from corretor_res where tipo = 'cliente_respondeu'), 0),
                   'pediram_visita', coalesce((select n from corretor_res where tipo = 'pediu_visita'), 0),
                   'visitas', coalesce((select n from corretor_res where tipo = 'visita_marcada'), 0),
                   'propostas', coalesce((select n from corretor_res where tipo = 'fez_proposta'), 0))
                 when 'funil' then jsonb_build_object(
                   -- Esquentou na semana: frio → morno/quente, morno → quente.
                   'esquentaram', (select count(distinct m.conversation_id) from public.funil_mudancas m
                                    where m.em >= v_semana
                                      and app.diario_com_quem(m.conversation_id) = 'cliente'
                                      and ((m.de = 'frio' and m.para in ('morno', 'quente'))
                                           or (m.de = 'morno' and m.para = 'quente'))))
                 when 'oportunidades' then jsonb_build_object(
                   'vamos_atras', (select count(*) from public.mercado_oportunidades o where o.situacao = 'vamos_atras'),
                   'captados', (select count(*) from public.mercado_oportunidades o where o.situacao = 'captado'))
                 when 'prospeccao' then jsonb_build_object(
                   'responderam', (select count(*) from public.anuncio_publico_combina k
                                    cross join lateral app.publico_acerto(k.id) x
                                    where x.respondeu_em is not null),
                   'fichas', (select count(*) from public.terreno_compradoras t where t.situacao = 'ficha'))
                 when 'avaliadora' then jsonb_build_object(
                   'licoes', (select count(*) from public.ia_notas_sugeridas n
                               where n.origem = 'acerto' and n.situacao in ('sugerida', 'guardada')),
                   'guardadas', (select count(*) from public.ia_notas_sugeridas n
                                  where n.origem = 'acerto' and n.situacao = 'guardada'))
                 when 'cientista' then jsonb_build_object(
                   'vantagens', (select coalesce(sum((c.numeros ->> 'vantagens')::int), 0) from c
                                  where c.agente = 'cientista' and c.tarefa = 'estudar_imovel'
                                    and c.comecou_em >= v_semana))
               end,
               'esperando', case when b.agente = 'cientista'
                                 then jsonb_build_object('n', 0, 'itens', '[]'::jsonb)
                                 else app.agentes_painel_esperando(b.agente) end
             ) order by b.ordem))
      from base b
  );
end $$;
comment on function public.agentes_painel() is
  'A aba Agentes (Imova, 03/12/2026): por agente, o que faz agora, a última tarefa, quantas fez e quantas deram erro hoje e nos últimos 7 dias, o que entregou, o que deu certo e o que espera a equipe (até 5 itens, com o endereço). Só leitura; sem teste e treino. Admin e gestor; outro papel recebe nulo.';
revoke all on function public.agentes_painel() from public, anon;
grant execute on function public.agentes_painel() to authenticated;
  $ddl$;
end
$imova$;
