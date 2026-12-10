-- =====================================================================
-- pgTAP — O Corretor conclui a conversa (migrações 20261207160000 e
-- 20261210130000, que passa a concluir também as conversas de teste do time)
--
-- Aprovado pelo dono em 07/12/2026: quando o cliente só encerrou e o Corretor
-- ficou calado, a conversa é concluída 1 hora depois, se nada estiver pendente.
-- Este arquivo prova:
--
--   1. CONCLUI como o botão: arquivada, sem pessoa (arquivada_por nulo = o
--      Corretor), tarefas automáticas fechadas, linha no diário do Corretor e o
--      julgamento anotado;
--   2. ANTES DE 1 HORA nada acontece; silêncio de antes de ligar não conta;
--   3. CADA TRAVA SEGURA, com o código certo: escreveram depois (cliente ou
--      equipe), pergunta aberta, pedido de visita, visita marcada, cliente
--      quente, tarefa da equipe, não é cliente (parceiro, colaborador), já
--      concluída; a conversa de TESTE do time é concluída como a de um cliente;
--   4. CADA SILÊNCIO É JULGADO UMA VEZ, e desligado não faz nada;
--   5. O CLIENTE ESCREVENDO traz a conversa de volta.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 236 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(41);

insert into public.allowed_users (email, role, note) values
  ('h236.g@teste.local', 'gestor', 'pgTAP 236');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023601'::uuid, 'h236.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
update public.app_settings
   set value = jsonb_build_object('ligado', true, 'espera_min', 60, 'desde', now() - interval '1 day')
 where key = 'corretor.conclui';

create function pg_temp.g() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000023601'::uuid
$$;
create temp table t236(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t236 where chave = p_chave
$$;

-- Um cliente com ficha e conversa: o Corretor respondeu, o cliente disse
-- "Obrigada" há `p_min` + 1 minutos e o Corretor ficou calado há `p_min`.
create function pg_temp.fim(p_chave text, p_tel text, p_min int) returns uuid
language plpgsql as $$
declare v_org uuid; v_conv uuid; v_msg uuid; v_sil uuid;
begin
  insert into public.organizations (name, phone_e164, source_id, collector, owner_id)
  values ('Cliente do pgTAP 236 ' || p_chave, p_tel,
          (select id from public.sources where slug = 'planilha'), 'pgtap236', pg_temp.g())
  returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999923600', p_tel, initcap(p_chave), v_org, pg_temp.g(),
          'aguardando_nos', now())
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Obrigada', 'system', 'crm', now() - make_interval(mins => p_min + 1))
  returning id into v_msg;
  v_sil := public.ia_atendente_registrar_silencio(v_conv, v_msg, 'Cliente só agradeceu.');
  update public.ia_respostas set criada_em = now() - make_interval(mins => p_min) where id = v_sil;
  insert into t236 values (p_chave, v_conv), (p_chave || '.org', v_org), (p_chave || '.msg', v_msg),
                          (p_chave || '.sil', v_sil);
  return v_conv;
end $$;
create function pg_temp.julgado(p_chave text) returns text language sql stable as $$
  select k.resultado || coalesce(':' || k.trava, '')
    from public.corretor_conclusoes k where k.ia_resposta_id = pg_temp.id(p_chave || '.sil')
$$;
create function pg_temp.concluida(p_chave text) returns boolean language sql stable as $$
  select arquivada_em is not null from public.conversations where id = pg_temp.id(p_chave)
$$;
create function pg_temp.tarefa(p_chave text, p_kind text, p_prazo interval, p_de_pessoa boolean)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.tasks (title, kind, due_at, assignee_id, organization_id, origin, created_by)
  values ('Tarefa pgTAP 236 ' || p_chave, p_kind::app.task_kind, now() + p_prazo, pg_temp.g(),
          pg_temp.id(p_chave || '.org'),
          case when p_de_pessoa then 'manual' else 'system' end,
          case when p_de_pessoa then pg_temp.g() end)
  returning id into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Os casos
-- ---------------------------------------------------------------------
-- Conclui: nada pendente, com uma tarefa automática aberta e a visita que já passou.
select pg_temp.fim('livre', '+5584988823601', 65);
insert into t236 values ('livre.auto', pg_temp.tarefa('livre', 'follow_up', interval '-1 day', false));
-- Cedo demais: o silêncio foi há 30 minutos.
select pg_temp.fim('cedo', '+5584988823602', 30);
-- De antes de ligar: o silêncio foi há 2 dias.
select pg_temp.fim('antigo', '+5584988823603', 2 * 24 * 60);
-- O cliente escreveu de novo depois do "Obrigada".
select pg_temp.fim('voltou', '+5584988823604', 65);
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.id('voltou'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'Mas não tinha escrito repasse na placa', 'system', 'crm', now() - interval '63 minutes');
-- Reação do cliente não conta como escrever.
select pg_temp.fim('reagiu', '+5584988823605', 65);
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at,
                             reage_a)
values (pg_temp.id('reagiu'), 'in'::app.msg_direction, 'reaction'::app.msg_type, 'received'::app.msg_status,
        '👍', 'system', 'crm', now() - interval '63 minutes', pg_temp.id('reagiu.msg'));
-- Alguém da equipe escreveu.
select pg_temp.fim('equipe', '+5584988823606', 65);
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                             sent_by, wa_message_id, created_at, sent_at)
values (pg_temp.id('equipe'), 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
        'pgtap236 nossa', 'human', 'echo', pg_temp.g(), 'wamid.PGTAP236.' || gen_random_uuid(),
        now() - interval '50 minutes', now() - interval '50 minutes');
-- Pergunta aberta aos admins.
select pg_temp.fim('pergunta', '+5584988823607', 65);
insert into public.ia_decisoes (conversation_id, tipo, pergunta)
values (pg_temp.id('pergunta'), 'pergunta', 'Tem escritura pública?');
-- Pedido de visita esperando os admins.
select pg_temp.fim('pedido', '+5584988823608', 65);
insert into public.visita_pedidos (conversation_id) values (pg_temp.id('pedido'));
-- Visita marcada para amanhã (criada pela equipe; o código certo é o da visita).
select pg_temp.fim('visita', '+5584988823609', 65);
select pg_temp.tarefa('visita', 'visit', interval '1 day', true);
-- Quente no Funil.
select pg_temp.fim('quente', '+5584988823610', 65);
insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
values (pg_temp.id('quente'), 'quente', 4, now() - interval '1 day');
-- Tarefa aberta criada por alguém da equipe.
select pg_temp.fim('tarefa', '+5584988823611', 65);
select pg_temp.tarefa('tarefa', 'follow_up', interval '2 days', true);
-- Parceiro (não é a caixa Clientes).
select pg_temp.fim('parceiro', '+5584988823612', 65);
insert into public.consultoria (organization_id, tipo)
values (pg_temp.id('parceiro.org'), 'proprietario');
-- Colaborador (Parceiros): continua de fora.
select pg_temp.fim('colaborador', '+5584988823614', 65);
insert into public.consultoria (organization_id, tipo)
values (pg_temp.id('colaborador.org'), 'colaborador');
-- Conversa de teste do time (pedido do dono, 10/12): é concluída como a de um
-- cliente, mesmo marcada como Colaborador (o teste vale por cima).
select pg_temp.fim('teste', '+5584988823615', 65);
insert into public.consultoria (organization_id, tipo)
values (pg_temp.id('teste.org'), 'colaborador');
update public.app_settings
   set value = jsonb_set(value, '{conversas_de_teste}', jsonb_build_array(pg_temp.id('teste')::text))
 where key = 'ia.atendente';
-- Já concluída por uma pessoa.
select pg_temp.fim('pessoa', '+5584988823613', 65);
update public.conversations set arquivada_em = now() - interval '10 minutes', arquivada_por = pg_temp.g()
 where id = pg_temp.id('pessoa');

-- ---------------------------------------------------------------------
-- 1. A rodada
-- ---------------------------------------------------------------------
select is(app.corretor_concluir(100) >= 11, true, 'a rodada julga os silêncios de 1 hora atrás');

select is(pg_temp.julgado('livre'), 'concluiu', 'nada pendente: concluiu');
select is(pg_temp.concluida('livre'), true, 'a conversa ficou concluída');
select is((select arquivada_por from public.conversations where id = pg_temp.id('livre')), null::uuid,
          'sem pessoa: é a marca de que foi o Corretor');
select is((select status::text from public.tasks where id = pg_temp.id('livre.auto')), 'done',
          'a tarefa automática aberta foi fechada, como no botão');
select is((select concluida_com_conversa from public.tasks where id = pg_temp.id('livre.auto')),
          pg_temp.id('livre'), 'com a marca da conversa (Reabrir devolve)');
select is((select tarefas_fechadas from public.corretor_conclusoes
            where ia_resposta_id = pg_temp.id('livre.sil')), 1, 'o julgamento conta as tarefas fechadas');
select ok(exists (select 1 from public.agentes_diario d
                   where d.conversation_id = pg_temp.id('livre') and d.agente = 'corretor'
                     and d.tarefa = 'concluir_conversa' and d.situacao = 'feito'
                     and d.motivo = 'cliente_so_encerrou' and d.origem = 'banco'),
          'a conclusão aparece no diário do Corretor');
select is((select count(*)::int from app.conversas_esperando_gente(null) e
            where e.conversation_id = pg_temp.id('livre')), 0,
          'saiu do Meu dia (não espera mais resposta de ninguém)');
select ok(exists (select 1 from app.diario_tudo(now() - interval '1 hour', 'infinity') t
                   where t.conversation_id = pg_temp.id('livre') and t.tarefa = 'concluir_conversa'
                     and t.com_quem = 'cliente'),
          'a aba lê a conclusão, com quem foi');

-- ---------------------------------------------------------------------
-- 2. Antes da hora, e de antes de ligar
-- ---------------------------------------------------------------------
select is(pg_temp.julgado('cedo'), null, 'silêncio de 30 minutos: ainda não julgado');
select is(pg_temp.concluida('cedo'), false, 'e a conversa continua aberta');
select is(pg_temp.julgado('antigo'), null, 'silêncio de antes de ligar: não conta');
select is(pg_temp.concluida('antigo'), false, 'e nada antigo é concluído de surpresa');

-- ---------------------------------------------------------------------
-- 3. As travas
-- ---------------------------------------------------------------------
select is(pg_temp.julgado('voltou'), 'segurou:escreveram_depois', 'o cliente escreveu de novo: segura');
select is(pg_temp.julgado('reagiu'), 'concluiu', 'reação do cliente não conta como escrever');
select is(pg_temp.julgado('equipe'), 'segurou:escreveram_depois', 'a equipe escreveu: segura');
select is(pg_temp.julgado('pergunta'), 'segurou:pergunta_aberta', 'pergunta aberta aos admins: segura');
select is(pg_temp.julgado('pedido'), 'segurou:pedido_de_visita', 'pedido de visita esperando: segura');
select is(pg_temp.julgado('visita'), 'segurou:visita_marcada', 'visita marcada para amanhã: segura');
select is(pg_temp.julgado('quente'), 'segurou:cliente_quente', 'quente no Funil: segura');
select is(pg_temp.julgado('tarefa'), 'segurou:tarefa_da_equipe', 'tarefa aberta da equipe: segura');
select is(pg_temp.julgado('parceiro'), 'segurou:nao_e_cliente', 'parceiro: segura');
select is(pg_temp.julgado('colaborador'), 'segurou:nao_e_cliente', 'colaborador: segura');
select is(app.diario_com_quem(pg_temp.id('teste')), 'teste', 'a conversa do teste conta como teste');
select is(pg_temp.julgado('teste'), 'concluiu', 'conversa de teste do time: concluiu');
select is(pg_temp.concluida('teste'), true, 'e ficou concluída, como a de um cliente');
select is(pg_temp.julgado('pessoa'), 'segurou:ja_concluida', 'já concluída por uma pessoa: segura');
select is((select arquivada_por from public.conversations where id = pg_temp.id('pessoa')), pg_temp.g(),
          'e a conclusão continua sendo da pessoa');
select is((select count(*)::int from public.conversations
            where id in (pg_temp.id('voltou'), pg_temp.id('equipe'), pg_temp.id('pergunta'),
                         pg_temp.id('pedido'), pg_temp.id('visita'), pg_temp.id('quente'),
                         pg_temp.id('tarefa'), pg_temp.id('parceiro'), pg_temp.id('colaborador'))
              and arquivada_em is not null), 0,
          'nenhuma conversa segurada foi concluída');
select ok(not exists (select 1 from public.agentes_diario d
                       where d.conversation_id = pg_temp.id('quente') and d.tarefa = 'concluir_conversa'),
          'o que foi segurado não vai ao diário');

-- ---------------------------------------------------------------------
-- 4. Uma vez só, e desligado
-- ---------------------------------------------------------------------
delete from public.funil_clientes where conversation_id = pg_temp.id('quente');
select is(app.corretor_concluir(100), 0, 'a segunda rodada não julga de novo');
select is(pg_temp.concluida('quente'), false, 'o que foi segurado fica com a equipe, mesmo sem a trava');

update public.ia_respostas set criada_em = now() - interval '61 minutes' where id = pg_temp.id('cedo.sil');
update public.app_settings set value = jsonb_set(value, '{ligado}', 'false') where key = 'corretor.conclui';
select is(app.corretor_concluir(100), 0, 'desligado: nada é julgado');
select is(pg_temp.concluida('cedo'), false, 'e nada é concluído');
update public.app_settings set value = jsonb_set(value, '{ligado}', 'true') where key = 'corretor.conclui';
select is(app.corretor_concluir(100), 1, 'religado: o silêncio que completou a hora é julgado');
select is(pg_temp.julgado('cedo'), 'concluiu', 'e concluído');

-- ---------------------------------------------------------------------
-- 5. O cliente volta
-- ---------------------------------------------------------------------
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.id('livre'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'O terreno de Pipa tem escritura pública?', 'system', 'crm', now() + interval '1 minute');
select is(pg_temp.concluida('livre'), false, 'o cliente escreveu: a conversa voltou sozinha');
select is((select count(*)::int from app.conversas_esperando_gente(null) e
            where e.conversation_id = pg_temp.id('livre')), 1, 'e voltou ao Meu dia');

-- ---------------------------------------------------------------------
-- 6. Ninguém de fora chama
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'app.corretor_concluir(int)', 'execute'),
          'a tela não chama a rodada');
select ok(not has_table_privilege('authenticated', 'public.corretor_conclusoes', 'select'),
          'a tabela dos julgamentos não é lida pela tela');

select * from finish();
rollback;
