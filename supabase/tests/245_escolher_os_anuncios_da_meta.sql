-- =====================================================================
-- pgTAP — Escolher os anúncios que aparecem na aba Anúncios da Meta
-- (migração 20261208220000, proposta D de 08/12/2026)
--
-- Prova:
--   1. `anuncios_da_meta` guarda o que a leitura da conta da Meta vai trazer
--      (campanha, conjunto, região, situação, quando foi lido), e recusa uma
--      situação que não existe;
--   2. desligar a chave "Nesta aba" de um anúncio sem ninguém não o tira da
--      tela: ele vai para "Fora desta aba" e pode voltar;
--   3. a chave só mexe na aba: a marca "é da Imova" e a etiqueta da conversa
--      continuam como estavam;
--   4. o Desfazer de "Para decidir" (nulo) devolve o anúncio para lá; código
--      que não existe é recusado; o SDR não escolhe;
--   5. sem escolha pela aba, vale a marca "é da Imova" (o anúncio marcado como
--      de fora nos Relatórios começa fora da aba);
--   6. a tela conta "nesta aba", "pessoas" e "para decidir" (desativado e
--      rascunho da Meta não pedem decisão) e devolve os campos novos.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 245 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(21);

insert into public.allowed_users (email, role, note) values
  ('h245.g@teste.local', 'gestor', 'pgTAP 245'),
  ('h245.s@teste.local', 'sdr', 'pgTAP 245');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024501'::uuid, 'h245.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000024502'::uuid, 'h245.s@teste.local', '{"full_name":"Sara SDR"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

insert into public.anuncios (codigo, titulo) values ('TE9245', 'Terreno de 1.338 m² em Pipa');

create temp table t245(chave text primary key, r jsonb);
grant all on t245 to authenticated, service_role;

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

create function pg_temp.chega(p_wamid text, p_tel text, p_nome text, p_anuncio text) returns void
language plpgsql as $$
begin
  execute 'set local role service_role';
  perform public.wa_entrada_registrar(p_wamid, '+5584999924500', p_tel, 'text', 'Qual o valor?',
    null, null, now(), null, p_nome,
    jsonb_build_object('conteudo', jsonb_build_object('anuncio', jsonb_build_object(
      'id', p_anuncio, 'titulo', 'Título ' || p_anuncio, 'corpo', 'Restam 4 lotes',
      'url', 'https://fb.me/x', 'tipo', 'ad', 'clique', 'CLQ-' || p_anuncio))));
  execute 'reset role';
end $$;

create function pg_temp.conversa(p_tel text) returns uuid
language sql stable as $$
  select c.id from public.conversations c where c.peer_phone_e164 = p_tel
$$;

create function pg_temp.anuncio(p_chave text, p_id text) returns jsonb
language sql stable as $$
  select a from t245, jsonb_array_elements(r -> 'anuncios') a where chave = p_chave and a ->> 'id' = p_id
$$;

-- Natal: no CRM, com uma pessoa. Pipa: no CRM, sem ninguém. Sala: alguém chegou, ninguém
-- decidiu. Casa: a leitura da Meta trouxe, ninguém chegou. Velho: desativado na Meta.
select pg_temp.chega('wamid.P245.1', '+5583999924501', 'Escaber', '9990245001');
select pg_temp.chega('wamid.P245.2', '+5584999924502', 'Carla', '9990245003');
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
select public.anuncio_da_meta_nomear('9990245001', 'Terreno Pipa · público de Natal', array['TE9245']);
select public.anuncio_da_meta_adicionar('9990245002', 'Terreno Pipa · público de Pipa', array['TE9245']);
select pg_temp.fim();
insert into public.anuncios_da_meta (anuncio_id, da_imova, marcado_em, campanha, conjunto, regiao, na_meta, lido_da_meta_em) values
  ('9990245004', null, null, 'Casa · IM9245', 'CASA | Natal', 'Natal (RN)', 'ativo', now()),
  ('9990245005', null, null, 'Instagram Post', 'Instagram Post', null, 'desativado', now());
update public.anuncios_da_meta
   set campanha = 'Terreno PIPA', conjunto = 'PIPA | WhatsApp | 25-55 | RN-PB — Cópia',
       regiao = 'Natal (RN)', na_meta = 'ativo', lido_da_meta_em = now()
 where anuncio_id = '9990245001';

-- =====================================================================
-- 1. O que a leitura da Meta vai preencher
-- =====================================================================
select has_column('public', 'anuncios_da_meta', 'campanha', 'o anúncio guarda a campanha');
select has_column('public', 'anuncios_da_meta', 'lido_da_meta_em', 'e quando a conta da Meta foi lida');
select throws_ok(
  $$update public.anuncios_da_meta set na_meta = 'apagado' where anuncio_id = '9990245004'$$,
  '23514', null, 'a situação na Meta é só ativo, pausado, desativado ou rascunho');

-- =====================================================================
-- 2. A chave "Nesta aba" desligada num anúncio sem ninguém
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
select public.anuncio_da_meta_na_aba('9990245002', false);
insert into t245 select 'depois_da_chave', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();
select is((pg_temp.anuncio('depois_da_chave', '9990245002') ->> 'na_aba')::boolean, false,
  'o anúncio de Pipa, sem ninguém, continua na tela, fora da aba');
select ok(pg_temp.anuncio('depois_da_chave', '9990245002') ->> 'na_aba_em' is not null,
  'com a data em que saiu da aba');
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
select public.anuncio_da_meta_na_aba('9990245002', true);
select pg_temp.fim();
select is((select na_aba from public.anuncios_da_meta where anuncio_id = '9990245002'), true,
  '"Voltar para a aba" traz de volta');

-- =====================================================================
-- 3. A chave só mexe na aba
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
select public.anuncio_da_meta_na_aba('9990245001', false);
select public.anuncio_da_meta_na_aba('9990245003', false);
select pg_temp.fim();
select is((select da_imova from public.anuncios_da_meta where anuncio_id = '9990245001'), true,
  'tirar da aba não muda a marca "é da Imova"');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5583999924501')) ->> 'rotulo',
  'Anúncio Meta · Terreno Pipa · público de Natal', 'a conversa de quem veio pelo anúncio tirado da aba continua com a etiqueta');
select is(app.anuncio_da_meta_da_conversa(pg_temp.conversa('+5584999924502')) ->> 'rotulo',
  'Anúncio Meta · Título 9990245003', 'também quando ninguém tinha dito se o anúncio é da Imova');

-- =====================================================================
-- 4. O Desfazer de "Para decidir"
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
select public.anuncio_da_meta_na_aba('9990245001', true);
select public.anuncio_da_meta_na_aba('9990245003', null);
select pg_temp.fim();
select is((select coalesce(na_aba::text, 'nulo') || ' · ' || coalesce(na_aba_em::text, 'nulo') || ' · '
                  || coalesce(na_aba_por::text, 'nulo') || ' · ' || coalesce(da_imova::text, 'nulo')
             from public.anuncios_da_meta where anuncio_id = '9990245003'),
  'nulo · nulo · nulo · nulo', 'nulo devolve o anúncio para "Para decidir"');
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
select throws_ok($$select public.anuncio_da_meta_na_aba('9990245999', true)$$, '22023', null,
  'código que não existe é recusado, sem criar linha');
select pg_temp.fim();
select pg_temp.como('a0000000-0000-4000-8000-000000024502', 'sdr');
select throws_ok($$select public.anuncio_da_meta_na_aba('9990245003', true)$$, '42501', null,
  'o SDR não escolhe o que aparece na aba');
select pg_temp.fim();

-- =====================================================================
-- 5. Sem escolha pela aba, vale a marca "é da Imova"
-- =====================================================================
select pg_temp.chega('wamid.P245.3', '+5584999924503', 'Bia', '9990245006');
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
select public.anuncio_da_meta_marcar('9990245006', false);
insert into t245 select 'de_fora', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();
select is((pg_temp.anuncio('de_fora', '9990245006') ->> 'na_aba')::boolean, false,
  'o anúncio marcado como de fora nos Relatórios começa fora da aba');

-- =====================================================================
-- 6. A tela: os números e os campos novos
-- =====================================================================
select pg_temp.como('a0000000-0000-4000-8000-000000024501', 'gestor');
insert into t245 select 'tela', public.relatorio_imova_anuncios_da_meta();
select pg_temp.fim();
select is((select (r -> 'kpis' ->> 'na_aba')::int >= 2 from t245 where chave = 'tela'), true,
  'conta os anúncios nesta aba');
select is((select string_agg(a ->> 'id', ',' order by a ->> 'id')
             from t245, jsonb_array_elements(r -> 'anuncios') a
            where chave = 'tela' and a ->> 'id' like '9990245%' and a ->> 'na_aba' is null),
  '9990245003,9990245004,9990245005', 'a tela traz quem ninguém escolheu: o que trouxe gente e os lidos da Meta');
select is((select count(*)::int from t245, jsonb_array_elements(r -> 'anuncios') a
            where chave = 'tela' and a ->> 'id' like '9990245%' and a ->> 'na_aba' is null
              and coalesce(a ->> 'na_meta', 'ativo') not in ('desativado', 'rascunho')),
  2, 'desses, o desativado não pede decisão');
select ok((select (r -> 'kpis' ->> 'para_decidir')::int >= 2 from t245 where chave = 'tela'),
  'o número "para decidir" conta a Sala e a Casa');
select ok((select (r -> 'kpis' ->> 'pessoas_na_aba')::int >= 1 from t245 where chave = 'tela'),
  'o número de pessoas conta quem veio por anúncio desta aba');
select is((select a ->> 'campanha' || ' · ' || (a ->> 'conjunto') || ' · ' || (a ->> 'regiao') || ' · ' || (a ->> 'na_meta')
             from (select pg_temp.anuncio('tela', '9990245001') a) x),
  'Terreno PIPA · PIPA | WhatsApp | 25-55 | RN-PB — Cópia · Natal (RN) · ativo',
  'o cartão traz a campanha, o conjunto, a região e a situação lidos da Meta');
select ok((select r ->> 'lido_da_meta_em' is not null from t245 where chave = 'tela'),
  'e a tela sabe quando a conta foi lida');
select is((select jsonb_array_length(pg_temp.anuncio('tela', '9990245003') -> 'pessoas')), 1,
  'quem chegou pelo anúncio que ninguém escolheu está nele');

select * from finish();
rollback;
