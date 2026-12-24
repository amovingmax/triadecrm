-- =====================================================================
-- pgTAP — O Funil, parte 5 (migração 20261130233000, Imova)
--
-- Prova:
--   1. só a rotina e as duas funções da equipe escrevem, e nada muda etapa sozinho;
--   2. no diário, ler a conversa e sugerir o próximo passo são do Funil, e o
--      conselho de imóvel continua do Corretor;
--   3. cada regra sugere quando o fato existe, e só então;
--   4. a sugestão nasce uma vez, acompanha o fato, sai sozinha e, recusada, só
--      volta com um fato mais novo;
--   5. confirmar muda a etapa em nome de quem clicou, sem criar compromisso;
--   6. a próxima ação enxerga a visita que é tarefa.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 217 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(92);

-- Desde 07/12/2026 o Funil muda a etapa sozinho quando o fato está no CRM (migração
-- 20261207210000, pgTAP 237). Este teste prova o que vinha antes, com a chave desligada.
update public.app_settings set value = jsonb_set(value, '{ligado}', 'false') where key = 'funil.muda_etapa';

insert into public.allowed_users (email, role, note) values ('g217@teste.local', 'gestor', 'pgTAP 217');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000021701'::uuid, 'g217@teste.local', '{"full_name":"Gil Gestor"}');
insert into public.app_settings (key, value, description) values ('ficha_automatica', '{"ligada": true}', 'pgTAP 217')
on conflict (key) do update set value = public.app_settings.value || excluded.value;

create function pg_temp.eu() returns uuid language sql immutable as
  $$ select 'a0000000-0000-4000-8000-000000021701'::uuid $$;
create function pg_temp.papel(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.eu(), 'role', 'authenticated', 'app_metadata', json_build_object('app_role', p))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.etapa_id(p text, p_funil text default 'produtor') returns int language sql stable as
  $$ select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id where p.slug = p_funil and s.slug = $1 $$;

-- Um cliente por caso: ficha, conversa e negócio em Respondeu, posto lá pelo CRM.
create function pg_temp.o(n int) returns uuid language sql immutable as
  $$ select ('b0000000-0000-4000-8000-0000002170' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('c0000000-0000-4000-8000-0000002170' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.d(n int) returns uuid language sql immutable as
  $$ select ('d0000000-0000-4000-8000-0000002170' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.organizations (id, kind, name, phone_e164, source_id)
select pg_temp.o(n), 'produtor', 'Cliente ' || n, '+55849002170' || lpad(n::text, 2, '0'),
       (select id from public.sources where slug = 'captura_campo')
  from generate_series(1, 60) n;

insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome)
select pg_temp.c(n), 'whatsapp'::app.channel, '+5584999921700', '+55849002170' || lpad(n::text, 2, '0'),
       pg_temp.o(n), 'Fulano ' || n
  from generate_series(1, 60) n;

-- Os dados de prova não passam pelas portas do CRM.
set local session_replication_role = replica;
insert into public.deals (id, organization_id, pipeline_id, stage_id, entered_stage_at, updated_at, created_at)
select pg_temp.d(n), pg_temp.o(n), (select id from public.pipelines where slug = 'produtor'), pg_temp.etapa_id('respondeu'),
       now() - interval '50 days', now() - interval '1 day', now() - interval '50 days'
  from generate_series(1, 60) n;
insert into public.deal_stage_history (deal_id, to_stage_id, changed_at)
select pg_temp.d(n), pg_temp.etapa_id('respondeu'), now() - interval '50 days' from generate_series(1, 60) n;
delete from public.funil_clientes;
insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde)
select pg_temp.c(n), 'frio', 0, '{}', now() - interval '2 days' from generate_series(1, 60) n;

create function pg_temp.fala(n int, p_ha interval) returns void language plpgsql as $$
begin
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(n), 'in', 'text', 'segredo do cliente', 'received', 'system', now() - p_ha);
  update public.conversations set last_inbound_at = greatest(last_inbound_at, now() - p_ha) where id = pg_temp.c(n);
end $$;
create function pg_temp.nossa(n int, p_ha interval, p_status text default 'sent') returns void language sql as $$
  insert into public.messages (conversation_id, direction, type, body, status, author_kind, error_code, created_at)
  values (pg_temp.c(n), 'out', 'text', 'oi', p_status::app.msg_status, 'bot_ai',
          case when p_status = 'failed' then '131047' end, now() - p_ha)
$$;
-- Uma leitura guardada, com a saída dela. Os sinais vêm como "tipo:forte tipo:fraco".
create function pg_temp.lida(n int, p_ha interval, p_intencao text, p_sinais text default '',
                             p_etapa text default null, p_confianca numeric default 0.9) returns void
language plpgsql as $$
declare v_run bigint; v bigint;
begin
  insert into public.ai_runs (purpose, model, prompt_version, status, conversation_id, output, created_at)
  values ('summarize_deal', 'claude-haiku-5-5', 'leitura-do-cliente@v2', 'ok', pg_temp.c(n),
          jsonb_build_object('intencao', p_intencao, 'etapaSugerida', p_etapa, 'confianca', p_confianca), now() - p_ha)
  returning id into v_run;
  insert into public.funil_leituras (conversation_id, ai_run_id, lida_em, intencao)
  values (pg_temp.c(n), v_run, now() - p_ha, p_intencao) returning id into v;
  insert into public.funil_sinais (leitura_id, conversation_id, tipo, forte, em)
  select v, pg_temp.c(n), split_part(x, ':', 1), split_part(x, ':', 2) = 'forte', now() - p_ha
    from regexp_split_to_table(p_sinais, ' ') x where x <> '';
end $$;
create function pg_temp.visita(n int, p_em interval, p_status text default 'todo', p_criada interval default '1 hour')
returns uuid language sql as $$
  insert into public.tasks (title, kind, status, due_at, organization_id, assignee_id, created_at, completed_at)
  values ('Visita: Cliente ' || n, 'visit', p_status::app.task_status, now() + p_em, pg_temp.o(n), pg_temp.eu(),
          now() - p_criada, case when p_status = 'done' then now() - interval '10 minutes' end)
  returning id
$$;
-- Uma decisão aberta por conversa: a nova substitui a anterior, como no CRM.
create function pg_temp.proposta(n int, p_ha interval, p_escolha text default null) returns void language sql as $$
  update public.ia_decisoes set situacao = 'substituida' where conversation_id = pg_temp.c(n) and situacao = 'aberta';
  insert into public.ia_decisoes (conversation_id, tipo, criado_em, imovel_codigo, valor_anunciado, valor_proposto,
                                  pergunta, resposta_da_ia, situacao, escolha)
  values (pg_temp.c(n), 'proposta', now() - p_ha, 'TE0004', 520000, 480000, 'Faz por 480?', 'Vou verificar.',
          case when p_escolha is null then 'aberta' else 'respondida' end, p_escolha)
$$;
-- O negócio muda de etapa, por uma pessoa ou pelo CRM.
create function pg_temp.mover(n int, p_etapa text, p_ha interval, p_por uuid default null) returns void language plpgsql as $$
begin
  insert into public.deal_stage_history (deal_id, from_stage_id, to_stage_id, changed_by, changed_at)
  select x.id, x.stage_id, pg_temp.etapa_id(p_etapa), p_por, now() - p_ha from public.deals x where x.id = pg_temp.d(n);
  update public.deals set stage_id = pg_temp.etapa_id(p_etapa), entered_stage_at = now() - p_ha where id = pg_temp.d(n);
end $$;
-- O que o Funil sugeriria agora.
create function pg_temp.s(n int) returns text language sql as $$
  select coalesce((select s.slug || ' ' || x.motivo from app.funil_etapa_calcular(pg_temp.c(n)) x
                     join public.stages s on s.id = x.para_etapa), 'nada')
$$;
-- As sugestões guardadas da conversa, na ordem.
create function pg_temp.g(n int) returns text language sql as $$
  select coalesce(string_agg(s.slug || ' ' || x.situacao, ', ' order by x.id), 'nada')
    from public.funil_sugestoes x join public.stages s on s.id = x.para_etapa where x.conversation_id = pg_temp.c(n)
$$;
create function pg_temp.aberta(n int) returns bigint language sql security definer as
  $$ select x.id from public.funil_sugestoes x where x.conversation_id = pg_temp.c(n) and x.situacao = 'aberta' $$;

-- ---------------------------------------------------------------------
-- 1. Quem escreve e quem lê
-- ---------------------------------------------------------------------
select is(has_function_privilege('authenticated', 'app.funil_sugerir_etapas(timestamptz)', 'execute'), false,
          'a tela não roda a rotina');
select is(has_table_privilege('authenticated', 'public.funil_sugestoes', 'update')
          or has_table_privilege('service_role', 'public.funil_sugestoes', 'insert'), false,
          'nem a tela nem o worker escrevem direto');
select is((select c.relrowsecurity from pg_class c where c.oid = 'public.funil_sugestoes'::regclass), true, 'a tabela tem RLS');
select is((select string_agg(c.conname, ' ' order by c.conname) from pg_constraint c
            where c.conrelid = 'public.funil_sugestoes'::regclass and c.contype = 'f'
              and c.confrelid = 'public.stages'::regclass),
          'funil_sugestoes_de_etapa_fkey funil_sugestoes_para_etapa_fkey',
          'a tela busca os nomes das etapas por estas duas ligações');
select is(has_function_privilege('anon', 'public.funil_sugestao_confirmar(bigint)', 'execute')
          or has_function_privilege('anon', 'public.funil_sugestao_recusar(bigint)', 'execute'), false,
          'sem login, ninguém decide');
select is((select count(*)::int from pg_trigger t join pg_proc p on p.oid = t.tgfoid where p.proname like 'funil\_%'), 0,
          'nenhum gatilho do Funil em tabela nenhuma');

-- ---------------------------------------------------------------------
-- 2. O diário
-- ---------------------------------------------------------------------
select results_eq(
  $$select p.purpose, t.agente || '/' || t.tarefa
      from (values ('draft_reply'), ('retomar_conversa'), ('responder_decisao'), ('resumir_passagem'), ('identificar_canal'),
                   ('sugerir_nota'), ('analisar_conversa'), ('aconselhar_vendas'), ('avaliar_atendimento')) p (purpose)
     cross join lateral app.diario_tarefa(p.purpose) t$$,
  $$values ('draft_reply', 'corretor/responder'), ('retomar_conversa', 'corretor/retomar'),
           ('responder_decisao', 'corretor/responder_decisao'), ('resumir_passagem', 'funil/resumir_passagem'),
           ('identificar_canal', 'funil/descobrir_chegada'), ('sugerir_nota', 'avaliadora/sugerir_nota'),
           ('analisar_conversa', 'funil/ler_conversa'), ('aconselhar_vendas', 'funil/sugerir_passo'),
           ('avaliar_atendimento', 'avaliadora/avaliar_atendimento')$$,
  'ler a conversa e sugerir o próximo passo são do Funil; desde 04/12 (20261204120000) também a origem e o resumo, e a nota é da Avaliadora');
select is((select count(*)::int from app.diario_tarefa('transcribe_audio', 'imovel')), 0, 'tarefa fora da lista não entra');
-- Como o worker manda (`apps/workers/src/ia/diario.ts`): só conversa, decisão, código e
-- chave. O `alvo` não chega (o erro das 6h40 de 01/12, migração 20261201110000).
create temp table t_diario as
select public.diario_comecar('aconselhar_vendas', jsonb_build_object('conversation_id', pg_temp.c(1), 'chave', 'k217:lead')) as lead,
       public.diario_comecar('aconselhar_vendas', '{"codigo": "TE0007", "chave": "k217:imovel"}') as imovel,
       public.diario_comecar('aconselhar_vendas', jsonb_build_object('alvo', 'imovel', 'codigo', 'TE0008')) as com_alvo;
select results_eq(
  $$select d.agente, d.tarefa, d.imovel_codigo, d.conversation_id
      from public.agentes_diario d, t_diario t where d.id in (t.lead, t.imovel) order by d.id = t.imovel$$,
  $$select 'funil'::text, 'sugerir_passo'::text, null::text, pg_temp.c(1)
    union all select 'prospeccao', 'aconselhar_imovel', 'TE0007', null$$,
  'o próximo passo do cliente é do Funil; o conselho de imóvel tem nome próprio (da Prospecção desde 04/12)');
select is((select d.agente || '/' || d.tarefa from public.agentes_diario d, t_diario t where d.id = t.com_alvo),
          'prospeccao/aconselhar_imovel', 'com o alvo escrito, também');
select is((select count(*)::int from public.agentes_diario
            where agente = 'corretor' and tarefa in ('ler_conversa', 'sugerir_passo')), 0,
          'o que já estava anotado também passou para o Funil');
select ok((select p.prosrc from pg_proc p where p.oid = 'app.diario_trazer_historico()'::regprocedure)
            ~ 'leitura-do-cliente''\s*,\s*''funil''' , 'o histórico também entra como do Funil');

-- ---------------------------------------------------------------------
-- 3. As regras
-- ---------------------------------------------------------------------
-- 3.1 Nada a sugerir
select pg_temp.fala(1, '1 hour');
select is(pg_temp.s(1), 'nada', 'sem fato, sem sugestão');
select pg_temp.fala(2, '1 hour'), pg_temp.lida(2, '50 minutes', 'PEDIU_VISITA', 'pediu_visita:forte'),
       pg_temp.lida(2, '40 minutes', 'PRONTO_PARA_FECHAR', 'pediu_proposta:forte informou_orcamento:forte');
select is(pg_temp.s(2), 'nada', 'pedir visita ou proposta e querer fechar esquentam, mas não mudam a etapa');

-- 3.2 Visita marcada
select pg_temp.fala(3, '2 hours'), pg_temp.visita(3, '2 days');
select is(pg_temp.s(3), 'demonstracao_marcada visita_na_agenda', 'visita na agenda: Visita marcada');
select pg_temp.fala(4, '2 hours');
insert into public.visita_pedidos (conversation_id, organization_id, situacao, criado_em, marcada_para, task_id)
  values (pg_temp.c(4), pg_temp.o(4), 'outro_dia', now() - interval '1 hour', now() + interval '2 days', pg_temp.visita(4, '2 days'));
select is(pg_temp.s(4), 'nada', 'a reserva que espera o cliente confirmar ainda não é visita marcada');
update public.visita_pedidos set resposta_do_cliente = 'confirmou' where conversation_id = pg_temp.c(4);
select is(pg_temp.s(4), 'demonstracao_marcada visita_na_agenda', 'o cliente confirmou: agora é');
select pg_temp.fala(5, '2 hours');
insert into public.reunioes (organization_id, conversation_id, dono_id, titulo, inicio, fim, marcada_por, estado, criada_em)
  values (pg_temp.o(5), pg_temp.c(5), pg_temp.eu(), 'Visita', now() + interval '1 day', now() + interval '25 hours',
          'pessoa', 'a_confirmar', now() - interval '30 minutes');
select is(pg_temp.s(5), 'nada', 'reunião a confirmar não conta');
update public.reunioes set estado = 'marcada' where conversation_id = pg_temp.c(5);
select is(pg_temp.s(5), 'demonstracao_marcada visita_na_agenda', 'a marcada conta');
update public.reunioes set estado = 'cancelada' where conversation_id = pg_temp.c(5);
insert into public.calendly_agendamentos (evento_uri, convidado_uri, organization_id, inicio, fim, situacao, recebido_em)
  values ('https://teste/e217', 'https://teste/i217', pg_temp.o(5), now() + interval '1 day', now() + interval '25 hours', 'agendado', now());
select is(pg_temp.s(5), 'nada', 'cancelada na agenda não conta, mesmo com o Calendly ainda agendado');
select pg_temp.fala(6, '2 hours'), pg_temp.visita(6, '2 days'), pg_temp.mover(6, 'demonstracao_marcada', '1 hour');
select is(pg_temp.s(6), 'nada', 'quem já está em Visita marcada não recebe de novo');

-- Só pela conversa: a leitura disse que a visita foi combinada.
select pg_temp.fala(7, '2 hours'), pg_temp.lida(7, '110 minutes', 'CONFIRMOU_VISITA', '', 'Visita marcada', 0.4);
select is(pg_temp.s(7), 'nada', 'leitura com pouca confiança não vira sugestão');
select pg_temp.lida(7, '100 minutes', 'CONFIRMOU_VISITA', '', 'Visita marcada', 0.8);
select is(pg_temp.s(7), 'demonstracao_marcada visita_combinada', 'a leitura com confiança vira');
insert into public.reunioes (organization_id, conversation_id, dono_id, titulo, inicio, fim, marcada_por, estado, criada_em)
  values (pg_temp.o(7), pg_temp.c(7), pg_temp.eu(), 'Visita', now() - interval '40 minutes', now() - interval '10 minutes',
          'pessoa', 'nao_compareceu', now() - interval '90 minutes');
select is(pg_temp.s(7), 'nada', 'se o CRM já teve a visita, a frase da conversa é sobre ela');
select pg_temp.fala(8, '16 days'), pg_temp.lida(8, '15 days', 'CONFIRMOU_VISITA', '', 'Visita marcada');
select is(pg_temp.s(8), 'nada', 'a leitura vale por 14 dias');
select pg_temp.fala(9, '2 hours'), pg_temp.lida(9, '100 minutes', 'CONFIRMOU_VISITA', '', 'Negócio fechado');
select is(pg_temp.s(9), 'nada', 'Negócio fechado nunca é sugerido');

-- 3.3 Visita realizada
select pg_temp.fala(10, '3 days'), pg_temp.visita(10, '-1 day', 'done', '2 days'), pg_temp.mover(10, 'demonstracao_marcada', '2 days');
select is(pg_temp.s(10), 'demonstracao_realizada visita_feita', 'a equipe registrou a visita como feita: Visita realizada');
update public.tasks set concluida_com_conversa = pg_temp.c(10) where organization_id = pg_temp.o(10);
select is(pg_temp.s(10), 'nada', 'a tarefa fechada ao concluir a conversa não prova a visita');
select pg_temp.fala(11, '3 days'), pg_temp.visita(11, '-1 day', 'todo', '2 days'), pg_temp.mover(11, 'demonstracao_marcada', '2 days');
select is(pg_temp.s(11), 'nada', 'o horário passar, sozinho, não diz que ela aconteceu');
update public.tasks set status = 'done', completed_at = now() - interval '1 hour' where organization_id = pg_temp.o(11);
select is(pg_temp.s(11), 'demonstracao_realizada visita_feita', 'registrada, sim');
select pg_temp.visita(11, '3 days');
select is(pg_temp.s(11), 'nada', 'com outra visita pela frente, não sugere Visita realizada');
select pg_temp.fala(12, '2 hours'), pg_temp.lida(12, '100 minutes', 'PEDIU_INFORMACAO', '', 'Visita realizada');
select is(pg_temp.s(12), 'demonstracao_realizada visita_contada', 'a leitura diz que a visita aconteceu: Visita realizada');
select pg_temp.fala(13, '3 days');
insert into public.reunioes (organization_id, conversation_id, dono_id, titulo, inicio, fim, marcada_por, estado, criada_em, atualizada_em)
  values (pg_temp.o(13), pg_temp.c(13), pg_temp.eu(), 'Visita', now() - interval '1 day', now() - interval '23 hours',
          'pessoa', 'realizada', now() - interval '2 days', now() - interval '20 hours');
select is(pg_temp.s(13), 'demonstracao_realizada visita_feita', 'a reunião realizada também conta');

-- 3.4 Proposta
select pg_temp.fala(14, '2 hours'), pg_temp.proposta(14, '1 hour');
select is(pg_temp.s(14), 'parceria_aceita fez_proposta', 'o cliente fez uma proposta: Proposta');
select pg_temp.fala(15, '2 hours'), pg_temp.proposta(15, '1 hour', 'contraproposta');
select is(pg_temp.s(15), 'parceria_aceita fez_proposta', 'com contraproposta, continua');
select pg_temp.fala(16, '2 hours'), pg_temp.proposta(16, '1 hour', 'recusar'),
       pg_temp.lida(16, '30 minutes', 'NEGOCIANDO', '', 'Proposta');
select is(pg_temp.s(16), 'nada', 'proposta recusada não vira sugestão, nem pela leitura');
select pg_temp.fala(17, '2 hours'), pg_temp.lida(17, '100 minutes', 'NEGOCIANDO', '', 'Proposta'), pg_temp.visita(17, '2 days');
select is(pg_temp.s(17), 'parceria_aceita proposta_na_conversa', 'proposta enviada, pela leitura: vem antes da visita');

-- 3.5 Perdido
select pg_temp.fala(18, '3 hours'), pg_temp.lida(18, '30 minutes', 'SEM_INTERESSE');
select is(pg_temp.s(18), 'nada', 'o sem interesse de menos de 1 hora espera');
update public.funil_leituras set lida_em = now() - interval '2 hours' where conversation_id = pg_temp.c(18);
select is(pg_temp.s(18), 'perdido sem_interesse', 'depois de 1 hora: Perdido');
select pg_temp.fala(18, '90 minutes');
select is(pg_temp.s(18), 'nada', 'se ele escreveu e ainda não foi lido, espera a leitura');
select pg_temp.lida(18, '80 minutes', 'AMBIGUO');
select is(pg_temp.s(18), 'perdido sem_interesse', 'era só um "obrigado"');
select pg_temp.lida(18, '70 minutes', 'QUER_COMPRAR');
select is(pg_temp.s(18), 'nada', 'o caso real de 11/11: logo depois ele quis comprar');
select pg_temp.fala(19, '5 hours'), pg_temp.lida(19, '4 hours', 'AMBIGUO', 'fechou_com_outro:forte');
select is(pg_temp.s(19), 'perdido fechou_com_outro', 'fechou com outro: Perdido');
select pg_temp.lida(19, '3 hours', 'AMBIGUO', 'informou_orcamento:fraco');
select is(pg_temp.s(19), 'nada', 'um sinal de interesse depois segura a sugestão');
select pg_temp.fala(20, '5 hours'), pg_temp.lida(20, '4 hours', 'AMBIGUO', 'sem_interesse:fraco');
select is(pg_temp.s(20), 'nada', 'sem interesse só insinuado não basta');
select pg_temp.fala(21, '5 hours'), pg_temp.lida(21, '4 hours', 'SEM_INTERESSE'), pg_temp.proposta(21, '3 hours');
select is(pg_temp.s(21), 'parceria_aceita fez_proposta', 'uma proposta depois do "sem interesse" vale mais');
select pg_temp.fala(22, '5 hours'), pg_temp.lida(22, '4 hours', 'SEM_INTERESSE');
update public.funil_clientes set temperatura = 'quente', motivos = '{marcado_pela_equipe}' where conversation_id = pg_temp.c(22);
select is(pg_temp.s(22), 'nada', 'a marca da equipe como quente vence');
select pg_temp.fala(23, '60 days'), pg_temp.lida(23, '59 days', 'SEM_INTERESSE'), pg_temp.fala(23, '1 hour'),
       pg_temp.lida(23, '50 minutes', 'AMBIGUO');
select is(pg_temp.s(23), 'nada', 'quem voltou depois de mais de 28 dias começa do zero');

-- 3.6 Nutrição
select pg_temp.fala(24, '29 days'), pg_temp.nossa(24, '29 days'::interval - interval '1 minute');
select is(pg_temp.s(24), 'nutricao parou_de_escrever', 'mais de 28 dias sem escrever, e já respondido: Nutrição');
select pg_temp.fala(25, '27 days'), pg_temp.nossa(25, '26 days');
select is(pg_temp.s(25), 'nada', 'com 27 dias, ainda não');
select pg_temp.fala(26, '29 days'), pg_temp.nossa(26, '30 days'), pg_temp.nossa(26, '28 days', 'failed');
select is(pg_temp.s(26), 'nada', 'quem ficou sem a nossa resposta não vai para Nutrição');
select pg_temp.fala(27, '29 days'), pg_temp.nossa(27, '28 days'), pg_temp.nossa(27, '2 days');
select is(pg_temp.s(27), 'nada', 'se mandamos mensagem há menos de 7 dias, espera');
select pg_temp.fala(28, '29 days'), pg_temp.nossa(28, '28 days');
update public.funil_clientes set motivos = '{mais_de_28_dias_sem_escrever,pediu_visita}' where conversation_id = pg_temp.c(28);
select is(pg_temp.s(28), 'nada', 'quem pediu visita não vai para Nutrição');
select pg_temp.fala(29, '29 days'), pg_temp.nossa(29, '28 days');
update public.deals set next_action = 'Ligar para ele', next_action_at = now() + interval '3 days' where id = pg_temp.d(29);
insert into public.proximas_acoes_automaticas (deal_id, regra, texto, manual_texto, manual_desde)
  values (pg_temp.d(29), 'manual', 'Ligar para ele', 'Ligar para ele', now() - interval '1 day');
select is(pg_temp.s(29), 'nada', 'com um próximo passo marcado pela equipe, espera');
select pg_temp.fala(30, '29 days'), pg_temp.nossa(30, '28 days'), pg_temp.mover(30, 'respondeu', '5 days', pg_temp.eu());
select is(pg_temp.s(30), 'nada', 'se alguém pôs em Respondeu há 5 dias, os 28 dias contam daí');

-- 3.7 A decisão da equipe, e quem fica de fora
select pg_temp.fala(31, '5 hours'), pg_temp.proposta(31, '4 hours'), pg_temp.mover(31, 'respondeu', '3 hours', pg_temp.eu());
select is(pg_temp.s(31), 'nada', 'uma pessoa pôs o negócio aqui depois do fato: o Funil não insiste');
select pg_temp.proposta(31, '1 hour');
select is(pg_temp.s(31), 'parceria_aceita fez_proposta', 'uma proposta nova volta a valer');
select pg_temp.fala(32, '2 hours'), pg_temp.proposta(32, '1 hour');
update public.funil_clientes set temperatura = 'fora' where conversation_id = pg_temp.c(32);
select pg_temp.fala(33, '2 hours'), pg_temp.proposta(33, '1 hour');
update public.conversations set bloqueada_em = now() where id = pg_temp.c(33);
select pg_temp.fala(34, '2 hours'), pg_temp.proposta(34, '1 hour');
update public.organizations set do_not_contact = true where id = pg_temp.o(34);
-- Perdido e Nutrição existem nos dois funis: é por eles que a Captação poderia entrar.
select pg_temp.fala(35, '5 hours'), pg_temp.lida(35, '4 hours', 'SEM_INTERESSE');
update public.deals set pipeline_id = (select id from public.pipelines where slug = 'fornecedor'),
                        stage_id = pg_temp.etapa_id('respondeu', 'fornecedor') where id = pg_temp.d(35);
select pg_temp.fala(36, '2 hours'), pg_temp.proposta(36, '1 hour');
update public.deals set status = 'lost' where id = pg_temp.d(36);
select is((select string_agg(pg_temp.s(n), ' ' order by n) from generate_series(32, 36) n), 'nada nada nada nada nada',
          'fora do Funil, bloqueado, quem pediu para sair, outro funil e negócio perdido: nada');

-- ---------------------------------------------------------------------
-- 4. A rotina
-- ---------------------------------------------------------------------
delete from public.funil_sugestoes;
delete from public.funil_clientes where conversation_id not in (pg_temp.c(1), pg_temp.c(3), pg_temp.c(10), pg_temp.c(13),
                                                                 pg_temp.c(14), pg_temp.c(15), pg_temp.c(19), pg_temp.c(24), pg_temp.c(44));
select pg_temp.fala(44, '2 hours'), pg_temp.proposta(44, '1 hour');
update public.deals set next_action = null, next_action_at = null where id = any (array(select pg_temp.d(n) from generate_series(1, 60) n));
create temp table t_deals as select id, stage_id, updated_at from public.deals;
select is(app.funil_sugerir_etapas(), 6, 'uma sugestão para cada cliente com um fato');
select is(app.funil_sugerir_etapas(), 0, 'rodar de novo não repete');
select is((select count(*)::int from public.deals d join t_deals t using (id)
            where (d.stage_id, d.updated_at) is distinct from (t.stage_id, t.updated_at)), 0,
          'nenhum negócio mudou');
select is((select x.texto || ' | ' || x.motivo from public.funil_sugestoes x where x.conversation_id = pg_temp.c(14)),
          'O cliente fez uma proposta em ' || to_char((now() - interval '1 hour') at time zone 'America/Fortaleza', 'DD/MM')
          || '. | fez_proposta', 'a sugestão leva a frase com a data');
-- Só as colunas de texto: na linha inteira, a hora com ",480" nos milésimos reprovava à toa (24/12/2026).
select is((select count(*)::int from public.funil_sugestoes x
            where concat_ws(' ', x.motivo, x.texto, x.situacao) ~ 'segredo|480'), 0,
          'sem texto nem valor do cliente');

-- A visita foi remarcada: a mesma sugestão, com a data nova.
create temp table t_s as select id, texto from public.funil_sugestoes where conversation_id = pg_temp.c(3);
update public.tasks set due_at = due_at + interval '5 days' where organization_id = pg_temp.o(3);
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is((select x.id = t.id and x.texto <> t.texto and x.situacao = 'aberta'
             from public.funil_sugestoes x, t_s t where x.conversation_id = pg_temp.c(3)), true,
          'a visita remarcada muda a data da mesma sugestão');
-- A visita foi cancelada: a sugestão sai sozinha.
update public.tasks set status = 'cancelled' where organization_id = pg_temp.o(3);
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is(pg_temp.g(3), 'demonstracao_marcada retirada', 'a visita cancelada tira a sugestão');

-- Duas conversas da mesma ficha: uma sugestão só.
update public.conversations set organization_id = pg_temp.o(14) where id = pg_temp.c(1);
select pg_temp.proposta(1, '20 minutes');
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is((select count(*)::int from public.funil_sugestoes x where x.deal_id = pg_temp.d(14) and x.situacao = 'aberta'), 1,
          'duas conversas da mesma ficha têm uma sugestão só');
delete from public.ia_decisoes where conversation_id = pg_temp.c(1);

-- Recusada pela equipe.
select pg_temp.papel('embaixador');
select is((select count(*)::int from public.funil_sugestoes), 0, 'quem não é da gestão não lê');
select is(public.funil_sugestao_recusar(pg_temp.aberta(15)) ->> 'motivo', 'sem_permissao', 'nem decide');
select pg_temp.sair();
select pg_temp.papel('sdr');
select is((select count(*)::int from public.funil_sugestoes) > 0, true, 'a equipe lê');
select is(public.funil_sugestao_recusar(pg_temp.aberta(15)) ->> 'ok', 'true', 'a equipe diz "Agora não"');
select pg_temp.sair();
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is(pg_temp.g(15) || ' ' || (select bool_and(x.decidida_por = pg_temp.eu()) from public.funil_sugestoes x where x.conversation_id = pg_temp.c(15)),
          'parceria_aceita recusada true', 'recusada, ela não volta pelo mesmo fato, e fica quem decidiu');
select pg_temp.proposta(15, '1 second');
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is(pg_temp.g(15), 'parceria_aceita recusada, parceria_aceita aberta', 'uma proposta nova volta a sugerir');

-- A equipe levou para a sugerida pelo quadro ou pela folha; o CRM levou sozinho; outra etapa.
select pg_temp.mover(15, 'parceria_aceita', '0 seconds', pg_temp.eu()), pg_temp.mover(14, 'parceria_aceita', '0 seconds'),
       pg_temp.mover(44, 'nutricao', '0 seconds', pg_temp.eu());
do $$ begin perform app.funil_sugerir_etapas(); end $$;
select is(pg_temp.g(15) || ' | ' || pg_temp.g(14) || ' | ' || pg_temp.g(44),
          'parceria_aceita recusada, parceria_aceita aceita | parceria_aceita retirada | parceria_aceita retirada',
          'aceita só quando uma pessoa leva para a etapa sugerida');

-- ---------------------------------------------------------------------
-- 5. Confirmar
-- ---------------------------------------------------------------------
delete from public.funil_clientes;
insert into public.funil_clientes (conversation_id, temperatura, pontos, motivos, desde)
select pg_temp.c(n), 'frio', 0, '{}', now() from unnest(array[7, 12, 13, 24, 40, 41, 42, 45]) n;
select pg_temp.fala(45, '2 hours'), pg_temp.proposta(45, '1 hour'), pg_temp.nossa(13, '2 days');
select pg_temp.fala(40, '2 hours'), pg_temp.visita(40, '2 days'), pg_temp.fala(41, '2 hours'), pg_temp.visita(41, '2 days'),
       pg_temp.fala(42, '2 hours'), pg_temp.lida(42, '100 minutes', 'CONFIRMOU_VISITA', '', 'Visita marcada');
do $$ begin perform app.funil_sugerir_etapas(); end $$;
create temp table t_ids as select n, pg_temp.aberta(n) as id from unnest(array[12, 13, 24, 40, 41, 42, 45]) n;
grant select on t_ids to authenticated;
create temp table t_tarefas as select count(*) as n from public.tasks;
-- Daqui em diante valem os gatilhos de verdade dos negócios.
set local session_replication_role = origin;

select pg_temp.papel('embaixador');
select is(public.funil_sugestao_confirmar((select id from t_ids where n = 40)) ->> 'motivo', 'sem_permissao',
          'quem não é da gestão não muda a etapa');
select pg_temp.sair();
select pg_temp.papel('sdr');
select is(public.funil_sugestao_confirmar((select id from t_ids where n = 40)), '{"ok": true, "para": "Visita marcada"}'::jsonb,
          'a equipe confirma a visita da agenda');
select is(public.funil_sugestao_confirmar((select id from t_ids where n = 42)) ->> 'motivo', 'precisa_da_folha',
          'a visita só combinada pede a data: vai pela folha');
select is(public.funil_sugestao_confirmar((select id from t_ids where n = 13)) ->> 'ok', 'true', 'e a visita realizada');
select is(public.funil_sugestao_confirmar((select id from t_ids where n = 40)) ->> 'motivo', 'ja_decidida', 'uma vez só');
select pg_temp.sair();
select results_eq(
  $$select s.slug, d.next_action, d.next_action_at = now() + interval '2 days', d.owner_id, h.changed_by,
           h.reason = 'Sugestão do Funil: ' || x.texto, x.situacao, x.decidida_por
      from public.deals d
      join public.stages s on s.id = d.stage_id
      join public.funil_sugestoes x on x.id = (select id from t_ids where n = 40)
      cross join lateral (select y.* from public.deal_stage_history y where y.deal_id = d.id order by y.id desc limit 1) h
     where d.id = pg_temp.d(40)$$,
  $$select 'demonstracao_marcada'::text, 'Fazer a visita'::text, true, pg_temp.eu(), pg_temp.eu(), true, 'aceita'::text, pg_temp.eu()$$,
  'a etapa muda em nome de quem clicou, com o motivo, e a visita vira a próxima ação');
select is((select d.next_action || ' ' || (d.next_action_at > now()) from public.deals d where d.id = pg_temp.d(13)),
          'Enviar a proposta true', 'a IA já tinha respondido: a próxima ação é o passo da etapa nova');
select is((select count(*) from public.tasks), (select n from t_tarefas), 'nenhum compromisso novo na agenda');

-- A etapa mudou, ou o fato deixou de valer, entre a tela abrir e o clique.
update public.tasks set status = 'cancelled' where organization_id = pg_temp.o(41);
update public.deals set stage_id = pg_temp.etapa_id('nutricao') where id = pg_temp.d(12);
select pg_temp.papel('sdr');
select is((public.funil_sugestao_confirmar((select id from t_ids where n = 41)) ->> 'motivo') || ' '
          || (public.funil_sugestao_confirmar((select id from t_ids where n = 12)) ->> 'motivo'),
          'nao_vale_mais etapa_mudou', 'se algo mudou nesse meio-tempo, nada acontece');
select is(public.funil_sugestao_confirmar((select id from t_ids where n = 24)) ->> 'para',
          (select s.name from public.stages s where s.id = pg_temp.etapa_id('nutricao')), 'e Nutrição também muda num clique');
select is(public.funil_sugestao_confirmar((select id from t_ids where n = 45)) ->> 'ok', 'true', 'e Proposta');
select pg_temp.sair();
select is((select string_agg(d.next_action, ', ' order by d.id) from public.deals d where d.id in (pg_temp.d(24), pg_temp.d(45))),
          'Reativar com uma novidade, Responder a mensagem', 'quem ainda espera a nossa resposta continua em "Responder a mensagem"');
do $$ begin perform app.proxima_acao_gravar(pg_temp.d(13), now() + interval '1 minute'), app.proxima_acao_gravar(pg_temp.d(40), now() + interval '1 minute'); end $$;
select is((select string_agg(d.next_action, ', ' order by d.id) from public.deals d where d.id in (pg_temp.d(13), pg_temp.d(40))),
          'Enviar a proposta, Fazer a visita', 'e a regra do minuto seguinte não troca o passo');

-- ---------------------------------------------------------------------
-- 6. A próxima ação e o diário
-- ---------------------------------------------------------------------
select is((select x.regra from app.proxima_acao_calcular(pg_temp.d(40)) x), 'responder', 'com o cliente esperando, responder vem antes');
set local session_replication_role = replica;
insert into public.messages (conversation_id, direction, type, body, status, author_kind, created_at)
  values (pg_temp.c(40), 'out', 'text', 'oi', 'sent', 'human', now()), (pg_temp.c(4), 'out', 'text', 'oi', 'sent', 'human', now());
update public.visita_pedidos set resposta_do_cliente = null where conversation_id = pg_temp.c(4);
set local session_replication_role = origin;
select is((select x.regra || ' ' || (x.em = now() + interval '2 days') from app.proxima_acao_calcular(pg_temp.d(40)) x),
          'fazer_visita true', 'a próxima ação é a visita da tarefa, e não "marcar a visita"');
select isnt((select x.regra from app.proxima_acao_calcular(pg_temp.d(4)) x), 'fazer_visita',
            'a reserva a confirmar ainda não é a próxima ação');

select pg_temp.papel('gestor');
select is((select count(*)::int from jsonb_array_elements(public.agentes_diario_ver(p_agente => 'funil')) x
            where x ->> 'tarefa' = 'sugerir_etapa' and x ->> 'conversation_id' = pg_temp.c(40)::text), 1,
          'a sugestão de etapa aparece no diário do Funil');
select is((select string_agg(x ->> 'agente', ' ') from jsonb_array_elements(public.agentes_diario_resumo()) x),
          'corretor funil cientista avaliadora', 'o resumo por agente inclui o Funil');
select pg_temp.sair();

-- A sugestão com problema não segura a temperatura.
create or replace function app.funil_sugerir_etapas(p_agora timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'problema de teste';
end $$;
set local client_min_messages = error;
create temp table t_erro as select app.funil_rodar() as r;
set local client_min_messages = notice;
select is((select (r ->> 'erros')::int >= 1 and r ? 'mudancas' and r ? 'avisos' from t_erro), true,
          'se a sugestão falhar, a rodada do Funil termina');

select * from finish();
rollback;
