-- =====================================================================
-- pgTAP — O resumo da passagem com o próximo passo do Funil
-- (migração 20261208200000, Imova)
--
-- Prova:
--   1. o gatilho existe, e só o banco chama as duas funções;
--   2. o resumo pronto vira a próxima ação do negócio na hora, pela porta do
--      worker, marcada como da IA, sem mensagem nenhuma;
--   3. a leitura do Funil mais nova toma o lugar dele; a mais velha, não;
--   4. o resumo deixa de valer quando a equipe escreve depois da passagem, quando
--      o Funil lê a conversa de novo (e não volta depois), quando a etapa muda e
--      quando a agenda muda; o cliente escrever de novo e a mensagem da própria
--      IA não o tiram;
--   5. a próxima ação escrita à mão vence até um fato mais novo;
--   6. simulação, resumo sem próximo passo, resumo que falhou e a ficha
--      automática desligada não mexem em nada.
--
-- Só na Imova. Roda em transação e desfaz tudo. Dentro dela o relógio não anda:
-- "depois da passagem" é de now() para frente.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 240 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(35);

insert into public.allowed_users (email, role, note) values ('g240@teste.local', 'gestor', 'pgTAP 240');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024001'::uuid, 'g240@teste.local', '{"full_name":"Gil Gestor"}');
insert into public.app_settings (key, value, description) values ('ficha_automatica', '{"ligada": true}', 'pgTAP 240')
on conflict (key) do update set value = public.app_settings.value || excluded.value;
delete from public.app_settings where key in ('ia.atendente', 'ia.resumo_da_passagem');
insert into public.app_settings (key, value, description)
values ('ia.atendente', '{"ligada": true, "modo": "clientes"}'::jsonb, 'pgTAP 240');

create function pg_temp.eu() returns uuid language sql immutable as
  $$ select 'a0000000-0000-4000-8000-000000024001'::uuid $$;
create function pg_temp.etapa_id(p text) returns int language sql stable as
  $$ select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = 'produtor' and s.slug = $1 $$;

-- Um cliente por caso: ficha, conversa e negócio em Respondeu.
create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002400' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002400' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.d(n int) returns uuid language sql immutable as
  $$ select ('d0000000-0000-4000-8000-0000002400' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente ' || n, '+55849002400' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 12) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999924000', '+55849002400' || lpad(n::text, 2, '0'),
       pg_temp.o(n), 'Fulano ' || n
  from generate_series(1, 12) n;
-- Os negócios não passam pelas portas do CRM; o resto, sim.
set local session_replication_role = replica;
insert into public.deals (id, organization_id, pipeline_id, stage_id, entered_stage_at, updated_at, created_at)
select pg_temp.d(n), pg_temp.o(n), (select id from public.pipelines where slug = 'produtor'), pg_temp.etapa_id('respondeu'),
       now() - interval '5 days', now() - interval '1 day', now() - interval '5 days'
  from generate_series(1, 12) n;
set local session_replication_role = origin;

-- Mensagem do cliente (p_quando: positivo = antes de agora; negativo = depois).
create function pg_temp.fala(n int, p_quando interval, p_texto text default 'Quero falar com um corretor')
returns uuid language sql as $$
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, origin, created_at)
  values (pg_temp.c(n), 'in', 'text', p_texto, 'received', 'system', 'crm', now() - p_quando)
  returning id
$$;
-- Mensagem da equipe que sai (eco do celular).
create function pg_temp.da_equipe(n int, p_quando interval) returns void language sql as $$
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, origin,
                               sent_by, wa_message_id, created_at, sent_at)
  values (pg_temp.c(n), 'out', 'text', 'Oi!', 'sent', 'human', 'echo', pg_temp.eu(),
          'wamid.PGTAP240.' || gen_random_uuid(), now() - p_quando, now() - p_quando)
$$;
-- Uma leitura do Funil guardada na ficha da conversa.
create function pg_temp.leitura(n int, p_quando interval, p_texto text) returns void language sql as $$
  insert into public.ficha_da_conversa (conversation_id, prompt_version, proxima_acao, confianca, motivo,
                                        analisada_em, ultima_mensagem_analisada, updated_at)
  values (pg_temp.c(n), 'leitura-do-cliente@v3', p_texto, 0.9, 'Leitura do Funil',
          now() - p_quando,
          (select m.id from public.messages m where m.conversation_id = pg_temp.c(n)
            order by m.created_at desc, m.id desc limit 1),
          now() - p_quando)
  on conflict (conversation_id) do update
    set prompt_version = excluded.prompt_version, proxima_acao = excluded.proxima_acao,
        confianca = excluded.confianca, motivo = excluded.motivo, analisada_em = excluded.analisada_em,
        ultima_mensagem_analisada = excluded.ultima_mensagem_analisada, updated_at = excluded.updated_at
$$;
-- A passagem (a linha que a IA grava) e o resumo pela porta do worker.
create function pg_temp.passa(n int) returns uuid language sql as $$
  insert into public.ia_respostas (conversation_id, corpo, acao, detalhes)
  values (pg_temp.c(n), '—', 'nao_respondeu',
          jsonb_build_object('quis', 'passou_para_pessoa', 'motivo', 'o cliente pediu para falar com um corretor'))
  returning id
$$;
create function pg_temp.resumo(p_resposta uuid, p_passo text) returns jsonb language sql as $$
  select public.ia_resumo_da_passagem_gravar(
    p_resposta,
    jsonb_build_object(
      'procura', jsonb_build_object('negocio', null, 'tipo', null, 'regiao', null),
      'imoveis', '[]'::jsonb,
      'orcamento', jsonb_build_object('valor', null, 'pagamento', null),
      'objecao', null,
      'temperatura', 'morno',
      'temperatura_porque', 'Está perguntando.',
      'porque_passou', 'Pediu para falar com um corretor.',
      'proximo_passo', p_passo,
      'dados_insuficientes', false),
    null, 'resumo-da-passagem@v2')
$$;
create function pg_temp.passo(n int) returns text language sql stable as
  $$ select next_action from public.deals where id = pg_temp.d(n) $$;
create function pg_temp.da_ia(n int, p_quando interval) returns text language sql stable as
  $$ select texto from app.proxima_acao_da_ia(pg_temp.d(n), now() - p_quando) $$;

-- ---------------------------------------------------------------------
-- 1. Quem chama
-- ---------------------------------------------------------------------
select has_trigger('public', 'ia_resumos_da_passagem', 'ia_resumos_da_passagem_passo',
                   'o resumo da passagem tem o gatilho que reescreve a próxima ação');
select ok(not has_function_privilege('authenticated', 'app.ia_resumo_passo_no_negocio()', 'execute')
          and not has_function_privilege('authenticated', 'app.proxima_acao_da_ia(uuid, timestamptz)', 'execute'),
          'ninguém de fora chama as duas funções');

-- ---------------------------------------------------------------------
-- 2. O resumo vira a próxima ação, na hora
-- ---------------------------------------------------------------------
select pg_temp.fala(1, '10 minutes', 'Vocês têm fotos do terreno de Pipa? Quero falar com um corretor');
select pg_temp.leitura(1, '5 minutes', 'Responder com o valor do terreno');
select ok(app.proxima_acao_gravar(pg_temp.d(1)), 'antes da passagem, a regra roda');
select is(pg_temp.passo(1), 'Responder com o valor do terreno', 'antes da passagem, vale a leitura do Funil');
create temp table t240 as select pg_temp.passa(1) as resposta;
select is((pg_temp.resumo((select resposta from t240), 'Mandar as fotos do TE0007 e oferecer a visita.') ->> 'ok')::boolean,
          true, 'o worker grava o resumo');
select is(pg_temp.passo(1), 'Mandar as fotos do TE0007 e oferecer a visita.',
          'o próximo passo do resumo vira a próxima ação do negócio na hora');
select is((select a.regra || '/' || a.autor || '/' || a.motivo from public.proximas_acoes_automaticas a
            where a.deal_id = pg_temp.d(1)),
          'leitura_da_ia/ia/Pediu para falar com um corretor.',
          'marcada como da IA, com o porquê da passagem');
select is((select count(*)::int from public.messages where conversation_id = pg_temp.c(1)), 1,
          'nenhuma mensagem sai');

-- ---------------------------------------------------------------------
-- 3. A leitura do Funil: a mais nova vence
-- ---------------------------------------------------------------------
select is(pg_temp.da_ia(1, '0'), 'Mandar as fotos do TE0007 e oferecer a visita.',
          'a leitura de antes da passagem não toma o lugar do resumo');
select pg_temp.leitura(1, '-5 minutes', 'Ligar para combinar o dia da visita');
select is(pg_temp.da_ia(1, '-6 minutes'), 'Ligar para combinar o dia da visita',
          'a leitura do Funil de depois toma o lugar do resumo');
select ok(app.proxima_acao_gravar(pg_temp.d(1), now() + interval '6 minutes'), 'o relógio reescreve');
select is(pg_temp.passo(1), 'Ligar para combinar o dia da visita', 'e a próxima ação passa a ser a da leitura nova');
-- O cliente escreve depois da leitura nova: ela deixa de valer, e o resumo não volta.
select pg_temp.fala(1, '-7 minutes', 'Pode ser sábado?');
select is(pg_temp.da_ia(1, '-8 minutes'), null,
          'depois que o Funil leu de novo, o resumo velho não volta quando a leitura perde a vez');
select ok(app.proxima_acao_gravar(pg_temp.d(1), now() + interval '8 minutes'), 'o relógio reescreve');
select is(pg_temp.passo(1), 'Responder a mensagem', 'e vale a regra, como antes do passo 4');

-- ---------------------------------------------------------------------
-- 4. Quando o resumo deixa de valer
-- ---------------------------------------------------------------------
-- O cliente escreve de novo depois da passagem, antes de a equipe responder.
select pg_temp.fala(2, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(2), 'Confirmar com o financeiro e responder.') ->> 'ok');
select is(pg_temp.passo(2), 'Confirmar com o financeiro e responder.', 'o resumo vale logo depois da passagem');
select pg_temp.fala(2, '-1 minute', 'Oi? Alguém aí?');
select is(pg_temp.da_ia(2, '-2 minutes'), 'Confirmar com o financeiro e responder.',
          'o cliente escreveu de novo: o passo do resumo continua (ele ainda espera a equipe)');
select ok(app.proxima_acao_gravar(pg_temp.d(2), now() + interval '2 minutes'), 'o relógio roda');
select is((select d.next_action || ' | ' || (d.next_action_at = now() + interval '1 minute')::text
             from public.deals d where d.id = pg_temp.d(2)),
          'Confirmar com o financeiro e responder. | true',
          'o texto continua o do resumo (não vira "Responder a mensagem"); só a hora passa a ser a da mensagem nova');

-- A equipe escreve depois da passagem.
select pg_temp.fala(3, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(3), 'Perguntar o orçamento.') ->> 'ok');
select pg_temp.da_equipe(3, '-1 minute');
select is(pg_temp.da_ia(3, '-2 minutes'), null, 'a equipe escreveu depois da passagem: o resumo não vale mais');

-- A IA escreve depois da passagem (o "já vou te passar"): não é fato novo.
select pg_temp.fala(4, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(4), 'Perguntar o orçamento.') ->> 'ok');
-- A IA manda pela porta dela; aqui basta a linha, sem a porteira.
set local session_replication_role = replica;
insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
values (pg_temp.c(4), 'out', 'text', 'Já vou te passar para a equipe.', 'sent', 'bot_ai', now() + interval '1 minute');
set local session_replication_role = origin;
select is(pg_temp.da_ia(4, '-2 minutes'), 'Perguntar o orçamento.',
          'a mensagem da própria IA depois da passagem não derruba o resumo');

-- A etapa muda depois do resumo.
select pg_temp.fala(5, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(5), 'Perguntar o orçamento.') ->> 'ok');
set local session_replication_role = replica;
update public.deals set entered_stage_at = now() + interval '1 minute' where id = pg_temp.d(5);
set local session_replication_role = origin;
select is(pg_temp.da_ia(5, '-2 minutes'), null, 'a etapa mudou depois do resumo: ele não vale mais');

-- A agenda muda depois do resumo.
select pg_temp.fala(6, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(6), 'Perguntar o orçamento.') ->> 'ok');
insert into public.reunioes (organization_id, dono_id, titulo, formato, local, inicio, fim, estado, marcada_por,
                             criada_em, atualizada_em)
values (pg_temp.o(6), pg_temp.eu(), 'Visita', 'presencial', 'Pipa', now() + interval '1 day',
        now() + interval '1 day 1 hour', 'marcada', 'pessoa', now() + interval '1 minute', now() + interval '1 minute');
select is(pg_temp.da_ia(6, '-2 minutes'), null, 'a agenda mudou depois do resumo: ele não vale mais');
select ok(app.proxima_acao_gravar(pg_temp.d(6), now() + interval '2 minutes'), 'o relógio reescreve');
select is(pg_temp.passo(6), 'Responder a mensagem',
          'e a regra volta (o cliente esperando resposta vem antes da visita marcada)');

-- ---------------------------------------------------------------------
-- 5. A próxima ação escrita à mão
-- ---------------------------------------------------------------------
-- Escrita depois do resumo: fica.
select pg_temp.fala(7, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(7), 'Perguntar o orçamento.') ->> 'ok');
update public.deals set next_action = 'Ligar amanhã às 9h' where id = pg_temp.d(7);
select ok(not app.proxima_acao_gravar(pg_temp.d(7), now() + interval '1 minute'),
          'a próxima ação escrita à mão depois do resumo não é reescrita');
select is(pg_temp.passo(7), 'Ligar amanhã às 9h', 'e continua a da equipe');

-- Escrita antes, e o cliente escreveu depois dela: o resumo entra.
update public.deals set next_action = 'Esperar o retorno do proprietário' where id = pg_temp.d(8);
select ok(not app.proxima_acao_gravar(pg_temp.d(8), now() - interval '30 minutes'),
          'o relógio vê a próxima ação escrita à mão');
select pg_temp.fala(8, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(8), 'Responder se o proprietário aceita a proposta.') ->> 'ok');
select is(pg_temp.passo(8), 'Responder se o proprietário aceita a proposta.',
          'o cliente escreveu depois da próxima ação manual: o resumo entra no lugar dela');

-- ---------------------------------------------------------------------
-- 6. O que não mexe em nada
-- ---------------------------------------------------------------------
-- Simulação (treino ou teste).
select pg_temp.fala(9, '10 minutes');
create temp table t240s as select pg_temp.passa(9) as resposta;
update public.ia_resumos_da_passagem set simulada = true where resposta_id = (select resposta from t240s);
select (pg_temp.resumo((select resposta from t240s), 'Perguntar o orçamento.') ->> 'ok');
select is(pg_temp.passo(9), null, 'o resumo de simulação não vira próxima ação');
select is(pg_temp.da_ia(9, '0'), null, 'nem pelo relógio');

-- Resumo sem próximo passo.
select pg_temp.fala(10, '10 minutes');
select (pg_temp.resumo(pg_temp.passa(10), '') ->> 'ok');
select is(pg_temp.passo(10), null, 'o resumo sem próximo passo não mexe na próxima ação');

-- O resumo que não saiu.
select pg_temp.fala(11, '10 minutes');
select public.ia_resumo_da_passagem_falhou(pg_temp.passa(11), 'erro_do_modelo');
select is(pg_temp.passo(11), null, 'o resumo que falhou não mexe na próxima ação');

-- A ficha automática desligada: a próxima ação não é escrita por ninguém.
update public.app_settings set value = jsonb_set(value, '{ligada}', 'false') where key = 'ficha_automatica';
select pg_temp.fala(12, '10 minutes');
select is((pg_temp.resumo(pg_temp.passa(12), 'Perguntar o orçamento.') ->> 'ok')::boolean, true,
          'com a ficha automática desligada, o resumo é gravado do mesmo jeito');
select is(pg_temp.passo(12), null, 'e a próxima ação fica como estava');

select * from finish();
rollback;
