-- =====================================================================
-- pgTAP — Captação de verdade (migração 20261210150000, Imova)
--
-- Prova:
--   1. a conversa não põe Inquilino nem Colaborador no funil de Captação; quem é
--      Proprietário ou não tem etiqueta segue como antes;
--   2. marcar como Inquilino ou Colaborador devolve o cartão de Contatado ou
--      Respondeu para Prospectado, com o motivo no histórico; o que uma pessoa pôs
--      mais adiante fica;
--   3. "Achei o dono": recusa sem permissão, sem nome, número inválido, fora do
--      andamento e repetido; a ficha nova nasce Proprietário, categoria Terreno,
--      origem "Oportunidade de captação", negócio em Contatado, tarefa concluída e
--      anotação com o link; o mesmo número reaproveita a ficha; o cartão mostra o
--      dono; Captado e Não deu da tela passam a ser do funil;
--   4. "Imóvel captado" fecha a oportunidade e cria o rascunho do anúncio (código
--      TE, terreno, venda, área, preço, bairro, dono); perder fecha como "Não deu".
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 256 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(42);

insert into public.allowed_users (email, role, note) values
  ('a255@teste.local', 'admin', 'pgTAP 256'),
  ('e255@teste.local', 'embaixador', 'pgTAP 256');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000025501'::uuid, 'a255@teste.local', '{"full_name":"Ana Admin"}'),
  ('a0000000-0000-4000-8000-000000025502'::uuid, 'e255@teste.local', '{"full_name":"Eva Embaixadora"}');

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
create function pg_temp.ana() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000025501'::uuid $$;
create function pg_temp.funil() returns int language sql stable as $$
  select id from public.pipelines where slug = 'fornecedor'
$$;
create function pg_temp.etapa(p_slug text) returns int language sql stable as $$
  select s.id from public.stages s where s.pipeline_id = pg_temp.funil() and s.slug = p_slug
$$;
create function pg_temp.etapa_do(p_org uuid) returns text language sql stable as $$
  select s.slug from public.deals d join public.stages s on s.id = d.stage_id
   where d.organization_id = p_org and d.pipeline_id = pg_temp.funil()
$$;
create function pg_temp.ficha(p_id uuid, p_nome text, p_fone text, p_etapa text, p_tipo text) returns void
language plpgsql as $$
begin
  insert into public.organizations (id, kind, name, phone_e164, source_id)
  values (p_id, 'fornecedor', p_nome, p_fone, (select id from public.sources where slug = 'captura_campo'));
  insert into public.deals (organization_id, pipeline_id, stage_id, next_action_at)
  values (p_id, pg_temp.funil(), pg_temp.etapa(p_etapa), now() + interval '1 day');
  if p_tipo <> 'sem' then
    insert into public.consultoria (organization_id, tipo) values (p_id, nullif(p_tipo, 'nulo'));
  end if;
end $$;
create function pg_temp.avancar(p_org uuid, p_para text) returns boolean language sql as $$
  select app.wa_avancar_negocio(
           (select id from public.deals where organization_id = p_org and pipeline_id = pg_temp.funil()),
           p_para, array['prospectado', 'identificado', 'contatado'])
$$;

-- ---------------------------------------------------------------------
-- 1. A conversa não põe Inquilino nem Colaborador no funil
-- ---------------------------------------------------------------------
select pg_temp.ficha('b0000000-0000-4000-8000-000000025501', 'Inês Inquilina', '+5584900255001', 'prospectado', 'inquilino');
select pg_temp.ficha('b0000000-0000-4000-8000-000000025502', 'Caio Colaborador', '+5584900255002', 'prospectado', 'colaborador');
select pg_temp.ficha('b0000000-0000-4000-8000-000000025503', 'Pedro Proprietário', '+5584900255003', 'prospectado', 'proprietario');
select pg_temp.ficha('b0000000-0000-4000-8000-000000025504', 'Sem Etiqueta', '+5584900255004', 'prospectado', 'sem');
select pg_temp.ficha('b0000000-0000-4000-8000-000000025505', 'Parceiro Sem Tipo', '+5584900255005', 'prospectado', 'nulo');

select is(pg_temp.avancar('b0000000-0000-4000-8000-000000025501', 'respondeu'), false, 'inquilino: a resposta não leva ao funil');
select is(pg_temp.etapa_do('b0000000-0000-4000-8000-000000025501'), 'prospectado', 'inquilino: fica em Prospectado');
select is(pg_temp.avancar('b0000000-0000-4000-8000-000000025502', 'contatado'), false, 'colaborador: a mensagem não leva ao funil');
select is(pg_temp.avancar('b0000000-0000-4000-8000-000000025503', 'respondeu'), true, 'proprietário: anda como antes');
select is(pg_temp.etapa_do('b0000000-0000-4000-8000-000000025503'), 'respondeu', 'proprietário: foi para Respondeu');
select is(pg_temp.avancar('b0000000-0000-4000-8000-000000025504', 'contatado'), true, 'sem etiqueta: anda como antes');
select is(pg_temp.avancar('b0000000-0000-4000-8000-000000025505', 'contatado'), true, 'parceiro sem tipo: anda como antes');

-- ---------------------------------------------------------------------
-- 2. Marcar como Inquilino ou Colaborador tira do quadro
-- ---------------------------------------------------------------------
select pg_temp.ficha('b0000000-0000-4000-8000-000000025511', 'Rui Respondeu', '+5584900255011', 'respondeu', 'sem');
select pg_temp.ficha('b0000000-0000-4000-8000-000000025512', 'Cida Contatada', '+5584900255012', 'contatado', 'nulo');
select pg_temp.ficha('b0000000-0000-4000-8000-000000025513', 'Ari Avaliação', '+5584900255013', 'reuniao_marcada', 'sem');

insert into public.consultoria (organization_id, tipo) values ('b0000000-0000-4000-8000-000000025511', 'inquilino');
select is(pg_temp.etapa_do('b0000000-0000-4000-8000-000000025511'), 'prospectado', 'marcou Inquilino: Respondeu volta para Prospectado');
select ok(exists (select 1 from public.deal_stage_history h
                   join public.deals d on d.id = h.deal_id
                  where d.organization_id = 'b0000000-0000-4000-8000-000000025511'
                    and h.reason = 'Captação de verdade: marcado como Inquilino, saiu do funil de Captação'),
          'o motivo fica no histórico');
update public.consultoria set tipo = 'colaborador' where organization_id = 'b0000000-0000-4000-8000-000000025512';
select is(pg_temp.etapa_do('b0000000-0000-4000-8000-000000025512'), 'prospectado', 'mudou para Colaborador: Contatado volta para Prospectado');
insert into public.consultoria (organization_id, tipo) values ('b0000000-0000-4000-8000-000000025513', 'inquilino');
select is(pg_temp.etapa_do('b0000000-0000-4000-8000-000000025513'), 'reuniao_marcada', 'o que uma pessoa pôs mais adiante fica');
update public.consultoria set tipo = 'proprietario' where organization_id = 'b0000000-0000-4000-8000-000000025503';
select is(pg_temp.etapa_do('b0000000-0000-4000-8000-000000025503'), 'respondeu', 'Proprietário não sai do funil');

-- ---------------------------------------------------------------------
-- 3. "Achei o dono"
-- ---------------------------------------------------------------------
set local session_replication_role = replica;
insert into public.mercado_coletas (fonte, coletor_versao, situacao, fim)
values ((select id from public.mercado_fontes limit 1), 'pgtap255', 'ok', now());
insert into public.mercado_anuncios (id, fonte, id_externo, url, modo, tipo, sub, titulo, preco, area_total,
                                     bairro, cidade, uf, regiao_id, primeira_coleta_id, ultima_coleta_id, estado)
select ('d0000000-0000-4000-8000-00000002550' || g)::uuid, (select id from public.mercado_fontes limit 1),
       'pgtap255-' || g, 'https://exemplo-permitido.com.br/imovel/255' || g, 'venda', 'terreno', 'terreno',
       'Terreno ' || g, 150000, 450, 'Capim Macio', 'Natal', 'RN', 'natal-capim-macio', c.id, c.id, 'ok'
  from generate_series(1, 4) g, (select max(id) as id from public.mercado_coletas where coletor_versao = 'pgtap255') c;
insert into public.tasks (id, title, kind, due_at, assignee_id, created_by, origin, priority)
select ('f0000000-0000-4000-8000-00000002550' || g)::uuid, 'Captação: procurar o dono ' || g,
       'follow_up', now(), pg_temp.ana(), pg_temp.ana(), 'system', 2
  from generate_series(1, 4) g;
insert into public.mercado_oportunidades (id, anuncio_id, preco, area_ref, m2, mediana_parecidos, n_parecidos,
                                          razao, situacao, task_id, decidido_por, decidido_em)
select ('e0000000-0000-4000-8000-00000002550' || g)::uuid, ('d0000000-0000-4000-8000-00000002550' || g)::uuid,
       150000, 450, 333.33, 600, 8, 0.56, case when g = 4 then 'aberta' else 'vamos_atras' end,
       ('f0000000-0000-4000-8000-00000002550' || g)::uuid, pg_temp.ana(), now()
  from generate_series(1, 4) g;
set local session_replication_role = origin;

create temp table r255 (chave text primary key, r jsonb);
grant all on r255 to authenticated;
create function pg_temp.dono(p_chave text, p_papel text, p_op int, p_nome text, p_fone text) returns jsonb
language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.entrar(case when p_papel = 'embaixador' then 'a0000000-0000-4000-8000-000000025502'::uuid
                              else pg_temp.ana() end, p_papel);
  v := public.oportunidade_achei_o_dono(('e0000000-0000-4000-8000-00000002550' || p_op)::uuid, p_nome, p_fone,
                                        'Falei com ele por telefone');
  perform pg_temp.sair();
  insert into r255 values (p_chave, v);
  return v;
end $$;

select is(pg_temp.dono('emb', 'embaixador', 1, 'Dono', '84 98888-2551') ->> 'motivo', 'sem_permissao', 'só a gestão');
select is(pg_temp.dono('nome', 'admin', 1, '   ', '84 98888-2551') ->> 'motivo', 'nome_obrigatorio', 'pede o nome');
select is(pg_temp.dono('fone', 'admin', 1, 'Dono', '123') ->> 'motivo', 'telefone_invalido', 'recusa número inválido');
select is(pg_temp.dono('aberta', 'admin', 4, 'Dono', '84 98888-2551') ->> 'motivo', 'nao_esta_em_andamento', 'só depois do Vamos atrás');

select is(pg_temp.dono('ok', 'admin', 1, '  José   Dono ', '84 98888-2551') ->> 'ok', 'true', 'achou o dono');
create temp table ids255 as
select (r ->> 'organization_id')::uuid as org, (r ->> 'deal_id')::uuid as deal from r255 where chave = 'ok';
grant select on ids255 to authenticated;
select is((select name from public.organizations where id = (select org from ids255)), 'José Dono', 'ficha com o nome limpo');
select is((select phone_e164 from public.organizations where id = (select org from ids255)), '+5584988882551', 'número normalizado');
select is((select kind::text from public.organizations where id = (select org from ids255)), 'fornecedor', 'ficha de Proprietário (tipo fornecedor)');
select is((select tipo from public.consultoria where organization_id = (select org from ids255)), 'proprietario', 'etiqueta Proprietário');
select is((select c.name from public.organization_categories oc join public.categories c on c.id = oc.category_id
            where oc.organization_id = (select org from ids255) and oc.is_primary), 'Terreno', 'categoria Terreno');
select is((select s.slug from public.organizations o join public.sources s on s.id = o.source_id
            where o.id = (select org from ids255)), 'oportunidade_captacao', 'origem "Oportunidade de captação"');
select is(pg_temp.etapa_do((select org from ids255)), 'contatado', 'negócio de Captação em Contatado');
select is((select status::text from public.tasks where id = 'f0000000-0000-4000-8000-000000025501'), 'done', 'a tarefa de procurar o dono foi concluída');
select ok(exists (select 1 from public.activities a where a.organization_id = (select org from ids255)
                   and a.body like '%https://exemplo-permitido.com.br/imovel/2551%'
                   and a.body like '%Falei com ele por telefone%'), 'a ficha anota o terreno, o link e a nota');
select is((select deal_id from public.mercado_oportunidades where id = 'e0000000-0000-4000-8000-000000025501'),
          (select deal from ids255), 'a oportunidade sabe do negócio');
select is(pg_temp.dono('de_novo', 'admin', 1, 'Outro', '84 98888-2559') ->> 'motivo', 'ja_tem_dono', 'uma vez só');

-- O mesmo dono, outro terreno: a mesma ficha, o mesmo negócio.
select is((pg_temp.dono('mesmo', 'admin', 2, 'José', '+55 84 98888-2551') ->> 'organization_id')::uuid,
          (select org from ids255), 'o mesmo número reaproveita a ficha');
select is((select count(*)::int from public.organizations where phone_e164 = '+5584988882551'), 1, 'sem ficha repetida');

-- Uma ficha que já existe, Inquilina: ganha o negócio, a etiqueta fica.
select is((pg_temp.dono('inquilina', 'admin', 3, 'Inês', '+5584900255001') ->> 'organization_id')::uuid,
          'b0000000-0000-4000-8000-000000025501'::uuid, 'reaproveita a ficha da inquilina');
select is((select tipo from public.consultoria where organization_id = 'b0000000-0000-4000-8000-000000025501'),
          'inquilino', 'a etiqueta escolhida fica');
select is(pg_temp.etapa_do('b0000000-0000-4000-8000-000000025501'), 'contatado', 'e o negócio vai para Contatado');

-- O cartão mostra o dono; Captado e Não deu passam a ser do funil.
select is(app.oportunidade_cartao('e0000000-0000-4000-8000-000000025501') -> 'dono' ->> 'nome', 'José Dono', 'o cartão mostra o dono');
select is(app.oportunidade_cartao('e0000000-0000-4000-8000-000000025501') -> 'dono' ->> 'etapa',
          (select name from public.stages where id = pg_temp.etapa('contatado')), 'e a etapa dele');
select pg_temp.entrar(pg_temp.ana(), 'admin');
select is(public.oportunidade_decidir('e0000000-0000-4000-8000-000000025501', 'captado') ->> 'motivo', 'segue_no_funil',
          'Captado pela tela: agora é do funil');
select pg_temp.sair();

-- ---------------------------------------------------------------------
-- 4. O fim com resultado
-- ---------------------------------------------------------------------
select pg_temp.entrar(pg_temp.ana(), 'admin');
update public.deals set stage_id = pg_temp.etapa('publicado') where id = (select deal from ids255);
select pg_temp.sair();
select is((select situacao from public.mercado_oportunidades where id = 'e0000000-0000-4000-8000-000000025501'), 'captado',
          'Imóvel captado fecha a oportunidade');
select is((select situacao from public.mercado_oportunidades where id = 'e0000000-0000-4000-8000-000000025502'), 'captado',
          'e a outra do mesmo dono');
create temp table an255 as
select a.* from public.anuncios a
 where a.id = (select anuncio_crm_id from public.mercado_oportunidades where id = 'e0000000-0000-4000-8000-000000025501');
select is((select count(*)::int from an255), 1, 'nasceu o rascunho do anúncio');
select ok((select situacao = 'rascunho' and tipo = 'terreno' and negocio = 'venda' and codigo ~ '^TE[0-9]{4,}$' from an255),
          'rascunho de terreno à venda, com código TE');
select ok((select preco_venda = 150000 and area_total = 450 and bairro = 'Capim Macio' and cidade = 'Natal' and estado = 'RN'
             and proprietario_id = (select org from ids255) from an255),
          'com preço, área, bairro, cidade e o dono');

-- Perder o negócio: "Não deu, o dono não quis".
update public.deals set stage_id = pg_temp.etapa('perdido'),
       lost_reason_id = (select id from public.lost_reasons order by id limit 1)
 where organization_id = 'b0000000-0000-4000-8000-000000025501' and pipeline_id = pg_temp.funil();
select is((select situacao || '/' || motivo from public.mercado_oportunidades where id = 'e0000000-0000-4000-8000-000000025503'),
          'nao_deu/dono_nao_quis', 'perder o negócio fecha como Não deu, o dono não quis');

select * from finish();
rollback;
