-- =====================================================================
-- pgTAP — O modelo mandado por alguém da equipe conta como resposta
-- (migração 20261214180000)
--
-- Pedido do dono em 14/12/2026 (Daniel Rocha): fora da janela de 24 h o Janio
-- mandou o modelo aprovado "Boa tarde!", e o aviso "Cliente ainda sem resposta"
-- continuou. Este arquivo prova:
--
--   1. o modelo mandado por uma pessoa tira a conversa da espera, e do Meu dia;
--   2. o modelo automático (sem pessoa) continua não contando;
--   3. o modelo que falhou não conta;
--   4. se o cliente escreve depois do modelo, a espera volta, contada dali.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 264 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(8);

insert into public.allowed_users (email, role, note) values
  ('h264.j@teste.local', 'admin', 'pgTAP 264');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026401'::uuid, 'h264.j@teste.local', '{"full_name":"Janio Teste"}');

create function pg_temp.j() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000026401'::uuid
$$;
create temp table t264(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t264 where chave = p_chave
$$;

-- Um cliente que escreveu há 3 dias e ficou sem resposta.
create function pg_temp.cliente(p_chave text, p_tel text) returns uuid language plpgsql as $$
declare v_org uuid; v_conv uuid;
begin
  insert into public.organizations (name, phone_e164, source_id, collector, owner_id)
  values ('Cliente do pgTAP 264 ' || p_chave, p_tel,
          (select id from public.sources where slug = 'planilha'), 'pgtap264', pg_temp.j())
  returning id into v_org;
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    assignee_id, status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999926400', p_tel, initcap(p_chave), v_org, pg_temp.j(),
          'aguardando_nos', now() - interval '3 days')
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'Ótimo, estarei indo a Pipa na próxima semana', 'system', 'crm', now() - interval '3 days');
  -- Os carimbos da conversa com a hora da mensagem (o gatilho grava a hora de agora).
  update public.conversations set last_inbound_at = now() - interval '3 days', last_outbound_at = null
   where id = v_conv;
  insert into t264 values (p_chave, v_conv);
  return v_conv;
end $$;
-- O modelo aprovado "Boa tarde!", há 1 hora, por uma pessoa ou automático.
create function pg_temp.modelo(p_chave text, p_por_pessoa boolean, p_status text default 'read')
returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               sent_by, error_code, created_at, sent_at)
  values (pg_temp.id(p_chave), 'out'::app.msg_direction, 'template'::app.msg_type, p_status::app.msg_status,
          'Boa tarde!', case when p_por_pessoa then 'human' else 'bot_fixed' end, 'crm',
          case when p_por_pessoa then pg_temp.j() end,
          case when p_status = 'failed' then 'pgtap264' end,
          now() - interval '1 hour', now() - interval '1 hour');
  set local session_replication_role = origin;
  update public.conversations set last_outbound_at = now() - interval '1 hour' where id = pg_temp.id(p_chave);
end $$;
create function pg_temp.esperando(p_chave text) returns boolean language sql stable as $$
  select exists (select 1 from app.esperas_de_resposta(now()) e where e.conversation_id = pg_temp.id(p_chave))
$$;

select pg_temp.cliente('daniel', '+5584988826401');
select pg_temp.cliente('auto', '+5584988826402');
select pg_temp.cliente('falhou', '+5584988826403');
select pg_temp.cliente('volta', '+5584988826404');

select ok(pg_temp.esperando('daniel'), 'antes do modelo: o cliente espera resposta');

-- 1. O modelo da equipe é resposta.
select pg_temp.modelo('daniel', true);
select ok(not pg_temp.esperando('daniel'), 'o Janio mandou o modelo: saiu da espera (e do aviso)');
select is((select count(*)::int from app.conversas_esperando_gente(null) e
            where e.conversation_id = pg_temp.id('daniel')), 0, 'e saiu do Meu dia');

-- 2. O modelo automático não é.
select pg_temp.modelo('auto', false);
select ok(pg_temp.esperando('auto'), 'modelo automático, sem pessoa: o cliente segue esperando');

-- 3. O modelo que falhou não é.
select pg_temp.modelo('falhou', true, 'failed');
select ok(pg_temp.esperando('falhou'), 'modelo que falhou: o cliente segue esperando');

-- 4. O cliente responde depois do modelo: a espera volta, contada dali.
select pg_temp.modelo('volta', true);
select ok(not pg_temp.esperando('volta'), 'depois do modelo: fora da espera');
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.id('volta'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'Boa tarde! Ainda tem o terreno?', 'system', 'crm', now() - interval '10 minutes');
select ok(pg_temp.esperando('volta'), 'o cliente escreveu depois: espera de novo');
select cmp_ok((select e.desde from app.esperas_de_resposta(now()) e where e.conversation_id = pg_temp.id('volta')),
              '>', now() - interval '1 hour', 'contada da mensagem nova, não da de 3 dias atrás');

select * from finish();
rollback;
