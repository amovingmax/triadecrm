-- =====================================================================
-- O Funil, parte 1: guardar os sinais e calcular a temperatura (Imova, 30/11/2026)
-- =====================================================================
-- O dono aprovou a Etapa 1 do agente Funil em 30/11/2026. Esta parte é a base:
-- NADA MUDA NAS TELAS. `deals.temperature` (que 33 funções usam: quadro, Meu dia,
-- ordem das ligações, relatórios, tarefa de reengajar) continua com a regra de
-- sempre. O Funil calcula a dele ao lado, para as duas serem comparadas antes
-- de uma tomar o lugar da outra.
--
-- POR QUE PRECISA DE TABELA. A leitura do cliente (`leitura-do-cliente`) lê só as
-- mensagens novas, e `app.ia_gravar_ficha` troca `ficha_da_conversa.sinais`
-- inteiro: o que o cliente disse antes some. Em 30/11, de 57 sinais que valem
-- para a regra, 36 já não estavam na ficha. A saída de cada leitura fica em
-- `ai_runs.output`, mas só por 90 dias (a faxina do PRD §10.6). Aqui ficam só os
-- códigos dos sinais e da intenção: nenhum nome, telefone, texto ou trecho.
--
-- QUEM ESCREVE: só `app.funil_rodar()`, pelo pg_cron, a cada minuto. NENHUM
-- gatilho entra em `messages`, `conversations`, `ficha_da_conversa`, `ai_runs` ou
-- `deals`, e o worker não muda: se a rotina falhar, leitura e atendimento seguem
-- iguais, e ela retoma de onde parou. Nada aqui chama o modelo nem manda mensagem.
--
-- A REGRA (aprovada pelo dono; os pesos são um começo, sem venda no CRM para calibrar):
--   Quente na hora: pediu, confirmou ou marcou visita (ou reunião pelo Calendly),
--     pediu ou fez proposta, ou está pronto para fechar.
--   +2: quer comprar, alugar ou negociar · financiamento, entrada ou crédito
--     (uma vez só) · orçamento · prazo · pressa · quem decide · escreveu em 2 dias.
--   +1: preço · bairro · tipo e tamanho · 5 mensagens ou mais.
--   -1: achou caro · não gostou do local · "vou pensar" · está comparando.
--   -2: sumiu depois do preço.
--   Sinal fraco vale metade; cada um conta uma vez. Morno a partir de 3; quente, de 6.
--   Sem escrever: depois de 14 dias, quente vira morno e morno vira frio; depois
--     de 28, quente vira frio.
--   "Sem interesse" (ou pedir para parar) zera; o que vier depois volta a contar.
--   Fora do assunto fica frio. Proprietário fica fora. A marca da equipe
--     (`organizations.temperature_override`) vence.
-- O QUE A REGRA NÃO DIZIA, E COMO FICOU:
--   * pedido de visita ou de proposta só insinuado (sinal fraco): 3 pontos, a
--     metade dos 6 de quem é quente;
--   * "fechei com outro" (sinal forte) conta como sem interesse;
--   * quem volta depois de mais de 28 dias começa do zero: senão, um "oi"
--     desfaria o esfriamento;
--   * fora do assunto não esfria quem já é quente na hora: uma leitura vê só as
--     mensagens novas, e um recado à parte não desmarca a visita;
--   * quem falou em vender e depois quis comprar vale pela última intenção.
--
-- O HISTÓRICO: na primeira vez que o Funil vê uma conversa, ele refaz as mudanças
-- de temperatura pelos momentos em que elas aconteceram (`origem = 'historico'`).
-- A saída guardada usa rótulos (m1, m2...) no lugar do id da mensagem, então o
-- sinal antigo vale na hora da leitura; o da última leitura, na da mensagem.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: select cron.unschedule('funil_rodar'); drop das funções
-- `app.funil_*` e das tabelas `public.funil_mudancas`, `public.funil_clientes`,
-- `public.funil_sinais` e `public.funil_leituras`. Nada mais depende delas.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O Funil é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. As tabelas
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.funil_leituras (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  -- O id da chamada em `ai_runs`, sem chave estrangeira: a leitura continua
  -- contando mesmo que a chamada seja apagada. É ele que evita repetir.
  ai_run_id       bigint not null unique,
  lida_em         timestamptz not null,
  intencao        text check (intencao ~ '^[A-Z_]{1,40}$')
);
create index if not exists funil_leituras_conversa_idx on public.funil_leituras (conversation_id, lida_em);

create table if not exists public.funil_sinais (
  leitura_id      bigint not null references public.funil_leituras (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  tipo            text not null check (tipo ~ '^[a-z_]{1,40}$'),
  forte           boolean not null,
  -- A mensagem que prova o sinal, quando ainda dá para saber.
  message_id      uuid references public.messages (id) on delete set null,
  em              timestamptz not null,
  primary key (leitura_id, tipo)
);
create index if not exists funil_sinais_conversa_idx on public.funil_sinais (conversation_id);

create table if not exists public.funil_clientes (
  conversation_id uuid primary key references public.conversations (id) on delete cascade,
  temperatura     text not null check (temperatura in ('frio', 'morno', 'quente', 'fora')),
  pontos          numeric(5, 1) not null,
  motivos         text[] not null default '{}',
  desde           timestamptz not null,
  -- Quando a temperatura, os pontos ou os motivos mudaram pela última vez.
  atualizada_em   timestamptz not null default now()
);

create table if not exists public.funil_mudancas (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  de              text check (de in ('frio', 'morno', 'quente', 'fora')),
  para            text not null check (para in ('frio', 'morno', 'quente', 'fora')),
  pontos          numeric(5, 1) not null,
  motivos         text[] not null default '{}',
  em              timestamptz not null,
  origem          text not null default 'funil' check (origem in ('funil', 'historico')),
  constraint funil_mudancas_muda check (de is distinct from para)
);
create index if not exists funil_mudancas_conversa_idx on public.funil_mudancas (conversation_id, em);
create index if not exists funil_mudancas_em_idx on public.funil_mudancas (em desc);

comment on table public.funil_leituras is
  'Cada leitura da IA numa conversa de cliente (Imova, 30/11/2026): quando foi e qual a intenção. Só códigos. Escrita só por app.funil_rodar.';
comment on table public.funil_sinais is
  'Os sinais de cada leitura (Imova, 30/11/2026), que ficam guardados quando a leitura seguinte troca a ficha. Só códigos, sem trecho. Escrita só por app.funil_rodar.';
comment on table public.funil_clientes is
  'A temperatura que o Funil dá a cada conversa de cliente agora, com os pontos e os motivos (Imova, 30/11/2026). ''fora'' = proprietário ou conversa que não é mais de cliente. Ainda não muda deals.temperature.';
comment on table public.funil_mudancas is
  'Cada mudança de temperatura do Funil, com o motivo e a hora em que aconteceu (Imova, 30/11/2026). origem historico = refeita pelo que já estava no banco.';
  $ddl$;

  execute $ddl$
alter table public.funil_leituras enable row level security;
alter table public.funil_sinais   enable row level security;
alter table public.funil_clientes enable row level security;
alter table public.funil_mudancas enable row level security;
drop policy if exists funil_leituras_select on public.funil_leituras;
drop policy if exists funil_sinais_select   on public.funil_sinais;
drop policy if exists funil_clientes_select on public.funil_clientes;
drop policy if exists funil_mudancas_select on public.funil_mudancas;
create policy funil_leituras_select on public.funil_leituras for select to authenticated using ((select app.is_manager()));
create policy funil_sinais_select   on public.funil_sinais   for select to authenticated using ((select app.is_manager()));
create policy funil_clientes_select on public.funil_clientes for select to authenticated using ((select app.is_manager()));
create policy funil_mudancas_select on public.funil_mudancas for select to authenticated using ((select app.is_manager()));
revoke all on public.funil_leituras, public.funil_sinais, public.funil_clientes, public.funil_mudancas
  from anon, authenticated, service_role;
grant select on public.funil_leituras, public.funil_sinais, public.funil_clientes, public.funil_mudancas
  to authenticated, service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. Guardar as leituras
  -- -------------------------------------------------------------------
  execute $ddl$
-- Os 20 segundos de espera deixam a ficha ser gravada depois da chamada: é ela
-- que tem o id da mensagem de cada sinal, já conferido.
create or replace function app.funil_guardar_leituras(p_desde timestamptz default now() - interval '2 days')
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  with novas as (
    insert into public.funil_leituras (conversation_id, ai_run_id, lida_em, intencao)
    select a.conversation_id, a.id, a.created_at,
           case when a.output ->> 'intencao' ~ '^[A-Z_]{1,40}$' then a.output ->> 'intencao' end
      from public.ai_runs a
     where a.created_at >= p_desde
       and a.created_at < now() - interval '20 seconds'
       and a.prompt_version like 'leitura-do-cliente@%'
       and a.status = 'ok'
       and jsonb_typeof(a.output) = 'object'
       and a.conversation_id is not null
       and not exists (select 1 from public.funil_leituras l where l.ai_run_id = a.id)
       and app.diario_com_quem(a.conversation_id) = 'cliente'
    on conflict (ai_run_id) do nothing
    returning id, conversation_id, ai_run_id, lida_em
  ), itens as (
    select n.id, n.conversation_id, n.lida_em,
           s.item ->> 'tipo' as tipo,
           s.item ->> 'forca' = 'forte' as forte,
           case when f.ai_run_id is not null then app.uuid_seguro(s.item ->> 'message_id') end as message_id
      from novas n
      join public.ai_runs a on a.id = n.ai_run_id
      left join public.ficha_da_conversa f
        on f.conversation_id = n.conversation_id and f.ai_run_id = n.ai_run_id
     cross join lateral jsonb_array_elements(
             case when f.ai_run_id is not null and jsonb_typeof(f.sinais) = 'array' then f.sinais
                  when jsonb_typeof(a.output -> 'sinais') = 'array' then a.output -> 'sinais'
                  else '[]'::jsonb end) as s (item)
     where s.item ->> 'tipo' ~ '^[a-z_]{1,40}$'
       and s.item ->> 'forca' in ('fraco', 'forte')
  ), gravados as (
    insert into public.funil_sinais (leitura_id, conversation_id, tipo, forte, message_id, em)
    select distinct on (i.id, i.tipo)
           i.id, i.conversation_id, i.tipo, i.forte, m.id, coalesce(m.created_at, i.lida_em)
      from itens i
      left join public.messages m on m.id = i.message_id and m.conversation_id = i.conversation_id
     order by i.id, i.tipo, i.forte desc, m.created_at nulls last
    returning 1
  )
  -- `gravados` é executado mesmo sem ser lido: é um INSERT.
  select count(*) into v_n from novas;
  return v_n;
end $$;
comment on function app.funil_guardar_leituras(timestamptz) is
  'Guarda as leituras novas dos clientes e os sinais delas (Imova, 30/11/2026). Pode rodar de novo: cada chamada entra uma vez. Conversa que vira de cliente depois entra chamando com uma data mais antiga, enquanto a saída existir (90 dias).';
revoke all on function app.funil_guardar_leituras(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A regra
  -- -------------------------------------------------------------------
  execute $ddl$
-- O peso de cada sinal. Os da mesma família contam uma vez só.
create or replace function app.funil_pesos()
returns table (tipo text, familia text, peso numeric)
language sql
immutable
set search_path = ''
as $$
  values ('perguntou_financiamento', 'pagamento',             2::numeric),
         ('tem_entrada_ou_credito',  'pagamento',             2),
         ('informou_orcamento',      'orcamento',             2),
         ('informou_prazo',          'prazo',                 2),
         ('urgencia',                'pressa',                2),
         ('envolveu_decisor',        'quem_decide',           2),
         ('perguntou_preco',         'preco',                 1),
         ('informou_bairro',         'bairro',                1),
         ('informou_tipo_e_tamanho', 'tipo_e_tamanho',        1),
         ('objecao_preco',           'achou_caro',           -1),
         ('objecao_localizacao',     'nao_gostou_do_local',  -1),
         ('vou_pensar',              'vou_pensar',           -1),
         ('comparando_outros',       'comparando',           -1),
         ('sumiu_apos_preco',        'sumiu_depois_do_preco', -2)
$$;
revoke all on function app.funil_pesos() from public, anon, authenticated;

-- O que deixa o cliente quente na hora e está no CRM, com a hora em que
-- aconteceu. As visitas são achadas como em `app.ia_retomada_tem_visita`.
create or replace function app.funil_fatos(p_conversation_id uuid)
returns table (codigo text, em timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_fichas uuid[] := array(select app.ia_retomada_fichas(p_conversation_id));
begin
  return query
    select 'pediu_visita', v.criado_em from public.visita_pedidos v
     where v.conversation_id = p_conversation_id
    union all
    select 'fez_proposta', d.criado_em from public.ia_decisoes d
     where d.conversation_id = p_conversation_id and d.tipo = 'proposta'
    union all
    select 'marcou_visita', r.criada_em from public.reunioes r
     where (r.conversation_id = p_conversation_id or r.organization_id = any (v_fichas))
       and r.estado in ('a_confirmar', 'marcada', 'confirmada', 'realizada')
    union all
    select 'marcou_visita', t.created_at from public.tasks t
     where t.organization_id = any (v_fichas)
       and t.kind = 'visit'::app.task_kind and t.status <> 'cancelled'::app.task_status
    union all
    select 'marcou_visita', a.recebido_em from public.calendly_agendamentos a
     where a.organization_id = any (v_fichas) and a.situacao = 'agendado';
end $$;
revoke all on function app.funil_fatos(uuid) from public, anon, authenticated;

-- A temperatura da conversa no momento `p_agora`, só com o que já existia nele.
-- Sem linha: não é de cliente, ou o cliente ainda não escreveu.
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

  v_t := case when v_direto is not null or v_p >= 6 then 'quente' when v_p >= 3 then 'morno' else 'frio' end;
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
  'A regra do Funil aprovada em 30/11/2026 (Imova): a temperatura da conversa em p_agora, os pontos e os motivos, do mais importante ao menos. Sem linha se não for conversa de cliente ou se ele ainda não escreveu.';
revoke all on function app.funil_calcular(uuid, timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A conta e o histórico das mudanças
  -- -------------------------------------------------------------------
  execute $ddl$
-- Guarda o resultado em `p_em` e, se a temperatura mudou, a mudança.
create or replace function app.funil_anotar(p_conversation_id uuid, p_em timestamptz, p_origem text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antes public.funil_clientes%rowtype;
  v_tem   boolean;
  c       record;
begin
  -- Sem trava na linha: quem chama é só `app.funil_rodar`, uma rodada de cada vez.
  select * into v_antes from public.funil_clientes f where f.conversation_id = p_conversation_id;
  v_tem := found;
  select * into c from app.funil_calcular(p_conversation_id, p_em);
  if not found then
    if not v_tem or v_antes.temperatura = 'fora' then
      return false;
    end if;
    -- Estava no Funil e não é mais de cliente (virou da equipe, parceiro ou teste).
    select 'fora'::text as temperatura, 0::numeric as pontos, array['nao_e_cliente'] as motivos into c;
  end if;

  insert into public.funil_clientes as f (conversation_id, temperatura, pontos, motivos, desde, atualizada_em)
  values (p_conversation_id, c.temperatura, c.pontos, c.motivos, p_em, now())
  on conflict (conversation_id) do update
    set temperatura = excluded.temperatura, pontos = excluded.pontos, motivos = excluded.motivos,
        desde = case when f.temperatura = excluded.temperatura then f.desde else excluded.desde end,
        atualizada_em = excluded.atualizada_em
    where (f.temperatura, f.pontos, f.motivos) is distinct from
          (excluded.temperatura, excluded.pontos, excluded.motivos);

  if v_tem and v_antes.temperatura = c.temperatura then
    return false;
  end if;
  insert into public.funil_mudancas (conversation_id, de, para, pontos, motivos, em, origem)
  values (p_conversation_id, case when v_tem then v_antes.temperatura end,
          c.temperatura, c.pontos, c.motivos, p_em, p_origem);
  return true;
end $$;
revoke all on function app.funil_anotar(uuid, timestamptz, text) from public, anon, authenticated;

-- A conversa que o Funil vê pela primeira vez: refaz as mudanças nos momentos
-- em que algo podia mudar (mensagem, leitura, fato, 14 e 28 dias sem escrever).
create or replace function app.funil_refazer(p_conversation_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int := 0;
  e   timestamptz;
begin
  for e in
    select distinct x.em
      from (select m.created_at + d.espera as em
              from public.messages m
             cross join (values (interval '0'),
                                (interval '14 days 1 second'),
                                (interval '28 days 1 second')) d (espera)
             where m.conversation_id = p_conversation_id
               and m.direction = 'in'::app.msg_direction
               and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
            union all
            select l.lida_em from public.funil_leituras l where l.conversation_id = p_conversation_id
            union all
            select f.em from app.funil_fatos(p_conversation_id) f) x
     where x.em < now()
     order by x.em
  loop
    if app.funil_anotar(p_conversation_id, e, 'historico') then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function app.funil_refazer(uuid) from public, anon, authenticated;

create or replace function app.funil_rodar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_leituras int := 0;
  v_mudancas int := 0;
  v_erros    int := 0;
  r          record;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    return jsonb_build_object('ligado', false);
  end if;
  -- Uma rodada de cada vez: a que chegar no meio de outra sai sem fazer nada.
  if not pg_try_advisory_xact_lock(hashtextextended('app.funil_rodar', 0)) then
    return jsonb_build_object('ocupado', true);
  end if;
  begin
    v_leituras := app.funil_guardar_leituras();
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_guardar_leituras: % (%)', sqlerrm, sqlstate;
  end;

  for r in
    select c.id, f.conversation_id is null as nova
      from public.conversations c
      left join public.funil_clientes f on f.conversation_id = c.id
     where (c.last_inbound_at > now() - interval '35 days' and (f.conversation_id is not null or app.diario_com_quem(c.id) = 'cliente'))
        or f.temperatura in ('morno', 'quente')
        or (f.conversation_id is not null
            and exists (select 1 from public.organizations o
                         where o.id = c.organization_id and o.temperature_override is not null))
        or (f.conversation_id is null and exists (select 1 from public.funil_leituras l where l.conversation_id = c.id))
     order by c.last_inbound_at desc nulls last
     limit 1000
  loop
    -- Uma conversa com problema não segura as outras.
    begin
      if r.nova then
        v_mudancas := v_mudancas + app.funil_refazer(r.id);
      end if;
      if app.funil_anotar(r.id, now(), 'funil') then
        v_mudancas := v_mudancas + 1;
      end if;
    exception when others then
      v_erros := v_erros + 1;
      raise warning 'funil_rodar (%): % (%)', r.id, sqlerrm, sqlstate;
    end;
  end loop;
  return jsonb_build_object('leituras', v_leituras, 'mudancas', v_mudancas, 'erros', v_erros);
end $$;
comment on function app.funil_rodar() is
  'O relógio do Funil (Imova, 30/11/2026, pg_cron a cada minuto): guarda as leituras novas e refaz a temperatura das conversas de clientes com mensagem nos últimos 35 dias, ainda mornas ou quentes, ou marcadas pela equipe. Não muda deals, não manda mensagem e não chama a IA.';
revoke all on function app.funil_rodar() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O que já está no banco, e o relógio
  -- -------------------------------------------------------------------
  execute 'select app.funil_guardar_leituras(''-infinity'')';
  execute 'select app.funil_rodar()';

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('funil_rodar', '* * * * *', $cron$select app.funil_rodar()$cron$);
  end if;
end
$imova$;
