-- =====================================================================
-- pgTAP — A visita com o ano certo (migração 20261204170000, Imova)
--
-- Prova:
--   1. o dia com o ano trocado volta ao ano certo (o caso do ensaio de 04/12:
--      27/11/2025 por 27/11/2026), nas duas direções e na virada do ano;
--   2. dia dentro dos próximos 60 dias fica como está; dia que nem com outro
--      ano cabe, e 29 de fevereiro sem ano bissexto, viram nulo, sem erro;
--   3. a porta da IA grava o dia certo e não perde mais a hora;
--   4. o resto da porta continua igual (dia longe demais: sem dia e sem hora).
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 235 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(15);

-- ---------------------------------------------------------------------
-- 1 e 2. A conta do ano
-- ---------------------------------------------------------------------
select is(app.visita_dia_com_o_ano_certo('2025-11-27', '2026-11-24'), '2026-11-27'::date,
          'o caso do ensaio: 2025 vira 2026');
select is(app.visita_dia_com_o_ano_certo('2026-11-27', '2026-11-24'), '2026-11-27'::date,
          'o dia certo fica como está');
select is(app.visita_dia_com_o_ano_certo('2026-11-24', '2026-11-24'), '2026-11-24'::date,
          'hoje fica');
select is(app.visita_dia_com_o_ano_certo('2027-12-10', '2026-12-04'), '2026-12-10'::date,
          'o ano a mais também volta');
select is(app.visita_dia_com_o_ano_certo('2026-01-05', '2026-12-04'), '2027-01-05'::date,
          'na virada do ano, janeiro vai para o ano seguinte');
select is(app.visita_dia_com_o_ano_certo('2026-10-01', '2026-12-04'), null::date,
          'dia que já passou neste ano e está longe no próximo: nulo');
select is(app.visita_dia_com_o_ano_certo('2026-03-15', '2026-12-04'), null::date,
          'mais de 60 dias à frente: nulo');
select is(app.visita_dia_com_o_ano_certo('2028-02-29', '2027-02-10'), null::date,
          '29 de fevereiro sem ano bissexto: nulo, sem erro');
select is(app.visita_dia_com_o_ano_certo('2027-02-28', '2028-02-10'), '2028-02-28'::date,
          'fevereiro no ano bissexto seguinte');
select is(app.visita_dia_com_o_ano_certo(null, '2026-12-04'), null::date, 'sem dia, nulo');

-- ---------------------------------------------------------------------
-- 3 e 4. A porta da IA
-- ---------------------------------------------------------------------
-- Alguém ativo: conversa sem dono é recusada (RF-CON-04), e num banco novo não há ninguém.
insert into public.allowed_users (email, role, note) values ('h235.g@teste.local', 'gestor', 'pgTAP 235');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023501'::uuid, 'h235.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999923400"')
 where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';

insert into public.anuncios (codigo, titulo, tipo, bairro, cidade, estado, endereco)
values ('PGT234', 'Terreno de teste', 'terreno', 'Pipa', 'Tibau do Sul', 'RN', 'Rua da Gameleira');

create temp table t235(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t235 where chave = p_chave
$$;
create function pg_temp.hoje() returns date language sql stable as $$
  select (now() at time zone 'America/Fortaleza')::date
$$;
do $$
declare
  v_org  uuid := gen_random_uuid();
  v_conv uuid;
  v_msg  uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id)
  values (v_org, 'Tiago Teste', '+5584988823401', (select id from public.sources where slug = 'captura_campo'));
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id,
                                    status, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999923400', '+5584988823401', 'Tiago Teste', v_org,
          'aguardando_nos', now())
  returning id into v_conv;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (v_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'sexta às 15h', 'system', 'crm', now() - interval '1 minute')
  returning id into v_msg;
  insert into t235 values ('conversa', v_conv), ('msg', v_msg);
end $$;

create function pg_temp.pedir(p_data date, p_hora time) returns jsonb language sql as $$
  select public.ia_atendente_pedir_visita(pg_temp.id('conversa'), pg_temp.id('msg'), 'PGT234',
                                          p_data, 'tarde', 'sexta às 15h', 7, 'atendente-imova@v11', p_hora)
$$;
create function pg_temp.pedido() returns public.visita_pedidos language sql stable as $$
  select * from public.visita_pedidos
   where conversation_id = pg_temp.id('conversa') and situacao = 'pendente'
   order by criado_em desc, id limit 1
$$;

-- O ano trocado (daqui a 3 dias, mas um ano antes), como no ensaio.
select is(pg_temp.pedir((pg_temp.hoje() + 3 - interval '1 year')::date, '15:00') ->> 'data',
          (pg_temp.hoje() + 3)::text, 'a porta grava o dia com o ano certo');
select is((select row(p.data, p.hora, p.periodo, p.como_disse)::text from pg_temp.pedido() p),
          row(pg_temp.hoje() + 3, '15:00'::time, 'tarde', 'sexta às 15h')::text,
          'e não perde a hora, o período nem o que o cliente disse');
-- O dia certo continua como sempre.
select is(pg_temp.pedir(pg_temp.hoje() + 5, '10:00') ->> 'data', (pg_temp.hoje() + 5)::text,
          'o dia certo continua como está');
-- Dia longe demais, em qualquer ano: como antes, sem dia e sem hora.
select is((pg_temp.pedir(pg_temp.hoje() + 120, '10:00') ->> 'data'), null,
          'dia longe demais continua nulo');
select is((select row(p.data, p.hora)::text from pg_temp.pedido() p), row(null::date, null::time)::text,
          'e, sem dia, a hora também fica nula');

select * from finish();
rollback;
