-- =====================================================================
-- pgTAP — O Cientista avisa no celular quando há vantagem para aprovar
-- (migração 20261209100000, Imova)
--
-- Prova:
--   1. quem chama: só o banco (nada aberto para a tela); o tipo novo está no
--      catálogo de "Avisos no celular";
--   2. o texto: a lista dos imóveis e as frases do aviso, sem passar de 240;
--   3. o que entra no aviso: proposta nova e aprovada que voltou sozinha; não
--      entram a contestada, a vencida, a aprovada e a que a equipe devolveu;
--   4. o aviso: um para cada admin ativo (o gestor não), com o caminho da lista;
--      a mesma vantagem não avisa de novo; no máximo um aviso a cada 12 horas;
--      a que volta de novo para aprovação avisa de novo;
--   5. o Diretor: só entre 8h e 20h, só com a coleta parada e o motor quieto há
--      10 minutos, e anota a passagem ao Cientista.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 246 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(37);

insert into public.allowed_users (email, role, note) values
  ('a246@teste.local', 'admin', 'pgTAP 246'),
  ('g246@teste.local', 'gestor', 'pgTAP 246');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000024601'::uuid, 'a246@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000024602'::uuid, 'g246@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.ana() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000024601'::uuid $$;
create function pg_temp.gil() returns uuid language sql immutable as $$
  select 'a0000000-0000-4000-8000-000000024602'::uuid $$;

-- Natal, hoje, na hora dada (pode passar de 24: amanhã).
create function pg_temp.hoje_as(p_hora numeric) returns timestamptz language sql stable as $$
  select ((now() at time zone 'America/Fortaleza')::date + make_interval(secs => p_hora * 3600))
         at time zone 'America/Fortaleza'
$$;

create temp table t246 (chave text primary key, id uuid);
create function pg_temp.id(p_chave text) returns uuid language sql stable as $$
  select id from t246 where chave = p_chave $$;

-- Uma vantagem proposta (ou na situação dada), sem evento.
create function pg_temp.vant(p_chave text, p_imovel text, p_marcas text[] default '{}',
                             p_valido date default null, p_status text default 'proposto')
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.mercado_argumentos (imovel_codigo, chave, regra, eixo, forca, molde, texto, fonte_texto,
                                         data_dado, coletado_em, valido_ate, marcas, hash_dados, motor_versao,
                                         status, aprovado_em, aprovado_numeros, ultima_versao_numeros)
  values (p_imovel, p_chave, 'P1', 'preco', 'A', 'P1',
          'Dos 30 terrenos de tamanho parecido, 28 pedem mais pelo m².', 'pelos anúncios da região',
          current_date - 1, now(), coalesce(p_valido, current_date + 30), p_marcas, 'hash-pgtap-246', 'teste',
          p_status,
          case when p_status = 'aprovado' then now() end,
          case when p_status = 'aprovado' then '{}'::jsonb end,
          case when p_status = 'aprovado' then '{}'::jsonb end)
  returning id into v;
  insert into t246 values (p_chave, v);
  return v;
end $$;
create function pg_temp.evento(p_chave text, p_evento text, p_em timestamptz, p_por uuid default null)
returns void language sql as $$
  insert into public.mercado_argumento_eventos (argumento_id, evento, status_depois, em, por)
  values (pg_temp.id(p_chave), p_evento, 'proposto', p_em, p_por) $$;
create function pg_temp.a_avisar(p_agora timestamptz) returns text language sql stable as $$
  select coalesce(string_agg(x.imovel_codigo || case when x.voltou then ':voltou' else '' end, ',' order by 1), '')
    from app.vantagens_para_avisar(p_agora) x $$;
create function pg_temp.avisos(p_pessoa uuid default null) returns bigint language sql stable as $$
  select count(*) from app.push_fila f
   where f.tipo = 'vantagem' and (p_pessoa is null or f.pessoa_id = p_pessoa) $$;
create function pg_temp.ultimo_corpo() returns text language sql stable as $$
  select f.corpo from app.push_fila f
   where f.tipo = 'vantagem' and f.pessoa_id = pg_temp.ana() order by f.criado_em desc, f.id desc limit 1 $$;
create function pg_temp.passou() returns bigint language sql stable as $$
  select coalesce(sum(quantos), 0) from public.diretor_passagens
   where para = 'cientista' and tarefa = 'avisar_vantagens' and porque = 'vantagens_para_aprovar' $$;

-- ---------------------------------------------------------------------
-- O cenário: só o que está aqui.
-- ---------------------------------------------------------------------
set local session_replication_role = replica;
update public.mercado_argumentos set status = 'vencido' where status = 'proposto';
delete from app.push_fila where tipo = 'vantagem';
delete from public.diretor_passagens;
set local session_replication_role = origin;
-- O Diretor não passa a coleta (seção A) neste teste.
update public.app_settings set value = value || '{"ligado": false}'::jsonb where key = 'mercado';

-- ---------------------------------------------------------------------
-- 1. Quem chama
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'app.vantagens_avisar(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.vantagens_para_avisar(timestamptz)', 'execute')
          and not has_function_privilege('authenticated', 'app.vantagens_lista(text[])', 'execute')
          and not has_function_privilege('anon', 'app.vantagens_avisar(timestamptz)', 'execute'),
  'só o banco chama o aviso das vantagens');
select is((select nome from app.avisos_catalogo() where tipo = 'vantagem'), 'Vantagem para aprovar',
  'o tipo novo aparece em "Avisos no celular"');
select is((select count(*) from app.avisos_catalogo()), 21::bigint, 'os de antes da Imova continuam no catálogo (21 desde 29/12: três novos, menos a oportunidade)');
select has_column('public', 'mercado_argumentos', 'avisado_em', 'a vantagem guarda quando foi avisada');

-- ---------------------------------------------------------------------
-- 2. O texto
-- ---------------------------------------------------------------------
select is(app.vantagens_lista('{TE0008,TE0007,TE0007}'), 'TE0007 e TE0008', 'dois imóveis, sem repetir');
select is(app.vantagens_lista('{TE0003}'), 'TE0003', 'um imóvel');
select is(app.vantagens_lista('{C,A,B}'), 'A, B e C', 'três imóveis');
select is(app.vantagens_lista('{E,D,C,B,A}'), 'A, B, C e mais 2', 'mais de três: os três primeiros e quantos faltam');
select is(app.vantagens_aviso_texto(2, '{TE0007,TE0008}', 17, '{X}', 19, 15),
  '2 vantagens que já estavam aprovadas voltaram para aprovação (TE0007 e TE0008), e a IA parou de usar. Ao todo, 19 vantagens de 15 imóveis esperam a sua aprovação.',
  'o primeiro aviso de verdade: as que voltaram e o total');
select is(app.vantagens_aviso_texto(0, null, 1, '{TE0003}', 1, 1),
  'O Cientista propôs 1 vantagem nova (TE0003). Ela só vai para a IA depois da sua aprovação.',
  'uma nova, sozinha');
select is(app.vantagens_aviso_texto(0, null, 3, '{IM0001,TE0003,TE0006}', 5, 4),
  'O Cientista propôs 3 vantagens novas (IM0001, TE0003 e TE0006). Ao todo, 5 vantagens de 4 imóveis esperam a sua aprovação.',
  'novas, com outras esperando');
select is(app.vantagens_aviso_texto(1, '{TE0007}', 1, '{TE0003}', 2, 2),
  '1 vantagem que já estava aprovada voltou para aprovação (TE0007), e a IA parou de usar. Ao todo, 2 vantagens de 2 imóveis esperam a sua aprovação.',
  'uma que voltou e uma nova: o total conta a nova');
select is(app.vantagens_aviso_texto(1, '{TE0007}', 0, null, 1, 1),
  '1 vantagem que já estava aprovada voltou para aprovação (TE0007), e a IA parou de usar. Ela só vai de novo para a IA depois da sua aprovação.',
  'uma que voltou, sozinha');
select ok(length(app.vantagens_aviso_texto(0, null, 9, array[repeat('a', 80), repeat('b', 80), repeat('c', 80)], 99, 99)) <= 240,
  'o texto nunca passa de 240 caracteres');

-- ---------------------------------------------------------------------
-- 3. O que entra no aviso (às 9h de hoje)
-- ---------------------------------------------------------------------
select pg_temp.vant('v1', 'TE9001');
select pg_temp.evento('v1', 'proposto', pg_temp.hoje_as(7));
select pg_temp.vant('v2', 'TE9002');
select pg_temp.evento('v2', 'proposto', pg_temp.hoje_as(7) - interval '10 days');
select pg_temp.evento('v2', 'aprovado', pg_temp.hoje_as(7) - interval '9 days', pg_temp.ana());
select pg_temp.evento('v2', 'voltou_para_aprovacao', pg_temp.hoje_as(7));
select pg_temp.vant('v3', 'TE9003', '{contestado}');
select pg_temp.evento('v3', 'proposto', pg_temp.hoje_as(7));
select pg_temp.vant('v4', 'TE9004', '{}', current_date - 1);
select pg_temp.evento('v4', 'proposto', pg_temp.hoje_as(7));
select pg_temp.vant('v5', 'TE9005');
select pg_temp.evento('v5', 'proposto', pg_temp.hoje_as(7) - interval '10 days');
update public.mercado_argumentos set avisado_em = pg_temp.hoje_as(7) - interval '9 days' where id = pg_temp.id('v5');
select pg_temp.evento('v5', 'voltou_para_aprovacao', pg_temp.hoje_as(7), pg_temp.ana());
select pg_temp.vant('v6', 'TE9006', '{}', null, 'aprovado');
select pg_temp.evento('v6', 'proposto', pg_temp.hoje_as(7));

select is(pg_temp.a_avisar(pg_temp.hoje_as(9)), 'TE9001,TE9002:voltou',
  'entram a nova e a aprovada que voltou sozinha; não a contestada, a vencida, a devolvida pela equipe nem a aprovada');

-- ---------------------------------------------------------------------
-- 4. O aviso
-- ---------------------------------------------------------------------
select is(app.vantagens_avisar(pg_temp.hoje_as(9)), 2, 'duas vantagens entram no aviso');
select is(pg_temp.avisos(pg_temp.ana()), 1::bigint, 'a admin recebe um aviso');
select is(pg_temp.avisos(pg_temp.gil()), 0::bigint, 'o gestor não recebe');
select is(pg_temp.avisos(),
  (select count(*) from public.team_directory t where t.is_active and t.role = 'admin'),
  'um aviso para cada admin ativo');
select is(pg_temp.ultimo_corpo(),
  '1 vantagem que já estava aprovada voltou para aprovação (TE9002), e a IA parou de usar. Ao todo, 3 vantagens de 3 imóveis esperam a sua aprovação.',
  'o texto: a que voltou e o total (a devolvida pela equipe conta no total)');
select is((select caminho from app.push_fila where tipo = 'vantagem' and pessoa_id = pg_temp.ana()), '/anuncios/vantagens',
  'o toque abre a lista para aprovar');
select is((select count(*) from public.mercado_argumentos where avisado_em = pg_temp.hoje_as(9)), 2::bigint,
  'as duas ficam marcadas como avisadas');
select is(pg_temp.a_avisar(pg_temp.hoje_as(9.5)), '', 'a mesma vantagem não avisa de novo');

-- Às 10h chega uma nova, que pede conferência; o aviso anterior foi há menos de 12 horas.
select pg_temp.vant('v8', 'TE9008', '{conferir}');
select pg_temp.evento('v8', 'proposto', pg_temp.hoje_as(10));
select is(pg_temp.a_avisar(pg_temp.hoje_as(11)), 'TE9008', '"pede conferência" não trava: entra no aviso');
select is(app.vantagens_avisar(pg_temp.hoje_as(11)), 0, 'no máximo um aviso a cada 12 horas');
select is(pg_temp.a_avisar(pg_temp.hoje_as(11)), 'TE9008', 'a que chegou no meio continua esperando o próximo aviso');
select is(app.vantagens_avisar(pg_temp.hoje_as(21.5)), 1, '12 horas depois, ela entra no aviso');
select is(pg_temp.ultimo_corpo(),
  'O Cientista propôs 1 vantagem nova (TE9008). Ao todo, 4 vantagens de 4 imóveis esperam a sua aprovação.',
  'o texto da nova');

-- A TE9002 é aprovada de novo e volta outra vez para aprovação: avisa de novo.
select pg_temp.evento('v2', 'aprovado', pg_temp.hoje_as(22), pg_temp.ana());
select pg_temp.evento('v2', 'voltou_para_aprovacao', pg_temp.hoje_as(23));
select is(pg_temp.a_avisar(pg_temp.hoje_as(23.5)), 'TE9002:voltou', 'a que volta de novo para aprovação avisa de novo');

-- ---------------------------------------------------------------------
-- 5. O Diretor (amanhã)
-- ---------------------------------------------------------------------
delete from app.push_fila where tipo = 'vantagem';
select app.diretor_rodar(pg_temp.hoje_as(24 + 7));
select is(pg_temp.passou(), 0::bigint, 'antes das 8h o Diretor não passa o aviso');

insert into public.mercado_motor_execucoes (imovel_codigo, executado_em, motor_versao)
values ('TE9002', pg_temp.hoje_as(24 + 8.9), 'teste');
select app.diretor_rodar(pg_temp.hoje_as(24 + 9));
select is(pg_temp.passou(), 0::bigint, 'com o motor fazendo contas há menos de 10 minutos, espera');

insert into public.mercado_coletas (fonte, inicio, coletor_versao, situacao)
values ((select id from public.mercado_fontes order by id limit 1), pg_temp.hoje_as(24 + 8), 'teste', 'rodando');
select app.diretor_rodar(pg_temp.hoje_as(24 + 9.5));
select is(pg_temp.passou(), 0::bigint, 'com uma coleta rodando, espera');

update public.mercado_coletas set fim = pg_temp.hoje_as(24 + 9.6), situacao = 'ok'
 where coletor_versao = 'teste' and fim is null;
select app.diretor_rodar(pg_temp.hoje_as(24 + 9.75));
select is(pg_temp.passou(), 1::bigint, 'coleta parada e motor quieto: o Diretor passa ao Cientista a vantagem que voltou');
select is(pg_temp.avisos(pg_temp.ana()), 1::bigint, 'e o aviso sai');
select app.diretor_rodar(pg_temp.hoje_as(24 + 9.8));
select is(pg_temp.passou(), 1::bigint, 'no minuto seguinte, nada de novo: não passa de novo');

-- Uma nova à noite: só no dia seguinte, depois das 8h.
select pg_temp.vant('v9', 'TE9009');
select pg_temp.evento('v9', 'proposto', pg_temp.hoje_as(24 + 20));
select app.diretor_rodar(pg_temp.hoje_as(24 + 20.5));
select is(pg_temp.passou(), 1::bigint, 'depois das 20h não avisa');
select app.diretor_rodar(pg_temp.hoje_as(48 + 8.1));
select is(pg_temp.passou(), 2::bigint, 'no dia seguinte, às 8h, avisa');

select * from finish();
rollback;
