-- =====================================================================
-- pgTAP — o imóvel vendido sai das sugestões (migração 20261222180000, Imova)
--
-- Prova: só admin e gestor marcam; o marcado sai do "Quem na base combina", dos lotes de
-- clientes, do Para decidir e do painel dos agentes, esteja ou não no ar; tirar do ar é
-- escolha; desmarcar traz tudo de volta; rascunho também não é mais sugerido.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;
do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 286 é da Imova: rode no banco local da Imova';
  end if;
end $$;
select plan(23);

insert into public.allowed_users (email, role, note) values
  ('a286.g@teste.local', 'gestor', 'pgTAP 286'), ('a286.s@teste.local', 'sdr', 'pgTAP 286');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000028601'::uuid, 'a286.g@teste.local', '{"full_name":"Gil Gestor"}'),
  ('a0000000-0000-4000-8000-000000028602'::uuid, 'a286.s@teste.local', '{"full_name":"Sam Sdr"}');
create function pg_temp.entrar(n int, p_papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'a0000000-0000-4000-8000-00000002860' || n, 'role', 'authenticated',
                      'app_metadata', json_build_object('app_role', p_papel))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sair() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;
create function pg_temp.a(n int) returns uuid language sql immutable as $$
  select ('d2860000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$
  select ('c2860000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.marcar(p_quem int, p_papel text, n int, p_vendido boolean, p_tirar boolean default false)
returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(p_quem, p_papel);
  v := public.anuncio_vendido(pg_temp.a(n), p_vendido, p_tirar);
  perform pg_temp.sair();
  return v;
end $$;
-- Quantos clientes o CRM ainda sugere para o anúncio, em cada lugar.
create function pg_temp.na_ficha(n int) returns int language plpgsql as $$
declare v int;
begin
  perform pg_temp.entrar(1, 'gestor');
  select jsonb_array_length(coalesce(public.publico_do_anuncio(pg_temp.a(n)) -> 'combina', '[]'::jsonb)) into v;
  perform pg_temp.sair();
  return v;
end $$;
create function pg_temp.no_painel(n int) returns boolean language sql as $$
  select exists (select 1 from app.agentes_painel_esperando('prospeccao') x
                  where to_jsonb(x)::text like '%TS286' || n || '%') $$;
create function pg_temp.nos_lotes(p_codigo text) returns boolean language plpgsql as $$
declare v boolean;
begin
  perform pg_temp.entrar(1, 'gestor');
  select public.clientes_para_lotes()::text like '%' || p_codigo || '%' into v;
  perform pg_temp.sair();
  return v;
end $$;

insert into public.organizations (id, kind, name, phone_e164, source_id, owner_id)
select ('b2860000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'produtor', 'Cliente ' || n, '+558490028600' || n,
       (select id from public.sources where slug = 'captura_campo'), 'a0000000-0000-4000-8000-000000028601'::uuid
  from generate_series(1, 2) n;
insert into public.conversations (id, channel, business_number, peer_phone_e164, organization_id, peer_nome,
                                  last_inbound_at, window_expires_at)
select pg_temp.c(n), 'whatsapp', coalesce(app.wa_numero_padrao(), '+5584999928600'), '+558490028600' || n,
       ('b2860000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'Cliente ' || n,
       now() - interval '2 hours', now() + interval '22 hours'
  from generate_series(1, 2) n;
insert into public.anuncios (id, codigo, situacao, titulo, tipo, negocio, preco_venda, area_total, bairro, cidade) values
  (pg_temp.a(1), 'TS2861', 'no_ar', 'Terreno um', 'terreno', 'venda', 400000, 1300, 'Bairro 286', 'Natal'),
  (pg_temp.a(2), 'TS2862', 'no_ar', 'Terreno dois', 'terreno', 'venda', 500000, 1400, 'Bairro 286', 'Natal'),
  (pg_temp.a(3), 'TS2863', 'rascunho', 'Sala três', 'sala_comercial', 'venda', 200000, 40, 'Bairro 286', 'Natal');
-- O público pronto (o que a IA escreve antes de indicar) e a temperatura do Funil.
insert into public.anuncio_publico (anuncio_id, situacao, chave, quem_compra, feito_em)
select pg_temp.a(a), 'pronto', 'pgTAP 286', 'Quem quer construir', now() from generate_series(1, 3) a
on conflict (anuncio_id) do update set situacao = 'pronto', quem_compra = excluded.quem_compra, feito_em = excluded.feito_em;
insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
select pg_temp.c(n), 'morno', 50, now() from generate_series(1, 2) n
on conflict (conversation_id) do update set temperatura = 'morno';
insert into public.anuncio_publico_combina (anuncio_id, conversation_id, porque)
select pg_temp.a(a), pg_temp.c(c), 'Procura algo assim ' || a from generate_series(1, 3) a, generate_series(1, 2) c;

-- ---------- 1. a regra ----------
select ok(app.imovel_a_oferecer(pg_temp.a(1)), 'no ar e não vendido: pode oferecer');
select ok(not app.imovel_a_oferecer(pg_temp.a(3)), 'rascunho: não oferece');
select ok(pg_temp.no_painel(1) and pg_temp.no_painel(2), 'antes: os dois terrenos esperam no painel dos agentes');
select ok(not pg_temp.no_painel(3), 'a sala em rascunho não aparece no painel');
select is(pg_temp.na_ficha(1), 2, 'antes: a ficha do anúncio lista os dois clientes');
select ok(pg_temp.nos_lotes('TS2861'), 'antes: os clientes do TS2861 estão na aba dos lotes');
select ok(not pg_temp.nos_lotes('TS2863'), 'os da sala em rascunho, não');

-- ---------- 2. quem pode ----------
select is(pg_temp.marcar(2, 'sdr', 1, true) ->> 'motivo', 'sem_permissao', 'o SDR não marca');
select is((select vendido_em from public.anuncios where id = pg_temp.a(1)), null, 'e nada mudou');

-- ---------- 3. vendido, mas fica no ar ----------
select is(pg_temp.marcar(1, 'gestor', 1, true), '{"ok": true, "vendido": true, "sugestoes": 2, "no_ar": true}'::jsonb,
          'o gestor marca e escolhe manter o anúncio no ar');
select ok((select vendido_em is not null and vendido_por = 'a0000000-0000-4000-8000-000000028601'::uuid and situacao = 'no_ar'
             from public.anuncios where id = pg_temp.a(1)), 'fica anotado quem e quando, e continua no ar');
select ok(not app.imovel_a_oferecer(pg_temp.a(1)) and app.imovel_vendido('TS2861'), 'não se oferece mais');
select ok(not pg_temp.no_painel(1) and pg_temp.no_painel(2), 'sai do painel; o outro terreno fica');
select is(pg_temp.na_ficha(1), 0, 'a ficha não lista mais ninguém para chamar');
select ok(not pg_temp.nos_lotes('TS2861'), 'sai da aba dos lotes');
select ok((select vendido_em is not null from public.anuncios_na_lista where id = pg_temp.a(1)), 'a lista de Anúncios sabe');
select is((select count(*)::int from public.anuncio_publico_combina where anuncio_id = pg_temp.a(1) and situacao = 'aberta'), 2,
          'nada foi apagado: as sugestões estão guardadas');

-- ---------- 4. desfazer ----------
select is(pg_temp.marcar(1, 'gestor', 1, false) ->> 'vendido', 'false', 'desmarcar funciona');
select ok(pg_temp.no_painel(1) and pg_temp.na_ficha(1) = 2 and pg_temp.nos_lotes('TS2861'), 'e tudo volta como estava');

-- ---------- 5. vendido e fora do ar ----------
select is(pg_temp.marcar(1, 'gestor', 2, true, true) ->> 'no_ar', 'false', 'marcar e tirar do ar, de uma vez');
select isnt((select situacao from public.anuncios where id = pg_temp.a(2)), 'no_ar', 'o anúncio saiu do ar');

-- ---------- 6. recusas ----------
select is(pg_temp.marcar(1, 'gestor', 9, true) ->> 'motivo', 'nao_encontrado', 'anúncio que não existe');
update public.anuncios set excluido_em = now(), motivo_exclusao = 'pgTAP 286', situacao = 'pausado' where id = pg_temp.a(2);
select is(pg_temp.marcar(1, 'gestor', 2, true) ->> 'motivo', 'excluido', 'anúncio excluído não se marca');

select * from finish();
rollback;
