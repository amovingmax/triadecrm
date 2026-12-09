-- =====================================================================
-- pgTAP — A Avaliadora confere a temperatura do Funil
-- (migração 20261209190000, Imova, 09/12/2026)
--
-- Prova:
--   1. o quente pelos pontos acerta quando pede visita em 7 dias e erra quando
--      não pede; o "quente na hora" não é conferido;
--   2. o frio que o Funil esfriou acerta quando some ou escreve sem pedir nada,
--      e erra quando pede visita em 7 dias; a primeira entrada fria (quem acabou
--      de chegar) não é conferida; o frio de quem já tinha pedido visita é
--      (correção 20261209200000);
--   3. a mudança com menos de 7 dias espera; conferir de novo não repete;
--   4. com 5 quentes e menos da metade certos, sai uma sugestão de subir a régua
--      de 6 para 7, uma só, e ela aparece no "Esperando vocês" da Avaliadora;
--   5. o SDR não vê nem decide; o gestor aprova e o Funil passa a usar a régua
--      nova; aprovar com a régua já mudada é recusado; recusar segura uma nova
--      sugestão por 14 dias;
--   6. ninguém chama de fora as funções da Avaliadora.
--
-- Roda em transação e desfaz tudo.
-- =====================================================================
begin;
select plan(27);

insert into public.allowed_users (email, role, note) values
  ('h248.g@teste.local', 'gestor', 'pgTAP 248'),
  ('h248.s@teste.local', 'sdr', 'pgTAP 248');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024801'::uuid, 'h248.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000024802'::uuid, 'h248.s@teste.local', '{"full_name":"Sara Sdr"}');

create function pg_temp.entrar(p_uid uuid, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

create temp table t248(chave text primary key, valor uuid);
grant select, insert on t248 to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select valor from t248 where chave = p $$;
grant execute on function pg_temp.id(text) to authenticated;

-- Começa sem conferências, sem sugestões e com a régua padrão (o banco de prévia pode ter dados).
delete from public.funil_conferencias;
-- E sem as mudanças de outros testes ou da prévia, para as contas abaixo serem só as daqui.
delete from public.funil_mudancas;
delete from public.funil_regua_sugestoes;
delete from public.app_settings where key = 'funil.regua';

-- Uma conversa de cliente e a mudança de temperatura dela, há p_dias.
create function pg_temp.mudou(p_chave text, p_tel text, p_para text, p_dias int, p_motivos text[])
returns uuid language plpgsql as $$
declare v_conv uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999999900', p_tel, 'Cliente ' || p_chave, now() - make_interval(days => p_dias))
  returning id into v_conv;
  insert into public.funil_mudancas (conversation_id, de, para, pontos, motivos, em, origem)
  -- O frio vem de morno (o Funil esfriou); 'f_chegou' é a primeira entrada, sem "de".
  values (v_conv, case when p_para = 'frio' and p_chave <> 'f_chegou' then 'morno' end,
          p_para, case p_para when 'quente' then 6 else 0 end, p_motivos,
          now() - make_interval(days => p_dias), 'funil');
  insert into t248 values (p_chave, v_conv);
  return v_conv;
end $$;

-- Uma leitura com a intenção, p_dias atrás.
create function pg_temp.leu(p_chave text, p_intencao text, p_dias numeric) returns void
language sql as $$
  insert into public.funil_leituras (conversation_id, ai_run_id, lida_em, intencao)
  values (pg_temp.id(p_chave), (random() * 1e12)::bigint + 248000000000000,
          now() - make_interval(secs => (p_dias * 86400)::double precision), p_intencao);
$$;

create function pg_temp.escreveu(p_chave text, p_dias numeric) returns void
language sql as $$
  insert into public.messages (conversation_id, direction, type, status, body, created_at)
  values (pg_temp.id(p_chave), 'in'::app.msg_direction, 'text'::app.msg_type, 'received'::app.msg_status,
          'oi', now() - make_interval(secs => (p_dias * 86400)::double precision));
$$;

do $$
begin
  -- Quentes pelos pontos, há 10 dias: um pede visita 3 dias depois; quatro não pedem.
  perform pg_temp.mudou('q_certo', '+5584999248001', 'quente', 10, array['pagamento', 'voltou_em_outro_dia']);
  perform pg_temp.leu('q_certo', 'PEDIU_VISITA', 7);
  perform pg_temp.mudou('q_erro1', '+5584999248002', 'quente', 10, array['pagamento']);
  perform pg_temp.mudou('q_erro2', '+5584999248003', 'quente', 11, array['pagamento']);
  perform pg_temp.mudou('q_erro3', '+5584999248004', 'quente', 12, array['pagamento']);
  perform pg_temp.mudou('q_erro4', '+5584999248005', 'quente', 13, array['pagamento']);
  -- Pede visita só 9 dias depois: fora da janela de 7.
  perform pg_temp.leu('q_erro4', 'PEDIU_VISITA', 4);
  -- Quente na hora: já pediu visita.
  perform pg_temp.mudou('q_direto', '+5584999248006', 'quente', 10, array['pediu_visita']);
  -- Frios: um some, um escreve sem pedir, um pede visita 5 dias depois.
  perform pg_temp.mudou('f_sumiu', '+5584999248007', 'frio', 10, array['mais_de_14_dias_sem_escrever']);
  perform pg_temp.mudou('f_escreveu', '+5584999248008', 'frio', 10, array['fora_do_assunto']);
  perform pg_temp.escreveu('f_escreveu', 8);
  perform pg_temp.mudou('f_pediu', '+5584999248009', 'frio', 10, array[]::text[]);
  perform pg_temp.leu('f_pediu', 'PEDIU_VISITA', 5);
  -- A primeira entrada fria (acabou de chegar) e o frio de quem já tinha pedido visita.
  perform pg_temp.mudou('f_chegou', '+5584999248011', 'frio', 10, array[]::text[]);
  perform pg_temp.mudou('f_pediu_antes', '+5584999248012', 'frio', 10,
                        array['mais_de_28_dias_sem_escrever', 'pediu_visita']);
  -- Recente: só 3 dias.
  perform pg_temp.mudou('recente', '+5584999248010', 'quente', 3, array['pagamento']);
end $$;

select ok((app.avaliadora_temperatura_rodar() ->> 'conferidas')::int >= 9, 'a rodada confere');
select is((select count(*)::int from public.funil_conferencias k join t248 t on t.valor = k.conversation_id), 9,
          'confere as 9 mudanças maduras que são palpite do Funil');

create function pg_temp.conf(p_chave text) returns text language sql as $$
  select coalesce((select resultado || ':' || o_que_houve from public.funil_conferencias
                    where conversation_id = pg_temp.id(p_chave)), 'nao_conferida')
$$;

-- 1. Quentes
select is(pg_temp.conf('q_certo'), 'acertou:pediu_visita', 'o quente que pediu visita em 7 dias acertou');
select is(pg_temp.conf('q_erro1'), 'errou:nao_pediu_visita', 'o quente que não pediu errou');
select is(pg_temp.conf('q_erro4'), 'errou:nao_pediu_visita', 'pedir depois dos 7 dias não conta');
select is(pg_temp.conf('q_direto'), 'nao_conferida', 'o quente na hora não é conferido');

-- 2. Frios
select is(pg_temp.conf('f_sumiu'), 'acertou:sumiu', 'o frio que sumiu acertou');
select is(pg_temp.conf('f_escreveu'), 'acertou:escreveu_sem_pedir', 'o frio que escreveu sem pedir acertou');
select is(pg_temp.conf('f_pediu'), 'errou:pediu_visita', 'o frio que pediu visita errou');
select is(pg_temp.conf('f_chegou'), 'nao_conferida', 'a primeira entrada fria não é conferida');
select is(pg_temp.conf('f_pediu_antes'), 'acertou:sumiu', 'o frio de quem já tinha pedido visita é conferido');

-- 3. Espera e não repete
select is(pg_temp.conf('recente'), 'nao_conferida', 'a mudança com menos de 7 dias espera');
select is(app.avaliadora_conferir_temperatura(), 0, 'conferir de novo não repete');

-- 4. A sugestão
select is((select de || '>' || para || '|' || quentes || '|' || certos from public.funil_regua_sugestoes
            where situacao = 'aberta'),
          '6.0>7.0|5|1', '5 quentes e 1 certo: sugere subir a régua de 6 para 7');
select is(app.avaliadora_sugerir_regua(), null, 'uma sugestão aberta por vez');
select ok(app.agentes_painel_esperando('avaliadora') -> 'itens' @> '[{"tipo":"regua","link":"/agentes/temperatura"}]'::jsonb,
          'a sugestão aparece no "Esperando vocês" da Avaliadora');

-- 5. Quem vê e quem decide
select pg_temp.entrar('a0000000-0000-4000-8000-000000024802'::uuid, 'sdr');
select is(public.avaliadora_temperatura(), null, 'o SDR não vê a conferência');
select is(public.avaliadora_regua_decidir((select id from public.funil_regua_sugestoes where situacao = 'aberta'), true) ->> 'motivo',
          'sem_permissao', 'o SDR não decide');
select pg_temp.sair();

select pg_temp.entrar('a0000000-0000-4000-8000-000000024801'::uuid, 'gestor');
select is((public.avaliadora_temperatura() -> 'resumo' -> 'quente')::text, '{"errou": 4, "acertou": 1}',
          'o gestor vê os acertos e erros dos quentes');
select is(public.avaliadora_regua_decidir((select id from public.funil_regua_sugestoes where situacao = 'aberta'), true) ->> 'regua_quente',
          '7.0', 'o gestor aprova e a régua vira 7');
select pg_temp.sair();
select is(app.funil_regua_quente(), 7.0, 'o Funil lê a régua nova');

-- O Funil usa a régua: 6 pontos (quer comprar, financiamento, escreveu em 2 dias) era quente; agora é morno.
do $$
declare v uuid;
begin
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, last_inbound_at)
  values ('whatsapp'::app.channel, '+5584999999900', '+5584999248020', 'Cliente seis', now())
  returning id into v;
  insert into t248 values ('seis', v);
end $$;
select pg_temp.escreveu('seis', 1);
select pg_temp.escreveu('seis', 0.01);
select pg_temp.leu('seis', 'QUER_COMPRAR', 0.005);
insert into public.funil_sinais (leitura_id, conversation_id, tipo, forte, em)
select l.id, l.conversation_id, 'perguntou_financiamento', true, l.lida_em
  from public.funil_leituras l where l.conversation_id = pg_temp.id('seis');
select is((select temperatura || '|' || pontos from app.funil_calcular(pg_temp.id('seis'))), 'morno|6',
          'com a régua 7, 6 pontos ficam morno');
update public.app_settings set value = '{"quente": 6}' where key = 'funil.regua';
select is((select temperatura from app.funil_calcular(pg_temp.id('seis'))), 'quente',
          'com a régua 6, os mesmos 6 pontos são quente');

-- Aprovar com a régua já mudada, e recusar.
insert into public.funil_regua_sugestoes (de, para, quentes, certos) values (7, 8, 5, 1);
select pg_temp.entrar('a0000000-0000-4000-8000-000000024801'::uuid, 'gestor');
select is(public.avaliadora_regua_decidir((select id from public.funil_regua_sugestoes where situacao = 'aberta'), true) ->> 'motivo',
          'regua_mudou', 'aprovar com a régua já mudada é recusado');
select is(public.avaliadora_regua_decidir((select id from public.funil_regua_sugestoes where situacao = 'aberta'), false) ->> 'ok',
          'true', 'o gestor recusa');
select pg_temp.sair();
select is(app.avaliadora_sugerir_regua(), null, 'depois de uma decisão, nenhuma sugestão por 14 dias');

-- 6. Ninguém chama de fora
select ok(not has_function_privilege('authenticated', 'app.avaliadora_temperatura_rodar(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.avaliadora_conferir_temperatura(timestamptz)', 'execute')
          and not has_function_privilege('anon', 'public.avaliadora_regua_decidir(bigint, boolean)', 'execute'),
          'ninguém chama de fora as funções da Avaliadora');

select * from finish();
rollback;
