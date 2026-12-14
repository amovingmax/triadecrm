-- =====================================================================
-- A IA escreve no ritmo de gente (14/12/2026, Imova)
--
-- Pedido do dono: "Ela não pode falar tudo de uma vez e de forma tão rápida.
-- Se a resposta for algo grande ela deve demorar mais para responder, imitar o
-- tempo que uma pessoa escreve, e se for um texto menor, responder mais
-- rápido." Protótipo aprovado no mesmo dia, com os tempos que ele pediu
-- ("pode diminuir um pouco mais o tempo da média e da longa"; "pode construir").
--
-- Medido antes (100 respostas a clientes desde 30/11): uma mensagem só, de 40
-- a 493 letras, sempre uns 32 s depois do cliente, sem "digitando…".
--
-- O QUE MUDA
--   1. Quando a IA começa a pensar (a fila manda a conversa para ela, depois
--      dos 15 s de espera), o cliente vê a mensagem lida e "digitando…".
--   2. A resposta longa vai em até 3 mensagens, cortadas no fim de uma frase
--      (`app.ia_ritmo_partes`): até 180 letras, uma; até 360, duas; acima, três.
--      Endereço não se parte (não há corte dentro de uma palavra), e texto
--      com link vai inteiro. "*Imova:*" só na primeira.
--   3. Cada parte sai no tempo de quem digita: ~6 letras por segundo, com um
--      sorteio de ±15 %, de 5 a 25 s por parte; 2 s entre as partes. A conta da
--      primeira começa na mensagem do cliente + 15 s de espera + 2 s de leitura,
--      então o tempo que a IA levou pensando já conta como digitação. Antes de
--      cada parte, "digitando…" (a Meta mostra por até 25 s).
--   4. Foto que a IA manda depois do texto (a de confirmar e as do anúncio)
--      espera a última parte sair.
--   5. O cliente escreveu (ou alguém do time) antes de uma parte sair: ela não
--      sai (fica "cancelada", como o cancelar da tela), e a IA lê tudo de novo e
--      responde junto. Vale para a resposta simples; a que pediu decisão aos
--      admins, levou fotos ou passou a conversa sai inteira, para não deixar o
--      cliente sem o "vou verificar".
--
-- ONDE
--   - `app.ia_atendente_dizer`, o único caminho de um texto da IA até
--     `messages`, grava as partes e a hora de cada uma em `public.ia_ritmo`.
--   - `app.wa_atraso_do_envio` (a fila de saída já sabia segurar mensagem, era
--     o que fazia a introdução da KOMUNE esperar) segura cada parte até a hora.
--   - `app.ia_atendente_autoriza` (a porteira) aceita cada parte registrada.
--   - `app.ia_atendente_enfileirar`: o "digitando…" do começo, e a parte de uma
--     resposta escrita para uma mensagem mais velha não segura a fila (como já
--     era com a primeira).
--   - gatilho `messages_ia_para_de_escrever`: o item 5.
--
-- AJUSTE SEM DEPLOY: `ia.atendente` → `ritmo` ({"ligado", "letras_por_segundo",
-- "min_s", "max_s", "pausa_s", "leitura_s", "letras_por_parte", "partes_max"}).
-- Sem a chave valem os números acima.
--
-- COMO DESFAZER
--   Rápido, sem deploy: update public.app_settings set value = jsonb_set(value,
--   '{ritmo}', '{"ligado": false}') where key = 'ia.atendente';
--   (uma mensagem só, na hora, como antes; sem "digitando…").
--   Inteiro: recriar as quatro funções como estavam (cópia das versões no ar em
--   ~/Documents/imova-ritmo-humano-2026-12-14/antes/), depois
--   drop trigger messages_ia_para_de_escrever on public.messages;
--   drop function app.ia_ritmo_parar(); drop function app.ia_ritmo_digitando(uuid, timestamptz, text);
--   drop function app.ia_ritmo_digitar_s(text, jsonb); drop function app.ia_ritmo_partes(text, int, int);
--   drop function app.ia_ritmo_config(); drop table public.ia_ritmo;
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A IA que atende é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A hora de cada parte
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.ia_ritmo (
  message_id      uuid primary key references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  resposta_id     uuid not null references public.ia_respostas(id) on delete cascade,
  parte           int not null check (parte >= 1),
  de              int not null check (de >= parte),
  digitar_s       int not null check (digitar_s >= 0),
  enviar_em       timestamptz not null,
  criada_em       timestamptz not null default now()
);
create index if not exists ia_ritmo_conversa_idx on public.ia_ritmo (conversation_id, enviar_em desc);
alter table public.ia_ritmo enable row level security;
drop policy if exists ia_ritmo_select on public.ia_ritmo;
create policy ia_ritmo_select on public.ia_ritmo
  for select to authenticated using ((select app.sees_all()));
comment on table public.ia_ritmo is
  'A IA escreve no ritmo de gente (14/12/2026): cada mensagem de texto da IA que atende, a parte que ela é da resposta, quanto tempo ela "digita" e a hora em que sai. app.wa_atraso_do_envio segura a mensagem na fila até enviar_em.';
$ddl$;

  -- -------------------------------------------------------------------
  -- 2. Os números, sobre os padrões
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_ritmo_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'ligado', true,
           'letras_por_segundo', 6,
           'min_s', 5,
           'max_s', 25,
           'pausa_s', 2,
           'leitura_s', 2,
           'letras_por_parte', 180,
           'partes_max', 3)
      || case when jsonb_typeof(app.ia_atendente_config() -> 'ritmo') = 'object'
              then app.ia_atendente_config() -> 'ritmo' else '{}'::jsonb end
$$;
comment on function app.ia_ritmo_config() is
  'O ritmo da IA que atende (14/12/2026): ia.atendente.ritmo sobre os padrões (6 letras/s, 5 a 25 s por parte, 2 s entre partes, 2 s de leitura, 180 letras por parte, até 3 partes). {"ligado": false} volta à mensagem única e imediata.';
revoke all on function app.ia_ritmo_config() from public, anon, authenticated;
$ddl$;

  -- -------------------------------------------------------------------
  -- 3. Onde cortar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_ritmo_partes(p_texto text, p_por_parte int default 180, p_max int default 3)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_marca  text := chr(1);
  v_t      text := btrim(coalesce(p_texto, ''), E' \t\r\n');
  v_n      int;
  v_unid   text[];
  v_u      text;
  v_total  int := 0;
  v_acum   int := 0;
  v_alvo   numeric;
  v_g      int;
  v_grupos text[];
begin
  if v_t = '' then
    return array[]::text[];
  end if;
  v_n := least(greatest(coalesce(p_max, 3), 1),
               ceil(char_length(v_t)::numeric / greatest(coalesce(p_por_parte, 180), 40))::int);
  if v_n <= 1 or position(v_marca in v_t) > 0 then
    return array[v_t];
  end if;

  -- Fim de frase: ponto, exclamação, interrogação ou reticências (com aspas ou
  -- parêntese de fecho), espaço, e o começo de outra frase. A marca entra
  -- depois do espaço, que fica com a frase de antes e some no corte.
  v_t := regexp_replace(v_t, '([.!?…]+["”'')]*)(\s+)(?=[[:upper:][:digit:]ÁÀÂÃÉÊÍÓÔÕÚÇ"“(*_¿¡-])',
                        '\1\2' || v_marca, 'g');
  -- Abreviação não termina frase ("Dr. Arthur", "Av. Roberto Freire").
  v_t := regexp_replace(v_t,
           '(\m(Dr|Dra|Sr|Sra|Srta|Av|Prof|Profa|Eng|Arq|Sto|Sta|Ltda|Cia|Jr|Pç|Pça|Rod|Cond|Ed|Lt|Qd|Km|Nº)\.\s+)'
           || v_marca, '\1', 'gi');
  -- Quebra de linha também é um lugar de corte.
  v_t := regexp_replace(v_t, '\n(?!' || v_marca || ')', E'\n' || v_marca, 'g');

  v_unid := string_to_array(v_t, v_marca);
  foreach v_u in array v_unid loop
    v_total := v_total + char_length(v_u);
  end loop;
  v_alvo := greatest(v_total, 1)::numeric / v_n;
  v_grupos := array_fill(''::text, array[v_n]);

  -- Cada frase vai para a parte onde cai o meio dela: as partes ficam do mesmo
  -- tamanho, sem pedaço solto no fim.
  foreach v_u in array v_unid loop
    v_g := least(v_n, 1 + floor((v_acum + char_length(v_u) / 2.0) / v_alvo)::int);
    v_grupos[v_g] := v_grupos[v_g] || v_u;
    v_acum := v_acum + char_length(v_u);
  end loop;

  return array(select btrim(g.t, E' \t\r\n')
                 from unnest(v_grupos) with ordinality as g(t, i)
                where btrim(g.t, E' \t\r\n') <> ''
                order by g.i);
end $$;
comment on function app.ia_ritmo_partes(text, int, int) is
  'A IA escreve no ritmo de gente (14/12/2026): o texto em até p_max partes de tamanho parecido, cortadas só no fim de uma frase ou numa quebra de linha. Até p_por_parte letras, uma parte só.';
revoke all on function app.ia_ritmo_partes(text, int, int) from public, anon, authenticated;
$ddl$;

  -- -------------------------------------------------------------------
  -- 4. Quanto tempo ela "digita" uma parte
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_ritmo_digitar_s(p_texto text, p_cfg jsonb)
returns int
language sql
volatile
set search_path = ''
as $$
  -- O sorteio (±15 %) tira o metrônomo: duas respostas do mesmo tamanho não
  -- levam o mesmo tempo.
  select least(greatest(coalesce((p_cfg ->> 'max_s')::int, 25), coalesce((p_cfg ->> 'min_s')::int, 5)),
               greatest(coalesce((p_cfg ->> 'min_s')::int, 5),
                        round(char_length(coalesce(p_texto, ''))
                              / greatest(coalesce((p_cfg ->> 'letras_por_segundo')::numeric, 6), 1)
                              * (0.85 + random() * 0.30))::int))
$$;
comment on function app.ia_ritmo_digitar_s(text, jsonb) is
  'Segundos que a IA leva digitando este texto (14/12/2026): letras / letras_por_segundo, ±15 %, entre min_s e max_s.';
revoke all on function app.ia_ritmo_digitar_s(text, jsonb) from public, anon, authenticated;
$ddl$;

  -- -------------------------------------------------------------------
  -- 5. O "digitando…" marcado para uma hora
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_ritmo_digitando(p_conversation_id uuid, p_quando timestamptz, p_chave text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_wamid text;
begin
  if not app.wa_opcao('mostrar_digitando') then
    return;
  end if;
  -- A Meta mostra os três pontinhos sobre uma mensagem recebida, e por 25 s.
  v_wamid := app.wa_ultima_recebida(p_conversation_id);
  if v_wamid is null then
    return;
  end if;
  -- `pedida_em` é a hora marcada: o worker descarta "digitando…" pedido há
  -- mais de 20 s, e este só passa a valer na hora dele.
  insert into public.wa_acoes (tipo, conversation_id, dados, chave, pedida_em, proxima_em)
  values ('digitando', p_conversation_id, jsonb_build_object('wamid', v_wamid, 'ia_ritmo', true),
          p_chave, greatest(p_quando, now()), greatest(p_quando, now()))
  on conflict (chave) where chave is not null do nothing;
end $$;
comment on function app.ia_ritmo_digitando(uuid, timestamptz, text) is
  'A IA escreve no ritmo de gente (14/12/2026): pede o "digitando…" (e a mensagem lida) do cliente para uma hora marcada; uma vez por chave.';
revoke all on function app.ia_ritmo_digitando(uuid, timestamptz, text) from public, anon, authenticated;
$ddl$;

  -- -------------------------------------------------------------------
  -- 6. A porta de fala grava as partes e a hora de cada uma
  -- -------------------------------------------------------------------
  -- Cópia da versão no ar (20261208210000). Muda do `v_corpo :=` em diante;
  -- antes, só a hora da última mensagem do cliente, lida junto com o id.
  execute $ddl$
create or replace function app.ia_atendente_dizer(
  p_conversation_id uuid, p_em_resposta_a uuid, p_texto text, p_acao text,
  p_detalhes jsonb default '{}'::jsonb, p_ai_run_id bigint default null,
  p_prompt_version text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg      jsonb := app.ia_atendente_config();
  v_ritmo    jsonb := app.ia_ritmo_config();
  v_texto    text := btrim(coalesce(p_texto, ''));
  v_assin    text := nullif(btrim(coalesce(v_cfg ->> 'assinatura', '')), '');
  v_teto     int := greatest(coalesce((v_cfg ->> 'teto_por_hora')::int, 20), 1);
  v_corpo    text;
  v_ultima   uuid;
  v_ultima_em timestamptz;
  v_hora     int;
  v_resp     uuid;
  v_msg      uuid;
  v_partes   text[];
  v_corpos   text[] := '{}';
  v_msgs     uuid[] := '{}';
  v_n        int;
  v_i        int;
  v_digitar  int;
  v_base     timestamptz;
  v_comeca   timestamptz;
  v_sai      timestamptz;
  v_quando   timestamptz;
  v_pausa    interval;
begin
  if p_acao not in ('respondeu', 'passou_para_pessoa', 'marcou_visita', 'anotou', 'enviou_link') then
    raise exception 'ação % não é de quem fala', p_acao using errcode = '22023';
  end if;
  perform 1 from public.conversations where id = p_conversation_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_nao_existe');
  end if;
  if not app.ia_atende(p_conversation_id) then
    return jsonb_build_object('ok', false, 'motivo', 'ia_nao_atende');
  end if;
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;
  if char_length(v_texto) > 1200 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_longo_demais');
  end if;

  -- Chegou mensagem do cliente depois da que ela leu? Então a resposta está
  -- velha: não sai, e a próxima rodada lê tudo de novo.
  select m.id, m.created_at into v_ultima, v_ultima_em from public.messages m
   where m.conversation_id = p_conversation_id
     and m.direction = 'in'::app.msg_direction
     and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
   order by m.created_at desc, m.id desc
   limit 1;
  if p_em_resposta_a is not null and v_ultima is distinct from p_em_resposta_a then
    return jsonb_build_object('ok', false, 'motivo', 'chegou_mensagem_nova');
  end if;
  if p_em_resposta_a is not null and exists (
       select 1 from public.ia_respostas r
        where r.em_resposta_a = p_em_resposta_a and r.message_id is not null) then
    return jsonb_build_object('ok', false, 'motivo', 'ja_respondida');
  end if;

  -- O teto de fala: robô que conversa com robô (aviso automático de outra
  -- empresa) não pode virar pingue-pongue.
  select count(*) into v_hora from public.ia_respostas r
   where r.conversation_id = p_conversation_id and r.message_id is not null
     and r.criada_em > now() - interval '1 hour'
     -- O álbum de fotos conta como uma fala (08/12/2026).
     and coalesce((r.detalhes -> 'album' ->> 'n')::int, 1) = 1;
  if v_hora >= v_teto then
    return jsonb_build_object('ok', false, 'motivo', 'teto_por_hora');
  end if;

  v_corpo := case when v_assin is null then v_texto
                  else '*' || v_assin || ':*' || E'\n' || v_texto end;

  -- O RITMO (14/12/2026). As partes; a assinatura vai só na primeira.
  -- Texto com link (o convite da agenda, um site) vai inteiro: o link não
  -- fica separado da frase que o apresenta.
  v_partes := case when coalesce((v_ritmo ->> 'ligado')::boolean, true)
                        and v_texto !~* '(https?://|www\.)'
                   then app.ia_ritmo_partes(v_texto, (v_ritmo ->> 'letras_por_parte')::int,
                                            (v_ritmo ->> 'partes_max')::int)
                   else array[v_texto] end;
  if coalesce(array_length(v_partes, 1), 0) = 0 then
    v_partes := array[v_texto];
  end if;
  v_n := array_length(v_partes, 1);
  for v_i in 1 .. v_n loop
    v_corpos := v_corpos || case when v_i = 1 and v_assin is not null
                                 then '*' || v_assin || ':*' || E'\n' || v_partes[1]
                                 else v_partes[v_i] end;
  end loop;

  begin
    insert into public.ia_respostas (conversation_id, em_resposta_a, corpo, acao, detalhes,
                                     ai_run_id, prompt_version)
    values (p_conversation_id, p_em_resposta_a, v_corpo, p_acao,
            coalesce(p_detalhes, '{}'::jsonb)
              || case when v_n > 1
                      then jsonb_build_object('ritmo', jsonb_build_object('partes', to_jsonb(v_corpos)))
                      else '{}'::jsonb end,
            p_ai_run_id, p_prompt_version)
    returning id into v_resp;

    -- Uma hora para cada parte, crescente: com o `now()` da transação todas
    -- teriam a mesma, e a conversa no CRM (que ordena pela hora) podia
    -- mostrá-las fora de ordem. A primeira fica com o `now()`, como antes: o
    -- resumo da passagem e a foto contam com isso.
    for v_i in 1 .. v_n loop
      v_quando := now() + make_interval(secs => (v_i - 1) * 0.001);
      insert into public.messages (conversation_id, direction, type, status, body, author_kind, origin,
                                   created_at)
      values (p_conversation_id, 'out'::app.msg_direction, 'text'::app.msg_type,
              'queued'::app.msg_status, v_corpos[v_i], 'bot_ai', 'crm', v_quando)
      returning id into v_msg;
      v_msgs := v_msgs || v_msg;
    end loop;

    update public.ia_respostas set message_id = v_msgs[1] where id = v_resp;
  exception when others then
    -- A porteira recusou (contato suprimido, janela fechada, teto...): nada
    -- sai, e fica o registro do porquê.
    insert into public.ia_respostas (conversation_id, em_resposta_a, corpo, acao, detalhes,
                                     ai_run_id, prompt_version)
    values (p_conversation_id, p_em_resposta_a, left(v_corpo, 1500), 'nao_respondeu',
            coalesce(p_detalhes, '{}'::jsonb)
              || jsonb_build_object('quis', p_acao, 'motivo', 'porteira', 'erro', left(sqlerrm, 300)),
            p_ai_run_id, p_prompt_version);
    return jsonb_build_object('ok', false, 'motivo', 'porteira', 'erro', sqlerrm);
  end;

  -- A hora de cada parte. A conta da primeira começa na mensagem do cliente,
  -- mais a espera da fila e a leitura: o tempo que a IA passou pensando já
  -- conta como digitação. Mensagem velha (a resposta do caderno, horas depois)
  -- ou sem mensagem: começa agora.
  if coalesce((v_ritmo ->> 'ligado')::boolean, true) then
    v_pausa := make_interval(secs => greatest(coalesce((v_ritmo ->> 'pausa_s')::int, 2), 0));
    v_base := case
                when v_ultima_em is null or v_ultima_em < now() - interval '2 minutes' then now()
                else v_ultima_em
                     + make_interval(secs => greatest(coalesce((v_cfg ->> 'espera_seg')::int, 15), 0)
                                             + greatest(coalesce((v_ritmo ->> 'leitura_s')::int, 2), 0))
              end;
    for v_i in 1 .. v_n loop
      v_digitar := app.ia_ritmo_digitar_s(v_partes[v_i], v_ritmo);
      if v_i = 1 then
        v_sai    := greatest(v_base + make_interval(secs => v_digitar), now());
        v_comeca := now();
      else
        v_comeca := v_sai + v_pausa;
        v_sai    := v_comeca + make_interval(secs => v_digitar);
      end if;
      insert into public.ia_ritmo (message_id, conversation_id, resposta_id, parte, de, digitar_s, enviar_em)
      values (v_msgs[v_i], p_conversation_id, v_resp, v_i, v_n, v_digitar, v_sai);
      -- "Digitando…" só se ainda falta escrever (a Meta mostra por até 25 s).
      if v_sai - v_comeca >= interval '3 seconds' then
        perform app.ia_ritmo_digitando(p_conversation_id, v_comeca, 'ia_ritmo:' || v_msgs[v_i]::text);
      end if;
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'message_id', v_msgs[1], 'resposta_id', v_resp,
                            'partes', v_n, 'mensagens', to_jsonb(v_msgs));
end $$;
comment on function app.ia_atendente_dizer(uuid, uuid, text, text, jsonb, bigint, text) is
  'O único caminho de um texto da IA que atende até messages: confere que ela atende a conversa, que não chegou mensagem nova do cliente, que aquela mensagem ainda não foi respondida e o teto por hora; registra em ia_respostas (a prova da porteira) e insere a mensagem assinada, em fila. Desde 14/12/2026 no ritmo de gente: até 3 partes, cada uma com a hora de sair em ia_ritmo e o "digitando…" antes.';
revoke all on function app.ia_atendente_dizer(uuid, uuid, text, text, jsonb, bigint, text) from public, anon, authenticated;
$ddl$;

  -- -------------------------------------------------------------------
  -- 7. A porteira aceita cada parte registrada
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_atendente_autoriza(p_conversation_id uuid, p_body text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (
            select 1 from public.ia_respostas r
             where r.conversation_id = p_conversation_id
               and r.message_id is null
               and r.acao <> 'nao_respondeu'
               and r.corpo = p_body
               and r.criada_em = now())
          -- A foto do álbum (08/12/2026): sem legenda, autorizada pela linha dela,
          -- criada nesta mesma transação por public.ia_atendente_mandar_fotos.
          or (p_body is null and exists (
            select 1 from public.ia_respostas r
             where r.conversation_id = p_conversation_id
               and r.message_id is null
               and r.acao = 'respondeu'
               and r.detalhes ? 'album'
               and r.criada_em = now()))
          -- Uma das partes (14/12/2026): registrada pela mesma linha, nesta transação.
          or (p_body is not null and exists (
            select 1 from public.ia_respostas r
             where r.conversation_id = p_conversation_id
               and r.message_id is null
               and r.acao <> 'nao_respondeu'
               and r.criada_em = now()
               and jsonb_typeof(r.detalhes -> 'ritmo' -> 'partes') = 'array'
               and (r.detalhes -> 'ritmo' -> 'partes') ? p_body)))
     and app.ia_atende(p_conversation_id)
$$;
comment on function app.ia_atendente_autoriza(uuid, text) is
  'A porteira (messages_guard, ramo 2a) deixa sair bot_ai sem rascunho só quando esta função diz sim: corpo registrado em ia_respostas nesta transação (o texto inteiro, uma foto do álbum ou, desde 14/12/2026, uma das partes em detalhes.ritmo.partes), numa conversa em que a IA atende.';
revoke all on function app.ia_atendente_autoriza(uuid, text) from public, anon, authenticated;
$ddl$;

  -- -------------------------------------------------------------------
  -- 8. A fila de saída segura cada parte até a hora dela
  -- -------------------------------------------------------------------
  -- Cópia da versão no ar (20261002230000), com o bloco da IA na frente.
  execute $ddl$
create or replace function app.wa_atraso_do_envio(p_message_id uuid)
returns integer
language plpgsql
-- VOLATILE, e não `stable`: a função SORTEIA, e `stable` enxerga o banco do
-- começo da instrução — não veria a mensagem recém-inserida. (20261002140000)
volatile
security definer
set search_path = ''
as $$
declare
  m        public.messages%rowtype;
  v_codigo text;
  v_chave  text;
  v_cfg    jsonb;
  v_min    int;
  v_max    int;
  v_alvo   int;
  v_passou int;
  v_em     timestamptz;
begin
  select * into m from public.messages where id = p_message_id;
  if not found then
    return 0;
  end if;

  -- A IA escreve no ritmo de gente (14/12/2026). A parte sai na hora dela; a
  -- foto que vem depois do texto espera a última parte (mais 2 s).
  if m.author_kind = 'bot_ai' then
    select p.enviar_em into v_em from public.ia_ritmo p where p.message_id = m.id;
    if v_em is null then
      select max(p.enviar_em) + interval '2 seconds' into v_em
        from public.ia_ritmo p
        join public.messages x on x.id = p.message_id
       where p.conversation_id = m.conversation_id
         and x.status = 'queued'::app.msg_status
         and x.created_at <= m.created_at;
    end if;
    if v_em is not null then
      return greatest(ceil(extract(epoch from (v_em - now())))::int, 0);
    end if;
  end if;

  if m.template_id is null then
    return 0;
  end if;

  select t.template_code into v_codigo from public.message_templates t where t.id = m.template_id;
  v_chave := case v_codigo
               when 'GEN-SYS-INTRO'   then 'introducao_atraso_s'
               when 'GEN-SYS-TUDOBEM' then 'tudo_bem_atraso_s'
             end;
  -- Todo o resto sai sem atraso: cumprimento de campanha, texto de gente,
  -- confirmação de opt-out. Segurar resposta humana seria mentira ao contrário.
  if v_chave is null then
    return 0;
  end if;

  v_cfg := coalesce((select value -> v_chave from public.app_settings where key = 'atendimento'),
                    '{}'::jsonb);
  v_min := greatest(coalesce((v_cfg ->> 'min')::int, 0), 0);
  v_max := greatest(coalesce((v_cfg ->> 'max')::int, 0), v_min);
  if v_max = 0 then
    return 0;
  end if;

  v_alvo   := v_min + floor(random() * (v_max - v_min + 1))::int;
  -- O que já passou desde que a mensagem nasceu: o que o lead sente é o tempo
  -- total, não o tempo de fila.
  v_passou := floor(extract(epoch from (now() - m.created_at)))::int;
  return greatest(v_alvo - v_passou, 0);
end $$;
comment on function app.wa_atraso_do_envio(uuid) is
  'Segundos a segurar esta mensagem na fila. A IA que atende (14/12/2026): cada parte até ia_ritmo.enviar_em, e a foto dela até a última parte sair. Modelos: GEN-SYS-TUDOBEM (atendimento.tudo_bem_atraso_s) e GEN-SYS-INTRO (atendimento.introducao_atraso_s), descontado o tempo que já passou desde que a mensagem nasceu. Todo o resto sai sem atraso.';
$ddl$;

  -- -------------------------------------------------------------------
  -- 9. A fila da IA: "digitando…" ao começar, e as partes não seguram a fila
  -- -------------------------------------------------------------------
  -- Cópia da versão no ar (20261203190000). Muda: (a) a parte de uma resposta
  -- escrita para uma mensagem mais velha conta como a primeira, que já contava;
  -- (b) ao mandar a conversa para a IA, o "digitando…".
  execute $ddl$
create or replace function app.ia_atendente_enfileirar(p_limite int default 20)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg    jsonb := app.ia_atendente_config();
  v_espera interval := make_interval(secs => greatest(coalesce((v_cfg ->> 'espera_seg')::int, 15), 5));
  v_espera_cumprimento interval :=
    make_interval(secs => greatest(coalesce((v_cfg ->> 'espera_cumprimento_seg')::int, 35),
                                   coalesce((v_cfg ->> 'espera_seg')::int, 15), 5));
  v_ritmo  boolean := coalesce((app.ia_ritmo_config() ->> 'ligado')::boolean, true);
  v_freio  jsonb;
  v_n      int := 0;
  x        record;
  v_r      jsonb;
begin
  if not coalesce((v_cfg ->> 'ligada')::boolean, false) then
    return 0;
  end if;

  for x in
    select c.id as conversation_id, u.id as message_id, u.body, u.type
      from public.conversations c
      -- A última mensagem DO CLIENTE (antes: a última da conversa).
      cross join lateral (
        select m.id, m.body, m.type, m.created_at
          from public.messages m
         where m.conversation_id = c.id
           and m.direction = 'in'::app.msg_direction
           and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
         order by m.created_at desc, m.id desc
         limit 1) u
     where c.last_inbound_at > now() - interval '24 hours'
       and c.channel = 'whatsapp'::app.channel
       and c.bloqueada_em is null
       and u.created_at <= now() - case when u.type = 'text'::app.msg_type and app.ia_so_cumprimento(u.body)
                                        then v_espera_cumprimento else v_espera end
       and not exists (select 1 from public.ia_respostas r where r.em_resposta_a = u.id)
       -- Depois dela, só pode haver resposta da IA que não a leu (escrita para
       -- uma mensagem mais velha). Qualquer outra saída, e a fila não mexe.
       and not exists (
             select 1 from public.messages o
              where o.conversation_id = c.id
                and o.direction = 'out'::app.msg_direction
                and o.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                and o.created_at >= u.created_at
                and not (o.author_kind = 'bot_ai' and (
                      exists (
                        select 1 from public.ia_respostas r
                          join public.messages t on t.id = r.em_resposta_a
                         where r.message_id = o.id
                           and t.created_at < u.created_at)
                      -- As outras partes da mesma resposta (14/12/2026).
                      or exists (
                        select 1 from public.ia_ritmo p
                          join public.ia_respostas r on r.id = p.resposta_id
                          join public.messages t on t.id = r.em_resposta_a
                         where p.message_id = o.id
                           and t.created_at < u.created_at))))
       and app.ia_atende(c.id)
     order by u.created_at
     limit greatest(coalesce(p_limite, 20), 1)
  loop
    -- Quer corretor: avisa e passa na hora.
    if x.type = 'text'::app.msg_type and app.ia_pediu_corretor(x.body) then
      v_r := public.ia_atendente_passar(x.conversation_id, x.message_id, null,
                                        'o cliente pediu para falar com um corretor', null, 'regra');
      v_n := v_n + 1;
      continue;
    end if;

    v_freio := app.ia_pode_gastar('draft_reply');
    if not coalesce((v_freio ->> 'pode')::boolean, false) then
      v_r := public.ia_atendente_passar(x.conversation_id, x.message_id, null,
                                        'o orçamento de IA do mês chegou ao limite', null, 'regra');
      v_n := v_n + 1;
      continue;
    end if;

    perform app.esteira_enfileirar('ai_jobs',
              jsonb_build_object('purpose', 'draft_reply',
                                 'conversation_id', x.conversation_id,
                                 'message_id', x.message_id),
              'draft_reply:atender:' || x.message_id::text);
    -- A IA começou a ler: a mensagem fica lida e o cliente vê "digitando…"
    -- (uma vez por mensagem; a fila passa de novo a cada 10 s).
    if v_ritmo then
      perform app.ia_ritmo_digitando(x.conversation_id, now(), 'ia_lendo:' || x.message_id::text);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.ia_atendente_enfileirar(int) is
  'A fila da IA que atende (Imova): conversas em que a IA atende, cuja última mensagem do cliente está parada há espera_seg (só cumprimento: espera_cumprimento_seg) e ainda sem resposta. Desde 03/12/2026 a mensagem que chegou por baixo de uma resposta da IA (escrita para uma mensagem mais velha) também entra; desde 14/12/2026, também por baixo das outras partes dela, e a IA mostra "digitando…" ao começar. Pedido de corretor passa por regra; orçamento no limite passa para gente. Agendada pelo seed da Imova (bloco 12h).';
revoke all on function app.ia_atendente_enfileirar(int) from public, anon, authenticated;
$ddl$;

  -- -------------------------------------------------------------------
  -- 10. O cliente escreveu no meio: a IA para de escrever
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_ritmo_parar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ia_atende boolean;
begin
  if new.direction = 'in'::app.msg_direction then
    if new.type in ('reaction'::app.msg_type, 'system'::app.msg_type) then
      return null;
    end if;
  elsif new.author_kind is distinct from 'human' then
    return null;
  end if;
  -- O caminho comum (nada esperando para sair) não passa daqui.
  if not exists (select 1 from public.ia_ritmo p
                  where p.conversation_id = new.conversation_id
                    and p.enviar_em > now() - interval '1 minute') then
    return null;
  end if;
  v_ia_atende := new.direction = 'in'::app.msg_direction and app.ia_atende(new.conversation_id);

  with paradas as (
    update public.messages m
       set status       = 'failed'::app.msg_status,
           error_code   = 'cancelada',
           error_detail = case when new.direction = 'in'::app.msg_direction
                               then 'A IA parou de escrever: o cliente mandou mensagem antes de esta parte sair, e a próxima resposta dela leva tudo em conta.'
                               else 'A IA parou de escrever: alguém do time respondeu antes de esta parte sair.' end,
           failed_at    = now(),
           apagada_em   = now()
      from public.ia_ritmo p
      join public.ia_respostas r on r.id = p.resposta_id
     where p.message_id = m.id
       and p.conversation_id = new.conversation_id
       and m.status = 'queued'::app.msg_status
       and (new.direction = 'out'::app.msg_direction
            -- Do cliente: só a resposta simples, e só se a IA vai responder de
            -- novo. A que pediu decisão, levou fotos ou passou a conversa sai
            -- inteira: o "vou verificar" não pode sumir.
            or (v_ia_atende
                and r.acao = 'respondeu'
                and not (r.detalhes ?| array['decisao_pedida', 'fotos_pedidas', 'foto_pedida'])))
    returning m.id
  )
  update public.wa_acoes a
     set estado = 'descartada', feita_em = now(), erro = 'a_ia_parou_de_escrever'
    from paradas
   where a.chave = 'ia_ritmo:' || paradas.id::text
     and a.estado = 'pendente';
  return null;
end $$;
comment on function app.ia_ritmo_parar() is
  'A IA escreve no ritmo de gente (14/12/2026): mensagem do cliente (ou de alguém do time) cancela as partes da IA que ainda não saíram, e o "digitando…" delas. Do cliente, só na resposta simples e quando a IA vai responder de novo.';
revoke all on function app.ia_ritmo_parar() from public, anon, authenticated;
drop trigger if exists messages_ia_para_de_escrever on public.messages;
create trigger messages_ia_para_de_escrever after insert on public.messages
  for each row execute function app.ia_ritmo_parar();
$ddl$;
end $imova$;
