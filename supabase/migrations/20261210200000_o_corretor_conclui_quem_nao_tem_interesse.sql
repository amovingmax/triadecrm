-- =====================================================================
-- O Corretor conclui também a conversa de quem não tem mais interesse (Imova, 10/12/2026)
-- =====================================================================
-- Pedido do dono (10/12), com o print da conversa do Thiago: o 1.338 m² foi
-- vendido, ele respondeu "obrigado, só tinha interesse no de 1338 m²", a IA
-- respondeu (e convidou para o e-mail) e a conversa ficou aberta. "Esse cliente
-- já finalizou a conversa e não pretende continuar, essa conversa deve ser dada
-- como Concluída." Ele aprovou a proposta ("Sim, pode montar no localhost").
--
-- POR QUE NÃO CONCLUÍA: a regra de 07/12 (20261207160000) só julga o SILÊNCIO do
-- Corretor (o cliente só encerrou e a IA ficou calada). Quando a IA responde ao
-- "obrigado", a última palavra é nossa e não há silêncio para julgar.
--
-- O QUE MUDA: `app.corretor_concluir()` julga também, uma vez cada, a última
-- mensagem NOSSA (da IA ou da equipe) quando, juntos:
--   * o Funil marcou o cliente como sem interesse (`funil_clientes.motivos` tem
--     `sem_interesse`, temperatura fria). Esse sinal some sozinho quando o
--     cliente volta a mostrar interesse (`app.funil_calcular`);
--   * o Funil leu a conversa DEPOIS da última mensagem do cliente;
--   * a última mensagem (sem reação nem aviso do sistema) é nossa, de 1 hora
--     atrás (`corretor.conclui.espera_min`) e de depois de
--     `corretor.conclui.sem_interesse_desde`.
-- Aí valem as MESMAS travas de antes (`app.corretor_trava`, com a nossa última
-- mensagem como referência: se alguém escreveu depois dela, segura), e a
-- conclusão é a mesma do botão. No diário do Corretor o motivo é
-- `cliente_sem_interesse` (a aba diz "não tem mais interesse, e nada ficou
-- pendente"). O cliente escrevendo traz a conversa de volta, como sempre.
--
-- `corretor_conclusoes` guarda os dois casos: `caso` = so_encerrou (o silêncio,
-- `ia_resposta_id`) ou sem_interesse (a nossa última mensagem, `mensagem_id`);
-- `silencio_em` é a hora do silêncio ou da nossa última mensagem.
--
-- ENSAIO (10/12, produção, desfeito): 2 conversas abertas sem interesse, as duas
-- terminadas de verdade (Thiago, 10/12; Silvana, 07/12). Ver o CHANGELOG.
--
-- A IA não muda. Custo de IA: zero. Na KOMUNE não faz nada.
--
-- COMO DESLIGAR SÓ ESTE CASO (o silêncio continua):
--   update public.app_settings set value = jsonb_set(value, '{sem_interesse_desde}', '"infinity"')
--    where key = 'corretor.conclui';
-- COMO DESFAZER: reaplicar `app.corretor_concluir` da 20261207160000; depois
--   delete from public.corretor_conclusoes where caso = 'sem_interesse';
--   e voltar a tabela (ia_resposta_id como chave, sem caso/mensagem_id/id).
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O Corretor conclui a conversa só na Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A tabela passa a guardar os dois casos
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.corretor_conclusoes
  add column if not exists id bigint generated always as identity,
  add column if not exists caso text not null default 'so_encerrou',
  add column if not exists mensagem_id uuid references public.messages (id) on delete cascade;
alter table public.corretor_conclusoes drop constraint if exists corretor_conclusoes_pkey;
alter table public.corretor_conclusoes add constraint corretor_conclusoes_pkey primary key (id);
alter table public.corretor_conclusoes alter column ia_resposta_id drop not null;
alter table public.corretor_conclusoes drop constraint if exists corretor_conclusoes_caso;
alter table public.corretor_conclusoes add constraint corretor_conclusoes_caso check (
  (caso = 'so_encerrou' and ia_resposta_id is not null and mensagem_id is null)
  or (caso = 'sem_interesse' and mensagem_id is not null and ia_resposta_id is null));
create unique index if not exists corretor_conclusoes_silencio_uma_vez
  on public.corretor_conclusoes (ia_resposta_id) where ia_resposta_id is not null;
create unique index if not exists corretor_conclusoes_mensagem_uma_vez
  on public.corretor_conclusoes (mensagem_id) where mensagem_id is not null;
comment on table public.corretor_conclusoes is
  'Cada fim de conversa julgado uma vez, 1 hora depois: o silêncio do Corretor quando o cliente só encerrou (caso so_encerrou, 07/12/2026) ou a nossa última mensagem a quem o Funil leu como sem interesse (caso sem_interesse, 10/12/2026). Concluiu a conversa, ou segurou e por quê (trava). Gravada só por app.corretor_concluir.';
comment on column public.corretor_conclusoes.silencio_em is
  'A hora do silêncio do Corretor (so_encerrou) ou da nossa última mensagem (sem_interesse).';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. Desde quando vale o caso novo
  -- -------------------------------------------------------------------
  update public.app_settings
     set value = value || jsonb_build_object('sem_interesse_desde', '2026-12-01T00:00:00-03:00')
   where key = 'corretor.conclui'
     and not (value ? 'sem_interesse_desde');

  -- -------------------------------------------------------------------
  -- 3. A rodada, com os dois casos
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.corretor_concluir(p_limite int default 20)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg      jsonb := coalesce((select s.value from public.app_settings s where s.key = 'corretor.conclui'),
                               '{}'::jsonb);
  v_espera   interval := make_interval(mins => greatest(coalesce((v_cfg ->> 'espera_min')::int, 60), 10));
  v_desde    timestamptz := coalesce((v_cfg ->> 'desde')::timestamptz, 'infinity'::timestamptz);
  v_desde_si timestamptz := coalesce((v_cfg ->> 'sem_interesse_desde')::timestamptz, 'infinity'::timestamptz);
  v_limite   int := greatest(coalesce(p_limite, 20), 1);
  x          record;
  v_trava    text;
  v_fechadas int;
  v_n        int := 0;
begin
  if not coalesce((v_cfg ->> 'ligado')::boolean, false) or not app.concluir_ligado() then
    return 0;
  end if;

  -- 1) O silêncio do Corretor: o cliente só encerrou (07/12/2026).
  for x in
    select r.id, r.conversation_id, r.em_resposta_a, r.criada_em
      from public.ia_respostas r
     where r.acao = 'nao_respondeu'
       and r.em_resposta_a is not null
       and r.criada_em >= v_desde
       and r.criada_em <= clock_timestamp() - v_espera
       and not exists (select 1 from public.corretor_conclusoes k where k.ia_resposta_id = r.id)
     order by r.criada_em
     limit v_limite
  loop
    v_fechadas := 0;
    -- A mensagem nova do cliente atualiza esta mesma linha da conversa. Com ela
    -- presa, uma mensagem chegando agora espera esta conclusão terminar (e a traz
    -- de volta), ou termina antes e a trava abaixo a vê.
    perform 1 from public.conversations c where c.id = x.conversation_id for update;
    v_trava := app.corretor_trava(x.conversation_id, x.em_resposta_a);

    if v_trava is null then
      update public.conversations
         set arquivada_em = now(), arquivada_por = null, updated_at = now()
       where id = x.conversation_id and arquivada_em is null;
      v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
      insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                         conversation_id, motivo, origem, chave)
      values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
              x.conversation_id, 'cliente_so_encerrou', 'banco', 'concluir_conversa:' || x.id);
    end if;

    insert into public.corretor_conclusoes (caso, ia_resposta_id, conversation_id, silencio_em, resultado,
                                            trava, tarefas_fechadas)
    values ('so_encerrou', x.id, x.conversation_id, x.criada_em,
            case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
    v_n := v_n + 1;
  end loop;

  -- 2) O cliente sem interesse, com a última palavra nossa (10/12/2026).
  for x in
    select f.conversation_id, u.id as mensagem_id, u.created_at
      from public.funil_clientes f
      join public.conversations c on c.id = f.conversation_id and c.arquivada_em is null
      cross join lateral (
        select m.id, m.direction, m.created_at
          from public.messages m
         where m.conversation_id = f.conversation_id
           and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
         order by m.created_at desc, m.id desc
         limit 1) u
     where f.temperatura = 'frio'
       and 'sem_interesse' = any (f.motivos)
       and u.direction = 'out'::app.msg_direction
       and u.created_at >= v_desde_si
       and u.created_at <= clock_timestamp() - v_espera
       -- O Funil leu a conversa depois da última mensagem do cliente.
       and f.atualizada_em >= (select max(m.created_at) from public.messages m
                                where m.conversation_id = f.conversation_id
                                  and m.direction = 'in'::app.msg_direction
                                  and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type))
       and not exists (select 1 from public.corretor_conclusoes k where k.mensagem_id = u.id)
     order by u.created_at
     limit v_limite
  loop
    v_fechadas := 0;
    perform 1 from public.conversations c where c.id = x.conversation_id for update;
    -- A referência é a nossa última mensagem: se alguém escreveu depois, segura.
    v_trava := app.corretor_trava(x.conversation_id, x.mensagem_id);

    if v_trava is null then
      update public.conversations
         set arquivada_em = now(), arquivada_por = null, updated_at = now()
       where id = x.conversation_id and arquivada_em is null;
      v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
      insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                         conversation_id, motivo, origem, chave)
      values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
              x.conversation_id, 'cliente_sem_interesse', 'banco',
              'concluir_conversa:msg:' || x.mensagem_id);
    end if;

    insert into public.corretor_conclusoes (caso, mensagem_id, conversation_id, silencio_em, resultado,
                                            trava, tarefas_fechadas)
    values ('sem_interesse', x.mensagem_id, x.conversation_id, x.created_at,
            case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.corretor_concluir(int) is
  'O Corretor conclui a conversa (Imova): (1) cada silêncio dele quando o cliente só encerrou (07/12/2026) e (2) a nossa última mensagem a quem o Funil leu como sem interesse (10/12/2026), de 1 hora atrás, cada um julgado uma vez; se app.corretor_trava não acha nada pendente, conclui como o botão (arquivada_por nulo = o Corretor), fecha as tarefas como o botão e anota no diário da aba Agentes. Devolve quantos julgou. pg_cron a cada 5 minutos.';
revoke all on function app.corretor_concluir(int) from public, anon, authenticated;
  $ddl$;
end
$imova$;
