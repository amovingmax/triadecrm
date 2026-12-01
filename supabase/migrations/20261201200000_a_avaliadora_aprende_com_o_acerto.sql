-- =====================================================================
-- A Avaliadora devolve ao Corretor o que deu certo (Imova, 01/12/2026)
-- =====================================================================
-- Proposta aprovada pelo dono em 01/12 ("Aprovo, pode começar"). O Funil
-- guarda quando um cliente esquenta (`funil_mudancas`, 20261130180000), mas
-- ninguém olhava o que levou a isso. Agora a Avaliadora olha:
--
--   1. Uma vez por dia (6h30 em Natal), `app.ia_acertos_enfileirar` pega os
--      clientes que o Funil esquentou (frio → morno ou quente, morno →
--      quente) há pelo menos 12 horas, para já se ver como o cliente reagiu.
--   2. Filtro de graça, aqui no banco: sem uma mensagem nossa (da IA ou de
--      uma pessoa da Imova, com conteúdo, não só "Boa tarde!") nas 48 horas
--      antes, o cliente esquentou sozinho. Fica anotado e não vai à IA.
--   3. Os outros vão à fila `ai_jobs` (`aprender_acerto`). O worker lê
--      `public.ia_acerto_entrada` (a conversa em volta, o caderno e as lições
--      que já esperam alguém), pergunta à IA "a nossa mensagem ajudou?" e
--      devolve por `public.ia_acerto_gravar`.
--   4. Só um "sim", que a IA ainda não faz e que não vai contra regra
--      nenhuma, vira lição SUGERIDA em `ia_notas_sugeridas` (origem
--      'acerto'), no mesmo lugar das respostas dos avisos ("Sugeridas pela
--      IA", na aba Caderno de IA que atende). A mesma lição de outro cliente
--      soma ao cartão que já existe (`conversas`).
--   5. Só entra no caderno o que alguém da gestão guardar, numa nota própria
--      ("O QUE JÁ DEU CERTO COM OS CLIENTES", papel 'licoes'). Daí em diante
--      o Corretor lê essa nota como lê as outras. Nada mais muda nele.
--
-- Não aprende com erro (esfriar não é olhado), não fala com cliente, não
-- mexe no Funil nem em `funil_mudancas`, e não é gatilho: o Funil continua
-- sem gatilho em tabela nenhuma (pgTAP 214 e 217). Cada avaliação entra no
-- diário (`avaliadora/aprender_acerto`), inclusive as do filtro de graça
-- (origem 'banco').
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: `select cron.unschedule('ia_acertos_enfileirar')`; voltar o
-- worker (sem ele, ninguém avalia); reaplicar `app.ia_nota_alvo`,
-- `public.ia_notas_sugeridas_abertas` e `public.ia_nota_guardar` de
-- 20261127190000 e `app.diario_tarefa` de 20261130233000; drop das funções
-- `app.ia_acerto_*`, `app.ia_acertos_enfileirar`, `app.ia_licao_item`,
-- `public.ia_acerto_entrada` e `public.ia_acerto_gravar`; apagar as linhas
-- de origem 'acerto' de `ia_notas_sugeridas`, as colunas novas dela e a
-- tabela `public.ia_acertos`. A nota de lições do caderno, se alguém
-- guardou alguma, fica (é texto aprovado); para tirar, desligar pela tela.
-- As restrições de origem e papel do caderno e de origem do diário podem
-- ficar com os valores novos.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A Avaliadora que aprende com o acerto é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O caderno e o diário: os valores novos
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_caderno drop constraint if exists ia_caderno_origem_check;
alter table public.ia_caderno add constraint ia_caderno_origem_check
  check (origem in ('treino', 'correcao', 'tela', 'resposta', 'acerto'));
alter table public.ia_caderno drop constraint if exists ia_caderno_papel_check;
alter table public.ia_caderno add constraint ia_caderno_papel_check
  check (papel is null or papel in ('ficha', 'geral', 'licoes'));
comment on column public.ia_caderno.papel is
  'ficha: a ficha de um ou mais imóveis (anuncio_ids). geral: a nota dos fatos que valem para todos os imóveis, onde entra a resposta guardada com "vale para todos" (27/11/2026). licoes: a nota do jeito de conversar que deu certo, onde entra a lição de um acerto guardada pela gestão (01/12/2026).';

alter table public.agentes_diario drop constraint if exists agentes_diario_origem_check;
alter table public.agentes_diario add constraint agentes_diario_origem_check
  check (origem in ('worker', 'historico', 'banco'));
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. Os acertos: cada vez que um cliente esquentou, olhado uma vez
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.ia_acertos (
  id                uuid primary key default gen_random_uuid(),
  mudanca_id        bigint not null unique references public.funil_mudancas (id) on delete cascade,
  conversation_id   uuid not null references public.conversations (id) on delete cascade,
  de                text not null check (de in ('frio', 'morno')),
  para              text not null check (para in ('morno', 'quente')),
  esquentou_em      timestamptz not null,
  -- na_fila: esperando a IA. sem_resposta_nossa: o filtro de graça. Depois da
  -- IA: nao_ajudou, incerto, ja_faz (a IA já faz isso), contraria (iria contra
  -- uma regra), segurada (a lição tinha o que o caderno recusa), sugerida,
  -- somada (a mesma lição de um cartão que já existe), erro.
  situacao          text not null default 'na_fila'
                      check (situacao in ('na_fila', 'sem_resposta_nossa', 'nao_ajudou', 'incerto',
                                          'ja_faz', 'contraria', 'segurada', 'sugerida', 'somada', 'erro')),
  tentativas        smallint not null default 0 check (tentativas between 0 and 9),
  enfileirado_em    timestamptz,
  -- A mensagem nossa que ajudou e a reação do cliente, quando a IA disse "sim".
  dito_message_id   uuid references public.messages (id) on delete set null,
  reacao_message_id uuid references public.messages (id) on delete set null,
  quem              text check (quem in ('ia', 'equipe')),
  porque            text check (char_length(porque) <= 300),
  licao             text check (char_length(licao) <= 300),
  nota_id           uuid references public.ia_notas_sugeridas (id) on delete set null,
  ai_run_id         bigint,
  prompt_version    text check (char_length(prompt_version) <= 80),
  criado_em         timestamptz not null default now(),
  avaliado_em       timestamptz
);
create index if not exists ia_acertos_na_fila_idx on public.ia_acertos (enfileirado_em) where situacao = 'na_fila';
create index if not exists ia_acertos_conversa_idx on public.ia_acertos (conversation_id);

comment on table public.ia_acertos is
  'A Avaliadora olha cada vez que o Funil esquentou um cliente (Imova, 01/12/2026): a nossa mensagem ajudou? Se sim, e a IA ainda não faz aquilo, a lição fica sugerida em ia_notas_sugeridas (origem acerto). Gravado só por app.ia_acertos_enfileirar e public.ia_acerto_gravar.';

alter table public.ia_acertos enable row level security;
drop policy if exists ia_acertos_select on public.ia_acertos;
create policy ia_acertos_select on public.ia_acertos
  for select to authenticated using ((select app.is_manager()));
revoke all on public.ia_acertos from anon, authenticated, service_role;
grant select on public.ia_acertos to authenticated, service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. As notas sugeridas ganham a origem 'acerto'
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_notas_sugeridas alter column decisao_id drop not null;
alter table public.ia_notas_sugeridas add column if not exists origem text not null default 'resposta';
alter table public.ia_notas_sugeridas drop constraint if exists ia_notas_sugeridas_origem_check;
alter table public.ia_notas_sugeridas add constraint ia_notas_sugeridas_origem_check
  check (origem in ('resposta', 'acerto'));
alter table public.ia_notas_sugeridas add column if not exists acerto_id uuid unique
  references public.ia_acertos (id) on delete cascade;
-- Quem disse a mensagem que ajudou: "IA" ou o primeiro nome da pessoa.
alter table public.ia_notas_sugeridas add column if not exists quem_disse text
  check (char_length(quem_disse) between 1 and 60);
alter table public.ia_notas_sugeridas add column if not exists dito_em timestamptz;
-- As conversas (clientes diferentes) em que a mesma lição deu certo.
alter table public.ia_notas_sugeridas add column if not exists conversas uuid[] not null default '{}';
alter table public.ia_notas_sugeridas drop constraint if exists ia_notas_sugeridas_de_onde;
alter table public.ia_notas_sugeridas add constraint ia_notas_sugeridas_de_onde check (
  (origem = 'resposta' and decisao_id is not null and acerto_id is null)
  or (origem = 'acerto' and acerto_id is not null and decisao_id is null
      and escopo_sugerido = 'geral' and texto_geral is not null and texto_imovel is null));
comment on column public.ia_notas_sugeridas.origem is
  'resposta: a resposta de um admin no aviso de decisão (27/11/2026). acerto: a lição de uma mensagem nossa que esquentou um cliente (Avaliadora, 01/12/2026); pergunta = o que foi dito, resposta = como o cliente reagiu.';
comment on table public.ia_notas_sugeridas is
  'O que a IA sugere guardar no caderno (Imova): a resposta que um admin deu no aviso de decisão (27/11/2026) ou a lição de um acerto com um cliente (01/12/2026). Só entra no caderno com o clique de um gestor (public.ia_nota_guardar). Gravado só pelas funções.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. As peças: o texto, quem disse, a fala nossa e o item da lição
  -- -------------------------------------------------------------------
  execute $ddl$
-- O texto de uma mensagem sem a assinatura do começo ("*Rafael:*", "*Imova:*");
-- sem texto, a transcrição; sem nada, o tipo ("[image]").
create or replace function app.ia_acerto_texto(p_body text, p_transcript text, p_tipo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
           nullif(btrim(regexp_replace(coalesce(p_body, ''), '^\s*\*[^*\n]{1,40}:\*\s*', '')), ''),
           nullif(btrim(coalesce(p_transcript, '')), ''),
           '[' || coalesce(nullif(btrim(p_tipo), ''), 'mensagem') || ']')
$$;
revoke all on function app.ia_acerto_texto(text, text, text) from public, anon, authenticated;

-- O primeiro nome de quem da Imova mandou a mensagem: pelo perfil; sem ele,
-- pela assinatura; sem nada, "Equipe".
create or replace function app.ia_acerto_quem(p_body text, p_sent_by uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(coalesce(
           (select nullif(split_part(btrim(t.full_name), ' ', 1), '')
              from public.team_directory t where t.id = p_sent_by),
           nullif(btrim((regexp_match(coalesce(p_body, ''), '^\s*\*([^*\n]{1,40}):\*'))[1]), ''),
           'Equipe'), 60)
$$;
revoke all on function app.ia_acerto_quem(text, uuid) from public, anon, authenticated;

-- O filtro de graça: houve uma mensagem nossa com conteúdo (20 letras ou
-- mais, sem a assinatura) nas 48 horas antes de o cliente esquentar?
create or replace function app.ia_acerto_fala_nossa(p_conversation_id uuid, p_ate timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.messages m
     where m.conversation_id = p_conversation_id
       and m.direction = 'out'::app.msg_direction
       and m.author_kind in ('bot_ai', 'human')
       and m.apagada_em is null
       and m.created_at <= p_ate
       and m.created_at > p_ate - interval '48 hours'
       and char_length(regexp_replace(app.ia_acerto_texto(m.body, null, ''), '[^[:alpha:]]', '', 'g')) >= 20)
$$;
revoke all on function app.ia_acerto_fala_nossa(uuid, timestamptz) from public, anon, authenticated;

-- "(c) Quando ... (acerto, 19/11)."
create or replace function app.ia_licao_item(p_letra text, p_texto text, p_quando timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce('(' || p_letra || ') ', '')
         || regexp_replace(app.ia_nota_limpa(p_texto), '[.;!]+$', '')
         || ' (acerto, ' || to_char(coalesce(p_quando, now()) at time zone 'America/Fortaleza', 'DD/MM') || ').'
$$;
revoke all on function app.ia_licao_item(text, text, timestamptz) from public, anon, authenticated;

-- A nota onde a resposta (ou a lição) entraria: a ficha do imóvel, a nota
-- geral ou a nota das lições (a mais nova, que é a continuação quando houver).
create or replace function app.ia_nota_alvo(p_escopo text, p_anuncio uuid) returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
    from public.ia_caderno c
   where c.ativo
     and ((p_escopo = 'imovel' and c.papel = 'ficha' and p_anuncio is not null
           and p_anuncio = any (coalesce(c.anuncio_ids, '{}'::uuid[])))
          or (p_escopo = 'geral' and c.papel = 'geral')
          or (p_escopo = 'licoes' and c.papel = 'licoes'))
   order by c.id desc
   limit 1
$$;
revoke all on function app.ia_nota_alvo(text, uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O relógio: quem esquentou vira trabalho da Avaliadora
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_acertos_enfileirar(p_agora timestamptz default now())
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
  v_hora  timestamptz;
begin
  -- 1. O que ficou na fila (o freio do orçamento, uma queda): mais uma
  -- tentativa por dia, até três. Depois disso, erro.
  update public.ia_acertos a
     set situacao = 'erro', avaliado_em = p_agora,
         porque = 'A IA não respondeu depois de três tentativas.'
   where a.situacao = 'na_fila' and a.tentativas >= 3
     and a.enfileirado_em < p_agora - interval '20 hours';
  for r in
    select a.id, a.conversation_id, a.tentativas
      from public.ia_acertos a
     where a.situacao = 'na_fila' and a.tentativas < 3
       and a.enfileirado_em < p_agora - interval '20 hours'
     order by a.criado_em
     limit 20
  loop
    v_chave := 'aprender_acerto:' || r.id || ':' || (r.tentativas + 1);
    perform app.esteira_enfileirar(
      'ai_jobs',
      jsonb_build_object('purpose', 'aprender_acerto', 'chave', v_chave,
                         'acerto_id', r.id, 'conversation_id', r.conversation_id),
      v_chave);
    update public.ia_acertos set tentativas = tentativas + 1, enfileirado_em = p_agora where id = r.id;
    v_n := v_n + 1;
  end loop;

  -- 2. Os novos: só quem esquentou, há pelo menos 12 horas e no máximo 35 dias.
  for r in
    select fm.id, fm.conversation_id, fm.de, fm.para, fm.em
      from public.funil_mudancas fm
     where ((fm.de = 'frio' and fm.para in ('morno', 'quente')) or (fm.de = 'morno' and fm.para = 'quente'))
       and fm.em <= p_agora - interval '12 hours'
       and fm.em > p_agora - interval '35 days'
       and not exists (select 1 from public.ia_acertos a where a.mudanca_id = fm.id)
     order by fm.em, fm.id
     limit 20
  loop
    if app.ia_acerto_fala_nossa(r.conversation_id, r.em) then
      insert into public.ia_acertos (mudanca_id, conversation_id, de, para, esquentou_em,
                                     situacao, tentativas, enfileirado_em)
      values (r.id, r.conversation_id, r.de, r.para, r.em, 'na_fila', 1, p_agora)
      returning id into v_id;
      v_chave := 'aprender_acerto:' || v_id || ':1';
      perform app.esteira_enfileirar(
        'ai_jobs',
        jsonb_build_object('purpose', 'aprender_acerto', 'chave', v_chave,
                           'acerto_id', v_id, 'conversation_id', r.conversation_id),
        v_chave);
      v_n := v_n + 1;
    else
      insert into public.ia_acertos (mudanca_id, conversation_id, de, para, esquentou_em,
                                     situacao, avaliado_em, porque)
      values (r.id, r.conversation_id, r.de, r.para, r.em, 'sem_resposta_nossa', p_agora,
              'O cliente esquentou sem uma mensagem nossa nas 48 horas antes.')
      returning id into v_id;
      v_hora := clock_timestamp();
      insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                         conversation_id, chave, motivo, origem)
      values ('avaliadora', 'aprender_acerto', 'feito', v_hora, v_hora,
              r.conversation_id, 'aprender_acerto:' || v_id, 'sem_resposta_nossa', 'banco');
    end if;
  end loop;
  return v_n;
end $$;
comment on function app.ia_acertos_enfileirar(timestamptz) is
  'O relógio da Avaliadora (Imova, 01/12/2026): cada cliente que o Funil esquentou há pelo menos 12 horas vira um acerto a olhar. Sem mensagem nossa nas 48 horas antes, fica anotado e não vai à IA; os outros vão à fila ai_jobs (aprender_acerto). Devolve quantos foram à fila.';
revoke all on function app.ia_acertos_enfileirar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. A porta do worker: o que a Avaliadora lê e por onde devolve
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_acerto_entrada(p_acerto_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a         public.ia_acertos%rowtype;
  c         public.conversations%rowtype;
  v_motivos jsonb;
  v_msgs    jsonb;
  v_caderno jsonb;
  v_abertas jsonb;
begin
  select * into a from public.ia_acertos where id = p_acerto_id;
  if not found then
    return jsonb_build_object('existe', false);
  end if;
  select * into c from public.conversations where id = a.conversation_id;

  select coalesce(jsonb_agg(m.texto order by m.ordem), '[]'::jsonb) into v_motivos
    from public.funil_mudancas fm
    cross join lateral unnest(fm.motivos) as x (codigo)
    join app.funil_aviso_motivos() m on m.codigo = x.codigo
   where fm.id = a.mudanca_id;

  -- 12 mensagens até o cliente esquentar e até 6 nas 12 horas seguintes.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'de', t.de,
           'nome', t.nome,
           'quando', to_char(t.created_at at time zone 'America/Fortaleza', 'DD/MM HH24:MI'),
           'depois', t.created_at > a.esquentou_em,
           'texto', t.texto) order by t.created_at, t.id), '[]'::jsonb)
    into v_msgs
    from (
      select * from (
        select m.id, m.created_at,
               case when m.direction = 'in'::app.msg_direction then 'cliente'
                    when m.author_kind = 'bot_ai' then 'ia'
                    when m.author_kind = 'human' then 'equipe'
                    else 'automatica' end as de,
               case when m.direction = 'out'::app.msg_direction and m.author_kind = 'human'
                    then app.ia_acerto_quem(m.body, m.sent_by) end as nome,
               left(app.ia_acerto_texto(m.body, m.transcript, m.type::text), 600) as texto
          from public.messages m
         where m.conversation_id = a.conversation_id
           and m.apagada_em is null
           and m.reage_a is null
           and m.created_at <= a.esquentou_em
         order by m.created_at desc, m.id desc
         limit 12) antes
      union all
      select * from (
        select m.id, m.created_at,
               case when m.direction = 'in'::app.msg_direction then 'cliente'
                    when m.author_kind = 'bot_ai' then 'ia'
                    when m.author_kind = 'human' then 'equipe'
                    else 'automatica' end,
               case when m.direction = 'out'::app.msg_direction and m.author_kind = 'human'
                    then app.ia_acerto_quem(m.body, m.sent_by) end,
               left(app.ia_acerto_texto(m.body, m.transcript, m.type::text), 600)
          from public.messages m
         where m.conversation_id = a.conversation_id
           and m.apagada_em is null
           and m.reage_a is null
           and m.created_at > a.esquentou_em
           and m.created_at <= a.esquentou_em + interval '12 hours'
         order by m.created_at, m.id
         limit 6) depois
    ) t;

  -- O caderno sem as fichas dos imóveis: a lição é do jeito de conversar, não
  -- fato de imóvel, e as fichas são a maior parte do texto (e do custo).
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'texto', k.texto) order by k.id), '[]'::jsonb)
    into v_caderno
    from public.ia_caderno k
   where k.ativo
     and k.papel is distinct from 'ficha'
     and k.texto !~ '^FICHA [0-9]';

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'texto', s.texto_geral) order by s.criado_em), '[]'::jsonb)
    into v_abertas
    from public.ia_notas_sugeridas s
   where s.origem = 'acerto' and s.situacao = 'sugerida'
     and s.criado_em > now() - interval '30 days';

  return jsonb_build_object(
    'existe', true,
    'situacao', a.situacao,
    'conversation_id', a.conversation_id,
    'organization_id', c.organization_id,
    'contact_id', c.contact_id,
    'nome', c.peer_nome,
    'de', a.de,
    'para', a.para,
    'quando', to_char(a.esquentou_em at time zone 'America/Fortaleza', 'DD/MM HH24:MI'),
    'motivos', v_motivos,
    'mensagens', v_msgs,
    'caderno', v_caderno,
    'abertas', v_abertas);
end $$;
comment on function public.ia_acerto_entrada(uuid) is
  'Porta do worker de IA (Imova, 01/12/2026): o que a Avaliadora lê para dizer se a nossa mensagem esquentou o cliente — o motivo do Funil, as 12 mensagens até ele esquentar e até 6 nas 12 horas seguintes, o caderno ativo sem as fichas dos imóveis e as lições que já esperam a gestão.';
revoke all on function public.ia_acerto_entrada(uuid) from public, anon, authenticated;
grant execute on function public.ia_acerto_entrada(uuid) to service_role;

create or replace function public.ia_acerto_gravar(
  p_acerto_id uuid, p_ajudou text, p_porque text default null,
  p_dito uuid default null, p_reacao uuid default null,
  p_ja_faz boolean default false, p_contraria boolean default false,
  p_licao text default null, p_igual_a uuid default null,
  p_ai_run_id bigint default null, p_prompt_version text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a          public.ia_acertos%rowtype;
  v_dito     public.messages%rowtype;
  v_reacao   public.messages%rowtype;
  v_licao    text := nullif(app.ia_nota_limpa(p_licao), '');
  v_situacao text;
  v_quem     text;
  v_nota     uuid;
begin
  select * into a from public.ia_acertos where id = p_acerto_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if a.situacao <> 'na_fila' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_avaliado', 'situacao', a.situacao);
  end if;
  if p_ajudou is null or p_ajudou not in ('sim', 'nao', 'incerto', 'erro') then
    return jsonb_build_object('ok', false, 'motivo', 'ajudou_invalido');
  end if;

  -- A prova vem do banco, não da IA: a mensagem nossa é desta conversa, da IA
  -- ou de uma pessoa, e veio até o cliente esquentar; a reação é do cliente,
  -- desta conversa, e veio depois dela.
  if p_dito is not null then
    select m.* into v_dito
      from public.messages m
     where m.id = p_dito and m.conversation_id = a.conversation_id
       and m.direction = 'out'::app.msg_direction and m.author_kind in ('bot_ai', 'human')
       and m.apagada_em is null and m.created_at <= a.esquentou_em;
  end if;
  if p_reacao is not null and v_dito.id is not null then
    select m.* into v_reacao
      from public.messages m
     where m.id = p_reacao and m.conversation_id = a.conversation_id
       and m.direction = 'in'::app.msg_direction
       and m.apagada_em is null and m.created_at > v_dito.created_at;
  end if;

  v_situacao := case
    when p_ajudou = 'erro' then 'erro'
    when p_ajudou = 'nao' then 'nao_ajudou'
    when p_ajudou = 'incerto' then 'incerto'
    when v_dito.id is null or v_reacao.id is null then 'incerto'
    when coalesce(p_contraria, false) then 'contraria'
    -- A mesma lição de um cartão que espera a gestão soma a ele, mesmo que a IA ache que
    -- "já faz" (a lição que espera ainda não vale no caderno).
    when p_igual_a is not null and exists (
           select 1 from public.ia_notas_sugeridas s
            where s.id = p_igual_a and s.origem = 'acerto' and s.situacao = 'sugerida') then 'somada'
    when coalesce(p_ja_faz, false) then 'ja_faz'
    when v_licao is null or app.ia_nota_problema(v_licao) is not null then 'segurada'
    else 'sugerida' end;

  if v_dito.id is not null then
    v_quem := case when v_dito.author_kind = 'bot_ai' then 'ia' else 'equipe' end;
  end if;

  if v_situacao = 'somada' then
    update public.ia_notas_sugeridas s
       set conversas = case when a.conversation_id = any (s.conversas) then s.conversas
                            else s.conversas || a.conversation_id end
     where s.id = p_igual_a
    returning s.id into v_nota;
  elsif v_situacao = 'sugerida' then
    insert into public.ia_notas_sugeridas
      (origem, acerto_id, conversation_id, pergunta, resposta, texto_geral, escopo_sugerido,
       quem_disse, dito_em, conversas, ai_run_id, prompt_version)
    values
      ('acerto', a.id, a.conversation_id,
       left(app.ia_acerto_texto(v_dito.body, v_dito.transcript, v_dito.type::text), 300),
       left(app.ia_acerto_texto(v_reacao.body, v_reacao.transcript, v_reacao.type::text), 600),
       v_licao, 'geral',
       case when v_quem = 'ia' then 'IA' else app.ia_acerto_quem(v_dito.body, v_dito.sent_by) end,
       v_dito.created_at, array[a.conversation_id], p_ai_run_id, left(p_prompt_version, 80))
    returning id into v_nota;
  end if;

  update public.ia_acertos
     set situacao = v_situacao,
         avaliado_em = now(),
         dito_message_id = v_dito.id,
         reacao_message_id = v_reacao.id,
         quem = v_quem,
         porque = left(nullif(btrim(coalesce(p_porque, '')), ''), 300),
         licao = left(v_licao, 300),
         nota_id = v_nota,
         ai_run_id = p_ai_run_id,
         prompt_version = left(p_prompt_version, 80)
   where id = a.id;
  return jsonb_build_object('ok', true, 'situacao', v_situacao, 'nota_id', v_nota);
end $$;
comment on function public.ia_acerto_gravar(uuid, text, text, uuid, uuid, boolean, boolean, text, uuid, bigint, text) is
  'Porta do worker de IA (Imova, 01/12/2026): o que a Avaliadora disse de um acerto. Só "sim", com a mensagem nossa e a reação do cliente conferidas aqui, que a IA ainda não faz, que não vai contra regra e que passa na trava do caderno, vira lição sugerida (ou soma à mesma lição de outro cliente). Uma vez por acerto.';
revoke all on function public.ia_acerto_gravar(uuid, text, text, uuid, uuid, boolean, boolean, text, uuid, bigint, text)
  from public, anon, authenticated;
grant execute on function public.ia_acerto_gravar(uuid, text, text, uuid, uuid, boolean, boolean, text, uuid, bigint, text)
  to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. A tela: as sugeridas mostram a lição, e Guardar a põe no caderno
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_notas_sugeridas_abertas()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', s.id,
             'origem', s.origem,
             'decisao_id', s.decisao_id,
             'conversation_id', s.conversation_id,
             'organization_id', coalesce(d.organization_id, cv.organization_id),
             'pergunta', s.pergunta,
             'resposta', s.resposta,
             'texto_imovel', s.texto_imovel,
             'texto_geral', s.texto_geral,
             'escopo_sugerido', s.escopo_sugerido,
             'imovel', app.visita_pedido_imovel(s.anuncio_id),
             'codigo', a.codigo,
             'onde_imovel', case when s.anuncio_id is null then null
                                 else coalesce((select app.ia_nota_titulo(c.texto) from public.ia_caderno c
                                                 where c.id = app.ia_nota_alvo('imovel', s.anuncio_id)),
                                               coalesce(s.titulo_da_ficha, app.ia_nota_titulo_do_anuncio(s.anuncio_id))) end,
             'ficha_nova', s.anuncio_id is not null and app.ia_nota_alvo('imovel', s.anuncio_id) is null,
             'onde_geral', (select app.ia_nota_titulo(c.texto) from public.ia_caderno c
                             where c.id = app.ia_nota_alvo(case when s.origem = 'acerto' then 'licoes' else 'geral' end, null)),
             'respondida_por', (select t.full_name from public.team_directory t where t.id = s.respondida_por),
             'respondida_por_mim', s.respondida_por = auth.uid(),
             'respondida_em', d.decidido_em,
             'quem_disse', s.quem_disse,
             'dito_em', s.dito_em,
             'clientes', greatest(cardinality(s.conversas), 1),
             'criado_em', s.criado_em)
           order by s.criado_em desc)
      from public.ia_notas_sugeridas s
      left join public.ia_decisoes d on d.id = s.decisao_id
      left join public.conversations cv on cv.id = s.conversation_id
      left join public.anuncios a on a.id = s.anuncio_id
     where s.situacao = 'sugerida'
       and s.criado_em > now() - interval '30 days'), '[]'::jsonb);
end $$;
comment on function public.ia_notas_sugeridas_abertas() is
  'O que a IA sugeriu guardar no caderno e que ninguém guardou nem dispensou, dos últimos 30 dias (Imova): as respostas dos admins (27/11/2026) e as lições dos acertos com clientes (01/12/2026). Só para gestão.';
revoke all on function public.ia_notas_sugeridas_abertas() from public, anon;
grant execute on function public.ia_notas_sugeridas_abertas() to authenticated;

create or replace function public.ia_nota_guardar(p_id uuid, p_escopo text, p_texto text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s          public.ia_notas_sugeridas%rowtype;
  d          public.ia_decisoes%rowtype;
  k          public.ia_caderno%rowtype;
  v_eu       uuid := auth.uid();
  v_texto    text := nullif(app.ia_nota_limpa(p_texto), '');
  v_problema text;
  v_alvo     bigint;
  v_letra    text;
  v_novo     text;
  v_titulo   text;
  v_num      integer;
  v_id       bigint;
  v_nova     boolean := false;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into s from public.ia_notas_sugeridas where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if s.situacao <> 'sugerida' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', s.situacao,
                              'por', (select t.full_name from public.team_directory t where t.id = s.decidido_por));
  end if;
  if p_escopo is null or p_escopo not in ('imovel', 'geral') then
    return jsonb_build_object('ok', false, 'motivo', 'escopo_invalido');
  end if;

  -- A lição de um acerto (01/12/2026): o jeito de conversar, numa nota própria.
  if s.origem = 'acerto' then
    if p_escopo <> 'geral' then
      return jsonb_build_object('ok', false, 'motivo', 'escopo_invalido');
    end if;
    v_texto := coalesce(v_texto, s.texto_geral);
    v_problema := app.ia_nota_problema(v_texto);
    if v_problema is not null then
      return jsonb_build_object('ok', false, 'motivo', 'texto_' || v_problema);
    end if;
    perform pg_advisory_xact_lock(hashtext('ia_caderno_aprende'));
    v_alvo := app.ia_nota_alvo('licoes', null);
    if v_alvo is not null then
      select * into k from public.ia_caderno where id = v_alvo for update;
      v_letra := app.ia_nota_proxima_letra(k.texto);
      v_novo := rtrim(k.texto) || ' ' || app.ia_licao_item(v_letra, v_texto, s.dito_em);
      v_titulo := app.ia_nota_titulo(k.texto);
      if char_length(btrim(v_novo)) <= 2000 then
        update public.ia_caderno
           set texto = v_novo, atualizado_por = v_eu, atualizado_em = now()
         where id = k.id;
        v_id := k.id;
      else
        if v_titulo !~ ', CONTINUAÇÃO$' then
          v_titulo := left(v_titulo, 105) || ', CONTINUAÇÃO';
        end if;
        insert into public.ia_caderno (texto, origem, conversation_id, criado_por, papel)
        values (v_titulo || ': ' || app.ia_licao_item('a', v_texto, s.dito_em), 'acerto',
                s.conversation_id, v_eu, 'licoes')
        returning id into v_id;
        v_nova := true;
      end if;
    else
      v_titulo := 'O QUE JÁ DEU CERTO COM OS CLIENTES (jeito de conversar que funcionou, vale para todos)';
      insert into public.ia_caderno (texto, origem, conversation_id, criado_por, papel)
      values (v_titulo || ': ' || app.ia_licao_item('a', v_texto, s.dito_em), 'acerto',
              s.conversation_id, v_eu, 'licoes')
      returning id into v_id;
      v_nova := true;
    end if;
    update public.ia_notas_sugeridas
       set situacao = 'guardada', escopo = 'geral', texto_guardado = v_texto, caderno_id = v_id,
           decidido_por = v_eu, decidido_em = now()
     where id = s.id;
    return jsonb_build_object('ok', true, 'caderno_id', v_id, 'nova', v_nova, 'onde', v_titulo,
                              'texto', v_texto);
  end if;

  if p_escopo = 'imovel' and s.anuncio_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_imovel');
  end if;
  -- Sem texto, vai o que a IA escreveu para o alcance escolhido.
  v_texto := coalesce(v_texto, case p_escopo when 'imovel' then s.texto_imovel else s.texto_geral end);
  v_problema := app.ia_nota_problema(v_texto);
  if v_problema is not null then
    return jsonb_build_object('ok', false, 'motivo', 'texto_' || v_problema);
  end if;
  select * into d from public.ia_decisoes where id = s.decisao_id;

  -- Uma escrita por vez no caderno: duas respostas guardadas na mesma ficha ao
  -- mesmo tempo não podem ganhar a mesma letra.
  perform pg_advisory_xact_lock(hashtext('ia_caderno_aprende'));
  v_alvo := app.ia_nota_alvo(p_escopo, s.anuncio_id);
  if v_alvo is not null then
    select * into k from public.ia_caderno where id = v_alvo for update;
    v_letra := app.ia_nota_proxima_letra(k.texto);
    v_novo := rtrim(k.texto) || ' ' || app.ia_nota_item(v_letra, v_texto, d.decidido_em);
    if char_length(btrim(v_novo)) <= 2000 then
      update public.ia_caderno
         set texto = v_novo, atualizado_por = v_eu, atualizado_em = now()
       where id = k.id;
      v_id := k.id;
      v_titulo := app.ia_nota_titulo(k.texto);
    else
      -- A nota cheia ganha uma continuação, com o mesmo endereço.
      v_titulo := app.ia_nota_titulo(k.texto);
      if v_titulo !~ ', CONTINUAÇÃO$' then
        v_titulo := left(v_titulo, 105) || ', CONTINUAÇÃO';
      end if;
      insert into public.ia_caderno (texto, origem, conversation_id, message_id, criado_por, papel, anuncio_ids)
      values (v_titulo || ': ' || app.ia_nota_item('a', v_texto, d.decidido_em), 'resposta',
              s.conversation_id, d.mensagem_id, v_eu, k.papel, k.anuncio_ids)
      returning id into v_id;
      v_nova := true;
    end if;
  else
    if p_escopo = 'imovel' then
      select coalesce(max((regexp_match(c.texto, '^FICHA ([0-9]+)'))[1]::integer), 0) + 1
        into v_num from public.ia_caderno c;
      v_titulo := 'FICHA ' || v_num || '. '
                  || coalesce(s.titulo_da_ficha, app.ia_nota_titulo_do_anuncio(s.anuncio_id), 'IMÓVEL');
    else
      v_titulo := 'O QUE A IMOVA JÁ RESPONDEU (vale para todos os imóveis)';
    end if;
    insert into public.ia_caderno (texto, origem, conversation_id, message_id, criado_por, papel, anuncio_ids)
    values (v_titulo || ': ' || app.ia_nota_item('a', v_texto, d.decidido_em), 'resposta',
            s.conversation_id, d.mensagem_id, v_eu,
            case p_escopo when 'imovel' then 'ficha' else 'geral' end,
            case p_escopo when 'imovel' then array[s.anuncio_id] end)
    returning id into v_id;
    v_nova := true;
  end if;

  update public.ia_notas_sugeridas
     set situacao = 'guardada', escopo = p_escopo, texto_guardado = v_texto, caderno_id = v_id,
         decidido_por = v_eu, decidido_em = now()
   where id = s.id;
  return jsonb_build_object('ok', true, 'caderno_id', v_id, 'nova', v_nova, 'onde', v_titulo,
                            'texto', v_texto);
end $$;
comment on function public.ia_nota_guardar(uuid, text, text) is
  'Guarda no caderno a nota sugerida (Imova). Resposta de um admin (27/11/2026): "imovel" entra na ficha do imóvel como o próximo item (sem ficha, nasce uma), "geral" na nota geral (sem ela, nasce uma). Lição de um acerto (01/12/2026): só "geral", e entra na nota das lições (sem ela, nasce uma). p_texto troca o texto da IA (passa pela mesma trava). Gestão; uma vez por sugestão.';
revoke all on function public.ia_nota_guardar(uuid, text, text) from public, anon;
grant execute on function public.ia_nota_guardar(uuid, text, text) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 8. O diário: a tarefa nova é da Avaliadora
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diario_tarefa(p_purpose text, p_alvo text default null)
returns table (agente text, tarefa text)
language sql
immutable
set search_path = ''
as $$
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
      ('aprender_acerto',     null,     'avaliadora', 'aprender_acerto')
    ) v (purpose, alvo, agente, tarefa)
   where v.purpose = p_purpose and (v.alvo is null or v.alvo = p_alvo)
   order by v.alvo nulls last
   limit 1
$$;
revoke all on function app.diario_tarefa(text, text) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 9. O relógio: todo dia às 6h30 em Natal (9h30 UTC), depois da juíza
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('ia_acertos_enfileirar', '30 9 * * *', $cron$select app.ia_acertos_enfileirar()$cron$);
  end if;
end
$imova$;
