-- =====================================================================
-- pgTAP — A pergunta depois das fotos e a hora da janela no aviso
-- (migração 20261221160000, só na Imova)
--
-- Prova:
--   1. o corte da pergunta do fim (frase própria; abreviação e frase única não cortam);
--   2. com as fotos do anúncio, a pergunta vira a última parte, sozinha e marcada;
--      sem fotos, ou com fotos que não vão, nada muda;
--   3. as fotos não esperam a pergunta; a pergunta espera as fotos;
--   4. na entrega (public.wa_saida_proximos) a pergunta fica, as fotos e o texto saem;
--      depois da última foto (e 3 s), a pergunta sai; teto de 3 minutos;
--   5. o aviso de espera diz até quando vai a janela de 24 h.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 279 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(31);

insert into public.allowed_users (email, role, note) values
  ('h279.g@teste.local', 'gestor', 'pgTAP 279');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000027901'::uuid, 'h279.g@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false,
                          "distribuicao_automatica": false, "ausencia_ativa": false,
                          "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false')
 where key = 'whatsapp.bot_de_entrada';
delete from public.app_settings where key = 'ia.atendente';
insert into public.app_settings (key, value, description)
values ('ia.atendente',
        '{"ligada": true, "modo": "clientes", "espera_seg": 15, "espera_cumprimento_seg": 35,
          "teto_por_hora": 20, "assinatura": "Imova", "conversas_de_teste": []}'::jsonb,
        'pgTAP 279');
delete from public.app_settings where key = 'whatsapp.robo_teto';
insert into public.app_settings (key, value, description)
values ('whatsapp.robo_teto',
        '{"falas_por_conversa": 99, "janela_horas": 24, "pingue_pongue_seguidas": 99,
          "pingue_pongue_segundos": 20, "repeticoes_iguais": 99, "repeticoes_minutos": 10,
          "fusivel_por_hora": 1000}'::jsonb,
        'pgTAP 279');
delete from public.app_settings where key = 'ia.fotos_do_imovel';
insert into public.app_settings (key, value, description)
values ('ia.fotos_do_imovel', '{"PGT279A": "PGT279A"}'::jsonb, 'pgTAP 279');

insert into public.anuncios (codigo, titulo) values ('PGT279A', '6 lotes em Pipa');
insert into public.anuncio_fotos (anuncio_id, caminho, posicao)
select a.id, 'pgt279/' || g || '.jpg', g from public.anuncios a, generate_series(1, 2) g
 where a.codigo = 'PGT279A';

create temp table t279(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t279 where chave = p_chave
$$;
create function pg_temp.conversa(p_chave text, p_tel text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status,
                                    last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999927900', p_tel, 'Cliente 279',
          'a0000000-0000-4000-8000-000000027901'::uuid, 'aguardando_nos', now())
  returning id into v;
  insert into t279 values (p_chave, v);
  return v;
end $$;
create function pg_temp.dele(p_chave text, p_conv uuid, p_texto text) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               wa_message_id, created_at)
  values (p_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          p_texto, 'system', 'crm', 'wamid.PGTAP279.' || p_chave, now() - interval '20 seconds')
  returning id into v;
  insert into t279 values (p_chave, v);
  return v;
end $$;
-- As partes de texto da IA na conversa, na ordem, com a marca.
create function pg_temp.partes(p_conv uuid) returns table(id uuid, body text, depois boolean, enviar_em timestamptz)
language sql stable as $$
  select m.id, m.body, p.depois_das_fotos, p.enviar_em
    from public.messages m join public.ia_ritmo p on p.message_id = m.id
   where m.conversation_id = p_conv
   order by p.parte
$$;
create function pg_temp.pergunta(p_conv uuid) returns uuid language sql stable as $$
  select id from pg_temp.partes(p_conv) where depois
$$;
create function pg_temp.fotos(p_conv uuid) returns setof public.messages language sql stable as $$
  select * from public.messages
   where conversation_id = p_conv and author_kind = 'bot_ai' and type = 'image'::app.msg_type
   order by created_at
$$;

-- Resposta real (21/12/2026, conversa do lote 02 de Pipa).
create temp table textos(chave text primary key, t text);
insert into textos values
  ('real', 'Claro! Seguem as fotos, e a última é a planta com os 6 lotes. O lote 02 tem 1.072 m² e sai por R$ 268.000. Você pensa em construir para morar, para casa de praia ou como investimento?');
create function pg_temp.texto(p text) returns text language sql stable as $$ select t from textos where chave = p $$;
create function pg_temp.com_fotos(p_pronta boolean) returns jsonb language sql immutable as $$
  select jsonb_build_object('motivo', 'pgTAP 279',
           'fotos_pedidas', jsonb_build_object('codigo', 'PGT279A', 'de', 'PGT279A', 'pronta', p_pronta))
$$;

-- ---------------------------------------------------------------------
-- 1. O corte
-- ---------------------------------------------------------------------
select is(app.ia_ritmo_pergunta_final(pg_temp.texto('real')),
          array['Claro! Seguem as fotos, e a última é a planta com os 6 lotes. O lote 02 tem 1.072 m² e sai por R$ 268.000.',
                'Você pensa em construir para morar, para casa de praia ou como investimento?'],
          'a pergunta do fim sai da resposta real, inteira');
select is(app.ia_ritmo_pergunta_final('Seguem as fotos. Quer ver o lote de 1.241 m²?'),
          array['Seguem as fotos.', 'Quer ver o lote de 1.241 m²?'],
          'ponto sem espaço depois ("1.241 m²") não corta a pergunta');
select is(app.ia_ritmo_pergunta_final('Seguem as fotos. Quer falar com o Dr. Arthur?'), null,
          'abreviação ("Dr. Arthur") não vira corte');
select is(app.ia_ritmo_pergunta_final('Quer que eu te mande as fotos?'), null,
          'frase única não é cortada');
select is(app.ia_ritmo_pergunta_final('Seguem as fotos do terreno.'), null,
          'sem pergunta no fim, nada');

-- ---------------------------------------------------------------------
-- 2. A porta de fala: com as fotos, a pergunta sozinha no fim
-- ---------------------------------------------------------------------
select pg_temp.conversa('foto', '+5584988827901');
select pg_temp.dele('f1', pg_temp.id('foto'), 'Quero ver fotos e valores');
select is((public.ia_atendente_responder(pg_temp.id('foto'), pg_temp.id('f1'), pg_temp.texto('real'),
             pg_temp.com_fotos(true)) ->> 'ok')::boolean, true, 'a resposta com as fotos sai');
select is((select body from pg_temp.partes(pg_temp.id('foto')) order by enviar_em desc limit 1),
          'Você pensa em construir para morar, para casa de praia ou como investimento?',
          'a última parte é só a pergunta');
select is((select array_agg(depois order by enviar_em) from pg_temp.partes(pg_temp.id('foto'))),
          array[false, true], 'só a pergunta leva a marca');
select ok((select body like E'*Imova:*\nClaro! Seguem as fotos%R$ 268.000.' from pg_temp.partes(pg_temp.id('foto'))
            where not depois),
          'o resto vai antes, com a assinatura');
select is((select r.corpo from public.ia_respostas r where r.em_resposta_a = pg_temp.id('f1') and r.message_id is not null
            and not (r.detalhes ? 'album')),
          E'*Imova:*\n' || pg_temp.texto('real'), 'a resposta guarda o texto inteiro');

-- As cópias no balde das mensagens, como o worker faz.
insert into storage.objects (bucket_id, name)
select 'mensagens', 'ia/' || pg_temp.id('foto') || '/foto-' || g || '.jpg' from generate_series(1, 2) g;
select is((public.ia_atendente_mandar_fotos(pg_temp.id('foto'), pg_temp.id('f1'), 'PGT279A',
             array['ia/' || pg_temp.id('foto') || '/foto-1.jpg', 'ia/' || pg_temp.id('foto') || '/foto-2.jpg'])
             ->> 'ok')::boolean, true, 'as 2 fotos entram na fila');

-- ---------------------------------------------------------------------
-- 3. As fotos não esperam a pergunta; a pergunta espera as fotos
-- ---------------------------------------------------------------------
select is(app.wa_atraso_do_envio((select id from pg_temp.fotos(pg_temp.id('foto')) limit 1)),
          (select greatest(ceil(extract(epoch from (max(enviar_em) + interval '2 seconds' - now())))::int, 0)
             from pg_temp.partes(pg_temp.id('foto')) where not depois),
          'a foto espera só o texto antes da pergunta, mais 2 s');
select ok(app.wa_atraso_do_envio((select id from pg_temp.fotos(pg_temp.id('foto')) limit 1))
            < app.wa_atraso_do_envio(pg_temp.pergunta(pg_temp.id('foto'))),
          'a foto fica pronta antes da pergunta');
select ok(app.ia_pergunta_espera_as_fotos(pg_temp.pergunta(pg_temp.id('foto'))),
          'com foto na fila, a pergunta espera');
select ok(not app.ia_pergunta_espera_as_fotos((select id from pg_temp.partes(pg_temp.id('foto')) where not depois)),
          'a parte sem marca não espera nada');

-- ---------------------------------------------------------------------
-- 4. A entrega
-- ---------------------------------------------------------------------
-- O worker enfileira o que está pendente (public.wa_saida_enfileirar_pendentes).
select public.wa_saida_enfileirar_pendentes();
select is((select count(*)::int from pgmq.q_wa_outbound q
            where (q.message ->> 'conversation_id')::uuid = pg_temp.id('foto')), 4,
          'texto, pergunta e 2 fotos na fila de saída');
-- Só esta conversa à vista, e já na hora.
update pgmq.q_wa_outbound set vt = now() + interval '1 hour'
 where (message ->> 'conversation_id')::uuid is distinct from pg_temp.id('foto');
update pgmq.q_wa_outbound set vt = now() - interval '1 second'
 where (message ->> 'conversation_id')::uuid = pg_temp.id('foto');
create temp table lote279 as select public.wa_saida_proximos(50) as l;
select ok(not exists (select 1 from lote279, jsonb_array_elements(l -> 'itens') i
                       where (i ->> 'message_id')::uuid = pg_temp.pergunta(pg_temp.id('foto'))),
          'a pergunta não sai junto com as fotos');
select ok(exists (select 1 from lote279, jsonb_array_elements(l -> 'recusados') i
                   where (i ->> 'message_id')::uuid = pg_temp.pergunta(pg_temp.id('foto'))
                     and i ->> 'motivo' = 'espera_as_fotos' and i ->> 'acao' = 'adiado'),
          'ela volta para a fila: adiada, "espera_as_fotos"');
select is((select count(*)::int from lote279, jsonb_array_elements(l -> 'itens') i
            where (i ->> 'conversation_id')::uuid = pg_temp.id('foto')), 3,
          'o texto e as 2 fotos saem');
select ok((select q.vt > now() from pgmq.q_wa_outbound q
            where (q.message ->> 'message_id')::uuid = pg_temp.pergunta(pg_temp.id('foto'))),
          'e a pergunta só volta a ser lida daqui a pouco');
select is((select status from public.messages where id = pg_temp.pergunta(pg_temp.id('foto'))),
          'queued'::app.msg_status, 'sem falha nem cancelamento');

-- A última foto acabou de sair: ainda 3 s de folga.
update public.messages set status = 'sent'::app.msg_status, sent_at = now()
 where conversation_id = pg_temp.id('foto') and type = 'image'::app.msg_type;
select ok(app.ia_pergunta_espera_as_fotos(pg_temp.pergunta(pg_temp.id('foto'))),
          'a última foto saiu agora: a pergunta espera mais um pouco');
update public.messages set sent_at = now() - interval '10 seconds'
 where conversation_id = pg_temp.id('foto') and type = 'image'::app.msg_type;
select ok(not app.ia_pergunta_espera_as_fotos(pg_temp.pergunta(pg_temp.id('foto'))),
          'as fotos saíram: a pergunta sai');
-- Teto: foto presa na fila não segura a pergunta para sempre.
update public.messages set status = 'queued'::app.msg_status, sent_at = null
 where conversation_id = pg_temp.id('foto') and type = 'image'::app.msg_type;
update public.ia_ritmo set enviar_em = now() - interval '4 minutes'
 where message_id = pg_temp.pergunta(pg_temp.id('foto'));
select ok(not app.ia_pergunta_espera_as_fotos(pg_temp.pergunta(pg_temp.id('foto'))),
          '3 minutos depois da hora dela, a pergunta sai mesmo com foto na fila');

-- ---------------------------------------------------------------------
-- 2b. Sem as fotos, nada muda
-- ---------------------------------------------------------------------
select pg_temp.conversa('sem', '+5584988827902');
select pg_temp.dele('s1', pg_temp.id('sem'), 'Quanto custa?');
select public.ia_atendente_responder(pg_temp.id('sem'), pg_temp.id('s1'), pg_temp.texto('real'));
select is((select array_agg(body order by enviar_em) from pg_temp.partes(pg_temp.id('sem'))),
          (select array_agg(case when i = 1 then E'*Imova:*\n' || p else p end order by i)
             from unnest(app.ia_ritmo_partes(pg_temp.texto('real'))) with ordinality as x(p, i)),
          'sem fotos, as partes são as de sempre');
select ok((select not bool_or(depois) from pg_temp.partes(pg_temp.id('sem'))), 'e nenhuma marca');

select pg_temp.conversa('nao_foi', '+5584988827903');
select pg_temp.dele('n1', pg_temp.id('nao_foi'), 'Fotos?');
select public.ia_atendente_responder(pg_temp.id('nao_foi'), pg_temp.id('n1'), pg_temp.texto('real'),
                                     pg_temp.com_fotos(false));
select ok((select not bool_or(depois) from pg_temp.partes(pg_temp.id('nao_foi'))),
          'fotos pedidas que não vão (pronta = false): nenhuma marca');

-- ---------------------------------------------------------------------
-- 5. A hora da janela no aviso de espera
-- ---------------------------------------------------------------------
-- A janela é a última mensagem do cliente + 24 h (app.conversations_before_write).
update public.conversations set last_inbound_at = '2026-12-20 18:45-03' where id = pg_temp.id('sem');
select is(app.espera_janela_aviso(pg_temp.id('sem'), '2026-12-21 13:00-03'), ' · janela fecha hoje 18h45',
          'mesmo dia: "hoje" e a hora');
select is(app.espera_janela_aviso(pg_temp.id('sem'), '2026-12-20 19:00-03'), ' · janela fecha amanhã 18h45',
          'dia seguinte: "amanhã"');
select is(app.espera_janela_aviso(pg_temp.id('sem'), '2026-12-21 18:45-03'), ' · janela de 24 h fechada',
          'passou da hora: fechada');
update public.conversations set last_inbound_at = null where id = pg_temp.id('sem');
select is(app.espera_janela_aviso(pg_temp.id('sem'), '2026-12-21 13:00-03'), '',
          'sem janela: nada no aviso');

select * from finish();
rollback;
