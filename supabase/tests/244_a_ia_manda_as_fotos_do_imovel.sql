-- =====================================================================
-- pgTAP — A IA que atende manda as fotos do imóvel quando o cliente pede
-- (migração 20261208210000, Imova)
--
-- Prova:
--   1. só os imóveis de `ia.fotos_do_imovel` têm fotos para a IA; o código pedido
--      pode mandar as fotos de outro anúncio (TE0008 → as do TE0007); até 10, na
--      ordem do anúncio; código fora da lista, que não existe ou sem foto: nulo;
--   2. as fotos só saem depois do texto daquela resposta, todas, uma por mensagem,
--      sem legenda, em fila, como imagens da IA, cada uma com a sua linha em
--      `ia_respostas` (detalhes.foto e detalhes.album), fora do teto de falas do robô;
--   3. as travas: imóvel não liberado, lista vazia ou grande demais, arquivo repetido,
--      fora da pasta da conversa ou que não existe, mensagem nova do cliente, IA
--      desligada; e as fotos do mesmo anúncio não vão duas vezes na conversa, nem
--      pedidas pelo outro código;
--   4. a IA lê cada foto que mandou como "[foto do anúncio X que você mandou]";
--   5. o álbum conta como uma fala no teto por hora;
--   6. a porteira: foto sem legenda e sem a linha do álbum continua recusada; a recusa
--      no meio do álbum desfaz as fotos anteriores (todas ou nenhuma);
--   7. só o worker (service_role) chama as portas.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 244 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(46);

insert into public.allowed_users (email, role, note) values ('g244@teste.local', 'gestor', 'pgTAP 244');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024401'::uuid, 'g244@teste.local', '{"full_name":"Gil Gestor"}');

update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584999924400"')
 where key = 'whatsapp.envio';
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
        '{"ligada": true, "modo": "clientes", "assinatura": "Imova", "espera_seg": 15,
          "teto_por_hora": 20, "conversas_de_teste": []}'::jsonb,
        'pgTAP 244');
-- O freio do pingue-pongue fica de fora: no teste o cliente responde no mesmo segundo.
delete from public.app_settings where key = 'whatsapp.robo_teto';
insert into public.app_settings (key, value, description)
values ('whatsapp.robo_teto',
        '{"falas_por_conversa": 6, "janela_horas": 24, "pingue_pongue_seguidas": 99,
          "pingue_pongue_segundos": 20, "repeticoes_iguais": 99, "repeticoes_minutos": 10,
          "fusivel_por_hora": 1000}'::jsonb,
        'pgTAP 244');

-- A lista do teste: B (o mesmo terreno) manda as fotos de A; X aponta para um anúncio
-- que não existe; D tem 12 fotos.
delete from public.app_settings where key = 'ia.fotos_do_imovel';
insert into public.app_settings (key, value, description)
values ('ia.fotos_do_imovel',
        '{"PGT244A": "PGT244A", "PGT244B": "PGT244A", "PGT244X": "NAOEXISTE",
          "PGT244D": "PGT244D", "PGT244S": "PGT244S"}'::jsonb,
        'pgTAP 244');

create temp table t244(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t244 where chave = p_chave
$$;
create function pg_temp.chega(p_texto text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
  values (pg_temp.id('conversa'), 'in'::app.msg_direction, 'text'::app.msg_type,
          'received'::app.msg_status, p_texto, 'system', 'crm', clock_timestamp())
  returning id into v;
  return v;
end $$;

insert into public.anuncios (codigo, titulo) values
  ('PGT244A', 'Terreno de 1.338 m² em Pipa'),
  ('PGT244B', '3 terrenos de 2.000 m² em Pipa'),
  ('PGT244C', 'Casa que não está na lista'),
  ('PGT244D', 'Anúncio com 12 fotos'),
  ('PGT244S', 'Anúncio sem foto');
insert into t244 select 'anuncio_a', id from public.anuncios where codigo = 'PGT244A';
insert into public.anuncio_fotos (anuncio_id, caminho, posicao) values
  (pg_temp.id('anuncio_a'), 'pgt244/terceira.jpg', 3),
  (pg_temp.id('anuncio_a'), 'pgt244/capa.jpg', 1),
  (pg_temp.id('anuncio_a'), 'pgt244/segunda.jpg', 2);
insert into public.anuncio_fotos (anuncio_id, caminho, posicao)
select (select id from public.anuncios where codigo = 'PGT244C'), 'pgt244c/capa.jpg', 1;
insert into public.anuncio_fotos (anuncio_id, caminho, posicao)
select (select id from public.anuncios where codigo = 'PGT244D'), 'pgt244d/' || g || '.jpg', g
  from generate_series(1, 12) g;

-- A conversa do cliente, com a mensagem dele esperando resposta.
insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status)
values ('whatsapp'::app.channel, '+5584999924400', '+5584988824401', 'Lara Cliente',
        'a0000000-0000-4000-8000-000000024401'::uuid, 'aguardando_nos');
insert into t244 select 'conversa', id from public.conversations where peer_phone_e164 = '+5584988824401';
insert into t244 values ('m1', pg_temp.chega('Quero ver fotos e valores do terreno de 2.000 m²'));

-- As cópias no balde das mensagens, como o worker faz (na pasta da conversa).
create temp table c244(n int primary key, caminho text);
insert into c244
select g, 'ia/' || pg_temp.id('conversa') || '/foto-' || g || '.jpg' from generate_series(1, 11) g;
insert into storage.objects (bucket_id, name) select 'mensagens', caminho from c244;
insert into storage.objects (bucket_id, name) values ('mensagens', 'ia/outra-conversa/foto.jpg');
create function pg_temp.copias(p_ate int) returns text[] language sql stable as $$
  select array_agg(caminho order by n) from c244 where n <= p_ate
$$;

-- ---------------------------------------------------------------------
-- 1. As fotos de cada imóvel
-- ---------------------------------------------------------------------
select is(public.ia_atendente_fotos_do_imovel('PGT244B') -> 'caminhos',
          '["pgt244/capa.jpg", "pgt244/segunda.jpg", "pgt244/terceira.jpg"]'::jsonb,
          'o TE0008 do teste manda as fotos do outro anúncio, na ordem dele');
select is(public.ia_atendente_fotos_do_imovel('pgt244b') ->> 'codigo' || ' → '
            || (public.ia_atendente_fotos_do_imovel('pgt244b') ->> 'fotos_de'),
          'PGT244B → PGT244A', 'o código vale sem diferença de maiúscula e diz de quem são as fotos');
select is(public.ia_atendente_fotos_do_imovel('PGT244C'), null, 'imóvel fora da lista: nulo, mesmo com foto');
select is(public.ia_atendente_fotos_do_imovel('PGT244X'), null, 'apontado para anúncio que não existe: nulo');
select is(public.ia_atendente_fotos_do_imovel('PGT244S'), null, 'anúncio sem foto: nulo');
select is(public.ia_atendente_fotos_do_imovel(null), null, 'sem código: nulo');
select is(jsonb_array_length(public.ia_atendente_fotos_do_imovel('PGT244D') -> 'caminhos'), 10,
          'no máximo 10 fotos');
select is(public.ia_atendente_fotos_que_manda(),
          '[{"codigo": "PGT244A", "quantas": 3, "fotos_de": "PGT244A"},
            {"codigo": "PGT244B", "quantas": 3, "fotos_de": "PGT244A"},
            {"codigo": "PGT244D", "quantas": 10, "fotos_de": "PGT244D"}]'::jsonb,
          'a lista para a IA: só os liberados que existem e têm foto');

-- ---------------------------------------------------------------------
-- 2. As fotos vêm depois do texto
-- ---------------------------------------------------------------------
select is(public.ia_atendente_fotos_do_imovel('PGT244B', pg_temp.id('conversa')) ->> 'ja_mandadas', 'false',
          'com a conversa, diz que as fotos ainda não foram nela');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            pg_temp.copias(3)) ->> 'motivo',
          'sem_texto_antes', 'sem o texto da resposta, as fotos não saem');
select is((public.ia_atendente_responder(pg_temp.id('conversa'), pg_temp.id('m1'),
             'Os terrenos de 2.000 m² estão por R$ 500.000 cada. Seguem as fotos do terreno.') ->> 'ok')::boolean,
          true, 'o texto sai primeiro');

-- ---------------------------------------------------------------------
-- 3. As travas
-- ---------------------------------------------------------------------
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244C',
            pg_temp.copias(3)) ->> 'motivo', 'fotos_nao_liberadas', 'imóvel fora da lista: recusa');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            '{}'::text[]) ->> 'motivo', 'sem_fotos', 'lista vazia: recusa');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            pg_temp.copias(11)) ->> 'motivo', 'fotos_demais', 'mais de 10 fotos: recusa');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            pg_temp.copias(2) || pg_temp.copias(1)) ->> 'motivo', 'arquivo_repetido', 'arquivo repetido: recusa');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            pg_temp.copias(2) || 'ia/outra-conversa/foto.jpg'::text) ->> 'motivo', 'arquivo_nao_existe',
          'arquivo de outra conversa: recusa');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            pg_temp.copias(2) || ('ia/' || pg_temp.id('conversa') || '/nao-subiu.jpg')) ->> 'motivo',
          'arquivo_nao_existe', 'arquivo que não está no balde: recusa');
update public.app_settings set value = value || '{"ligada": false}'::jsonb where key = 'ia.atendente';
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            pg_temp.copias(3)) ->> 'motivo', 'ia_nao_atende', 'IA desligada: nenhuma foto sai');
update public.app_settings set value = value || '{"ligada": true}'::jsonb where key = 'ia.atendente';
select is((select count(*) from public.messages
            where conversation_id = pg_temp.id('conversa') and type = 'image'::app.msg_type)::int, 0,
          'nenhuma recusa pôs foto na fila');

-- ---------------------------------------------------------------------
-- 2 (continuação). As fotos saem
-- ---------------------------------------------------------------------
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'pgt244b',
            pg_temp.copias(3), '{"motivo": "teste"}'::jsonb) - 'mensagens',
          '{"ok": true, "codigo": "PGT244B", "total": 3, "fotos_de": "PGT244A"}'::jsonb,
          'com o texto já enviado, as 3 fotos saem');
select is((select count(*) from public.messages m
            where m.conversation_id = pg_temp.id('conversa') and m.type = 'image'::app.msg_type
              and m.body is null and m.author_kind = 'bot_ai' and m.status = 'queued'::app.msg_status
              and m.media_mime = 'image/jpeg')::int, 3,
          'três imagens da IA em fila, sem legenda');
select is((select array_agg(m.media_path order by (r.detalhes -> 'album' ->> 'n')::int)
             from public.ia_respostas r join public.messages m on m.id = r.message_id
            where r.conversation_id = pg_temp.id('conversa') and r.detalhes ? 'album'),
          pg_temp.copias(3), 'cada foto é a cópia da sua posição');
-- Só pela hora, como a varredura da fila (`wa_saida_enfileirar_pendentes`) e a conversa no
-- CRM ordenam: com a mesma hora para todas, a ordem seria a do acaso.
select is((select array_agg(m.media_path order by m.created_at)
             from public.messages m
            where m.conversation_id = pg_temp.id('conversa') and m.type = 'image'::app.msg_type),
          pg_temp.copias(3), 'pela hora, as fotos estão na ordem do anúncio (é a ordem da fila e da tela)');
select is((select count(distinct m.created_at)::int from public.messages m
            where m.conversation_id = pg_temp.id('conversa') and m.type = 'image'::app.msg_type),
          3, 'cada foto tem a sua hora, nenhuma empatada');
select ok((select bool_and(m_foto.created_at >= m_texto.created_at)
             from public.messages m_texto, public.messages m_foto
            where m_texto.conversation_id = pg_temp.id('conversa') and m_texto.type = 'text'::app.msg_type
              and m_texto.direction = 'out'::app.msg_direction
              and m_foto.conversation_id = pg_temp.id('conversa') and m_foto.type = 'image'::app.msg_type),
          'as fotos entram na fila depois do texto');
select is((select r.corpo || ' | ' || (r.detalhes ->> 'foto') || ' | ' || (r.detalhes -> 'album')::text
                  || ' | ' || (r.detalhes ->> 'motivo')
             from public.ia_respostas r
            where r.conversation_id = pg_temp.id('conversa') and r.detalhes -> 'album' ->> 'n' = '2'),
          '[foto 2 de 3 do anúncio PGT244A] | PGT244A | {"n": 2, "de": "PGT244A", "total": 3, "pedido": "PGT244B"} | teste',
          'cada foto tem a sua linha, com o anúncio das fotos, o pedido e a posição');
select is(public.ia_atendente_fotos_do_imovel('PGT244A', pg_temp.id('conversa')) ->> 'ja_mandadas', 'true',
          'depois do álbum, as fotos do mesmo anúncio constam como mandadas, pedidas por qualquer dos dois códigos');
select is(app.wa_bot_falas(pg_temp.id('conversa'), now() - interval '1 day'), 0,
          'as fotos da IA não contam no teto de falas do robô');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244B',
            pg_temp.copias(3)) ->> 'motivo', 'foto_ja_mandada', 'um álbum por mensagem do cliente');

-- ---------------------------------------------------------------------
-- 4. A IA vê as fotos que mandou
-- ---------------------------------------------------------------------
select is((select count(*) from jsonb_array_elements(public.ia_entrada_do_atendente(pg_temp.id('conversa')) -> 'mensagens') x
            where x ->> 'de' = 'ia' and x ->> 'texto' = '[foto do anúncio PGT244A que você mandou]')::int, 3,
          'a IA lê cada foto que mandou, com o código do anúncio das fotos');

-- ---------------------------------------------------------------------
-- 3 (continuação). Mensagem nova e as mesmas fotos pedidas de novo
-- ---------------------------------------------------------------------
insert into t244 values ('m2', pg_temp.chega('E as fotos do de 1.338 m²?'));
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m1'), 'PGT244A',
            pg_temp.copias(3)) ->> 'motivo', 'chegou_mensagem_nova',
          'o cliente escreveu de novo: as fotos velhas não saem');
select is((public.ia_atendente_responder(pg_temp.id('conversa'), pg_temp.id('m2'),
             'As fotos são as mesmas: é o mesmo terreno, só muda a metragem.') ->> 'ok')::boolean,
          true, 'a resposta ao segundo pedido sai');
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa'), pg_temp.id('m2'), 'PGT244A',
            array[(select caminho from c244 where n = 4), (select caminho from c244 where n = 5)]) ->> 'motivo',
          'fotos_ja_mandadas', 'as fotos do mesmo anúncio não vão de novo, nem pedidas pelo outro código');

-- ---------------------------------------------------------------------
-- 5. O álbum conta como uma fala no teto por hora
-- ---------------------------------------------------------------------
-- Já saíram: o 1º texto, 3 fotos e o 2º texto. Contando o álbum como uma fala, são 3.
update public.app_settings set value = jsonb_set(value, '{teto_por_hora}', '4') where key = 'ia.atendente';
insert into t244 values ('m3', pg_temp.chega('Tem escritura?'));
select is((public.ia_atendente_responder(pg_temp.id('conversa'), pg_temp.id('m3'),
             'Tem, sim: escritura pública.') ->> 'ok')::boolean,
          true, 'com teto 4 e três falas contadas, o texto ainda sai (as 3 fotos valem uma)');
insert into t244 values ('m4', pg_temp.chega('Ok, obrigada'));
select is(public.ia_atendente_responder(pg_temp.id('conversa'), pg_temp.id('m4'), 'De nada!') ->> 'motivo',
          'teto_por_hora', 'na quarta fala contada, o teto vale');
update public.app_settings set value = jsonb_set(value, '{teto_por_hora}', '20') where key = 'ia.atendente';
select ok(pg_get_functiondef('app.ia_atendente_dizer'::regproc) like '%O álbum de fotos conta como uma fala%'
          and pg_get_functiondef('public.ia_atendente_mostrar_foto(uuid,uuid,text,text,text,jsonb,bigint,text)'::regprocedure)
                like '%O álbum de fotos conta como uma fala%',
          'as portas do texto e da foto de capa contam o álbum como uma fala');

-- ---------------------------------------------------------------------
-- 6. A porteira
-- ---------------------------------------------------------------------
select throws_ok(
  $$insert into public.messages (conversation_id, direction, type, status, body, media_path, media_mime, author_kind, origin)
    values (pg_temp.id('conversa'), 'out', 'image', 'queued', null,
            'ia/outra-conversa/foto.jpg', 'image/jpeg', 'bot_ai', 'crm')$$,
  '42501', null,
  'foto da IA sem legenda e sem a linha do álbum continua recusada');
select is(app.ia_atendente_autoriza(pg_temp.id('conversa'), null), false,
          'sem a linha do álbum na transação, corpo nulo não é autorizado');

-- Todas ou nenhuma: o fusível do robô deixa passar só duas das três fotos.
insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status)
values ('whatsapp'::app.channel, '+5584999924400', '+5584988824402', 'Rui Cliente',
        'a0000000-0000-4000-8000-000000024401'::uuid, 'aguardando_nos');
insert into t244 select 'conversa2', id from public.conversations where peer_phone_e164 = '+5584988824402';
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, created_at)
values (pg_temp.id('conversa2'), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
        'Manda as fotos?', 'system', 'crm', clock_timestamp());
insert into t244 select 'r1', id from public.messages where conversation_id = pg_temp.id('conversa2');
insert into storage.objects (bucket_id, name)
select 'mensagens', 'ia/' || pg_temp.id('conversa2') || '/foto-' || g || '.jpg' from generate_series(1, 3) g;
select is((public.ia_atendente_responder(pg_temp.id('conversa2'), pg_temp.id('r1'), 'Claro! Seguem as fotos.') ->> 'ok')::boolean,
          true, 'o texto da segunda conversa sai');
update public.app_settings
   set value = jsonb_set(value, '{fusivel_por_hora}',
                         to_jsonb((select count(*) from public.messages m
                                    where m.direction = 'out' and m.author_kind in ('bot_fixed', 'bot_ai')
                                      and m.status <> 'failed'
                                      and coalesce(m.sent_at, m.created_at) > now() - interval '1 hour') + 2))
 where key = 'whatsapp.robo_teto';
select is(public.ia_atendente_mandar_fotos(pg_temp.id('conversa2'), pg_temp.id('r1'), 'PGT244A',
            array(select 'ia/' || pg_temp.id('conversa2') || '/foto-' || g || '.jpg' from generate_series(1, 3) g)) ->> 'motivo',
          'porteira', 'a terceira foto bate no fusível: a porteira recusa');
select is((select count(*) from public.messages
            where conversation_id = pg_temp.id('conversa2') and type = 'image'::app.msg_type)::int, 0,
          'e nenhuma das três fica na fila (todas ou nenhuma)');
select is((select r.detalhes ->> 'quis' || '/' || (r.detalhes ->> 'fotos_de') || '/' || r.acao
             from public.ia_respostas r
            where r.conversation_id = pg_temp.id('conversa2') and r.detalhes ->> 'quis' = 'fotos'),
          'fotos/PGT244A/nao_respondeu', 'fica o registro do porquê');
update public.app_settings set value = jsonb_set(value, '{fusivel_por_hora}', '1000') where key = 'whatsapp.robo_teto';

-- ---------------------------------------------------------------------
-- 7. Só o worker chama as portas
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('authenticated',
            'public.ia_atendente_mandar_fotos(uuid,uuid,text,text[],jsonb,bigint,text)', 'execute')
          and not has_function_privilege('anon',
            'public.ia_atendente_mandar_fotos(uuid,uuid,text,text[],jsonb,bigint,text)', 'execute'),
          'a porta das fotos não é da tela');
select ok(not has_function_privilege('authenticated', 'public.ia_atendente_fotos_do_imovel(text,uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.ia_atendente_fotos_que_manda()', 'execute'),
          'nem as listas das fotos');
select ok(has_function_privilege('service_role',
            'public.ia_atendente_mandar_fotos(uuid,uuid,text,text[],jsonb,bigint,text)', 'execute')
          and has_function_privilege('service_role', 'public.ia_atendente_fotos_do_imovel(text,uuid)', 'execute')
          and has_function_privilege('service_role', 'public.ia_atendente_fotos_que_manda()', 'execute'),
          'o worker chama as três');
select ok(obj_description('public.ia_atendente_mandar_fotos(uuid,uuid,text,text[],jsonb,bigint,text)'::regprocedure, 'pg_proc')
            like '%fotos do imóvel%',
          'a porta conta o que faz');

select * from finish();
rollback;
