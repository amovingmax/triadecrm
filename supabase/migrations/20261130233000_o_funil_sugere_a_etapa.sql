-- =====================================================================
-- O Funil, parte 5: a leitura e o próximo passo são dele, e ele sugere a etapa
-- (Imova, 30/11/2026)
-- =====================================================================
-- Etapa 1 do Funil, aprovada pelo dono em 30/11/2026: "Assume do Corretor a
-- leitura das conversas e a sugestão de próximo passo. Também sugere a mudança
-- de etapa, e a equipe confirma." Com esta parte, a Etapa 1 fica completa.
--
-- 1. NO DIÁRIO, `ler_conversa` e `sugerir_passo` passam a ser do Funil, também no
--    que já está anotado. Só muda de quem é a tarefa: o worker, os textos da IA e
--    as respostas ao cliente são os mesmos. O conselho sobre um IMÓVEL usa a mesma
--    fila, mas não é o próximo passo de um cliente: continua do Corretor, com nome
--    próprio (`aconselhar_imovel`).
--
-- 2. A SUGESTÃO DE ETAPA (`public.funil_sugestoes`), só no funil Clientes e só
--    para a frente, para Perdido ou para Nutrição. Vale o primeiro que couber:
--      Perdido          o cliente disse que não tem interesse ou que fechou com
--                       outro, isso foi lido há mais de 1 hora, tudo o que ele
--                       escreveu já foi lido e nada depois mostra interesse;
--      Proposta         ele fez uma proposta que não foi recusada, ou a leitura
--                       diz que a proposta foi enviada;
--      Visita realizada a equipe registrou a visita como feita, ou a leitura diz
--                       que ela aconteceu, e não há outra visita pela frente;
--      Visita marcada   há uma visita futura na agenda; ou a leitura diz que ela
--                       foi combinada e o CRM não tem visita nenhuma;
--      Nutrição         mais de 28 dias sem o cliente escrever, com resposta nossa
--                       depois da última mensagem dele, nenhuma mensagem nossa nos
--                       últimos 7 dias e nada em aberto (visita, decisão, pedido
--                       forte do cliente ou próxima ação marcada à mão).
--    "Negócio fechado" nunca é sugerido: só a equipe sabe se fechou.
--    A leitura (`leitura-do-cliente`) já devolve `etapaSugerida` em toda análise, e
--    ninguém guardava. Aqui ela é só mais uma fonte, pelos últimos 14 dias e com
--    confiança de pelo menos 0,5. Nenhuma chamada nova à IA.
--
-- A EQUIPE DECIDE. O Funil não muda etapa:
--   * "Mudar etapa" é `public.funil_sugestao_confirmar`, que confere tudo de novo e
--     muda em nome de quem clicou, com o motivo no histórico. A visita que já está na
--     agenda vira a próxima ação, como faz o Calendly (a folha de mover criaria um
--     segundo compromisso). O que pede um dado (o motivo da perda, a data da visita
--     só combinada na conversa) sai pela folha de mover de sempre (`move_deal`);
--   * "Agora não" é `public.funil_sugestao_recusar`: só volta com um fato mais novo;
--   * se foi uma PESSOA que pôs o negócio na etapa de agora, só conta o que
--     aconteceu depois disso: o Funil não insiste contra a equipe;
--   * se o fato deixa de valer ou a etapa muda por outro caminho, ela sai sozinha.
-- A tabela guarda o que foi aceito e recusado: é o que a Avaliadora vai usar.
--
-- 3. A PRÓXIMA AÇÃO ENXERGA A VISITA DA TAREFA. A visita aceita pelo aviso do
--    celular é uma tarefa (`tasks.kind = 'visit'`), e `app.proxima_acao_calcular` só
--    olhava `reunioes`: em "Visita marcada", escreveria "Marcar a visita na agenda"
--    com a visita já marcada. Vale só para o funil Clientes.
--
-- Nada aqui fala com o cliente, chama a IA, muda a temperatura ou põe gatilho em
-- tabela. A sugestão roda no fim de `app.funil_rodar`, num bloco à parte: se
-- falhar, a temperatura e o aviso continuam. Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.funil_rodar` da 20261130200000; `app.diario_tarefa`
-- (apagando antes a de 2 argumentos), `public.diario_comecar`, `app.diario_tudo`,
-- `app.diario_trazer_historico` e `public.agentes_diario_resumo` da 20261130160000;
-- `app.proxima_acao_calcular` da 20261104100000; drop das funções
-- `public.funil_sugestao_*`, `app.funil_sugerir_etapas`, `app.funil_sugestao_texto`,
-- `app.funil_etapa_calcular` e `app.funil_etapa_lida`; drop da tabela
-- `public.funil_sugestoes`; e
--   update public.agentes_diario set agente = 'corretor'
--    where agente = 'funil' and tarefa in ('ler_conversa', 'sugerir_passo');
--   update public.agentes_diario set tarefa = 'sugerir_passo' where tarefa = 'aconselhar_imovel';
-- O site anterior a esta parte não lê nada daqui. O desta parte, sem a tabela,
-- mostra só a temperatura.
-- PARAR SÓ AS SUGESTÕES, sem publicar nada: `app.funil_sugerir_etapas` trocada por
-- uma que devolve 0, e as abertas com situacao = 'retirada', decidida_em = now().
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A sugestão de etapa do Funil é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O diário: a leitura e o próximo passo são do Funil
  -- -------------------------------------------------------------------
  execute 'drop function if exists app.diario_tarefa(text)';
  execute $ddl$
-- De quem é cada tarefa da fila. Agente novo ou tarefa nova entra aqui; o que
-- não está na lista não vai para o diário. `aconselhar_vendas` serve a dois
-- trabalhos, e quem diz qual é o `alvo` da tarefa.
create or replace function app.diario_tarefa(p_purpose text, p_alvo text default null)
returns table (agente text, tarefa text)
language sql
immutable
set search_path = ''
as $$
  select v.agente, v.tarefa
    from (values
      ('draft_reply',         null,     'corretor',   'responder'),
      ('retomar_conversa',    null,     'corretor',   'retomar'),
      ('responder_decisao',   null,     'corretor',   'responder_decisao'),
      ('resumir_passagem',    null,     'corretor',   'resumir_passagem'),
      ('identificar_canal',   null,     'corretor',   'descobrir_chegada'),
      ('sugerir_nota',        null,     'corretor',   'sugerir_nota'),
      ('aconselhar_vendas',   'imovel', 'corretor',   'aconselhar_imovel'),
      ('analisar_conversa',   null,     'funil',      'ler_conversa'),
      ('aconselhar_vendas',   null,     'funil',      'sugerir_passo'),
      ('avaliar_atendimento', null,     'avaliadora', 'avaliar_atendimento')
    ) v (purpose, alvo, agente, tarefa)
   where v.purpose = p_purpose and (v.alvo is null or v.alvo = p_alvo)
   order by v.alvo nulls last
   limit 1
$$;
revoke all on function app.diario_tarefa(text, text) from public, anon, authenticated;

create or replace function public.diario_comecar(p_purpose text, p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agente   text;
  v_tarefa   text;
  v_conversa uuid := app.uuid_seguro(p_payload ->> 'conversation_id');
  v_chave    text := nullif(left(btrim(coalesce(p_payload ->> 'chave', '')), 220), '');
  v_id       bigint;
begin
  select t.agente, t.tarefa into v_agente, v_tarefa
    from app.diario_tarefa(p_purpose, p_payload ->> 'alvo') t;
  if v_agente is null then
    return null;
  end if;

  -- A nota sugerida só traz a decisão; a conversa é a dela.
  if v_conversa is null then
    select d.conversation_id into v_conversa
      from public.ia_decisoes d where d.id = app.uuid_seguro(p_payload ->> 'decisao_id');
  end if;

  -- A fila devolveu a mesma tarefa: a tentativa anterior não terminou.
  if v_chave is not null then
    update public.agentes_diario d
       set situacao = 'parou', terminou_em = greatest(clock_timestamp(), d.comecou_em), motivo = 'recomecou'
     where d.chave = v_chave and d.situacao = 'fazendo';
  end if;

  insert into public.agentes_diario (agente, tarefa, conversation_id, imovel_codigo, chave)
  values (v_agente, v_tarefa,
          (select c.id from public.conversations c where c.id = v_conversa),
          nullif(left(btrim(coalesce(p_payload ->> 'codigo', '')), 80), ''),
          v_chave)
  returning id into v_id;
  return v_id;
end $$;
  $ddl$;

  -- O conselho de imóvel que já passou pelo worker ganha o nome novo; o resto muda de agente.
  execute $ddl$
update public.agentes_diario set tarefa = 'aconselhar_imovel'
 where tarefa = 'sugerir_passo' and imovel_codigo is not null;
  $ddl$;
  execute $ddl$
update public.agentes_diario set agente = 'funil'
 where agente = 'corretor' and tarefa in ('ler_conversa', 'sugerir_passo');
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A tabela das sugestões
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.funil_sugestoes (
  id              bigint generated always as identity primary key,
  deal_id         uuid not null references public.deals (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  de_etapa        integer not null references public.stages (id),
  para_etapa      integer not null references public.stages (id),
  motivo          text not null check (motivo in (
                    'sem_interesse', 'fechou_com_outro', 'fez_proposta', 'proposta_na_conversa',
                    'visita_feita', 'visita_contada', 'visita_na_agenda', 'visita_combinada',
                    'parou_de_escrever')),
  -- A frase que a tela mostra e que vai para o histórico. Só tem datas: nenhum
  -- nome, telefone, valor ou texto do cliente.
  texto           text not null check (char_length(texto) between 1 and 160),
  -- Quando o fato aconteceu. Depois de um "Agora não", só um fato mais novo volta.
  fato_em         timestamptz not null,
  -- A data que a frase cita (a visita, a proposta, a última mensagem).
  quando          timestamptz not null,
  criada_em       timestamptz not null default now(),
  -- retirada: o fato deixou de valer, ou a etapa mudou por outro caminho.
  situacao        text not null default 'aberta'
                    check (situacao in ('aberta', 'aceita', 'recusada', 'retirada')),
  decidida_em     timestamptz,
  decidida_por    uuid references public.profiles (id) on delete set null,
  constraint funil_sugestoes_muda check (de_etapa <> para_etapa),
  constraint funil_sugestoes_fim check ((situacao = 'aberta') = (decidida_em is null))
);
-- Uma sugestão aberta por negócio.
create unique index if not exists funil_sugestoes_uma_aberta
  on public.funil_sugestoes (deal_id) where situacao = 'aberta';
create index if not exists funil_sugestoes_conversa_idx on public.funil_sugestoes (conversation_id, criada_em desc);
create index if not exists funil_sugestoes_recusadas_idx
  on public.funil_sugestoes (deal_id, para_etapa, fato_em) where situacao = 'recusada';
create index if not exists funil_sugestoes_criada_idx on public.funil_sugestoes (criada_em desc);

comment on table public.funil_sugestoes is
  'A etapa que o Funil sugere para o negócio de um cliente, com o motivo, e o que a equipe decidiu (Imova, 30/11/2026). O Funil não muda etapa. Escrita só por app.funil_sugerir_etapas, public.funil_sugestao_confirmar e public.funil_sugestao_recusar.';

alter table public.funil_sugestoes enable row level security;
drop policy if exists funil_sugestoes_select on public.funil_sugestoes;
create policy funil_sugestoes_select on public.funil_sugestoes for select to authenticated using ((select app.is_manager()));
revoke all on public.funil_sugestoes from anon, authenticated, service_role;
grant select on public.funil_sugestoes to authenticated, service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A regra
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.funil_sugestao_texto(p_motivo text, p_quando timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case p_motivo
           when 'sem_interesse'        then 'O cliente disse que não tem interesse (' || x.dia || ').'
           when 'fechou_com_outro'     then 'O cliente disse que fechou com outro (' || x.dia || ').'
           when 'fez_proposta'         then 'O cliente fez uma proposta em ' || x.dia || '.'
           when 'proposta_na_conversa' then 'Pela conversa, a proposta foi enviada (' || x.dia || ').'
           when 'visita_feita'         then 'A equipe registrou a visita de ' || x.dia || ' como feita.'
           when 'visita_contada'       then 'Pela conversa, a visita já aconteceu (' || x.dia || ').'
           when 'visita_na_agenda'     then 'A visita está na agenda para ' || x.dia || ', às ' || x.hora || '.'
           when 'visita_combinada'     then 'Pela conversa, a visita foi combinada (' || x.dia || '), mas não está na agenda.'
           when 'parou_de_escrever'    then 'O cliente não escreve desde ' || x.dia || '.'
         end
    from (select to_char(p_quando at time zone 'America/Fortaleza', 'DD/MM') as dia,
                 -- 10h, e 10h30 quando há minutos.
                 to_char(p_quando at time zone 'America/Fortaleza', 'FMHH24') || 'h'
                   || coalesce(nullif(to_char(p_quando at time zone 'America/Fortaleza', 'MI'), '00'), '') as hora) x
$$;
revoke all on function app.funil_sugestao_texto(text, timestamptz) from public, anon, authenticated;

-- A etapa que o Funil sugeriria agora para o negócio desta conversa. Sem linha:
-- nada a sugerir. Não olha o que já foi recusado (quem olha é a rotina).
create or replace function app.funil_etapa_calcular(p_conversation_id uuid, p_agora timestamptz default now())
returns table (deal_id uuid, de_etapa integer, para_etapa integer, motivo text,
               fato_em timestamptz, quando timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c           public.conversations%rowtype;
  d           record;
  f           public.funil_clientes%rowtype;
  v_fichas    uuid[];
  v_pos       jsonb;         -- a posição de cada etapa de destino
  v_desde     timestamptz;   -- uma pessoa pôs o negócio na etapa de agora
  v_ultima    timestamptz;   -- a última vez que o cliente escreveu
  v_inicio    timestamptz;   -- quando começou a conversa de agora
  v_corte     timestamptz;   -- o que vale é o que veio depois daqui
  v_visita    timestamptz;   -- a próxima visita na agenda
  v_visita_em timestamptz;   -- quando ela foi marcada
  v_para      text;
  v_motivo    text;
  v_fato      timestamptz;
  v_quando    timestamptz;
  v_base      timestamptz;
  r           record;
begin
  select * into c from public.conversations x where x.id = p_conversation_id;
  if not found or c.organization_id is null or c.bloqueada_em is not null then
    return;
  end if;
  select * into f from public.funil_clientes x where x.conversation_id = c.id;
  if not found or f.temperatura = 'fora' then
    return;
  end if;
  if not exists (select 1 from public.organizations o
                  where o.id = c.organization_id and o.deleted_at is null
                    and not coalesce(o.do_not_contact, false))
     or app.is_suppressed_target(c.organization_id, c.contact_id) then
    return;
  end if;

  -- O negócio em foco, o mesmo que o topo da conversa mostra (`escolherNegocio`).
  select dl.id, dl.pipeline_id, dl.stage_id, dl.status, dl.entered_stage_at, dl.next_action_at,
         s.slug, s.position, p.slug as funil
    into d
    from public.deals dl
    join public.stages s on s.id = dl.stage_id
    join public.pipelines p on p.id = dl.pipeline_id
   where dl.organization_id = c.organization_id
   order by (dl.status = 'open'::app.deal_status) desc, dl.updated_at desc
   limit 1;
  if not found or d.status <> 'open'::app.deal_status or d.funil <> 'produtor' then
    return;
  end if;
  select jsonb_object_agg(s.slug, s.position) into v_pos
    from public.stages s where s.pipeline_id = d.pipeline_id and s.retired_at is null;

  -- Se foi uma pessoa que pôs o negócio nesta etapa, o que veio antes não conta.
  -- Quando foi o CRM sozinho, conta: a resposta do cliente muda a etapa alguns
  -- segundos depois da mensagem, e a proposta pode ter vindo nela.
  select case when h.changed_by is not null then d.entered_stage_at end into v_desde
    from public.deal_stage_history h
   where h.deal_id = d.id and h.to_stage_id = d.stage_id
   order by h.changed_at desc, h.id desc
   limit 1;
  v_desde := coalesce(v_desde, '-infinity'::timestamptz);

  -- A conversa de agora começa na primeira mensagem, ou na primeira depois de
  -- mais de 28 dias sem o cliente escrever (como em `app.funil_calcular`).
  select max(x.em), max(x.em) filter (where x.anterior is null or x.em - x.anterior > interval '28 days')
    into v_ultima, v_inicio
    from (select m.created_at as em, lag(m.created_at) over (order by m.created_at, m.id) as anterior
            from public.messages m
           where m.conversation_id = c.id
             and m.direction = 'in'::app.msg_direction
             and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
             and m.created_at <= p_agora) x;
  if v_ultima is null then
    return;
  end if;
  v_corte := greatest(v_desde, v_inicio);
  v_fichas := array(select app.ia_retomada_fichas(c.id));

  -- A próxima visita de verdade. Ficam de fora a reserva que espera o cliente
  -- confirmar ("Visita a confirmar") e a reunião a confirmar. O Calendly não entra
  -- sozinho: a reunião dele já está em `reunioes`, e é ela que é cancelada.
  select x.inicio, x.em into v_visita, v_visita_em
    from (select rn.inicio, rn.criada_em as em from public.reunioes rn
           where (rn.conversation_id = c.id or rn.organization_id = any (v_fichas))
             and rn.estado in ('marcada', 'confirmada')
          union all
          select t.due_at, t.created_at from public.tasks t
           where t.organization_id = any (v_fichas)
             and t.kind = 'visit'::app.task_kind
             and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
             and not exists (select 1 from public.visita_pedidos v
                              where v.task_id = t.id and v.situacao = 'outro_dia'
                                and v.resposta_do_cliente is null)) x
   where x.inicio > p_agora and x.em <= p_agora
   order by x.inicio
   limit 1;

  -- 1. Perdido. A hora de espera e a conferência do que veio depois existem por um
  -- caso real: em 11/11, 5 minutos depois do "sem interesse" o cliente quis comprar.
  select l.id, l.lida_em,
         case when exists (select 1 from public.funil_sinais s
                            where s.leitura_id = l.id and s.forte and s.tipo = 'fechou_com_outro')
              then 'fechou_com_outro' else 'sem_interesse' end as motivo
    into r
    from public.funil_leituras l
   where l.conversation_id = c.id and l.lida_em >= v_corte and l.lida_em <= p_agora
     and (l.intencao = 'SEM_INTERESSE'
          or exists (select 1 from public.funil_sinais s
                      where s.leitura_id = l.id and s.forte and s.tipo in ('sem_interesse', 'fechou_com_outro')))
   order by l.lida_em desc, l.id desc
   limit 1;
  if found
     and r.lida_em <= p_agora - interval '1 hour'
     -- A equipe marcou o cliente como morno ou quente: ela sabe mais.
     and not ('marcado_pela_equipe' = any (f.motivos) and f.temperatura <> 'frio')
     and v_ultima <= (select max(l.lida_em) from public.funil_leituras l
                       where l.conversation_id = c.id and l.lida_em <= p_agora)
     and not exists (select 1 from public.funil_leituras l
                      where l.conversation_id = c.id and (l.lida_em, l.id) > (r.lida_em, r.id)
                        and l.lida_em <= p_agora
                        and (coalesce(l.intencao, 'AMBIGUO')
                               not in ('SEM_INTERESSE', 'PEDIU_PARA_PARAR', 'AMBIGUO', 'FORA_ESCOPO')
                             or exists (select 1 from public.funil_sinais s
                                         where s.leitura_id = l.id
                                           and (s.tipo in ('pediu_visita', 'confirmou_visita', 'pediu_proposta')
                                                or exists (select 1 from app.funil_pesos() p
                                                            where p.tipo = s.tipo and p.peso > 0)))))
     and not exists (select 1 from app.funil_fatos(c.id) x where x.em > r.lida_em and x.em <= p_agora) then
    v_para := 'perdido';  v_motivo := r.motivo;  v_fato := r.lida_em;  v_quando := r.lida_em;
  end if;

  -- 2. Proposta: a última que o cliente fez, se não foi recusada.
  if v_para is null and d.position < (v_pos ->> 'parceria_aceita')::int then
    select p.criado_em, p.escolha into r
      from public.ia_decisoes p
     where p.conversation_id = c.id and p.tipo = 'proposta'
       and p.criado_em >= v_corte and p.criado_em <= p_agora
     order by p.criado_em desc
     limit 1;
    if found and r.escolha is distinct from 'recusar' then
      v_para := 'parceria_aceita';  v_motivo := 'fez_proposta';
      v_fato := r.criado_em;  v_quando := r.criado_em;
    elsif not found then
      v_fato := app.funil_etapa_lida(c.id, d.pipeline_id, 'parceria_aceita', v_corte, p_agora);
      if v_fato is not null then
        v_para := 'parceria_aceita';  v_motivo := 'proposta_na_conversa';  v_quando := v_fato;
      end if;
    end if;
  end if;

  -- 3. Visita realizada, se não há outra pela frente. A tarefa que fechou junto com
  -- a conversa (`concluida_com_conversa`) não prova que a visita aconteceu.
  if v_para is null and v_visita is null and d.position < (v_pos ->> 'demonstracao_realizada')::int then
    select x.inicio, x.em into r
      from (select rn.inicio, rn.atualizada_em as em from public.reunioes rn
             where (rn.conversation_id = c.id or rn.organization_id = any (v_fichas))
               and rn.estado = 'realizada'
            union all
            select t.due_at, t.completed_at from public.tasks t
             where t.organization_id = any (v_fichas)
               and t.kind = 'visit'::app.task_kind and t.status = 'done'::app.task_status
               and t.concluida_com_conversa is null) x
     where x.inicio <= p_agora and x.inicio >= v_inicio and x.em >= v_desde and x.em <= p_agora
     order by x.inicio desc
     limit 1;
    if found then
      v_para := 'demonstracao_realizada';  v_motivo := 'visita_feita';
      v_fato := r.em;  v_quando := r.inicio;
    else
      v_fato := app.funil_etapa_lida(c.id, d.pipeline_id, 'demonstracao_realizada', v_corte, p_agora);
      if v_fato is not null then
        v_para := 'demonstracao_realizada';  v_motivo := 'visita_contada';  v_quando := v_fato;
      end if;
    end if;
  end if;

  -- 4. Visita marcada. Só pela conversa, apenas quando o CRM não tem nenhuma visita
  -- nem pedido desde o começo dela (nem cancelada): senão seria a visita que já passou.
  if v_para is null and d.position < (v_pos ->> 'demonstracao_marcada')::int then
    if v_visita is not null then
      if v_visita_em >= v_desde then
        v_para := 'demonstracao_marcada';  v_motivo := 'visita_na_agenda';
        v_fato := v_visita_em;  v_quando := v_visita;
      end if;
    elsif not exists (select 1 from public.visita_pedidos v
                       where v.conversation_id = c.id and v.criado_em >= v_inicio)
      and not exists (select 1 from public.reunioes rn
                       where (rn.conversation_id = c.id or rn.organization_id = any (v_fichas))
                         and rn.criada_em >= v_inicio)
      and not exists (select 1 from public.tasks t
                       where t.organization_id = any (v_fichas)
                         and t.kind = 'visit'::app.task_kind and t.created_at >= v_inicio) then
      v_fato := app.funil_etapa_lida(c.id, d.pipeline_id, 'demonstracao_marcada', v_corte, p_agora);
      if v_fato is not null then
        v_para := 'demonstracao_marcada';  v_motivo := 'visita_combinada';  v_quando := v_fato;
      end if;
    end if;
  end if;

  -- 5. Nutrição.
  v_base := greatest(v_ultima, v_desde);
  if v_para is null and v_visita is null and v_pos ? 'nutricao'
     and d.slug in ('contatado', 'respondeu') and f.temperatura = 'frio'
     and v_base < p_agora - interval '28 days'
     and not (f.motivos && array['pronto_para_fechar', 'fez_proposta', 'pediu_proposta',
                                 'marcou_visita', 'confirmou_visita', 'pediu_visita'])
     -- Nós respondemos depois da última mensagem dele, e não mandamos nada nos últimos 7 dias.
     and exists (select 1 from public.messages m
                  where m.conversation_id = c.id and m.direction = 'out'::app.msg_direction
                    and m.status not in ('queued'::app.msg_status, 'failed'::app.msg_status)
                    and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                    and m.created_at > v_ultima and m.created_at <= p_agora)
     and not exists (select 1 from public.messages m
                      where m.conversation_id = c.id and m.direction = 'out'::app.msg_direction
                        and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                        and m.created_at > p_agora - interval '7 days' and m.created_at <= p_agora)
     -- Nada em aberto com ele.
     and not exists (select 1 from public.visita_pedidos v
                      where v.conversation_id = c.id
                        and (v.situacao = 'pendente'
                             or (v.situacao = 'outro_dia' and v.resposta_do_cliente is null
                                 and v.marcada_para > p_agora)))
     and not exists (select 1 from public.ia_decisoes x
                      where x.conversation_id = c.id and x.situacao in ('aberta', 'consultando'))
     and not exists (select 1 from public.proximas_acoes_automaticas x
                      where x.deal_id = d.id and x.manual_texto is not null
                        and d.next_action_at > p_agora) then
    v_para := 'nutricao';  v_motivo := 'parou_de_escrever';
    v_fato := v_base + interval '28 days';  v_quando := v_ultima;
  end if;

  if v_para is null then
    return;
  end if;
  return query
    select d.id, d.stage_id, s.id, v_motivo, v_fato, v_quando
      from public.stages s
     where s.pipeline_id = d.pipeline_id and s.slug = v_para
       and s.retired_at is null and s.id <> d.stage_id;
end $$;
comment on function app.funil_etapa_calcular(uuid, timestamptz) is
  'A etapa que o Funil sugeriria em p_agora para o negócio em foco desta conversa, com o motivo e a hora do fato (Imova, 30/11/2026). Sem linha: nada a sugerir. Só lê.';
revoke all on function app.funil_etapa_calcular(uuid, timestamptz) from public, anon, authenticated;

-- Quando a leitura disse, pela primeira vez desde p_desde, que o cliente está nesta
-- etapa. A primeira, e não a última: repetir a mesma coisa não é um fato novo.
create or replace function app.funil_etapa_lida(p_conversation_id uuid, p_pipeline_id integer, p_slug text,
                                                p_desde timestamptz, p_agora timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select min(l.lida_em)
    from public.funil_leituras l
    join public.ai_runs a on a.id = l.ai_run_id
    join public.stages s on s.pipeline_id = p_pipeline_id and s.slug = p_slug
                        and s.name = a.output ->> 'etapaSugerida'
   where l.conversation_id = p_conversation_id
     and l.lida_em >= p_desde and l.lida_em <= p_agora and l.lida_em > p_agora - interval '14 days'
     and case when jsonb_typeof(a.output -> 'confianca') = 'number'
              then (a.output ->> 'confianca')::numeric >= 0.5 else false end
$$;
revoke all on function app.funil_etapa_lida(uuid, integer, text, timestamptz, timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A rotina
  -- -------------------------------------------------------------------
  execute $ddl$
-- Devolve quantas sugestões novas nasceram.
create or replace function app.funil_sugerir_etapas(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int := 0;
  k   record;
  a   public.funil_sugestoes%rowtype;
  x   record;
begin
  -- 1. A etapa já mudou. Se uma pessoa levou para a sugerida (pelo botão, pela
  -- folha ou pelo quadro), foi aceita; se foi o CRM sozinho, ou outra etapa, sai.
  update public.funil_sugestoes s
     set situacao     = case when h.changed_at is not null then 'aceita' else 'retirada' end,
         decidida_por = h.changed_by,
         decidida_em  = coalesce(h.changed_at, p_agora)
    from public.deals d
    left join lateral (
      select y.changed_by, y.changed_at
        from public.deal_stage_history y
        join public.funil_sugestoes z on z.deal_id = y.deal_id and z.situacao = 'aberta'
       where y.deal_id = d.id and y.to_stage_id = z.para_etapa
         and y.changed_at >= z.criada_em and y.changed_by is not null
       order by y.changed_at, y.id
       limit 1) h on true
   where d.id = s.deal_id and s.situacao = 'aberta' and d.stage_id <> s.de_etapa;

  -- 2. Cada conversa com movimento nos últimos 60 dias, ou com sugestão aberta.
  for k in
    select c.id
      from public.funil_clientes f
      join public.conversations c on c.id = f.conversation_id
     where (f.temperatura <> 'fora' and c.last_inbound_at > p_agora - interval '60 days')
        or exists (select 1 from public.funil_sugestoes s
                    where s.conversation_id = c.id and s.situacao = 'aberta')
     order by c.last_inbound_at desc nulls last
     limit 1000
  loop
    -- Uma conversa com problema não segura as outras.
    begin
      a := null;
      select * into a from public.funil_sugestoes s
       where s.conversation_id = k.id and s.situacao = 'aberta';
      x := null;
      select * into x from app.funil_etapa_calcular(k.id, p_agora);

      if x.deal_id is not null and a.id is not null
         and a.deal_id = x.deal_id and a.para_etapa = x.para_etapa then
        -- A mesma sugestão: só acompanha o motivo e a data (a visita remarcada).
        update public.funil_sugestoes s
           set motivo = x.motivo, fato_em = x.fato_em, quando = x.quando,
               texto = app.funil_sugestao_texto(x.motivo, x.quando)
         where s.id = a.id and (s.motivo, s.fato_em, s.quando) is distinct from (x.motivo, x.fato_em, x.quando);
        continue;
      end if;
      if a.id is not null then
        update public.funil_sugestoes s set situacao = 'retirada', decidida_em = p_agora where s.id = a.id;
      end if;
      if x.deal_id is null
         -- Recusada: só um fato mais novo volta.
         or exists (select 1 from public.funil_sugestoes s
                     where s.deal_id = x.deal_id and s.para_etapa = x.para_etapa
                       and s.situacao = 'recusada' and s.fato_em >= x.fato_em)
         -- Outra conversa da mesma ficha já sugeriu.
         or exists (select 1 from public.funil_sugestoes s
                     where s.deal_id = x.deal_id and s.situacao = 'aberta') then
        continue;
      end if;
      insert into public.funil_sugestoes (deal_id, conversation_id, de_etapa, para_etapa, motivo,
                                          texto, fato_em, quando, criada_em)
      values (x.deal_id, k.id, x.de_etapa, x.para_etapa, x.motivo,
              app.funil_sugestao_texto(x.motivo, x.quando), x.fato_em, x.quando, p_agora);
      v_n := v_n + 1;
    exception when others then
      raise warning 'funil_sugerir_etapas (%): % (%)', k.id, sqlerrm, sqlstate;
    end;
  end loop;
  return v_n;
end $$;
comment on function app.funil_sugerir_etapas(timestamptz) is
  'Cria, atualiza e encerra as sugestões de etapa do Funil (Imova, 30/11/2026). Não muda a etapa de negócio nenhum. Chamada no fim de app.funil_rodar.';
revoke all on function app.funil_sugerir_etapas(timestamptz) from public, anon, authenticated;

create or replace function app.funil_rodar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_leituras  int := 0;
  v_mudancas  int := 0;
  v_avisos    int := 0;
  v_sugestoes int := 0;
  v_erros     int := 0;
  r           record;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    return jsonb_build_object('ligado', false);
  end if;
  -- Uma rodada de cada vez: a que chegar no meio de outra sai sem fazer nada.
  if not pg_try_advisory_xact_lock(hashtextextended('app.funil_rodar', 0)) then
    return jsonb_build_object('ocupado', true);
  end if;
  begin
    v_leituras := app.funil_guardar_leituras();
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_guardar_leituras: % (%)', sqlerrm, sqlstate;
  end;

  for r in
    select c.id, f.conversation_id is null as nova
      from public.conversations c
      left join public.funil_clientes f on f.conversation_id = c.id
     where (c.last_inbound_at > now() - interval '35 days' and (f.conversation_id is not null or app.diario_com_quem(c.id) = 'cliente'))
        or f.temperatura in ('morno', 'quente')
        or (f.conversation_id is not null
            and exists (select 1 from public.organizations o
                         where o.id = c.organization_id and o.temperature_override is not null))
        or (f.conversation_id is null and exists (select 1 from public.funil_leituras l where l.conversation_id = c.id))
     order by c.last_inbound_at desc nulls last
     limit 1000
  loop
    -- Uma conversa com problema não segura as outras.
    begin
      if r.nova then
        v_mudancas := v_mudancas + app.funil_refazer(r.id);
      end if;
      if app.funil_anotar(r.id, now(), 'funil') then
        v_mudancas := v_mudancas + 1;
      end if;
    exception when others then
      v_erros := v_erros + 1;
      raise warning 'funil_rodar (%): % (%)', r.id, sqlerrm, sqlstate;
    end;
  end loop;

  -- O aviso com problema não desfaz a temperatura. Na próxima rodada ele tenta de novo.
  begin
    v_avisos := app.funil_avisar(now());
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_avisar: % (%)', sqlerrm, sqlstate;
  end;
  -- Nem a sugestão de etapa desfaz a temperatura ou o aviso.
  begin
    v_sugestoes := app.funil_sugerir_etapas(now());
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_sugerir_etapas: % (%)', sqlerrm, sqlstate;
  end;
  return jsonb_build_object('leituras', v_leituras, 'mudancas', v_mudancas,
                            'avisos', v_avisos, 'sugestoes', v_sugestoes, 'erros', v_erros);
end $$;
comment on function app.funil_rodar() is
  'O relógio do Funil (Imova, 30/11/2026, pg_cron a cada minuto): guarda as leituras novas, refaz a temperatura das conversas de clientes com mensagem nos últimos 35 dias, ainda mornas ou quentes, ou marcadas pela equipe, põe na fila o aviso de cliente quente e sugere a etapa. Não muda deals, não manda mensagem ao cliente e não chama a IA.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O que a equipe decide
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.funil_sugestao_confirmar(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu      uuid := auth.uid();
  s         public.funil_sugestoes%rowtype;
  d         public.deals%rowtype;
  x         record;
  v_cfg     jsonb := app.ficha_automatica_config();
  v_texto   text;
  v_antes   text;
  v_espera  boolean;       -- o cliente escreveu por último, e nem a IA respondeu
  v_acao    text;
  v_acao_em timestamptz;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into s from public.funil_sugestoes f where f.id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if s.situacao <> 'aberta' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', s.situacao);
  end if;
  select * into d from public.deals y where y.id = s.deal_id for update;
  if d.stage_id <> s.de_etapa then
    return jsonb_build_object('ok', false, 'motivo', 'etapa_mudou');
  end if;
  -- O fato ainda vale? (A visita pode ter sido cancelada há segundos.)
  select * into x from app.funil_etapa_calcular(s.conversation_id, now()) y
   where y.deal_id = s.deal_id and y.para_etapa = s.para_etapa;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_vale_mais');
  end if;
  -- Estes pedem um dado (o motivo da perda, a data da visita): vão pela folha de mover.
  if x.motivo in ('sem_interesse', 'fechou_com_outro', 'visita_combinada') then
    return jsonb_build_object('ok', false, 'motivo', 'precisa_da_folha');
  end if;

  -- O próximo passo da etapa nova, com o texto e o prazo de `proxima_acao_calcular`.
  -- Ela só conta resposta de gente: numa conversa que a IA já respondeu, escreveria
  -- "Responder a mensagem". Se o cliente espera mesmo, quem escreve é ela.
  select coalesce(max(m.created_at) filter (where m.direction = 'in'::app.msg_direction)
                  > max(m.created_at) filter (where m.direction = 'out'::app.msg_direction
                                                and m.status not in ('queued'::app.msg_status, 'failed'::app.msg_status)),
                  true)
    into v_espera
    from public.messages m
   where m.conversation_id = s.conversation_id
     and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type);
  if x.motivo = 'visita_na_agenda' or not v_espera then
    select n.texto, n.em into v_acao, v_acao_em
      from public.stages st
      join (values
        ('demonstracao_marcada',   'Fazer a visita',            x.quando),
        ('demonstracao_realizada', 'Enviar a proposta',         app.proxima_acao_dia(now(), 1)),
        ('parceria_aceita',        'Acompanhar a proposta',
           app.proxima_acao_dia(now(), coalesce((v_cfg ->> 'acompanhar_em_dias')::int, 3))),
        ('nutricao',               'Reativar com uma novidade',
           app.proxima_acao_dia(now(), coalesce((v_cfg ->> 'reativar_em_dias')::int, 30)))
      ) n (slug, texto, em) on n.slug = st.slug
     where st.id = s.para_etapa;
  end if;

  -- O motivo vai no mesmo comando, para o histórico; o GUC cobre a repetição do
  -- mesmo texto, como em `public.move_deal`.
  v_texto := 'Sugestão do Funil: ' || app.funil_sugestao_texto(x.motivo, x.quando);
  v_antes := current_setting('app.stage_reason', true);
  perform set_config('app.stage_reason', v_texto, true);
  update public.deals y
     set stage_id = s.para_etapa,
         stage_change_reason = v_texto,
         -- Negócio sem dono: quem move assume, como na folha de mover.
         owner_id = coalesce(y.owner_id, v_eu),
         next_action = v_acao,
         next_action_at = v_acao_em
   where y.id = d.id;
  perform set_config('app.stage_reason', coalesce(v_antes, ''), true);

  update public.funil_sugestoes f
     set situacao = 'aceita', decidida_em = now(), decidida_por = v_eu,
         motivo = x.motivo, fato_em = x.fato_em, quando = x.quando,
         texto = app.funil_sugestao_texto(x.motivo, x.quando)
   where f.id = s.id;

  -- O cliente está esperando: a regra escreve "Responder a mensagem" já, sem esperar
  -- o próximo minuto.
  if v_acao is null then
    begin
      perform app.proxima_acao_gravar(d.id);
    exception when others then
      raise warning 'proxima_acao_gravar (%): % (%)', d.id, sqlerrm, sqlstate;
    end;
  end if;
  return jsonb_build_object('ok', true, 'para', (select st.name from public.stages st where st.id = s.para_etapa));
end $$;
comment on function public.funil_sugestao_confirmar(bigint) is
  'A equipe aceita a etapa sugerida pelo Funil (Imova, 30/11/2026; admin, gestor e SDR): confere tudo de novo e muda a etapa em nome de quem clicou. precisa_da_folha = pede um dado e sai por move_deal.';
revoke all on function public.funil_sugestao_confirmar(bigint) from public, anon;
grant execute on function public.funil_sugestao_confirmar(bigint) to authenticated;

create or replace function public.funil_sugestao_recusar(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu uuid := auth.uid();
  v_s  text;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select f.situacao into v_s from public.funil_sugestoes f where f.id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if v_s <> 'aberta' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', v_s);
  end if;
  update public.funil_sugestoes f
     set situacao = 'recusada', decidida_em = now(), decidida_por = v_eu
   where f.id = p_id;
  return jsonb_build_object('ok', true);
end $$;
comment on function public.funil_sugestao_recusar(bigint) is
  'O "Agora não" da equipe para a etapa sugerida pelo Funil (Imova, 30/11/2026; admin, gestor e SDR). A mesma etapa só volta a ser sugerida com um fato mais novo.';
revoke all on function public.funil_sugestao_recusar(bigint) from public, anon;
grant execute on function public.funil_sugestao_recusar(bigint) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O diário mostra a sugestão de etapa, e o resumo, o Funil
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diario_tudo(p_desde timestamptz, p_ate timestamptz)
returns table (id text, diario_id bigint, agente text, tarefa text, situacao text, comecou_em timestamptz,
               terminou_em timestamptz, conversation_id uuid, imovel_codigo text, motivo text,
               com_quem text, numeros jsonb, origem text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'tarefa:' || d.id, d.id, d.agente, d.tarefa,
         -- A tarefa que passou de 10 minutos sem fim foi interrompida (o worker caiu no meio).
         case when d.situacao = 'fazendo' and d.comecou_em < clock_timestamp() - interval '10 minutes'
              then 'parou' else d.situacao end,
         d.comecou_em, d.terminou_em, d.conversation_id, d.imovel_codigo, d.motivo,
         case when d.conversation_id is null then null else app.diario_com_quem(d.conversation_id) end,
         '{}'::jsonb, d.origem
    from public.agentes_diario d
   where d.situacao <> 'nada_a_fazer' and d.comecou_em >= p_desde and d.comecou_em < p_ate
  union all
  select 'coleta:' || c.id, null, 'cientista', 'coletar',
         case c.situacao when 'ok' then 'feito' when 'erro' then 'erro'
              else case when c.inicio < clock_timestamp() - interval '2 hours' then 'parou' else 'fazendo' end end,
         c.inicio, c.fim, null, null, null, null,
         jsonb_build_object('fonte', c.fonte, 'anuncios', coalesce(c.quantos, 0), 'novos', coalesce(c.novos, 0)),
         'mercado'
    from public.mercado_coletas c
   where c.inicio >= p_desde and c.inicio < p_ate
  union all
  select 'estudo:' || m.id, null, 'cientista', 'estudar_imovel', 'feito',
         m.executado_em, m.executado_em, null, m.imovel_codigo, null, null,
         jsonb_build_object('vantagens', coalesce(m.n_argumentos, 0)), 'mercado'
    from public.mercado_motor_execucoes m
   where m.executado_em >= p_desde and m.executado_em < p_ate
  union all
  -- A sugestão de etapa nasce no banco, pela regra, sem tarefa na fila.
  select 'etapa:' || s.id, null, 'funil', 'sugerir_etapa', 'feito',
         s.criada_em, s.criada_em, s.conversation_id, null, s.motivo,
         app.diario_com_quem(s.conversation_id), '{}'::jsonb, 'funil'
    from public.funil_sugestoes s
   where s.criada_em >= p_desde and s.criada_em < p_ate
$$;

create or replace function public.agentes_diario_resumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje timestamptz := date_trunc('day', clock_timestamp() at time zone 'America/Fortaleza')
                          at time zone 'America/Fortaleza';
begin
  if auth.uid() is null or not app.is_manager() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    with t as (
      -- Teste e treino não contam como trabalho; com Colaborador, só o total separado.
      select x.* from app.diario_tudo(least(clock_timestamp() - interval '7 days', v_hoje), 'infinity') x
       where x.com_quem is distinct from 'teste'
    )
    select jsonb_agg(jsonb_build_object(
             'agente', a.agente,
             'agora', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'tarefa', f.tarefa,
                                         'comecou_em', f.comecou_em) order by f.comecou_em)
                                  from t f where f.agente = a.agente and f.situacao = 'fazendo'), '[]'::jsonb),
             'ultima', (select jsonb_build_object('id', u.id, 'tarefa', u.tarefa, 'situacao', u.situacao,
                                                  'terminou_em', u.terminou_em)
                          from t u where u.agente = a.agente and u.terminou_em is not null
                         order by u.terminou_em desc, u.id desc limit 1),
             'hoje', (select jsonb_build_object('feitas', count(*) filter (where h.situacao = 'feito'),
                                                'erros', count(*) filter (where h.situacao in ('erro', 'parou')))
                        from t h where h.agente = a.agente and h.comecou_em >= v_hoje
                                   and (h.com_quem is null or h.com_quem in ('cliente', 'parceiro'))),
             'semana', (select jsonb_build_object('feitas', count(*) filter (where s.situacao = 'feito'),
                                                  'erros', count(*) filter (where s.situacao in ('erro', 'parou')))
                          from t s where s.agente = a.agente and s.comecou_em >= clock_timestamp() - interval '7 days'
                                     and (s.com_quem is null or s.com_quem in ('cliente', 'parceiro'))),
             'semana_com_a_equipe', (select count(*) from t e
                                      where e.agente = a.agente and e.com_quem = 'colaborador' and e.situacao = 'feito'
                                        and e.comecou_em >= clock_timestamp() - interval '7 days')
           ) order by a.ordem)
      from (values ('corretor', 1), ('funil', 2), ('cientista', 3), ('avaliadora', 4)) a (agente, ordem)
  ), '[]'::jsonb);
end $$;

create or replace function app.diario_trazer_historico()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ate timestamptz := coalesce((select min(d.comecou_em) from public.agentes_diario d where d.origem = 'worker'),
                                clock_timestamp());
  v_n   int;
  v_m   int;
begin
  insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                     conversation_id, chave, motivo, ai_run_id, origem)
  select 'corretor', x.tarefa, x.situacao, x.fim - make_interval(secs => x.ms / 1000.0), x.fim,
         x.conversation_id, x.chave, x.motivo, x.ai_run_id, 'historico'
    from (
      select case when exists (select 1 from public.ia_retomadas t where t.ia_resposta_id = r.id)
                    or r.acao = 'retomou' then 'retomar'
                  when r.detalhes ->> 'escolha' = 'escrita' then 'responder_decisao'
                  else 'responder' end as tarefa,
             'feito' as situacao, r.criada_em as fim, coalesce(a.latency_ms, 0) as ms,
             r.conversation_id, 'historico:resposta:' || r.id as chave,
             case when r.detalhes ->> 'escolha' = 'escrita' and r.detalhes ->> 'reescrita' = 'false'
                  then 'saiu_como_o_admin_escreveu'
                  else app.diario_codigo(r.acao) end as motivo, a.id as ai_run_id
        from public.ia_respostas r
        left join public.ai_runs a on a.id = r.ai_run_id
       where r.acao <> 'nao_respondeu'
         -- A foto é a segunda mensagem da mesma resposta.
         and not (r.detalhes ? 'foto')
         and not app.diario_automatica(r.prompt_version, r.detalhes)
         and r.criada_em < v_ate
    ) x
  on conflict (chave) where origem = 'historico' do nothing;
  get diagnostics v_n = row_count;

  insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                     conversation_id, chave, ai_run_id, origem)
  select m.agente, m.tarefa, case when a.status = 'ok' then 'feito' else 'erro' end,
         a.created_at - make_interval(secs => coalesce(a.latency_ms, 0) / 1000.0), a.created_at,
         c.id, 'historico:chamada:' || a.id, a.id, 'historico'
    from public.ai_runs a
    join public.conversations c on c.id = a.conversation_id
    join (values
      ('leitura-do-cliente',        'funil',      'ler_conversa'),
      ('resumo-da-passagem',        'corretor',   'resumir_passagem'),
      ('canal-de-chegada',          'corretor',   'descobrir_chegada'),
      ('conselheiro-do-lead',       'funil',      'sugerir_passo'),
      ('avaliacao-do-atendimento',  'avaliadora', 'avaliar_atendimento')
    ) m (prompt, agente, tarefa) on m.prompt = split_part(a.prompt_version, '@', 1)
   where a.created_at < v_ate
  on conflict (chave) where origem = 'historico' do nothing;
  get diagnostics v_m = row_count;
  return v_n + v_m;
end $$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. A próxima ação enxerga a visita que é tarefa
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.proxima_acao_calcular(p_deal_id uuid, p_agora timestamptz default now())
returns table (regra text, texto text, em timestamptz, motivo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_cfg      jsonb := app.ficha_automatica_config();
  d          record;
  v_cliente  boolean;
  v_entrada  timestamptz;   -- última mensagem do cliente
  v_nossa    timestamptz;   -- última mensagem de gente do time que saiu
  v_primeiro text;
  r          record;
begin
  select dl.id, dl.organization_id, dl.status, dl.entered_stage_at, dl.created_at,
         s.slug, s.is_entry, s.is_dormant, s.is_lost, s.is_won, s.is_optout, p.slug as funil,
         o.name, o.do_not_contact
    into d
    from public.deals dl
    join public.stages s on s.id = dl.stage_id
    join public.pipelines p on p.id = dl.pipeline_id
    join public.organizations o on o.id = dl.organization_id and o.deleted_at is null
   where dl.id = p_deal_id;
  if not found
     or d.status not in ('open'::app.deal_status, 'nurturing'::app.deal_status)
     or d.is_lost or d.is_won or d.is_optout or d.do_not_contact
     or app.is_suppressed_target(d.organization_id, null) then
    return;
  end if;
  v_cliente := d.funil = 'produtor';
  v_primeiro := nullif(split_part(btrim(d.name), ' ', 1), '');

  -- As mensagens, como a atitude do cliente as lê: aviso do WhatsApp não é
  -- ninguém falando, e mensagem que não saiu (fila, falha) não é "nós falamos".
  select max(m.created_at) filter (where m.direction = 'in'),
         max(m.created_at) filter (where m.direction = 'out' and m.author_kind = 'human'
                                     and m.status not in ('queued', 'failed')
                                     and m.type not in ('reaction', 'system'))
    into v_entrada, v_nossa
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where c.organization_id = d.organization_id
     and m.created_at <= p_agora
     and m.type <> 'system';

  -- 1. O cliente está esperando: responder vem antes de tudo. Em Nutrição, só
  -- o que ele escreveu depois de o negócio ser posto lá (o de antes já foi
  -- olhado por quem decidiu esperar).
  if v_entrada is not null and (v_nossa is null or v_entrada > v_nossa)
     and not (d.is_dormant and v_entrada <= d.entered_stage_at) then
    regra := 'responder';
    texto := 'Responder a mensagem';
    em := v_entrada;
    motivo := coalesce(v_primeiro, 'O cliente') || ' escreveu e ainda não teve resposta';
    return next; return;
  end if;

  -- 2. Visita (ou avaliação) marcada: o compromisso é a próxima ação.
  -- No funil Clientes vale também a visita que é tarefa (a aceita pelo aviso do
  -- celular, 30/11/2026), menos a reserva que ainda espera o cliente confirmar.
  select x.inicio, x.fim into r
    from (select rn.inicio, rn.fim
            from public.reunioes rn
           where rn.organization_id = d.organization_id
             and rn.estado in ('a_confirmar', 'marcada', 'confirmada')
          union all
          select t.due_at, t.due_at + make_interval(mins =>
                   coalesce((app.reuniao_config() ->> 'duracao_visita_min')::int, 45))
            from public.tasks t
           where v_cliente
             and t.organization_id = d.organization_id
             and t.kind = 'visit'::app.task_kind
             and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
             and t.due_at is not null
             and not exists (select 1 from public.visita_pedidos v
                              where v.task_id = t.id and v.situacao = 'outro_dia'
                                and v.resposta_do_cliente is null)) x
   order by (x.fim > p_agora) desc, x.inicio
   limit 1;
  if r.inicio is not null then
    if r.fim > p_agora then
      regra := 'fazer_visita';
      texto := case when v_cliente then 'Fazer a visita' else 'Fazer a avaliação' end;
      em := r.inicio;
      motivo := case when v_cliente then 'Visita marcada na agenda' else 'Avaliação marcada na agenda' end;
    else
      regra := 'registrar_visita';
      texto := case when v_cliente then 'Registrar como foi a visita' else 'Registrar como foi a avaliação' end;
      em := r.fim;
      motivo := 'O horário passou e a agenda ainda não sabe como foi';
    end if;
    return next; return;
  end if;

  -- 3. Pela etapa.
  if d.is_dormant then
    regra := 'reativar';
    texto := 'Reativar com uma novidade';
    em := app.proxima_acao_dia(d.entered_stage_at, coalesce((v_cfg ->> 'reativar_em_dias')::int, 30));
    motivo := 'Em nutrição desde ' || to_char(d.entered_stage_at at time zone 'America/Fortaleza', 'DD/MM');
  elsif d.is_entry or d.slug = 'contatado' then
    if v_nossa is null and v_entrada is null then
      regra := 'primeiro_contato';
      texto := 'Primeiro contato';
      em := app.proxima_acao_dia(d.created_at, 1);
      motivo := 'Ainda ninguém falou com ' || coalesce(v_primeiro, 'esta pessoa');
    else
      regra := 'retomar';
      texto := 'Retomar a conversa';
      em := app.proxima_acao_dia(coalesce(v_nossa, d.entered_stage_at),
                                 coalesce((v_cfg ->> 'retomar_sem_resposta_em_dias')::int, 3));
      motivo := 'Mandamos mensagem e ' || coalesce(v_primeiro, 'a pessoa') || ' ainda não respondeu';
    end if;
  elsif d.slug = 'respondeu' then
    if v_nossa is null then
      regra := 'marcar_visita';
      texto := case when v_cliente then 'Marcar a visita' else 'Marcar a avaliação' end;
      em := app.proxima_acao_dia(d.entered_stage_at, 1);
      motivo := 'A conversa começou: o próximo passo é a ' || case when v_cliente then 'visita' else 'avaliação' end;
    else
      regra := 'retomar';
      texto := 'Retomar a conversa';
      em := app.proxima_acao_dia(v_nossa, coalesce((v_cfg ->> 'retomar_em_dias')::int, 2));
      motivo := 'Respondemos; se ' || coalesce(v_primeiro, 'a pessoa') || ' não voltar, retomar';
    end if;
  elsif d.slug in ('reuniao_marcada', 'demonstracao_marcada') then
    regra := 'marcar_visita';
    texto := case when v_cliente then 'Marcar a visita na agenda' else 'Marcar a avaliação na agenda' end;
    em := app.proxima_acao_dia(d.entered_stage_at, 1);
    motivo := 'A etapa diz que está marcada, mas a agenda não tem horário';
  elsif d.slug in ('apresentacao_realizada', 'demonstracao_realizada') then
    if v_cliente then
      regra := 'enviar_proposta';
      texto := 'Enviar a proposta';
      motivo := 'Visita feita: o próximo passo é a proposta';
    else
      regra := 'pedir_documentacao';
      texto := 'Pedir a documentação do imóvel';
      motivo := 'Avaliação feita: o próximo passo é a documentação';
    end if;
    em := app.proxima_acao_dia(d.entered_stage_at, 1);
  elsif d.slug in ('cadastro_em_andamento', 'parceria_aceita') then
    if v_cliente then
      regra := 'acompanhar_proposta';
      texto := 'Acompanhar a proposta';
      motivo := 'Proposta com o cliente';
    else
      regra := 'acompanhar_documentacao';
      texto := 'Acompanhar a documentação';
      motivo := 'Documentação em andamento';
    end if;
    em := app.proxima_acao_dia(greatest(d.entered_stage_at, coalesce(v_nossa, d.entered_stage_at)),
                               coalesce((v_cfg ->> 'acompanhar_em_dias')::int, 3));
  else
    return;
  end if;
  return next;
end $$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 8. A primeira rodada
  -- -------------------------------------------------------------------
  execute 'select app.funil_sugerir_etapas()';
end
$imova$;
