-- =====================================================================
-- pgTAP — o direct do Instagram no CRM (migração 20261228150000, Imova)
--
-- Prova: a mensagem entra uma vez só, com quem escreveu, e abre a janela de 24 h; o eco do
-- que a equipe mandou não vira mensagem repetida; reação, edição, apagada e leitura mexem na
-- mensagem certa; um item com defeito não derruba os outros e é tentado de novo; só pessoa
-- com perfil responde, dentro da janela, sem CPF e nunca a quem pediu para parar; o aviso
-- vai para quem atende; NADA disso toca em `messages`, `conversations` ou na IA.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 295 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(61);

-- O banco de quem desenvolve pode ter a conta de mentira ligada: aqui começa sem nenhuma.
delete from public.ig_conta;

insert into public.allowed_users (email, role, note) values
  ('a295.g@teste.local', 'gestor', 'pgTAP 295'), ('a295.s@teste.local', 'sdr', 'pgTAP 295'),
  ('a295.l@teste.local', 'leitura', 'pgTAP 295');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000029501'::uuid, 'a295.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000029502'::uuid, 'a295.s@teste.local', '{"full_name":"Sam Sdr"}'),
  ('a0000000-0000-4000-8000-000000029503'::uuid, 'a295.l@teste.local', '{"full_name":"Lia Leitura"}');
create function pg_temp.entrar(n int, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-00000002950' || n, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
-- Uma mensagem como a Edge Function entrega.
create function pg_temp.item(p_mid text, p_texto text, p_extra jsonb default '{}', p_ha interval default '0')
returns jsonb language sql as $$
  select jsonb_build_object('tipo', 'mensagem', 'conta', '178410000295', 'pessoa', '900295001', 'nosso', false,
           'mid', p_mid, 'texto', p_texto, 'partes', '[{"tipo":"texto"}]'::jsonb,
           'em', floor(extract(epoch from now() - p_ha) * 1000)) || p_extra $$;
create function pg_temp.receber(p_chave text, variadic p_itens jsonb[]) returns jsonb language sql as $$
  select public.ig_webhook_receber(encode(extensions.digest(p_chave, 'sha256'), 'hex'), to_jsonb(p_itens)) $$;
create function pg_temp.conversa(p_pessoa text default '900295001') returns public.ig_conversas language sql as $$
  select c from public.ig_conversas c where c.conta_id = '178410000295' and c.igsid = p_pessoa $$;
create function pg_temp.msg(p_mid text) returns public.ig_mensagens language sql as $$
  select m from public.ig_mensagens m where m.mid = p_mid and m.parte = 0 $$;
create function pg_temp.enviar(n int, p_papel text, p_texto text, p_pedido uuid default gen_random_uuid())
returns jsonb language plpgsql as $$
declare v jsonb; v_conv uuid := (pg_temp.conversa()).id;
begin
  perform pg_temp.entrar(n, p_papel);
  v := public.ig_enviar_preparar(v_conv, p_texto, p_pedido);
  perform pg_temp.sair();
  return v;
end $$;

create temp table antes as
  select (select count(*) from public.messages) as msgs, (select count(*) from public.conversations) as convs,
         (select count(*) from public.ai_runs) as ia, (select count(*) from public.organizations) as fichas;

-- 1. A mensagem chega
select is(pg_temp.receber('e1', pg_temp.item('m1', 'Oi, ainda tem lote em Pipa?')) ->> 'duplicado', 'false', 'a primeira entrega entra');
select is((pg_temp.msg('m1')).texto, 'Oi, ainda tem lote em Pipa?', 'com o texto que a pessoa escreveu');
select is((pg_temp.msg('m1')).origem || '/' || (pg_temp.msg('m1')).direcao, 'cliente/in', 'do cliente para nós');
select is((pg_temp.conversa()).nao_lidas, 1, 'uma por ler');
select is((pg_temp.conversa()).resumo, 'Oi, ainda tem lote em Pipa?', 'a lista mostra o começo dela');
select ok((pg_temp.conversa()).ultima_recebida_em > now() - interval '1 minute', 'a janela de 24 h abriu');
select is(pg_temp.receber('e1', pg_temp.item('m1', 'Oi, ainda tem lote em Pipa?')) ->> 'duplicado', 'true', 'a reentrega igual é reconhecida');
select is(pg_temp.receber('e1b', pg_temp.item('m1', 'Oi, ainda tem lote em Pipa?')) -> 'feitos', '{"repetida": 1}'::jsonb,
  'a mesma mensagem noutro lote também não repete');
select is((select count(*)::int from public.ig_mensagens where mid = 'm1'), 1, 'uma linha só');
select is((pg_temp.conversa()).nao_lidas, 1, 'e continua uma por ler');

-- 2. O aviso no celular
select is((select count(*)::int from app.push_fila where tipo = 'instagram' and caminho like '%' || (pg_temp.conversa()).id),
  (select count(*)::int from app.avisos_quem_atende()), 'sem ninguém na conversa, avisa todos que atendem');
select ok(exists (select 1 from app.avisos_catalogo() where tipo = 'instagram'), 'o tipo está no catálogo de avisos');
select is((select count(*)::int from app.push_fila where tipo = 'instagram' and pessoa_id = 'a0000000-0000-4000-8000-000000029503'), 0,
  'quem só lê não é avisado');
select pg_temp.receber('velha', pg_temp.item('m0', 'mensagem velha', '{"pessoa":"900295009"}', '2 hours'));
select is((select count(*)::int from app.push_fila where tipo = 'instagram' and caminho like '%' || (pg_temp.conversa('900295009')).id), 0,
  'mensagem velha entra, mas não toca o celular');

-- 3. Foto, story e o que não conhecemos
select pg_temp.receber('e2', pg_temp.item('m2', null,
  '{"partes":[{"tipo":"imagem","url":"https://lookaside.fbsbx.com/a"},{"tipo":"imagem","url":"https://lookaside.fbsbx.com/b"}]}'));
select is((select count(*)::int from public.ig_mensagens where mid = 'm2'), 2, 'duas fotos, duas linhas');
select is((pg_temp.conversa()).resumo, 'Foto', 'a lista diz Foto');
select is((pg_temp.conversa()).nao_lidas, 2, 'mas conta como uma mensagem');
select is(jsonb_array_length(public.ig_pendencias() -> 'midias'), 2, 'as duas esperam a cópia do arquivo');
select is(jsonb_array_length(public.ig_pendencias() -> 'midias'), 0, 'pedida agora, só tenta de novo daqui a minutos');
update public.ig_mensagens set midia_proxima_em = now() where mid = 'm2';
select is((public.ig_pendencias(false) -> 'midias' -> 0 is not null)::text || (select max(midia_tentativas) from public.ig_mensagens where mid = 'm2'), 'true1',
  'olhar não gasta tentativa');
do $$ begin perform public.ig_pendencias(); end $$;
select is((select min(midia_proxima_em) from public.ig_mensagens where mid = 'm2'), now() + interval '8 minutes',
  'a segunda tentativa que falhar espera 8 minutos');
select public.ig_midia_gravar((pg_temp.msg('m2')).id, 'instagram/x/y.jpg', 'image/jpeg');
select is((pg_temp.msg('m2')).media_url, null, 'copiada, o endereço que vence sai');
select pg_temp.receber('e3', pg_temp.item('m3', null, '{"partes":[{"tipo":"holograma"}],"bruto":{"x":1}}'));
select is((pg_temp.msg('m3')).tipo, 'outro', 'tipo novo entra como outro, sem se perder');

-- 4. O que mexe na mensagem que já existe
select pg_temp.receber('e4', '{"tipo":"reacao","conta":"178410000295","pessoa":"900295001","mid":"m1","emoji":"😍"}'::jsonb);
select is((pg_temp.msg('m1')).reacao, '😍', 'a reação fica na mensagem');
select pg_temp.receber('e5', '{"tipo":"edicao","conta":"178410000295","pessoa":"900295001","mid":"m1","texto":"Oi, tem lote?"}'::jsonb);
select is((pg_temp.msg('m1')).texto, 'Oi, tem lote?', 'a edição troca o texto');
select pg_temp.receber('e6', '{"tipo":"apagada","conta":"178410000295","pessoa":"900295001","mid":"m2"}'::jsonb);
select ok((pg_temp.msg('m2')).apagada_em is not null, 'a apagada fica marcada');
select is(public.ig_pendencias() -> 'apagar' -> 0 ->> 'caminho', 'instagram/x/y.jpg', 'e o arquivo dela sai do balde');
select is(pg_temp.receber('e7', '{"tipo":"reacao","conta":"178410000295","pessoa":"900295001","mid":"nunca","emoji":"👍"}'::jsonb) -> 'erros',
  '[]'::jsonb, 'reação a mensagem que não temos não é erro');

-- 5. Um item com defeito não leva os outros
select is(jsonb_array_length(pg_temp.receber('e8', pg_temp.item('m8', 'boa'), '{"tipo":"mensagem","conta":"178410000295"}'::jsonb) -> 'erros'), 1,
  'o item com defeito é apontado');
select is((pg_temp.msg('m8')).texto, 'boa', 'e o bom entra');
select ok((select erro is not null from public.ig_entregas order by id desc limit 1), 'a entrega fica marcada para tentar de novo');
update public.ig_entregas set recebida_em = now() - interval '10 minutes' where erro is not null;
select app.ig_rotina();
select is((select tentativas::int from public.ig_entregas where erro is not null order by id desc limit 1), 2, 'e a rotina tenta de novo');

-- 6. Responder
select is(pg_temp.enviar(3, 'leitura', 'oi') ->> 'motivo', 'sem_permissao', 'quem só lê não responde');
select is(pg_temp.enviar(2, 'sdr', '   ') ->> 'motivo', 'texto_vazio', 'vazio não sai');
select is(pg_temp.enviar(2, 'sdr', repeat('ã', 501)) ->> 'motivo', 'texto_longo', 'o teto é em bytes: acento conta dois');
select is(pg_temp.enviar(2, 'sdr', 'meu cpf é 529.982.247-25') ->> 'motivo', 'tem_cpf', 'CPF não sai do CRM');
create temp table envio as select pg_temp.enviar(2, 'sdr', 'Tem sim! Posso mandar as fotos?', 'b0000000-0000-4000-8000-000000000295') as r;
select is((select r ->> 'para' from envio), '900295001', 'o SDR responde a pessoa certa');
select is(pg_temp.enviar(2, 'sdr', 'Tem sim! Posso mandar as fotos?', 'b0000000-0000-4000-8000-000000000295') ->> 'repetido', 'true',
  'tocar duas vezes não manda duas vezes');
-- O eco chega antes da confirmação.
select is(pg_temp.receber('e9', pg_temp.item('m9', 'Tem sim! Posso mandar as fotos?', '{"nosso":true}')) -> 'feitos', '{"eco_do_crm": 1}'::jsonb,
  'o eco do que saiu do CRM encontra a linha que já existe');
select public.ig_enviar_concluir((select (r ->> 'mensagem_id')::uuid from envio), 'm9');
select is((select count(*)::int from public.ig_mensagens where mid = 'm9'), 1, 'sem mensagem repetida');
select is((pg_temp.msg('m9')).enviada_por, 'a0000000-0000-4000-8000-000000029502'::uuid, 'e com o nome de quem mandou');
select is((pg_temp.conversa()).nao_lidas, 0, 'respondeu: nada por ler');
select is((pg_temp.conversa()).atendente_id, 'a0000000-0000-4000-8000-000000029502'::uuid, 'quem respondeu atende');
delete from app.push_fila where tipo = 'instagram';
select pg_temp.receber('e10', pg_temp.item('m10', 'Pode sim'));
select is((select array_agg(pessoa_id) from app.push_fila where tipo = 'instagram'),
  array['a0000000-0000-4000-8000-000000029502'::uuid], 'daí em diante o aviso é só de quem atende');
select ok(exists (select 1 from public.audit_log where table_name = 'ig_mensagens' and actor_id = 'a0000000-0000-4000-8000-000000029502'),
  'o envio fica na auditoria');

-- 7. A equipe respondeu pelo próprio Instagram
select pg_temp.receber('e11', pg_temp.item('m11', 'Respondi pelo celular', '{"nosso":true}'));
select is((pg_temp.msg('m11')).origem, 'instagram', 'aparece no CRM como resposta pelo Instagram');
select is((pg_temp.conversa()).nao_lidas, 0, 'e tira o por ler');
select pg_temp.receber('e12', jsonb_build_object('tipo', 'leitura', 'conta', '178410000295', 'pessoa', '900295001',
  'em', floor(extract(epoch from now()) * 1000)));
select is((pg_temp.msg('m9')).situacao::text, 'read', 'a pessoa leu a nossa resposta');

-- 8. A janela e quem pediu para parar
update public.ig_conversas set ultima_recebida_em = now() - interval '25 hours' where id = (pg_temp.conversa()).id;
select is(pg_temp.enviar(1, 'gestor', 'oi') ->> 'motivo', 'janela_fechada', 'depois de 24 h não sai');
select pg_temp.receber('e13', pg_temp.item('m13', 'Não quero mais receber mensagem'));
select is(pg_temp.enviar(1, 'gestor', 'tudo bem') ->> 'motivo', 'pediu_para_parar', 'quem pediu para parar não recebe');
select pg_temp.entrar(1, 'gestor');
select is(public.ig_liberar_envio((pg_temp.conversa()).id) ->> 'ok', 'false', 'e não dá para liberar antes de a pessoa voltar');
select pg_temp.sair();

-- 8b. A chave da Meta com defeito não fica batendo na porta a cada minuto
select is(public.ig_pendencias() ->> 'conferir_conta', 'true', 'sem conta ligada, a rotina confere a conta');
select public.ig_conta_gravar(null, null, null, null, 'chave inválida');
select is(public.ig_pendencias() ->> 'conferir_conta', 'false', 'a Meta recusou a chave: espera 1 hora para tentar de novo');
select public.ig_conta_gravar('178410000295', 'imova', 'Imova', array['messages']);
select ok((select not (value ? 'erro') from public.app_settings where key = 'instagram.direct'), 'ligou: o erro sai');

-- 9. Quem lê e quem escreve
select pg_temp.entrar(2, 'sdr');
select ok((select count(*) from public.ig_conversas where conta_id = '178410000295') = 2, 'o SDR vê as conversas');
select throws_ok($$ select bruto from public.ig_mensagens limit 1 $$, '42501', null, 'mas não o aviso cru da Meta');
select throws_ok($$ insert into public.ig_conversas (conta_id, igsid) values ('1', '900') $$, '42501', null, 'nem escreve direto na tabela');
select throws_ok($$ select public.ig_webhook_receber(repeat('a', 64), '[]') $$, '42501', null, 'nem finge ser a Meta');
select pg_temp.sair();

-- 10. O WhatsApp, as fichas e a IA não foram tocados
select is((select row(count(*))::text from public.messages), (select row(msgs)::text from antes), 'nenhuma mensagem de WhatsApp nasceu');
select is((select count(*) from public.conversations), (select convs from antes), 'nenhuma conversa de WhatsApp nasceu');
select is((select row((select count(*) from public.ai_runs), (select count(*) from public.organizations))::text),
  (select row(ia, fichas)::text from antes), 'a IA não foi chamada e nenhuma ficha nasceu');

select * from finish();
rollback;
