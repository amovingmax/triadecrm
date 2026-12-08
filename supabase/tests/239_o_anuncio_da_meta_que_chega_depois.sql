-- =====================================================================
-- pgTAP — O anúncio da Meta que chega na segunda etapa (migração 20261208110000)
--
-- Em 08/12/2026 a 1ª pessoa real do anúncio de Pipa não apareceu na tela
-- "Anúncios da Meta": a mensagem entra pelo `public.wa_entrada_registrar`, que
-- grava o corpo num INSERT e o `conteudo.anuncio` num UPDATE logo depois, e o
-- gatilho só olhava o INSERT. Este arquivo usa o MESMO caminho da produção e
-- prova:
--
--   1. a mensagem que chega com anúncio cadastra o anúncio e a pessoa, com o
--      código do clique, e aparece no bloco da tela com nome e número;
--   2. a Meta mandando a mesma entrega de novo não soma clique;
--   3. a mesma pessoa tocando de novo soma um clique e troca o código;
--      mensagem dela sem anúncio não soma;
--   4. a edição da mensagem pelo contato não soma clique;
--   5. mensagem gravada de uma vez, com o conteúdo pronto, conta uma vez só
--      (os dois gatilhos não somam juntos);
--   6. id de anúncio estranho: a mensagem entra e nada é registrado.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 239 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(16);

insert into public.allowed_users (email, role, note) values
  ('h239.g@teste.local', 'gestor', 'pgTAP 239');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023901'::uuid, 'h239.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

create temp table t239_r(r jsonb);
grant all on t239_r to authenticated;

create function pg_temp.anuncio(p_id text, p_clique text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('conteudo', jsonb_build_object('anuncio', jsonb_strip_nulls(jsonb_build_object(
    'id', p_id, 'titulo', 'Um cantinho da Mata', 'corpo', 'Restam 4 lotes', 'url', 'https://fb.me/' || p_id,
    'tipo', 'ad', 'clique', p_clique))))
$$;

-- A mensagem que chega, como o worker do wa-webhook grava.
create function pg_temp.chega(p_wamid text, p_tel text, p_nome text, p_corpo text, p_extra jsonb)
returns jsonb language plpgsql as $$
declare v jsonb;
begin
  execute 'set local role service_role';
  v := public.wa_entrada_registrar(p_wamid, '+5584999923900', p_tel, 'text', p_corpo,
                                   null, null, now(), null, p_nome, p_extra);
  execute 'reset role';
  return v;
end $$;

create function pg_temp.pessoa(p_anuncio text, p_tel text) returns public.anuncio_da_meta_pessoas
language sql stable as $$
  select p.* from public.anuncio_da_meta_pessoas p
    join public.conversations c on c.id = p.conversation_id
   where p.anuncio_id = p_anuncio and c.peer_phone_e164 = p_tel
$$;

select has_trigger('public', 'messages', 'messages_anuncio_da_meta_completada',
  'o gatilho da segunda etapa existe');

-- =====================================================================
-- 1. Pelo caminho da produção, o anúncio e a pessoa entram
-- =====================================================================
select pg_temp.chega('wamid.P239.1', '+5583999923901', 'Escaber', 'Qual o valor dos lotes?',
                     pg_temp.anuncio('9990239001', 'CLQ-A1'));

select ok((select conteudo ? 'anuncio' from public.messages where wa_message_id = 'wamid.P239.1'),
  'a mensagem guarda o anúncio no conteúdo (como em produção)');
select is((select titulo || ' · ' || link from public.anuncios_da_meta where anuncio_id = '9990239001'),
  'Um cantinho da Mata · https://fb.me/9990239001',
  'o anúncio se cadastra sozinho na primeira pessoa');
select is((select (p).clique || ' · ' || (p).cliques from (select pg_temp.pessoa('9990239001', '+5583999923901') p) s),
  'CLQ-A1 · 1', 'a pessoa fica no anúncio, com o código do clique e um clique');

-- O bloco da tela traz a pessoa com nome e número inteiro.
select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000023901', 'role', 'authenticated',
                    'app_metadata', json_build_object('app_role', 'gestor'))::text, true);
set local role authenticated;
insert into t239_r select public.relatorio_imova_anuncios_da_meta();
reset role;
select set_config('request.jwt.claims', '', true);
select is((select pe ->> 'nome' || ' · ' || (pe ->> 'telefone')
             from t239_r, jsonb_array_elements(r -> 'anuncios') a, jsonb_array_elements(a -> 'pessoas') pe
            where a ->> 'id' = '9990239001'),
  'Escaber · +5583999923901', 'a tela mostra o anúncio com o nome e o número de quem veio');

-- =====================================================================
-- 2. A mesma entrega repetida pela Meta não soma
-- =====================================================================
select pg_temp.chega('wamid.P239.1', '+5583999923901', 'Escaber', 'Qual o valor dos lotes?',
                     pg_temp.anuncio('9990239001', 'CLQ-A1'));
select is((pg_temp.pessoa('9990239001', '+5583999923901')).cliques, 1,
  'a mesma entrega de novo não soma clique');

-- =====================================================================
-- 3. Tocar de novo soma; mensagem sem anúncio não
-- =====================================================================
select pg_temp.chega('wamid.P239.2', '+5583999923901', 'Escaber', 'Tem foto?', null);
select is((pg_temp.pessoa('9990239001', '+5583999923901')).cliques, 1,
  'mensagem sem anúncio não soma clique');
select pg_temp.chega('wamid.P239.3', '+5583999923901', 'Escaber', 'Voltei pelo anúncio',
                     pg_temp.anuncio('9990239001', 'CLQ-A2'));
select is((select (p).clique || ' · ' || (p).cliques from (select pg_temp.pessoa('9990239001', '+5583999923901') p) s),
  'CLQ-A2 · 2', 'quem toca de novo soma um clique e troca o código');

-- =====================================================================
-- 4. A edição pelo contato não soma
-- =====================================================================
set local role service_role;
select public.wa_entrada_evento('edit', 'wamid.P239.3', now(), '{"texto": "Voltei pelo anúncio de Pipa"}'::jsonb);
reset role;
select is((select body from public.messages where wa_message_id = 'wamid.P239.3'),
  'Voltei pelo anúncio de Pipa', 'a edição mudou a mensagem');
select is((pg_temp.pessoa('9990239001', '+5583999923901')).cliques, 2,
  'e não somou clique');

-- Outra pessoa pelo mesmo anúncio entra ao lado.
select pg_temp.chega('wamid.P239.4', '+5584999923902', 'Maria Pipa', 'Oi', pg_temp.anuncio('9990239001', 'CLQ-B1'));
select is((select count(*)::int from public.anuncio_da_meta_pessoas where anuncio_id = '9990239001'), 2,
  'outra pessoa pelo mesmo anúncio entra ao lado');

-- =====================================================================
-- 5. Gravada de uma vez, com o conteúdo pronto: conta uma vez só
-- =====================================================================
insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, status)
values ('whatsapp'::app.channel, '+5584999923900', '+5584999923903', 'Direto', 'aguardando_nos');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, conteudo)
select c.id, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status, 'Oi',
       'system', 'crm', pg_temp.anuncio('9990239002', 'CLQ-C1') -> 'conteudo'
  from public.conversations c where c.peer_phone_e164 = '+5584999923903';
update public.messages m set conteudo = m.conteudo || '{"localizacao": {"lat": 1}}'::jsonb
  from public.conversations c
 where c.id = m.conversation_id and c.peer_phone_e164 = '+5584999923903';
select is((pg_temp.pessoa('9990239002', '+5584999923903')).cliques, 1,
  'gravada de uma vez e depois mexida no conteúdo: um clique só');

-- =====================================================================
-- 6. Id estranho: a mensagem entra, nada é registrado
-- =====================================================================
select pg_temp.chega('wamid.P239.5', '+5584999923904', 'Estranho', 'Oi',
                     pg_temp.anuncio('id com espaço; drop', 'CLQ-D1'));
select ok(exists (select 1 from public.messages where wa_message_id = 'wamid.P239.5'),
  'com id estranho a mensagem entra');
select is((select count(*)::int from public.anuncios_da_meta where anuncio_id = 'id com espaço; drop'), 0,
  'e nenhum anúncio é cadastrado');

-- Sem conteúdo nenhum: nada.
select pg_temp.chega('wamid.P239.6', '+5584999923905', 'Sem anúncio', 'Oi', null);
select is((select count(*)::int from public.anuncio_da_meta_pessoas p
             join public.conversations c on c.id = p.conversation_id
            where c.peer_phone_e164 = '+5584999923905'), 0,
  'quem chega sem anúncio não entra em anúncio nenhum');

select ok(not has_function_privilege('authenticated', 'app.anuncio_da_meta_da_mensagem()', 'execute'),
  'ninguém de fora chama a função do gatilho');

select * from finish();
rollback;
