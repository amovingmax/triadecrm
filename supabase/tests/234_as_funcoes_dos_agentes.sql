-- =====================================================================
-- pgTAP — As funções dos agentes, passo 1 (migração 20261204120000, Imova)
--
-- Prova:
--   1. de quem é cada tarefa: as 4 de bastidor saem do Corretor (origem e
--      resumo para o Funil, nota para a Avaliadora, conselho do imóvel para a
--      Prospecção) e o Corretor fica só com a conversa;
--   2. a tarefa que começa já nasce no diário com o agente novo;
--   3. o painel: as entregas seguem a tarefa e a nota sugerida a partir da
--      resposta do aviso espera pela Avaliadora, não pelo Corretor.
--
-- Só na Imova. Roda em transação e desfaz tudo.
-- =====================================================================
begin;

do $$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise exception 'pgTAP 234 é da Imova: rode no banco local da Imova';
  end if;
end $$;

select plan(14);

-- ---------------------------------------------------------------------
-- 1. De quem é cada tarefa
-- ---------------------------------------------------------------------
select results_eq(
  $$select p.purpose, t.agente || '/' || t.tarefa
      from (values (1, 'identificar_canal', null), (2, 'resumir_passagem', null), (3, 'sugerir_nota', null),
                   (4, 'aconselhar_vendas', 'imovel')) p (o, purpose, alvo)
     cross join lateral app.diario_tarefa(p.purpose, p.alvo) t
     order by p.o$$,
  $$values ('identificar_canal', 'funil/descobrir_chegada'), ('resumir_passagem', 'funil/resumir_passagem'),
           ('sugerir_nota', 'avaliadora/sugerir_nota'), ('aconselhar_vendas', 'prospeccao/aconselhar_imovel')$$,
  'origem e resumo são do Funil, a nota é da Avaliadora e o conselho do imóvel é da Prospecção');
select is(
  (select array_agg(distinct t.tarefa order by t.tarefa)
     from (values ('draft_reply'), ('retomar_conversa'), ('responder_decisao'), ('resumir_passagem'),
                  ('identificar_canal'), ('sugerir_nota'), ('aconselhar_vendas'), ('analisar_conversa'),
                  ('avaliar_atendimento'), ('aprender_acerto'), ('avaliar_oportunidade'), ('montar_publico'),
                  ('carregar_compradoras'), ('montar_roteiro')) p (purpose)
    cross join lateral (select * from app.diario_tarefa(p.purpose)
                        union all select * from app.diario_tarefa(p.purpose, 'imovel')) t
    where t.agente = 'corretor'),
  array['responder', 'responder_decisao', 'retomar'],
  'o Corretor fica só com a conversa com o cliente');
select is((select agente || '/' || tarefa from app.diario_tarefa('aconselhar_vendas')), 'funil/sugerir_passo',
          'o próximo passo do cliente continua do Funil');

-- O cenário: só o que está aqui.
set local session_replication_role = replica;
delete from public.agentes_diario;
delete from public.ia_notas_sugeridas;
delete from public.ia_decisoes;
delete from public.visita_pedidos;

-- ---------------------------------------------------------------------
-- 2. A tarefa nasce com o agente novo
-- ---------------------------------------------------------------------
create temp table t234 as
select public.diario_comecar('identificar_canal', '{"chave": "k234:origem"}') as origem,
       public.diario_comecar('resumir_passagem', '{"chave": "k234:resumo"}') as resumo,
       public.diario_comecar('sugerir_nota', '{"chave": "k234:nota"}') as nota,
       public.diario_comecar('aconselhar_vendas', '{"codigo": "TE0007", "chave": "k234:conselho"}') as conselho;
select is((select d.agente from public.agentes_diario d, t234 t where d.id = t.origem), 'funil',
          'descobrir por onde o cliente chegou nasce no Funil');
select is((select d.agente from public.agentes_diario d, t234 t where d.id = t.resumo), 'funil',
          'o resumo para a equipe nasce no Funil');
select is((select d.agente from public.agentes_diario d, t234 t where d.id = t.nota), 'avaliadora',
          'a nota sugerida nasce na Avaliadora');
select is((select d.agente from public.agentes_diario d, t234 t where d.id = t.conselho), 'prospeccao',
          'o conselho do imóvel nasce na Prospecção');

-- ---------------------------------------------------------------------
-- 3. O painel
-- ---------------------------------------------------------------------
delete from public.agentes_diario;
insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em)
values ('funil', 'resumir_passagem', 'feito', now() - interval '3 hours', now() - interval '3 hours' + interval '9 seconds'),
       ('funil', 'descobrir_chegada', 'feito', now() - interval '4 hours', now() - interval '4 hours' + interval '5 seconds'),
       ('prospeccao', 'aconselhar_imovel', 'feito', now() - interval '5 hours', now() - interval '5 hours' + interval '9 seconds'),
       ('avaliadora', 'sugerir_nota', 'feito', now() - interval '6 hours', now() - interval '6 hours' + interval '7 seconds');
insert into public.ia_notas_sugeridas (decisao_id, pergunta, resposta, texto_geral, escopo_sugerido, origem)
values (gen_random_uuid(), 'Aceita permuta?', 'Não aceita.', 'O dono não aceita permuta.', 'geral', 'resposta');

insert into public.allowed_users (email, role, note) values ('a234@teste.local', 'admin', 'pgTAP 234');
insert into auth.users (id, email, raw_user_meta_data)
values ('a0000000-0000-4000-8000-000000023401'::uuid, 'a234@teste.local', '{"full_name":"Ana Admin"}');
select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000023401', 'role', 'authenticated',
                    'app_metadata', json_build_object('app_role', 'admin'))::text, true);
set local role authenticated;
create temp table p234 as select public.agentes_painel() as p;
reset role;
create function pg_temp.ag(p_agente text) returns jsonb language sql stable as $$
  select a from p234, jsonb_array_elements(p234.p -> 'agentes') a where a ->> 'agente' = p_agente
$$;

select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.ag('corretor') -> 'entregas') k),
          array['respostas'], 'o Corretor entrega só respostas a clientes');
select is((pg_temp.ag('funil') -> 'entregas' ->> 'resumos')::int, 1, 'Funil: 1 conversa resumida para a equipe');
select is((pg_temp.ag('funil') -> 'entregas' ->> 'origens')::int, 1, 'Funil: 1 origem descoberta');
select is((pg_temp.ag('prospeccao') -> 'entregas' ->> 'conselhos')::int, 1, 'Prospecção: 1 conselho de venda');
select is((pg_temp.ag('avaliadora') -> 'entregas' ->> 'notas')::int, 1,
          'Avaliadora: 1 nota sugerida a partir da resposta dos admins');
select is((select array_agg(i ->> 'tipo') from jsonb_array_elements(pg_temp.ag('avaliadora') -> 'esperando' -> 'itens') i),
          array['nota_resposta'], 'a nota da resposta do aviso espera pela Avaliadora');
select is((pg_temp.ag('corretor') -> 'esperando' ->> 'n')::int, 0, 'e não pelo Corretor');

select * from finish();
rollback;
