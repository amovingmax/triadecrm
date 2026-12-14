-- =====================================================================
-- pgTAP — A IA escreve no ritmo de gente (migração 20261214150000)
--
-- Pedido do dono (14/12/2026): resposta longa demora mais e vai em partes,
-- curta sai mais rápido, com "digitando…". Este arquivo prova:
--
--   1. O corte: curta fica inteira; média em 2; longa em 3, no fim da frase,
--      sem partir "Dr. Arthur" nem um link;
--   2. A porta de fala grava as partes (assinatura só na 1ª), uma resposta só
--      em ia_respostas, a hora de cada parte e o "digitando…";
--   3. A fila de saída segura cada parte até a hora; a foto espera a última;
--   4. O cliente escreveu no meio: o que não saiu é cancelado e a conversa
--      volta para a fila; resposta com decisão sai inteira; gente do time
--      cancela tudo;
--   5. Desligado, volta a ser uma mensagem só, na hora.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 261 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(39);

insert into public.allowed_users (email, role, note) values
  ('h261.g@teste.local', 'gestor', 'pgTAP 261');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000026101'::uuid, 'h261.g@teste.local', '{"full_name":"Gil Gestor"}');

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
        'pgTAP 261');

create temp table t261(chave text primary key, valor uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select valor from t261 where chave = p_chave
$$;
create function pg_temp.conversa(p_chave text, p_tel text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, assignee_id, status,
                                    last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999926100', p_tel, 'Cliente 261',
          'a0000000-0000-4000-8000-000000026101'::uuid, 'aguardando_nos', now())
  returning id into v;
  insert into t261 values (p_chave, v);
  return v;
end $$;
create function pg_temp.dele(p_chave text, p_conv uuid, p_seg int, p_texto text) returns uuid
language plpgsql as $$
declare v uuid;
begin
  insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                               wa_message_id, created_at)
  values (p_conv, 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          p_texto, 'system', 'crm', 'wamid.PGTAP261.' || p_chave, now() - make_interval(secs => p_seg))
  returning id into v;
  insert into t261 values (p_chave, v);
  return v;
end $$;
-- As mensagens da IA na conversa, na ordem.
create function pg_temp.da_ia(p_conv uuid) returns setof public.messages language sql stable as $$
  select * from public.messages
   where conversation_id = p_conv and author_kind = 'bot_ai' and type = 'text'::app.msg_type
   order by created_at, id
$$;
create function pg_temp.na_fila(p_conv uuid, p_msg uuid) returns boolean language sql stable as $$
  select exists (select 1 from pgmq.q_ai_jobs q
                  where q.message ->> 'purpose' = 'draft_reply'
                    and (q.message ->> 'conversation_id')::uuid = p_conv
                    and (q.message ->> 'message_id')::uuid = p_msg)
$$;

-- Respostas reais da IA (conversas desde 30/11/2026).
create temp table textos(chave text primary key, t text);
insert into textos values
  ('curta', 'Vou verificar sobre o IPTU e te retorno.'),
  ('media', 'Olá, tudo bem? Temos uma sala comercial de 19 m² para aluguel no Brisa Mall, em Ponta Negra, com banheiro e acesso direto pela Av. Roberto Freire. O aluguel é R$ 1.600 por mês, com condomínio à parte.'),
  ('longa', 'O terreno não tem escritura pública. Ele tem posse mansa e pacífica, que permite tirar a escritura no cartório. O proprietário tem a posse há mais de 18 anos, e o dono anterior teve por mais de 20 anos, sempre sem contestação. Os vizinhos que compraram nessa mesma área já deram entrada no cartório e já receberam a escritura pública. Indicamos o Dr. Arthur, advogado especialista em Pipa, que cuida da documentação e da entrada no cartório. Se quiser, coloco você em contato com ele.');
create function pg_temp.texto(p text) returns text language sql stable as $$ select t from textos where chave = p $$;

-- ---------------------------------------------------------------------
-- 1. O corte
-- ---------------------------------------------------------------------
select is(app.ia_ritmo_partes(pg_temp.texto('curta')), array[pg_temp.texto('curta')],
          'resposta curta fica numa mensagem só');
select is(app.ia_ritmo_partes(pg_temp.texto('media')),
          array['Olá, tudo bem? Temos uma sala comercial de 19 m² para aluguel no Brisa Mall, em Ponta Negra, com banheiro e acesso direto pela Av. Roberto Freire.',
                'O aluguel é R$ 1.600 por mês, com condomínio à parte.'],
          'média (200 letras) vai em 2, no fim da frase, sem partir "Av. Roberto Freire"');
select is(app.ia_ritmo_partes(pg_temp.texto('longa')),
          array['O terreno não tem escritura pública. Ele tem posse mansa e pacífica, que permite tirar a escritura no cartório.',
                'O proprietário tem a posse há mais de 18 anos, e o dono anterior teve por mais de 20 anos, sempre sem contestação. Os vizinhos que compraram nessa mesma área já deram entrada no cartório e já receberam a escritura pública.',
                'Indicamos o Dr. Arthur, advogado especialista em Pipa, que cuida da documentação e da entrada no cartório. Se quiser, coloco você em contato com ele.'],
          'longa (490 letras) vai em 3, do mesmo tamanho, sem partir "Dr. Arthur"');
select ok((select bool_and(p like '%https://calendly.com/imova/visita-no-imovel?x=1.2%')
             from unnest(app.ia_ritmo_partes(
               'Para marcar a conversa, é só escolher o melhor horário na agenda: https://calendly.com/imova/visita-no-imovel?x=1.2. Lá aparecem os dias livres desta semana e da próxima. Se nenhum horário servir, me diga qual dia fica melhor para você e eu vejo com a equipe.')) p
            where p like '%calendly%'),
          'o link sai inteiro numa parte só');
select is(cardinality(app.ia_ritmo_partes(repeat('Uma frase de exemplo com umas quarenta letras. ', 25))), 3,
          'nunca mais de 3 partes');
select is(app.ia_ritmo_partes(repeat('palavra ', 60)), array[btrim(repeat('palavra ', 60))],
          'texto longo sem fim de frase não é partido');
select is(app.ia_ritmo_partes(''), array[]::text[], 'texto vazio não tem parte');
select is(app.ia_ritmo_partes('Temos a casa na Av. Estrela do Mar, em Ponta Negra, com 4 quartos, 1 suíte e 3 vagas, e o ponto comercial vem junto. É a nossa casa perto da Rota do Sol, com 450 m² de área construída.', 120, 3),
          array['Temos a casa na Av. Estrela do Mar, em Ponta Negra, com 4 quartos, 1 suíte e 3 vagas, e o ponto comercial vem junto.',
                'É a nossa casa perto da Rota do Sol, com 450 m² de área construída.'],
          'frase que começa com letra acentuada também é lugar de corte');

-- ---------------------------------------------------------------------
-- 2. A porta de fala grava as partes
-- ---------------------------------------------------------------------
select pg_temp.conversa('longa', '+5584988826101');
select pg_temp.dele('l1', pg_temp.id('longa'), 20, 'Tem escritura pública?');
select is((public.ia_atendente_responder(pg_temp.id('longa'), pg_temp.id('l1'), pg_temp.texto('longa')) ->> 'partes')::int,
          3, 'a resposta longa sai em 3 mensagens');
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('longa'))), 3, 'são 3 mensagens na fila');
select ok((select bool_and(status = 'queued'::app.msg_status) from pg_temp.da_ia(pg_temp.id('longa'))),
          'todas em fila');
select ok((select body like E'*Imova:*\nO terreno não tem escritura%' from pg_temp.da_ia(pg_temp.id('longa')) limit 1),
          'a primeira leva a assinatura');
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('longa')) where body like '%*Imova:*%'), 1,
          'só a primeira leva a assinatura');
select is((select count(*)::int from public.ia_respostas r where r.em_resposta_a = pg_temp.id('l1')), 1,
          'uma resposta só em ia_respostas (o teto por hora conta uma)');
select is((select r.corpo from public.ia_respostas r where r.em_resposta_a = pg_temp.id('l1')),
          E'*Imova:*\n' || pg_temp.texto('longa'), 'a resposta guarda o texto inteiro');
select is((select r.message_id from public.ia_respostas r where r.em_resposta_a = pg_temp.id('l1')),
          (select id from pg_temp.da_ia(pg_temp.id('longa')) limit 1), 'ligada à primeira mensagem');
select is((select array_agg(p.parte order by m.created_at, m.id) from public.ia_ritmo p
             join public.messages m on m.id = p.message_id where p.conversation_id = pg_temp.id('longa')),
          array[1, 2, 3], 'cada parte com a sua hora, na ordem');
-- A primeira conta da mensagem do cliente (20 s atrás) + 15 s de espera + 2 s de leitura.
select ok((select p.enviar_em between now() - interval '3 seconds' + make_interval(secs => p.digitar_s)
                                  and now() - interval '3 seconds' + make_interval(secs => p.digitar_s)
             from public.ia_ritmo p where p.conversation_id = pg_temp.id('longa') and p.parte = 1),
          'a 1ª parte sai na hora do cliente + espera + leitura + digitação');
select ok((select bool_and(p.digitar_s between 5 and 25) from public.ia_ritmo p
            where p.conversation_id = pg_temp.id('longa')),
          'cada parte leva de 5 a 25 s');
select ok((select bool_and(p2.enviar_em = p1.enviar_em + interval '2 seconds' + make_interval(secs => p2.digitar_s))
             from public.ia_ritmo p1 join public.ia_ritmo p2
               on p2.conversation_id = p1.conversation_id and p2.parte = p1.parte + 1
            where p1.conversation_id = pg_temp.id('longa')),
          'entre as partes: 2 s de pausa e a digitação da seguinte');
select is((select count(*)::int from public.wa_acoes a
            where a.conversation_id = pg_temp.id('longa') and a.tipo = 'digitando' and a.chave like 'ia_ritmo:%'),
          3, '"digitando…" antes de cada parte');
select ok((select a.pedida_em > now() + interval '20 seconds' from public.wa_acoes a
             join public.ia_ritmo p on a.chave = 'ia_ritmo:' || p.message_id
            where p.conversation_id = pg_temp.id('longa') and p.parte = 3),
          'o da 3ª parte é marcado para depois (o worker não o descarta antes da hora)');

-- ---------------------------------------------------------------------
-- 3. A fila de saída segura cada parte
-- ---------------------------------------------------------------------
select ok((select bool_and(abs(app.wa_atraso_do_envio(p.message_id)
                               - ceil(extract(epoch from (p.enviar_em - now())))) <= 0)
             from public.ia_ritmo p where p.conversation_id = pg_temp.id('longa')),
          'cada parte fica na fila até a hora dela');
-- Uma foto da IA depois do texto (as fotos do anúncio entram depois, em outra porta).
insert into public.ia_respostas (conversation_id, em_resposta_a, corpo, acao, detalhes)
values (pg_temp.id('longa'), pg_temp.id('l1'), '[foto 1 de 1 do anúncio TE0007]', 'respondeu',
        '{"foto": "TE0007", "album": {"de": "TE0007", "n": 1, "total": 1}}');
insert into public.messages (conversation_id, direction, type, status, body, media_path, media_mime,
                             author_kind, origin, created_at)
values (pg_temp.id('longa'), 'out'::app.msg_direction, 'image'::app.msg_type, 'queued'::app.msg_status,
        null, 'ia/x/foto.jpg', 'image/jpeg', 'bot_ai', 'crm', clock_timestamp());
select is(app.wa_atraso_do_envio((select id from public.messages where conversation_id = pg_temp.id('longa')
                                     and type = 'image'::app.msg_type)),
          (select ceil(extract(epoch from (max(p.enviar_em) + interval '2 seconds' - now())))::int
             from public.ia_ritmo p where p.conversation_id = pg_temp.id('longa')),
          'a foto espera a última parte sair, mais 2 s');
update public.ia_respostas set message_id = (select id from public.messages where conversation_id = pg_temp.id('longa')
                                                and type = 'image'::app.msg_type)
 where conversation_id = pg_temp.id('longa') and detalhes ? 'album';

-- Texto com link (o convite da agenda): vai inteiro.
select pg_temp.conversa('link', '+5584988826107');
select pg_temp.dele('k1', pg_temp.id('link'), 20, 'Podemos conversar?');
select public.ia_atendente_responder(pg_temp.id('link'), pg_temp.id('k1'),
  'Claro! Para marcar a conversa, é só escolher o melhor horário na agenda: https://calendly.com/imova/conversa. Lá aparecem os dias livres desta semana e da próxima. Se nenhum horário servir, me diga qual dia fica melhor para você e eu vejo com a equipe.');
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('link'))), 1,
          'texto com link vai numa mensagem só (o link fica com a frase que o apresenta)');

-- A curta: uma mensagem; o tempo que a IA levou pensando já contou.
select pg_temp.conversa('curta', '+5584988826102');
select pg_temp.dele('c1', pg_temp.id('curta'), 40, 'E o IPTU?');
select public.ia_atendente_responder(pg_temp.id('curta'), pg_temp.id('c1'), pg_temp.texto('curta'));
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('curta'))), 1, 'a curta é uma mensagem');
select is(app.wa_atraso_do_envio((select id from pg_temp.da_ia(pg_temp.id('curta')))), 0,
          'cliente esperou mais que a digitação: sai na hora');
select is((select count(*)::int from public.wa_acoes a where a.conversation_id = pg_temp.id('curta')
              and a.chave like 'ia_ritmo:%'), 0, 'e sem "digitando…" (não falta nada a escrever)');

-- ---------------------------------------------------------------------
-- 4. O cliente escreveu no meio
-- ---------------------------------------------------------------------
-- A 1ª parte já saiu; a 2ª e a 3ª ainda não.
update public.messages set status = 'sent'::app.msg_status, sent_at = now(),
                           wa_message_id = 'wamid.PGTAP261.saiu'
 where id = (select id from pg_temp.da_ia(pg_temp.id('longa')) limit 1);
select pg_temp.dele('l2', pg_temp.id('longa'), 0, 'Quanto custa o advogado?');
select is((select array_agg(m.status::text || ':' || coalesce(m.error_code, '') order by m.created_at, m.id)
             from pg_temp.da_ia(pg_temp.id('longa')) m),
          array['sent:', 'failed:cancelada', 'failed:cancelada'],
          'a parte que saiu fica; as que não saíram são canceladas');
select is((select count(*)::int from public.wa_acoes a
             join public.ia_ritmo p on a.chave = 'ia_ritmo:' || p.message_id
            where p.conversation_id = pg_temp.id('longa') and p.parte > 1 and a.estado = 'descartada'),
          2, 'o "digitando…" delas também');
-- 16 s depois (o relógio da transação não anda: a mensagem fica 16 s mais velha).
update public.messages set created_at = now() - interval '16 seconds' where id = pg_temp.id('l2');
update public.ia_ritmo set enviar_em = enviar_em - interval '16 seconds' where conversation_id = pg_temp.id('longa');
select app.ia_atendente_enfileirar(50);
select is(pg_temp.na_fila(pg_temp.id('longa'), pg_temp.id('l2')), true,
          'a nova mensagem entra na fila: a IA lê tudo e responde junto');
select ok(exists (select 1 from public.wa_acoes a where a.chave = 'ia_lendo:' || pg_temp.id('l2')),
          'e o cliente vê "digitando…" quando ela começa a ler');

-- Resposta que pediu decisão aos admins ("vou verificar"): sai inteira.
select pg_temp.conversa('decisao', '+5584988826103');
select pg_temp.dele('d1', pg_temp.id('decisao'), 20, 'Aceitam permuta?');
select public.ia_atendente_responder(pg_temp.id('decisao'), pg_temp.id('d1'), pg_temp.texto('media'),
                                     '{"decisao_pedida": "permuta"}'::jsonb);
select pg_temp.dele('d2', pg_temp.id('decisao'), 0, 'Por um apartamento');
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('decisao')) where status = 'queued'::app.msg_status),
          2, 'a resposta com decisão não é cancelada');

-- Alguém do time escreveu: a IA para.
select pg_temp.conversa('time', '+5584988826104');
select pg_temp.dele('t1', pg_temp.id('time'), 20, 'Tem escritura pública?');
select public.ia_atendente_responder(pg_temp.id('time'), pg_temp.id('t1'), pg_temp.texto('longa'));
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                             sent_by, wa_message_id, sent_at)
values (pg_temp.id('time'), 'out'::app.msg_direction, 'text'::app.msg_type, 'sent'::app.msg_status,
        'pgtap261 nossa', 'human', 'echo', 'a0000000-0000-4000-8000-000000026101'::uuid,
        'wamid.PGTAP261.nossa', now());
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('time')) where error_code = 'cancelada'), 3,
          'alguém do time escreveu: nenhuma parte da IA sai');

-- Reação não para a IA.
select pg_temp.conversa('reacao', '+5584988826105');
select pg_temp.dele('r1', pg_temp.id('reacao'), 20, 'Tem escritura pública?');
select public.ia_atendente_responder(pg_temp.id('reacao'), pg_temp.id('r1'), pg_temp.texto('longa'));
insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin, reage_a,
                             wa_message_id)
values (pg_temp.id('reacao'), 'in'::app.msg_direction, 'reaction'::app.msg_type, 'received'::app.msg_status,
        '👍', 'system', 'crm', (select id from pg_temp.da_ia(pg_temp.id('reacao')) limit 1), 'wamid.PGTAP261.r');
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('reacao')) where status = 'queued'::app.msg_status),
          3, 'reação do cliente não para a IA');

-- ---------------------------------------------------------------------
-- 5. Desligado
-- ---------------------------------------------------------------------
update public.app_settings set value = value || '{"ritmo": {"ligado": false}}'::jsonb where key = 'ia.atendente';
select pg_temp.conversa('desligado', '+5584988826106');
select pg_temp.dele('x1', pg_temp.id('desligado'), 20, 'Tem escritura pública?');
select public.ia_atendente_responder(pg_temp.id('desligado'), pg_temp.id('x1'), pg_temp.texto('longa'));
select is((select count(*)::int from pg_temp.da_ia(pg_temp.id('desligado'))), 1,
          'desligado: uma mensagem só, como antes');
select is((select body from pg_temp.da_ia(pg_temp.id('desligado'))), E'*Imova:*\n' || pg_temp.texto('longa'),
          'com o texto inteiro');
select is(app.wa_atraso_do_envio((select id from pg_temp.da_ia(pg_temp.id('desligado')))), 0,
          'e sai na hora');
select is((select count(*)::int from public.ia_ritmo p where p.conversation_id = pg_temp.id('desligado')), 0,
          'sem hora marcada');

select * from finish();
rollback;
