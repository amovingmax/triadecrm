-- =====================================================================
-- Só avisa quem espera de verdade (Imova, 15/12/2026)
-- =====================================================================
-- Pedido do dono (15/12): "A ideia é realmente somente receber aquilo que é
-- necessário", e o Corretor tem de concluir sozinho a conversa em que o cliente
-- já se despediu.
--
-- O QUE OS AVISOS MOSTRARAM (7 dias, 08 a 15/12): 115 avisos "espera resposta".
--   * ~30 eram despedida: "Obg" (14), "Certo obg" (7), "Nada não, já resolvi.
--     Obrigado!" (3), "Okay"/"Obrigado", "Ok", "Muito agradecido";
--   * 10 eram mensagem que o CRM não mostra (a Meta manda `unsupported`);
--   * 36 eram esperas reais que ninguém atendeu, repetidas a cada 4 h sem fim
--     (Ana Maria desde 01/12, Turismar desde 08/12: 18 avisos cada).
--
-- AS TRÊS ESCOLHAS DO DONO (15/12):
--   1. Despedida: REGRA + IA. A regra pega o óbvio sem custo ("ok", "obg",
--      "valeu", 👍); a frase que ela não sabe ("Nada não, já resolvi.
--      Obrigado!") vai à IA (Haiku, `fim-da-conversa@v1`, uma vez por
--      mensagem). Despedida não abre espera: sem aviso, e o Corretor conclui a
--      conversa duas horas depois (caso novo `despediu`).
--   2. Repetição: PARA NO 3º. 15 min, 1 h e mais duas repetições (a cada 4 h
--      de expediente); depois, só o resumo das 8h e o "Precisa de você".
--      (`primeira_resposta.repetir_max` = 2.)
--   3. Ilegível: AVISA UMA VEZ. "Fulano mandou algo que o CRM não consegue
--      mostrar", no primeiro degrau, sem gestão e sem repetição.
--
-- O QUE NÃO É DESPEDIDA (a espera continua, como antes):
--   * a mensagem com "?", longa (> 300) ou que não é texto (foto, áudio...);
--   * o "ok" que responde a uma PERGUNTA nossa ("Posso marcar amanhã às 10h?"
--     → "Ok"): vai à IA, que vê a conversa;
--   * qualquer despedida depois de uma PROMESSA nossa ("vou verificar e te
--     retorno"): o cliente espera a volta (`app.corretor_prometeu_voltar`);
--   * a frase que a IA ainda não julgou, ou que ela não conseguiu julgar.
--     Sem julgamento, conta como espera: na falha, o aviso sai como antes.
--
-- PEÇAS:
--   a. `public.espera_julgamentos`: o julgamento da IA, um por mensagem.
--   b. `app.espera_despedida_regra(texto)` e `app.espera_regra_da_mensagem(id)`:
--      a regra ('encerra', 'pede' ou nulo = a IA decide).
--   c. `app.mensagem_encerra(id)`: regra ou IA, e sem promessa nossa pendente.
--   d. `app.esperas_de_resposta`: a da 20261216190000 (o silêncio do Corretor
--      não abre espera), com a despedida julgada por app.mensagem_encerra.
--   e. `app.espera_ilegivel(conversa, desde)`.
--   f. `app.avisos_push_varrer_espera`: o teto e o aviso único do ilegível.
--   g. `app.esperas_da_pessoa`: o mesmo no computador.
--   h. `app.corretor_concluir`: o caso 4, `despediu`.
--   i. `app.espera_julgar_pedir()`: pg_cron, a cada minuto, até 20 mensagens.
--   j. `public.espera_julgar_entrada` / `public.espera_julgar_gravar`: o worker.
--   k. `app.diario_tarefa`: `julgar_despedida` é do Corretor ("ver se encerrou").
--
-- Nada aqui toca a entrada nem o envio do WhatsApp: nenhum gatilho em
-- `messages`; tudo lê depois, por relógio. Na KOMUNE não faz nada.
-- Custo de IA: uma chamada Haiku por frase ambígua (~US$ 0,00006 cada).
--
-- COMO DESLIGAR:
--   * a IA:     select cron.unschedule('espera_julgar_pedir');
--   * o teto:   update public.app_settings set value = value - 'repetir_max'
--                where key = 'primeira_resposta';
--   * o caso 4: update public.app_settings set value = jsonb_set(value,
--                '{despedida_ligado}', 'false') where key = 'corretor.conclui';
-- COMO DESFAZER: reaplicar `app.esperas_de_resposta` da 20261216190000,
--   `app.avisos_push_varrer_espera` e `app.esperas_da_pessoa` da
--   20261209230000, `app.corretor_concluir` e a restrição
--   corretor_conclusoes_caso da 20261214170000, `app.diario_tarefa` da
--   20261204120000; depois drop das funções novas e da tabela.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Só na Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- a. O julgamento da IA
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.espera_julgamentos (
  message_id      uuid primary key references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  -- Nulo: pedido à IA e ainda sem resposta (conta como "pede resposta").
  pede_resposta   boolean,
  porque          text check (porque is null or length(porque) <= 200),
  ai_run_id       bigint,
  prompt_version  text,
  pedido_em       timestamptz not null default now(),
  julgado_em      timestamptz
);
create index if not exists espera_julgamentos_conversa on public.espera_julgamentos (conversation_id);
alter table public.espera_julgamentos enable row level security;
drop policy if exists espera_julgamentos_ler on public.espera_julgamentos;
create policy espera_julgamentos_ler on public.espera_julgamentos
  for select to authenticated using (app.is_manager());
revoke all on table public.espera_julgamentos from anon;
revoke insert, update, delete on table public.espera_julgamentos from authenticated;
comment on table public.espera_julgamentos is
  'A IA julga se a mensagem do cliente pede resposta ou só encerra a conversa (fim-da-conversa@v1, Imova, 15/12/2026). Uma linha por mensagem que a regra não soube; pede_resposta nulo = pedido e ainda sem julgamento (conta como espera). Gravada só por app.espera_julgar_pedir e public.espera_julgar_gravar.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- b. A regra
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.espera_despedida_regra(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(btrim(p_texto), '') = '' then null
    when strpos(p_texto, '?') > 0 then 'pede'
    when length(p_texto) > 300 then 'pede'
    -- A despedida curta que o Corretor já conhece (14/12/2026)...
    when app.corretor_despedida(p_texto) then 'encerra'
    -- ...e as que os avisos mostraram ("Muito agradecido", "Ótimo, obrigado pela
    -- atenção"). Sem pontuação nem emoji, sobra só a despedida.
    when length(p_texto) <= 60
     and btrim(regexp_replace(regexp_replace(lower(p_texto), '[^a-záàâãéêíóôõúç ]', ' ', 'g'), '\s+', ' ', 'g'))
         ~ '^((ok+|okay|blz|beleza|t[aá]|ta bom|t[aá] bom|tranquilo|certo|show|show de bola|top|perfeito|[oó]timo|maravilha|j[oó]ia|fechado|combinado|entendi|entendido|ah|de nada|valeu|vlw|tmj|obg|obgd|bgd|obrigad[oa]|obrigad[aã]o|brigad[oa]|muito|muit[ií]ssimo|grat[oa]|agrade[cç]o|agradecid[oa]|pela aten[cç][aã]o|por enquanto|abra[cç]o|abra[cç]os)( |$))+$'
      then 'encerra'
  end
$$;
comment on function app.espera_despedida_regra(text) is
  'A regra do fim da conversa (15/12/2026), só pelo texto: encerra (só despedida: "ok", "obg", "muito agradecido", 👍), pede ("?", mais de 300 letras) ou nulo (a IA decide).';
revoke all on function app.espera_despedida_regra(text) from public, anon, authenticated;
  $ddl$;

  execute $ddl$
create or replace function app.espera_regra_da_mensagem(p_mensagem uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m       record;
  v_regra text;
begin
  select x.id, x.conversation_id, x.direction, x.type, x.body, x.created_at
    into m
    from public.messages x
   where x.id = p_mensagem;
  if not found or m.direction <> 'in'::app.msg_direction then
    return 'pede';
  end if;
  -- Foto, áudio, documento, figurinha, localização, o que a Meta não mostra:
  -- não se julga, conta como espera.
  if m.type <> 'text'::app.msg_type then
    return 'pede';
  end if;
  v_regra := app.espera_despedida_regra(m.body);
  -- O "ok" que responde a uma pergunta nossa ("Posso marcar amanhã às 10h?")
  -- pode pedir a confirmação: a IA vê a conversa e decide.
  if v_regra = 'encerra' and exists (
       select 1
         from (select o.body
                 from public.messages o
                where o.conversation_id = m.conversation_id
                  and o.direction = 'out'::app.msg_direction
                  and o.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                  and o.status <> 'failed'::app.msg_status
                  and o.created_at <= m.created_at
                order by o.created_at desc, o.id desc
                limit 1) u
        where strpos(coalesce(u.body, ''), '?') > 0) then
    return null;
  end if;
  return v_regra;
end $$;
comment on function app.espera_regra_da_mensagem(uuid) is
  'A regra do fim da conversa para uma mensagem (15/12/2026): pede (não é texto do cliente, tem "?" ou é longa), encerra (só despedida, e a nossa última fala não era pergunta) ou nulo (a IA decide, em espera_julgamentos).';
revoke all on function app.espera_regra_da_mensagem(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- c. A mensagem encerra?
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.mensagem_encerra(p_mensagem uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_regra text := app.espera_regra_da_mensagem(p_mensagem);
  v_conv  uuid;
begin
  if v_regra = 'pede' then
    return false;
  end if;
  if v_regra is null and not exists (select 1 from public.espera_julgamentos j
                                      where j.message_id = p_mensagem
                                        and j.pede_resposta = false) then
    return false;
  end if;
  select x.conversation_id into v_conv from public.messages x where x.id = p_mensagem;
  -- Prometemos voltar: o "obrigado" espera a nossa volta.
  return not app.corretor_prometeu_voltar(v_conv, p_mensagem);
end $$;
comment on function app.mensagem_encerra(uuid) is
  'A mensagem do cliente só encerra a conversa (15/12/2026): a regra diz encerra, ou a IA julgou que não pede resposta; e a nossa última fala não prometeu voltar. Uma mensagem assim não abre espera (app.esperas_de_resposta) e, sendo a última, o Corretor conclui a conversa (caso despediu).';
revoke all on function app.mensagem_encerra(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- d. A despedida não abre espera
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.esperas_de_resposta(p_agora timestamp with time zone DEFAULT now())
 RETURNS TABLE(conversation_id uuid, organization_id uuid, assignee_id uuid, desde timestamp with time zone, minutos numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with teste as materialized (
    select app.ia_conversas_de_teste() as lista
  ),
  candidatas as materialized (
    select c.id, c.organization_id, c.contact_id, c.assignee_id, c.peer_phone_e164
      from public.conversations c
     cross join teste t
     where c.last_inbound_at > p_agora - interval '30 days'
       and c.arquivada_em is null
       and c.bloqueada_em is null
       and not (c.id = any (t.lista))
  ),
  com_espera as (
    select c.*, x.desde
      from candidatas c
      -- A última resposta do time (o critério do `atrasada`).
      cross join lateral (
        select max(r.created_at) as em
          from public.messages r
         where r.conversation_id = c.id
           and r.direction = 'out'::app.msg_direction and r.origin = 'crm'
           and r.author_kind in ('human', 'bot_ai')
           -- 14/12/2026: o modelo aprovado que uma PESSOA da equipe mandou (fora da janela
           -- de 24 h) é resposta: a vez agora é do cliente. O automático continua não contando.
           and (r.type <> 'template'::app.msg_type or r.sent_by is not null)
           and r.status <> 'failed'::app.msg_status
           and r.created_at <= p_agora
           -- 30/11/2026: a fala da IA ao passar a conversa promete um retorno, não responde.
           and not exists (select 1 from public.ia_respostas p
                            where p.message_id = r.id and p.acao = 'passou_para_pessoa')
      ) resp
      -- A última vez que a conversa foi concluída depois disso (o rastro do
      -- gatilho de `conversations` no audit_log). O "ok, obrigado" de antes de
      -- concluir não é espera: se o cliente volta a escrever, conta da volta.
      cross join lateral (
        select max((a.new_data ->> 'arquivada_em')::timestamptz) as em
          from public.audit_log a
         where a.table_name = 'conversations' and a.row_id = c.id::text
           and a.created_at > coalesce(resp.em, '-infinity'::timestamptz)
           and a.new_data ->> 'arquivada_em' is not null
      ) concl
      -- 16/12/2026: o último silêncio do Corretor depois da resposta (o cliente só
      -- encerrou; a conversa é concluída 1 h depois). Não vale se a IA passou a
      -- conversa para a equipe depois da resposta, nem se a nossa última mensagem
      -- antes do que o cliente escreveu promete voltar: aí a vez continua sendo nossa.
      cross join lateral (
        select max(s.criada_em) as em
          from public.ia_respostas s
         where s.conversation_id = c.id
           and s.acao = 'nao_respondeu'
           and s.criada_em > coalesce(resp.em, '-infinity'::timestamptz)
           and s.criada_em <= p_agora
           and not exists (select 1 from public.ia_respostas q
                            where q.conversation_id = c.id
                              and q.acao = 'passou_para_pessoa'
                              and q.criada_em > coalesce(resp.em, '-infinity'::timestamptz)
                              and q.criada_em <= s.criada_em)
           and not app.corretor_prometeu_voltar(c.id, s.em_resposta_a)
      ) silencio
      -- A primeira mensagem do cliente depois da resposta, da conclusão e do
      -- silêncio do Corretor, que não seja só uma despedida curta.
      cross join lateral (
        select min(m.created_at) as desde
          from public.messages m
         where m.conversation_id = c.id
           and m.direction = 'in'::app.msg_direction
           and m.created_at <= p_agora
           and m.type <> 'reaction'::app.msg_type
           and coalesce(m.tipo_na_meta, '') <> 'request_welcome'
           -- 16/12/2026 (20261216190000): "ok", "obrigado", 👍 sozinhos não pedem
           -- resposta, a não ser que a gente tenha prometido voltar. Desde a
           -- 20261216210000 quem decide é app.mensagem_encerra: a mesma regra
           -- (app.corretor_despedida, sem promessa nossa pendente), mais a IA para a
           -- frase ambígua ("Nada não, já resolvi") e o "ok" que responde a uma
           -- pergunta nossa (vai à IA, que vê a conversa; sem julgamento, é espera).
           and not app.mensagem_encerra(m.id)
           and m.created_at > greatest(coalesce(resp.em, '-infinity'::timestamptz),
                                       coalesce(concl.em, '-infinity'::timestamptz),
                                       coalesce(silencio.em, '-infinity'::timestamptz))
      ) x
  )
  select e.id, e.organization_id, e.assignee_id, e.desde,
         app.minutos_no_expediente(e.desde, p_agora)
    from com_espera e
   where e.desde is not null
     and app.wa_motivo_de_recusa(e.organization_id, e.contact_id, e.peer_phone_e164) is null
$function$;
$ddl$;
  execute $ddl$
comment on function app.esperas_de_resposta(timestamptz) is
  'As conversas em que o cliente espera a nossa resposta, desde quando e há quantos minutos de expediente. Resposta: mensagem da equipe ou da IA (não a fala de passagem; modelo só se uma pessoa mandou). Não abrem espera: o que veio antes de concluir, o que o Corretor julgou como fim (silêncio nao_respondeu, menos com passagem ou promessa de voltar) e a mensagem que só encerra (app.mensagem_encerra: regra ou IA, sem promessa nossa pendente). Só na Imova.'
$ddl$;

  -- -------------------------------------------------------------------
  -- e. A espera de quem só mandou o que o CRM não mostra
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.espera_ilegivel(p_conversa uuid, p_desde timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Desde o começo da espera, o cliente só mandou o que a Meta entrega sem
  -- conteúdo (`system`: visualização única, enquete, mensagem editada...).
  select not exists (
    select 1 from public.messages m
     where m.conversation_id = p_conversa
       and m.direction = 'in'::app.msg_direction
       and m.created_at >= p_desde
       and m.type not in ('system'::app.msg_type, 'reaction'::app.msg_type)
       and coalesce(m.tipo_na_meta, '') <> 'request_welcome')
$$;
comment on function app.espera_ilegivel(uuid, timestamptz) is
  'A espera é só de mensagem que o CRM não consegue mostrar (15/12/2026): avisa uma vez, sem gestão e sem repetição.';
revoke all on function app.espera_ilegivel(uuid, timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- f. O aviso no celular: para no 3º, e o ilegível avisa uma vez
  -- -------------------------------------------------------------------
  update public.app_settings
     set value = value || jsonb_build_object('repetir_max', 2)
   where key = 'primeira_resposta'
     and not (value ? 'repetir_max');

  execute $ddl$
CREATE OR REPLACE FUNCTION app.avisos_push_varrer_espera(p_agora timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cfg    jsonb := app.primeira_resposta_config();
  v_alvo   numeric := (v_cfg ->> 'alvo_min')::numeric;
  v_gestao numeric := (v_cfg ->> 'gestao_min')::numeric;
  -- 09/12/2026: depois do degrau da gestão, de novo a cada `repetir_min` minutos
  -- de expediente (sem a chave, não repete: era assim até 09/12).
  v_rep    numeric := nullif(v_cfg ->> 'repetir_min', '')::numeric;
  -- 15/12/2026: no máximo `repetir_max` repetições (sem a chave, sem teto).
  v_max    integer := nullif(v_cfg ->> 'repetir_max', '')::integer;
  v_janela constant numeric := 15;
  v_novos  integer;
begin
  -- Um comando só: as esperas são lidas uma vez e viram os avisos dos degraus.
  with cruzou as materialized (
    select e.conversation_id, e.assignee_id, e.desde, e.minutos,
           case when v_rep > 0 and e.minutos >= v_gestao + v_rep
                then floor((e.minutos - v_gestao) / v_rep)::int else 0 end as rodada,
           app.espera_ilegivel(e.conversation_id, e.desde) as ilegivel
      from app.esperas_de_resposta(p_agora) e
     where (e.minutos >= v_alvo and e.minutos < v_alvo + v_janela)
        or (e.minutos >= v_gestao and e.minutos < v_gestao + v_janela)
        or (v_rep > 0 and e.minutos >= v_gestao + v_rep
            and mod(e.minutos - v_gestao, v_rep) < v_janela)
  ),
  avisos as (
    -- Degrau 1: a regra do aviso de mensagem (antes da primeira resposta do time,
    -- todos que atendem; depois, numa conversa com ficha, o responsável que atende),
    -- sem quem silenciou a conversa.
    select d.pessoa, 'espera' as tipo, e.conversation_id, e.desde, 0 as rodada,
           case when e.ilegivel
                then app.nome_da_conversa(e.conversation_id) || ' mandou algo que o CRM não consegue mostrar'
                else app.nome_da_conversa(e.conversation_id) || ' espera resposta há '
                       || app.espera_duracao(v_alvo) end as texto
      from cruzou e
     cross join lateral app.avisos_destino_da_conversa(e.conversation_id, true) as d (pessoa)
     where e.minutos >= v_alvo and e.minutos < v_alvo + v_janela
    union all
    -- Degrau 2 e as repetições: admin e gestor ativos, sem quem silenciou a
    -- conversa, dizendo com quem está. A repetição diz desde quando: "há 66 h"
    -- de expediente não diz nada a quem lê. O ilegível não sobe (15/12/2026).
    select g.id, 'espera_gestao', e.conversation_id, e.desde, e.rodada,
           case when e.rodada = 0
                then app.nome_da_conversa(e.conversation_id) || ' espera resposta há '
                       || app.espera_duracao(v_gestao)
                else app.nome_da_conversa(e.conversation_id) || ' ainda espera resposta, desde '
                       || to_char(e.desde at time zone 'America/Fortaleza', 'DD/MM "às" HH24"h"MI')
           end
             || ' · '
             || case when e.assignee_id in (select q.id from app.avisos_quem_atende() as q (id))
                     then 'com ' || coalesce(app.primeiro_nome(e.assignee_id), 'alguém')
                     else 'sem responsável' end
      from cruzou e
     cross join public.team_directory g
     where ((e.rodada = 0 and e.minutos >= v_gestao and e.minutos < v_gestao + v_janela)
            or (e.rodada > 0 and mod(e.minutos - v_gestao, v_rep) < v_janela))
       and not e.ilegivel
       and (v_max is null or e.rodada <= v_max)
       and g.is_active and g.role in ('admin', 'gestor')
       and not exists (select 1 from public.conversa_preferencias cp
                        where cp.profile_id = g.id and cp.conversation_id = e.conversation_id
                          and cp.silenciada_ate > now())
  )
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select a.pessoa, a.tipo,
         a.tipo || ':' || a.conversation_id || ':' || a.pessoa || ':' || extract(epoch from a.desde)::bigint
           || case when a.rodada > 0 then ':r' || a.rodada else '' end,
         left(a.texto, 240), app.caminho_da_conversa(a.conversation_id), a.conversation_id
    from avisos a
  on conflict (chave) do nothing;
  get diagnostics v_novos = row_count;
  return v_novos;
end $function$;
$ddl$;
  execute $ddl$ revoke all on function app.avisos_push_varrer_espera(timestamptz) from public, anon, authenticated $ddl$;

  -- -------------------------------------------------------------------
  -- g. O aviso no computador: o mesmo teto, e o ilegível só no 1º degrau
  -- -------------------------------------------------------------------
  execute $ddl$
CREATE OR REPLACE FUNCTION app.esperas_da_pessoa(p_pessoa uuid, p_agora timestamp with time zone DEFAULT now())
 RETURNS TABLE(conversa_id uuid, organizacao_id uuid, nome text, desde timestamp with time zone, degrau text, minutos numeric, responsavel text, rodada integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with cfg as (
    select (x.c ->> 'alvo_min')::numeric as alvo, (x.c ->> 'gestao_min')::numeric as gestao,
           nullif(x.c ->> 'repetir_min', '')::numeric as rep,
           nullif(x.c ->> 'repetir_max', '')::integer as max
      from (select app.primeira_resposta_config() as c) x
  ),
  esperas as materialized (
    select e.* from app.esperas_de_resposta(p_agora) e cross join cfg
     where e.minutos >= least(cfg.alvo, cfg.gestao)
  )
  select e.conversation_id, e.organization_id, app.nome_da_conversa(e.conversation_id), e.desde,
         'espera', e.minutos, null::text, 0
    from esperas e cross join cfg
   where e.minutos >= cfg.alvo
     and p_pessoa in (select d.pessoa
                        from app.avisos_destino_da_conversa(e.conversation_id, true) as d (pessoa))
     and not exists (select 1 from public.avisos_desligados x
                      where x.pessoa_id = p_pessoa and x.tipo = 'espera')
  union all
  -- `rodada`: 0 no degrau da gestão; 1, 2, 3... a cada `repetir_min` minutos de
  -- expediente depois dele (09/12/2026). O computador anuncia de novo a cada rodada;
  -- desde 15/12/2026 a rodada para em `repetir_max` (o cartão fica, sem anunciar
  -- de novo) e a espera só do que o CRM não mostra não sobe para a gestão.
  select e.conversation_id, e.organization_id, app.nome_da_conversa(e.conversation_id), e.desde,
         'espera_gestao', e.minutos,
         case when e.assignee_id in (select q.id from app.avisos_quem_atende() as q (id))
              then coalesce(app.primeiro_nome(e.assignee_id), 'alguém') end,
         least(case when cfg.rep > 0 and e.minutos >= cfg.gestao + cfg.rep
                    then floor((e.minutos - cfg.gestao) / cfg.rep)::int else 0 end,
               coalesce(cfg.max, 2147483647))
    from esperas e cross join cfg
   where e.minutos >= cfg.gestao
     and not app.espera_ilegivel(e.conversation_id, e.desde)
     and exists (select 1 from public.team_directory g
                  where g.id = p_pessoa and g.is_active and g.role in ('admin', 'gestor'))
     and not exists (select 1 from public.conversa_preferencias cp
                      where cp.profile_id = p_pessoa and cp.conversation_id = e.conversation_id
                        and cp.silenciada_ate > now())
     and not exists (select 1 from public.avisos_desligados x
                      where x.pessoa_id = p_pessoa and x.tipo = 'espera_gestao')
$function$;
$ddl$;
  execute $ddl$ revoke all on function app.esperas_da_pessoa(uuid, timestamptz) from public, anon, authenticated $ddl$;

  -- -------------------------------------------------------------------
  -- h. O Corretor conclui quem se despediu
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.corretor_conclusoes drop constraint if exists corretor_conclusoes_caso;
alter table public.corretor_conclusoes add constraint corretor_conclusoes_caso check (
  (caso = 'so_encerrou' and ia_resposta_id is not null and mensagem_id is null)
  or (caso in ('sem_interesse', 'sumiu', 'despediu') and mensagem_id is not null and ia_resposta_id is null));
comment on table public.corretor_conclusoes is
  'Cada fim de conversa julgado uma vez: o silêncio do Corretor quando o cliente só encerrou (caso so_encerrou, 07/12/2026), a nossa última mensagem a quem o Funil leu como sem interesse (caso sem_interesse, 10/12/2026), a última mensagem de quem parou de responder há 48 h (caso sumiu, 14/12/2026) ou a despedida do cliente há 2 h (caso despediu, 15/12/2026). Concluiu a conversa, ou segurou e por quê (trava). Gravada só por app.corretor_concluir.';
  $ddl$;

  update public.app_settings
     set value = value || jsonb_build_object('despedida_ligado', true, 'despedida_min', 120)
   where key = 'corretor.conclui'
     and not (value ? 'despedida_ligado');

  execute $ddl$
create or replace function app.corretor_concluir(p_limite int default 20)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg      jsonb := coalesce((select s.value from public.app_settings s where s.key = 'corretor.conclui'),
                               '{}'::jsonb);
  v_espera   interval := make_interval(mins => greatest(coalesce((v_cfg ->> 'espera_min')::int, 60), 10));
  v_desde    timestamptz := coalesce((v_cfg ->> 'desde')::timestamptz, 'infinity'::timestamptz);
  v_desde_si timestamptz := coalesce((v_cfg ->> 'sem_interesse_desde')::timestamptz, 'infinity'::timestamptz);
  v_sumiu    boolean := coalesce((v_cfg ->> 'sumiu_ligado')::boolean, false);
  v_sumiu_h  interval := make_interval(hours => greatest(coalesce((v_cfg ->> 'sumiu_horas')::int, 48), 24));
  v_desp     boolean := coalesce((v_cfg ->> 'despedida_ligado')::boolean, false);
  v_desp_min interval := make_interval(mins => greatest(coalesce((v_cfg ->> 'despedida_min')::int, 120), 30));
  v_limite   int := greatest(coalesce(p_limite, 20), 1);
  x          record;
  v_trava    text;
  v_fechadas int;
  v_n        int := 0;
begin
  if not coalesce((v_cfg ->> 'ligado')::boolean, false) or not app.concluir_ligado() then
    return 0;
  end if;

  -- 1) O silêncio do Corretor: o cliente só encerrou (07/12/2026).
  for x in
    select r.id, r.conversation_id, r.em_resposta_a, r.criada_em
      from public.ia_respostas r
     where r.acao = 'nao_respondeu'
       and r.em_resposta_a is not null
       and r.criada_em >= v_desde
       and r.criada_em <= clock_timestamp() - v_espera
       and not exists (select 1 from public.corretor_conclusoes k where k.ia_resposta_id = r.id)
     order by r.criada_em
     limit v_limite
  loop
    v_fechadas := 0;
    -- A mensagem nova do cliente atualiza esta mesma linha da conversa. Com ela
    -- presa, uma mensagem chegando agora espera esta conclusão terminar (e a traz
    -- de volta), ou termina antes e a trava abaixo a vê.
    perform 1 from public.conversations c where c.id = x.conversation_id for update;
    v_trava := app.corretor_trava(x.conversation_id, x.em_resposta_a);

    if v_trava is null then
      update public.conversations
         set arquivada_em = now(), arquivada_por = null, updated_at = now()
       where id = x.conversation_id and arquivada_em is null;
      v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
      insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                         conversation_id, motivo, origem, chave)
      values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
              x.conversation_id, 'cliente_so_encerrou', 'banco', 'concluir_conversa:' || x.id);
    end if;

    insert into public.corretor_conclusoes (caso, ia_resposta_id, conversation_id, silencio_em, resultado,
                                            trava, tarefas_fechadas)
    values ('so_encerrou', x.id, x.conversation_id, x.criada_em,
            case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
    v_n := v_n + 1;
  end loop;

  -- 2) O cliente sem interesse, com a última palavra nossa (10/12/2026).
  for x in
    select f.conversation_id, u.id as mensagem_id, u.created_at
      from public.funil_clientes f
      join public.conversations c on c.id = f.conversation_id and c.arquivada_em is null
      cross join lateral (
        select m.id, m.direction, m.created_at
          from public.messages m
         where m.conversation_id = f.conversation_id
           and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
         order by m.created_at desc, m.id desc
         limit 1) u
     where f.temperatura = 'frio'
       and 'sem_interesse' = any (f.motivos)
       and u.direction = 'out'::app.msg_direction
       and u.created_at >= v_desde_si
       and u.created_at <= clock_timestamp() - v_espera
       -- O Funil leu a conversa depois da última mensagem do cliente.
       and f.atualizada_em >= (select max(m.created_at) from public.messages m
                                where m.conversation_id = f.conversation_id
                                  and m.direction = 'in'::app.msg_direction
                                  and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type))
       and not exists (select 1 from public.corretor_conclusoes k
                        where k.caso = 'sem_interesse' and k.mensagem_id = u.id)
     order by u.created_at
     limit v_limite
  loop
    v_fechadas := 0;
    perform 1 from public.conversations c where c.id = x.conversation_id for update;
    -- A referência é a nossa última mensagem: se alguém escreveu depois, segura.
    v_trava := app.corretor_trava(x.conversation_id, x.mensagem_id);

    if v_trava is null then
      update public.conversations
         set arquivada_em = now(), arquivada_por = null, updated_at = now()
       where id = x.conversation_id and arquivada_em is null;
      v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
      insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                         conversation_id, motivo, origem, chave)
      values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
              x.conversation_id, 'cliente_sem_interesse', 'banco',
              'concluir_conversa:msg:' || x.mensagem_id);
    end if;

    insert into public.corretor_conclusoes (caso, mensagem_id, conversation_id, silencio_em, resultado,
                                            trava, tarefas_fechadas)
    values ('sem_interesse', x.mensagem_id, x.conversation_id, x.created_at,
            case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
    v_n := v_n + 1;
  end loop;

  -- 3) Quem parou de responder: a última mensagem tem 48 h e é nossa, ou é só
  --    uma despedida do cliente (14/12/2026).
  if v_sumiu then
    for x in
      select c.id as conversation_id, u.id as mensagem_id, u.created_at, u.direction
        from public.conversations c
        cross join lateral (
          select m.id, m.direction, m.body, m.created_at
            from public.messages m
           where m.conversation_id = c.id
             and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
           order by m.created_at desc, m.id desc
           limit 1) u
       where c.arquivada_em is null
         and c.channel = 'whatsapp'::app.channel
         and u.created_at <= clock_timestamp() - v_sumiu_h
         and (u.direction = 'out'::app.msg_direction or app.corretor_despedida(u.body))
         and not exists (select 1 from public.corretor_conclusoes k
                          where k.caso = 'sumiu' and k.mensagem_id = u.id)
         -- Quem ainda vai ser chamado de novo pela retomada espera a chamada.
         and coalesce(app.ia_retomada_plano(c.id, now()) ->> 'situacao', '') not in ('aguardando', 'na_fila')
       order by u.created_at
       limit v_limite
    loop
      v_fechadas := 0;
      perform 1 from public.conversations c where c.id = x.conversation_id for update;
      v_trava := app.corretor_trava(x.conversation_id, x.mensagem_id);
      if v_trava is null and app.corretor_prometeu_voltar(x.conversation_id, x.mensagem_id) then
        v_trava := 'prometemos_voltar';
      end if;

      if v_trava is null then
        update public.conversations
           set arquivada_em = now(), arquivada_por = null, updated_at = now()
         where id = x.conversation_id and arquivada_em is null;
        v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
        insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                           conversation_id, motivo, origem, chave)
        values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
                x.conversation_id, 'cliente_sumiu', 'banco',
                'concluir_conversa:sumiu:' || x.mensagem_id);
      end if;

      insert into public.corretor_conclusoes (caso, mensagem_id, conversation_id, silencio_em, resultado,
                                              trava, tarefas_fechadas)
      values ('sumiu', x.mensagem_id, x.conversation_id, x.created_at,
              case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
      v_n := v_n + 1;
    end loop;
  end if;

  -- 4) O cliente se despediu (15/12/2026): a última mensagem é dele, tem 2 h e só
  --    encerra (a regra ou a IA; sem promessa nossa pendente), e nada que ele
  --    mandou depois da nossa última fala pede resposta.
  if v_desp then
    for x in
      select c.id as conversation_id, u.id as mensagem_id, u.created_at
        from public.conversations c
        cross join lateral (
          select m.id, m.direction, m.created_at
            from public.messages m
           where m.conversation_id = c.id
             and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
           order by m.created_at desc, m.id desc
           limit 1) u
       where c.arquivada_em is null
         and c.channel = 'whatsapp'::app.channel
         and u.direction = 'in'::app.msg_direction
         and u.created_at <= clock_timestamp() - v_desp_min
         and u.created_at > clock_timestamp() - interval '30 days'
         and not exists (select 1 from public.corretor_conclusoes k
                          where k.caso = 'despediu' and k.mensagem_id = u.id)
         and app.mensagem_encerra(u.id)
         -- Antes da despedida, o cliente pode ter perguntado algo ainda sem resposta.
         and not exists (
               select 1 from public.messages m
                where m.conversation_id = c.id
                  and m.direction = 'in'::app.msg_direction
                  and m.id <> u.id
                  and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                  and coalesce(m.tipo_na_meta, '') <> 'request_welcome'
                  and m.created_at > coalesce((select max(o.created_at) from public.messages o
                                                where o.conversation_id = c.id
                                                  and o.direction = 'out'::app.msg_direction
                                                  and o.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                                  and o.status <> 'failed'::app.msg_status),
                                              '-infinity'::timestamptz)
                  and not app.mensagem_encerra(m.id))
         and coalesce(app.ia_retomada_plano(c.id, now()) ->> 'situacao', '') not in ('aguardando', 'na_fila')
       order by u.created_at
       limit v_limite
    loop
      v_fechadas := 0;
      perform 1 from public.conversations c where c.id = x.conversation_id for update;
      v_trava := app.corretor_trava(x.conversation_id, x.mensagem_id);

      if v_trava is null then
        update public.conversations
           set arquivada_em = now(), arquivada_por = null, updated_at = now()
         where id = x.conversation_id and arquivada_em is null;
        v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
        insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                           conversation_id, motivo, origem, chave)
        values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
                x.conversation_id, 'cliente_se_despediu', 'banco',
                'concluir_conversa:despediu:' || x.mensagem_id);
      end if;

      insert into public.corretor_conclusoes (caso, mensagem_id, conversation_id, silencio_em, resultado,
                                              trava, tarefas_fechadas)
      values ('despediu', x.mensagem_id, x.conversation_id, x.created_at,
              case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
      v_n := v_n + 1;
    end loop;
  end if;
  return v_n;
end $$;
comment on function app.corretor_concluir(int) is
  'O Corretor conclui a conversa (Imova): (1) cada silêncio dele quando o cliente só encerrou (07/12/2026), (2) a nossa última mensagem a quem o Funil leu como sem interesse (10/12/2026), (3) a última mensagem de quem parou de responder há 48 h, nossa ou só uma despedida do cliente, sem retomada por sair (14/12/2026), e (4) a despedida do cliente há 2 h, pela regra ou pela IA (app.mensagem_encerra), sem pergunta dele sem resposta (15/12/2026). Cada um julgado uma vez; se app.corretor_trava (e, no caso 3, app.corretor_prometeu_voltar) não acha nada pendente, conclui como o botão (arquivada_por nulo = o Corretor), fecha as tarefas como o botão e anota no diário da aba Agentes. Devolve quantos julgou. pg_cron a cada 5 minutos.';
revoke all on function app.corretor_concluir(int) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- i. Pedir à IA o que a regra não sabe
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.espera_julgar_pedir(p_limite int default 20)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  x   record;
  v_n int := 0;
begin
  for x in
    select m.id, m.conversation_id
      from public.messages m
      join public.conversations c on c.id = m.conversation_id
     where m.direction = 'in'::app.msg_direction
       and m.type = 'text'::app.msg_type
       and m.created_at > now() - interval '48 hours'
       -- Dois minutos: o que a equipe ou a IA respondem logo nem precisa de julgamento.
       and m.created_at <= now() - interval '2 minutes'
       and c.arquivada_em is null
       and c.bloqueada_em is null
       and c.channel = 'whatsapp'::app.channel
       and not exists (select 1 from public.espera_julgamentos j where j.message_id = m.id)
       -- Já respondida: não importa mais se pedia resposta.
       and not exists (select 1 from public.messages o
                        where o.conversation_id = m.conversation_id
                          and o.direction = 'out'::app.msg_direction
                          and o.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                          and o.status <> 'failed'::app.msg_status
                          and o.created_at > m.created_at)
       and app.espera_regra_da_mensagem(m.id) is null
     order by m.created_at
     limit greatest(coalesce(p_limite, 20), 1)
  loop
    insert into public.espera_julgamentos (message_id, conversation_id)
    values (x.id, x.conversation_id)
    on conflict (message_id) do nothing;
    if found then
      perform app.esteira_enfileirar('ai_jobs',
                jsonb_build_object('purpose', 'julgar_despedida', 'mensagem_id', x.id),
                'julgar_despedida:' || x.id::text);
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
comment on function app.espera_julgar_pedir(int) is
  'Põe na fila da IA (julgar_despedida, fim-da-conversa@v1) cada mensagem de texto do cliente das últimas 48 h, sem resposta depois, que a regra do fim da conversa não soube julgar. Uma vez por mensagem (espera_julgamentos). pg_cron a cada minuto (15/12/2026).';
revoke all on function app.espera_julgar_pedir(int) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- j. O que o worker lê e grava
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.espera_julgar_entrada(p_mensagem_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with m as (
    select x.id, x.conversation_id, x.body, x.created_at
      from public.messages x
     where x.id = p_mensagem_id and x.direction = 'in'::app.msg_direction
  ),
  c as (
    select k.id, k.organization_id, k.contact_id, k.peer_phone_e164, k.peer_nome, k.arquivada_em
      from public.conversations k, m
     where k.id = m.conversation_id
  ),
  antes as (
    select a.direction, a.body, a.created_at, a.id
      from public.messages a, m
     where a.conversation_id = m.conversation_id
       and a.id <> m.id
       and a.created_at <= m.created_at
       and a.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
       and coalesce(btrim(a.body), '') <> ''
       and (a.direction = 'in'::app.msg_direction or a.status <> 'failed'::app.msg_status)
     order by a.created_at desc, a.id desc
     limit 8
  )
  select case when not exists (select 1 from m) then jsonb_build_object('existe', false)
  else jsonb_build_object(
    'existe', true,
    'julgar', exists (select 1 from public.espera_julgamentos j, m
                       where j.message_id = m.id and j.pede_resposta is null and j.julgado_em is null)
              and (select c.arquivada_em from c) is null
              and not exists (select 1 from public.messages o, m
                               where o.conversation_id = m.conversation_id
                                 and o.direction = 'out'::app.msg_direction
                                 and o.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                 and o.status <> 'failed'::app.msg_status
                                 and o.created_at > m.created_at),
    'conversation_id', (select c.id from c),
    'organization_id', (select c.organization_id from c),
    'contact_id', (select c.contact_id from c),
    'telefone', (select c.peer_phone_e164 from c),
    'nome', (select c.peer_nome from c),
    'mensagem', (select m.body from m),
    'antes', coalesce((select jsonb_agg(jsonb_build_object(
                         'quem', case when a.direction = 'in'::app.msg_direction then 'cliente' else 'imova' end,
                         'texto', left(a.body, 400))
                       order by a.created_at, a.id) from antes a), '[]'::jsonb))
  end
$$;
comment on function public.espera_julgar_entrada(uuid) is
  'O que o worker de IA lê para julgar se a mensagem do cliente pede resposta (julgar_despedida, 15/12/2026): a mensagem, as 8 falas de antes e se ainda vale julgar. Só service_role.';
revoke all on function public.espera_julgar_entrada(uuid) from public, anon, authenticated;
grant execute on function public.espera_julgar_entrada(uuid) to service_role;
  $ddl$;

  execute $ddl$
create or replace function public.espera_julgar_gravar(p_mensagem_id uuid, p_pede_resposta boolean,
                                                       p_porque text, p_ai_run_id bigint,
                                                       p_prompt_version text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_pede_resposta is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem_julgamento');
  end if;
  update public.espera_julgamentos
     set pede_resposta = p_pede_resposta,
         porque = left(nullif(btrim(p_porque), ''), 200),
         ai_run_id = p_ai_run_id,
         prompt_version = left(p_prompt_version, 80),
         julgado_em = now()
   where message_id = p_mensagem_id
     and julgado_em is null;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'ja_julgada');
  end if;
  return jsonb_build_object('ok', true);
end $$;
comment on function public.espera_julgar_gravar(uuid, boolean, text, bigint, text) is
  'Grava o julgamento da IA (julgar_despedida, 15/12/2026): pede resposta ou só encerra. Uma vez por mensagem. Só service_role.';
revoke all on function public.espera_julgar_gravar(uuid, boolean, text, bigint, text) from public, anon, authenticated;
grant execute on function public.espera_julgar_gravar(uuid, boolean, text, bigint, text) to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- k. No diário, a tarefa é do Corretor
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
      ('julgar_despedida',    null,     'corretor',   'ver_se_encerrou'),
      ('resumir_passagem',    null,     'funil',      'resumir_passagem'),
      ('identificar_canal',   null,     'funil',      'descobrir_chegada'),
      ('sugerir_nota',        null,     'avaliadora', 'sugerir_nota'),
      ('aconselhar_vendas',   'imovel', 'prospeccao', 'aconselhar_imovel'),
      ('analisar_conversa',   null,     'funil',      'ler_conversa'),
      ('aconselhar_vendas',   null,     'funil',      'sugerir_passo'),
      ('avaliar_atendimento', null,     'avaliadora', 'avaliar_atendimento'),
      ('aprender_acerto',     null,     'avaliadora', 'aprender_acerto'),
      ('avaliar_oportunidade', null,    'oportunidades', 'avaliar_oportunidade'),
      ('montar_publico',      null,     'prospeccao', 'montar_publico'),
      ('carregar_compradoras', null,    'prospeccao', 'carregar_empresas'),
      ('montar_roteiro',      null,     'prospeccao', 'montar_roteiro')
    ) v (purpose, alvo, agente, tarefa)
   where v.purpose = p_purpose and (v.alvo is null or v.alvo = p_alvo)
   order by v.alvo nulls last
   limit 1
$$;
revoke all on function app.diario_tarefa(text, text) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- O relógio
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'espera_julgar_pedir';
    perform cron.schedule('espera_julgar_pedir', '* * * * *', $cron$select app.espera_julgar_pedir()$cron$);
  end if;
end
$imova$;
