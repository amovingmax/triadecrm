-- =====================================================================
-- pgTAP — Oportunidades: achar terrenos bons para a Imova captar
-- (migração 20261201230000, Imova)
--
-- Prova:
--   1. o relógio: só terreno à venda, que o Cientista conta (estado ok), que
--      não é nosso, com 6 parecidos ou mais (mesma região e tipo, área entre a
--      metade e o dobro), de 25% a 60% abaixo deles; uma vez por anúncio; o
--      que saiu do ar sai da lista; o que ficou na fila volta até três vezes;
--   2. a porta do worker: o anúncio, a região com a cidade e os parecidos
--      (quantos, mediana, quartis e os 5 mais perto);
--   3. a gravação: vale com o porquê vai à lista; descarte com motivo; vale
--      sem porquê e erro não vão; uma vez só;
--   4. a tela: só a gestão vê; "Vamos atrás" vira tarefa no Meu dia de quem
--      decidiu; "Não serve" pede o motivo; "Captado" e "Não deu" fecham a
--      tarefa; quem decidiu aparece na recusa;
--   5. o aviso no celular dos admins, uma vez por oportunidade nova; o tipo
--      novo no catálogo; o diário, as permissões e os relógios.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 225 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(76);

-- 29/12/2026: a lista fica guardada sem avisar (`oportunidades.aviso`). Aqui se prova o
-- aviso ligado; o desligado está no 303.
update public.app_settings set value = '{"ligado": true}' where key = 'oportunidades.aviso';

insert into public.allowed_users (email, role, note) values
  ('a225@teste.local', 'admin', 'pgTAP 225'),
  ('g225@teste.local', 'gestor', 'pgTAP 225'),
  ('e225@teste.local', 'embaixador', 'pgTAP 225');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000022501'::uuid, 'a225@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000022502'::uuid, 'g225@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000022503'::uuid, 'e225@teste.local', '{"full_name":"Eva Embaixadora"}');

create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022501'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022502'::uuid $$;
create function pg_temp.eva() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000022503'::uuid $$;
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

-- O mercado do teste: só os anúncios daqui contam.
delete from public.mercado_oportunidades;
set local session_replication_role = replica;
update public.mercado_anuncios set estado = 'vencido' where estado = 'ok';
insert into public.mercado_coletas (fonte, coletor_versao, situacao, fim)
values ('chavesnamao-mcp', 'pgtap225', 'ok', now());
create temp table t225 (chave text primary key, id uuid);
grant select on t225 to authenticated;
create function pg_temp.an(p_chave text, p_tipo text, p_preco bigint, p_area numeric,
                           p_regiao text default 'parnamirim-parque-das-nacoes', p_extra jsonb default '{}')
returns uuid language plpgsql as $$
declare v uuid; c bigint := (select max(id) from public.mercado_coletas where coletor_versao = 'pgtap225');
begin
  insert into public.mercado_anuncios (fonte, id_externo, url, modo, tipo, sub, titulo, preco, area_total,
                                       bairro, cidade, regiao_id, primeira_coleta_id, ultima_coleta_id, estado,
                                       possivel_mesmo_imovel, nosso_imovel_codigo, verificado_em)
  values ('chavesnamao-mcp', 'pgtap225-' || p_chave, 'https://exemplo-permitido.com.br/imovel/' || p_chave,
          coalesce(p_extra ->> 'modo', 'venda'), p_tipo, coalesce(p_extra ->> 'sub', p_tipo),
          coalesce(p_extra ->> 'titulo', 'Terreno à venda ' || p_chave), p_preco, p_area,
          coalesce(p_extra ->> 'bairro', 'Parque das Nações'), coalesce(p_extra ->> 'cidade', 'Parnamirim'),
          p_regiao, c, c, coalesce(p_extra ->> 'estado', 'ok'),
          coalesce((p_extra ->> 'possivel')::boolean, false), p_extra ->> 'nosso',
          case when (p_extra ->> 'conferido')::boolean then now() end)
  returning id into v;
  insert into t225 values (p_chave, v);
  return v;
end $$;
-- Dez parecidos de 360 m², de R$ 650 a R$ 740 o m².
select pg_temp.an('base-' || g, 'terreno', (640 + 10 * g) * 360, 360) from generate_series(1, 10) g;
select pg_temp.an('barato', 'terreno', 110000, 360, 'parnamirim-parque-das-nacoes', '{"conferido": true}');   -- R$ 305,56/m²
select pg_temp.an('limite', 'terreno', 180000, 360);   -- R$ 500/m²
select pg_temp.an('muito_barato', 'terreno', 50000, 360);   -- R$ 138,89/m²: erro do anúncio
select pg_temp.an('pouco_barato', 'terreno', 207000, 360);   -- R$ 575/m²: 85% dos parecidos
select pg_temp.an('gleba', 'terreno', 300000, 5000);   -- sem parecidos do tamanho dele
-- Casas com parecidos: a barata não entra (só terreno, por enquanto).
select pg_temp.an('casa-base-' || g, 'casa', (1990 + 10 * g) * 360, 360) from generate_series(1, 6) g;
select pg_temp.an('casa', 'casa', 360000, 360);
-- Preços diferentes do "barato": a regra do mesmo lote repetido não pode ser o que os tira.
select pg_temp.an('fora', 'terreno', 115000, 360, 'parnamirim-parque-das-nacoes', '{"estado": "fora"}');
select pg_temp.an('possivel', 'terreno', 112000, 360, 'parnamirim-parque-das-nacoes', '{"possivel": true}');
-- Um quase gêmeo de outro anúncio (o Cientista conta só o representante do grupo).
select pg_temp.an('gemeo', 'terreno', 113000, 360);
update public.mercado_anuncios set grupo_dup = (select id from t225 where chave = 'base-1')
 where id = (select id from t225 where chave = 'gemeo');
select pg_temp.an('aluguel-base-' || g, 'terreno', 2000 + 10 * g, 360, 'parnamirim-parque-das-nacoes', '{"modo": "aluguel"}')
  from generate_series(1, 6) g;
select pg_temp.an('aluguel', 'terreno', 1000, 360, 'parnamirim-parque-das-nacoes', '{"modo": "aluguel"}');
-- Candelária com só 5 parecidos: a barata de lá não entra.
select pg_temp.an('cand-base-' || g, 'terreno', (590 + 10 * g) * 360, 360, 'natal-candelaria', '{"bairro": "Candelária", "cidade": "Natal"}')
  from generate_series(1, 5) g;
select pg_temp.an('sozinho', 'terreno', 108000, 360, 'natal-candelaria', '{"bairro": "Candelária", "cidade": "Natal"}');
set local session_replication_role = origin;

create function pg_temp.op(p_chave text) returns uuid language sql stable as $$
  select o.id from public.mercado_oportunidades o where o.anuncio_id = (select id from t225 where chave = p_chave)
$$;
create function pg_temp.sit(p_chave text) returns text language sql stable as $$
  select o.situacao from public.mercado_oportunidades o where o.id = pg_temp.op(p_chave)
$$;
create function pg_temp.na_fila(p_chave text) returns bigint language sql stable as $$
  select count(*) from public.ingest_dedup d
   where d.queue = 'ai_jobs' and d.idempotency_key like 'avaliar_oportunidade:' || pg_temp.op(p_chave) || ':%'
$$;

-- ---------------------------------------------------------------------
-- 1. O relógio
-- ---------------------------------------------------------------------
select is(app.oportunidades_rodar(), 2, 'dois terrenos de 25% a 60% abaixo dos parecidos');
select is(pg_temp.sit('barato'), 'na_fila', 'o de R$ 306/m² vai à IA');
select is(pg_temp.sit('limite'), 'na_fila', 'o de R$ 500/m² também');
select is((select count(*) from public.mercado_oportunidades o
            where o.anuncio_id in (select id from t225 where chave in ('muito_barato', 'pouco_barato', 'gleba', 'casa', 'gemeo',
                                                                         'fora', 'possivel', 'aluguel', 'sozinho')
                                                          or chave like '%base-%')), 0::bigint,
          'fora: mais de 60% abaixo (erro), só 15% abaixo, sem parecidos do tamanho, casa, quase gêmeo, barrado pela conferência, possível nosso, aluguel, região com menos de 6');
select is((select mediana_parecidos from public.mercado_oportunidades where id = pg_temp.op('barato')), 675.00,
          'a mediana dos 14 parecidos (o "possível nosso" fica fora da lista, mas é preço de mercado)');
select is((select n_parecidos from public.mercado_oportunidades where id = pg_temp.op('barato')), 14, 'quantos parecidos');
select is((select razao from public.mercado_oportunidades where id = pg_temp.op('barato')), 0.45, 'a razão');
select is(pg_temp.na_fila('barato'), 1::bigint, 'uma chave na fila da IA');
select is((select q.message ->> 'purpose' from pgmq.q_ai_jobs q where q.message ->> 'oportunidade_id' = pg_temp.op('barato')::text),
          'avaliar_oportunidade', 'o trabalho é avaliar_oportunidade');
select is(app.oportunidades_rodar(), 0, 'rodar de novo não repete');

-- ---------------------------------------------------------------------
-- 2. A porta do worker
-- ---------------------------------------------------------------------
select is(public.oportunidade_entrada(gen_random_uuid()) -> 'existe', 'false'::jsonb, 'oportunidade que não existe');
create temp table t_ent as select public.oportunidade_entrada(pg_temp.op('barato')) as e;
select is((select e -> 'anuncio' ->> 'titulo' from t_ent), 'Terreno à venda barato', 'o título do anúncio');
select is((select (e -> 'anuncio' ->> 'preco')::bigint from t_ent), 110000::bigint, 'o preço');
select is((select (e -> 'anuncio' ->> 'm2')::int from t_ent), 306, 'o m² arredondado');
select is((select e -> 'anuncio' ->> 'fonte' from t_ent), (select nome from public.mercado_fontes where id = 'chavesnamao-mcp'),
          'o nome da fonte');
select is((select (e -> 'anuncio' ->> 'conferido')::boolean from t_ent), true, 'conferido pelo Cientista');
select is((select e -> 'regiao' ->> 'cidade' from t_ent), 'Parnamirim', 'a cidade da região (para pegar outro município)');
select is((select (e -> 'parecidos' ->> 'n')::int from t_ent), 14, 'os parecidos');
select is((select (e -> 'parecidos' ->> 'mediana')::int from t_ent), 675, 'a mediana');
select is((select jsonb_array_length(e -> 'parecidos' -> 'exemplos') from t_ent), 5, 'os 5 de área mais perto');
select ok((select not (e::text like '%telefone%' or e -> 'anuncio' ? 'bruto' or e -> 'anuncio' ? 'url') from t_ent),
          'nem o bruto nem o link vão à IA');

-- ---------------------------------------------------------------------
-- 3. A gravação
-- ---------------------------------------------------------------------
select is(public.oportunidade_gravar(pg_temp.op('barato'), null) ->> 'motivo', 'sem_resposta', 'sem resposta não grava');
select is(public.oportunidade_gravar(pg_temp.op('barato'), true, null, 'Pede menos da metade dos parecidos.',
                                     'Conferir a escritura.', null, 'oportunidade-de-captacao@v1') ->> 'situacao',
          'aberta', 'vale, com o porquê: vai à lista');
select is((select conferir from public.mercado_oportunidades where id = pg_temp.op('barato')), 'Conferir a escritura.',
          'o que conferir fica');
select is(public.oportunidade_gravar(pg_temp.op('barato'), false) ->> 'motivo', 'ja_avaliada', 'uma vez só');
select is(public.oportunidade_gravar(pg_temp.op('limite'), false, 'outro_municipio', 'É de Macaíba.', 'x') ->> 'situacao',
          'descartada_ia', 'não vale: descartada pela IA');
select is((select descarte || '/' || coalesce(conferir, '-') from public.mercado_oportunidades where id = pg_temp.op('limite')),
          'outro_municipio/-', 'com o motivo, e sem o "conferir"');
update public.mercado_oportunidades set situacao = 'na_fila', avaliado_em = null where id = pg_temp.op('limite');
select is(public.oportunidade_gravar(pg_temp.op('limite'), false, 'inventado', 'x') ->> 'situacao', 'descartada_ia',
          'motivo fora da lista...');
select is((select descarte from public.mercado_oportunidades where id = pg_temp.op('limite')), 'outro', '... vira "outro"');
update public.mercado_oportunidades set situacao = 'na_fila', avaliado_em = null where id = pg_temp.op('limite');
select is(public.oportunidade_gravar(pg_temp.op('limite'), true, null, '   ') ->> 'situacao', 'erro',
          'vale sem dizer por quê não vai à equipe');
update public.mercado_oportunidades set situacao = 'na_fila', avaliado_em = null where id = pg_temp.op('limite');
select is(public.oportunidade_gravar(pg_temp.op('limite'), null, null, null, null, null, null, 'erro_do_modelo') ->> 'situacao',
          'erro', 'o erro do modelo fica anotado');

-- O que ficou na fila volta, até três vezes.
update public.mercado_oportunidades set situacao = 'na_fila', avaliado_em = null, tentativas = 1,
       enfileirado_em = now() - interval '21 hours'
 where id = pg_temp.op('limite');
select is(app.oportunidades_rodar(), 1, 'parada na fila há mais de 20 horas: volta');
select is(pg_temp.na_fila('limite'), 2::bigint, 'com uma chave nova');
update public.mercado_oportunidades set tentativas = 3, enfileirado_em = now() - interval '21 hours'
 where id = pg_temp.op('limite');
select is(app.oportunidades_rodar(), 0, 'na terceira, não volta...');
select is(pg_temp.sit('limite'), 'erro', '... e vira erro');

-- ---------------------------------------------------------------------
-- 4. A tela
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.eva(), 'embaixador');
select is(public.oportunidades_lista(), '{"abertas": [], "em_andamento": []}'::jsonb, 'embaixador não vê');
select is((select count(*) from public.mercado_oportunidades), 0::bigint, 'nem a tabela');
select is(public.oportunidade_decidir(pg_temp.op('barato'), 'vamos_atras') ->> 'motivo', 'sem_permissao', 'nem decide');
select pg_temp.sair();

select pg_temp.entrar(pg_temp.gil(), 'gestor');
create temp table t_lista as select public.oportunidades_lista() as l;
select is((select jsonb_array_length(l -> 'abertas') from t_lista), 1, 'a gestão vê a aberta');
select is((select l -> 'abertas' -> 0 ->> 'regiao' from t_lista), 'Parque das Nações, Parnamirim', 'com o nome da região');
select is((select (l -> 'abertas' -> 0 ->> 'razao')::numeric from t_lista), 0.45, 'a conta');
select is((select (l -> 'abertas' -> 0 ->> 'parecidos')::int from t_lista), 14, 'quantos parecidos');
select is((select l -> 'abertas' -> 0 ->> 'porque' from t_lista), 'Pede menos da metade dos parecidos.', 'o porquê da IA');
select ok((select (l -> 'abertas' -> 0 ->> 'url') like 'https://%' from t_lista), 'o link do anúncio, para a equipe');
select is(public.oportunidade_decidir(pg_temp.op('barato'), 'nao_serve') ->> 'motivo', 'motivo_invalido',
          '"Não serve" pede o motivo');
create temp table t_dec as select public.oportunidade_decidir(pg_temp.op('barato'), 'vamos_atras') as r;
select is((select r ->> 'situacao' from t_dec), 'vamos_atras', '"Vamos atrás"');
select is((select t.assignee_id from public.tasks t where t.id = (select (r ->> 'task_id')::uuid from t_dec)), pg_temp.gil(),
          'vira tarefa de quem decidiu');
select ok((select t.title like 'Captação: procurar o dono do terreno de 360 m² em Parque das Nações, pedem R$ 110.000%'
             and t.origin = 'system' and t.status = 'todo' and t.organization_id is null
             from public.tasks t where t.id = (select (r ->> 'task_id')::uuid from t_dec)),
          'com o terreno, o lugar e o preço no título');
select is((select jsonb_array_length(l -> 'em_andamento') from (select public.oportunidades_lista() as l) x), 1,
          'passa para "em andamento"');
select is((select jsonb_array_length(l -> 'abertas') from (select public.oportunidades_lista() as l) x), 0,
          'e sai das abertas');
select pg_temp.sair();
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.oportunidade_decidir(pg_temp.op('barato'), 'vamos_atras') ->> 'por', 'Gil Gestor',
          'quem chegar depois sabe quem já foi atrás');
select is(public.oportunidade_decidir(pg_temp.op('barato'), 'nao_deu', 'qualquer') ->> 'motivo', 'motivo_invalido',
          '"Não deu" com motivo fora da lista');
select is(public.oportunidade_decidir(pg_temp.op('barato'), 'captado') ->> 'situacao', 'captado', '"Captado"');
select is((select t.status::text from public.tasks t
            where t.id = (select task_id from public.mercado_oportunidades where id = pg_temp.op('barato'))),
          'done', 'e a tarefa fecha');
select is(public.oportunidade_decidir(pg_temp.op('barato'), 'captado') ->> 'motivo', 'nao_esta_em_andamento',
          'uma vez só');
select is(public.oportunidade_decidir(pg_temp.op('barato'), 'jogar_fora') ->> 'motivo', 'acao_invalida', 'ação que não existe');
select pg_temp.sair();

-- "Não serve" e "Não deu", na outra.
update public.mercado_oportunidades set situacao = 'aberta' where id = pg_temp.op('limite');
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.oportunidade_decidir(pg_temp.op('limite'), 'nao_serve', 'nao_e_barato', 'O terreno é de esquina, ok.') ->> 'situacao',
          'nao_serve', '"Não serve", com o motivo');
select pg_temp.sair();
select is((select motivo || '/' || nota from public.mercado_oportunidades where id = pg_temp.op('limite')),
          'nao_e_barato/O terreno é de esquina, ok.', 'o motivo e a nota ficam');
update public.mercado_oportunidades set situacao = 'vamos_atras', task_id = null where id = pg_temp.op('limite');
select pg_temp.entrar(pg_temp.gil(), 'gestor');
select is(public.oportunidade_decidir(pg_temp.op('limite'), 'nao_deu', 'dono_nao_quis') ->> 'situacao', 'nao_deu',
          '"Não deu", com o motivo');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 5. Saiu do ar, o aviso, o catálogo, o diário, as permissões
-- ---------------------------------------------------------------------
set local session_replication_role = replica;
select pg_temp.an('novo', 'terreno', 120000, 360);   -- R$ 333/m²
set local session_replication_role = origin;
select is(app.oportunidades_rodar(), 1, 'a próxima coleta traz um novo');
select is(public.oportunidade_gravar(pg_temp.op('novo'), true, null, 'Pede metade dos parecidos.') ->> 'situacao', 'aberta',
          '(e a IA diz que vale)');
select ok(app.oportunidades_avisar() >= 1, 'o aviso sai para os admins');
select ok((select p.corpo = 'Oportunidade de captação: terreno de 360 m² em Parque das Nações, R$ 333/m² (os parecidos pedem R$ 670/m²).'
                  and p.caminho = '/anuncios/oportunidades'
             from app.push_fila p where p.pessoa_id = pg_temp.ana() and p.tipo = 'oportunidade'),
          'com a melhor oportunidade e o caminho da tela');
select is((select count(*) from app.push_fila p where p.pessoa_id = pg_temp.gil() and p.tipo = 'oportunidade'), 0::bigint,
          'só para admin');
select is(app.oportunidades_avisar(now() + interval '4 days'), 0, 'a mesma oportunidade não avisa de novo, nem dias depois');
set local session_replication_role = replica;
update public.mercado_anuncios set estado = 'vencido', saiu_do_ar_em = now() where id = (select id from t225 where chave = 'novo');
set local session_replication_role = origin;
select is(app.oportunidades_rodar(), 0, 'na rodada seguinte...');
select is(pg_temp.sit('novo'), 'saiu_do_ar', '... a que saiu do ar sai da lista');

-- O mesmo lote anunciado de novo: uma oportunidade só, na rodada seguinte e na mesma rodada.
set local session_replication_role = replica;
select pg_temp.an('repetido', 'terreno', 110000, 360);   -- igual ao "barato"
select pg_temp.an('dup-a', 'terreno', 100000, 300);
select pg_temp.an('dup-b', 'terreno', 100000, 300);
set local session_replication_role = origin;
select is(app.oportunidades_rodar(), 1, 'o mesmo lote de novo não volta, e dois iguais na mesma rodada viram um');
select is((select count(*) from public.mercado_oportunidades o
            where o.anuncio_id = (select id from t225 where chave = 'repetido')), 0::bigint,
          'o repetido do "barato" fica fora');
select is((select count(*) from public.mercado_oportunidades o
            where o.anuncio_id in (select id from t225 where chave in ('dup-a', 'dup-b'))), 1::bigint,
          'dos dois iguais, um só');

select is((select nome from app.avisos_catalogo() where tipo = 'oportunidade'), 'Oportunidade de captação',
          'o tipo novo, que cada um pode desligar');
-- 16 desde 09/12/2026: a "Vantagem para aprovar" (20261209100000).
select is((select count(*)::int from app.avisos_catalogo()), 22, 'e os outros da Imova continuam lá (22 com o aviso ligado, 29/12)');
select is((select agente || '/' || tarefa from app.diario_tarefa('avaliar_oportunidade')), 'oportunidades/avaliar_oportunidade',
          'no diário, a tarefa é do agente Oportunidades');
select ok(not has_function_privilege('authenticated', 'public.oportunidade_entrada(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.oportunidade_gravar(uuid, boolean, text, text, text, bigint, text, text)', 'execute'),
          'as portas do worker não são da tela');
select ok(not has_function_privilege('authenticated', 'app.oportunidades_rodar(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.oportunidades_avisar(timestamptz)', 'execute'),
          'nem os relógios');
select ok(not exists (select 1 from cron.job where jobname like 'oportunidades_%')
          and (select schedule from cron.job where jobname = 'diretor_rodar') = '* * * * *',
          'sem horário marcado: o Diretor passa quando a coleta acaba (20261203150000)');

select * from finish();
rollback;
