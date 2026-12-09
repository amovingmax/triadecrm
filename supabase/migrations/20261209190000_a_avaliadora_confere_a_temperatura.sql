-- =====================================================================
-- A Avaliadora confere a temperatura do Funil (Imova, 09/12/2026) — passo 7
-- =====================================================================
-- Decisão 6 da entrevista de 04/12 e a ficha aprovada da Avaliadora:
-- "Confiro se a temperatura do Funil acertou: o cliente quente pediu visita? O
-- frio sumiu mesmo?". E o combinado de 04/12: a temperatura é regra de pontos
-- (não IA), então o retorno da Avaliadora ao Funil é uma SUGESTÃO de ajuste que
-- o dono aprova.
--
--   1. Todo dia às 7h15 de Natal (`app.avaliadora_temperatura_rodar`, pg_cron),
--      a Avaliadora confere cada mudança de temperatura do Funil para quente ou
--      frio que fez 7 dias (até 60 dias para trás), uma vez só
--      (`public.funil_conferencias`):
--      * quente pelos pontos (não o "quente na hora", que já pediu visita, nem
--        o marcado pela equipe): acertou se, em 7 dias, pediu ou marcou visita,
--        pediu ou fez proposta, ou disse que está pronto para fechar;
--      * frio: errou se, em 7 dias, pediu ou marcou visita ou proposta; senão
--        acertou (sumiu, ou escreveu sem pedir nada).
--   2. Com pelo menos 5 quentes conferidos em 60 dias e menos da metade certos,
--      ela sugere subir a régua do quente em 1 ponto (de 6 para 7, até 9)
--      (`public.funil_regua_sugestoes`). Uma sugestão aberta por vez, e nenhuma
--      nova nos 14 dias depois de uma decisão.
--   3. O dono (admin ou gestor) aprova ou recusa em /agentes/temperatura
--      (`public.avaliadora_regua_decidir`). Aprovada, vale a chave
--      `funil.regua` e o Funil passa a usá-la em até 1 minuto, nas conversas
--      que ele refaz a cada rodada.
--
-- Nada aqui chama a IA nem manda mensagem. A IA que atende não muda; o worker
-- não muda. Na KOMUNE não faz nada.
--
-- COMO DESFAZER: select cron.unschedule('avaliadora_temperatura'); delete from
-- app_settings where key = 'funil.regua'; reaplicar `app.funil_calcular` de
-- 20261130180000 e `app.agentes_painel_esperando` e `public.agentes_painel` de
-- 20261204120000; drop das funções `app.avaliadora_*`, `public.avaliadora_*`,
-- `app.funil_regua_quente` e das tabelas `public.funil_regua_sugestoes` e
-- `public.funil_conferencias`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A Avaliadora é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. As tabelas
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.funil_conferencias (
  id              bigint generated always as identity primary key,
  -- A mudança de temperatura conferida: uma vez só.
  mudanca_id      bigint not null unique references public.funil_mudancas (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  temperatura     text not null check (temperatura in ('quente', 'frio')),
  desde           timestamptz not null,
  pontos          numeric(5, 1) not null,
  -- acertou | errou
  resultado       text not null check (resultado in ('acertou', 'errou')),
  -- O que aconteceu nos 7 dias, em código: pediu_visita, marcou_visita,
  -- fez_proposta, nao_pediu_visita, sumiu, escreveu_sem_pedir.
  o_que_houve     text not null check (o_que_houve ~ '^[a-z_]{3,40}$'),
  regua_quente    numeric(4, 1) not null,
  conferida_em    timestamptz not null default now()
);
create index if not exists funil_conferencias_em_idx on public.funil_conferencias (conferida_em desc);
create index if not exists funil_conferencias_conversa_idx on public.funil_conferencias (conversation_id);
comment on table public.funil_conferencias is
  'A Avaliadora confere a temperatura do Funil (Imova, 09/12/2026): cada mudança para quente (pelos pontos) ou frio, 7 dias depois. Quente acertou se pediu ou marcou visita ou proposta; frio errou se pediu. Escrita só por app.avaliadora_conferir_temperatura.';

create table if not exists public.funil_regua_sugestoes (
  id            bigint generated always as identity primary key,
  de            numeric(4, 1) not null,
  para          numeric(4, 1) not null check (para between 4 and 9),
  quentes       integer not null,
  certos        integer not null,
  situacao      text not null default 'aberta' check (situacao in ('aberta', 'aprovada', 'recusada')),
  criada_em     timestamptz not null default now(),
  decidida_em   timestamptz,
  decidida_por  uuid references public.profiles (id) on delete set null
);
create unique index if not exists funil_regua_sugestoes_uma_aberta
  on public.funil_regua_sugestoes ((true)) where situacao = 'aberta';
comment on table public.funil_regua_sugestoes is
  'A sugestão da Avaliadora de ajustar a régua do quente do Funil (Imova, 09/12/2026), para o dono aprovar. Uma aberta por vez. Escrita só pelas funções.';

alter table public.funil_conferencias enable row level security;
alter table public.funil_regua_sugestoes enable row level security;
drop policy if exists funil_conferencias_select on public.funil_conferencias;
create policy funil_conferencias_select on public.funil_conferencias
  for select to authenticated using ((select app.admin_ou_gestor()));
drop policy if exists funil_regua_sugestoes_select on public.funil_regua_sugestoes;
create policy funil_regua_sugestoes_select on public.funil_regua_sugestoes
  for select to authenticated using ((select app.admin_ou_gestor()));
revoke all on public.funil_conferencias, public.funil_regua_sugestoes from anon, authenticated, service_role;
grant select on public.funil_conferencias, public.funil_regua_sugestoes to authenticated;

drop trigger if exists audit_funil_regua_sugestoes on public.funil_regua_sugestoes;
create trigger audit_funil_regua_sugestoes after insert or update or delete on public.funil_regua_sugestoes
  for each row execute function app.audit();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A régua do quente, que o Funil passa a ler
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.funil_regua_quente()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
           (select case when jsonb_typeof(s.value -> 'quente') = 'number'
                         and (s.value ->> 'quente')::numeric between 4 and 9
                        then (s.value ->> 'quente')::numeric end
              from public.app_settings s where s.key = 'funil.regua'),
           6)
$$;
comment on function app.funil_regua_quente() is
  'Quantos pontos fazem um cliente quente no Funil: 6, ou o que o dono aprovou pela sugestão da Avaliadora (chave funil.regua, entre 4 e 9). 09/12/2026.';
revoke all on function app.funil_regua_quente() from public, anon, authenticated;

create or replace function app.funil_calcular(p_conversation_id uuid, p_agora timestamptz default now())
returns table (temperatura text, pontos numeric, motivos text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_ultima    timestamptz;   -- a última vez que o cliente escreveu
  v_corte     timestamptz;   -- o que vale é o que veio depois daqui
  v_zerou     timestamptz;
  v_assunto   text;
  v_interesse text;
  v_direto    text[];
  v_marca     smallint;
  v_falas     int;
  v_dias      int;
  v_p         numeric := 0;
  v_m         text[] := '{}';
  v_t         text;
  r           record;
begin
  if app.diario_com_quem(p_conversation_id) is distinct from 'cliente' then
    return;
  end if;

  -- Quando começou a conversa de agora: a primeira mensagem, ou a primeira
  -- depois de mais de 28 dias sem o cliente escrever.
  select max(x.em), max(x.em) filter (where x.anterior is null or x.em - x.anterior > interval '28 days')
    into v_ultima, v_corte
    from (select m.created_at as em, lag(m.created_at) over (order by m.created_at, m.id) as anterior
            from public.messages m
           where m.conversation_id = p_conversation_id
             and m.direction = 'in'::app.msg_direction
             and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
             and m.created_at <= p_agora) x;
  if v_ultima is null then
    return;
  end if;

  -- "Sem interesse" zera o que veio até aquela leitura, ela inclusive.
  select max(l.lida_em) into v_zerou
    from public.funil_leituras l
   where l.conversation_id = p_conversation_id
     and l.lida_em >= v_corte and l.lida_em <= p_agora
     and (l.intencao in ('SEM_INTERESSE', 'PEDIU_PARA_PARAR')
          or exists (select 1 from public.funil_sinais s
                      where s.leitura_id = l.id and s.forte and s.tipo in ('sem_interesse', 'fechou_com_outro')));
  if v_zerou is not null then
    -- Um microssegundo depois: as comparações abaixo são todas "a partir de".
    v_corte := v_zerou + interval '1 microsecond';
  end if;

  -- O assunto da última leitura, e a última intenção que diz se ele compra ou vende.
  select (array_agg(l.intencao order by l.lida_em desc, l.id desc))[1],
         (array_agg(l.intencao order by l.lida_em desc, l.id desc) filter (
            where l.intencao in ('QUER_VENDER_OU_ALUGAR_O_DELE', 'QUER_COMPRAR', 'QUER_ALUGAR', 'NEGOCIANDO',
                                 'PEDIU_VISITA', 'CONFIRMOU_VISITA', 'PEDIU_PROPOSTA', 'PRONTO_PARA_FECHAR')))[1]
    into v_assunto, v_interesse
    from public.funil_leituras l
   where l.conversation_id = p_conversation_id and l.lida_em >= v_corte and l.lida_em <= p_agora;

  if v_interesse = 'QUER_VENDER_OU_ALUGAR_O_DELE' then
    return query select 'fora'::text, 0::numeric, array['proprietario'];
    return;
  end if;

  -- Os pontos do que ele disse: cada família uma vez, pelo sinal mais forte.
  for r in
    select p.familia, p.peso * case when bool_or(s.forte) then 1 else 0.5 end as valor
      from public.funil_sinais s
      join public.funil_leituras l on l.id = s.leitura_id
      join app.funil_pesos() p on p.tipo = s.tipo
     where s.conversation_id = p_conversation_id and l.lida_em >= v_corte and l.lida_em <= p_agora
     group by p.familia, p.peso
     order by 2 desc, 1
  loop
    v_p := v_p + r.valor;
    v_m := v_m || r.familia;
  end loop;
  if exists (select 1 from public.funil_leituras l
              where l.conversation_id = p_conversation_id and l.lida_em >= v_corte and l.lida_em <= p_agora
                and l.intencao in ('QUER_COMPRAR', 'QUER_ALUGAR', 'NEGOCIANDO')) then
    v_p := v_p + 2;
    v_m := v_m || 'quer_comprar_alugar_ou_negociar'::text;
  end if;

  -- Os pontos do que ele fez.
  select count(*), count(distinct (m.created_at at time zone 'America/Fortaleza')::date)
    into v_falas, v_dias
    from public.messages m
   where m.conversation_id = p_conversation_id
     and m.direction = 'in'::app.msg_direction
     and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
     and m.created_at >= v_corte and m.created_at <= p_agora;
  if v_dias >= 2 then
    v_p := v_p + 2;
    v_m := v_m || 'voltou_em_outro_dia'::text;
  end if;
  if v_falas >= 5 then
    v_p := v_p + 1;
    v_m := v_m || 'mandou_5_mensagens'::text;
  end if;

  -- Quente na hora: o que ele disse com clareza, a intenção ou o fato no CRM.
  select array_agg(distinct x.codigo order by x.codigo) into v_direto
    from (select s.tipo as codigo
            from public.funil_sinais s join public.funil_leituras l on l.id = s.leitura_id
           where s.conversation_id = p_conversation_id and s.forte
             and s.tipo in ('pediu_visita', 'confirmou_visita', 'pediu_proposta')
             and l.lida_em >= v_corte and l.lida_em <= p_agora
          union
          select lower(l.intencao) from public.funil_leituras l
           where l.conversation_id = p_conversation_id
             and l.intencao in ('PEDIU_VISITA', 'CONFIRMOU_VISITA', 'PEDIU_PROPOSTA', 'PRONTO_PARA_FECHAR')
             and l.lida_em >= v_corte and l.lida_em <= p_agora
          union
          select f.codigo from app.funil_fatos(p_conversation_id) f
           where f.em >= v_corte and f.em <= p_agora) x;
  if v_direto is not null then
    v_m := v_direto || v_m;
  elsif exists (select 1 from public.funil_sinais s join public.funil_leituras l on l.id = s.leitura_id
                 where s.conversation_id = p_conversation_id
                   and s.tipo in ('pediu_visita', 'confirmou_visita', 'pediu_proposta')
                   and l.lida_em >= v_corte and l.lida_em <= p_agora) then
    v_p := v_p + 3;
    v_m := 'insinuou_visita_ou_proposta'::text || v_m;
  end if;

  -- A régua do quente pode ser ajustada pelo dono, pela sugestão da Avaliadora (09/12/2026).
  v_t := case when v_direto is not null or v_p >= app.funil_regua_quente() then 'quente'
              when v_p >= 3 then 'morno' else 'frio' end;
  if v_assunto = 'FORA_ESCOPO' and v_direto is null then
    v_t := 'frio';
    v_m := 'fora_do_assunto'::text || v_m;
  elsif v_zerou is not null and v_p = 0 and v_falas = 0 and v_direto is null then
    v_m := 'sem_interesse'::text || v_m;
  end if;

  -- O tempo sem escrever.
  if v_t <> 'frio' and p_agora - v_ultima > interval '28 days' then
    v_t := 'frio';
    v_m := 'mais_de_28_dias_sem_escrever'::text || v_m;
  elsif v_t <> 'frio' and p_agora - v_ultima > interval '14 days' then
    v_t := case v_t when 'quente' then 'morno' else 'frio' end;
    v_m := 'mais_de_14_dias_sem_escrever'::text || v_m;
  end if;

  -- A marca da equipe vence. Ela não guarda a hora, então só vale no cálculo de agora.
  if p_agora >= now() then
    select o.temperature_override into v_marca
      from public.conversations c join public.organizations o on o.id = c.organization_id
     where c.id = p_conversation_id;
    if v_marca is not null then
      v_t := case v_marca when 1 then 'frio' when 2 then 'morno' else 'quente' end;
      v_m := 'marcado_pela_equipe'::text || v_m;
    end if;
  end if;

  return query select v_t, v_p, v_m;
end $$;
comment on function app.funil_calcular(uuid, timestamptz) is
  'A regra do Funil aprovada em 30/11/2026 (Imova): a temperatura da conversa em p_agora, os pontos e os motivos, do mais importante ao menos. Sem linha se não for conversa de cliente ou se ele ainda não escreveu. Desde 09/12 a régua do quente vem de app.funil_regua_quente().';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A conferência e a sugestão
  -- -------------------------------------------------------------------
  execute $ddl$
-- O que aconteceu na conversa entre p_de (exclusive) e p_ate: o pedido ou o fato
-- mais forte (marcou_visita, fez_proposta, pediu_visita), ou nulo.
create or replace function app.avaliadora_o_que_pediu(p_conversa uuid, p_de timestamptz, p_ate timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select x.codigo
    from (select case f.codigo when 'marcou_visita' then 'marcou_visita'
                               when 'fez_proposta' then 'fez_proposta'
                               else 'pediu_visita' end as codigo,
                 case f.codigo when 'marcou_visita' then 0 when 'fez_proposta' then 1 else 2 end as ordem
            from app.funil_fatos(p_conversa) f
           where f.em > p_de and f.em <= p_ate
          union all
          select 'pediu_visita', 2 from public.funil_leituras l
           where l.conversation_id = p_conversa and l.lida_em > p_de and l.lida_em <= p_ate
             and l.intencao in ('PEDIU_VISITA', 'CONFIRMOU_VISITA', 'PEDIU_PROPOSTA', 'PRONTO_PARA_FECHAR')
          union all
          select 'pediu_visita', 2 from public.funil_sinais s
            join public.funil_leituras l on l.id = s.leitura_id
           where s.conversation_id = p_conversa and s.forte
             and s.tipo in ('pediu_visita', 'confirmou_visita', 'pediu_proposta')
             and l.lida_em > p_de and l.lida_em <= p_ate) x
   order by x.ordem
   limit 1
$$;
revoke all on function app.avaliadora_o_que_pediu(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function app.avaliadora_conferir_temperatura(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n     integer := 0;
  v_regua numeric := app.funil_regua_quente();
  v_pediu text;
  v_res   text;
  v_houve text;
  m       record;
begin
  for m in
    select fm.*
      from public.funil_mudancas fm
     where fm.para in ('quente', 'frio')
       and fm.em <= p_agora - interval '7 days'
       and fm.em > p_agora - interval '60 days'
       and not exists (select 1 from public.funil_conferencias k where k.mudanca_id = fm.id)
       -- O quente na hora (já pediu ou marcou) e a marca da equipe não são palpite do Funil.
       and not (fm.motivos && array['pediu_visita', 'confirmou_visita', 'pediu_proposta', 'pronto_para_fechar',
                                    'marcou_visita', 'fez_proposta', 'marcado_pela_equipe'])
       and app.diario_com_quem(fm.conversation_id) = 'cliente'
     order by fm.em
  loop
    v_pediu := app.avaliadora_o_que_pediu(m.conversation_id, m.em, m.em + interval '7 days');
    if m.para = 'quente' then
      v_res := case when v_pediu is not null then 'acertou' else 'errou' end;
      v_houve := coalesce(v_pediu, 'nao_pediu_visita');
    else
      v_res := case when v_pediu is not null then 'errou' else 'acertou' end;
      v_houve := coalesce(v_pediu,
                          case when exists (select 1 from public.messages x
                                             where x.conversation_id = m.conversation_id
                                               and x.direction = 'in'::app.msg_direction
                                               and x.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                               and x.created_at > m.em and x.created_at <= m.em + interval '7 days')
                               then 'escreveu_sem_pedir' else 'sumiu' end);
    end if;
    insert into public.funil_conferencias
      (mudanca_id, conversation_id, temperatura, desde, pontos, resultado, o_que_houve, regua_quente, conferida_em)
    values (m.id, m.conversation_id, m.para, m.em, m.pontos, v_res, v_houve, v_regua, p_agora)
    on conflict (mudanca_id) do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.avaliadora_conferir_temperatura(timestamptz) is
  'A Avaliadora confere as mudanças de temperatura do Funil para quente (pelos pontos) ou frio que fizeram 7 dias, até 60 dias para trás, uma vez cada (Imova, 09/12/2026). Devolve quantas conferiu.';
revoke all on function app.avaliadora_conferir_temperatura(timestamptz) from public, anon, authenticated;

create or replace function app.avaliadora_sugerir_regua(p_agora timestamptz default now())
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_regua   numeric := app.funil_regua_quente();
  v_quentes integer;
  v_certos  integer;
  v_id      bigint;
begin
  if exists (select 1 from public.funil_regua_sugestoes g
              where g.situacao = 'aberta'
                 or g.decidida_em > p_agora - interval '14 days') then
    return null;
  end if;
  -- Só os quentes conferidos com a régua de agora: os de antes de um ajuste não contam.
  select count(*), count(*) filter (where k.resultado = 'acertou')
    into v_quentes, v_certos
    from public.funil_conferencias k
   where k.temperatura = 'quente' and k.desde > p_agora - interval '60 days'
     and k.regua_quente = v_regua;
  if v_quentes < 5 or v_certos * 2 >= v_quentes or v_regua >= 9 then
    return null;
  end if;
  insert into public.funil_regua_sugestoes (de, para, quentes, certos, criada_em)
  values (v_regua, v_regua + 1, v_quentes, v_certos, p_agora)
  on conflict do nothing
  returning id into v_id;
  return v_id;
end $$;
comment on function app.avaliadora_sugerir_regua(timestamptz) is
  'Com pelo menos 5 quentes conferidos em 60 dias (com a régua de agora) e menos da metade certos, a Avaliadora sugere subir a régua do quente em 1 ponto (até 9). Uma aberta por vez; nenhuma nos 14 dias depois de uma decisão (Imova, 09/12/2026).';
revoke all on function app.avaliadora_sugerir_regua(timestamptz) from public, anon, authenticated;

create or replace function app.avaliadora_temperatura_rodar(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n  integer;
  v_id bigint;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    return jsonb_build_object('ligado', false);
  end if;
  v_n := app.avaliadora_conferir_temperatura(p_agora);
  perform app.diretor_passar('avaliadora', 'conferir_temperatura', 'temperaturas_para_conferir', v_n);
  v_id := app.avaliadora_sugerir_regua(p_agora);
  return jsonb_build_object('conferidas', v_n, 'sugestao', v_id);
end $$;
comment on function app.avaliadora_temperatura_rodar(timestamptz) is
  'O relógio da conferência da temperatura (Imova, 09/12/2026, pg_cron às 7h15 de Natal): confere, conta a passagem do Diretor para a aba Agentes e, se for o caso, abre a sugestão de ajuste da régua.';
revoke all on function app.avaliadora_temperatura_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A tela: /agentes/temperatura
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.avaliadora_temperatura()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz := now() - interval '30 days';
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return null;
  end if;
  return jsonb_build_object(
    'regua_quente', app.funil_regua_quente(),
    'resumo', (select coalesce(jsonb_object_agg(r.temperatura, jsonb_build_object('acertou', r.acertou, 'errou', r.errou)), '{}'::jsonb)
                 from (select k.temperatura,
                              count(*) filter (where k.resultado = 'acertou') as acertou,
                              count(*) filter (where k.resultado = 'errou') as errou
                         from public.funil_conferencias k
                        where k.conferida_em >= v_desde
                        group by k.temperatura) r),
    'casos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', k.id,
               'conversation_id', k.conversation_id,
               'nome', coalesce(nullif(btrim(o.name), ''), nullif(btrim(c.peer_nome), ''), 'Cliente sem nome'),
               'temperatura', k.temperatura,
               'resultado', k.resultado,
               'o_que_houve', k.o_que_houve,
               'pontos', k.pontos,
               'desde', k.desde,
               'conferida_em', k.conferida_em)
             order by (k.resultado = 'errou') desc, k.desde desc)
        from public.funil_conferencias k
        join public.conversations c on c.id = k.conversation_id
        left join public.organizations o on o.id = c.organization_id
       where k.conferida_em >= v_desde), '[]'::jsonb),
    'sugestao', (select jsonb_build_object('id', g.id, 'de', g.de, 'para', g.para, 'quentes', g.quentes,
                                           'certos', g.certos, 'criada_em', g.criada_em)
                   from public.funil_regua_sugestoes g where g.situacao = 'aberta'),
    'ultima_decisao', (select jsonb_build_object('situacao', g.situacao, 'de', g.de, 'para', g.para,
                                                 'decidida_em', g.decidida_em,
                                                 'por', (select p.full_name from public.profiles p where p.id = g.decidida_por))
                         from public.funil_regua_sugestoes g where g.situacao <> 'aberta'
                        order by g.decidida_em desc nulls last limit 1));
end $$;
comment on function public.avaliadora_temperatura() is
  'A tela /agentes/temperatura (Imova, 09/12/2026): a régua do quente, os acertos e erros da temperatura do Funil nos últimos 30 dias, cada caso, a sugestão aberta da Avaliadora e a última decisão. Admin e gestor; outro papel recebe nulo.';
revoke all on function public.avaliadora_temperatura() from public, anon;
grant execute on function public.avaliadora_temperatura() to authenticated;

create or replace function public.avaliadora_regua_decidir(p_id bigint, p_aprovar boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_eu uuid := auth.uid();
  g    public.funil_regua_sugestoes%rowtype;
begin
  if v_eu is null or not app.admin_ou_gestor() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if p_aprovar is null then
    return jsonb_build_object('ok', false, 'motivo', 'decisao_invalida');
  end if;
  select * into g from public.funil_regua_sugestoes where id = p_id for update;
  if not found or g.situacao <> 'aberta' then
    return jsonb_build_object('ok', false, 'motivo', 'sugestao_inexistente');
  end if;
  -- A régua mudou desde a sugestão (outra decisão, ou à mão): a conta não vale mais.
  if p_aprovar and app.funil_regua_quente() <> g.de then
    return jsonb_build_object('ok', false, 'motivo', 'regua_mudou');
  end if;
  update public.funil_regua_sugestoes
     set situacao = case when p_aprovar then 'aprovada' else 'recusada' end,
         decidida_em = now(), decidida_por = v_eu
   where id = p_id;
  if p_aprovar then
    insert into public.app_settings (key, value, description, updated_at, updated_by)
    values ('funil.regua', jsonb_build_object('quente', g.para),
            'Quantos pontos fazem um cliente quente no Funil (a sugestão da Avaliadora aprovada pelo dono).',
            now(), v_eu)
    on conflict (key) do update
      set value = public.app_settings.value || jsonb_build_object('quente', g.para),
          updated_at = now(), updated_by = v_eu;
  end if;
  return jsonb_build_object('ok', true, 'regua_quente', app.funil_regua_quente());
end $$;
comment on function public.avaliadora_regua_decidir(bigint, boolean) is
  'O dono aprova ou recusa a sugestão da Avaliadora de ajustar a régua do quente do Funil (Imova, 09/12/2026). Aprovada, grava funil.regua; o Funil usa em até 1 minuto. Admin e gestor.';
revoke all on function public.avaliadora_regua_decidir(bigint, boolean) from public, anon;
grant execute on function public.avaliadora_regua_decidir(bigint, boolean) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A aba Agentes: o que a Avaliadora entregou, o acerto do Funil e a sugestão esperando
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.agentes_painel_esperando(p_agente text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with itens as (
    -- Corretor: a pergunta ou proposta que espera os admins e o pedido de visita.
    select 'decisao' as tipo, d.criado_em as em, app.chamado_primeiro_nome(c.peer_nome) as nome,
           d.tipo as detalhe, '/conversas?cliente=' || d.conversation_id as link
      from public.ia_decisoes d
      join public.conversations c on c.id = d.conversation_id
     where p_agente = 'corretor' and d.situacao in ('aberta', 'consultando')
       and app.diario_com_quem(d.conversation_id) <> 'teste'
    union all
    select 'visita', v.criado_em, app.chamado_primeiro_nome(c.peer_nome), null,
           '/conversas?cliente=' || v.conversation_id
      from public.visita_pedidos v
      join public.conversations c on c.id = v.conversation_id
     where p_agente = 'corretor' and v.situacao = 'pendente'
       and app.diario_com_quem(v.conversation_id) <> 'teste'
    union all
    -- Funil: a mudança de etapa que ele sugeriu e ninguém decidiu.
    select 'etapa', s.criada_em, app.chamado_primeiro_nome(c.peer_nome), null,
           '/conversas?cliente=' || s.conversation_id
      from public.funil_sugestoes s
      join public.conversations c on c.id = s.conversation_id
     where p_agente = 'funil' and s.situacao = 'aberta'
       and app.diario_com_quem(s.conversation_id) <> 'teste'
    union all
    -- Avaliadora: a nota sugerida a partir de uma resposta do aviso (desde 04/12) e a
    -- lição do que deu certo, para alguém guardar ou descartar.
    select 'nota_resposta', max(n.criado_em), null, count(*)::text, '/ia?aba=caderno'
      from public.ia_notas_sugeridas n
     where p_agente = 'avaliadora' and n.situacao = 'sugerida' and n.origem <> 'acerto'
    having count(*) > 0
    union all
    select 'licao', max(n.criado_em), null, count(*)::text, '/ia?aba=caderno'
      from public.ia_notas_sugeridas n
     where p_agente = 'avaliadora' and n.situacao = 'sugerida' and n.origem = 'acerto'
    having count(*) > 0
    union all
    -- Avaliadora (09/12): a sugestão de ajuste da régua do Funil, para o dono aprovar.
    select 'regua', g.criada_em, null, g.para::text, '/agentes/temperatura'
      from public.funil_regua_sugestoes g
     where p_agente = 'avaliadora' and g.situacao = 'aberta'
    union all
    -- Oportunidades: as melhores de fato e as outras abertas, para decidir se vão atrás.
    select case when (app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean
                then 'melhores' else 'abertas' end,
           max(o.enfileirado_em), null, count(*)::text,
           case when (app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean
                then '/anuncios/oportunidades?aba=melhores' else '/anuncios/oportunidades' end
      from public.mercado_oportunidades o
     where p_agente = 'oportunidades' and o.situacao = 'aberta'
     group by 1, 5
    union all
    -- Prospecção: quem da base combina com um anúncio e ainda não foi chamado, e os
    -- terrenos grandes com construtoras para ligar e nenhuma ficha criada.
    select 'combina', max(k.criado_em), a.codigo, count(*)::text, '/anuncios/' || a.id
      from public.anuncio_publico_combina k
      join public.anuncios a on a.id = k.anuncio_id
     where p_agente = 'prospeccao' and k.situacao = 'aberta'
       and (select x.contato_em from app.publico_acerto(k.id) x) is null
     group by a.id, a.codigo
    union all
    select 'construtoras', r.feito_em, a.codigo, null, '/anuncios/' || a.id
      from public.terreno_roteiro r
      join public.anuncios a on a.id = r.anuncio_id
     where p_agente = 'prospeccao' and r.situacao = 'pronto' and app.terreno_grande(a.id)
       and not exists (select 1 from public.terreno_compradoras t
                        where t.anuncio_id = a.id and t.situacao = 'ficha')
  )
  select jsonb_build_object(
           'n', (select count(*) from itens),
           'itens', coalesce((select jsonb_agg(jsonb_build_object('tipo', i.tipo, 'nome', i.nome,
                                                                  'detalhe', i.detalhe, 'link', i.link)
                                               order by i.ordem)
                                from (select x.*, row_number() over (order by
                                               case x.tipo when 'melhores' then 0 when 'decisao' then 1
                                                           when 'visita' then 2 when 'regua' then 2 else 3 end,
                                               x.em desc nulls last) as ordem
                                        from itens x) i
                               where i.ordem <= 5), '[]'::jsonb))
$$;
revoke all on function app.agentes_painel_esperando(text) from public, anon, authenticated;

create or replace function public.agentes_painel()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_agora  timestamptz := clock_timestamp();
  v_semana timestamptz := clock_timestamp() - interval '7 days';
  v_hoje   timestamptz := date_trunc('day', clock_timestamp() at time zone 'America/Fortaleza')
                            at time zone 'America/Fortaleza';
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return null;
  end if;

  return (
    with t as (
      -- O diário dos últimos 7 dias, sem teste e sem treino.
      select x.* from app.diario_tudo(least(v_semana, v_hoje), 'infinity') x
       where x.com_quem is distinct from 'teste'
    ), c as (
      -- O que conta como trabalho: sem conversa, com cliente ou com parceiro.
      select * from t where t.com_quem is null or t.com_quem in ('cliente', 'parceiro')
    ), corretor_res as (
      -- O resultado das mensagens do Corretor aos clientes, na semana.
      select r ->> 'tipo' as tipo, count(distinct c.conversation_id) as n
        from c
        cross join lateral jsonb_array_elements(app.diario_resultados(c.diario_id)) r
       where c.agente = 'corretor' and c.diario_id is not null and c.com_quem = 'cliente'
         and c.comecou_em >= v_semana
       group by 1
    ), temperatura as (
      select f.temperatura, count(*) as n
        from public.funil_clientes f
       where app.diario_com_quem(f.conversation_id) = 'cliente'
       group by 1
    ), base as (
      select a.agente, a.ordem,
             (select count(*) from t f where f.agente = a.agente and f.situacao = 'fazendo') as agora,
             (select jsonb_build_object('tarefa', u.tarefa, 'situacao', u.situacao, 'em', u.terminou_em)
                from t u where u.agente = a.agente and u.terminou_em is not null
               order by u.terminou_em desc, u.id desc limit 1) as ultima,
             (select jsonb_build_object('feitas', count(*) filter (where h.situacao = 'feito'),
                                        'erros', count(*) filter (where h.situacao in ('erro', 'parou')))
                from c h where h.agente = a.agente and h.comecou_em >= v_hoje) as hoje,
             (select jsonb_build_object('feitas', count(*) filter (where s.situacao = 'feito'),
                                        'erros', count(*) filter (where s.situacao in ('erro', 'parou')))
                from c s where s.agente = a.agente and s.comecou_em >= v_semana) as semana,
             -- O último erro da semana: a tela diz "com problema" quando ele é o mais recente.
             (select max(coalesce(e.terminou_em, e.comecou_em)) from c e
               where e.agente = a.agente and e.situacao in ('erro', 'parou') and e.comecou_em >= v_semana) as ultimo_erro
        from (values ('corretor', 1), ('funil', 2), ('oportunidades', 3), ('prospeccao', 4),
                     ('avaliadora', 5), ('cientista', 6)) a (agente, ordem)
    )
    select jsonb_build_object(
             'gerado_em', v_agora,
             'agentes', jsonb_agg(jsonb_build_object(
               'agente', b.agente,
               'agora', b.agora,
               'ultima', b.ultima,
               'hoje', b.hoje,
               'semana', b.semana,
               'ultimo_erro', b.ultimo_erro,
               'entregas', case b.agente
                 when 'corretor' then jsonb_build_object(
                   'respostas', (select count(*) from c where c.agente = 'corretor' and c.situacao = 'feito'
                                    and c.com_quem = 'cliente' and c.comecou_em >= v_semana
                                    and c.tarefa in ('responder', 'retomar', 'responder_decisao')
                                    and app.diario_fala(c.motivo) = 'conversa'))
                 when 'funil' then jsonb_build_object(
                   'lidas', (select count(*) from c where c.agente = 'funil' and c.situacao = 'feito'
                                and c.comecou_em >= v_semana and c.tarefa = 'ler_conversa'),
                   'quentes', coalesce((select n from temperatura where temperatura = 'quente'), 0),
                   'mornos', coalesce((select n from temperatura where temperatura = 'morno'), 0),
                   'frios', coalesce((select n from temperatura where temperatura = 'frio'), 0),
                   'sugestoes', (select count(*) from c where c.agente = 'funil' and c.situacao = 'feito'
                                    and c.comecou_em >= v_semana and c.tarefa in ('sugerir_etapa', 'sugerir_passo')),
                   'resumos', (select count(*) from c where c.agente = 'funil' and c.situacao = 'feito'
                                  and c.comecou_em >= v_semana and c.tarefa = 'resumir_passagem'),
                   'origens', (select count(*) from c where c.agente = 'funil' and c.situacao = 'feito'
                                  and c.comecou_em >= v_semana and c.tarefa = 'descobrir_chegada'))
                 when 'oportunidades' then jsonb_build_object(
                   'olhadas', (select count(*) from c where c.agente = 'oportunidades' and c.situacao = 'feito'
                                  and c.comecou_em >= v_semana),
                   'abertas', (select count(*) from public.mercado_oportunidades o where o.situacao = 'aberta'),
                   'descartadas_ia', (select count(*) from public.mercado_oportunidades o
                                       where o.situacao = 'descartada_ia'))
                 when 'prospeccao' then jsonb_build_object(
                   'publicos', (select count(*) from public.anuncio_publico p where p.situacao = 'pronto'),
                   'combinam', (select count(*) from public.anuncio_publico_combina k where k.situacao = 'aberta'),
                   'roteiros', (select count(*) from public.terreno_roteiro r where r.situacao = 'pronto'),
                   'construtoras', (select count(distinct m.grupo) from public.compradoras m where m.ativa),
                   'conselhos', (select count(*) from c where c.agente = 'prospeccao' and c.situacao = 'feito'
                                    and c.comecou_em >= v_semana and c.tarefa = 'aconselhar_imovel'))
                 when 'avaliadora' then jsonb_build_object(
                   'atendimentos', (select count(*) from c where c.agente = 'avaliadora' and c.situacao = 'feito'
                                       and c.comecou_em >= v_semana and c.tarefa = 'avaliar_atendimento'),
                   'acertos_olhados', (select count(*) from c where c.agente = 'avaliadora' and c.situacao = 'feito'
                                          and c.comecou_em >= v_semana and c.tarefa = 'aprender_acerto'),
                   'notas', (select count(*) from c where c.agente = 'avaliadora' and c.situacao = 'feito'
                                and c.comecou_em >= v_semana and c.tarefa = 'sugerir_nota'),
                   -- 09/12: as temperaturas do Funil conferidas na semana.
                   'temperaturas', (select count(*) from public.funil_conferencias k
                                     where k.conferida_em >= v_semana))
                 when 'cientista' then jsonb_build_object(
                   'coletas', (select count(*) from c where c.agente = 'cientista' and c.tarefa = 'coletar'
                                  and c.situacao = 'feito' and c.comecou_em >= v_semana),
                   'novos', (select coalesce(sum((c.numeros ->> 'novos')::int), 0) from c
                              where c.agente = 'cientista' and c.tarefa = 'coletar' and c.comecou_em >= v_semana),
                   'estudos', (select count(*) from c where c.agente = 'cientista' and c.tarefa = 'estudar_imovel'
                                  and c.comecou_em >= v_semana))
               end,
               'acertos', case b.agente
                 when 'corretor' then jsonb_build_object(
                   'responderam', coalesce((select n from corretor_res where tipo = 'cliente_respondeu'), 0),
                   'pediram_visita', coalesce((select n from corretor_res where tipo = 'pediu_visita'), 0),
                   'visitas', coalesce((select n from corretor_res where tipo = 'visita_marcada'), 0),
                   'propostas', coalesce((select n from corretor_res where tipo = 'fez_proposta'), 0))
                 when 'funil' then jsonb_build_object(
                   -- Esquentou na semana: frio → morno/quente, morno → quente.
                   'esquentaram', (select count(distinct m.conversation_id) from public.funil_mudancas m
                                    where m.em >= v_semana
                                      and app.diario_com_quem(m.conversation_id) = 'cliente'
                                      and ((m.de = 'frio' and m.para in ('morno', 'quente'))
                                           or (m.de = 'morno' and m.para = 'quente'))),
                   -- 09/12: das temperaturas que a Avaliadora conferiu nos últimos 30 dias, as certas.
                   'temperatura_certa', (select count(*) from public.funil_conferencias k
                                          where k.conferida_em >= v_agora - interval '30 days'
                                            and k.resultado = 'acertou'),
                   'temperatura_conferida', (select count(*) from public.funil_conferencias k
                                              where k.conferida_em >= v_agora - interval '30 days'))
                 when 'oportunidades' then jsonb_build_object(
                   'vamos_atras', (select count(*) from public.mercado_oportunidades o where o.situacao = 'vamos_atras'),
                   'captados', (select count(*) from public.mercado_oportunidades o where o.situacao = 'captado'))
                 when 'prospeccao' then jsonb_build_object(
                   'responderam', (select count(*) from public.anuncio_publico_combina k
                                    cross join lateral app.publico_acerto(k.id) x
                                    where x.respondeu_em is not null),
                   'fichas', (select count(*) from public.terreno_compradoras t where t.situacao = 'ficha'))
                 when 'avaliadora' then jsonb_build_object(
                   'licoes', (select count(*) from public.ia_notas_sugeridas n
                               where n.origem = 'acerto' and n.situacao in ('sugerida', 'guardada')),
                   'guardadas', (select count(*) from public.ia_notas_sugeridas n
                                  where n.origem = 'acerto' and n.situacao = 'guardada'))
                 when 'cientista' then jsonb_build_object(
                   'vantagens', (select coalesce(sum((c.numeros ->> 'vantagens')::int), 0) from c
                                  where c.agente = 'cientista' and c.tarefa = 'estudar_imovel'
                                    and c.comecou_em >= v_semana))
               end,
               'esperando', case when b.agente = 'cientista'
                                 then jsonb_build_object('n', 0, 'itens', '[]'::jsonb)
                                 else app.agentes_painel_esperando(b.agente) end
             ) order by b.ordem))
      from base b
  );
end $$;
comment on function public.agentes_painel() is
  'A aba Agentes (Imova, 03/12/2026; tarefas de bastidor fora do Corretor desde 04/12; conferência da temperatura desde 09/12): por agente, o que faz agora, a última tarefa, quantas fez e quantas deram erro hoje e nos últimos 7 dias, o que entregou, o que deu certo e o que espera a equipe (até 5 itens, com o endereço). Só leitura; sem teste e treino. Admin e gestor; outro papel recebe nulo.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. A primeira conferência e o relógio
  -- -------------------------------------------------------------------
  perform app.avaliadora_temperatura_rodar();
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('avaliadora_temperatura', '15 10 * * *', $cron$select app.avaliadora_temperatura_rodar()$cron$);
  end if;
end
$imova$;
