-- =====================================================================
-- pgTAP — A Meta fica sabendo quem virou visita e quem fechou (migração 20261217190000)
--
-- Pedido do dono em 17/12/2026 ("Quero começar pelo item 1", só na Imova).
-- Este arquivo prova:
--
--   1. NASCE DESLIGADA: a chave meta.conversoes existe, desligada;
--   2. ENTRA NA FILA: Visita marcada → QualifiedLead e Negócio fechado →
--      Purchase, com o código do último clique, o anúncio e um event_id fixo;
--      uma vez por negócio e evento, mesmo com a etapa indo e voltando;
--   3. NÃO ENTRA: negócio sem anúncio, anúncio "de fora", clique sem código e
--      etapa que não é evento;
--   4. NADA SAI desligada, sem segredo ou sem conjunto de dados; ligada, sai um
--      pedido por evento, no formato da Meta, com a chave no cabeçalho e o
--      código de teste quando houver;
--   5. A RESPOSTA: aceito → enviado; 4xx → recusado com o motivo; sem resposta
--      → volta para a fila; passou de 7 dias → vencido;
--   6. QUEM VÊ: quem vê tudo lê o resumo; embaixador não; ninguém escreve.
--
-- Só na Imova. Roda em transação e desfaz tudo: nenhum pedido sai de verdade
-- (o pg_net só manda depois do commit).
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 272 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(39);

insert into public.allowed_users (email, role, note) values
  ('h250.g@teste.local', 'gestor', 'pgTAP 272'),
  ('h250.e@teste.local', 'embaixador', 'pgTAP 272');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025001'::uuid, 'h250.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000025002'::uuid, 'h250.e@teste.local', '{"full_name":"Eva Embaixadora"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

create function pg_temp.entrar(p_uid uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

create function pg_temp.etapa(p_slug text) returns integer language sql stable as $$
  select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id
   where p.slug = 'produtor' and s.slug = p_slug
$$;
create function pg_temp.ganho() returns integer language sql stable as $$
  select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id
   where p.slug = 'produtor' and s.is_won and s.retired_at is null limit 1
$$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-0000000250' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.d(n int) returns uuid language sql immutable as $$
  select ('d0000000-0000-4000-8000-0000000250' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$
  select ('c0000000-0000-4000-8000-0000000250' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.mover(n int, p_etapa integer) returns void language sql as $$
  update public.deals set stage_id = p_etapa, entered_stage_at = now(),
                          next_action_at = coalesce(next_action_at, now() + interval '2 days')
   where id = pg_temp.d(n)
$$;
create function pg_temp.fila(n int, p_evento text) returns public.meta_conversoes language sql stable as $$
  select * from public.meta_conversoes where deal_id = pg_temp.d(n) and evento = p_evento
$$;

-- A fila começa vazia (o banco local pode ter avisos de demonstração; a transação desfaz).
delete from public.meta_conversoes;

-- Os anúncios: um da Imova, um sem marca (conta) e um "de fora".
insert into public.anuncios_da_meta (anuncio_id, da_imova, titulo, tipo, primeira_em, ultima_em) values
  ('9990250001', true,  'Lotes em Pipa', 'ad', now() - interval '5 days', now()),
  ('9990250002', null,  'Sala comercial', 'ad', now() - interval '5 days', now()),
  ('9990250003', false, 'Outra marca', 'ad', now() - interval '5 days', now());

-- Cinco clientes, cada um com conversa e negócio em Respondeu:
--   1 veio pelo anúncio da Imova (dois cliques: vale o último)
--   2 veio pelo anúncio sem marca, ligado pela ficha (conversa sem deal_id)
--   3 sem anúncio · 4 pelo anúncio "de fora" · 5 pelo anúncio, sem código do clique
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente 250-' || n, '+55849002500' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 5) n;
insert into public.deals (id, organization_id, pipeline_id, stage_id)
select pg_temp.d(n), pg_temp.o(n), (select id from public.pipelines where slug = 'produtor'),
       pg_temp.etapa('respondeu')
  from generate_series(1, 5) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, deal_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999925000', '+55849002500' || lpad(n::text, 2, '0'),
       pg_temp.o(n), case when n <> 2 then pg_temp.d(n) end, 'Cliente 250-' || n
  from generate_series(1, 5) n;
insert into public.anuncio_da_meta_pessoas (anuncio_id, conversation_id, primeira_em, ultima_em, cliques, clique, clique_em) values
  ('9990250002', pg_temp.c(1), now() - interval '4 days', now() - interval '4 days', 1, 'CLQ-VELHO', now() - interval '4 days'),
  ('9990250001', pg_temp.c(1), now() - interval '2 days', now() - interval '2 days', 1, 'CLQ-1', now() - interval '2 days'),
  ('9990250002', pg_temp.c(2), now() - interval '2 days', now() - interval '2 days', 1, 'CLQ-2', now() - interval '2 days'),
  ('9990250003', pg_temp.c(4), now() - interval '2 days', now() - interval '2 days', 1, 'CLQ-4', now() - interval '2 days'),
  ('9990250001', pg_temp.c(5), now() - interval '2 days', now() - interval '2 days', 1, null, null);

-- =====================================================================
-- 1. Nasce desligada
-- =====================================================================
select is((select (value ->> 'ligado')::boolean from public.app_settings where key = 'meta.conversoes'),
  false, 'a chave meta.conversoes nasce desligada');
select is((select count(*)::int from cron.job where jobname = 'meta_conversoes'), 1,
  'o relógio de cada minuto está marcado');

-- =====================================================================
-- 2. Entra na fila
-- =====================================================================
select pg_temp.mover(n, pg_temp.etapa('demonstracao_marcada')) from generate_series(1, 5) n;

select is((select count(*)::int from public.meta_conversoes where deal_id = any (array[
            pg_temp.d(1), pg_temp.d(2), pg_temp.d(3), pg_temp.d(4), pg_temp.d(5)])), 2,
  'Visita marcada põe na fila só os 2 negócios que vieram por anúncio com código');
select is((pg_temp.fila(1, 'QualifiedLead')).clique, 'CLQ-1', 'vale o código do último clique');
select is((pg_temp.fila(1, 'QualifiedLead')).anuncio_id, '9990250001', 'com o anúncio do último clique');
select is((pg_temp.fila(1, 'QualifiedLead')).event_id, 'triade-' || pg_temp.d(1)::text || '-QualifiedLead',
  'event_id fixo por negócio e evento');
select is((pg_temp.fila(1, 'QualifiedLead')).situacao, 'na_fila', 'espera na fila');
select is((pg_temp.fila(1, 'QualifiedLead')).conversation_id, pg_temp.c(1), 'guarda a conversa');
select is((pg_temp.fila(2, 'QualifiedLead')).clique, 'CLQ-2',
  'conversa ligada só pela ficha também conta, e anúncio sem marca conta');
select is((select count(*)::int from public.meta_conversoes where deal_id = pg_temp.d(3)), 0, 'sem anúncio: nada');
select is((select count(*)::int from public.meta_conversoes where deal_id = pg_temp.d(4)), 0, 'anúncio "de fora": nada');
select is((select count(*)::int from public.meta_conversoes where deal_id = pg_temp.d(5)), 0, 'sem código do clique: nada');

select pg_temp.mover(1, pg_temp.etapa('respondeu'));
select pg_temp.mover(1, pg_temp.etapa('demonstracao_marcada'));
select is((select count(*)::int from public.meta_conversoes where deal_id = pg_temp.d(1)), 1,
  'a etapa que vai e volta não manda de novo');

select pg_temp.mover(1, pg_temp.etapa('demonstracao_realizada'));
select is((select count(*)::int from public.meta_conversoes where deal_id = pg_temp.d(1)), 1,
  'Visita realizada não é evento');

select pg_temp.mover(1, pg_temp.ganho());
select is((pg_temp.fila(1, 'Purchase')).situacao, 'na_fila', 'Negócio fechado põe Purchase na fila');
select is((select count(*)::int from public.meta_conversoes where deal_id = pg_temp.d(1)), 2,
  'o negócio fechado fica com os dois eventos');

-- =====================================================================
-- 4. Nada sai até estar pronto
-- =====================================================================
select is(app.meta_conversoes_enviar(), 0, 'desligada: nada sai');
update public.app_settings
   set value = value || '{"ligado": true, "dataset_id": "1234567890", "waba_id": "1138044745793411"}'::jsonb
 where key = 'meta.conversoes';
select is(app.meta_conversoes_enviar(), 0, 'ligada sem a chave no Vault: nada sai');
select is((public.meta_conversoes_resumo() ->> 'pronto')::boolean, false, 'e o resumo não diz que está pronta');
select is((select count(*)::int from public.meta_conversoes where situacao = 'na_fila'
             and deal_id in (pg_temp.d(1), pg_temp.d(2))), 3, 'e a fila espera');

select app.gravar_segredo('meta_conversoes_token', 'CHAVE-DE-TESTE-250', 'pgTAP 272');
update public.app_settings set value = value || '{"dataset_id": "abc"}'::jsonb where key = 'meta.conversoes';
select is(app.meta_conversoes_enviar(), 0, 'conjunto de dados inválido: nada sai');
update public.app_settings set value = value || '{"dataset_id": "1234567890", "teste": "TEST250"}'::jsonb
 where key = 'meta.conversoes';

-- Um evento velho, de antes da chave ligar.
insert into public.meta_conversoes (deal_id, evento, clique, aconteceu_em, event_id)
values (pg_temp.d(3), 'QualifiedLead', 'CLQ-VELHO-3', now() - interval '8 days', 'triade-velho-250');

select is((public.meta_conversoes_resumo() ->> 'pronto')::boolean, true, 'com a chave, o resumo diz que está pronta');
select is(app.meta_conversoes_enviar(), 3, 'ligada: um pedido por evento');
select is((select situacao from public.meta_conversoes where event_id = 'triade-velho-250'), 'vencido',
  'o que passou de 7 dias vence e não sai');
select is((pg_temp.fila(1, 'QualifiedLead')).situacao, 'enviando', 'o evento fica enviando');
select is((pg_temp.fila(1, 'QualifiedLead')).tentativas, 1, 'conta a tentativa');
select ok((pg_temp.fila(1, 'QualifiedLead')).teste, 'marcado como teste');

select is((select q.url from net.http_request_queue q where q.id = (pg_temp.fila(1, 'QualifiedLead')).pedido_id),
  'https://graph.facebook.com/v27.0/1234567890/events', 'vai para o conjunto de dados, na v27.0');
select is((select q.headers ->> 'Authorization' from net.http_request_queue q
            where q.id = (pg_temp.fila(1, 'QualifiedLead')).pedido_id),
  'Bearer CHAVE-DE-TESTE-250', 'a chave vai no cabeçalho, não no endereço');
select is((select convert_from(q.body, 'utf8')::jsonb from net.http_request_queue q
            where q.id = (pg_temp.fila(1, 'QualifiedLead')).pedido_id),
  jsonb_build_object(
    'test_event_code', 'TEST250',
    'data', jsonb_build_array(jsonb_build_object(
      'event_name', 'QualifiedLead',
      'event_time', extract(epoch from (pg_temp.fila(1, 'QualifiedLead')).aconteceu_em)::bigint,
      'event_id', 'triade-' || pg_temp.d(1)::text || '-QualifiedLead',
      'action_source', 'business_messaging',
      'messaging_channel', 'whatsapp',
      'user_data', jsonb_build_object('whatsapp_business_account_id', '1138044745793411',
                                      'ctwa_clid', 'CLQ-1')))),
  'o corpo é o da Conversions API for Business Messaging');

-- =====================================================================
-- 5. A resposta
-- =====================================================================
insert into net._http_response (id, status_code, content, created)
values ((pg_temp.fila(1, 'QualifiedLead')).pedido_id, 200,
        '{"events_received":1,"messages":[],"fbtrace_id":"X"}', now()),
       ((pg_temp.fila(1, 'Purchase')).pedido_id, 400,
        '{"error":{"message":"Invalid parameter","code":100}}', now());
update public.meta_conversoes set enviado_em = now() - interval '11 minutes'
 where deal_id = pg_temp.d(2);

select is(app.meta_conversoes_conferir(), 3, 'confere as três');
select is((pg_temp.fila(1, 'QualifiedLead')).situacao, 'enviado', 'aceito pela Meta: enviado');
select is((pg_temp.fila(1, 'Purchase')).situacao, 'recusado', '400: recusado');
select is((pg_temp.fila(1, 'Purchase')).resposta #>> '{error,message}', 'Invalid parameter',
  'guarda o motivo da recusa');
select is((pg_temp.fila(2, 'QualifiedLead')).situacao, 'na_fila', 'sem resposta em 10 min: volta para a fila');

-- =====================================================================
-- 6. Quem vê
-- =====================================================================
select pg_temp.entrar('a0000000-0000-4000-8000-000000025001'::uuid, 'gestor');
select is((select x ->> 'enviados' from jsonb_array_elements(public.meta_conversoes_resumo() -> 'anuncios') x
            where x ->> 'anuncio_id' = '9990250001'), '0',
  'o resumo não conta o que saiu como teste');
select is((public.meta_conversoes_resumo() #>> '{ultima_recusa,motivo}'), 'Invalid parameter',
  'o resumo mostra a última recusa');
select throws_ok($$insert into public.meta_conversoes (deal_id, evento, clique, aconteceu_em, event_id)
                   values ('d0000000-0000-4000-8000-000000025003', 'Purchase', 'x', now(), 'x')$$,
  '42501', null, 'ninguém escreve direto na fila');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000025002'::uuid, 'embaixador');
select throws_ok('select public.meta_conversoes_resumo()', '42501', 'Sem permissão', 'embaixador não vê o resumo');
select pg_temp.sair();

select * from finish();
rollback;
