-- =====================================================================
-- pgTAP — O Assistente Imova (migrações 20261230170000 e 20261230171000, Imova)
--
-- Prova:
--   1. só admin pede, e cada admin só vê o próprio chat (pelas funções e pelas tabelas);
--   2. o pedido entra na fila própria, um de cada vez, e não toca `ai_jobs`;
--   3. o robô lê o pedido uma vez só; o histórico leva o apelido do lead, nunca o telefone;
--   4. as ferramentas leem sem telefone, e o nome inteiro vai só no campo que o robô guarda;
--   5. a resposta vira cartão; lead que não existe não vira nada;
--   6. nada sai para o cliente sem o toque do admin;
--   7. janela aberta: UMA mensagem, pela IA; com alguém na conversa, em nome do admin;
--   8. o cliente escreveu depois do rascunho: pede confirmação;
--   9. janela fechada: guarda, ou chama com o cumprimento aprovado; a guardada sai quando ele
--      escreve, uma vez, e o cumprimento dele não ganha outra resposta da IA;
--  10. pediu para sair, a equipe respondeu, venceu: a guardada não sai;
--  11. a fala pedida pelo admin não é cancelada quando o cliente escreve em cima;
--  12. com o orçamento na linha de alerta, o assistente para; quem não é da casa não executa;
--  13. preparar ensaia e não deixa rastro; visita, etapa, nota, preço e lote só acontecem no
--      toque do admin dono do chat, uma vez, e mudam só o que o cartão diz;
--  14. cartão refeito aposenta o anterior; Parar encerra o pedido e a resposta atrasada não entra.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 310 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select no_plan();

insert into public.allowed_users (email, role, note) values
  ('a310@teste.local', 'admin', 'pgTAP 310'),
  ('b310@teste.local', 'admin', 'pgTAP 310'),
  ('g310@teste.local', 'gestor', 'pgTAP 310');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000031001'::uuid, 'a310@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000031002'::uuid, 'b310@teste.local', '{"full_name":"Beto Admin"}'),
  ('a0000000-0000-4000-8000-000000031003'::uuid, 'g310@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031001'::uuid $$;
create function pg_temp.beto() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031002'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000031003'::uuid $$;
create function pg_temp.entrar(p_id uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  -- A ferramenta do robô age como quem pediu até o fim da transação; aqui é tudo uma só.
  perform set_config('request.jwt.claim.sub', p_id::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
end $$;

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999931000"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
insert into public.app_settings (key, value, description)
values ('ia.atendente', '{"ligada": true, "modo": "clientes"}'::jsonb, 'pgTAP 310')
on conflict (key) do update set value = excluded.value;
update public.message_templates set meta_status = 'approved' where template_code like 'GEN-ABR-OLA-%';

create temp table t310(chave text primary key, valor text);
grant all on t310 to authenticated;
create function pg_temp.v(p_chave text) returns text language sql stable as $$
  select valor from t310 where chave = p_chave
$$;
create function pg_temp.guarda(p_chave text, p_valor text) returns void language sql as $$
  insert into t310 values (p_chave, p_valor) on conflict (chave) do update set valor = excluded.valor
$$;

insert into public.anuncios (codigo, titulo, tipo, bairro, cidade, area_total, preco_venda, situacao)
values ('TE9310', 'Terreno perto da praia', 'terreno', 'Pipa', 'Tibau do Sul', 300, 90000, 'rascunho');

-- Um cliente com ficha e conversa; `p_janela`: a última mensagem dele foi há 1 h ou há 3 dias.
create function pg_temp.cliente(p_chave text, p_nome text, p_tel text, p_janela boolean, p_texto text)
returns void language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_conv uuid;
  v_em   timestamptz := now() - case when p_janela then interval '1 hour' else interval '3 days' end;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, p_tel, (select id from public.sources where slug = 'captura_campo'), pg_temp.ana());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999931000', p_tel, p_nome, v_org, pg_temp.ana(), 'aguardando_nos', v_em)
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          p_texto, 'system', 'crm', v_em);
  update public.conversations
     set window_expires_at = v_em + interval '24 hours', last_inbound_at = v_em where id = v_conv;
  insert into public.funil_clientes (conversation_id, temperatura, pontos, desde) values (v_conv, 'quente', 10, now())
  on conflict (conversation_id) do update set temperatura = 'quente';
  insert into public.interesse_no_imovel (conversation_id, codigo, nivel) values (v_conv, 'TE9310', 'muito')
  on conflict do nothing;
  perform pg_temp.guarda('c_' || p_chave, v_conv::text);
  perform pg_temp.guarda('r_' || p_chave, app.assistente_ref(v_conv));
end $$;
select pg_temp.cliente('marina', 'Marlene Costa', '+5584988831001', true, 'Qual o valor do terreno?');
select pg_temp.cliente('tiago', 'Tadeu Moura', '+5584988831002', false, 'Vou pensar');
select pg_temp.cliente('helena', 'Helena Duarte', '+5584988831003', false, 'Depois eu falo');
select pg_temp.cliente('rui', 'Rui Campos', '+5584988831004', false, 'Ok');
select pg_temp.cliente('hugo', 'Hugo Teste', '+5584988831005', true, 'Tem foto?');
select pg_temp.cliente('sair', 'Sara Teste', '+5584988831006', false, 'Ok');

create function pg_temp.saidas(p_chave text) returns bigint language sql stable security definer as $$
  select count(*) from public.messages
   where conversation_id = pg_temp.v('c_' || p_chave)::uuid and direction = 'out' and status <> 'failed'
$$;
-- O cliente escreve agora, como o webhook grava.
create function pg_temp.escreve(p_chave text, p_texto text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  update public.conversations set window_expires_at = clock_timestamp() + interval '24 hours',
         last_inbound_at = clock_timestamp() where id = pg_temp.v('c_' || p_chave)::uuid;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (pg_temp.v('c_' || p_chave)::uuid, 'in', 'text', 'received', p_texto, 'system', 'crm', clock_timestamp())
  returning id into v_id;
  return v_id;
end $$;
-- Um pedido inteiro até o cartão de mensagem; guarda o id do rascunho em `m_<chave>`.
create function pg_temp.rascunho(p_chave text, p_lead text, p_texto text) returns void language plpgsql as $$
declare v jsonb; v_r jsonb;
begin
  perform pg_temp.entrar(pg_temp.ana(), 'admin');
  v := public.assistente_pedir(null, 'manda mensagem', null);
  perform pg_temp.sair();
  perform public.assistente_pedido((v ->> 'pedido')::bigint);
  v_r := public.assistente_ferramenta((v ->> 'pedido')::bigint, 'preparar_mensagem',
           jsonb_build_object('lead', pg_temp.v('r_' || p_lead), 'mensagem', p_texto));
  perform pg_temp.sair();
  if v_r ? 'erro' then raise exception 'preparar: %', v_r; end if;
  v_r := public.assistente_responder((v ->> 'pedido')::bigint, '{"fala": "Confira o texto.", "cartao": "nenhum"}');
  if not (v_r ->> 'ok')::boolean then raise exception 'responder: %', v_r; end if;
  perform pg_temp.guarda('k_' || p_chave, v ->> 'conversa');
  perform pg_temp.guarda('m_' || p_chave, (select m.id::text from public.assistente_mensagens m
    join public.assistente_itens i on i.id = m.item_id where i.conversa_id = (v ->> 'conversa')::uuid));
end $$;
create function pg_temp.situacao(p_chave text) returns text language sql stable security definer as $$
  select situacao from public.assistente_mensagens where id = pg_temp.v('m_' || p_chave)::uuid
$$;

-- ---------------------------------------------------------------- 1 e 2. quem pede, e a fila
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.assistente_pedir(null, 'oi') ->> 'motivo', 'sem_permissao', 'gestor não pede');
select is(public.assistente_conversas() ->> 'motivo', 'sem_permissao', 'gestor não lista');
select pg_temp.sair();

select pg_temp.guarda('ai_jobs', (select count(*)::text from pgmq.q_ai_jobs));
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_pedir(null, '   ') ->> 'motivo', 'texto_vazio', 'pedido vazio não entra');
select pg_temp.guarda('p1', public.assistente_pedir(null, 'Quem está quente hoje?', pg_temp.v('c_marina')::uuid)::text);
select ok((pg_temp.v('p1')::jsonb ->> 'ok')::boolean, 'o admin pede');
select is(public.assistente_pedir((pg_temp.v('p1')::jsonb ->> 'conversa')::uuid, 'e agora?') ->> 'motivo',
          'ainda_pensando', 'um pedido de cada vez');
select is(jsonb_array_length(public.assistente_conversas() -> 'conversas'), 1, 'a conversa aparece na lista');
select pg_temp.sair();
select is((select count(*) from pgmq.q_assistente_jobs
            where message ->> 'pedido' = pg_temp.v('p1')::jsonb ->> 'pedido'), 1::bigint, 'entrou na fila do assistente');
select is((select count(*)::text from pgmq.q_ai_jobs), pg_temp.v('ai_jobs'), 'e não na fila de quem atende');

select pg_temp.entrar(pg_temp.beto(), 'admin');
select is(public.assistente_abrir((pg_temp.v('p1')::jsonb ->> 'conversa')::uuid) ->> 'motivo',
          'conversa_nao_existe', 'outro admin não abre o chat da Ana');
select is((select count(*) from public.assistente_itens), 0::bigint, 'nem pela tabela');
select is(public.assistente_pedir((pg_temp.v('p1')::jsonb ->> 'conversa')::uuid, 'oi') ->> 'motivo',
          'conversa_nao_existe', 'nem escreve nele');
select throws_ok($$ insert into public.assistente_conversas (dono, titulo) values (auth.uid(), 'x') $$,
                 '42501', null, 'ninguém escreve direto na tabela');
select pg_temp.sair();

-- ---------------------------------------------------------------- 3. o robô lê o pedido
select pg_temp.guarda('l1', public.assistente_pedido((pg_temp.v('p1')::jsonb ->> 'pedido')::bigint)::text);
select is(pg_temp.v('l1')::jsonb ->> 'ler', 'true', 'o robô lê o pedido');
select is(pg_temp.v('l1')::jsonb -> 'aberta' ->> 'lead', pg_temp.v('r_marina'), 'com a conversa aberta na tela');
select is(pg_temp.v('l1')::jsonb -> 'aberta' ->> 'nome', 'Marlene C.', 'pelo nome curto');
select is(public.assistente_pedido((pg_temp.v('p1')::jsonb ->> 'pedido')::bigint) ->> 'ler', 'false',
          'uma vez só: a mesma chamada não se paga duas vezes');

-- ---------------------------------------------------------------- 4. as ferramentas
create function pg_temp.usa(p_nome text, p_args jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.assistente_ferramenta((pg_temp.v('p1')::jsonb ->> 'pedido')::bigint, p_nome, p_args);
  perform pg_temp.sair();
  return v;
end $$;
select is(pg_temp.usa('buscar_leads', '{"nome":"marlene"}') -> 'leads' -> 0 ->> 'lead', pg_temp.v('r_marina'),
          'acha pelo nome, sem maiúscula');
select is(pg_temp.usa('buscar_leads', '{"nome":"zzz"}') ->> 'total', '0', 'quem não existe não aparece');
select is(pg_temp.usa('buscar_leads', '{"nome":"(84) 98883-1002"}') -> 'leads' -> 0 ->> 'nome', 'Tadeu M.',
          'acha pelo telefone');
select ok((pg_temp.usa('buscar_leads', '{"temperatura":"quente","imovel":"pipa"}') ->> 'total')::int >= 6,
          'acha por temperatura e imóvel');
select is(pg_temp.usa('buscar_leads', '{"nome":"tadeu","falou_nos_ultimos_dias":2}') ->> 'total', '0', 'e por data');
select is(pg_temp.usa('buscar_leads', '{"nome":"tadeu","parado_ha_dias":2}') ->> 'total', '1', 'parado há 2 dias');
select is(app.assistente_quando('2026-12-24 15:06:00+00'), '24 dez 2026 às 12h06',
          'a data tem o mês por extenso: em número, a trava lia um telefone');
select unalike(pg_temp.usa('buscar_leads', '{}')::text, '%98883%', 'a busca não leva telefone');
select unalike((select jsonb_agg(l - 'inteiro') from jsonb_array_elements(pg_temp.usa('buscar_leads', '{}') -> 'leads') l)::text,
               '%Costa%', 'o sobrenome só vai no campo que o robô não mostra ao modelo');
select unalike(pg_temp.usa('buscar_leads', '{}')::text, '%TE9310%', 'nem o código do imóvel');
select is(pg_temp.usa('ler_conversa', jsonb_build_object('lead', pg_temp.v('r_marina'))) -> 'mensagens' -> 0 ->> 'texto',
          'Qual o valor do terreno?', 'lê a conversa');
select ok(pg_temp.usa('ler_conversa', '{"lead":"lead-zzzzzz"}') ? 'erro', 'lead que não existe volta erro');
select is(pg_temp.usa('procurar_imovel', '{"texto":"terreno pipa"}') -> 'imoveis' -> 0 ->> 'preco_venda_reais', '90000',
          'lê o imóvel com o preço');
select is(pg_temp.usa('procurar_imovel', '{"texto":"TE9310"}') -> 'imoveis' -> 0 ->> 'codigo', 'TE9310', 'com o código, que as outras ferramentas pedem');
select is(pg_temp.usa('procurar_nas_conversas', '{"texto":"valor terreno"}') -> 'leads' -> 0 ->> 'lead', pg_temp.v('r_marina'),
          'acha quem falou de um assunto');
select matches(pg_temp.usa('listar_consultas', '{"busca":"visita"}')::text, 'visita_dias_lista', 'lista as consultas do CRM');
select is(pg_temp.usa('ler_tabela', jsonb_build_object('nome', 'conversations', 'colunas', '["id","status"]'::jsonb,
            'filtros', jsonb_build_object('id', pg_temp.v('r_marina')))) -> 'apelidos' -> pg_temp.v('c_marina') ->> 'lead',
          pg_temp.v('r_marina'), 'nas tabelas, o código do lead filtra, e o id volta com o apelido');
insert into public.ia_caderno (texto, origem, criado_por) values ('Escritura: a do terreno demora 30 dias.', 'tela', pg_temp.ana());
select matches(pg_temp.usa('ler_caderno', '{"assunto":"escritura"}')::text, '30 dias', 'lê o caderno');
select ok(pg_temp.usa('apagar_tudo', '{}') ? 'erro', 'ferramenta que não existe volta erro');
select ok(public.assistente_ferramenta(-1, 'buscar_leads', '{}') ? 'erro', 'sem pedido em andamento, não lê');
select pg_temp.sair();
select ok(pg_temp.usa('preparar_mensagem', '{"lead":"lead-000000","mensagem":"oi"}') ? 'erro', 'lead inventado não vira cartão');
select is((select jsonb_array_length(dados -> 'passos') from public.assistente_itens
            where id = (pg_temp.v('p1')::jsonb ->> 'pedido')::bigint) > 10, true, 'cada passo fica no pedido, para a tela');

-- ---------------------------------------------------------------- 5 e 6. a resposta
select is(public.assistente_responder((pg_temp.v('p1')::jsonb ->> 'pedido')::bigint,
            '{"fala":" ","cartao":"lista","leads":[{"lead":"lead-000000","porque":"x"}]}') ->> 'motivo',
          'sem_resposta', 'só lead inventado: não é resposta');
select is((select count(*) from public.assistente_itens where tipo <> 'pedido'
            and conversa_id = (pg_temp.v('p1')::jsonb ->> 'conversa')::uuid), 0::bigint, 'e nada é gravado');
select ok((public.assistente_responder((pg_temp.v('p1')::jsonb ->> 'pedido')::bigint, jsonb_build_object(
            'fala', 'Dois quentes.', 'cartao', 'lista', 'leads', jsonb_build_array(
              jsonb_build_object('lead', pg_temp.v('r_tiago'), 'porque', 'sumiu'),
              jsonb_build_object('lead', pg_temp.v('r_marina'), 'porque', 'pediu preço'),
              jsonb_build_object('lead', 'lead-000000', 'porque', 'inventado')))) ->> 'ok')::boolean, 'a lista vira cartão');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select pg_temp.guarda('a1', public.assistente_abrir((pg_temp.v('p1')::jsonb ->> 'conversa')::uuid)::text);
select pg_temp.sair();
select is(jsonb_array_length(pg_temp.v('a1')::jsonb -> 'itens'), 3, 'pedido, fala e lista');
select is(pg_temp.v('a1')::jsonb -> 'itens' -> 2 -> 'leads' -> 0 ->> 'nome', 'Tadeu Moura',
          'na ordem que veio, com o nome inteiro para o admin');
select is(jsonb_array_length(pg_temp.v('a1')::jsonb -> 'itens' -> 2 -> 'leads'), 2, 'sem o lead inventado');

select pg_temp.rascunho('marina', 'marina', 'Oi, {nome}! O terreno sai por R$ 90 mil.');
select is(pg_temp.saidas('marina'), 0::bigint, 'o cartão não manda nada');
select is((select texto from public.assistente_mensagens where id = pg_temp.v('m_marina')::uuid),
          'Oi, Marlene! O terreno sai por R$ 90 mil.', 'o cartão já mostra o nome');

-- ---------------------------------------------------------------- 7. janela aberta
select pg_temp.entrar(pg_temp.beto(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_marina')::uuid, 'oi') ->> 'motivo', 'nao_existe',
          'outro admin não manda o rascunho da Ana');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_marina')::uuid, 'oi', 'guardar') ->> 'motivo', 'janela_aberta',
          'com a janela aberta, não se guarda');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_marina')::uuid, 'Oi, Marlene! São R$ 90 mil.') ->> 'como', 'ia',
          'mandou pela IA, com o texto que o admin deixou');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_marina')::uuid, 'de novo') ->> 'motivo', 'ja_decidida',
          'dois toques não mandam duas vezes');
select pg_temp.sair();
select is(pg_temp.saidas('marina'), 1::bigint, 'UMA mensagem para a cliente');
select is((select m.approved_by from public.messages m join public.assistente_mensagens a on a.message_id = m.id
            where a.id = pg_temp.v('m_marina')::uuid), pg_temp.ana(), 'na conversa fica escrito quem aprovou');
select is((select author_kind from public.messages where conversation_id = pg_temp.v('c_marina')::uuid and direction = 'out'),
          'bot_ai', 'assinada pela IA que atende');

-- 11. o cliente escreve em cima: a fala não é cancelada
select pg_temp.escreve('marina', 'e tem financiamento?');
select is(pg_temp.saidas('marina'), 1::bigint, 'a fala pedida pelo admin sai mesmo com mensagem nova em cima');

-- 7b. alguém assumiu a conversa: sai em nome do admin
insert into public.ia_atendimento (conversation_id, estado, motivo, mudou_por, mudou_em)
values (pg_temp.v('c_hugo')::uuid, 'parada', 'pessoa', pg_temp.ana(), now())
on conflict (conversation_id) do update set estado = 'parada', mudou_por = pg_temp.ana(), mudou_em = now();
select pg_temp.rascunho('hugo', 'hugo', 'Oi, Hugo! Já te mando as fotos.');
-- 8. ele escreveu depois do rascunho
update public.assistente_mensagens set viu_ate = clock_timestamp() where id = pg_temp.v('m_hugo')::uuid;
select pg_temp.escreve('hugo', 'esquece, já vi');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_abrir(pg_temp.v('k_hugo')::uuid) -> 'itens' -> 2 -> 'mensagem' ->> 'nova', 'esquece, já vi',
          'o cartão mostra o que ele escreveu depois');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_hugo')::uuid, 'Oi, Hugo!') ->> 'motivo', 'chegou_mensagem_nova',
          'e pede para confirmar');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_hugo')::uuid, 'Oi, Hugo!', 'agora', true) ->> 'como', 'admin',
          'confirmou: sai em nome do admin, porque a conversa é da equipe');
select pg_temp.sair();
select is((select sent_by from public.messages where conversation_id = pg_temp.v('c_hugo')::uuid and direction = 'out'),
          pg_temp.ana(), 'e a mensagem diz quem mandou');

-- ---------------------------------------------------------------- 9. janela fechada
select pg_temp.rascunho('tiago', 'tiago', 'Oi, Tadeu! Ainda pensa no terreno?');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_tiago')::uuid, 'Oi, Tadeu!') ->> 'motivo', 'janela_fechada',
          'janela fechada: não manda agora');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_tiago')::uuid, 'Oi, Tadeu! Ainda pensa no terreno?', 'guardar') ->> 'situacao',
          'guardada', 'guarda');
select pg_temp.sair();
select is(pg_temp.saidas('tiago'), 0::bigint, 'guardar não manda nada');
select pg_temp.rascunho('tiago2', 'tiago', 'Outra');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_tiago2')::uuid, 'Outra', 'guardar') ->> 'motivo', 'ja_tem_guardada',
          'uma guardada por cliente');
select pg_temp.sair();
select pg_temp.guarda('msg_tiago', pg_temp.escreve('tiago', 'Bom dia')::text);
select is(pg_temp.situacao('tiago'), 'enviada', 'ele escreveu: a guardada saiu');
select is(pg_temp.saidas('tiago'), 1::bigint, 'uma vez');
select is((select m.approved_by from public.messages m join public.assistente_mensagens a on a.message_id = m.id
            where a.id = pg_temp.v('m_tiago')::uuid), pg_temp.ana(), 'a guardada também diz quem aprovou');
select is((select r.em_resposta_a::text from public.ia_respostas r
            join public.assistente_mensagens m on m.message_id = r.message_id where m.id = pg_temp.v('m_tiago')::uuid),
          pg_temp.v('msg_tiago'), 'e responde ao cumprimento dele: a IA não fala em cima');
select pg_temp.escreve('tiago', 'Ainda sim');
select is(pg_temp.saidas('tiago'), 1::bigint, 'a segunda mensagem dele não solta de novo');

select pg_temp.rascunho('helena', 'helena', 'Oi, Helena! Saiu uma condição nova.');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_helena')::uuid, 'Oi, Helena! Saiu uma condição nova.', 'modelo') ->> 'chamou',
          'true', 'chamou com o cumprimento');
select pg_temp.sair();
select is((select type::text || '|' || (body in ('Bom dia!', 'Boa tarde!', 'Boa noite!'))::text from public.messages
            where conversation_id = pg_temp.v('c_helena')::uuid and direction = 'out'), 'template|true',
          'só o cumprimento aprovado saiu');
select is(pg_temp.situacao('helena'), 'guardada', 'e o texto espera ela responder');
select pg_temp.rascunho('helena2', 'helena', 'Outra');
update public.assistente_mensagens set situacao = 'cancelada' where id = pg_temp.v('m_helena')::uuid;
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_helena2')::uuid, 'Outra', 'modelo') ->> 'motivo', 'ja_chamado',
          'quem já foi chamado não é chamado de novo');
select pg_temp.sair();
update public.message_templates set meta_status = 'pending' where template_code like 'GEN-ABR-OLA-%';
select pg_temp.rascunho('rui', 'rui', 'Oi, Rui!');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_rui')::uuid, 'Oi, Rui!', 'modelo') ->> 'motivo', 'sem_cumprimento',
          'sem cumprimento aprovado, não chama');
-- ---------------------------------------------------------------- 10. quando a guardada não sai
select ok((public.assistente_mensagem_enviar(pg_temp.v('m_rui')::uuid, 'Oi, Rui!', 'guardar') ->> 'ok')::boolean, 'guarda a do Rui');
select pg_temp.sair();
update public.assistente_mensagens set guardada_em = now() - interval '8 days' where id = pg_temp.v('m_rui')::uuid;
select pg_temp.escreve('rui', 'oi');
select is(pg_temp.situacao('rui'), 'venceu', 'depois de 7 dias, vence');
select is(pg_temp.saidas('rui'), 0::bigint, 'e não sai');

select pg_temp.rascunho('sair', 'sair', 'Oi, Sara!');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select ok((public.assistente_mensagem_enviar(pg_temp.v('m_sair')::uuid, 'Oi, Sara!', 'guardar') ->> 'ok')::boolean, 'guarda a da Sara');
select pg_temp.sair();
select pg_temp.escreve('sair', 'SAIR');
select is(pg_temp.situacao('sair'), 'pediu_para_sair', 'pediu para sair: não sai');
select is((select count(*) from public.messages x join public.assistente_mensagens m on m.message_id = x.id
            where m.id = pg_temp.v('m_sair')::uuid), 0::bigint, 'nada do assistente foi para ela');
select pg_temp.rascunho('sair2', 'sair', 'Oi de novo');
-- O webhook marca a ficha quando lê o SAIR.
update public.organizations set do_not_contact = true
 where id = (select organization_id from public.conversations where id = pg_temp.v('c_sair')::uuid);
select throws_like($$ select pg_temp.rascunho('sair3', 'sair', 'Oi') $$, '%pediu para não receber%',
                   'depois disso, a IA nem prepara mensagem para ela');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_mensagem_enviar(pg_temp.v('m_sair2')::uuid, 'Oi de novo', 'agora', true) ->> 'motivo', 'nao_pode_receber',
          'e o admin não consegue mandar');
select ok((public.assistente_mensagem_cancelar(pg_temp.v('m_sair2')::uuid) ->> 'ok')::boolean, 'cancela');
select is(public.assistente_mensagem_cancelar(pg_temp.v('m_sair2')::uuid) ->> 'motivo', 'ja_decidida', 'uma vez');
select pg_temp.sair();
select ok(exists (select 1 from public.audit_log where table_name = 'assistente_mensagens'
                   and actor_id = pg_temp.ana()), 'a auditoria guarda quem mandou');

-- ---------------------------------------------------------------- falhou
select pg_temp.entrar(pg_temp.ana(), 'admin');
select pg_temp.guarda('p9', public.assistente_pedir(null, 'x y')::text);
select pg_temp.sair();
select ok(public.assistente_falhar((pg_temp.v('p9')::jsonb ->> 'pedido')::bigint, 'modelo'), 'o robô avisa que falhou');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_abrir((pg_temp.v('p9')::jsonb ->> 'conversa')::uuid) -> 'itens' -> 0 ->> 'situacao', 'falhou',
          'e a tela vê');
select ok((public.assistente_pedir((pg_temp.v('p9')::jsonb ->> 'conversa')::uuid, 'de novo') ->> 'ok')::boolean,
          'depois da falha dá para pedir de novo');
select pg_temp.sair();

-- ---------------------------------------------------------------- 13. as ações
-- Um pedido com uma ferramenta de preparo; o cartão fica em `x_<chave>`, a conversa em `k_<chave>`.
create function pg_temp.prepara(p_chave text, p_nome text, p_args jsonb, p_chat text default null)
returns text language plpgsql as $$
declare v jsonb; v_r jsonb;
begin
  perform pg_temp.entrar(pg_temp.ana(), 'admin');
  v := public.assistente_pedir(pg_temp.v('k_' || p_chat)::uuid, 'prepara', null);
  perform pg_temp.sair();
  perform public.assistente_pedido((v ->> 'pedido')::bigint);
  v_r := public.assistente_ferramenta((v ->> 'pedido')::bigint, p_nome, p_args);
  perform pg_temp.sair();
  perform public.assistente_responder((v ->> 'pedido')::bigint, '{"fala": "Confira.", "cartao": "nenhum"}');
  perform pg_temp.guarda('k_' || p_chave, v ->> 'conversa');
  perform pg_temp.guarda('x_' || p_chave, (select a.id::text from public.assistente_acoes a
    join public.assistente_itens i on i.id = a.item_id where i.em_resposta_a = (v ->> 'pedido')::bigint));
  return coalesce(v_r ->> 'erro', 'ok');
end $$;
create function pg_temp.toca(p_chave text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(pg_temp.ana(), 'admin');
  v := public.assistente_acao_fazer(pg_temp.v('x_' || p_chave)::uuid);
  perform pg_temp.sair();
  return v;
end $$;
create function pg_temp.visitas() returns bigint language sql stable security definer as $$
  select count(*) from public.tasks t join public.conversations c on c.organization_id = t.organization_id
   where c.id = pg_temp.v('c_marina')::uuid and t.kind = 'visit'::app.task_kind
$$;
create function pg_temp.dia_util(p_n int) returns text language sql stable as $$
  select to_char(d, 'YYYY-MM-DD') from generate_series(current_date + 7, current_date + 40, interval '1 day') d
   where extract(isodow from d) < 6 and not exists (select 1 from public.holidays h where h.date = d::date)
   order by d offset p_n limit 1
$$;

-- preço
select pg_temp.guarda('anuncio', (select to_jsonb(a) - 'preco_venda' - 'updated_at' - 'atualizado_por' from public.anuncios a where codigo = 'TE9310')::text);
select is(pg_temp.prepara('preco', 'preparar_preco', '{"imovel":"TE9310","venda":85000}'), 'ok', 'prepara o preço');
select is((select preco_venda from public.anuncios where codigo = 'TE9310'), 90000::bigint, 'o ensaio não muda o preço');
select is((select resumo -> 'linhas' -> 1 ->> 'v' from public.assistente_acoes where id = pg_temp.v('x_preco')::uuid),
          'R$ 90.000,00 → R$ 85.000,00', 'o cartão diz de quanto para quanto');
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.assistente_acao_fazer(pg_temp.v('x_preco')::uuid) ->> 'motivo', 'sem_permissao', 'gestor não executa');
select pg_temp.entrar(pg_temp.beto(), 'admin');
select is(public.assistente_acao_fazer(pg_temp.v('x_preco')::uuid) ->> 'motivo', 'nao_existe', 'nem outro admin');
select is(public.assistente_acao_cancelar(pg_temp.v('x_preco')::uuid) ->> 'motivo', 'ja_decidida', 'nem cancela');
select is((select count(*) from public.assistente_acoes), 0::bigint, 'nem vê pela tabela');
select pg_temp.sair();
select ok((pg_temp.toca('preco') ->> 'ok')::boolean, 'o toque da Ana muda');
select is((select preco_venda from public.anuncios where codigo = 'TE9310'), 85000::bigint, 'para o valor do cartão');
select is((select to_jsonb(a) - 'preco_venda' - 'updated_at' - 'atualizado_por' from public.anuncios a where codigo = 'TE9310')::text,
          pg_temp.v('anuncio'), 'e nada mais no anúncio');
select is(pg_temp.toca('preco') ->> 'motivo', 'ja_decidida', 'dois toques não fazem duas vezes');
select matches(pg_temp.prepara('preco2', 'preparar_preco', '{"imovel":"NAOTEM","venda":1}'), '.', 'imóvel que não existe volta erro');
select is(pg_temp.v('x_preco2'), null, 'e não vira cartão');

-- visita
select pg_temp.guarda('visitas', pg_temp.visitas()::text);
select is(pg_temp.prepara('visita', 'preparar_visita', jsonb_build_object('lead', pg_temp.v('r_marina'),
            'quando', pg_temp.dia_util(0) || ' 09:00')), 'ok', 'prepara a visita, no imóvel de interesse');
select is(pg_temp.visitas()::text, pg_temp.v('visitas'), 'o ensaio não marca');
select is(pg_temp.prepara('visita2', 'preparar_visita', jsonb_build_object('lead', pg_temp.v('r_marina'),
            'quando', pg_temp.dia_util(1) || ' 10:00'), 'visita'), 'ok', 'mudou o dia no mesmo chat');
select is(pg_temp.toca('visita') ->> 'motivo', 'ja_decidida', 'o cartão velho perdeu o botão');
select is(pg_temp.toca('visita2') ->> 'feito' is not null, true, 'o novo marca');
select is(pg_temp.visitas(), pg_temp.v('visitas')::bigint + 1, 'uma visita');
select is((select to_char(max(t.due_at) at time zone 'America/Fortaleza', 'YYYY-MM-DD HH24:MI') from public.tasks t
             join public.conversations c on c.organization_id = t.organization_id
            where c.id = pg_temp.v('c_marina')::uuid and t.kind = 'visit'::app.task_kind),
          pg_temp.dia_util(1) || ' 10:00', 'no dia e na hora do cartão');

-- nota do Caderno
select pg_temp.guarda('notas', (select count(*)::text from public.ia_caderno where ativo));
select is(pg_temp.prepara('nota', 'preparar_nota', '{"texto":"Aos domingos não há visita."}'), 'ok', 'prepara a nota');
select is((select count(*)::text from public.ia_caderno where ativo), pg_temp.v('notas'), 'o ensaio não escreve');
select is(pg_temp.prepara('nota2', 'preparar_nota', '{"texto":"Aos domingos não há visita, só na segunda.","refaz":true}', 'nota'), 'ok', 'refaz');
select is(pg_temp.toca('nota') ->> 'motivo', 'ja_decidida', 'a versão velha não entra');
select ok((pg_temp.toca('nota2') ->> 'ok')::boolean, 'a nova entra');
select is((select count(*)::int from public.ia_caderno where ativo), pg_temp.v('notas')::int + 1, 'uma nota');
select is((select texto from public.ia_caderno where ativo order by id desc limit 1), 'Aos domingos não há visita, só na segunda.', 'com o texto do cartão');
select is(pg_temp.prepara('tira', 'preparar_nota', jsonb_build_object('nota', (select max(id) from public.ia_caderno), 'tirar', true)), 'ok', 'prepara tirar');
select ok((pg_temp.toca('tira') ->> 'ok')::boolean, 'tira');
select is((select count(*)::text from public.ia_caderno where ativo), pg_temp.v('notas'), 'e a IA deixa de usar');

-- lote com mensagem: quem está fora das 24 h fica no lote e não recebe
select pg_temp.guarda('lotes', (select count(*)::text from public.lotes_de_clientes));
insert into public.interesse_no_imovel (conversation_id, codigo, nivel) values (pg_temp.v('c_rui')::uuid, 'TE9310', 'muito')
on conflict do nothing;
select pg_temp.cliente('nova', 'Nora Prado', '+5584988831007', true, 'Quero ver o terreno');
select pg_temp.cliente('velho', 'Vito Lima', '+5584988831008', false, 'Depois');
select is(pg_temp.prepara('lote', 'preparar_lote', jsonb_build_object('nome', 'pgTAP 310', 'mensagem', 'Oi, {nome}! Quer visitar?',
            'leads', jsonb_build_array(pg_temp.v('r_nova'), pg_temp.v('r_velho')))), 'ok', 'prepara o lote');
select is((select count(*)::text from public.lotes_de_clientes), pg_temp.v('lotes'), 'o ensaio não cria lote');
select matches((select resumo ->> 'linhas' from public.assistente_acoes where id = pg_temp.v('x_lote')::uuid),
               'Vito Lima \(passou das 24 h\)', 'o cartão diz quem não recebe, e por quê');
select ok((pg_temp.toca('lote') ->> 'ok')::boolean, 'o toque cria e põe a mensagem na fila');
select is((select string_agg(app.assistente_nome_inteiro(x.conversation_id) || ': ' || x.texto, '; ')
             from public.lotes_de_clientes_envios_itens x join public.lotes_de_clientes_envios e on e.id = x.envio_id
             join public.lotes_de_clientes l on l.id = e.lote_id where l.nome = 'pgTAP 310'),
          'Nora Prado: Oi, Nora! Quer visitar?', 'só para quem está nas 24 h, com o nome de cada um');

-- etapa: sem negócio ou etapa que não existe volta frase, e nada muda
select isnt(pg_temp.prepara('etapa', 'preparar_etapa', jsonb_build_object('lead', pg_temp.v('r_nova'), 'etapa', 'Etapa que não existe')),
            'ok', 'etapa que não existe não vira cartão');

-- cancelar
select pg_temp.prepara('cancela', 'preparar_preco', '{"imovel":"TE9310","venda":70000}') = 'ok' as preparado;
select pg_temp.entrar(pg_temp.ana(), 'admin');
select ok((public.assistente_acao_cancelar(pg_temp.v('x_cancela')::uuid) ->> 'ok')::boolean, 'cancela');
select pg_temp.sair();
select is(pg_temp.toca('cancela') ->> 'motivo', 'ja_decidida', 'cancelado não executa');
select is((select preco_venda from public.anuncios where codigo = 'TE9310'), 85000::bigint, 'e o preço fica');
select ok(exists (select 1 from public.audit_log where table_name = 'assistente_acoes' and actor_id = pg_temp.ana()),
          'a auditoria guarda quem tocou');

-- ---------------------------------------------------------------- 14. mensagem refeita e Parar
select pg_temp.prepara('m1', 'preparar_mensagem', jsonb_build_object('lead', pg_temp.v('r_nova'), 'mensagem', 'Oi, Nora! Primeira.')) = 'ok' as preparado;
select pg_temp.prepara('m2', 'preparar_mensagem', jsonb_build_object('lead', pg_temp.v('r_nova'), 'mensagem', 'Oi, Nora! Segunda.'), 'm1') = 'ok' as preparado;
select is((select string_agg(m.situacao, ',' order by m.item_id) from public.assistente_mensagens m
            where m.conversation_id = pg_temp.v('c_nova')::uuid), 'substituida,rascunho', 'só o texto novo tem botão');

select pg_temp.entrar(pg_temp.ana(), 'admin');
select pg_temp.guarda('p8', public.assistente_pedir(null, 'pode parar')::text);
select pg_temp.sair();
select public.assistente_pedido((pg_temp.v('p8')::jsonb ->> 'pedido')::bigint);
select pg_temp.entrar(pg_temp.beto(), 'admin');
select is(public.assistente_parar((pg_temp.v('p8')::jsonb ->> 'conversa')::uuid) ->> 'parou', 'false', 'outro admin não para o pedido da Ana');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_parar((pg_temp.v('p8')::jsonb ->> 'conversa')::uuid) ->> 'parou', 'true', 'ela para');
select pg_temp.sair();
select is(public.assistente_ferramenta((pg_temp.v('p8')::jsonb ->> 'pedido')::bigint, 'buscar_leads', '{}') ->> 'parado', 'true',
          'e o robô fica sabendo na próxima ferramenta');
select pg_temp.sair();
select is(public.assistente_responder((pg_temp.v('p8')::jsonb ->> 'pedido')::bigint, '{"fala":"tarde demais"}') ->> 'motivo',
          'pedido_ja_respondido', 'resposta atrasada não entra');

-- ---------------------------------------------------------------- 12. orçamento e execução
insert into public.ai_runs (purpose, model, prompt_version, tokens_in, tokens_out)
values ('draft_reply', 'claude-sonnet-5-5', 'atendente-imova@v21', 100000000, 0);
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_pedir(null, 'oi') ->> 'motivo', 'orcamento', 'orçamento no limite: o assistente para');
select pg_temp.sair();
-- O limite do mês vira um em que o gasto está a 97% (e depois a 90%) da linha de alerta.
create function pg_temp.gasto_na_linha(p numeric) returns void language sql as $$
  update public.app_settings
     set value = value || jsonb_build_object('fracao_alerta', 0.9,
                   'mensal_usd', ceil((app.ia_pode_gastar('assistant') ->> 'gasto_usd')::numeric / p / 0.9 * 100) / 100)
   where key = 'ia.orcamento';
$$;
select pg_temp.gasto_na_linha(0.97);
select is(app.ia_pode_gastar('draft_reply') ->> 'pode', 'true', 'perto da linha, a IA que atende segue');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_pedir(null, 'oi') ->> 'motivo', 'orcamento', 'e o assistente já parou, para sobrar para ela');
select pg_temp.sair();
select pg_temp.gasto_na_linha(0.90);
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.assistente_pedir(null, 'oi') ->> 'ok', 'true', 'com folga, ele atende');
select throws_ok($$ select public.assistente_pedido(1) $$, '42501', null, 'o site não usa as funções do robô');
select throws_ok($$ select public.assistente_ferramenta(1, 'buscar_leads', '{}') $$, '42501', null, 'nem as ferramentas');
select pg_temp.sair();
select ok(not has_function_privilege('anon', 'public.assistente_pedir(uuid, text, uuid)', 'execute'), 'quem não entrou não pede');
select ok(not has_function_privilege('service_role', 'public.assistente_mensagem_enviar(uuid, text, text, boolean)', 'execute'),
          'o robô não tem como mandar');
select ok(not has_function_privilege('service_role', 'public.assistente_acao_fazer(uuid)', 'execute'), 'nem como executar uma ação');

select * from finish();
rollback;
