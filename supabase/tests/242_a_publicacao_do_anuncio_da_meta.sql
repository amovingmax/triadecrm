-- =====================================================================
-- pgTAP — Quem toca na publicação do vídeo do anúncio da Meta
-- (migração 20261208190000)
--
-- Em 08/12/2026, às 12h34, o dono tocou em "Enviar mensagem" na publicação
-- do vídeo de Pipa: a Meta mandou o referral do tipo "post", com o id do vídeo
-- (o mesmo que o anúncio de Natal guarda), e o CRM o tratava como um anúncio
-- novo, sem nome e sem imóvel. Este arquivo prova, pelo caminho da produção
-- (`public.wa_entrada_registrar`):
--
--   1. a publicação com o vídeo de um anúncio da Imova não vira anúncio: vira
--      linha do link, com a etiqueta "Vídeo do anúncio · Terreno Pipa";
--   2. a IA lê que ele tocou na publicação do vídeo e de quais imóveis é;
--   3. a tela põe a pessoa no cartão do vídeo, e não num anúncio;
--   4. publicação de um vídeo que nenhum anúncio da Imova tem continua como
--      antes;
--   5. a publicação que chegou antes do anúncio do vídeo passa para o vídeo
--      quando o anúncio chega;
--   6. a publicação que a equipe já nomeou fica como está;
--   7. na conversa do treino: a etiqueta e a nota valem, a tela não a mostra;
--   8. as funções novas não abrem para quem está logado.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 242 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(29);

insert into public.allowed_users (email, role, note) values
  ('h242.g@teste.local', 'gestor', 'pgTAP 242');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024201'::uuid, 'h242.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

insert into public.anuncios (codigo, titulo) values
  ('TE9242', 'Terreno de 1.338 m² em Pipa'),
  ('TE9243', '3 terrenos de 2.000 m² em Pipa');

create temp table t242(chave text primary key, r jsonb);
grant all on t242 to authenticated, service_role;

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

-- O clique no anúncio pago, com o vídeo dele.
create function pg_temp.anuncio(p_id text, p_video text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('conteudo', jsonb_build_object('anuncio', jsonb_build_object(
    'id', p_id, 'titulo', 'Um cantinho da Mata da Pipa', 'corpo', 'Restam 4 lotes na Rua do Cordeiro',
    'url', 'https://fb.me/8NAqPHP6X', 'tipo', 'ad', 'clique', 'CLQ-' || p_id,
    'video', 'https://www.facebook.com/story.php?story_fbid=' || p_video || '&id=61594707957197',
    'boas_vindas', 'Olá! Quer saber mais dos terrenos da Rua do Cordeiro?')))
$$;
-- O toque na publicação: o id é o do vídeo, sem clique e sem boas-vindas (como
-- chegou às 12h34 de 08/12/2026).
create function pg_temp.publicacao(p_video text, p_titulo text default 'Um cantinho da Mata da Pipa') returns jsonb
language sql immutable as $$
  select jsonb_build_object('conteudo', jsonb_build_object('anuncio', jsonb_build_object(
    'id', p_video, 'titulo', p_titulo, 'corpo', 'Já imaginou morar em Pipa, cercado pela mata?',
    'url', 'https://fb.me/8NAqPHP6X', 'tipo', 'post',
    'video', 'https://www.facebook.com/story.php?story_fbid=' || p_video || '&id=61594707957197')))
$$;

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

create function pg_temp.texto_da_ia(p_tel text) returns text
language sql stable as $$
  select public.ia_entrada_do_atendente(pg_temp.conversa(p_tel)) -> 'mensagens' -> 0 ->> 'texto'
$$;

-- O anúncio de Natal: o 1º clique traz o vídeo, e o gestor dá nome e imóveis.
select pg_temp.chega('wamid.P242.1', '+5583999924201', 'Escaber', 'Qual o valor dos lotes?',
                     pg_temp.anuncio('9990242001', '9183513057442082'));
select pg_temp.como('a0000000-0000-4000-8000-000000024201', 'gestor');
select public.anuncio_da_meta_nomear('9990242001', 'Terreno Pipa · público de Natal', array['TE9242', 'TE9243']);
select pg_temp.fim();

-- =====================================================================
-- 1. A publicação do vídeo do anúncio vira linha do link
-- =====================================================================
select pg_temp.chega('wamid.P242.2', '+5584999924202', 'Bia', 'Olá! Posso ter mais informações sobre isso?',
                     pg_temp.publicacao('9183513057442082'));

select is(app.anuncio_da_meta_video_da_publicacao(pg_temp.publicacao('9183513057442082') -> 'conteudo' -> 'anuncio'),
  '9183513057442082', 'a publicação mostra o vídeo do anúncio de Natal');
select is(app.anuncio_da_meta_video_da_publicacao(pg_temp.anuncio('9990242001', '9183513057442082') -> 'conteudo' -> 'anuncio'),
  null, 'o clique no anúncio pago não é publicação');
select ok(not exists (select 1 from public.anuncios_da_meta where anuncio_id = '9183513057442082'),
  'a publicação não vira um anúncio sem nome');
select ok(not exists (select 1 from public.anuncio_da_meta_pessoas where conversation_id = pg_temp.conversa('+5584999924202')),
  'quem tocou na publicação não entra no cartão de um anúncio');
select is((select l.video || ' · ' || l.link || ' · ' || coalesce(l.destino, '-')
             from public.anuncio_da_meta_links l
             join public.messages m on m.id = l.message_id
            where m.wa_message_id = 'wamid.P242.2'),
  '9183513057442082 · https://fb.me/8NAqPHP6X · https://www.facebook.com/story.php?story_fbid=9183513057442082&id=61594707957197',
  'a mensagem ganha a linha do link, com o vídeo, o link e para onde ele leva');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5584999924202')) ->> 'rotulo',
  'Vídeo do anúncio · Terreno Pipa', 'a etiqueta é a do vídeo do anúncio');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5584999924202')) -> 'imoveis',
  '["TE9242", "TE9243"]'::jsonb, 'a conversa sabe os imóveis do anúncio do vídeo');

-- =====================================================================
-- 2. A IA lê que ele tocou na publicação, e de quais imóveis é
-- =====================================================================
select is(pg_temp.texto_da_ia('+5584999924202'),
  '[o cliente chegou tocando na publicação com o vídeo do anúncio da Meta "Terreno Pipa" (título "Um cantinho da Mata da Pipa"), que é dos imóveis TE9242 e TE9243] Olá! Posso ter mais informações sobre isso?',
  'a IA lê a publicação do vídeo, o nome do anúncio e os imóveis, antes da mensagem');
select is(pg_temp.texto_da_ia('+5583999924201'),
  '[o cliente chegou tocando no anúncio da Meta "Terreno Pipa · público de Natal" (título "Um cantinho da Mata da Pipa"), que é dos imóveis TE9242 e TE9243. Antes de escrever, ele viu a mensagem de boas-vindas do anúncio: "Olá! Quer saber mais dos terrenos da Rua do Cordeiro?"] Qual o valor dos lotes?',
  'o clique no anúncio pago continua com a nota de antes');

-- A mesma pessoa toca na publicação de novo: uma linha por mensagem, a etiqueta não muda.
select pg_temp.chega('wamid.P242.3', '+5584999924202', 'Bia', 'Qual o valor?',
                     pg_temp.publicacao('9183513057442082'));
select is((select count(*)::int from public.anuncio_da_meta_links where conversation_id = pg_temp.conversa('+5584999924202')),
  2, 'cada toque na publicação é uma linha do link');

-- =====================================================================
-- 3. A tela: no cartão do vídeo, não num anúncio
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000024201', 'gestor');
insert into t242 select 'tela', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();
select is((select v ->> 'nome' || ' · ' || jsonb_array_length(v -> 'pessoas') || ' · ' || (v -> 'pessoas' -> 0 ->> 'nome')
             from t242, jsonb_array_elements(r -> 'pelo_video') v
            where chave = 'tela' and v ->> 'video' = '9183513057442082'),
  'Terreno Pipa · 1 · Bia', 'quem tocou na publicação aparece uma vez no cartão do vídeo');
select is((select string_agg(c ->> 'codigo', ' e ' order by c ->> 'codigo')
             from t242, jsonb_array_elements(r -> 'pelo_video') v, jsonb_array_elements(v -> 'imoveis') c
            where chave = 'tela' and v ->> 'video' = '9183513057442082'),
  'TE9242 e TE9243', 'o cartão do vídeo mostra os imóveis do anúncio');
select ok(not exists (select 1 from t242, jsonb_array_elements(r -> 'anuncios') a
                       where chave = 'tela' and a ->> 'id' = '9183513057442082'),
  'a publicação não aparece como anúncio na tela');
select is((select jsonb_array_length(a -> 'pessoas')
             from t242, jsonb_array_elements(r -> 'anuncios') a
            where chave = 'tela' and a ->> 'id' = '9990242001'),
  1, 'o cartão do anúncio de Natal fica só com quem tocou no anúncio pago');

-- =====================================================================
-- 4. A publicação de um vídeo que nenhum anúncio da Imova tem: como antes
-- =====================================================================
select pg_temp.chega('wamid.P242.4', '+5584999924204', 'Caio', 'Oi',
                     pg_temp.publicacao('7183513057442084', 'Outra publicação'));
select is((select tipo || ' · ' || coalesce(nome, '-') from public.anuncios_da_meta where anuncio_id = '7183513057442084'),
  'post · -', 'publicação de outro vídeo continua virando um cartão para a equipe decidir');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5584999924204')) ->> 'rotulo',
  'Anúncio Meta · Outra publicação', 'e a etiqueta continua a do título');
select ok(pg_temp.texto_da_ia('+5584999924204') like
  '[o cliente chegou tocando no anúncio da Meta "Outra publicação"; o texto do anúncio: "Já imaginou morar em Pipa, cercado pela mata?"] Oi',
  'e a IA lê o título e o texto, como antes');

-- =====================================================================
-- 5. A publicação que chegou antes do anúncio do vídeo
-- =====================================================================
select pg_temp.chega('wamid.P242.5', '+5584999924205', 'Davi', 'Tem disponível?',
                     pg_temp.publicacao('6183513057442085'));
select ok(exists (select 1 from public.anuncios_da_meta where anuncio_id = '6183513057442085' and tipo = 'post'),
  'antes do anúncio, a publicação vira um cartão sem nome');
select pg_temp.chega('wamid.P242.6', '+5583999924206', 'Eva', 'Valor?',
                     pg_temp.anuncio('9990242006', '6183513057442085'));
select ok(not exists (select 1 from public.anuncios_da_meta where anuncio_id = '6183513057442085'),
  'quando o anúncio do vídeo chega, o cartão da publicação sai');
select is((select l.video from public.anuncio_da_meta_links l
             join public.messages m on m.id = l.message_id
            where m.wa_message_id = 'wamid.P242.5'),
  '6183513057442085', 'quem tinha tocado na publicação passa para o vídeo');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5584999924205')) ->> 'rotulo',
  'Vídeo do anúncio · Um cantinho da Mata da Pipa', 'com a etiqueta do vídeo (anúncio ainda sem nome: o título)');
select ok(exists (select 1 from public.anuncio_da_meta_pessoas
                   where anuncio_id = '9990242006' and conversation_id = pg_temp.conversa('+5583999924206')),
  'quem tocou no anúncio pago fica no cartão dele');

-- =====================================================================
-- 6. A publicação que a equipe já nomeou fica como está
-- =====================================================================
select pg_temp.chega('wamid.P242.7', '+5584999924207', 'Fábio', 'Oi',
                     pg_temp.publicacao('5183513057442087'));
select pg_temp.como('a0000000-0000-4000-8000-000000024201', 'gestor');
select public.anuncio_da_meta_nomear('5183513057442087', 'Publicação de Pipa', array['TE9242']);
select pg_temp.fim();
select pg_temp.chega('wamid.P242.8', '+5583999924208', 'Gal', 'Valor?',
                     pg_temp.anuncio('9990242008', '5183513057442087'));
select pg_temp.chega('wamid.P242.9', '+5584999924209', 'Hugo', 'Oi',
                     pg_temp.publicacao('5183513057442087'));
select is((select count(*)::int from public.anuncio_da_meta_pessoas where anuncio_id = '5183513057442087'),
  2, 'a publicação nomeada pela equipe continua com o cartão dela, e recebe quem toca nela');
select ok(not exists (select 1 from public.anuncio_da_meta_links l
                       join public.messages m on m.id = l.message_id
                      where m.wa_message_id in ('wamid.P242.7', 'wamid.P242.9')),
  'e ninguém dela vai para o vídeo');

-- =====================================================================
-- 7. A conversa do treino
-- =====================================================================
select pg_temp.chega('wamid.P242.10', '+5584999924210', 'Janio', 'Oi, sou do time', null);
select pg_temp.como('a0000000-0000-4000-8000-000000024201', 'gestor');
select public.ia_atendente_configurar(jsonb_build_object('conversa_de_treino', pg_temp.conversa('+5584999924210')));
select pg_temp.fim();
select pg_temp.chega('wamid.P242.11', '+5584999924210', 'Janio', 'Olá! Posso ter mais informações sobre isso?',
                     pg_temp.publicacao('9183513057442082'));
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5584999924210')) ->> 'rotulo',
  'Vídeo do anúncio · Terreno Pipa', 'na conversa do treino a etiqueta aparece, para a equipe testar');
select ok((select x ->> 'texto' from jsonb_array_elements(public.ia_entrada_do_atendente(pg_temp.conversa('+5584999924210')) -> 'mensagens') x
            where x ->> 'texto' like '%Posso ter mais%') like
  '[o cliente chegou tocando na publicação com o vídeo do anúncio da Meta "Terreno Pipa"%TE9242 e TE9243] Olá!%',
  'e a IA lê a nota da publicação');
select pg_temp.como('a0000000-0000-4000-8000-000000024201', 'gestor');
insert into t242 select 'tela_treino', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();
select ok(not exists (select 1 from t242, jsonb_array_elements(r -> 'pelo_video') v, jsonb_array_elements(v -> 'pessoas') p
                       where chave = 'tela_treino' and p ->> 'conversation_id' = pg_temp.conversa('+5584999924210')::text),
  'mas a conversa do treino não entra na tela');

-- =====================================================================
-- 8. As funções novas são só do banco
-- =====================================================================
select ok(not has_function_privilege('authenticated', 'app.anuncio_da_meta_video_da_publicacao(jsonb)', 'execute'),
  'quem está logado não chama a função do vídeo da publicação');
select ok(not has_function_privilege('authenticated', 'app.anuncio_da_meta_publicacoes_do_video(text)', 'execute'),
  'nem a que passa a publicação para o vídeo');

select * from finish();
rollback;
