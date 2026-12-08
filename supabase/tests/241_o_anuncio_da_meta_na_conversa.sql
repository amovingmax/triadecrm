-- =====================================================================
-- pgTAP — O anúncio da Meta na conversa (migração 20261208170000)
--
-- Em 08/12/2026 a IA perguntou ao escaber "de qual lugar são os lotes",
-- embora ele tivesse chegado pelo anúncio de Pipa, e disse ao Janio que não
-- conseguia abrir o link do vídeo. Este arquivo prova, pelo caminho da
-- produção (`public.wa_entrada_registrar`):
--
--   1. o clique guarda o vídeo e as boas-vindas do anúncio;
--   2. só admin e gestor dão nome e imóvel ao anúncio, e só imóvel do CRM;
--      dar nome marca o anúncio como da Imova;
--   3. a conversa ganha a etiqueta "Anúncio Meta · Pipa · Natal", e a lista de
--      Conversas só a entrega a quem enxerga a conversa;
--   4. a IA lê, no começo da mensagem, de qual anúncio e de qual imóvel ela é;
--   5. o link do vídeo (fb.me) gravado pelo worker liga a conversa ao anúncio:
--      "Vídeo do anúncio · Pipa", na tela e na nota da IA;
--   6. o link é conferido (o da mensagem, destino só do Facebook);
--   7. anúncio marcado como de fora não vira etiqueta nem nota;
--   8. as funções do worker são só do service_role;
--   9. admin e gestor põem o anúncio na tela pelo código, antes da 1ª pessoa,
--      e tiram o código digitado errado.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 241 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(50);

insert into public.allowed_users (email, role, note) values
  ('h241.g@teste.local', 'gestor', 'pgTAP 241'),
  ('h241.s@teste.local', 'sdr', 'pgTAP 241'),
  ('h241.e@teste.local', 'embaixador', 'pgTAP 241');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024101'::uuid, 'h241.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000024102'::uuid, 'h241.s@teste.local', '{"full_name":"Sara SDR"}'),
  ('a0000000-0000-4000-8000-000000024103'::uuid, 'h241.e@teste.local', '{"full_name":"Emi Embaixadora"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

insert into public.anuncios (codigo, titulo) values
  ('TE9240', 'Terreno de 1.338 m² em Pipa'),
  ('TE9241', '3 terrenos de 2.000 m² em Pipa');

create temp table t240(chave text primary key, r jsonb);
grant all on t240 to authenticated, service_role;

-- Quem age: o papel vai no token, como na tela.
create function pg_temp.como(p_user uuid, p_papel text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.fim() returns void
language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.anuncio(p_id text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('conteudo', jsonb_build_object('anuncio', jsonb_build_object(
    'id', p_id, 'titulo', 'Um cantinho da Mata da Pipa', 'corpo', 'Restam 4 lotes na Rua do Cordeiro',
    'url', 'https://fb.me/8NAqPHP6X', 'tipo', 'ad', 'clique', 'CLQ-' || p_id,
    'video', 'https://www.facebook.com/story.php?story_fbid=9183513057441082&id=61594707957197',
    'boas_vindas', 'Olá! Quer saber mais dos terrenos da Rua do Cordeiro?')))
$$;

-- A mensagem que chega, como o worker do wa-webhook grava.
create function pg_temp.chega(p_wamid text, p_tel text, p_nome text, p_corpo text, p_extra jsonb)
returns void language plpgsql as $$
begin
  execute 'set local role service_role';
  perform public.wa_entrada_registrar(p_wamid, '+5584999924000', p_tel, 'text', p_corpo,
                                      null, null, now(), null, p_nome, p_extra);
  execute 'reset role';
end $$;

create function pg_temp.conversa(p_tel text) returns uuid
language sql stable as $$
  select c.id from public.conversations c where c.peer_phone_e164 = p_tel
$$;

-- A 1ª mensagem que a IA lê na conversa.
create function pg_temp.texto_da_ia(p_tel text) returns text
language sql stable as $$
  select public.ia_entrada_do_atendente(pg_temp.conversa(p_tel)) -> 'mensagens' -> 0 ->> 'texto'
$$;

-- =====================================================================
-- 1. O clique guarda o vídeo e as boas-vindas
-- =====================================================================
select pg_temp.chega('wamid.P240.1', '+5583999924001', 'Escaber', 'Qual o valor dos lotes?',
                     pg_temp.anuncio('9990240001'));

select is((select video || ' · ' || boas_vindas from public.anuncios_da_meta where anuncio_id = '9990240001'),
  '9183513057441082 · Olá! Quer saber mais dos terrenos da Rua do Cordeiro?',
  'o anúncio guarda o id do vídeo e as boas-vindas que vieram no clique');
select is(app.meta_video_do_link('https://www.facebook.com/reel/1183513057441082/'), '1183513057441082',
  'o id do vídeo sai do link do reel');
select is(app.meta_video_do_link('https://exemplo.com/reel/1183513057441082'), null,
  'link de fora do Facebook não tem vídeo');
select is(app.link_da_meta_no_texto(E'Link:\nhttps://fb.me/a44mvc9lK.\n\nOlá!'), 'https://fb.me/a44mvc9lK',
  'o link do Facebook sai do texto, sem o ponto colado');

-- Antes do nome: a etiqueta usa o título, e a IA lê o texto do anúncio como pista.
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924001')) ->> 'rotulo',
  'Anúncio Meta · Um cantinho da Mata da Pipa', 'sem nome, a etiqueta é o título do anúncio');
select ok(pg_temp.texto_da_ia('+5583999924001') like
  '[o cliente chegou tocando no anúncio da Meta "Um cantinho da Mata da Pipa"; o texto do anúncio: "Restam 4 lotes na Rua do Cordeiro". Antes de escrever, ele viu a mensagem de boas-vindas do anúncio: "Olá! Quer saber mais dos terrenos da Rua do Cordeiro?"] Qual o valor dos lotes?',
  'sem imóvel dado, a IA lê o título, o texto do anúncio e as boas-vindas antes da pergunta');

-- =====================================================================
-- 2. Nome e imóvel: só admin e gestor, só imóvel do CRM
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000024102', 'sdr');
select throws_ok($$ select public.anuncio_da_meta_nomear('9990240001', 'Pipa · Natal', array['TE9240']) $$,
  '42501', null, 'o SDR não dá nome ao anúncio');
select pg_temp.fim();

select pg_temp.como('a0000000-0000-4000-8000-000000024101', 'gestor');
select throws_ok($$ select public.anuncio_da_meta_nomear('9990240001', 'Pipa · Natal', array['XX0000']) $$,
  '22023', 'Imóvel que não está no CRM: XX0000', 'imóvel que não está no CRM é recusado');
select throws_ok($$ select public.anuncio_da_meta_nomear('9990249999', 'Pipa', array['TE9240']) $$,
  '22023', 'Anúncio não encontrado', 'anúncio que não existe é recusado');
select lives_ok($$ select public.anuncio_da_meta_nomear('9990240001', '  Pipa ·   Natal ', array['TE9241', 'TE9240', 'TE9240']) $$,
  'o gestor dá nome e imóveis');
select pg_temp.fim();

select is((select nome || ' | ' || array_to_string(imoveis, ',') || ' | ' || da_imova::text
             from public.anuncios_da_meta where anuncio_id = '9990240001'),
  'Pipa · Natal | TE9240,TE9241 | true',
  'o nome fica limpo, os imóveis sem repetir, e o anúncio passa a ser da Imova');

-- =====================================================================
-- 3. A etiqueta da conversa
-- =====================================================================
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924001')) ->> 'rotulo',
  'Anúncio Meta · Pipa · Natal', 'a conversa ganha a etiqueta com o nome do anúncio');

select pg_temp.como('a0000000-0000-4000-8000-000000024102', 'sdr');
insert into t240 select 'sdr', public.anuncios_da_meta_nas_conversas();
select pg_temp.fim();
select is((select e ->> 'rotulo' from t240, jsonb_array_elements(r) e
            where chave = 'sdr' and (e ->> 'conversation_id')::uuid = pg_temp.conversa('+5583999924001')),
  'Anúncio Meta · Pipa · Natal', 'a lista de Conversas recebe a etiqueta');

select pg_temp.como('a0000000-0000-4000-8000-000000024103', 'embaixador');
insert into t240 select 'emb', public.anuncios_da_meta_nas_conversas();
select pg_temp.fim();
select is((select count(*)::int from t240, jsonb_array_elements(r) e
            where chave = 'emb' and (e ->> 'conversation_id')::uuid = pg_temp.conversa('+5583999924001')), 0,
  'quem não enxerga a conversa não recebe a etiqueta dela');

-- =====================================================================
-- 4. A IA lê de qual anúncio e de qual imóvel
-- =====================================================================
select is(pg_temp.texto_da_ia('+5583999924001'),
  '[o cliente chegou tocando no anúncio da Meta "Pipa · Natal" (título "Um cantinho da Mata da Pipa"), que é dos imóveis TE9240 e TE9241. Antes de escrever, ele viu a mensagem de boas-vindas do anúncio: "Olá! Quer saber mais dos terrenos da Rua do Cordeiro?"] Qual o valor dos lotes?',
  'a mensagem que veio pelo anúncio começa com a nota do anúncio e dos imóveis');
select is(public.ia_entrada_do_atendente(pg_temp.conversa('+5583999924001')) -> 'veio_do_anuncio' ->> 'como', 'anuncio',
  'a entrada da IA registra de onde a conversa veio');
select pg_temp.chega('wamid.P240.2', '+5583999924001', 'Escaber', 'Tem foto?', null);
select ok(exists (select 1 from jsonb_array_elements(public.ia_entrada_do_atendente(pg_temp.conversa('+5583999924001')) -> 'mensagens') x
                   where x ->> 'texto' = 'Tem foto?'),
  'a mensagem seguinte, sem anúncio, vai como veio');

-- =====================================================================
-- 5. O link do vídeo liga a conversa ao anúncio
-- =====================================================================
select pg_temp.chega('wamid.P240.3', '+5583999924002', 'Janio',
                     E'Link:\nhttps://fb.me/a44mvc9lK\n\nOlá! Posso ter mais informações sobre isso?', null);
set local role service_role;
insert into t240 select 'pendentes', public.ia_links_da_meta_pendentes(pg_temp.conversa('+5583999924002'));
reset role;
select is((select r -> 0 ->> 'link' from t240 where chave = 'pendentes'), 'https://fb.me/a44mvc9lK',
  'o worker recebe o link do Facebook ainda não lido');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924002')), null,
  'antes de o link ser lido, a conversa não tem anúncio');

set local role service_role;
insert into t240 select 'gravou', public.ia_link_da_meta_registrar(
  (select m.id from public.messages m where m.wa_message_id = 'wamid.P240.3'),
  'https://fb.me/a44mvc9lK', 'https://www.facebook.com/reel/9183513057441082/');
insert into t240 select 'depois', public.ia_links_da_meta_pendentes(pg_temp.conversa('+5583999924002'));
reset role;
select is((select r ->> 'video' || ' · ' || (r ->> 'do_anuncio') from t240 where chave = 'gravou'),
  '9183513057441082 · true', 'o destino do link dá o vídeo, e o vídeo é de um anúncio da Imova');
select is((select jsonb_array_length(r) from t240 where chave = 'depois'), 0,
  'link lido não volta para o worker');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924002')) ->> 'rotulo',
  'Vídeo do anúncio · Pipa',
  'pelo vídeo, a etiqueta é a 1ª parte do nome: de qual público (Natal) a pessoa veio não se sabe');

-- Os outros anúncios com o mesmo vídeo (o de João Pessoa): fica a parte comum do nome.
insert into public.anuncios_da_meta (anuncio_id, da_imova, titulo, video, imoveis, nome)
values ('9990240002', true, 'Um cantinho da Mata da Pipa', '9183513057441082', array['TE9240'], 'Pipa · João Pessoa');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924002')) ->> 'rotulo',
  'Vídeo do anúncio · Pipa', 'o mesmo vídeo em dois anúncios: a etiqueta é a parte comum dos nomes');
select is(pg_temp.texto_da_ia('+5583999924002'),
  E'[o link desta mensagem é o vídeo do anúncio da Meta "Pipa" (título "Um cantinho da Mata da Pipa"), que é dos imóveis TE9240 e TE9241] Link:\nhttps://fb.me/a44mvc9lK\n\nOlá! Posso ter mais informações sobre isso?',
  'a IA lê que o link é o vídeo do anúncio e de quais imóveis');

-- A tela: o anúncio com nome e imóveis, e o bloco de quem veio pelo vídeo.
select pg_temp.como('a0000000-0000-4000-8000-000000024101', 'gestor');
insert into t240 select 'tela', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();
select is((select a ->> 'nome' || ' · ' || (a -> 'imoveis' -> 0 ->> 'codigo') || ' · ' || (a -> 'imoveis' -> 0 ->> 'titulo')
             from t240, jsonb_array_elements(r -> 'anuncios') a
            where chave = 'tela' and a ->> 'id' = '9990240001'),
  'Pipa · Natal · TE9240 · Terreno de 1.338 m² em Pipa', 'a tela mostra o nome e os imóveis do anúncio');
select is((select v ->> 'nome' || ' · ' || (v -> 'pessoas' -> 0 ->> 'nome') || ' · ' || (v -> 'pessoas' -> 0 ->> 'telefone')
             from t240, jsonb_array_elements(r -> 'pelo_video') v
            where chave = 'tela' and v ->> 'video' = '9183513057441082'),
  'Pipa · Janio · +5583999924002', 'quem veio pelo vídeo aparece no bloco do vídeo, com nome e número');
select ok((select jsonb_array_length(r -> 'imoveis_do_crm') >= 2 from t240 where chave = 'tela'),
  'o gestor recebe a lista de imóveis para escolher');
select pg_temp.como('a0000000-0000-4000-8000-000000024102', 'sdr');
insert into t240 select 'tela_sdr', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();
select is((select jsonb_array_length(r -> 'imoveis_do_crm') from t240 where chave = 'tela_sdr'), 0,
  'o SDR vê a tela, sem a lista de escolher');

-- =====================================================================
-- 6. O link é conferido
-- =====================================================================
select pg_temp.chega('wamid.P240.4', '+5583999924003', 'Outro',
                     'Vi isso: https://www.facebook.com/share/v/abc', null);
set local role service_role;
insert into t240 select 'outro_link', public.ia_link_da_meta_registrar(
  (select m.id from public.messages m where m.wa_message_id = 'wamid.P240.4'),
  'https://fb.me/outro', 'https://www.facebook.com/reel/9183513057441082/');
insert into t240 select 'fora', public.ia_link_da_meta_registrar(
  (select m.id from public.messages m where m.wa_message_id = 'wamid.P240.4'),
  'https://www.facebook.com/share/v/abc', 'https://site-qualquer.com/reel/9183513057441082/');
reset role;
select is((select r ->> 'motivo' from t240 where chave = 'outro_link'), 'link_diferente',
  'o link gravado tem de ser o da mensagem');
select is((select coalesce(l.destino, 'nulo') || ' · ' || coalesce(l.video, 'nulo')
             from public.anuncio_da_meta_links l join public.messages m on m.id = l.message_id
            where m.wa_message_id = 'wamid.P240.4'),
  'nulo · nulo', 'destino fora do Facebook não é guardado, e não vira vídeo');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924003')), null,
  'link que não leva a vídeo de anúncio não dá etiqueta');

-- =====================================================================
-- 7. Anúncio de fora: nem etiqueta nem nota
-- =====================================================================
select pg_temp.chega('wamid.P240.5', '+5583999924004', 'Beats', 'Oi',
                     jsonb_build_object('conteudo', jsonb_build_object('anuncio', jsonb_build_object(
                       'id', '9990240009', 'titulo', 'Beats Pink Lemonade', 'tipo', 'ad'))));
select pg_temp.como('a0000000-0000-4000-8000-000000024101', 'gestor');
select public.anuncio_da_meta_marcar('9990240009', false);
select pg_temp.fim();
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924004')), null,
  'anúncio marcado como de fora não vira etiqueta');
select is(pg_temp.texto_da_ia('+5583999924004'), 'Oi', 'nem nota para a IA');

-- =====================================================================
-- 8. Quem chama o quê
-- =====================================================================
select ok(not has_function_privilege('authenticated', 'public.ia_links_da_meta_pendentes(uuid)', 'execute'),
  'a tela não pede os links pendentes');
select ok(not has_function_privilege('authenticated', 'public.ia_link_da_meta_registrar(uuid, text, text)', 'execute'),
  'a tela não grava destino de link');
select ok(has_function_privilege('service_role', 'public.ia_link_da_meta_registrar(uuid, text, text)', 'execute'),
  'o worker grava o destino do link');
select ok(not has_function_privilege('anon', 'public.anuncios_da_meta_nas_conversas()', 'execute'),
  'sem login, nada de etiqueta');
select ok(not has_function_privilege('authenticated', 'app.ia_nota_do_anuncio_da_meta(uuid)', 'execute'),
  'a nota da IA não é chamada de fora');

-- =====================================================================
-- 9. Pôr o anúncio na tela pelo código, antes da 1ª pessoa
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000024102', 'sdr');
select throws_ok($q$ select public.anuncio_da_meta_adicionar('9990240777', 'Pipa · público de João Pessoa', '{}') $q$,
  '42501', null, 'o SDR não adiciona anúncio');
select pg_temp.fim();

select pg_temp.como('a0000000-0000-4000-8000-000000024101', 'gestor');
select throws_ok($q$ select public.anuncio_da_meta_adicionar('ID 9990-240777', 'Pipa', '{}') $q$,
  '22023', null, 'código com letra ou traço é recusado: é o "ID do anúncio", só números');
select throws_ok($q$ select public.anuncio_da_meta_adicionar('9990240777', '  ', '{}') $q$,
  '22023', null, 'sem nome não entra: o nome é a região');
select throws_ok($q$ select public.anuncio_da_meta_adicionar('9990240777', 'Pipa · público de João Pessoa', '{XX0000}') $q$,
  '22023', null, 'imóvel fora do CRM é recusado');
insert into t240 select 'adicionou',
  public.anuncio_da_meta_adicionar(' 9990 240777 ', 'Pipa · público de João Pessoa', '{TE9241}');
insert into t240 select 'tela_com_o_novo', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();

select is((select (r ->> 'id') || ' · ' || (r ->> 'ja_existia') from t240 where chave = 'adicionou'),
  '9990240777 · false', 'o gestor põe o anúncio pelo código (os espaços saem)');
select is((select a ->> 'nome' || ' · ' || (a ->> 'da_imova') || ' · ' || jsonb_array_length(a -> 'pessoas')
             || ' · ' || (a -> 'imoveis' -> 0 ->> 'codigo')
             from t240, jsonb_array_elements(r -> 'anuncios') a
            where chave = 'tela_com_o_novo' and a ->> 'id' = '9990240777'),
  'Pipa · público de João Pessoa · true · 0 · TE9241',
  'o anúncio aparece na tela antes da 1ª pessoa, da Imova, com o nome e o imóvel');
select ok((select (r -> 'kpis' ->> 'anuncios')::int
                  = (select count(*) from jsonb_array_elements(r -> 'anuncios') a
                      where jsonb_array_length(a -> 'pessoas') > 0)
             from t240 where chave = 'tela_com_o_novo'),
  '"anúncios que trouxeram gente" não conta o que ainda não trouxe');

-- A 1ª pessoa chega por ele: o título se completa, o nome e o imóvel ficam.
select pg_temp.chega('wamid.P240.9', '+5583999924009', 'Joana', 'Tem lote ainda?', pg_temp.anuncio('9990240777'));
select is((select coalesce(nome, '-') || ' · ' || coalesce(titulo, '-') || ' · ' || array_to_string(imoveis, ',')
                  || ' · ' || da_imova::text
             from public.anuncios_da_meta where anuncio_id = '9990240777'),
  'Pipa · público de João Pessoa · Um cantinho da Mata da Pipa · TE9241 · true',
  'quando a 1ª pessoa chega, o título vem da Meta e o nome e o imóvel dados à mão ficam');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924009')) ->> 'rotulo',
  'Anúncio Meta · Pipa · público de João Pessoa', 'e a conversa dela ganha a etiqueta com a região');

-- Tirar da tela: só o que ninguém usou.
select pg_temp.como('a0000000-0000-4000-8000-000000024101', 'gestor');
select throws_ok($q$ select public.anuncio_da_meta_tirar('9990240777') $q$,
  '22023', null, 'anúncio por onde já chegou gente não sai da tela');
insert into t240 select 'errado', public.anuncio_da_meta_adicionar('99902407770', 'Natal digitado errado', '{}');
select lives_ok($q$ select public.anuncio_da_meta_tirar('99902407770') $q$,
  'o código digitado errado sai da tela');
select pg_temp.fim();
select is((select count(*)::int from public.anuncios_da_meta where anuncio_id = '99902407770'), 0,
  'e não sobra nada dele');

select * from finish();
rollback;
