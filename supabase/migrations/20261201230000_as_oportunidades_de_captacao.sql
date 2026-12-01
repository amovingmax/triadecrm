-- =====================================================================
-- Oportunidades: achar terrenos bons para a Imova captar (Imova, 01/12/2026)
-- =====================================================================
-- Proposta aprovada pelo dono em 01/12 ("Aprovo, pode começar"). O Cientista
-- coleta os anúncios de mercado das regiões da Imova duas vezes por semana
-- (segunda e quinta, 6h); ninguém olhava os que pedem bem menos que os
-- parecidos. Agora o agente Oportunidades olha:
--
--   1. Segunda e quinta às 10h de Natal (depois da coleta),
--      `app.oportunidades_rodar` separa os TERRENOS à venda que pedem por m²
--      de 25% a 60% menos que os parecidos (mesma região, mesmo tipo
--      refinado, área entre a metade e o dobro; pelo menos 6), só entre os
--      anúncios que o Cientista conta (`estado = 'ok'`: no ar, conferidos e
--      que não são da Imova). Mais de 60% abaixo quase sempre é erro do
--      anúncio e fica de fora. A conta não gasta nada.
--   2. Cada candidato vai à fila `ai_jobs` (`avaliar_oportunidade`). O worker
--      lê `public.oportunidade_entrada` e a IA diz se vale olhar ou se é
--      erro / não comparável (outro município, área que não bate, gleba,
--      posse, fração ou permuta...), e devolve por
--      `public.oportunidade_gravar`.
--   3. A equipe vê em Anúncios → Oportunidades (`public.oportunidades_lista`)
--      e decide (`public.oportunidade_decidir`): "Vamos atrás" vira tarefa no
--      Meu dia de quem clicou; "Não serve" pede o motivo; depois, "Captado"
--      ou "Não deu".
--   4. Segunda e quinta às 11h, `app.oportunidades_avisar` avisa os admins no
--      celular das oportunidades novas (tipo `oportunidade`, que cada um pode
--      desligar).
--
-- A IA não fala com proprietário nem com imobiliária, e nada sai do CRM: os
-- anúncios coletados não têm nome nem telefone. As condições das fontes
-- valem (uso interno, sem republicar; a IA lê o anúncio para julgar,
-- "ai-input", e nada vira treino de modelo, "ai-train=no"). O custo da IA
-- entra no propósito `aconselhar_vendas`, o do mercado.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: `select cron.unschedule('oportunidades_rodar')` e
-- `select cron.unschedule('oportunidades_avisar')`; voltar o worker (sem
-- ele, ninguém avalia); reaplicar `app.avisos_catalogo` de 20261130200000,
-- `app.diario_tarefa` de 20261201200000 e a restrição `push_fila_tipo_check`
-- sem 'oportunidade' (depois de apagar as linhas desse tipo de
-- `app.push_fila` e de `public.avisos_desligados`); drop das funções
-- `app.oportunidade*`, `app.oportunidades_*`, `public.oportunidade*` e da
-- tabela `public.mercado_oportunidades`. As tarefas que o "Vamos atrás"
-- criou ficam (são trabalho de alguém).
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'As oportunidades de captação são da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O tipo novo de aviso no celular, que cada pessoa pode desligar
  -- -------------------------------------------------------------------
  execute $ddl$
alter table app.push_fila drop constraint if exists push_fila_tipo_check;
alter table app.push_fila add constraint push_fila_tipo_check check (tipo = any (array[
  'mensagem', 'transferencia', 'compromisso', 'lembrete', 'atrasada', 'resumo', 'lote',
  'reuniao_robo', 'publicado', 'ligando', 'ligacao_perdida', 'lead_portal', 'espera',
  'espera_gestao', 'visita_pedida', 'decisao_pedida', 'cliente_quente', 'oportunidade']));
  $ddl$;

  execute $ddl$
create or replace function app.avisos_catalogo()
 RETURNS TABLE(tipo text, nome text, descricao text, ordem integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $$
  select v.tipo, v.nome, v.descricao, v.ordem
    from (values
      ('mensagem',        'Mensagem nova',              'Quando um cliente ou parceiro escreve no WhatsApp.',            1, null),
      ('transferencia',   'Conversa transferida',       'Quando alguém passa uma conversa para você.',                   2, null),
      ('compromisso',     'Compromisso marcado',        'Quando alguém marca uma reunião ou visita para você.',          3, null),
      ('lembrete',        'Lembrete de compromisso',    '30 minutos antes de cada reunião ou visita sua.',               4, null),
      ('atrasada',        'Resposta atrasada',          'Quando uma conversa espera a nossa resposta há 24 horas.',      5, null),
      ('resumo',          'Resumo das 8h',              'Um aviso por manhã com o que espera você no dia.',              6, null),
      ('lote',            'Lote para ligar',            'Quando a gestão monta ou passa um lote de ligações para você.', 7, 'komune'),
      ('reuniao_robo',    'Reunião marcada pelo robô',  'Quando o robô marca uma reunião com um parceiro seu.',          8, 'komune'),
      ('publicado',       'Parceiro publicado',         'Quando um parceiro seu é publicado na Komune.',                 9, 'komune'),
      ('ligando',         'Cliente ligando',            'Na hora em que um cliente liga pelo WhatsApp, enquanto toca.', 10, 'imova'),
      ('ligacao_perdida', 'Ligação perdida',            'Quando um cliente liga pelo WhatsApp e ninguém atende.',       11, 'imova'),
      ('lead_portal',     'Lead novo dos portais',      'Quando alguém escreve num anúncio do ZAP, do Viva Real ou da OLX.', 12, 'imova'),
      ('espera',          'Cliente esperando resposta', 'Quando um cliente espera a nossa resposta há 15 minutos de trabalho. Antes da primeira resposta, todos que atendem são avisados; depois, quem atende a conversa.', 13, 'imova'),
      ('espera_gestao',   'Cliente esperando há 1 hora', 'Para admin e gestor: quando um cliente espera a nossa resposta há 1 hora de trabalho, com o nome de quem atende.', 14, 'imova'),
      ('visita_pedida',   'Pedido de visita',           'Para admin: quando a IA combina uma visita presencial com um cliente e ela espera a sua aprovação.', 15, 'imova'),
      ('decisao_pedida',  'Decisão para a IA',          'Para admin: quando um cliente faz uma proposta ou pergunta o que só a Imova decide, e a IA espera a sua resposta para responder a ele.', 16, 'imova'),
      ('cliente_quente',  'Cliente quente',             'Para admin: quando um cliente fica quente no Funil, ou volta a escrever depois de a conversa ser concluída. No máximo um por dia para cada cliente.', 17, 'imova'),
      ('oportunidade',    'Oportunidade de captação',   'Para admin: quando a coleta de mercado traz terreno pedindo bem menos por m² que os parecidos, que vale a Imova procurar. No máximo duas vezes por semana.', 18, 'imova')
    ) as v (tipo, nome, descricao, ordem, empresa)
   where v.empresa is null or v.empresa = (select i.empresa from app.identidade i limit 1);
$$;
revoke all on function app.avisos_catalogo() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. As oportunidades
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.mercado_oportunidades (
  id                uuid primary key default gen_random_uuid(),
  anuncio_id        uuid not null unique references public.mercado_anuncios (id) on delete cascade,
  -- O retrato do dia em que foi achada (a tela mostra o preço de agora).
  preco             bigint not null check (preco > 0),
  area_ref          numeric(12, 2) not null check (area_ref > 0),
  m2                numeric(14, 2) not null check (m2 > 0),
  mediana_parecidos numeric(14, 2) not null check (mediana_parecidos > 0),
  n_parecidos       integer not null check (n_parecidos >= 1),
  razao             numeric(5, 2) not null check (razao > 0),
  -- na_fila: esperando a IA. descartada_ia: a IA viu erro ou não comparável.
  -- aberta: na lista da equipe. vamos_atras: alguém foi atrás (tarefa).
  -- nao_serve: a equipe descartou. captado / nao_deu: o fim do "vamos atrás".
  -- saiu_do_ar: o anúncio saiu (ou deixou de contar) antes de alguém decidir.
  situacao          text not null default 'na_fila'
                      check (situacao in ('na_fila', 'descartada_ia', 'aberta', 'vamos_atras', 'nao_serve',
                                          'captado', 'nao_deu', 'saiu_do_ar', 'erro')),
  tentativas        smallint not null default 0 check (tentativas between 0 and 9),
  enfileirado_em    timestamptz,
  -- O que a IA disse.
  descarte          text check (descarte in ('outro_municipio', 'area_inconsistente', 'gleba_ou_rural',
                                             'sem_documento', 'fracao_ou_permuta', 'nao_e_terreno',
                                             'preco_suspeito', 'nao_comparavel', 'outro')),
  porque            text check (char_length(porque) <= 300),
  conferir          text check (char_length(conferir) <= 300),
  ai_run_id         bigint,
  prompt_version    text check (char_length(prompt_version) <= 80),
  avaliado_em       timestamptz,
  avisado_em        timestamptz,
  -- O que a equipe decidiu.
  motivo            text check (motivo in ('erro_no_anuncio', 'nao_vendemos_isso', 'ja_conhecemos',
                                           'nao_e_barato', 'dono_nao_quis', 'outro')),
  nota              text check (char_length(nota) <= 300),
  task_id           uuid references public.tasks (id) on delete set null,
  decidido_por      uuid references public.profiles (id) on delete set null,
  decidido_em       timestamptz,
  concluido_por     uuid references public.profiles (id) on delete set null,
  concluido_em      timestamptz,
  criado_em         timestamptz not null default now(),
  saiu_em           timestamptz
);
create index if not exists mercado_oportunidades_situacao_idx on public.mercado_oportunidades (situacao, razao);

comment on table public.mercado_oportunidades is
  'Oportunidades de captação (Imova, 01/12/2026): terrenos do mercado que pedem por m² de 25% a 60% menos que os parecidos, olhados pela IA e decididos pela equipe ("Vamos atrás", "Não serve", "Captado", "Não deu"). Gravado só pelas funções.';

alter table public.mercado_oportunidades enable row level security;
drop policy if exists mercado_oportunidades_select on public.mercado_oportunidades;
create policy mercado_oportunidades_select on public.mercado_oportunidades
  for select to authenticated using ((select app.is_manager()));
revoke all on public.mercado_oportunidades from anon, authenticated, service_role;
grant select on public.mercado_oportunidades to authenticated, service_role;

drop trigger if exists audit_mercado_oportunidades on public.mercado_oportunidades;
create trigger audit_mercado_oportunidades after update or delete on public.mercado_oportunidades
  for each row execute function app.audit();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. Os parecidos e o relógio
  -- -------------------------------------------------------------------
  execute $ddl$
-- Os parecidos de um anúncio: mesma região, mesmo tipo refinado, mesmo modo,
-- área entre a metade e o dobro, entre os que o Cientista conta (estado ok, e
-- só o representante de cada grupo de quase gêmeos).
create or replace function app.oportunidade_parecidos(p_anuncio uuid)
returns table (n integer, mediana numeric, q1 numeric, q3 numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select count(b.id)::integer,
         percentile_cont(0.5) within group (order by b.m2)::numeric,
         percentile_cont(0.25) within group (order by b.m2)::numeric,
         percentile_cont(0.75) within group (order by b.m2)::numeric
    from public.mercado_anuncios a
    join public.mercado_anuncios b
      on b.regiao_id = a.regiao_id
     and coalesce(b.sub, b.tipo) = coalesce(a.sub, a.tipo)
     and b.modo = a.modo
     and b.id <> a.id
     and b.estado = 'ok'
     and coalesce(b.representante, true)
     and b.m2 is not null
     and b.area_ref between a.area_ref * 0.5 and a.area_ref * 2
   where a.id = p_anuncio
$$;
revoke all on function app.oportunidade_parecidos(uuid) from public, anon, authenticated;

create or replace function app.oportunidades_rodar(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r       record;
  v_id    uuid;
  v_chave text;
  v_n     integer := 0;
begin
  -- 1. O que saiu do ar (ou deixou de contar) antes de alguém decidir.
  update public.mercado_oportunidades o
     set situacao = 'saiu_do_ar', saiu_em = p_agora
    from public.mercado_anuncios a
   where a.id = o.anuncio_id and o.situacao in ('na_fila', 'aberta')
     and a.estado is distinct from 'ok';

  -- 2. O que ficou na fila (o freio do orçamento, uma resposta ilegível):
  -- mais uma tentativa por rodada, até três. Depois disso, erro.
  update public.mercado_oportunidades o
     set situacao = 'erro', avaliado_em = p_agora, porque = 'A IA não respondeu depois de três tentativas.'
   where o.situacao = 'na_fila' and o.tentativas >= 3 and o.enfileirado_em < p_agora - interval '20 hours';
  for r in
    select o.id, o.tentativas from public.mercado_oportunidades o
     where o.situacao = 'na_fila' and o.tentativas < 3 and o.enfileirado_em < p_agora - interval '20 hours'
     order by o.criado_em
     limit 60
  loop
    v_chave := 'avaliar_oportunidade:' || r.id || ':' || (r.tentativas + 1);
    perform app.esteira_enfileirar('ai_jobs',
      jsonb_build_object('purpose', 'avaliar_oportunidade', 'chave', v_chave, 'oportunidade_id', r.id), v_chave);
    update public.mercado_oportunidades set tentativas = tentativas + 1, enfileirado_em = p_agora where id = r.id;
    v_n := v_n + 1;
  end loop;

  -- 3. Os novos: terreno à venda, de 25% a 60% abaixo dos parecidos (6 ou mais).
  for r in
    select a.id, a.preco, a.area_ref, a.m2, p.n, p.mediana
      from public.mercado_anuncios a
      cross join lateral app.oportunidade_parecidos(a.id) p
     where a.modo = 'venda' and a.tipo = 'terreno' and a.estado = 'ok' and coalesce(a.representante, true)
       and a.m2 is not null and a.area_ref is not null and a.preco is not null
       and a.regiao_id is not null
       and not coalesce(a.nosso_imovel, false) and not coalesce(a.possivel_mesmo_imovel, false)
       and not exists (select 1 from public.mercado_oportunidades o where o.anuncio_id = a.id)
       and p.n >= 6 and p.mediana > 0
       and a.m2 between 0.40 * p.mediana and 0.75 * p.mediana
     order by a.m2 / p.mediana, a.id
     limit 120
  loop
    -- O mesmo lote anunciado de novo (mesma região, mesma área, mesmo preço):
    -- uma oportunidade só. Conferido a cada volta, porque a rodada pode trazer os dois.
    if exists (select 1 from public.mercado_oportunidades o2
                 join public.mercado_anuncios a2 on a2.id = o2.anuncio_id
                 join public.mercado_anuncios a3 on a3.id = r.id
                where a2.regiao_id = a3.regiao_id and a2.area_ref = a3.area_ref and a2.preco = a3.preco) then
      continue;
    end if;
    insert into public.mercado_oportunidades (anuncio_id, preco, area_ref, m2, mediana_parecidos, n_parecidos,
                                              razao, tentativas, enfileirado_em)
    values (r.id, r.preco, r.area_ref, r.m2, round(r.mediana, 2), r.n, round(r.m2 / r.mediana, 2), 1, p_agora)
    returning id into v_id;
    v_chave := 'avaliar_oportunidade:' || v_id || ':1';
    perform app.esteira_enfileirar('ai_jobs',
      jsonb_build_object('purpose', 'avaliar_oportunidade', 'chave', v_chave, 'oportunidade_id', v_id), v_chave);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.oportunidades_rodar(timestamptz) is
  'O relógio das Oportunidades (Imova, 01/12/2026): marca as que saíram do ar, devolve à fila as que a IA não respondeu (até três vezes) e separa os terrenos novos que pedem por m² de 25% a 60% menos que os parecidos (pelo menos 6), mandando cada um à IA (ai_jobs, avaliar_oportunidade). Devolve quantos foram à fila.';
revoke all on function app.oportunidades_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A porta do worker
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.oportunidade_entrada(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  o public.mercado_oportunidades%rowtype;
  a public.mercado_anuncios%rowtype;
  p record;
begin
  select * into o from public.mercado_oportunidades where id = p_id;
  if not found then
    return jsonb_build_object('existe', false);
  end if;
  select * into a from public.mercado_anuncios where id = o.anuncio_id;
  select * into p from app.oportunidade_parecidos(a.id);
  return jsonb_build_object(
    'existe', true,
    'situacao', o.situacao,
    'anuncio', jsonb_build_object(
      'fonte', (select f.nome from public.mercado_fontes f where f.id = a.fonte),
      'tipo', a.tipo,
      'sub', a.sub,
      'subtipo', a.subtipo,
      'titulo', a.titulo,
      'area_util', a.area_util,
      'area_total', a.area_total,
      'area_ref', a.area_ref,
      'preco', a.preco,
      'm2', round(a.m2),
      'bairro', a.bairro,
      'cidade', a.cidade,
      'localidade', a.localidade,
      'logradouro', a.logradouro,
      'atributos', a.atributos,
      'conferido', a.verificado_em is not null,
      'visto_desde', to_char(a.primeira_vez_visto at time zone 'America/Fortaleza', 'DD/MM')),
    'regiao', (select jsonb_build_object('nome', g.nome, 'cidade', g.cidade)
                 from public.mercado_regioes g where g.id = a.regiao_id),
    'parecidos', jsonb_build_object(
      'n', p.n,
      'mediana', round(p.mediana),
      'q1', round(p.q1),
      'q3', round(p.q3),
      'exemplos', (select coalesce(jsonb_agg(x order by x.perto), '[]'::jsonb) from (
                     select b.area_ref as area, b.preco, round(b.m2) as m2, b.bairro, b.cidade,
                            abs(b.area_ref - a.area_ref) as perto
                       from public.mercado_anuncios b
                      where b.regiao_id = a.regiao_id and coalesce(b.sub, b.tipo) = coalesce(a.sub, a.tipo)
                        and b.modo = a.modo and b.id <> a.id and b.estado = 'ok' and b.m2 is not null
                        and b.area_ref between a.area_ref * 0.5 and a.area_ref * 2
                      order by abs(b.area_ref - a.area_ref), b.id
                      limit 5) x)));
end $$;
comment on function public.oportunidade_entrada(uuid) is
  'Porta do worker de IA (Imova, 01/12/2026): o anúncio da oportunidade (só os campos do imóvel), a região e os parecidos (quantos, mediana, quartis e os 5 de área mais perto), para a IA dizer se vale olhar.';
revoke all on function public.oportunidade_entrada(uuid) from public, anon, authenticated;
grant execute on function public.oportunidade_entrada(uuid) to service_role;

create or replace function public.oportunidade_gravar(
  p_id uuid, p_vale boolean, p_descarte text default null, p_porque text default null,
  p_conferir text default null, p_ai_run_id bigint default null, p_prompt_version text default null,
  p_erro text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o          public.mercado_oportunidades%rowtype;
  v_porque   text := left(nullif(btrim(regexp_replace(coalesce(p_porque, ''), '\s+', ' ', 'g')), ''), 300);
  v_conferir text := left(nullif(btrim(regexp_replace(coalesce(p_conferir, ''), '\s+', ' ', 'g')), ''), 300);
  v_situacao text;
begin
  select * into o from public.mercado_oportunidades where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if o.situacao <> 'na_fila' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_avaliada', 'situacao', o.situacao);
  end if;
  if p_erro is not null then
    v_situacao := 'erro';
    v_porque := left(p_erro, 300);
  elsif p_vale is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_resposta');
  elsif p_vale and v_porque is not null then
    v_situacao := 'aberta';
  elsif p_vale then
    -- "Vale" sem dizer por quê não vai à equipe.
    v_situacao := 'erro';
    v_porque := 'A IA disse que vale, mas não disse por quê.';
  else
    v_situacao := 'descartada_ia';
  end if;
  update public.mercado_oportunidades
     set situacao = v_situacao,
         descarte = case when v_situacao = 'descartada_ia'
                         then case when p_descarte in ('outro_municipio', 'area_inconsistente', 'gleba_ou_rural',
                                                        'sem_documento', 'fracao_ou_permuta', 'nao_e_terreno',
                                                        'preco_suspeito', 'nao_comparavel', 'outro')
                                   then p_descarte else 'outro' end end,
         porque = v_porque,
         conferir = case when v_situacao = 'aberta' then v_conferir end,
         ai_run_id = p_ai_run_id,
         prompt_version = left(p_prompt_version, 80),
         avaliado_em = now()
   where id = o.id;
  return jsonb_build_object('ok', true, 'situacao', v_situacao);
end $$;
comment on function public.oportunidade_gravar(uuid, boolean, text, text, text, bigint, text, text) is
  'Porta do worker de IA (Imova, 01/12/2026): o que a IA disse de uma oportunidade. Vale (com o porquê) vai à lista da equipe; senão, fica descartada pela IA com o motivo. Uma vez por oportunidade.';
revoke all on function public.oportunidade_gravar(uuid, boolean, text, text, text, bigint, text, text)
  from public, anon, authenticated;
grant execute on function public.oportunidade_gravar(uuid, boolean, text, text, text, bigint, text, text)
  to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A tela: a lista e as decisões
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.oportunidades_lista()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('abertas', '[]'::jsonb, 'em_andamento', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'abertas', coalesce((
      select jsonb_agg(x.item order by x.conferido desc, x.razao, x.criado_em) from (
        select app.oportunidade_cartao(o.id) as item, a.verificado_em is not null as conferido,
               o.razao, o.criado_em
          from public.mercado_oportunidades o
          join public.mercado_anuncios a on a.id = o.anuncio_id
         where o.situacao = 'aberta') x), '[]'::jsonb),
    'em_andamento', coalesce((
      select jsonb_agg(app.oportunidade_cartao(o.id) order by o.decidido_em desc)
        from public.mercado_oportunidades o
       where o.situacao = 'vamos_atras'), '[]'::jsonb));
end $$;

-- Um cartão: o anúncio com o preço de agora, a conta, o que a IA disse e quem decidiu.
create or replace function app.oportunidade_cartao(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'id', o.id,
           'situacao', o.situacao,
           'titulo', a.titulo,
           'fonte', f.nome,
           'url', a.url,
           'sub', coalesce(a.sub, a.tipo),
           'regiao', g.nome,
           'bairro', a.bairro,
           'cidade', a.cidade,
           'area', a.area_ref,
           'preco', a.preco,
           'm2', round(a.m2),
           'mediana', round(o.mediana_parecidos),
           'parecidos', o.n_parecidos,
           'razao', round(a.m2 / nullif(o.mediana_parecidos, 0), 2),
           'porque', o.porque,
           'conferir', o.conferir,
           'conferido', a.verificado_em is not null,
           'no_ar_desde', a.primeira_vez_visto,
           'achada_em', o.criado_em,
           'decidido_por', (select t.full_name from public.team_directory t where t.id = o.decidido_por),
           'decidido_em', o.decidido_em,
           'task_id', o.task_id)
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join public.mercado_fontes f on f.id = a.fonte
    left join public.mercado_regioes g on g.id = a.regiao_id
   where o.id = p_id
$$;
revoke all on function app.oportunidade_cartao(uuid) from public, anon, authenticated;

comment on function public.oportunidades_lista() is
  'Anúncios → Oportunidades (Imova, 01/12/2026): as abertas (as conferidas pelo Cientista primeiro, depois as mais abaixo dos parecidos) e as que alguém foi atrás. Só para gestão.';
revoke all on function public.oportunidades_lista() from public, anon;
grant execute on function public.oportunidades_lista() to authenticated;

create or replace function public.oportunidade_decidir(p_id uuid, p_acao text, p_motivo text default null,
                                                       p_nota text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o       public.mercado_oportunidades%rowtype;
  a       public.mercado_anuncios%rowtype;
  v_eu    uuid := auth.uid();
  v_nota  text := left(nullif(btrim(regexp_replace(coalesce(p_nota, ''), '\s+', ' ', 'g')), ''), 300);
  v_task  uuid;
  v_titulo text;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into o from public.mercado_oportunidades where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  select * into a from public.mercado_anuncios where id = o.anuncio_id;

  if p_acao = 'vamos_atras' then
    if o.situacao <> 'aberta' then
      return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', o.situacao,
                                'por', (select t.full_name from public.team_directory t where t.id = o.decidido_por));
    end if;
    v_titulo := left('Captação: procurar o dono do terreno de '
                     || replace(to_char(round(a.area_ref), 'FM999G999G999'), ',', '.') || ' m²'
                     || coalesce(' em ' || coalesce(nullif(btrim(a.bairro), ''), (select g.nome from public.mercado_regioes g where g.id = a.regiao_id)), '')
                     || ', pedem R$ ' || replace(to_char(a.preco, 'FM999G999G999'), ',', '.')
                     || ' (o anúncio está em Anúncios → Oportunidades)', 200);
    insert into public.tasks (title, kind, due_at, assignee_id, created_by, origin, priority)
    values (v_titulo, 'follow_up'::app.task_kind, now(), v_eu, v_eu, 'system', 2)
    returning id into v_task;
    update public.mercado_oportunidades
       set situacao = 'vamos_atras', task_id = v_task, decidido_por = v_eu, decidido_em = now(), nota = coalesce(v_nota, nota)
     where id = o.id;
    return jsonb_build_object('ok', true, 'situacao', 'vamos_atras', 'task_id', v_task);

  elsif p_acao = 'nao_serve' then
    if o.situacao <> 'aberta' then
      return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', o.situacao,
                                'por', (select t.full_name from public.team_directory t where t.id = o.decidido_por));
    end if;
    if p_motivo is null or p_motivo not in ('erro_no_anuncio', 'nao_vendemos_isso', 'ja_conhecemos', 'nao_e_barato', 'outro') then
      return jsonb_build_object('ok', false, 'motivo', 'motivo_invalido');
    end if;
    update public.mercado_oportunidades
       set situacao = 'nao_serve', motivo = p_motivo, nota = v_nota, decidido_por = v_eu, decidido_em = now()
     where id = o.id;
    return jsonb_build_object('ok', true, 'situacao', 'nao_serve');

  elsif p_acao in ('captado', 'nao_deu') then
    if o.situacao <> 'vamos_atras' then
      return jsonb_build_object('ok', false, 'motivo', 'nao_esta_em_andamento', 'situacao', o.situacao);
    end if;
    if p_acao = 'nao_deu' and p_motivo is not null
       and p_motivo not in ('dono_nao_quis', 'erro_no_anuncio', 'nao_e_barato', 'ja_conhecemos', 'outro') then
      return jsonb_build_object('ok', false, 'motivo', 'motivo_invalido');
    end if;
    update public.mercado_oportunidades
       set situacao = p_acao, motivo = case when p_acao = 'nao_deu' then p_motivo else motivo end,
           nota = coalesce(v_nota, nota), concluido_por = v_eu, concluido_em = now()
     where id = o.id;
    update public.tasks set status = 'done', completed_at = now()
     where id = o.task_id and status in ('todo', 'doing');
    return jsonb_build_object('ok', true, 'situacao', p_acao);
  end if;
  return jsonb_build_object('ok', false, 'motivo', 'acao_invalida');
end $$;
comment on function public.oportunidade_decidir(uuid, text, text, text) is
  'As decisões da equipe numa oportunidade (Imova, 01/12/2026): vamos_atras (vira tarefa no Meu dia de quem decidiu), nao_serve (com o motivo), e depois captado ou nao_deu (fecham a tarefa). Gestão.';
revoke all on function public.oportunidade_decidir(uuid, text, text, text) from public, anon;
grant execute on function public.oportunidade_decidir(uuid, text, text, text) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O aviso no celular: as novas, para os admins
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.oportunidades_avisar(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_novas  integer;
  v_corpo  text;
  v_melhor record;
  v_n      integer := 0;
begin
  select count(*) into v_novas
    from public.mercado_oportunidades o
   where o.situacao = 'aberta' and o.avisado_em is null;
  if v_novas = 0 then
    return 0;
  end if;
  select a.area_ref, coalesce(nullif(btrim(a.bairro), ''), g.nome) as onde, round(a.m2) as m2,
         round(o.mediana_parecidos) as mediana
    into v_melhor
    from public.mercado_oportunidades o
    join public.mercado_anuncios a on a.id = o.anuncio_id
    left join public.mercado_regioes g on g.id = a.regiao_id
   where o.situacao = 'aberta' and o.avisado_em is null
   order by (a.verificado_em is not null) desc, o.razao, o.criado_em
   limit 1;
  v_corpo := left(
    case when v_novas = 1 then 'Oportunidade de captação: ' else v_novas || ' oportunidades de captação novas. A melhor: ' end
    || 'terreno de ' || replace(to_char(round(v_melhor.area_ref), 'FM999G999G999'), ',', '.') || ' m²'
    || coalesce(' em ' || v_melhor.onde, '')
    || ', R$ ' || replace(to_char(v_melhor.m2, 'FM999G999G999'), ',', '.') || '/m² (os parecidos pedem R$ '
    || replace(to_char(v_melhor.mediana, 'FM999G999G999'), ',', '.') || '/m²).', 240);

  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho)
  select t.id, 'oportunidade',
         'oportunidade:' || to_char(p_agora at time zone 'America/Fortaleza', 'YYYYMMDDHH24') || ':' || t.id,
         v_corpo, '/anuncios/oportunidades'
    from public.team_directory t
   where t.is_active and t.role = 'admin'
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;

  update public.mercado_oportunidades o
     set avisado_em = p_agora
   where o.situacao = 'aberta' and o.avisado_em is null;
  return v_n;
end $$;
comment on function app.oportunidades_avisar(timestamptz) is
  'O aviso das Oportunidades (Imova, 01/12/2026): para cada admin ativo, um aviso no celular com quantas oportunidades novas há e a melhor delas. Roda segunda e quinta às 11h; quem desligou o tipo "oportunidade" não recebe.';
revoke all on function app.oportunidades_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. O diário: a tarefa nova é do agente Oportunidades
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diario_tarefa(p_purpose text, p_alvo text DEFAULT NULL::text)
 RETURNS TABLE(agente text, tarefa text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $$
  select v.agente, v.tarefa
    from (values
      ('draft_reply',         null,     'corretor',   'responder'),
      ('retomar_conversa',    null,     'corretor',   'retomar'),
      ('responder_decisao',   null,     'corretor',   'responder_decisao'),
      ('resumir_passagem',    null,     'corretor',   'resumir_passagem'),
      ('identificar_canal',   null,     'corretor',   'descobrir_chegada'),
      ('sugerir_nota',        null,     'corretor',   'sugerir_nota'),
      ('aconselhar_vendas',   'imovel', 'corretor',   'aconselhar_imovel'),
      ('analisar_conversa',   null,     'funil',      'ler_conversa'),
      ('aconselhar_vendas',   null,     'funil',      'sugerir_passo'),
      ('avaliar_atendimento', null,     'avaliadora', 'avaliar_atendimento'),
      ('aprender_acerto',     null,     'avaliadora', 'aprender_acerto'),
      ('avaliar_oportunidade', null,    'oportunidades', 'avaliar_oportunidade')
    ) v (purpose, alvo, agente, tarefa)
   where v.purpose = p_purpose and (v.alvo is null or v.alvo = p_alvo)
   order by v.alvo nulls last
   limit 1
$$;
revoke all on function app.diario_tarefa(text, text) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 8. O relógio: segunda e quinta, 10h e 11h em Natal (13h e 14h UTC)
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('oportunidades_rodar', '0 13 * * 1,4', $cron$select app.oportunidades_rodar()$cron$);
    perform cron.schedule('oportunidades_avisar', '0 14 * * 1,4', $cron$select app.oportunidades_avisar()$cron$);
  end if;
end
$imova$;
