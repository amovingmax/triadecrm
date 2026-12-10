-- =====================================================================
-- O Corretor conclui também as conversas de teste do time (Imova, 10/12/2026)
-- =====================================================================
-- Pedido do dono (10/12): o Janio testou ("Nada não, já resolvi. Obrigado!") e
-- a conversa não foi concluída. Motivo: a regra de 07/12 (migração
-- 20261207160000) só concluía a caixa Clientes, e a conversa de teste do time
-- (`ia.atendente.conversas_de_teste`, a do treino) contava como "não é cliente".
-- Pergunta: "Você quer que as conversas de teste do time também sejam concluídas
-- pelo Corretor?" Resposta: "Sim, quero que os testes também sejam concluídos".
--
-- O QUE MUDA: só a trava `nao_e_cliente` de `app.corretor_trava`. Agora segura
-- só parceiro e colaborador de verdade; a conversa de teste segue as mesmas
-- travas de um cliente. O resto (1 hora, cada silêncio julgado uma vez, como
-- conclui, a volta quando a pessoa escreve) não muda.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: rodar de novo o bloco "3. O que segura" da migração
-- 20261207160000 (a trava volta a ser `is distinct from 'cliente'`).
-- =====================================================================
do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    return;
  end if;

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
    -- Cliente, ou a conversa de teste do time (pedido do dono, 10/12/2026).
    when coalesce(app.diario_com_quem(p_conversation_id), '') not in ('cliente', 'teste') then 'nao_e_cliente'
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
  'O que impede o Corretor de concluir a conversa depois do silêncio dele (07/12/2026), ou nulo se nada impede. Vale para os clientes e, desde 10/12/2026, para as conversas de teste do time. p_ultima é a mensagem do cliente que ele deixou sem resposta. Códigos no cabeçalho da migração 20261207160000.';
revoke all on function app.corretor_trava(uuid, uuid) from public, anon, authenticated;
  $ddl$;
end
$imova$;
