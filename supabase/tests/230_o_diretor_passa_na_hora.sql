-- =====================================================================
-- pgTAP — O Diretor passa o trabalho na hora (migração 20261203150000, Imova)
--
-- Prova:
--   1. a coleta: com coleta rodando ou veracidade por fazer, o Diretor espera;
--      quando as duas acabam, passa os terrenos ao Oportunidades, uma vez só;
--   2. o anúncio: mudado há menos de 30 minutos, espera; depois, a Prospecção
--      refaz o público só dele; o roteiro espera o público ficar pronto;
--   3. o aviso das oportunidades aos admins só sai entre 8h e 20h;
--   4. a Avaliadora: o dia da conversa só vai quando ela fica 3 horas parada,
--      uma vez; o acerto, só 12 horas depois de esquentar;
--   5. quem vê: a gestão lê as passagens no diário ('passagem:N', agente
--      'diretor'); embaixador e a tela não rodam o Diretor;
--   6. o relógio: o Diretor a cada minuto, sem os horários antigos.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 230 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(31);

insert into public.allowed_users (email, role, note) values
  ('a230@teste.local', 'admin', 'pgTAP 230'),
  ('e230@teste.local', 'embaixador', 'pgTAP 230');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000023001'::uuid, 'a230@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000023002'::uuid, 'e230@teste.local', '{"full_name":"Eva Embaixadora"}');

create function pg_temp.entrar(p_id uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

create temp table t230 (chave text primary key, id uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select id from t230 where chave = p_chave
$$;
create function pg_temp.passou(p_para text, p_tarefa text, p_porque text default null) returns bigint
language sql stable as $$
  select count(*) from public.diretor_passagens
   where para = p_para and tarefa = p_tarefa and (p_porque is null or porque = p_porque)
$$;
-- Natal, hoje, na hora dada.
create function pg_temp.hoje_as(p_hora int) returns timestamptz language sql stable as $$
  select ((now() at time zone 'America/Fortaleza')::date + make_interval(hours => p_hora))
         at time zone 'America/Fortaleza'
$$;

-- ---------------------------------------------------------------------
-- O cenário: só o que está aqui.
-- ---------------------------------------------------------------------
set local session_replication_role = replica;
delete from public.diretor_passagens;
delete from public.mercado_oportunidades;
delete from public.anuncio_publico;
delete from public.terreno_roteiro;
delete from public.funil_mudancas;
delete from public.ia_acertos;
delete from public.ia_respostas where criada_em > now() - interval '40 days';
update public.mercado_anuncios set estado = 'vencido' where estado = 'ok';
update public.anuncios set excluido_em = now() where excluido_em is null;
set local session_replication_role = origin;
select pgmq.purge_queue('mercado_coleta');
delete from app.mercado_pendencias;
update public.app_settings set value = value || '{"ligado": true}'::jsonb where key = 'mercado';
delete from public.app_settings where key = 'ia.juiza';
insert into public.app_settings (key, value) values ('ia.juiza', '{"ligada": true}'::jsonb);
update app.diretor_marcas set em = now() - interval '1 day' where chave = 'mercado';
update app.diretor_marcas set em = now() - interval '2 hours' where chave = 'anuncios';
update app.diretor_marcas set em = null where chave = 'roteiro_pendente';

-- O mercado: dez parecidos de 360 m² (R$ 650 a 740 o m²) e um terreno barato (R$ 306/m²).
insert into public.mercado_coletas (fonte, coletor_versao, situacao, inicio)
values ('chavesnamao-mcp', 'pgtap230', 'rodando', now() - interval '10 minutes');
create function pg_temp.an(p_chave text, p_preco bigint) returns uuid language plpgsql as $$
declare v uuid; c bigint := (select max(id) from public.mercado_coletas where coletor_versao = 'pgtap230');
begin
  set local session_replication_role = replica;
  insert into public.mercado_anuncios (fonte, id_externo, url, modo, tipo, sub, titulo, preco, area_total,
                                       bairro, cidade, regiao_id, primeira_coleta_id, ultima_coleta_id, estado)
  values ('chavesnamao-mcp', 'pgtap230-' || p_chave, 'https://exemplo-permitido.com.br/imovel/' || p_chave,
          'venda', 'terreno', 'terreno', 'Terreno ' || p_chave, p_preco, 360,
          'Parque das Nações', 'Parnamirim', 'parnamirim-parque-das-nacoes', c, c, 'ok')
  returning id into v;
  set local session_replication_role = origin;
  insert into t230 values (p_chave, v);
  return v;
end $$;
select pg_temp.an('base-' || g, (640 + 10 * g) * 360) from generate_series(1, 10) g;
select pg_temp.an('barato', 110000);

-- ---------------------------------------------------------------------
-- 1. A coleta do Cientista
-- ---------------------------------------------------------------------
select app.diretor_rodar(now());
select is(pg_temp.passou('oportunidades', 'avaliar_oportunidade'), 0::bigint,
          'com uma coleta rodando, o Diretor espera');

update public.mercado_coletas set situacao = 'ok', fim = now() where coletor_versao = 'pgtap230';
insert into app.mercado_pendencias (chave, pedida_em, motivo, pendente) values ('veracidade', now(), 'pós-rodada', true);
select app.diretor_rodar(now());
select is(pg_temp.passou('oportunidades', 'avaliar_oportunidade'), 0::bigint,
          'a coleta acabou, mas a veracidade ainda não conferiu: espera');

update app.mercado_pendencias set pendente = false, ultima_fim = now() where chave = 'veracidade';
select app.diretor_rodar(now());
select is(pg_temp.passou('oportunidades', 'avaliar_oportunidade', 'coleta_acabou'), 1::bigint,
          'coleta e veracidade prontas: o Diretor passa ao Oportunidades');
select is((select quantos from public.diretor_passagens where para = 'oportunidades'), 1,
          'quantos terrenos passou');
select is((select situacao from public.mercado_oportunidades
            where anuncio_id = pg_temp.id('barato')), 'na_fila', 'o terreno barato foi para a análise');
select is((select em from app.diretor_marcas where chave = 'mercado'), now(), 'a marca anda até o fim da coleta');

select app.diretor_rodar(now());
select is(pg_temp.passou('oportunidades', 'avaliar_oportunidade'), 1::bigint, 'a mesma coleta não passa de novo');

-- A veracidade que não termina não segura para sempre: passa 1 hora depois.
update app.diretor_marcas set em = now() - interval '1 day' where chave = 'mercado';
update app.mercado_pendencias set pendente = true where chave = 'veracidade';
select app.diretor_rodar(now() + interval '30 minutes');
select is((select em from app.diretor_marcas where chave = 'mercado'), now() - interval '1 day',
          'veracidade parada há 30 minutos: ainda espera');
select app.diretor_rodar(now() + interval '61 minutes');
select is((select em from app.diretor_marcas where chave = 'mercado'), now(),
          'veracidade parada há mais de 1 hora: passa assim mesmo');
update app.mercado_pendencias set pendente = false where chave = 'veracidade';

-- ---------------------------------------------------------------------
-- 2. O anúncio que a equipe criou
-- ---------------------------------------------------------------------
insert into public.anuncios (codigo, titulo, tipo, negocio, situacao, preco_venda, area_util, bairro, cidade, descricao)
values ('CA0230', 'Casa do teste 230', 'casa', 'venda', 'no_ar', 650000, 180, 'Parque das Nações', 'Parnamirim',
        'Descrição de teste do CA0230');
insert into t230 select 'casa', id from public.anuncios where codigo = 'CA0230';

select app.diretor_rodar(now() + interval '10 minutes');
select is(pg_temp.passou('prospeccao', 'montar_publico', 'anuncio_mudou'), 0::bigint,
          'mudado há 10 minutos: a equipe pode estar mexendo, o Diretor espera');

select app.diretor_rodar(now() + interval '31 minutes');
select is(pg_temp.passou('prospeccao', 'montar_publico', 'anuncio_mudou'), 1::bigint,
          '30 minutos sem mexer: a Prospecção refaz o público');
select is((select imovel_codigo from public.diretor_passagens where porque = 'anuncio_mudou'), 'CA0230',
          'a passagem diz qual anúncio');
select is((select situacao from public.anuncio_publico where anuncio_id = pg_temp.id('casa')), 'na_fila',
          'o público do anúncio está na fila');
select ok((select em from app.diretor_marcas where chave = 'roteiro_pendente') is not null,
          'o roteiro espera o público ficar pronto');

select app.diretor_rodar(now() + interval '32 minutes');
select is(pg_temp.passou('prospeccao', 'montar_publico', 'anuncio_mudou'), 1::bigint,
          'o mesmo anúncio não passa de novo');

update public.anuncio_publico set situacao = 'pronto', feito_em = now() where anuncio_id = pg_temp.id('casa');
select app.diretor_rodar(now() + interval '33 minutes');
select ok((select em from app.diretor_marcas where chave = 'roteiro_pendente') is null,
          'público pronto: o Diretor chama os roteiros');

-- ---------------------------------------------------------------------
-- 3. O aviso das oportunidades
-- ---------------------------------------------------------------------
update public.mercado_oportunidades set situacao = 'aberta', avaliado_em = now(), porque = 'pgTAP 230'
 where anuncio_id = pg_temp.id('barato');
select app.diretor_rodar(pg_temp.hoje_as(6));
select ok((select avisado_em from public.mercado_oportunidades where anuncio_id = pg_temp.id('barato')) is null,
          'às 6h o aviso aos admins espera');
select app.diretor_rodar(pg_temp.hoje_as(10));
select ok((select avisado_em from public.mercado_oportunidades where anuncio_id = pg_temp.id('barato')) is not null,
          'às 10h o aviso sai');

-- ---------------------------------------------------------------------
-- 4. A Avaliadora
-- ---------------------------------------------------------------------
create function pg_temp.conversa(p_chave text, p_tel text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, status)
  values ('whatsapp'::app.channel, '+5584999923000', p_tel, 'Cliente ' || p_chave, 'aguardando_nos')
  returning id into v;
  insert into t230 values (p_chave, v);
  return v;
end $$;
create function pg_temp.mensagem(p_conv uuid, p_em timestamptz, p_dir text, p_autor text, p_texto text)
returns uuid language plpgsql as $$
declare v uuid;
begin
  set local session_replication_role = replica;
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               wa_message_id, created_at, sent_at)
  values (p_conv, p_dir::app.msg_direction, 'text'::app.msg_type,
          case when p_dir = 'in' then 'received' else 'sent' end::app.msg_status,
          p_texto, p_autor, 'crm', 'wamid.PGTAP230.' || gen_random_uuid(), p_em,
          case when p_dir = 'out' then p_em end)
  returning id into v;
  set local session_replication_role = origin;
  return v;
end $$;

-- Ontem a IA respondeu; o cliente voltou a escrever há 1 hora.
select pg_temp.conversa('rita', '+5584999923001');
insert into t230 select 'rita_ontem', pg_temp.mensagem(pg_temp.id('rita'), now() - interval '1 day', 'in', 'system',
                                                      'Oi, a casa ainda está à venda?');
insert into public.ia_respostas (conversation_id, em_resposta_a, message_id, corpo, acao, criada_em)
values (pg_temp.id('rita'), pg_temp.id('rita_ontem'),
        pg_temp.mensagem(pg_temp.id('rita'), now() - interval '1 day' + interval '1 minute', 'out', 'bot_ai',
                         'Está sim! Quer ver as fotos?'),
        'Está sim! Quer ver as fotos?', 'respondeu', now() - interval '1 day' + interval '1 minute');
select pg_temp.mensagem(pg_temp.id('rita'), now() - interval '1 hour', 'in', 'system', 'Quero sim');

select app.diretor_rodar(now());
select is(pg_temp.passou('avaliadora', 'avaliar_atendimento'), 0::bigint,
          'a conversa ainda está quente: a Avaliadora espera');
select app.diretor_rodar(now() + interval '2 hours 1 minute');
select is((select count(*) from public.diretor_passagens
            where para = 'avaliadora' and tarefa = 'avaliar_atendimento' and porque = 'conversa_esfriou'
              and conversation_id = pg_temp.id('rita')), 1::bigint,
          '3 horas parada: a Avaliadora avalia o dia de ontem');
select is((select count(*) from public.ingest_dedup
            where queue = 'ai_jobs' and idempotency_key like 'avaliar_atendimento:' || pg_temp.id('rita') || ':%'),
          1::bigint, 'pela mesma porta da fila de IA');
select app.diretor_rodar(now() + interval '2 hours 2 minutes');
select is(pg_temp.passou('avaliadora', 'avaliar_atendimento'), 1::bigint, 'uma vez só');

-- O cliente que esquentou: há 13 horas (vai) e há 11 horas (ainda não).
select pg_temp.conversa('bia', '+5584999923002');
select pg_temp.conversa('caio', '+5584999923003');
select pg_temp.mensagem(pg_temp.id('bia'), now() - interval '14 hours', 'out', 'bot_ai',
                        'Esse terreno tem escritura e fica a duas quadras da praia.');
select pg_temp.mensagem(pg_temp.id('caio'), now() - interval '12 hours', 'out', 'bot_ai',
                        'Esse terreno tem escritura e fica a duas quadras da praia.');
insert into public.funil_mudancas (conversation_id, de, para, pontos, motivos, em, origem)
values (pg_temp.id('bia'), 'frio', 'morno', 5, '{}', now() - interval '13 hours', 'funil'),
       (pg_temp.id('caio'), 'frio', 'morno', 5, '{}', now() - interval '11 hours', 'funil');
select app.diretor_rodar(now());
select is((select count(*) from public.diretor_passagens
            where para = 'avaliadora' and tarefa = 'aprender_acerto' and porque = 'esquentou_ha_12h'
              and conversation_id = pg_temp.id('bia')), 1::bigint,
          'esquentou há 13 horas: a Avaliadora procura o que deu certo');
select is((select count(*) from public.ia_acertos where conversation_id = pg_temp.id('caio')), 0::bigint,
          'esquentou há 11 horas: ainda não');

-- ---------------------------------------------------------------------
-- 5. Quem vê
-- ---------------------------------------------------------------------
select pg_temp.entrar('a0000000-0000-4000-8000-000000023001'::uuid, 'admin');
select ok((select bool_and(x ->> 'id' like 'passagem:%' and x -> 'numeros' ? 'para')
             from jsonb_array_elements(public.agentes_diario_ver(now() - interval '1 day', null, 'diretor')) x),
          'a gestão lê as passagens no diário, com para quem');
select ok((select count(*) from public.diretor_passagens) >= 4, 'e a tabela');
select pg_temp.sair();
select pg_temp.entrar('a0000000-0000-4000-8000-000000023002'::uuid, 'embaixador');
select is((select count(*) from public.diretor_passagens), 0::bigint, 'embaixador não vê');
select pg_temp.sair();
select ok(not has_function_privilege('authenticated', 'app.diretor_rodar(timestamptz)', 'execute')
          and not has_function_privilege('anon', 'app.diretor_rodar(timestamptz)', 'execute'),
          'a tela não roda o Diretor');

select is((select string_agg(chave || ': ' || ultimo_erro, '; ') from app.diretor_marcas where ultimo_erro is not null),
          null, 'nenhuma parte do Diretor deu erro');

-- ---------------------------------------------------------------------
-- 6. O relógio
-- ---------------------------------------------------------------------
select is((select schedule from cron.job where jobname = 'diretor_rodar'), '* * * * *', 'o Diretor, a cada minuto');
select is((select count(*) from cron.job
            where jobname in ('oportunidades_rodar', 'oportunidades_avisar', 'publico_rodar',
                              'compradoras_rodar', 'ia_juiza_enfileirar', 'ia_acertos_enfileirar')), 0::bigint,
          'os horários marcados saíram');

select * from finish();
rollback;
