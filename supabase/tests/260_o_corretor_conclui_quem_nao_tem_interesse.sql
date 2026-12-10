-- =====================================================================
-- pgTAP — O Corretor conclui também a conversa de quem não tem mais interesse
-- (migração 20261210200000)
--
-- Pedido do dono em 10/12/2026 (conversa do Thiago): o cliente disse que não
-- tem mais interesse, a IA respondeu, e a conversa ficou aberta. Este arquivo
-- prova:
--
--   1. CONCLUI quando o Funil leu "sem interesse", a última palavra é nossa (da
--      IA ou da equipe) e passou 1 hora: arquivada sem pessoa, diário com o
--      motivo cliente_sem_interesse, o julgamento anotado no caso novo;
--   2. NÃO JULGA: antes de 1 hora; de antes de `sem_interesse_desde`; cliente
--      com outro motivo; a última palavra do cliente; o Funil sem ter lido a
--      última mensagem do cliente;
--   3. AS TRAVAS de sempre seguram (pedido de visita, não é cliente);
--   4. UMA VEZ SÓ, e o caso novo desliga sozinho;
--   5. O CLIENTE ESCREVENDO traz a conversa de volta;
--   6. o caso antigo (o silêncio) continua igual.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 260 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(31);

insert into public.allowed_users (email, role, note) values
  ('h260.g@teste.local', 'gestor', 'pgTAP 260');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026001'::uuid, 'h260.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
update public.app_settings
   set value = jsonb_build_object('ligado', true, 'espera_min', 60, 'desde', now() - interval '1 day',
                                  'sem_interesse_desde', now() - interval '1 day')
 where key = 'corretor.conclui';

create function pg_temp.g() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000026001'::uuid
$$;
create temp table t260(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t260 where chave = p_chave
$$;

-- Um cliente: ele escreveu há `p_min_cliente` minutos, nós respondemos há
-- `p_min_nossa` (nula = não respondemos), pela IA ou pela equipe.
create function pg_temp.conversa(p_chave text, p_tel text, p_min_cliente int, p_min_nossa int,
                                 p_quem text default 'bot_ai')
returns uuid language plpgsql as $$
declare v_org uuid; v_conv uuid; v_in uuid; v_out uuid;
begin
  insert into public.organizations (name, phone_e164, source_id, collector, owner_id)
  values ('Cliente do pgTAP 260 ' || p_chave, p_tel,
          (select id from public.sources where slug = 'planilha'), 'pgtap260', pg_temp.g())
  returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999926000', p_tel, initcap(p_chave), v_org, pg_temp.g(),
          'aguardando_nos', now())
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Obrigado, só tinha interesse no de 1338 m2', 'system', 'crm',
          now() - make_interval(mins => p_min_cliente))
  returning id into v_in;
  if p_min_nossa is not null and p_quem = 'human' then
    -- A da equipe, como eco do celular.
    insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                                 sent_by, wa_message_id, created_at, sent_at)
    values (v_conv, 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
            'Agradeço o contato. Sucesso para você!', 'human', 'echo', pg_temp.g(),
            'wamid.PGTAP260.' || gen_random_uuid(),
            now() - make_interval(mins => p_min_nossa), now() - make_interval(mins => p_min_nossa))
    returning id into v_out;
  elsif p_min_nossa is not null then
    -- A da IA entra sem passar pela porteira (que exige a prova da função da IA),
    -- só para montar o cenário, como no pgTAP 134.
    set local session_replication_role = replica;
    insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                                 wa_message_id, created_at, sent_at)
    values (v_conv, 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
            'Entendo, obrigado por avisar. Se quiser olhar os de 2.000 m², é só chamar.', 'bot_ai', 'crm',
            'wamid.PGTAP260IA.' || gen_random_uuid(),
            now() - make_interval(mins => p_min_nossa), now() - make_interval(mins => p_min_nossa))
    returning id into v_out;
    set local session_replication_role = origin;
  end if;
  insert into t260 values (p_chave, v_conv), (p_chave || '.org', v_org), (p_chave || '.in', v_in),
                          (p_chave || '.out', v_out);
  return v_conv;
end $$;
-- O Funil: frio, com os motivos, lido há `p_min_leitura` minutos.
create function pg_temp.funil(p_chave text, p_motivos text[], p_min_leitura int) returns void
language sql as $$
  insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde, atualizada_em)
  values (pg_temp.id(p_chave), 'frio', 0, p_motivos, now() - make_interval(mins => p_min_leitura),
          now() - make_interval(mins => p_min_leitura))
$$;
create function pg_temp.julgado(p_chave text) returns text language sql stable as $$
  select k.resultado || coalesce(':' || k.trava, '')
    from public.corretor_conclusoes k
   where k.caso = 'sem_interesse' and k.conversation_id = pg_temp.id(p_chave)
$$;
create function pg_temp.concluida(p_chave text) returns boolean language sql stable as $$
  select arquivada_em is not null from public.conversations where id = pg_temp.id(p_chave)
$$;

-- ---------------------------------------------------------------------
-- Os casos
-- ---------------------------------------------------------------------
-- O Thiago: disse que não tem interesse, a IA respondeu há 65 minutos, o Funil leu depois.
select pg_temp.conversa('thiago', '+5584988826001', 70, 65);
select pg_temp.funil('thiago', array['sem_interesse'], 64);
-- A Silvana: a última palavra foi da equipe (a despedida do Janio).
select pg_temp.conversa('silvana', '+5584988826002', 120, 90, 'human');
select pg_temp.funil('silvana', array['sem_interesse'], 110);
-- Cedo demais: nós respondemos há 30 minutos.
select pg_temp.conversa('cedo', '+5584988826003', 35, 30);
select pg_temp.funil('cedo', array['sem_interesse'], 32);
-- De antes de valer: a nossa resposta foi há 2 dias.
select pg_temp.conversa('antigo', '+5584988826004', 2 * 24 * 60 + 5, 2 * 24 * 60);
select pg_temp.funil('antigo', array['sem_interesse'], 2 * 24 * 60 - 5);
-- Frio por outro motivo (preço): não é "sem interesse".
select pg_temp.conversa('preco', '+5584988826005', 70, 65);
select pg_temp.funil('preco', array['preco'], 64);
-- A última palavra é do cliente (nós não respondemos): é o caso do silêncio, não este.
select pg_temp.conversa('dele', '+5584988826006', 70, null);
select pg_temp.funil('dele', array['sem_interesse'], 64);
-- O Funil ainda não leu a última mensagem do cliente.
select pg_temp.conversa('velha', '+5584988826007', 70, 65);
select pg_temp.funil('velha', array['sem_interesse'], 80);
-- Pedido de visita esperando os admins: segura.
select pg_temp.conversa('pedido', '+5584988826008', 70, 65);
select pg_temp.funil('pedido', array['sem_interesse'], 64);
insert into public.visita_pedidos (conversation_id) values (pg_temp.id('pedido'));
-- Parceiro: segura.
select pg_temp.conversa('parceiro', '+5584988826009', 70, 65);
select pg_temp.funil('parceiro', array['sem_interesse'], 64);
insert into public.consultoria (organization_id, tipo) values (pg_temp.id('parceiro.org'), 'proprietario');

-- ---------------------------------------------------------------------
-- 1. A rodada
-- ---------------------------------------------------------------------
select is(app.corretor_concluir(100) >= 4, true, 'a rodada julga as conversas sem interesse de 1 hora atrás');

select is(pg_temp.julgado('thiago'), 'concluiu', 'sem interesse, a IA falou por último: concluiu');
select is(pg_temp.concluida('thiago'), true, 'a conversa ficou concluída');
select is((select arquivada_por from public.conversations where id = pg_temp.id('thiago')), null::uuid,
          'sem pessoa: é a marca de que foi o Corretor');
select is((select k.mensagem_id from public.corretor_conclusoes k
            where k.conversation_id = pg_temp.id('thiago')), pg_temp.id('thiago.out'),
          'o julgamento guarda a nossa última mensagem');
select is((select k.ia_resposta_id from public.corretor_conclusoes k
            where k.conversation_id = pg_temp.id('thiago')), null::uuid,
          'e não tem silêncio (o caso é outro)');
select ok(exists (select 1 from public.agentes_diario d
                   where d.conversation_id = pg_temp.id('thiago') and d.agente = 'corretor'
                     and d.tarefa = 'concluir_conversa' and d.situacao = 'feito'
                     and d.motivo = 'cliente_sem_interesse' and d.origem = 'banco'),
          'a conclusão aparece no diário do Corretor, com o motivo novo');
select is((select count(*)::int from app.conversas_esperando_gente(null) e
            where e.conversation_id = pg_temp.id('thiago')), 0, 'saiu do Meu dia');
select is(pg_temp.julgado('silvana'), 'concluiu', 'a equipe falou por último: concluiu também');
select is(pg_temp.concluida('silvana'), true, 'e a conversa ficou concluída');

-- ---------------------------------------------------------------------
-- 2. O que não é julgado
-- ---------------------------------------------------------------------
select is(pg_temp.julgado('cedo'), null, 'resposta de 30 minutos: ainda não julgada');
select is(pg_temp.julgado('antigo'), null, 'de antes de valer: não conta');
select is(pg_temp.julgado('preco'), null, 'frio por preço não é sem interesse');
select is(pg_temp.julgado('dele'), null, 'a última palavra do cliente: fica para o caso do silêncio');
select is(pg_temp.julgado('velha'), null, 'o Funil não leu a última mensagem do cliente: espera');
select is((select count(*)::int from public.conversations
            where id in (pg_temp.id('cedo'), pg_temp.id('antigo'), pg_temp.id('preco'),
                         pg_temp.id('dele'), pg_temp.id('velha'))
              and arquivada_em is not null), 0, 'e nenhuma delas foi concluída');

-- ---------------------------------------------------------------------
-- 3. As travas
-- ---------------------------------------------------------------------
select is(pg_temp.julgado('pedido'), 'segurou:pedido_de_visita', 'pedido de visita esperando: segura');
select is(pg_temp.julgado('parceiro'), 'segurou:nao_e_cliente', 'parceiro: segura');
select is((select count(*)::int from public.conversations
            where id in (pg_temp.id('pedido'), pg_temp.id('parceiro')) and arquivada_em is not null), 0,
          'nenhuma segurada foi concluída');

-- ---------------------------------------------------------------------
-- 4. Uma vez só, e desligar o caso novo
-- ---------------------------------------------------------------------
delete from public.visita_pedidos where conversation_id = pg_temp.id('pedido');
select is(app.corretor_concluir(100), 0, 'a segunda rodada não julga de novo');
select is(pg_temp.concluida('pedido'), false, 'o que foi segurado fica com a equipe');

update public.messages set created_at = now() - interval '62 minutes' where id = pg_temp.id('cedo.in');
update public.messages set created_at = now() - interval '61 minutes', sent_at = now() - interval '61 minutes'
 where id = pg_temp.id('cedo.out');
update public.funil_clientes set atualizada_em = now() - interval '60 minutes'
 where conversation_id = pg_temp.id('cedo');
update public.app_settings set value = jsonb_set(value, '{sem_interesse_desde}', '"infinity"')
 where key = 'corretor.conclui';
select is(app.corretor_concluir(100), 0, 'caso novo desligado: nada é julgado');
update public.app_settings
   set value = jsonb_set(value, '{sem_interesse_desde}', to_jsonb(now() - interval '1 day'))
 where key = 'corretor.conclui';
select is(app.corretor_concluir(100), 1, 'religado: a resposta que completou a hora é julgada');
select is(pg_temp.julgado('cedo'), 'concluiu', 'e concluída');

-- ---------------------------------------------------------------------
-- 5. O cliente volta
-- ---------------------------------------------------------------------
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.id('thiago'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'Pensando melhor, quero ver os de 2.000 m²', 'system', 'crm', now() + interval '1 minute');
select is(pg_temp.concluida('thiago'), false, 'o cliente escreveu: a conversa voltou sozinha');
select is((select count(*)::int from app.conversas_esperando_gente(null) e
            where e.conversation_id = pg_temp.id('thiago')), 1, 'e voltou ao Meu dia');

-- ---------------------------------------------------------------------
-- 6. O caso do silêncio continua igual
-- ---------------------------------------------------------------------
select pg_temp.conversa('calado', '+5584988826010', 66, null);
insert into t260
select 'calado.sil', public.ia_atendente_registrar_silencio(pg_temp.id('calado'), pg_temp.id('calado.in'),
                                                            'Cliente só agradeceu.');
update public.ia_respostas set criada_em = now() - interval '65 minutes' where id = pg_temp.id('calado.sil');
select is(app.corretor_concluir(100), 1, 'o silêncio do Corretor é julgado como antes');
select is((select k.caso || ':' || k.resultado from public.corretor_conclusoes k
            where k.ia_resposta_id = pg_temp.id('calado.sil')), 'so_encerrou:concluiu',
          'no caso antigo, e concluído');
select ok(exists (select 1 from public.agentes_diario d
                   where d.conversation_id = pg_temp.id('calado') and d.motivo = 'cliente_so_encerrou'),
          'com o motivo antigo no diário');

-- ---------------------------------------------------------------------
-- 7. A tabela não aceita caso misturado
-- ---------------------------------------------------------------------
select throws_ok(
  format($q$insert into public.corretor_conclusoes (caso, ia_resposta_id, mensagem_id, conversation_id,
                                                     silencio_em, resultado)
            values ('sem_interesse', %L, %L, %L, now(), 'concluiu')$q$,
         pg_temp.id('calado.sil'), pg_temp.id('preco.out'), pg_temp.id('preco')),
  '23514', null, 'um julgamento é de um caso só');
select ok(not has_table_privilege('authenticated', 'public.corretor_conclusoes', 'select'),
          'a tabela dos julgamentos não é lida pela tela');

select * from finish();
rollback;
