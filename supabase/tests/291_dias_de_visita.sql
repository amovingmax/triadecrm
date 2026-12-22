-- =====================================================================
-- pgTAP — Dias de visita (migração 20261222233000, Imova)
--
-- Prova:
--   1. abrir um dia: quem pode, o que recusa (sábado, passado, sem horário, sem imóvel,
--      imóvel vendido, dois dias da mesma pessoa na mesma data);
--   2. quem chamar: pelo interesse lido, pelo anúncio da Meta e pelo pedido de visita,
--      no grupo certo; ficam fora quem não tem interesse, o parceiro, quem pediu para
--      sair, o negócio perdido e quem já tem visita;
--   3. o convite: o texto, os horários livres, sem código e sem enviar mensagem;
--   4. marcar: na agenda de quem atende o dia, com o imóvel; horário cheio, ocupado por
--      outro compromisso, cliente repetido e pedido esperando admin são recusados;
--   5. o pedido de visita aprovado num horário do dia entra nele; fora, segue como antes;
--   6. mudar e cancelar o dia com visita marcada;
--   7. "Para decidir", a agenda ocupada (o Calendly) e os horários do aviso;
--   8. privilégios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 291 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(76);

insert into public.allowed_users (email, role, note) values
  ('a291@teste.local', 'admin', 'pgTAP 291'), ('j291@teste.local', 'admin', 'pgTAP 291'),
  ('s291@teste.local', 'sdr', 'pgTAP 291'), ('l291@teste.local', 'leitura', 'pgTAP 291');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029101'::uuid, 'a291@teste.local', '{"full_name":"Ari Admin"}'),
  ('a0000000-0000-4000-8000-000000029102'::uuid, 'j291@teste.local', '{"full_name":"Jo Admin"}'),
  ('a0000000-0000-4000-8000-000000029103'::uuid, 's291@teste.local', '{"full_name":"Sol Sdr"}'),
  ('a0000000-0000-4000-8000-000000029104'::uuid, 'l291@teste.local', '{"full_name":"Lu Leitura"}');
create function pg_temp.ari() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029101'::uuid $$;
create function pg_temp.jo()  returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029102'::uuid $$;
create function pg_temp.sol() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029103'::uuid $$;
create function pg_temp.lu()  returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000029104'::uuid $$;
create function pg_temp.entrar(p_quem uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_quem, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
-- Roda uma expressão jsonb como a pessoa.
create function pg_temp.como(p_quem uuid, p_papel text, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(p_quem, p_papel);
  execute 'select ' || p_sql into v;
  perform pg_temp.sair();
  return v;
end $$;

create temp table t291(chave text primary key, valor uuid);
grant select on t291 to authenticated;
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$ select valor from t291 where chave = p_chave $$;

-- O dia: o terceiro dia útil a partir de hoje. O sábado: o próximo.
create function pg_temp.dia() returns date language sql stable as $$
  select app.next_business_day((now() at time zone 'America/Fortaleza')::date, 3) $$;
create function pg_temp.sabado() returns date language sql stable as $$
  select (h + ((6 - extract(dow from h)::int + 7) % 7) + case when extract(dow from h) = 6 then 7 else 0 end)::date
    from (select (now() at time zone 'America/Fortaleza')::date as h) x $$;
create function pg_temp.as_horas(p_hora text) returns timestamptz language sql stable as $$
  select (pg_temp.dia() + p_hora::time) at time zone 'America/Fortaleza' $$;

-- Só o deste teste.
update public.conversations set arquivada_em = now() where arquivada_em is null;
delete from public.anuncio_da_meta_pessoas;
delete from public.interesse_no_imovel;
delete from public.ia_respostas;
update public.visita_pedidos set situacao = 'substituida' where situacao = 'pendente';
delete from public.visita_dias;

insert into t291 values ('t1', gen_random_uuid()), ('t2', gen_random_uuid()), ('mar', gen_random_uuid()), ('vendido', gen_random_uuid());
insert into public.anuncios (id, codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade, endereco, vendido_em) values
  (pg_temp.id('t1'), 'PGT2911', 'no_ar', 'Terreno um', 'terreno', 'venda', 268000, 1072, 'Vila 291', 'Tibau do Sul', 'Rua Um', null),
  (pg_temp.id('t2'), 'PGT2912', 'no_ar', 'Terreno dois', 'terreno', 'venda', 366000, 1464, 'Vila 291', 'Tibau do Sul', 'Rua Um', null),
  (pg_temp.id('mar'), 'PGT2913', 'no_ar', 'Terreno no mar', 'terreno', 'venda', 650000, 810, 'Praia 291', 'Nísia Floresta', 'Rua do Mar', null),
  (pg_temp.id('vendido'), 'PGT2914', 'pausado', 'Terreno vendido', 'terreno', 'venda', 100000, 500, 'Vila 291', 'Tibau do Sul', 'Rua Um', now());

-- Clientes: 01 a 14.
create function pg_temp.cliente(p_chave text, p_n int, p_temp text default null, p_motivos text[] default '{}', p_janela boolean default true)
returns void language plpgsql as $$
declare
  v_org  uuid := gen_random_uuid();
  v_tel  text := '+55849888291' || lpad(p_n::text, 2, '0');
  v_conv uuid;
begin
  insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
  values (v_org, 'produtor', initcap(p_chave), v_tel, (select id from public.sources order by (slug = 'captura_campo') desc, id limit 1), pg_temp.ari());
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id, assignee_id,
                                    status, last_message_at, last_inbound_at, window_expires_at)
  values ('whatsapp', '+5584999929100', v_tel, initcap(p_chave), v_org, pg_temp.ari(), 'aguardando_nos',
          now() - make_interval(hours => p_n + case when p_janela then 0 else 30 end),
          now() - make_interval(hours => p_n + case when p_janela then 0 else 30 end),
          case when p_janela then now() + interval '5 hours' else now() - interval '5 hours' end)
  returning id into v_conv;
  insert into t291 values (p_chave, v_conv), (p_chave || '_ficha', v_org);
  if p_temp is not null then
    insert into public.funil_clientes (conversation_id, temperatura, motivos, pontos, desde)
    values (v_conv, p_temp, p_motivos, 5, now())
    on conflict (conversation_id) do update set temperatura = excluded.temperatura, motivos = excluded.motivos;
  end if;
end $$;
create function pg_temp.fala(p_chave text, p_texto text, p_dir text default 'in', p_em timestamptz default now() - interval '1 hour')
returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin, sent_by, created_at)
  select c.id, c.organization_id, p_dir::app.msg_direction, 'text', case p_dir when 'in' then 'received' else 'sent' end::app.msg_status,
         p_texto, case p_dir when 'in' then 'system' else 'human' end, 'crm', case p_dir when 'out' then pg_temp.ari() end, p_em
    from public.conversations c where c.id = pg_temp.id(p_chave);
  set local session_replication_role = origin;
end $$;

insert into public.anuncios_da_meta (anuncio_id, da_imova, titulo, imoveis)
values ('pgtap291', true, '6 lotes', array['PGT2911', 'PGT2912']), ('pgtap291b', true, 'Praia', array['PGT2913']);
create function pg_temp.do_anuncio(p_chave text, p_anuncio text default 'pgtap291') returns void language sql as $$
  insert into public.anuncio_da_meta_pessoas (anuncio_id, conversation_id, primeira_em, ultima_em)
  values (p_anuncio, pg_temp.id(p_chave), now(), now()) $$;

select pg_temp.cliente('quer', 1, 'morno');            select pg_temp.do_anuncio('quer');
select pg_temp.fala('quer', 'Podemos marcar uma visita?');
select pg_temp.cliente('quente', 2, 'quente', '{preco}'); select pg_temp.do_anuncio('quente');
select pg_temp.cliente('morna', 3, 'morno', '{preco}', false);
insert into public.interesse_no_imovel (conversation_id, codigo, nivel) values (pg_temp.id('morna'), 'PGT2912', 'interessado');
select pg_temp.cliente('parou', 4, 'frio', '{preco,achou_caro}', false); select pg_temp.do_anuncio('parou');
select pg_temp.cliente('sem', 5, 'frio', '{sem_interesse}');  select pg_temp.do_anuncio('sem');
select pg_temp.cliente('dono', 6, 'frio');              select pg_temp.do_anuncio('dono');
insert into public.consultoria (organization_id, por, tipo) values (pg_temp.id('dono_ficha'), pg_temp.ari(), 'proprietario');
select pg_temp.cliente('saiu', 7, 'morno');             select pg_temp.do_anuncio('saiu');
update public.organizations set do_not_contact = true where id = pg_temp.id('saiu_ficha');
select pg_temp.cliente('praia', 8, 'quente');           select pg_temp.do_anuncio('praia', 'pgtap291b');
select pg_temp.cliente('pediu', 9, 'quente');
select pg_temp.cliente('local', 10, 'quente', '{nao_gostou_do_local}'); select pg_temp.do_anuncio('local');
select pg_temp.cliente('jatem', 11, 'quente');          select pg_temp.do_anuncio('jatem');
insert into public.tasks (title, kind, status, due_at, assignee_id, organization_id, origin)
values ('Visita: Jatem', 'visit', 'todo', pg_temp.as_horas('16:00') + interval '7 days', pg_temp.ari(), pg_temp.id('jatem_ficha'), 'manual');
insert into public.visita_pedidos (conversation_id, organization_id, anuncio_id, imovel_codigo, como_disse)
values (pg_temp.id('pediu'), pg_temp.id('pediu_ficha'), pg_temp.id('t1'), 'PGT2911', 'na semana que vem');

-- ---------- 1. abrir um dia ----------
create function pg_temp.salvar(p_quem uuid, p_papel text, p_dia date, p_horas text[], p_im uuid[], p_id uuid default null,
                               p_por int default 1, p_resp uuid default null, p_recado text default null)
returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(p_quem, p_papel);
  v := public.visita_dia_salvar(p_dia, p_horas, p_por, coalesce(p_resp, pg_temp.jo()), p_im, p_recado, p_id);
  perform pg_temp.sair();
  return v;
end $$;
create function pg_temp.dois() returns uuid[] language sql stable as $$ select array[pg_temp.id('t1'), pg_temp.id('t2')] $$;

select is(pg_temp.salvar(pg_temp.lu(), 'leitura', pg_temp.dia(), '{09:00}', pg_temp.dois()) ->> 'motivo', 'sem_permissao', 'leitura não abre dia');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.sabado(), '{09:00}', pg_temp.dois()) ->> 'motivo', 'dia_nao_util', 'sábado continua sem visita');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', current_date - 2, '{09:00}', pg_temp.dois()) ->> 'motivo', 'no_passado', 'dia que passou, não');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia() + 200, '{09:00}', pg_temp.dois()) ->> 'motivo', 'longe_demais', 'nem daqui a sete meses');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{}', pg_temp.dois()) ->> 'motivo', 'sem_horario', 'sem horário, não');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{nove}', pg_temp.dois()) ->> 'motivo', 'horario_invalido', 'horário que não é hora, não');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{23:00}', pg_temp.dois()) ->> 'motivo', 'horario_invalido', 'nem de noite');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{09:00}', '{}') ->> 'motivo', 'sem_imovel', 'sem imóvel, não');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{09:00}', array[pg_temp.id('t1'), pg_temp.id('vendido')]) ->> 'motivo',
          'imovel_invalido', 'imóvel vendido não entra');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{09:00}', pg_temp.dois(), null, 1, pg_temp.lu()) ->> 'motivo',
          'sem_responsavel', 'quem atende é da equipe');
insert into t291 select 'dia', (pg_temp.salvar(pg_temp.sol(), 'sdr', pg_temp.dia(), '{14:00,09:00,10:30,09:00}', pg_temp.dois(), null, 1,
                                                pg_temp.jo(), 'Agora são 6 lotes, a partir de 1.072 m²') ->> 'id')::uuid;
select isnt(pg_temp.id('dia'), null, 'o SDR abre o dia, com outra pessoa atendendo');
select is((select d.horarios::text from public.visita_dias d where d.id = pg_temp.id('dia')), '{09:00:00,10:30:00,14:00:00}', 'horários em ordem e sem repetir');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{15:00}', array[pg_temp.id('mar')]) ->> 'motivo', 'ja_tem_dia',
          'a mesma pessoa não atende dois dias na mesma data');
select is(app.visita_dia_lugar(pg_temp.id('dia')), 'os terrenos em Vila 291', 'dois terrenos do mesmo bairro: "os terrenos em"');

create function pg_temp.da_lista(p_quem uuid default pg_temp.ari(), p_papel text default 'admin') returns jsonb language sql as $$
  select coalesce((select x from jsonb_array_elements(pg_temp.como(p_quem, p_papel, 'public.visita_dias_lista()')) x
                    where x ->> 'id' = pg_temp.id('dia')::text), '{}') $$;
create function pg_temp.livres() returns text language sql as $$
  select string_agg((h ->> 'hora') || '=' || (h ->> 'livres'), ' ' order by h ->> 'hora') from jsonb_array_elements(pg_temp.da_lista() -> 'horarios') h $$;
select is(pg_temp.livres(), '09:00=1 10:30=1 14:00=1', 'os três horários livres');
select is(pg_temp.da_lista() ->> 'responsavel', 'Jo Admin', 'e quem atende');
select is(pg_temp.da_lista(pg_temp.lu(), 'leitura'), '{}'::jsonb, 'leitura não vê a lista');

-- ---------- 2. quem chamar ----------
create function pg_temp.quem() returns jsonb language sql as $$
  select pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_dia_quem_chamar(%L)', pg_temp.id('dia'))) $$;
create function pg_temp.pessoa(p_chave text) returns jsonb language sql as $$
  select x from jsonb_array_elements(pg_temp.quem() -> 'pessoas') x where x ->> 'conversa' = pg_temp.id(p_chave)::text $$;
select is((select string_agg((x ->> 'cliente') || ':' || (x ->> 'grupo'), ' ' order by n)
             from jsonb_array_elements(pg_temp.quem() -> 'pessoas') with ordinality as e(x, n)),
          'Pediu:1 Quer:1 Quente:2 Morna:3 Local:4 Parou:4', 'na ordem: quer visitar (o quente antes), quente, morna, quem parou');
select is(pg_temp.pessoa('sem'), null, 'quem não tem interesse não entra');
select is(pg_temp.pessoa('dono'), null, 'o proprietário não entra');
select is(pg_temp.pessoa('saiu'), null, 'quem pediu para sair não entra');
select is(pg_temp.pessoa('praia'), null, 'quem veio por outro terreno não entra');
select is(pg_temp.pessoa('jatem'), null, 'quem já tem visita marcada não entra');
select is(pg_temp.pessoa('quer') ->> 'frase', 'Podemos marcar uma visita?', 'com a fala de quem quer visitar');
select is(pg_temp.pessoa('pediu') ->> 'pedido_pendente', 'true', 'e o pedido que espera um admin');
select is((pg_temp.como(pg_temp.lu(), 'leitura', format('public.visita_dia_quem_chamar(%L)', pg_temp.id('dia')))) ->> 'motivo', 'sem_permissao', 'leitura não vê');

-- ---------- 3. o convite ----------
create temp table antes291 as select count(*) as n from public.messages;
create function pg_temp.chamar(p_chave text) returns jsonb language sql as $$
  select pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_dia_chamar(%L, %L)', pg_temp.id('dia'), pg_temp.id(p_chave))) $$;
select is(pg_temp.chamar('quer') ->> 'texto',
          'Oi, Quer! Na ' || app.visita_dia_data_texto(pg_temp.dia())
          || ', vamos mostrar os terrenos em Vila 291 de perto. Agora são 6 lotes, a partir de 1.072 m². '
          || 'Tenho horário às 9h, às 10h30 e às 14h. Qual fica melhor para você?', 'o convite inteiro, com o recado e os horários');
select unalike(pg_temp.chamar('quer') ->> 'texto', '%PGT291%', 'sem o código do imóvel');
select is(pg_temp.chamar('quer') ->> 'janela_aberta', 'true', 'diz que a janela está aberta');
select is(pg_temp.chamar('morna') ->> 'janela_aberta', 'false', 'e quando fechou');
select is((select count(*) from public.messages), (select n from antes291), 'nenhuma mensagem sai');
select is(pg_temp.pessoa('quer') ->> 'situacao', 'chamado', 'quem foi chamado fica marcado');
select is(pg_temp.pessoa('quer') ->> 'enviado', 'false', 'abrir o convite não é enviar');
select pg_temp.fala('quer', 'Oi! Vamos mostrar os terrenos.', 'out', now() + interval '1 second');
select is(pg_temp.pessoa('quer') ->> 'enviado', 'true', 'só conta como enviado quando a mensagem sai');
select is((pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_dia_chamar(%L, %L)', pg_temp.id('dia'), pg_temp.id('saiu')))) ->> 'motivo',
          'suprimido', 'quem pediu para sair não recebe convite');

-- ---------- 4. marcar ----------
create function pg_temp.marcar(p_chave text, p_hora text, p_quem uuid default pg_temp.ari(), p_papel text default 'admin') returns jsonb language sql as $$
  select pg_temp.como(p_quem, p_papel, format('public.visita_dia_marcar(%L, %L, %L)', pg_temp.id('dia'), pg_temp.id(p_chave), p_hora)) $$;
select is(pg_temp.marcar('quer', '11:00') ->> 'motivo', 'horario_fora_do_dia', 'horário que não foi aberto, não');
select is(pg_temp.marcar('pediu', '09:00') ->> 'motivo', 'tem_pedido', 'o pedido que espera um admin se decide lá');
create temp table m291 as select pg_temp.marcar('quer', '09:00') as r;
select is((select r ->> 'ok' from m291), 'true', 'marca no horário livre');
select is((select r ->> 'confirmacao' from m291),
          'Combinado! Sua visita ao terreno em Vila 291 ficou para ' || app.visita_dia_data_texto(pg_temp.dia())
          || ', às 9h. Qualquer coisa, é só me chamar por aqui.', 'e devolve a confirmação para a pessoa enviar');
select is((select t.assignee_id from public.tasks t where t.id = ((select r ->> 'task_id' from m291))::uuid), pg_temp.jo(),
          'a visita é de quem atende o dia, mesmo sendo outro admin');
select is((select vi.codigo from public.visita_imoveis vi where vi.task_id = ((select r ->> 'task_id' from m291))::uuid), 'PGT2911', 'com o imóvel');
select is((select count(*) from public.agenda_avisos a where a.task_id = ((select r ->> 'task_id' from m291))::uuid and a.dono_id = pg_temp.jo()),
          1::bigint, 'e quem atende é avisado na Agenda');
select is(pg_temp.livres(), '09:00=0 10:30=1 14:00=1', 'o horário deixa de estar livre');
select is(pg_temp.pessoa('quer'), null, 'e o cliente sai de quem chamar');
select is(pg_temp.marcar('quente', '09:00') ->> 'motivo', 'horario_cheio', 'horário cheio não recebe outro');
select is(pg_temp.marcar('quer', '10:30') ->> 'motivo', 'ja_marcado', 'nem o mesmo cliente duas vezes');
select is(jsonb_path_query_first(pg_temp.da_lista(), '$.visitas[0].confirmar') #>> '{}',
          'Oi, Quer! Passando para confirmar a nossa visita de ' || app.visita_dia_data_texto(pg_temp.dia()) || ', às 9h. Está tudo certo para você?',
          'com o texto para confirmar perto do dia');
-- Outro compromisso de quem atende.
insert into public.tasks (title, kind, status, due_at, assignee_id, origin)
values ('Reunião fora', 'visit', 'todo', pg_temp.as_horas('10:15'), pg_temp.jo(), 'manual');
insert into public.visita_imoveis (task_id, anuncio_id, codigo, endereco, origem)
select t.id, pg_temp.id('mar'), 'PGT2913', 'Rua do Mar', 'crm' from public.tasks t where t.title = 'Reunião fora' and t.assignee_id = pg_temp.jo();
select is(pg_temp.livres(), '09:00=0 10:30=0 14:00=1', 'o compromisso em outro lugar fecha o horário');
select is(pg_temp.marcar('quente', '10:30') ->> 'motivo', 'horario_ocupado', 'e não deixa marcar em cima');
update public.tasks set status = 'cancelled' where title = 'Reunião fora' and assignee_id = pg_temp.jo();
select is(pg_temp.marcar('quente', '10:30', pg_temp.sol(), 'sdr') ->> 'ok', 'true', 'liberado, o SDR marca');
select is((select count(*) from public.messages), (select n + 1 from antes291), 'marcar também não envia nada');

-- ---------- 5. o pedido aprovado cai no dia ----------
create temp table p291 as select pg_temp.como(pg_temp.ari(), 'admin',
  format('public.visita_pedido_decidir((select id from public.visita_pedidos where conversation_id = %L and situacao = ''pendente''), ''outro_dia'', %L::timestamptz)',
         pg_temp.id('pediu'), pg_temp.as_horas('10:30'))) as r;
select is((select r ->> 'motivo' from p291), 'agenda_recusou', 'o admin não aprova em cima de um horário cheio');
select is((select r #>> '{agenda,motivo}' from p291), 'horario_cheio', 'e fica sabendo por quê');
update p291 set r = pg_temp.como(pg_temp.ari(), 'admin',
  format('public.visita_pedido_decidir((select id from public.visita_pedidos where conversation_id = %L and situacao = ''pendente''), ''outro_dia'', %L::timestamptz)',
         pg_temp.id('pediu'), pg_temp.as_horas('14:00')));
select is((select r ->> 'ok' from p291), 'true', 'no horário livre, aprova');
select is((select t.assignee_id from public.tasks t where t.id = ((select r ->> 'task_id' from p291))::uuid), pg_temp.jo(), 'e a visita é de quem atende o dia');
select is(pg_temp.livres(), '09:00=0 10:30=0 14:00=0', 'o dia encheu');
select is(pg_temp.chamar('morna') ->> 'motivo', 'sem_vaga', 'sem horário livre não há convite');
-- Fora de um dia aberto, segue como antes: na agenda de quem decidiu.
insert into public.visita_pedidos (conversation_id, organization_id, anuncio_id, imovel_codigo)
values (pg_temp.id('morna'), pg_temp.id('morna_ficha'), pg_temp.id('mar'), 'PGT2913');
create temp table f291 as select pg_temp.como(pg_temp.ari(), 'admin',
  format('public.visita_pedido_decidir((select id from public.visita_pedidos where conversation_id = %L and situacao = ''pendente''), ''aprovada'', %L::timestamptz)',
         pg_temp.id('morna'), pg_temp.as_horas('10:30'))) as r;
select is((select coalesce(t.assignee_id::text, x.r::text) from f291 x left join public.tasks t on t.id = (x.r ->> 'task_id')::uuid),
          pg_temp.ari()::text, 'a visita a outro imóvel é de quem decidiu');

-- ---------- 6. mudar e cancelar ----------
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{10:30,14:00}', pg_temp.dois(), pg_temp.id('dia')) ->> 'motivo', 'tem_visitas',
          'horário com visita não sai do dia');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{09:00,10:30,14:00}', pg_temp.dois(), pg_temp.id('dia'), 1, pg_temp.ari()) ->> 'motivo',
          'tem_visitas', 'nem troca quem atende');
select is(pg_temp.salvar(pg_temp.ari(), 'admin', pg_temp.dia(), '{09:00,10:30,14:00,15:30}', pg_temp.dois(), pg_temp.id('dia'), 2) ->> 'ok', 'true',
          'mas dá para abrir mais horário e mais lugar');
select is(pg_temp.livres(), '09:00=1 10:30=1 14:00=1 15:30=2', 'e os lugares novos aparecem');

-- ---------- 7. Meu dia, agenda e o aviso do pedido ----------
create function pg_temp.grupo() returns jsonb language sql as $$
  select g from jsonb_array_elements(pg_temp.como(pg_temp.ari(), 'admin', 'public.para_decidir()') -> 'grupos') g where g ->> 'tipo' = 'dia_de_visita' $$;
select is(pg_temp.grupo(), null, 'todos os quentes e mornos chamados: nada a decidir');
select pg_temp.cliente('nova', 12, 'quente'); select pg_temp.do_anuncio('nova');
select is(pg_temp.grupo() #>> '{itens,0,detalhe}', app.visita_dia_data_texto(pg_temp.dia()) || ' · 5 horários livres · 1 cliente por chamar',
          'chegou alguém quente: "Para decidir" mostra o dia');
select is(pg_temp.grupo() #>> '{itens,0,link}', '/agenda?visao=visitas&dia_de_visita=' || pg_temp.id('dia'), 'e leva ao dia');
select is((pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_dia_nao_pode(%L, %L)', pg_temp.id('dia'), pg_temp.id('nova')))) ->> 'ok', 'true', 'não pode nesse dia');
select is(pg_temp.grupo(), null, 'e deixa de ser cobrado');
select is((pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_dia_nao_pode(%L, %L, true)', pg_temp.id('dia'), pg_temp.id('nova')))) ->> 'ok', 'true', 'dá para desfazer');
select isnt(pg_temp.grupo(), null, 'e volta');
select is((select o.titulo from app.agenda_ocupada(pg_temp.jo(), pg_temp.as_horas('12:00'), pg_temp.as_horas('12:30')) o), 'Dia de visita: Vila 291',
          'entre uma visita e outra, quem atende está ocupada (o Calendly não oferece)');
select is(pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_horarios_abertos(%L)', pg_temp.id('t1'))) #> '{0,horas}', '["09:00", "10:30", "14:00", "15:30"]'::jsonb,
          'o aviso do pedido oferece os horários livres');
select is(pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_horarios_abertos(%L)', pg_temp.id('mar'))), '[]'::jsonb, 'de outro imóvel, não');
select is((pg_temp.como(pg_temp.ari(), 'admin', format('public.visita_dia_cancelar(%L)', pg_temp.id('dia')))) ->> 'visitas', '3',
          'fechar o dia diz quantas visitas continuam na Agenda');
select is((select count(*) from public.tasks t where t.assignee_id = pg_temp.jo() and t.kind = 'visit' and t.status = 'todo'), 3::bigint, 'e elas continuam mesmo');

-- ---------- 8. privilégios ----------
select ok(not has_function_privilege('anon', 'public.visita_dia_marcar(uuid,uuid,text)', 'execute')
          and not has_function_privilege('authenticated', 'app.visita_dia_encaixar(uuid,uuid,timestamptz,uuid)', 'execute'),
          'quem não entrou não marca, e a peça interna não é chamada por fora');
select ok(not has_table_privilege('authenticated', 'public.visita_dias', 'insert')
          and not has_table_privilege('authenticated', 'public.visita_dia_chamados', 'update')
          and not has_table_privilege('anon', 'public.visita_dias', 'select'), 'as tabelas só mudam pelas funções');

select * from finish();
rollback;
