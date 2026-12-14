-- =====================================================================
-- pgTAP — O Corretor conclui a conversa de quem parou de responder
-- (migração 20261214170000)
--
-- Pedido do dono em 14/12/2026: "a IA ainda não finaliza as conversas de
-- verdade sozinha". Este arquivo prova:
--
--   1. CONCLUI quando a última mensagem tem 48 h e é nossa (da IA ou da
--      equipe) ou só uma despedida do cliente: arquivada sem pessoa, diário
--      com o motivo cliente_sumiu, fora do Meu dia;
--   2. NÃO JULGA: antes de 48 h; a última palavra do cliente com pergunta;
--      a retomada ainda por sair;
--   3. AS TRAVAS seguram: a nossa promessa de voltar (no texto ou anotada pelo
--      Funil), cliente quente, não é cliente;
--   4. UMA VEZ SÓ, e o caso desliga sozinho;
--   5. O CLIENTE ESCREVENDO traz a conversa de volta;
--   6. a despedida curta é reconhecida, a pergunta não.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 263 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(34);

insert into public.allowed_users (email, role, note) values
  ('h263.g@teste.local', 'gestor', 'pgTAP 263');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026301'::uuid, 'h263.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
-- Só o caso novo: os outros dois desligados (desde = infinito).
update public.app_settings
   set value = jsonb_build_object('ligado', true, 'espera_min', 60, 'desde', 'infinity',
                                  'sem_interesse_desde', 'infinity', 'sumiu_ligado', true, 'sumiu_horas', 48)
 where key = 'corretor.conclui';

create function pg_temp.g() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000026301'::uuid
$$;
create temp table t263(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t263 where chave = p_chave
$$;

-- A retomada de mentira: "aguardando" só para a conversa marcada em t263.
create or replace function app.ia_retomada_plano(p_conversation_id uuid, p_agora timestamptz default now())
returns jsonb language sql stable as $$
  select case when exists (select 1 from pg_temp.t263 where chave = 'retomada' and valor = p_conversation_id)
              then '{"situacao": "aguardando"}'::jsonb
              else '{"situacao": "acabou"}'::jsonb end
$$;

-- Um cliente: ele escreveu `p_cliente` há `p_horas_cliente` horas; nós
-- escrevemos `p_nossa` há `p_horas_nossa` (nula = não escrevemos), pela IA
-- ou pela equipe.
create function pg_temp.conversa(p_chave text, p_tel text, p_cliente text, p_horas_cliente numeric,
                                 p_nossa text default null, p_horas_nossa numeric default null,
                                 p_quem text default 'bot_ai')
returns uuid language plpgsql as $$
declare v_org uuid; v_conv uuid; v_in uuid; v_out uuid;
begin
  insert into public.organizations (name, phone_e164, source_id, collector, owner_id)
  values ('Cliente do pgTAP 263 ' || p_chave, p_tel,
          (select id from public.sources where slug = 'planilha'), 'pgtap263', pg_temp.g())
  returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999926300', p_tel, initcap(p_chave), v_org, pg_temp.g(),
          'aguardando_nos', now())
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          p_cliente, 'system', 'crm', now() - make_interval(secs => p_horas_cliente * 3600))
  returning id into v_in;
  if p_nossa is not null and p_quem = 'human' then
    insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                                 sent_by, wa_message_id, created_at, sent_at)
    values (v_conv, 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
            p_nossa, 'human', 'echo', pg_temp.g(), 'wamid.PGTAP263.' || gen_random_uuid(),
            now() - make_interval(secs => p_horas_nossa * 3600), now() - make_interval(secs => p_horas_nossa * 3600))
    returning id into v_out;
  elsif p_nossa is not null then
    -- A da IA entra sem passar pela porteira, só para montar o cenário (pgTAP 134).
    set local session_replication_role = replica;
    insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                                 wa_message_id, created_at, sent_at)
    values (v_conv, 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
            p_nossa, 'bot_ai', 'crm', 'wamid.PGTAP263IA.' || gen_random_uuid(),
            now() - make_interval(secs => p_horas_nossa * 3600), now() - make_interval(secs => p_horas_nossa * 3600))
    returning id into v_out;
    set local session_replication_role = origin;
  end if;
  insert into t263 values (p_chave, v_conv), (p_chave || '.org', v_org), (p_chave || '.in', v_in),
                          (p_chave || '.out', v_out);
  return v_conv;
end $$;
create function pg_temp.julgado(p_chave text) returns text language sql stable as $$
  select string_agg(k.resultado || coalesce(':' || k.trava, ''), ',' order by k.id)
    from public.corretor_conclusoes k
   where k.caso = 'sumiu' and k.conversation_id = pg_temp.id(p_chave)
$$;
create function pg_temp.concluida(p_chave text) returns boolean language sql stable as $$
  select arquivada_em is not null from public.conversations where id = pg_temp.id(p_chave)
$$;
create function pg_temp.minhas() returns int language sql stable as $$
  select count(*)::int from public.corretor_conclusoes k
   where k.caso = 'sumiu' and k.conversation_id in (select valor from t263 where chave !~ '\.')
$$;

-- ---------------------------------------------------------------------
-- Os casos
-- ---------------------------------------------------------------------
-- O Robson: perguntou, a IA respondeu há 49 h, e ele sumiu.
select pg_temp.conversa('robson', '+5584988826301', 'Qual a ocupação do lote?', 50,
                        'A ocupação do solo nesse terreno é de 10%.', 49);
-- O Mauri: a última palavra foi da equipe, há 3 dias.
select pg_temp.conversa('mauri', '+5584988826302', 'Teriam outras casas em Ponta Negra?', 80,
                        'Só explicando melhor: os R$ 1.500.000 eram o valor da casa com o ponto.', 72, 'human');
-- O Macedo: a IA respondeu, ele disse só "Obg 🙏" há 49 h.
select pg_temp.conversa('macedo', '+5584988826303', 'Obg 🙏', 49, 'Segue o valor: R$ 520.000.', 50);
-- Cedo demais: respondemos há 47 h.
select pg_temp.conversa('cedo', '+5584988826304', 'E o valor?', 48, 'O valor é R$ 334.500.', 47);
-- Pergunta sem resposta: a última palavra é do cliente e não é despedida.
select pg_temp.conversa('pergunta', '+5584988826305', 'Ok, e aceita financiamento?', 49,
                        'O valor é R$ 334.500.', 50);
-- A IA prometeu voltar.
select pg_temp.conversa('promessa', '+5584988826306', 'Quais as medidas?', 50,
                        'Vou verificar as medidas do terreno e já te retorno.', 49);
-- A equipe prometeu, no texto ("lhe dou um retorno").
select pg_temp.conversa('marcelo', '+5584988826307', 'Levantamento planialtimétrico', 51,
                        'Vou conferir todas essas documentações e lhe dou um retorno', 49, 'human');
-- O Funil anotou uma promessa depois da nossa última mensagem.
select pg_temp.conversa('anotada', '+5584988826308', 'Me manda o vídeo?', 51, 'Bom dia!', 49, 'human');
insert into public.compromissos_da_conversa (conversation_id, quem, o_que, created_at)
values (pg_temp.id('anotada'), 'equipe', 'Mandar o vídeo do terreno', now() - interval '48 hours');
-- Promessa antiga, de antes da nossa última mensagem (já cumprida): não segura.
select pg_temp.conversa('cumprida', '+5584988826309', 'Tem vídeo?', 60, 'Segue o vídeo do terreno.', 49);
insert into public.compromissos_da_conversa (conversation_id, quem, o_que, created_at)
values (pg_temp.id('cumprida'), 'equipe', 'Verificar se há vídeo', now() - interval '59 hours');
-- Quente: segura.
select pg_temp.conversa('quente', '+5584988826310', 'Quero visitar', 50, 'Que ótimo! Qual dia?', 49);
insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde)
values (pg_temp.id('quente'), 'quente', 90, array['pediu_visita'], now() - interval '50 hours');
-- Parceiro: segura.
select pg_temp.conversa('parceiro', '+5584988826311', 'Segue o boleto', 50, 'Recebido, obrigado!', 49, 'human');
insert into public.consultoria (organization_id, tipo) values (pg_temp.id('parceiro.org'), 'proprietario');
-- A retomada ainda vai chamar: espera.
select pg_temp.conversa('retomada', '+5584988826312', 'Qual o valor?', 50, 'O valor é R$ 334.500.', 49);

-- ---------------------------------------------------------------------
-- 1. A rodada
-- ---------------------------------------------------------------------
select ok(app.corretor_concluir(500) >= 9, 'a rodada julga quem parou de responder há 48 h');

select is(pg_temp.julgado('robson'), 'concluiu', 'a IA respondeu e o cliente sumiu: concluiu');
select is(pg_temp.concluida('robson'), true, 'a conversa ficou concluída');
select is((select arquivada_por from public.conversations where id = pg_temp.id('robson')), null::uuid,
          'sem pessoa: é a marca de que foi o Corretor');
select is((select k.mensagem_id from public.corretor_conclusoes k
            where k.caso = 'sumiu' and k.conversation_id = pg_temp.id('robson')), pg_temp.id('robson.out'),
          'o julgamento guarda a última mensagem');
select ok(exists (select 1 from public.agentes_diario d
                   where d.conversation_id = pg_temp.id('robson') and d.agente = 'corretor'
                     and d.tarefa = 'concluir_conversa' and d.situacao = 'feito'
                     and d.motivo = 'cliente_sumiu' and d.origem = 'banco'),
          'a conclusão aparece no diário do Corretor, com o motivo novo');
select is((select count(*)::int from app.conversas_esperando_gente(null) e
            where e.conversation_id = pg_temp.id('robson')), 0, 'fora do Meu dia');
select is(pg_temp.julgado('mauri'), 'concluiu', 'a equipe falou por último: concluiu também');
select is(pg_temp.julgado('macedo'), 'concluiu', 'o cliente só disse "Obg 🙏": concluiu');
select is(pg_temp.concluida('macedo'), true, 'e a conversa ficou concluída');
select is(pg_temp.julgado('cumprida'), 'concluiu', 'promessa de antes da nossa última mensagem: não segura');

-- ---------------------------------------------------------------------
-- 2. O que não é julgado
-- ---------------------------------------------------------------------
select is(pg_temp.julgado('cedo'), null, 'resposta de 47 h: ainda não julgada');
select is(pg_temp.julgado('pergunta'), null, 'o cliente perguntou por último: fica com a equipe');
select is(pg_temp.julgado('retomada'), null, 'a retomada ainda vai chamar: espera');
select is((select count(*)::int from public.conversations
            where id in (pg_temp.id('cedo'), pg_temp.id('pergunta'), pg_temp.id('retomada'))
              and arquivada_em is not null), 0, 'e nenhuma delas foi concluída');

-- ---------------------------------------------------------------------
-- 3. As travas
-- ---------------------------------------------------------------------
select is(pg_temp.julgado('promessa'), 'segurou:prometemos_voltar', 'a IA prometeu voltar: segura');
select is(pg_temp.julgado('marcelo'), 'segurou:prometemos_voltar', 'a equipe prometeu no texto: segura');
select is(pg_temp.julgado('anotada'), 'segurou:prometemos_voltar', 'o Funil anotou a promessa: segura');
select is(pg_temp.julgado('quente'), 'segurou:cliente_quente', 'cliente quente: segura');
select is(pg_temp.julgado('parceiro'), 'segurou:nao_e_cliente', 'parceiro: segura');
select is((select count(*)::int from public.conversations
            where id in (pg_temp.id('promessa'), pg_temp.id('marcelo'), pg_temp.id('anotada'),
                         pg_temp.id('quente'), pg_temp.id('parceiro'))
              and arquivada_em is not null), 0, 'nenhuma segurada foi concluída');

-- ---------------------------------------------------------------------
-- 4. Uma vez só, e desligar o caso
-- ---------------------------------------------------------------------
select app.corretor_concluir(500);
select is(pg_temp.minhas(), 9, 'a segunda rodada não julga de novo as mesmas mensagens');
update public.messages set created_at = now() - interval '50 hours' where id = pg_temp.id('cedo.in');
update public.messages set created_at = now() - interval '49 hours', sent_at = now() - interval '49 hours'
 where id = pg_temp.id('cedo.out');
update public.app_settings set value = jsonb_set(value, '{sumiu_ligado}', 'false')
 where key = 'corretor.conclui';
select is(app.corretor_concluir(500), 0, 'caso desligado: nada é julgado');
update public.app_settings set value = jsonb_set(value, '{sumiu_ligado}', 'true')
 where key = 'corretor.conclui';
select ok(app.corretor_concluir(500) >= 1, 'religado: a rodada julga de novo');
select is(pg_temp.julgado('cedo'), 'concluiu', 'e a resposta que completou 48 h é concluída');

-- ---------------------------------------------------------------------
-- 5. O cliente volta
-- ---------------------------------------------------------------------
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.id('robson'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'Voltei, quero ver o terreno', 'system', 'crm', now());
select is(pg_temp.concluida('robson'), false, 'o cliente escreveu: a conversa voltou sozinha');
select is((select count(*)::int from app.conversas_esperando_gente(null) e
            where e.conversation_id = pg_temp.id('robson')), 1, 'e voltou ao Meu dia');

-- ---------------------------------------------------------------------
-- 6. A despedida curta
-- ---------------------------------------------------------------------
select ok(app.corretor_despedida('Ok'), '"Ok" é despedida');
select ok(app.corretor_despedida('Obg!'), '"Obg!" é despedida');
select ok(app.corretor_despedida('Tá bom 👍'), '"Tá bom 👍" é despedida');
select ok(app.corretor_despedida('👍'), 'só um 👍 é despedida');
select ok(app.corretor_despedida('Muito obrigada, Tranquilo'), '"Muito obrigada, tranquilo" é despedida');
select ok(not app.corretor_despedida('Ok, e o valor?'), '"Ok, e o valor?" não é despedida');
select ok(not app.corretor_despedida('Quero ver fotos e valores'), 'um pedido não é despedida');

select * from finish();
rollback;
