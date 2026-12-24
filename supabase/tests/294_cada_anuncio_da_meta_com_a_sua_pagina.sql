-- =====================================================================
-- pgTAP — Cada anúncio da Meta com a sua página (migração 20261224200000)
--
-- Protótipo aprovado pelo dono em 24/12/2026, só na Imova. Este arquivo prova:
--
--   1. O QUE A TELA RECEBE: grupo e público pelo nome, até onde a conversa foi,
--      como a pessoa chamou, onde viu e que texto viu; a resposta automática do
--      WhatsApp de quem chamou não conta como "continuou";
--   2. PODEM TER VINDO: quem falou da rua do anúncio sem o código aparece; a equipe
--      confirma, nega e desfaz; quem já tem o código é recusado;
--   3. ESCOLHER NA LISTA: marcados entram, desmarcados saem, o que não estava na
--      lista não é tocado; SDR não escolhe;
--   4. PARADO: 2 dias na campanha, 5 num anúncio só; "Já vi" silencia até voltar a
--      chegar gente; pausado na Meta não conta; um aviso por parada, só para gestão;
--   5. A CONTA DA META: sem a chave nada sai; a resposta vira anúncio, sem trocar o
--      nome nem o imóvel que a equipe deu; erro vira frase.
--
-- Só na Imova. Roda em transação e desfaz tudo: nada sai para a Meta (o pg_net só
-- manda depois do commit).
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 294 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(43);

insert into public.allowed_users (email, role, note) values
  ('m294.g@teste.local', 'gestor', 'pgTAP 294'),
  ('m294.s@teste.local', 'sdr', 'pgTAP 294'),
  ('m294.e@teste.local', 'embaixador', 'pgTAP 294');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029401'::uuid, 'm294.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000029402'::uuid, 'm294.s@teste.local', '{"full_name":"Sara SDR"}'),
  ('a0000000-0000-4000-8000-000000029403'::uuid, 'm294.e@teste.local', '{"full_name":"Eva Embaixadora"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

create temp table t294 (chave text primary key, r jsonb) on commit drop;
grant all on t294 to authenticated;

create function pg_temp.como(p_uid uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.fim() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Alguém escreve; com anúncio, traz o código, o texto e o link dele.
create function pg_temp.chega(p_n int, p_texto text, p_ha interval, p_anuncio text default null,
                              p_titulo text default 'Lotes novos', p_url text default 'https://www.instagram.com/p/x/')
returns void language plpgsql as $$
begin
  execute 'set local role service_role';
  perform public.wa_entrada_registrar('wamid.P294.' || p_n || '.' || md5(p_texto || p_ha::text), '+5584999929400',
    '+55849002940' || lpad(p_n::text, 2, '0'), 'text', p_texto, null, null, now() - p_ha, null, 'Pessoa ' || p_n,
    case when p_anuncio is null then '{}'::jsonb else
    jsonb_build_object('conteudo', jsonb_build_object('anuncio', jsonb_build_object(
      'id', p_anuncio, 'titulo', p_titulo, 'corpo', 'Lote de 1.337 m² na Rua dos Ipês Amarelos, com fotos.',
      'url', p_url, 'tipo', 'ad', 'clique', 'CLQ-' || p_n))) end);
  execute 'reset role';
end $$;
create function pg_temp.c(p_n int) returns uuid language sql stable as $$
  select c.id from public.conversations c where c.peer_phone_e164 = '+55849002940' || lpad(p_n::text, 2, '0')
$$;
-- A resposta da equipe, já enviada: sem passar pela porteira do envio, que não é o assunto.
create function pg_temp.responde(p_n int, p_ha interval) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(p_n), 'out', 'text', 'Oi! Aqui é da Imova.', 'sent', 'human', now() - p_ha);
  set local session_replication_role = origin;
end $$;
create function pg_temp.pessoa(p_chave text, p_n int) returns jsonb language sql stable as $$
  select p from t294, jsonb_array_elements(r -> 'anuncios') a, jsonb_array_elements(a -> 'pessoas') p
   where chave = p_chave and p ->> 'conversation_id' = pg_temp.c(p_n)::text
$$;
create function pg_temp.anuncio(p_chave text, p_id text) returns jsonb language sql stable as $$
  select a from t294, jsonb_array_elements(r -> 'anuncios') a where chave = p_chave and a ->> 'id' = p_id
$$;
create function pg_temp.talvez(p_chave text, p_n int) returns jsonb language sql stable as $$
  select t from t294, jsonb_array_elements(r -> 'talvez') t
   where chave = p_chave and t ->> 'conversation_id' = pg_temp.c(p_n)::text
$$;
create function pg_temp.parados(p_agora timestamptz default now()) returns text language sql stable as $$
  select coalesce(string_agg(grupo || coalesce(' · ' || publico, ''), '; ' order by grupo, publico nulls first), 'nenhum')
    from app.anuncios_da_meta_parados(p_agora) where grupo like 'Teste 294%'
$$;

-- Dois públicos da mesma campanha. No de Natal, três tocam no botão pronto e um escreve.
select pg_temp.chega(1, 'Quero ver as fotos do lote', '4 days', '9990294001');
select pg_temp.chega(2, 'Quero ver as fotos do lote', '3 days 20 hours', '9990294001', 'Lotes novos', 'https://fb.me/abc');
select pg_temp.chega(3, 'Quero ver as fotos do lote', '3 days 10 hours', '9990294001');
select pg_temp.chega(4, 'Bom dia, esse lote aceita financiamento?', '3 days', '9990294002', 'Lotes com vista');
select pg_temp.chega(5, 'Boa tarde, ainda tem o lote da rua dos ipes amarelos?', '3 days 5 hours');
select pg_temp.chega(6, 'Boa tarde, vocês alugam casa?', '3 days 5 hours');

select pg_temp.como('a0000000-0000-4000-8000-000000029401', 'gestor');
select public.anuncio_da_meta_nomear('9990294001', 'Teste 294 · público de Natal', '{}'::text[]);
select public.anuncio_da_meta_nomear('9990294002', 'Teste 294 - Pipa', '{}'::text[]);
select pg_temp.fim();

-- A 1 respondeu de verdade; a 2 só tem a saudação automática do WhatsApp dela; a 3, nada.
select pg_temp.responde(1, '3 days 23 hours');
select pg_temp.chega(1, 'Gostei, qual o valor?', '3 days 22 hours');
select pg_temp.responde(2, '3 days 19 hours');
select pg_temp.chega(2, 'Obrigado por entrar em contato! Em breve retornaremos.', '3 days 18 hours 59 minutes 55 seconds');

-- =====================================================================
-- 1. O que a tela recebe
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000029401', 'gestor');
insert into t294 select 'um', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();

select is(pg_temp.anuncio('um', '9990294001') ->> 'grupo', 'Teste 294', 'o grupo é o começo do nome');
select is(pg_temp.anuncio('um', '9990294001') ->> 'publico', 'Natal', '"público de Natal" vira Natal');
select is((pg_temp.anuncio('um', '9990294002') ->> 'grupo') || ' / ' || (pg_temp.anuncio('um', '9990294002') ->> 'publico'),
  'Teste 294 / Pipa', 'o traço no lugar do ponto também separa');
select is((pg_temp.pessoa('um', 1) ->> 'continuou')::boolean, true, 'escreveu depois da nossa resposta: continuou');
select is((pg_temp.pessoa('um', 2) ->> 'continuou')::boolean, false, 'a saudação automática de quem chamou não é resposta');
select is((pg_temp.pessoa('um', 3) ->> 'continuou')::boolean, false, 'quem só chamou não continuou');
select is(pg_temp.pessoa('um', 3) ->> 'como_chamou', 'botao', 'a mesma frase de três pessoas é o botão pronto');
select is(pg_temp.pessoa('um', 3) ->> 'frase', 'Quero ver as fotos do lote', 'e a tela sabe o que está escrito no botão');
select is(pg_temp.pessoa('um', 4) ->> 'como_chamou', 'propria', 'a frase só dela é mensagem própria');
select is((pg_temp.pessoa('um', 1) ->> 'onde') || ' ' || (pg_temp.pessoa('um', 2) ->> 'onde'), 'instagram facebook', 'o link diz onde viu');
select is((select v ->> 'titulo' from jsonb_array_elements(pg_temp.anuncio('um', '9990294002') -> 'versoes') v
            where v ->> 'chave' = pg_temp.pessoa('um', 4) ->> 'versao'), 'Lotes com vista', 'a pessoa aponta para o texto que ela viu');
select is(pg_temp.pessoa('um', 1) ->> 'fora_da_conta', null, 'cliente entra na conta');

-- =====================================================================
-- 2. Podem ter vindo do anúncio
-- =====================================================================
select is((pg_temp.talvez('um', 5) ->> 'pista') || ': ' || (pg_temp.talvez('um', 5) ->> 'trecho'), 'rua: Rua dos Ipês Amarelos',
  'quem falou da rua do anúncio, sem acento e sem o código, aparece');
select is(pg_temp.talvez('um', 6), null, 'quem não falou nada do anúncio não aparece');
select is(pg_temp.talvez('um', 1), null, 'quem trouxe o código não é dúvida');

select pg_temp.como('a0000000-0000-4000-8000-000000029402', 'sdr');
select lives_ok(format($$select public.anuncio_da_meta_confirmar(%L, array['9990294001','9990294002'], true)$$, pg_temp.c(5)),
  'o SDR confirma');
insert into t294 select 'confirmado', public.relatorio_imova_anuncios_da_meta();
select public.anuncio_da_meta_confirmar(pg_temp.c(5), array['9990294001','9990294002'], null);
insert into t294 select 'desfeito', public.relatorio_imova_anuncios_da_meta();
select throws_ok(format($$select public.anuncio_da_meta_confirmar(%L, array['9990294001'], true)$$, pg_temp.c(1)), '22023', null,
  'quem já chegou com o código é recusado');
select pg_temp.fim();
select is((pg_temp.talvez('confirmado', 5) ->> 'veio')::boolean, true, 'a resposta fica');
select is((select count(*)::int from t294, jsonb_array_elements(r -> 'talvez') t
            where chave = 'confirmado' and t ->> 'conversation_id' = pg_temp.c(5)::text), 1, 'uma linha só, mesmo com dois públicos');
select is(pg_temp.talvez('desfeito', 5) -> 'veio', 'null'::jsonb, 'desfazer volta para a dúvida');
select pg_temp.como('a0000000-0000-4000-8000-000000029403', 'embaixador');
select throws_ok(format($$select public.anuncio_da_meta_confirmar(%L, array['9990294001'], true)$$, pg_temp.c(5)), '42501', null,
  'embaixador não confirma');
select pg_temp.fim();
select is(has_table_privilege('authenticated', 'public.anuncio_da_meta_sem_codigo', 'insert'), false, 'ninguém escreve direto na tabela');

-- =====================================================================
-- 3. Escolher na lista
-- =====================================================================
select pg_temp.chega(7, 'Olá', '1 day', '9990294003', 'Teste 294 Sala');
select pg_temp.como('a0000000-0000-4000-8000-000000029401', 'gestor');
select is(public.anuncios_da_meta_escolher(array['9990294001'], array['9990294001','9990294002']), 1, 'só conta o que mudou');
select pg_temp.fim();
select is((select string_agg(anuncio_id || '=' || coalesce(coalesce(na_aba, da_imova)::text, 'nulo'), ' ' order by anuncio_id)
             from public.anuncios_da_meta where anuncio_id like '9990294%'),
  '9990294001=true 9990294002=false 9990294003=nulo', 'marcado fica, desmarcado sai, o que não estava na lista não é tocado');
select pg_temp.como('a0000000-0000-4000-8000-000000029402', 'sdr');
select throws_ok($$select public.anuncios_da_meta_escolher(array['9990294003'], array['9990294003'])$$, '42501', null, 'o SDR não escolhe');
select pg_temp.fim();
select pg_temp.como('a0000000-0000-4000-8000-000000029401', 'gestor');
select public.anuncios_da_meta_escolher(array['9990294001','9990294002'], array['9990294001','9990294002']);
select pg_temp.fim();

-- =====================================================================
-- 4. Parado
-- =====================================================================
select is(pg_temp.parados(), 'Teste 294', 'dois públicos, a última pessoa há 3 dias: a campanha parou');
select is(pg_temp.parados(now() - interval '1 day 12 hours'), 'nenhum', 'com menos de 2 dias, não');
select is(app.anuncios_da_meta_parados_avisar() > 0, true, 'avisa a gestão');
select is(app.anuncios_da_meta_parados_avisar(), 0, 'uma vez só por parada');
select is((select count(*)::int from app.push_fila f where f.tipo = 'anuncio_parado'
            and f.pessoa_id = 'a0000000-0000-4000-8000-000000029402'), 0, 'o SDR não recebe');
select pg_temp.como('a0000000-0000-4000-8000-000000029402', 'sdr');
select public.anuncios_da_meta_ja_vi(array['9990294001','9990294002'], true);
select pg_temp.fim();
select is(pg_temp.parados(), 'nenhum', '"Já vi" silencia');
select pg_temp.chega(8, 'Oi, quero saber do lote', '2 days 12 hours', '9990294001');
select is(pg_temp.parados(), 'Teste 294', 'chegou gente depois e parou de novo: volta a avisar');
select pg_temp.chega(9, 'Oi, quero visitar o lote', '1 hour', '9990294001');
select is(pg_temp.parados(), 'nenhum', 'com gente chegando, nada');
select is(pg_temp.parados(now() + interval '30 hours'), 'nenhum', 'o outro público, há menos de 5 dias, espera');
select is(pg_temp.parados(now() + interval '46 hours' + interval '30 minutes'), 'nenhum', 'e a campanha ainda está no prazo');
update public.anuncio_da_meta_pessoas set primeira_em = now() - interval '6 days' where anuncio_id = '9990294002';
update public.anuncios_da_meta set parada_vista_ate = null where anuncio_id = '9990294002';
select is(pg_temp.parados(), 'Teste 294 · Pipa', 'um público só parado há 5 dias, com a campanha viva');
update public.anuncios_da_meta set na_meta = 'pausado' where anuncio_id = '9990294002';
select is(pg_temp.parados(), 'nenhum', 'pausado na Meta de propósito não é parada');

-- =====================================================================
-- 5. A conta da Meta
-- =====================================================================
update public.app_settings set value = value || '{"conta_id": null}' where key = 'meta.anuncios';
select pg_temp.como('a0000000-0000-4000-8000-000000029401', 'gestor');
select is(public.anuncios_da_meta_conferir() ->> 'situacao', 'sem_chave', 'sem a chave, a tela sabe e nada sai');
select pg_temp.fim();

insert into app.meta_anuncios_leituras (pedido_id) values (-294001), (-294002);
insert into net._http_response (id, status_code, content) values
  (-294001, 200, jsonb_build_object('data', jsonb_build_array(
     jsonb_build_object('id', '9990294001', 'name', 'Outro nome', 'effective_status', 'ACTIVE',
       'campaign', jsonb_build_object('name', 'Campanha de lotes'), 'adset', jsonb_build_object('name', 'Natal 25-55',
         'targeting', '{"geo_locations":{"cities":[{"name":"Natal (RN)","radius":17,"distance_unit":"kilometer"}]}}'::jsonb)),
     jsonb_build_object('id', '9990294009', 'effective_status', 'PAUSED',
       'campaign', jsonb_build_object('name', 'Teste 294 Casa'), 'creative', '{"title":"Casa nova","image_url":"https://exemplo.com/f.jpg"}'::jsonb),
     jsonb_build_object('id', '9990294010', 'effective_status', 'DELETED')))::text),
  (-294002, 400, '{"error":{"code":190,"message":"x"}}');
select app.meta_anuncios_receber(id) from app.meta_anuncios_leituras where pedido_id in (-294001, -294002);
select is((select situacao || ' ' || lidos || ' ' || novos from app.meta_anuncios_leituras where pedido_id = -294001), 'feita 2 1',
  'leu dois, um era novo, o apagado ficou de fora');
select is((select nome || ' | ' || campanha || ' | ' || regiao || ' | ' || na_meta from public.anuncios_da_meta where anuncio_id = '9990294001'),
  'Teste 294 · público de Natal | Campanha de lotes | Natal (RN) + 17 km | ativo', 'o nome da equipe fica; campanha, público e situação vêm da Meta');
select is((select titulo || ' | ' || na_meta || ' | ' || foto_url || ' | ' || coalesce(na_aba::text, 'para decidir')
             from public.anuncios_da_meta where anuncio_id = '9990294009'),
  'Casa nova | pausado | https://exemplo.com/f.jpg | para decidir', 'o anúncio novo entra para alguém escolher');
select is((select erro from app.meta_anuncios_leituras where pedido_id = -294002), 'A chave da Meta venceu ou foi trocada.', 'chave vencida vira frase');
select is(has_function_privilege('authenticated', 'app.meta_anuncios_guardar(jsonb)', 'execute'), false, 'ninguém guarda anúncio por fora');

select * from finish();
rollback;
