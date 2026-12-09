-- =====================================================================
-- Ninguém fica sem volta (Imova, 09/12/2026)
-- =====================================================================
-- Pedido do dono (09/12), depois da varredura do CRM: "pode, começa pelo 1"
-- ("tem cliente ficando sem resposta").
--
-- O QUE A VARREDURA ACHOU (produção, 09/12):
--   * a Ana Maria perguntou as medidas do TE0006 em 01/12 às 9h; a IA disse
--     "Vou verificar as medidas do terreno e já te retorno" e passou a conversa.
--     Ninguém respondeu em 8 dias;
--   * o aviso no celular sai aos 15 e aos 60 minutos de expediente e nunca mais;
--   * o "Precisa de você" do Meu dia mostrava a passagem só por 7 dias;
--   * a lista do Meu dia (`app.conversas_esperando_gente`) contava a fala da IA
--     ao passar como resposta: a Ana Maria nunca entrou nela;
--   * a tarefa "A IA passou o cliente para você" ficava aberta para sempre,
--     mesmo depois da resposta (12 das 38 tarefas abertas, todas vencidas);
--   * o cabeçalho da conversa dizia "esperando a gente" em 26 conversas, pela
--     coluna `conversations.status`, que não é mantida; só 4 esperavam.
--
-- A REGRA ÚNICA é a de `app.esperas_de_resposta` (11/11 e 30/11): o cliente
-- escreveu e ninguém da equipe nem a IA respondeu depois; a fala da IA ao
-- passar a conversa promete um retorno, não responde; concluída e teste ficam
-- de fora. Esta migração faz o resto do CRM seguir a mesma regra:
--
--   1. `app.conversas_esperando_gente` (lista do Meu dia, resumo do celular):
--      a fala da passagem deixa de contar como resposta;
--   2. `public.meu_dia_painel`, "Precisa de você": todo cliente que espera,
--      sem o corte de 7 dias, o mais antigo primeiro, e só depois as tarefas;
--   3. o aviso repete: depois dos 60 minutos, de novo a cada 4 horas de
--      expediente (`primeira_resposta.repetir_min` = 240) para admin e gestor,
--      no celular (`app.avisos_push_varrer_espera`) e no computador
--      (`app.esperas_da_pessoa` ganha `rodada`), até alguém responder;
--   4. a tarefa "A IA passou o cliente para você" fecha sozinha quando alguém
--      responde (`app.passagens_respondidas_fechar`, a cada 5 minutos, e uma
--      vez agora para as que já foram respondidas);
--   5. `public.conversa_esperando_desde(conversa)`: o cabeçalho da conversa
--      pergunta ao banco em vez de ler a coluna velha.
--
-- O WhatsApp não é tocado: nada aqui manda mensagem a cliente nem muda a IA.
-- Na KOMUNE não faz nada.
--
-- COMO DESLIGAR SÓ A REPETIÇÃO DO AVISO:
--   update public.app_settings set value = value - 'repetir_min'
--    where key = 'primeira_resposta';
-- COMO DESFAZER: reaplicar as definições anteriores (conversas_esperando_gente
-- de 20261117210000; meu_dia_painel de 20261117221000; avisos_push_varrer_espera,
-- esperas_da_pessoa e esperas_para_avisar de 20261111200000) e:
--   select cron.unschedule('passagens_respondidas_fechar');
--   drop function app.passagens_respondidas_fechar();
--   drop function public.conversa_esperando_desde(uuid);
--   update public.app_settings set value = value - 'repetir_min' where key = 'primeira_resposta';
--   (as tarefas fechadas ficam fechadas: `completed_at` de 09/12 em diante.)
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Ninguém fica sem volta é só da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 0. A repetição do aviso: a cada 4 horas de expediente depois da 1ª hora
  -- -------------------------------------------------------------------
  update public.app_settings
     set value = value || '{"repetir_min": 240}'::jsonb
   where key = 'primeira_resposta'
     and not (value ? 'repetir_min');

  -- -------------------------------------------------------------------
  -- 1. A lista do Meu dia: a promessa não é resposta
  -- -------------------------------------------------------------------
  execute $ddl$
CREATE OR REPLACE FUNCTION app.conversas_esperando_gente(p_de_quem uuid DEFAULT NULL::uuid)
 RETURNS TABLE(conversation_id uuid, de_quem uuid, organization_id uuid, deal_id uuid, desde timestamp with time zone, janela_expira_em timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- QUEM O SETOR INDICA, RESOLVIDO UMA VEZ POR SETOR E NÃO POR CONVERSA.
  -- `app.setor_quem_recebe` conta as conversas abertas de cada membro do setor
  -- para achar o menos carregado, e por linha ela é a conta mais cara desta
  -- função: medido em 28/09/2026, com um perfil desativado e 3.000 conversas
  -- esperando, são 386 ms dos 912 ms da chamada inteira. `materialized` porque
  -- sem ele o planejador pode embutir o CTE e trazer a chamada de volta para
  -- dentro do laço.
  with quem_recebe as materialized (
    select s.id as setor_id, app.setor_quem_recebe(s.id) as quem from public.setores s
  ),
  -- O PRÉ-FILTRO BARATO, NUM CTE MATERIALIZADO — e o `materialized` é o ponto.
  -- `where` não é ordem de execução: o planejador ordena os filtros pelo custo
  -- que ELE estima, e estimava `app.wa_motivo_de_recusa` (função definer, custo
  -- padrão) como mais barata que este OR com subplano — 236 ms para devolver
  -- zero linha. Com a cerca, as quatro linhas abaixo varrem a tabela em 0,3 ms.
  --
  -- O recorte é um SUPERCONJUNTO: `p_de_quem` só vale de verdade no WHERE de
  -- fora, depois do coalesce, porque conversa de perfil desativado cai para quem
  -- o setor indica e só então se sabe de quem ela é. Com `p_de_quem` nulo (a
  -- chamada de admin/gestor/sdr, desde 28/09/2026) o OR inteiro some e o CTE
  -- passa a ser a varredura de todas as conversas vivas — é este o custo que o
  -- cabeçalho manda vigiar.
  candidatas as materialized (
    select c.id, c.assignee_id, c.setor_id, c.organization_id, c.contact_id,
           c.peer_phone_e164, c.deal_id,
           c.last_inbound_at, c.last_outbound_at, c.window_expires_at
      from public.conversations c
     where c.last_inbound_at is not null
       and c.status <> 'resolvida'
       and (c.snoozed_until is null or c.snoozed_until <= now())
       -- CONCLUÍDA SAI DAQUI, só na Imova (03/11/2026): quem concluiu disse "não
       -- há o que fazer". Se o contato escrever, o gatilho a traz de volta.
       and (c.arquivada_em is null or not (select app.concluir_ligado()))
       and (p_de_quem is null
            or c.assignee_id = p_de_quem
            or not exists (select 1 from public.profiles p
                            where p.id = c.assignee_id and p.is_active))
  )
  -- UMA LINHA POR FICHA, E AGORA POR FICHA DE VERDADE. Uma organização pode ter
  -- dois fios (dois telefones, ou WhatsApp e Instagram) e os dois devolvem o
  -- MESMO deal_id: sem o distinct on, a tela renderiza duas linhas idênticas com
  -- a mesma chave de React.
  --
  -- MUDOU EM 28/09/2026 (ADR-17): `de_quem` SAIU da chave. Enquanto a função só
  -- era chamada com filtro, deduplicar dentro de cada pessoa dava no mesmo —
  -- `de_quem` era constante. Sem filtro não é: dois fios da mesma ficha
  -- endereçados a pessoas diferentes voltariam a render duas linhas, que é
  -- exatamente o que o distinct on veio impedir. Fica a que espera há mais tempo.
  select distinct on (coalesce(q.organization_id, q.conversation_id))
         q.conversation_id, q.de_quem, q.organization_id, q.deal_id, q.desde, q.janela_expira_em
    from (
      select c.id as conversation_id,
             -- DE QUEM É O ITEM. Nada é escrito: é o assignee_id que a conversa
             -- JÁ tem (o "Atendendo" da tela de Conversas), com o mesmo coalesce
             -- que public.wa_enviar_modelo usa no nascimento. Perfil desativado
             -- cai para quem o setor indica — senão a conversa de quem saiu da
             -- empresa some, que é a 20261002150000 com outro nome.
             coalesce((select p.id from public.profiles p
                        where p.id = c.assignee_id and p.is_active),
                      sa.quem) as de_quem,
             c.organization_id,
             coalesce(c.deal_id, app.wa_negocio_da_ficha(c.organization_id)) as deal_id,
             c.last_inbound_at   as desde,
             c.window_expires_at as janela_expira_em
        from candidatas c
        left join quem_recebe sa on sa.setor_id = c.setor_id
       -- A ÚLTIMA PALAVRA É DO LEAD. As duas primeiras linhas respondem quase
       -- tudo e são baratas; o `not exists` só roda no caso ambíguo.
       --
       -- `<` ESTRITO, e é a trava que impede a pessoa de atropelar o robô: a
       -- introdução demora 8 a 14 s para SAIR, mas a linha dela nasce na mesma
       -- transação da entrada e app.messages_after_write grava last_outbound_at
       -- junto. Em teste os dois carimbos ficam iguais; em produção o carimbo da
       -- Meta é ANTERIOR. Nos dois casos a conversa fica de fora, que é a mesma
       -- leitura do `>=` da regra (2) de app.wa_introduzir.
       where (c.last_outbound_at is null
              or c.last_outbound_at < c.last_inbound_at
              or not exists (
                   select 1 from public.messages x
                    where x.conversation_id = c.id
                      and x.direction = 'out'::app.msg_direction
                      and x.status <> 'failed'::app.msg_status
                      and x.created_at >= c.last_inbound_at
                      -- A AUSÊNCIA NÃO É RESPOSTA: ela avisa que estamos fora do
                      -- horário e não cria tarefa nenhuma. Se contasse, quem
                      -- escreve às 21h40 sumia e ninguém o via de manhã. Os dois
                      -- coalesce com sentinelas DIFERENTES são necessários: sem
                      -- eles, num banco sem o modelo da ausência, texto livre de
                      -- gente (template_id nulo) deixaria de contar.
                      and coalesce(x.template_id, -1) <> coalesce(app.wa_modelo_ausencia(), -2)
                      -- MENSAGEM QUE NÃO SAIU NÃO RESPONDEU NINGUÉM. Com o
                      -- worker parado, contar o queued esconderia o lead PARA
                      -- SEMPRE. Os 15 min cobrem com folga os 8 a 14 s da
                      -- introdução.
                      and (x.status <> 'queued'::app.msg_status
                           or x.created_at > now() - interval '15 minutes')
                      -- A PROMESSA NÃO É RESPOSTA (09/12/2026, a mesma regra de
                      -- app.esperas_de_resposta desde 30/11): a fala da IA ao
                      -- passar a conversa ("vou verificar e já te retorno") deixava
                      -- o cliente fora do Meu dia para sempre.
                      and not exists (select 1 from public.ia_respostas p
                                       where p.message_id = x.id
                                         and p.acao = 'passou_para_pessoa')))
         -- SUPRESSÃO PELO TELEFONE, e não só pela ficha. app.is_suppressed_target
         -- devolve false quando organização e contato são nulos, que é exatamente
         -- a conversa de fora da base. Quem vê o número é wa_motivo_de_recusa.
         and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
    ) q
   where p_de_quem is null or q.de_quem = p_de_quem
   order by coalesce(q.organization_id, q.conversation_id), q.desde
$function$;
$ddl$;

  -- -------------------------------------------------------------------
  -- 2. O painel do dia: todo cliente que espera, primeiro
  -- -------------------------------------------------------------------
  execute $ddl$
CREATE OR REPLACE FUNCTION public.meu_dia_painel(p_periodo text DEFAULT 'hoje'::text, p_pessoa uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_alvo    uuid;
  v_tudo    boolean;
  v_periodo text := case when p_periodo in ('hoje', 'semana', 'mes') then p_periodo else 'hoje' end;
  v_hoje    date := (now() at time zone 'America/Fortaleza')::date;
  v_dei     date;
  v_dias    int;
  v_pontos  int;
  v_de      timestamptz;
  v_fim     timestamptz;
  v_ade     timestamptz;
  v_afim    timestamptz;
  v_dia0    timestamptz := (v_hoje::timestamp at time zone 'America/Fortaleza');
  v_amanha  timestamptz := ((v_hoje + 1)::timestamp at time zone 'America/Fortaleza');
  v_mes     timestamptz := (date_trunc('month', v_hoje)::timestamp at time zone 'America/Fortaleza');
  v_fora    uuid[] := array_remove(app.ia_conversas_de_teste() || app.ia_conversa_de_treino(), null);
  v_numeros jsonb;
  v_ia      jsonb;
  v_leads   jsonb;
  v_imoveis jsonb;
  v_agenda  jsonb;
  v_precisa jsonb;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;
  v_alvo := coalesce(p_pessoa, v_uid);
  if v_alvo <> v_uid and not app.is_manager() then
    raise exception 'Só a gestão vê o dia de outra pessoa' using errcode = '42501';
  end if;
  v_tudo := coalesce(app.sees_all(), false);

  -- O período e o anterior, para a comparação. "Semana" é os últimos 7 dias, e o
  -- anterior os 7 de antes; "mês" é do dia 1 até hoje, e o anterior os mesmos
  -- dias do mês passado.
  if v_periodo = 'semana' then
    v_dei := v_hoje - 6;
  elsif v_periodo = 'mes' then
    v_dei := date_trunc('month', v_hoje)::date;
  else
    v_dei := v_hoje;
  end if;
  v_dias   := v_hoje - v_dei + 1;
  v_pontos := case when v_periodo = 'mes' then greatest(v_dias, 7) else 7 end;
  v_de     := (v_dei::timestamp at time zone 'America/Fortaleza');
  v_fim    := v_amanha;
  if v_periodo = 'mes' then
    v_ade := ((v_dei - interval '1 month')::date::timestamp at time zone 'America/Fortaleza');
  else
    v_ade := ((v_dei - v_dias)::timestamp at time zone 'America/Fortaleza');
  end if;
  v_afim := v_ade + make_interval(days => v_dias);

  -- ===================================================================
  -- 1. Os números (empresa inteira)
  -- ===================================================================
  if v_tudo then
    with clientes as (
      select c.id, c.created_at
        from public.conversations c
        left join public.organizations o on o.id = c.organization_id
       where c.id is distinct from app.ia_conversa_de_treino()
         and c.last_inbound_at is not null
         and (o.id is null or o.kind::text <> 'fornecedor')
    ),
    visitas as (
      select r.criada_em, r.marcada_por,
             coalesce(r.conversation_id::text, r.organization_id::text, r.id::text) as quem
        from public.reunioes r
       where r.estado <> 'cancelada'
         and r.conversation_id is distinct from app.ia_conversa_de_treino()
    ),
    fechados as (
      select d.id, d.won_at, d.owner_id, d.organization_id
        from public.deals d
        join public.pipelines p on p.id = d.pipeline_id and p.slug = 'produtor'
       where d.won_at is not null
    ),
    dias as (
      select (v_hoje - g)::date as dia,
             ((v_hoje - g)::timestamp at time zone 'America/Fortaleza') as de,
             ((v_hoje - g + 1)::timestamp at time zone 'America/Fortaleza') as ate
        from generate_series(0, v_pontos - 1) g
    )
    select jsonb_build_object(
      'leads', jsonb_build_object(
        'agora', (select count(*) from clientes c where c.created_at >= v_de and c.created_at < v_fim),
        'antes', (select count(*) from clientes c where c.created_at >= v_ade and c.created_at < v_afim),
        'serie', (select jsonb_agg((select count(*) from clientes c where c.created_at >= d.de and c.created_at < d.ate)
                                   order by d.dia) from dias d)),
      'visitas', jsonb_build_object(
        'agora', (select count(distinct v.quem) from visitas v where v.criada_em >= v_de and v.criada_em < v_fim),
        'antes', (select count(distinct v.quem) from visitas v where v.criada_em >= v_ade and v.criada_em < v_afim),
        'pela_ia', (select count(*) from visitas v where v.marcada_por = 'robo'
                     and v.criada_em >= v_de and v.criada_em < v_fim),
        'serie', (select jsonb_agg((select count(distinct v.quem) from visitas v where v.criada_em >= d.de and v.criada_em < d.ate)
                                   order by d.dia) from dias d)),
      'fechados', jsonb_build_object(
        'agora', (select count(*) from fechados f where f.won_at >= v_de and f.won_at < v_fim),
        'antes', (select count(*) from fechados f where f.won_at >= v_ade and f.won_at < v_afim),
        'no_mes', (select count(*) from fechados f where f.won_at >= v_mes and f.won_at < v_amanha),
        'meta_mes', app.imova_numero(app.relatorio_imova_premissas() ->> 'meta_mes'),
        'ultimo', (select jsonb_build_object('nome', o.name, 'por', app.primeiro_nome(f.owner_id), 'quando', f.won_at)
                     from fechados f left join public.organizations o on o.id = f.organization_id
                    order by f.won_at desc limit 1)),
      'dias', (select jsonb_agg(d.dia order by d.dia) from dias d))
      into v_numeros;

    -- =================================================================
    -- 2. A IA no período
    -- =================================================================
    select jsonb_build_object(
      'conversas', (select count(distinct x.conversation_id) from public.ia_respostas x
                     where x.criada_em >= v_de and x.criada_em < v_fim
                       and x.acao in ('respondeu', 'marcou_visita', 'passou_para_pessoa', 'retomou')
                       and not (x.conversation_id = any (v_fora))),
      'visitas', (select count(*) from public.reunioes r
                   where r.marcada_por = 'robo' and r.estado <> 'cancelada'
                     and r.criada_em >= v_de and r.criada_em < v_fim
                     and not (coalesce(r.conversation_id, '00000000-0000-0000-0000-000000000000'::uuid) = any (v_fora))),
      'passadas', (select count(*) from public.ia_respostas x
                    where x.acao = 'passou_para_pessoa' and x.criada_em >= v_de and x.criada_em < v_fim
                      and not (x.conversation_id = any (v_fora))),
      'atendendo', (select count(*) from public.ia_atendimento a
                     where a.estado = 'atendendo' and not (a.conversation_id = any (v_fora))),
      'eventos', coalesce((
        select jsonb_agg(e.j order by e.quando desc)
          from (
            select x.criada_em as quando,
                   jsonb_build_object(
                     'quando', x.criada_em,
                     'acao', x.acao,
                     'nome', split_part(coalesce(nullif(trim(o.name), ''), nullif(trim(c.peer_nome), ''), 'Cliente'), ' ', 1),
                     'caminho', app.caminho_da_conversa(c.id),
                     'motivo', x.detalhes ->> 'motivo',
                     'visita_em', r.inicio,
                     'codigo', vi.codigo) as j
              from public.ia_respostas x
              join public.conversations c on c.id = x.conversation_id
              left join public.organizations o on o.id = c.organization_id
              left join public.reunioes r
                on x.acao = 'marcou_visita'
               and (x.detalhes #>> '{reuniao,reuniao_id}') ~ '^[0-9a-fA-F-]{36}$'
               and r.id = (x.detalhes #>> '{reuniao,reuniao_id}')::uuid
              left join public.visita_imoveis vi on vi.task_id = r.task_id
             where x.acao in ('passou_para_pessoa', 'marcou_visita', 'retomou')
               and x.criada_em >= least(v_de, now() - interval '24 hours')
               and not (x.conversation_id = any (v_fora))
             order by x.criada_em desc
             limit 4) e), '[]'::jsonb))
      into v_ia;

    -- =================================================================
    -- 3. Os leads novos do período (até 6) e de onde vieram
    -- =================================================================
    select coalesce(jsonb_agg(l.j order by l.criada desc), '[]'::jsonb)
      into v_leads
      from (
        select c.created_at as criada,
               jsonb_build_object(
                 'conversation_id', c.id,
                 'nome', coalesce(nullif(trim(o.name), ''), nullif(trim(c.peer_nome), ''), 'Cliente sem nome'),
                 'caminho', app.caminho_da_conversa(c.id),
                 'chegou', c.created_at,
                 'canal', ch.canal,
                 'subcanal', coalesce(ch.subcanal_marcado, ch.subcanal_automatico),
                 'codigo', ch.codigo_do_anuncio,
                 'interesse', case when an.id is not null then concat_ws(' · ', an.tipo, an.bairro) end,
                 'situacao', case
                   when exists (select 1 from public.reunioes r
                                 where r.estado <> 'cancelada'
                                   and (r.conversation_id = c.id
                                        or (c.organization_id is not null and r.organization_id = c.organization_id)))
                     then 'visita'
                   when ia.estado = 'atendendo' then 'ia'
                   when ia.passada_para is not null then 'equipe'
                   when c.last_inbound_at > coalesce(c.last_outbound_at, '-infinity'::timestamptz) then 'esperando'
                   else 'conversando' end) as j
          from public.conversations c
          left join public.organizations o on o.id = c.organization_id
          left join public.ia_atendimento ia on ia.conversation_id = c.id
          left join lateral (select h.* from public.chegadas h where h.conversation_id = c.id
                              order by h.inicio_em desc limit 1) ch on true
          left join lateral (select a.id, a.tipo, a.bairro from public.anuncios a
                              where ch.codigo_do_anuncio is not null
                                and lower(a.codigo) like lower(ch.codigo_do_anuncio) || '%'
                                and a.excluido_em is null
                              limit 1) an on true
         where c.created_at >= v_de and c.created_at < v_fim
           and c.id is distinct from app.ia_conversa_de_treino()
           and c.last_inbound_at is not null
           and (o.id is null or o.kind::text <> 'fornecedor')
         order by c.created_at desc
         limit 6) l;

    -- =================================================================
    -- 4. Os imóveis em alta: mais interessados nos últimos 7 dias
    -- =================================================================
    select coalesce(jsonb_agg(jsonb_build_object(
             'codigo', x.codigo, 'titulo', x.titulo, 'bairro', x.bairro, 'tipo', x.tipo,
             'interessados', x.total, 'foto', f.caminho, 'anuncio_id', a.id) order by x.total desc, x.muito desc), '[]'::jsonb)
      into v_imoveis
      from (select * from app.imova_ranking_imoveis(now() - interval '7 days', now()) r
             where r.total > 0 order by r.total desc, r.muito desc limit 3) x
      left join lateral (select a2.id from public.anuncios a2
                          where a2.codigo = x.codigo and a2.excluido_em is null limit 1) a on true
      left join lateral (select ff.caminho from public.anuncio_fotos ff
                          where ff.anuncio_id = a.id order by ff.posicao limit 1) f on true;
  end if;

  -- ===================================================================
  -- 5. A agenda de hoje da pessoa: visitas e reuniões, com o imóvel e a foto
  -- ===================================================================
  select coalesce(jsonb_agg(g.j order by g.quando, g.id), '[]'::jsonb)
    into v_agenda
    from (
      select t.id, t.due_at as quando,
             jsonb_build_object(
               'task_id', t.id,
               'quando', t.due_at,
               'tipo', t.kind,
               'titulo', t.title,
               'feito', t.status = 'done'::app.task_status,
               'cliente', coalesce(o.name, r.titulo, t.title),
               'organization_id', t.organization_id,
               'caminho', case when cv.id is not null then app.caminho_da_conversa(cv.id)
                               when o.id is not null then '/parceiros/' || o.id end,
               'local', r.local,
               'imovel', case when coalesce(vi.codigo, a.codigo) is not null then jsonb_build_object(
                   'codigo', coalesce(a.codigo, vi.codigo),
                   'titulo', a.titulo,
                   'tipo', a.tipo,
                   'bairro', a.bairro,
                   'cidade', a.cidade,
                   'endereco', coalesce(nullif(trim(vi.endereco), ''),
                                        nullif(concat_ws(', ', nullif(trim(concat_ws(' ', a.endereco, a.numero)), ''),
                                                         a.bairro, a.cidade), '')),
                   'foto', f.caminho) end,
               'confirmacao', case
                   when l.resposta = 'confirmou' or r.estado = 'confirmada' then 'confirmou'
                   when l.resposta = 'remarcar' then 'remarcar'
                   when l.situacao = 'enviado' then 'aguardando' end,
               'marcada_por', case when r.marcada_por = 'robo' or t.origin = 'ai' then 'ia'
                                   when t.origin = 'calendly' then 'calendly' end) as j
        from public.tasks t
        left join public.organizations o on o.id = t.organization_id
        left join public.visita_imoveis vi on vi.task_id = t.id
        left join lateral (select a2.* from public.anuncios a2
                            where (vi.anuncio_id is not null and a2.id = vi.anuncio_id)
                               or (vi.anuncio_id is null and vi.codigo is not null and a2.codigo = vi.codigo
                                   and a2.excluido_em is null)
                            limit 1) a on true
        left join lateral (select ff.caminho from public.anuncio_fotos ff
                            where ff.anuncio_id = a.id order by ff.posicao limit 1) f on true
        left join lateral (select r2.* from public.reunioes r2 where r2.task_id = t.id
                            order by r2.criada_em desc limit 1) r on true
        left join lateral (select l2.resposta, l2.situacao from public.visita_lembretes l2
                            where l2.task_id = t.id and l2.marcada_para = t.due_at
                            order by l2.criado_em desc limit 1) l on true
        left join lateral (select c2.id from public.conversations c2
                            where c2.organization_id = t.organization_id and t.organization_id is not null
                            order by c2.last_message_at desc nulls last limit 1) cv on true
       where t.assignee_id = v_alvo
         and t.kind in ('visit'::app.task_kind, 'meeting'::app.task_kind)
         and t.status in ('todo'::app.task_status, 'doing'::app.task_status, 'done'::app.task_status)
         and t.due_at >= v_dia0 and t.due_at < v_amanha
         and (o.id is null or o.deleted_at is null)
       order by t.due_at, t.id
       limit 12) g;

  -- ===================================================================
  -- 6. Precisa de você. Desde 09/12/2026 ("ninguém fica sem volta"): primeiro,
  --    TODO cliente que espera resposta nossa, pela regra única
  --    (`app.esperas_de_resposta`: a fala da IA ao passar a conversa promete um
  --    retorno, não responde), sem o corte de 7 dias e o mais antigo primeiro;
  --    depois as tarefas vencidas e de hoje da pessoa (visita e reunião ficam na
  --    agenda). Antes, só a passagem da IA entrava, e saía no 8º dia: a Ana Maria
  --    (01/12) sumiu daqui sem ninguém ter respondido.
  --    Quem vê: a gestão no próprio dia vê todas; no dia de uma pessoa, as dela
  --    (responsável ou a quem a IA passou) e as sem responsável.
  -- ===================================================================
  with passagens as (
    select e.conversation_id, e.desde, c.organization_id, c.peer_nome,
           (select x.detalhes ->> 'motivo' from public.ia_respostas x
             where x.conversation_id = e.conversation_id
               and x.acao = 'passou_para_pessoa'
               and x.criada_em >= e.desde
             order by x.criada_em desc limit 1) as motivo
      from app.esperas_de_resposta() e
      join public.conversations c on c.id = e.conversation_id
      left join public.ia_atendimento ia on ia.conversation_id = c.id
     where not (c.id = any (v_fora))
       and ((v_tudo and v_alvo = v_uid)
            or e.assignee_id = v_alvo
            or ia.passada_para = v_alvo
            or e.assignee_id is null)
  ),
  itens as (
    select 0 as ordem, p.desde as quando, 'espera'::text as tipo,
           coalesce(nullif(trim(o.name), ''), nullif(trim(p.peer_nome), ''), 'Cliente') as titulo,
           p.motivo as detalhe,
           app.caminho_da_conversa(p.conversation_id) as caminho,
           'responder'::text as acao
      from passagens p
      left join public.organizations o on o.id = p.organization_id
    union all
    select case when t.due_at < now() then 1 else 2 end,
           t.due_at,
           case when t.due_at < now() then 'venceu' else 'hoje' end,
           t.title,
           o.name,
           case when cv.id is not null then app.caminho_da_conversa(cv.id)
                when o.id is not null then '/parceiros/' || o.id
                else '/meu-dia?aba=fazer' end,
           case when t.kind = 'call'::app.task_kind then 'ligar' else 'abrir' end
      from public.tasks t
      left join public.organizations o on o.id = t.organization_id
      left join lateral (select c2.id from public.conversations c2
                          where c2.organization_id = t.organization_id and t.organization_id is not null
                          order by c2.last_message_at desc nulls last limit 1) cv on true
     where t.assignee_id = v_alvo
       and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
       and t.kind not in ('visit'::app.task_kind, 'meeting'::app.task_kind)
       and t.due_at is not null and t.due_at < v_amanha
       and (o.id is null or o.deleted_at is null)
       and not app.is_suppressed_target(t.organization_id, t.contact_id)
       -- O aviso do motor (sem cliente, criado pelo sistema ou pela IA) não é
       -- trabalho de uma pessoa: continua na lista completa, em "Avisos".
       and not (t.organization_id is null and t.origin in ('system', 'ai'))
       -- A tarefa "A IA passou o cliente para você" (origem system) de quem já
       -- está acima, como cliente esperando, não repete; a de quem foi respondido
       -- é fechada por `app.passagens_respondidas_fechar` (09/12/2026).
       and not ((t.origin = 'ai' or starts_with(t.title, 'A IA passou o cliente para você: '))
                and exists (select 1 from passagens p2
                             where p2.organization_id = t.organization_id))
  )
  select jsonb_build_object(
           'total', (select count(*) from itens),
           'itens', coalesce((select jsonb_agg(jsonb_build_object(
                                'tipo', i.tipo, 'titulo', i.titulo, 'detalhe', i.detalhe, 'quando', i.quando,
                                'caminho', i.caminho, 'acao', i.acao)
                              order by i.ordem, extract(epoch from i.quando))
                         from (select * from itens
                                order by ordem, extract(epoch from quando)
                                limit 5) i), '[]'::jsonb))
    into v_precisa;

  return jsonb_build_object(
    'periodo', jsonb_build_object('nome', v_periodo, 'de', v_dei, 'ate', v_hoje),
    've_tudo', v_tudo,
    'numeros', v_numeros,
    'ia', v_ia,
    'leads', v_leads,
    'imoveis', v_imoveis,
    'agenda', v_agenda,
    'precisa', v_precisa);
end $function$;
$ddl$;

  -- -------------------------------------------------------------------
  -- 3a. O aviso no celular repete enquanto ninguém responde
  -- -------------------------------------------------------------------
  execute $ddl$
CREATE OR REPLACE FUNCTION app.avisos_push_varrer_espera(p_agora timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cfg    jsonb := app.primeira_resposta_config();
  v_alvo   numeric := (v_cfg ->> 'alvo_min')::numeric;
  v_gestao numeric := (v_cfg ->> 'gestao_min')::numeric;
  -- 09/12/2026: depois do degrau da gestão, de novo a cada `repetir_min` minutos
  -- de expediente (sem a chave, não repete: era assim até 09/12).
  v_rep    numeric := nullif(v_cfg ->> 'repetir_min', '')::numeric;
  v_janela constant numeric := 15;
  v_novos  integer;
begin
  -- Um comando só: as esperas são lidas uma vez e viram os avisos dos degraus.
  with cruzou as materialized (
    select e.conversation_id, e.assignee_id, e.desde, e.minutos,
           case when v_rep > 0 and e.minutos >= v_gestao + v_rep
                then floor((e.minutos - v_gestao) / v_rep)::int else 0 end as rodada
      from app.esperas_de_resposta(p_agora) e
     where (e.minutos >= v_alvo and e.minutos < v_alvo + v_janela)
        or (e.minutos >= v_gestao and e.minutos < v_gestao + v_janela)
        or (v_rep > 0 and e.minutos >= v_gestao + v_rep
            and mod(e.minutos - v_gestao, v_rep) < v_janela)
  ),
  avisos as (
    -- Degrau 1: a regra do aviso de mensagem (antes da primeira resposta do time,
    -- todos que atendem; depois, numa conversa com ficha, o responsável que atende),
    -- sem quem silenciou a conversa.
    select d.pessoa, 'espera' as tipo, e.conversation_id, e.desde, 0 as rodada,
           app.nome_da_conversa(e.conversation_id) || ' espera resposta há '
             || app.espera_duracao(v_alvo) as texto
      from cruzou e
     cross join lateral app.avisos_destino_da_conversa(e.conversation_id, true) as d (pessoa)
     where e.minutos >= v_alvo and e.minutos < v_alvo + v_janela
    union all
    -- Degrau 2 e as repetições: admin e gestor ativos, sem quem silenciou a
    -- conversa, dizendo com quem está. A repetição diz desde quando: "há 66 h"
    -- de expediente não diz nada a quem lê.
    select g.id, 'espera_gestao', e.conversation_id, e.desde, e.rodada,
           case when e.rodada = 0
                then app.nome_da_conversa(e.conversation_id) || ' espera resposta há '
                       || app.espera_duracao(v_gestao)
                else app.nome_da_conversa(e.conversation_id) || ' ainda espera resposta, desde '
                       || to_char(e.desde at time zone 'America/Fortaleza', 'DD/MM "às" HH24"h"MI')
           end
             || ' · '
             || case when e.assignee_id in (select q.id from app.avisos_quem_atende() as q (id))
                     then 'com ' || coalesce(app.primeiro_nome(e.assignee_id), 'alguém')
                     else 'sem responsável' end
      from cruzou e
     cross join public.team_directory g
     where ((e.rodada = 0 and e.minutos >= v_gestao and e.minutos < v_gestao + v_janela)
            or (e.rodada > 0 and mod(e.minutos - v_gestao, v_rep) < v_janela))
       and g.is_active and g.role in ('admin', 'gestor')
       and not exists (select 1 from public.conversa_preferencias cp
                        where cp.profile_id = g.id and cp.conversation_id = e.conversation_id
                          and cp.silenciada_ate > now())
  )
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select a.pessoa, a.tipo,
         a.tipo || ':' || a.conversation_id || ':' || a.pessoa || ':' || extract(epoch from a.desde)::bigint
           || case when a.rodada > 0 then ':r' || a.rodada else '' end,
         left(a.texto, 240), app.caminho_da_conversa(a.conversation_id), a.conversation_id
    from avisos a
  on conflict (chave) do nothing;
  get diagnostics v_novos = row_count;
  return v_novos;
end $function$;
$ddl$;
  execute $ddl$ revoke all on function app.avisos_push_varrer_espera(timestamptz) from public, anon, authenticated $ddl$;

  -- -------------------------------------------------------------------
  -- 3b. O aviso no computador também: a espera ganha a rodada
  -- -------------------------------------------------------------------
  -- O tipo de retorno muda (coluna nova): as duas funções saem e voltam.
  execute $ddl$ drop function if exists public.esperas_para_avisar() $ddl$;
  execute $ddl$ drop function if exists app.esperas_da_pessoa(uuid, timestamptz) $ddl$;
  execute $ddl$
CREATE OR REPLACE FUNCTION app.esperas_da_pessoa(p_pessoa uuid, p_agora timestamp with time zone DEFAULT now())
 RETURNS TABLE(conversa_id uuid, organizacao_id uuid, nome text, desde timestamp with time zone, degrau text, minutos numeric, responsavel text, rodada integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with cfg as (
    select (x.c ->> 'alvo_min')::numeric as alvo, (x.c ->> 'gestao_min')::numeric as gestao,
           nullif(x.c ->> 'repetir_min', '')::numeric as rep
      from (select app.primeira_resposta_config() as c) x
  ),
  esperas as materialized (
    select e.* from app.esperas_de_resposta(p_agora) e cross join cfg
     where e.minutos >= least(cfg.alvo, cfg.gestao)
  )
  select e.conversation_id, e.organization_id, app.nome_da_conversa(e.conversation_id), e.desde,
         'espera', e.minutos, null::text, 0
    from esperas e cross join cfg
   where e.minutos >= cfg.alvo
     and p_pessoa in (select d.pessoa
                        from app.avisos_destino_da_conversa(e.conversation_id, true) as d (pessoa))
     and not exists (select 1 from public.avisos_desligados x
                      where x.pessoa_id = p_pessoa and x.tipo = 'espera')
  union all
  -- `rodada`: 0 no degrau da gestão; 1, 2, 3... a cada `repetir_min` minutos de
  -- expediente depois dele (09/12/2026). O computador anuncia de novo a cada rodada.
  select e.conversation_id, e.organization_id, app.nome_da_conversa(e.conversation_id), e.desde,
         'espera_gestao', e.minutos,
         case when e.assignee_id in (select q.id from app.avisos_quem_atende() as q (id))
              then coalesce(app.primeiro_nome(e.assignee_id), 'alguém') end,
         case when cfg.rep > 0 and e.minutos >= cfg.gestao + cfg.rep
              then floor((e.minutos - cfg.gestao) / cfg.rep)::int else 0 end
    from esperas e cross join cfg
   where e.minutos >= cfg.gestao
     and exists (select 1 from public.team_directory g
                  where g.id = p_pessoa and g.is_active and g.role in ('admin', 'gestor'))
     and not exists (select 1 from public.conversa_preferencias cp
                      where cp.profile_id = p_pessoa and cp.conversation_id = e.conversation_id
                        and cp.silenciada_ate > now())
     and not exists (select 1 from public.avisos_desligados x
                      where x.pessoa_id = p_pessoa and x.tipo = 'espera_gestao')
$function$;
$ddl$;
  execute $ddl$ revoke all on function app.esperas_da_pessoa(uuid, timestamptz) from public, anon, authenticated $ddl$;
  execute $ddl$
CREATE OR REPLACE FUNCTION public.esperas_para_avisar()
 RETURNS TABLE(conversa_id uuid, organizacao_id uuid, nome text, desde timestamp with time zone, degrau text, minutos numeric, responsavel text, rodada integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select * from app.esperas_da_pessoa(auth.uid(), now()) where auth.uid() is not null
$function$;
$ddl$;
  execute $ddl$ revoke all on function public.esperas_para_avisar() from public, anon $ddl$;
  execute $ddl$ grant execute on function public.esperas_para_avisar() to authenticated $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A tarefa da passagem fecha sozinha quando alguém responde
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.passagens_respondidas_fechar()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
-- A tarefa "A IA passou o cliente para você" (origem system, nascida em
-- app.ia_atendente_* desde 06/11) avisa que o cliente espera. Respondido o
-- cliente, ela não tem mais o que pedir: fecha. "Respondido" é a regra de
-- app.esperas_de_resposta: mensagem nossa (equipe ou IA, não modelo, não falha)
-- depois da tarefa, e a fala da passagem não conta.
--
-- A CONVERSA DA TAREFA é a da passagem que a criou: a tarefa não guarda a
-- conversa, mas nasce na mesma transação da linha `passou_para_pessoa` (em
-- 09/12, as 11 abertas acharam a sua no mesmo segundo). Não serve a ficha: 4
-- das 11 nasceram sem ficha (cliente novo), e numa ficha com duas conversas a
-- resposta a uma pessoa não responde a outra (Keliane e Beatriz, 08/12).
declare
  v_fechadas integer;
begin
  with alvo as (
    select t.id as task_id, t.created_at, p.conversation_id
      from public.tasks t
     cross join lateral (
       select x.conversation_id
         from public.ia_respostas x
         join public.conversations c on c.id = x.conversation_id
        where x.acao = 'passou_para_pessoa'
          and x.criada_em between t.created_at - interval '2 minutes' and t.created_at + interval '2 minutes'
          and (t.organization_id is null or c.organization_id = t.organization_id)
        order by abs(extract(epoch from x.criada_em - t.created_at))
        limit 1) p
     where t.status in ('todo'::app.task_status, 'doing'::app.task_status)
       and t.origin = 'system'
       and starts_with(t.title, 'A IA passou o cliente para você: ')
  )
  update public.tasks t
     set status = 'done'::app.task_status,
         completed_at = now()
    from alvo a
   where t.id = a.task_id
     and exists (
           select 1
             from public.messages r
            where r.conversation_id = a.conversation_id
              and r.direction = 'out'::app.msg_direction
              and r.origin = 'crm'
              and r.author_kind in ('human', 'bot_ai')
              and r.type <> 'template'::app.msg_type
              and r.status <> 'failed'::app.msg_status
              and r.created_at > a.created_at
              and not exists (select 1 from public.ia_respostas p
                               where p.message_id = r.id and p.acao = 'passou_para_pessoa'));
  get diagnostics v_fechadas = row_count;
  return v_fechadas;
end
$function$;
$ddl$;
  execute $ddl$ revoke all on function app.passagens_respondidas_fechar() from public, anon, authenticated $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O cabeçalho da conversa pergunta ao banco
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.conversa_esperando_desde(p_conversa uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $function$
  -- Desde quando o cliente desta conversa espera resposta nossa, pela regra
  -- única (app.esperas_de_resposta); nulo = não espera. Só para quem está logado.
  select e.desde
    from app.esperas_de_resposta() e
   where e.conversation_id = p_conversa
     and auth.uid() is not null
$function$;
$ddl$;
  execute $ddl$ revoke all on function public.conversa_esperando_desde(uuid) from public, anon $ddl$;
  execute $ddl$ grant execute on function public.conversa_esperando_desde(uuid) to authenticated $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O relógio e a limpeza de agora
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'passagens_respondidas_fechar';
    perform cron.schedule('passagens_respondidas_fechar', '*/5 * * * *',
                          $cron$select app.passagens_respondidas_fechar()$cron$);
  end if;
  perform app.passagens_respondidas_fechar();
end
$imova$;
