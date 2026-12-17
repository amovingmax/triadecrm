-- =====================================================================
-- pgTAP — O caderno da IA em fichas (migração 20261217180000, Imova)
--
-- Prova:
--   1. "Ensinar" de dentro da ficha: só a gestão; anúncio que não existe e a
--      trava das notas recusam; entra como o próximo item da ficha
--      ("(c) ... (equipe, DD/MM)."), achando a ficha por qualquer anúncio dela;
--      a ficha cheia ganha uma continuação com o mesmo endereço; o imóvel sem
--      ficha ganha a "FICHA n." com o nome dele;
--   2. "Mover para a ficha": muda só o endereço (texto e data intactos), volta
--      às gerais com nulo, e recusa a nota marcada e o anúncio que não existe;
--   3. o que a IA lê (`ia_atendente_base`) não muda quando uma nota se move.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 271 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(25);

insert into public.allowed_users (email, role, note) values ('g271@teste.local', 'gestor', 'pgTAP 271');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000027001'::uuid, 'g271@teste.local', '{"full_name":"Gil Gestor"}');

create function pg_temp.entrar() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-000000027001', 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', 'gestor'))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

-- Três anúncios: dois do mesmo terreno (uma ficha) e um sem ficha.
insert into public.anuncios (id, titulo, tipo, negocio, preco_venda, area_total, estado, cidade, bairro)
values ('b0000000-0000-4000-8000-000000027001', 'Terreno A de teste', 'terreno', 'venda', 300000, 1000, 'RN', 'Tibau do Sul', 'Pipa'),
       ('b0000000-0000-4000-8000-000000027002', 'Terreno B de teste', 'terreno', 'venda', 500000, 2000, 'RN', 'Tibau do Sul', 'Pipa'),
       ('b0000000-0000-4000-8000-000000027003', 'Casa de teste',      'casa',    'venda', 175000, 323,  'RN', 'Natal',        'Potengi');

insert into public.ia_caderno (id, texto, origem, papel, anuncio_ids) overriding system value values
  (927001, 'FICHA 90. TERRENOS DE TESTE EM PIPA: É o terreno de teste. (a) A água chega pela rua (dono, 16/12). (b) Não tem escritura (dono, 03/12).',
   'tela', 'ficha',
   array['b0000000-0000-4000-8000-000000027001', 'b0000000-0000-4000-8000-000000027002']::uuid[]),
  (927002, 'MERCADO · TERRENOS DE TESTE: o metro quadrado da região está acima.', 'tela', null, null),
  (927003, '99. VOZ DE TESTE: cordial e profissional.', 'tela', 'geral', null);

-- ---------------------------------------------------------------------
-- 1. Ensinar de dentro da ficha
-- ---------------------------------------------------------------------
select is(public.ia_ficha_ensinar(array['b0000000-0000-4000-8000-000000027002']::uuid[],
                                  'O terreno tem acesso por estrada de barro.') ->> 'motivo',
          'sem_permissao', 'sem entrar, recusa');

select pg_temp.entrar();
select is(public.ia_ficha_ensinar(array['b0000000-0000-4000-8000-0000000270ff']::uuid[],
                                  'O terreno tem acesso por estrada de barro.') ->> 'motivo',
          'anuncio_inexistente', 'anúncio que não existe é recusado');
select is(public.ia_ficha_ensinar(array[]::uuid[], 'O terreno tem acesso por estrada de barro.') ->> 'motivo',
          'anuncio_inexistente', 'sem anúncio, recusa');
select is(public.ia_ficha_ensinar(array['b0000000-0000-4000-8000-000000027002']::uuid[],
                                  'Diga que é o TE0007 da lista.') ->> 'motivo',
          'texto_codigo', 'a trava das notas vale (código do anúncio)');
select is(public.ia_ficha_ensinar(array['b0000000-0000-4000-8000-000000027002']::uuid[],
                                  'Veja em https://exemplo.com.br') ->> 'motivo',
          'texto_link', 'a trava das notas vale (link)');

-- Pelo segundo anúncio do terreno, entra na ficha que os dois dividem.
select is((public.ia_ficha_ensinar(array['b0000000-0000-4000-8000-000000027002']::uuid[],
                                   'O terreno tem acesso por estrada de barro.') ->> 'caderno_id')::bigint,
          927001::bigint, 'a ficha é achada por qualquer anúncio dela');
select pg_temp.sair();
select ok((select texto from public.ia_caderno where id = 927001)
          like '%(b) Não tem escritura (dono, 03/12). (c) O terreno tem acesso por estrada de barro (equipe, '
               || to_char(now() at time zone 'America/Fortaleza', 'DD/MM') || ').',
          'entra como o próximo item, com a letra e a data da equipe');
select is((select atualizado_por from public.ia_caderno where id = 927001),
          'a0000000-0000-4000-8000-000000027001'::uuid, 'quem ensinou fica na nota');
select is((select texto from public.ia_caderno where id = 927002),
          'MERCADO · TERRENOS DE TESTE: o metro quadrado da região está acima.', 'as outras notas não mudam');

-- A ficha cheia ganha uma continuação.
update public.ia_caderno set texto = rpad(texto || ' ', 1990, 'Mais um fato do terreno. ') where id = 927001;
select pg_temp.entrar();
select ok((public.ia_ficha_ensinar(array['b0000000-0000-4000-8000-000000027001']::uuid[],
                                   'A cerca do terreno é nova e de arame.') ->> 'nova')::boolean,
          'a ficha que passaria de 2.000 letras ganha uma continuação');
select pg_temp.sair();
select is((select texto from public.ia_caderno where ativo and texto like 'FICHA 90.%CONTINUAÇÃO:%'),
          'FICHA 90. TERRENOS DE TESTE EM PIPA, CONTINUAÇÃO: (a) A cerca do terreno é nova e de arame (equipe, '
          || to_char(now() at time zone 'America/Fortaleza', 'DD/MM') || ').',
          'a continuação tem o título da ficha e começa no (a)');
select is((select anuncio_ids from public.ia_caderno where ativo and texto like 'FICHA 90.%CONTINUAÇÃO:%'),
          array['b0000000-0000-4000-8000-000000027001', 'b0000000-0000-4000-8000-000000027002']::uuid[],
          'a continuação mora na mesma ficha');

-- O imóvel sem ficha ganha a "FICHA n." com o nome dele.
select pg_temp.entrar();
select ok((public.ia_ficha_ensinar(array['b0000000-0000-4000-8000-000000027003']::uuid[],
                                   'A casa aceita financiamento pela Caixa.') ->> 'nova')::boolean,
          'o imóvel sem ficha ganha uma');
select pg_temp.sair();
select ok((select texto from public.ia_caderno
            where ativo and anuncio_ids = array['b0000000-0000-4000-8000-000000027003']::uuid[]
            order by id desc limit 1)
          ~ '^FICHA [0-9]+\. CASA DE 323 M² EM POTENGI, NATAL: \(a\) A casa aceita financiamento pela Caixa \(equipe, [0-9]{2}/[0-9]{2}\)\.$',
          'a ficha nova diz de qual imóvel é (a IA lê só o texto)');
select is((select max((regexp_match(texto, '^FICHA ([0-9]+)'))[1]::integer) from public.ia_caderno),
          91, 'o número da ficha nova é o seguinte ao maior');

-- ---------------------------------------------------------------------
-- 2. Mover para a ficha
-- ---------------------------------------------------------------------
create temp table antes as
  select public.ia_atendente_base() -> 'caderno' as caderno,
         (select atualizado_em from public.ia_caderno where id = 927002) as atualizado_em;
grant select on antes to authenticated;

select is(public.ia_caderno_arquivar(927002, array['b0000000-0000-4000-8000-000000027001']::uuid[]) ->> 'motivo',
          'sem_permissao', 'sem entrar, recusa');
select pg_temp.entrar();
select ok((public.ia_caderno_arquivar(927002, array['b0000000-0000-4000-8000-000000027001',
                                                    'b0000000-0000-4000-8000-000000027002']::uuid[]) ->> 'ok')::boolean,
          'a nota avulsa vai para a ficha');
select is(public.ia_caderno_arquivar(927001, null) ->> 'motivo', 'nota_marcada',
          'a ficha (onde as respostas entram) não se move');
select is(public.ia_caderno_arquivar(927003, array['b0000000-0000-4000-8000-000000027003']::uuid[]) ->> 'motivo',
          'nota_marcada', 'a nota geral também não');
select is(public.ia_caderno_arquivar(927002, array['b0000000-0000-4000-8000-0000000270ff']::uuid[]) ->> 'motivo',
          'anuncio_inexistente', 'anúncio que não existe é recusado');
select is(public.ia_caderno_arquivar(999999999, null) ->> 'motivo', 'linha_inexistente', 'nota que não existe');
select pg_temp.sair();

select is((select anuncio_ids from public.ia_caderno where id = 927002),
          array['b0000000-0000-4000-8000-000000027001', 'b0000000-0000-4000-8000-000000027002']::uuid[],
          'o endereço mudou');
select ok((select (public.ia_atendente_base() -> 'caderno') = a.caderno
                  and (select atualizado_em from public.ia_caderno where id = 927002) is not distinct from a.atualizado_em
             from antes a),
          'o que a IA lê e a data da nota não mudam');

select pg_temp.entrar();
select ok((public.ia_caderno_arquivar(927002, array[]::uuid[]) ->> 'ok')::boolean, 'a nota sai da ficha');
select pg_temp.sair();
select is((select anuncio_ids from public.ia_caderno where id = 927002), null::uuid[],
          'sem anúncio, a nota volta às Instruções gerais');

select * from finish();
rollback;
