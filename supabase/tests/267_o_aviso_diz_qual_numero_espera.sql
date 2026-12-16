-- =====================================================================
-- pgTAP — O aviso diz qual número da ficha espera, e abre nele
-- (migração 20261216180000)
--
-- Pedido do dono em 15/12/2026 (ficha "Keliane"): dois números de pessoas
-- diferentes na mesma ficha; o da Beatriz foi respondido e concluído, o da
-- Turismar Natal espera. O aviso dizia "Keliane" e abria a conversa concluída.
-- Este arquivo prova:
--
--   1. a regra da espera não muda: a Turismar espera, a Beatriz não;
--   2. o aviso de espera diz "Turismar Natal, da ficha Keliane…" e leva o número
--      (`&conversa=`) da Turismar;
--   3. ficha de um número só, ou nome do WhatsApp igual ao da ficha: o nome é o
--      da ficha, como antes;
--   4. conversa sem ficha: o nome do WhatsApp e `?cliente=`, como antes.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 267 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(10);

insert into public.allowed_users (email, role, note) values
  ('h265.j@teste.local', 'admin', 'pgTAP 267');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026501'::uuid, 'h265.j@teste.local', '{"full_name":"Janio Teste"}');

create function pg_temp.j() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000026501'::uuid
$$;
create temp table t265(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t265 where chave = p_chave
$$;

create function pg_temp.ficha(p_chave text, p_nome text) returns uuid language plpgsql as $$
declare v_org uuid;
begin
  insert into public.organizations (name, source_id, collector, owner_id)
  values (p_nome, (select id from public.sources where slug = 'planilha'), 'pgtap265', pg_temp.j())
  returning id into v_org;
  insert into t265 values ('ficha:' || p_chave, v_org);
  return v_org;
end $$;
-- Um número (uma conversa) com a última mensagem do cliente há 3 dias.
create function pg_temp.numero(p_chave text, p_org uuid, p_tel text, p_nome text) returns uuid language plpgsql as $$
declare v_conv uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999926500', p_tel, p_nome, p_org, pg_temp.j(),
          'aguardando_nos', now() - interval '3 days')
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Quero saber do terreno', 'system', 'crm', now() - interval '3 days');
  update public.conversations set last_inbound_at = now() - interval '3 days', last_outbound_at = null
   where id = v_conv;
  insert into t265 values (p_chave, v_conv);
  return v_conv;
end $$;
create function pg_temp.esperando(p_chave text) returns boolean language sql stable as $$
  select exists (select 1 from app.esperas_de_resposta(now()) e where e.conversation_id = pg_temp.id(p_chave))
$$;

-- A ficha "Keliane", com a Beatriz (...7411) e a Turismar Natal (...7706).
select pg_temp.numero('beatriz', pg_temp.ficha('keliane', 'Keliane Custodio da Silva'), '+5584988827411', 'Beatriz');
select pg_temp.numero('turismar', pg_temp.id('ficha:keliane'), '+5584988827706', 'Turismar Natal');
-- A equipe responde a Beatriz (8 fotos) e a conversa dela é concluída.
set local session_replication_role = replica;
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, sent_by, created_at, sent_at)
values (pg_temp.id('beatriz'), 'out'::app.msg_direction, 'image'::app.msg_type, 'read'::app.msg_status,
        null, 'human', 'crm', pg_temp.j(), now() - interval '2 days', now() - interval '2 days');
set local session_replication_role = origin;
update public.conversations set arquivada_em = now() - interval '1 day' where id = pg_temp.id('beatriz');

-- 1. A regra da espera não muda.
select ok(pg_temp.esperando('turismar'), 'a Turismar, sem resposta, espera (a regra de 09/12 continua)');
select ok(not pg_temp.esperando('beatriz'), 'a Beatriz, respondida e concluída, não espera');

-- 2. O nome e o endereço do aviso.
select is(app.nome_da_conversa(pg_temp.id('turismar')), 'Turismar Natal, da ficha Keliane Custodio da Silva',
          'o aviso diz quem espera, e de que ficha');
select is(app.caminho_da_conversa(pg_temp.id('turismar')),
          '/conversas?org=' || pg_temp.id('ficha:keliane') || '&conversa=' || pg_temp.id('turismar'),
          'e o toque abre o número dela, não o mais recente');
select is(app.nome_da_conversa(pg_temp.id('beatriz')), 'Beatriz, da ficha Keliane Custodio da Silva',
          'o outro número também se apresenta pelo próprio nome');

-- 3. Ficha de um número só, e nome igual ao da ficha: o nome é o da ficha.
select pg_temp.numero('so', pg_temp.ficha('so', 'Maria Souza'), '+5584988827001', 'Mãe da Ana');
select is(app.nome_da_conversa(pg_temp.id('so')), 'Maria Souza', 'um número só: o nome da ficha, como antes');
select pg_temp.numero('j1', pg_temp.ficha('joao', 'João Lima'), '+5584988827101', 'joao lima');
select pg_temp.numero('j2', pg_temp.id('ficha:joao'), '+5584988827102', 'Corretora Bela');
select is(app.nome_da_conversa(pg_temp.id('j1')), 'João Lima',
          'dois números, mas o nome do WhatsApp é o da ficha (sem acento e maiúscula): o da ficha');
select is(app.nome_da_conversa(pg_temp.id('j2')), 'Corretora Bela, da ficha João Lima',
          'o outro número da mesma ficha, com outro nome, se apresenta');

-- 4. Conversa sem ficha.
insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, status, last_inbound_at)
values ('whatsapp'::app.channel, '+5584999926500', '+5584988827201', 'Sem Ficha', 'aguardando_nos', now());
insert into t265 select 'solta', id from public.conversations where peer_phone_e164 = '+5584988827201';
select is(app.nome_da_conversa(pg_temp.id('solta')), 'Sem Ficha', 'sem ficha: o nome do WhatsApp');
select is(app.caminho_da_conversa(pg_temp.id('solta')), '/conversas?cliente=' || pg_temp.id('solta'),
          'sem ficha: ?cliente=, como antes');

select * from finish();
rollback;
