-- =====================================================================
-- O Corretor conclui a conversa quando o cliente só encerrou (Imova, 07/12/2026)
-- =====================================================================
-- Pergunta do dono (07/12): "O agente corretor já finaliza conversas de forma
-- autônoma?" Não: só o botão Concluir, de uma pessoa. Ele pediu a proposta, viu
-- o protótipo com os 8 fins de conversa reais e aprovou ("Aprovo, pode montar
-- no localhost"): 1 hora de espera e as travas abaixo.
--
-- POR QUE: quando o cliente só encerra ("ok", "obrigada", "👍"), o Corretor já
-- fica calado (`ia_respostas.acao = 'nao_respondeu'`). A última palavra fica sendo
-- do cliente, e o Meu dia pede "Responder no WhatsApp" até alguém concluir à mão
-- (a Josy, em 27/11, ficou 3 dias assim).
--
-- O QUE MUDA: `app.corretor_concluir()`, a cada 5 minutos pelo pg_cron, olha cada
-- silêncio do Corretor de 1 hora atrás (`corretor.conclui.espera_min`) e, se nada
-- segura, conclui a conversa como o botão: `arquivada_em`, as tarefas abertas
-- fechadas por `app.concluir_fecha_tarefas` (a visita e a reunião marcadas
-- ficam), fora do Meu dia, e a conversa volta sozinha quando o cliente escreve
-- (o gatilho de sempre). `arquivada_por` fica NULO: é como a tela sabe que foi o
-- Corretor ("Concluída hoje pelo Corretor"). A aba Agentes mostra a conclusão no
-- diário do Corretor (`agentes_diario`, tarefa `concluir_conversa`, origem banco).
--
-- CADA SILÊNCIO É JULGADO UMA VEZ, na hora certa, e fica anotado em
-- `public.corretor_conclusoes` (concluiu, ou segurou e por quê). O que foi
-- segurado não é concluído mais tarde: a conversa fica com a equipe, como hoje.
--
-- SEGURA (`app.corretor_trava`), na ordem:
--   ja_concluida       alguém já concluiu;
--   nao_e_cliente      não é a caixa Clientes (parceiro, colaborador, treino, teste);
--   bloqueada          a conversa está bloqueada;
--   escreveram_depois  depois do "obrigada" alguém escreveu: o cliente de novo,
--                      a equipe, a IA, um aviso (reação não conta);
--   pergunta_aberta    há pergunta aos admins sem resposta (`ia_decisoes`);
--   pedido_de_visita   há pedido de visita esperando os admins;
--   visita_marcada     há visita ou reunião marcada daqui para frente;
--   cliente_quente     o cliente está quente no Funil;
--   tarefa_da_equipe   há tarefa aberta criada por alguém da equipe (concluir a
--                      fecharia).
--
-- ENSAIO (07/12, só leitura): nos 8 silêncios reais de 19/11 a 07/12, concluiria
-- 2 (Monaisa e Josy) e seguraria 6 (2 escreveram de novo em 2 minutos; Matheus
-- com visita no dia seguinte; Danica com pergunta aberta; Barbie 2 vezes, com
-- visita, quente e pergunta aberta). Nenhuma conclusão errada.
--
-- Só os silêncios DEPOIS de ligar contam (`corretor.conclui.desde`): nada antigo
-- é concluído de surpresa. O Corretor (a IA) não muda: a resposta ao cliente e as
-- instruções são as mesmas. Custo de IA: zero.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESLIGAR (fica tudo, nada conclui):
--   update public.app_settings set value = jsonb_set(value, '{ligado}', 'false')
--    where key = 'corretor.conclui';
-- COMO DESFAZER:
--   select cron.unschedule('corretor_concluir');
--   drop function app.corretor_concluir(int); drop function app.corretor_trava(uuid, uuid);
--   drop table public.corretor_conclusoes;
--   delete from public.app_settings where key = 'corretor.conclui';
--   (as linhas `concluir_conversa` do diário podem ficar: são história.)
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O Corretor conclui a conversa só na Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O que foi julgado
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.corretor_conclusoes (
  ia_resposta_id   uuid primary key references public.ia_respostas (id) on delete cascade,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  silencio_em      timestamptz not null,
  julgado_em       timestamptz not null default clock_timestamp(),
  resultado        text not null check (resultado in ('concluiu', 'segurou')),
  trava            text check (trava ~ '^[a-z_]{3,40}$'),
  tarefas_fechadas int not null default 0,
  constraint corretor_conclusoes_trava_so_quando_segura check ((resultado = 'segurou') = (trava is not null))
);
create index if not exists corretor_conclusoes_conversa_idx
  on public.corretor_conclusoes (conversation_id, julgado_em desc);
alter table public.corretor_conclusoes enable row level security;
revoke all on public.corretor_conclusoes from public, anon, authenticated;
comment on table public.corretor_conclusoes is
  'Cada silêncio do Corretor (ia_respostas.acao = nao_respondeu) julgado uma vez, 1 hora depois (07/12/2026): concluiu a conversa, ou segurou e por quê (trava). Gravada só por app.corretor_concluir.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A configuração: ligado, a espera e desde quando vale
  -- -------------------------------------------------------------------
  insert into public.app_settings (key, value, description)
  values ('corretor.conclui',
          jsonb_build_object('ligado', true, 'espera_min', 60, 'desde', now()),
          'O Corretor conclui a conversa quando o cliente só encerrou (07/12/2026): ligado, minutos de espera depois do silêncio, e desde quando vale (silêncio anterior não conta).')
  on conflict (key) do nothing;

  -- -------------------------------------------------------------------
  -- 3. O que segura
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.corretor_trava(p_conversation_id uuid, p_ultima uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select x.id, x.organization_id, x.arquivada_em, x.bloqueada_em
      from public.conversations x
     where x.id = p_conversation_id
  ), u as (
    select m.id, m.created_at
      from public.messages m
     where m.id = p_ultima and m.conversation_id = p_conversation_id
  )
  select case
    when not exists (select 1 from c) or not exists (select 1 from u) then 'sem_conversa'
    when (select c.arquivada_em from c) is not null then 'ja_concluida'
    when app.diario_com_quem(p_conversation_id) is distinct from 'cliente' then 'nao_e_cliente'
    when (select c.bloqueada_em from c) is not null then 'bloqueada'
    -- `>=`: a hora da mensagem do cliente é a do celular dele, e a que chega
    -- depois pode ter a mesma hora.
    when exists (select 1 from public.messages m, u
                  where m.conversation_id = p_conversation_id
                    and m.id <> u.id
                    and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                    and m.created_at >= u.created_at) then 'escreveram_depois'
    when exists (select 1 from public.ia_decisoes d
                  where d.conversation_id = p_conversation_id
                    and d.situacao in ('aberta', 'consultando')) then 'pergunta_aberta'
    when exists (select 1 from public.visita_pedidos v
                  where v.conversation_id = p_conversation_id
                    and v.situacao = 'pendente') then 'pedido_de_visita'
    when exists (select 1 from public.visita_pedidos v
                  where v.conversation_id = p_conversation_id
                    and v.situacao in ('aprovada', 'outro_dia')
                    and v.marcada_para >= now())
      or exists (select 1 from public.tasks t, c
                  where c.organization_id is not null
                    and t.organization_id = c.organization_id
                    and t.kind in ('visit'::app.task_kind, 'meeting'::app.task_kind)
                    and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
                    and t.due_at >= now())
      or exists (select 1 from public.reunioes r, c
                  where (r.conversation_id = p_conversation_id
                         or (c.organization_id is not null and r.organization_id = c.organization_id))
                    and r.estado = 'marcada'
                    and r.inicio >= now())
      or exists (select 1 from public.calendly_agendamentos a, c
                  where c.organization_id is not null
                    and a.organization_id = c.organization_id
                    and a.situacao = 'agendado'
                    and a.inicio >= now()) then 'visita_marcada'
    when exists (select 1 from public.funil_clientes f
                  where f.conversation_id = p_conversation_id
                    and f.temperatura = 'quente') then 'cliente_quente'
    when exists (select 1 from public.tasks t, c
                  where c.organization_id is not null
                    and t.organization_id = c.organization_id
                    and t.status in ('todo'::app.task_status, 'doing'::app.task_status)
                    and t.created_by is not null) then 'tarefa_da_equipe'
  end
$$;
comment on function app.corretor_trava(uuid, uuid) is
  'O que impede o Corretor de concluir a conversa depois do silêncio dele (07/12/2026), ou nulo se nada impede. p_ultima é a mensagem do cliente que ele deixou sem resposta. Códigos no cabeçalho da migração 20261207160000.';
revoke all on function app.corretor_trava(uuid, uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A rodada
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
  x          record;
  v_trava    text;
  v_fechadas int;
  v_n        int := 0;
begin
  if not coalesce((v_cfg ->> 'ligado')::boolean, false) or not app.concluir_ligado() then
    return 0;
  end if;

  for x in
    select r.id, r.conversation_id, r.em_resposta_a, r.criada_em
      from public.ia_respostas r
     where r.acao = 'nao_respondeu'
       and r.em_resposta_a is not null
       and r.criada_em >= v_desde
       and r.criada_em <= clock_timestamp() - v_espera
       and not exists (select 1 from public.corretor_conclusoes k where k.ia_resposta_id = r.id)
     order by r.criada_em
     limit greatest(coalesce(p_limite, 20), 1)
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

    insert into public.corretor_conclusoes (ia_resposta_id, conversation_id, silencio_em, resultado,
                                            trava, tarefas_fechadas)
    values (x.id, x.conversation_id, x.criada_em,
            case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.corretor_concluir(int) is
  'O Corretor conclui a conversa (Imova, 07/12/2026): cada silêncio dele (o cliente só encerrou) de 1 hora atrás é julgado uma vez; se app.corretor_trava não acha nada pendente, conclui como o botão (arquivada_por nulo = o Corretor), fecha as tarefas como o botão e anota no diário da aba Agentes. Devolve quantos silêncios julgou. pg_cron a cada 5 minutos.';
revoke all on function app.corretor_concluir(int) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O relógio
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'corretor_concluir';
    perform cron.schedule('corretor_concluir', '*/5 * * * *', $cron$select app.corretor_concluir()$cron$);
  end if;
end
$imova$;
