-- =====================================================================
-- A pergunta depois das fotos e a hora da janela no aviso de espera
-- (21/12/2026, só na Imova)
--
-- Pedido do dono (21/12/2026): "Pode construir a pergunta depois das fotos e a
-- hora da janela", depois da leitura das conversas da v18.
--
-- 1. A PERGUNTA DEPOIS DAS FOTOS
--    Medido de 18 a 21/12: em 5 das 8 conversas a IA mandou o preço, a pergunta
--    ("Algum lote em especial te interessa?") e só então as 9 fotos do anúncio.
--    No celular do cliente a pergunta fica lá em cima, escondida atrás das fotos.
--    Agora, quando a resposta leva as fotos do anúncio (`fotos_pedidas.pronta`):
--    - `app.ia_atendente_dizer` corta a pergunta do fim numa parte só dela
--      (`app.ia_ritmo_pergunta_final`) e a marca em `ia_ritmo.depois_das_fotos`;
--    - `app.wa_atraso_do_envio`: as fotos não esperam essa parte (esperam as
--      outras, como antes);
--    - `public.wa_saida_proximos`: a parte marcada não sai enquanto houver foto
--      da IA na fila dessa conversa, nem nos 3 s depois da última foto sair
--      (`app.ia_pergunta_espera_as_fotos`); volta para a fila em 3 s
--      (`pgmq.set_vt`, como a janela de horário já fazia, sem contar tentativa).
--      Teto: 3 minutos depois da hora dela, sai de qualquer jeito.
--    Sem pergunta no fim, com link, ritmo desligado ou sem fotos: nada muda.
--
-- 2. A HORA DA JANELA NO AVISO DE ESPERA
--    O Thiago pediu visita no sábado 20/12 18h45; o pedido e 5 avisos chegaram
--    a admins e gestores, e ninguém sabia que às 18h45 de segunda a resposta
--    passaria a exigir modelo pago. O aviso no celular (`app.avisos_push_varrer_espera`)
--    ganha, no fim, " · janela fecha hoje 18h45" (ou "amanhã 09h10", "23/12
--    10h00") ou " · janela de 24 h fechada" (`app.espera_janela_aviso`, pela
--    `conversations.window_expires_at`, a mesma conta do envio).
--
-- ONDE: as funções do ar são lidas com pg_get_functiondef e cada trecho é
-- trocado uma vez (se o trecho não existir, a migração para sem mudar nada).
-- Na KOMUNE nada muda: lá não há ia_ritmo nem a IA que atende.
--
-- COMO DESFAZER
--   Rápido, sem deploy (só a pergunta): update public.ia_ritmo set
--   depois_das_fotos = false where depois_das_fotos; e reaplicar as quatro
--   funções como estavam (cópia das versões do ar em
--   ~/Documents/imova-pergunta-depois-das-fotos-2026-12-21/antes/).
--   Inteiro: depois disso, drop function app.ia_pergunta_espera_as_fotos(uuid),
--   app.ia_ritmo_pergunta_final(text), app.espera_janela_aviso(uuid, timestamptz);
--   alter table public.ia_ritmo drop column depois_das_fotos.
-- =====================================================================

do $imova$
declare
  v_def   text;
  v_novo  text;
  -- Cada trecho trocado tem de existir uma vez só na função do ar; senão a migração para.
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A pergunta depois das fotos é da IA que atende (Imova): nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1a. A marca na parte
  -- -------------------------------------------------------------------
  alter table public.ia_ritmo
    add column if not exists depois_das_fotos boolean not null default false;
  comment on column public.ia_ritmo.depois_das_fotos is
    'A pergunta do fim de uma resposta que leva as fotos do anúncio (21/12/2026): sai só depois da última foto (app.ia_pergunta_espera_as_fotos em public.wa_saida_proximos), e as fotos não a esperam (app.wa_atraso_do_envio).';

  -- -------------------------------------------------------------------
  -- 1b. O corte: a pergunta do fim numa parte só dela
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_ritmo_pergunta_final(p_texto text)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_t     text := btrim(coalesce(p_texto, ''), E' \t\r\n');
  v_m     text[];
  v_resto text;
  v_perg  text;
begin
  if right(v_t, 1) <> '?' then
    return null;
  end if;
  -- O resto termina numa frase (ponto, exclamação, interrogação ou reticências,
  -- com aspas ou parêntese de fecho); a pergunta é a última frase, inteira.
  -- Ponto sem espaço depois ("1.241 m²") não termina frase.
  v_m := regexp_match(v_t, '^(.*[.!?…]["”'')]*)\s+((?:[^.!?…]|[.!?…](?!\s))+\?)$');
  if v_m is null then
    return null;
  end if;
  v_resto := btrim(v_m[1], E' \t\r\n');
  v_perg  := btrim(v_m[2], E' \t\r\n');
  -- Abreviação não termina frase ("Fale com o Dr. Arthur?"): não corta.
  if v_resto ~* '\m(Dr|Dra|Sr|Sra|Srta|Av|Prof|Profa|Eng|Arq|Sto|Sta|Ltda|Cia|Jr|Pç|Pça|Rod|Cond|Ed|Lt|Qd|Km|Nº)\.$' then
    return null;
  end if;
  -- A pergunta começa uma frase e tem mais de uma palavra.
  if v_perg !~ '^[[:upper:]ÁÀÂÃÉÊÍÓÔÕÚÇ¿"“(]' or position(' ' in v_perg) = 0 or v_resto = '' then
    return null;
  end if;
  return array[v_resto, v_perg];
end $$;
$ddl$;
  comment on function app.ia_ritmo_pergunta_final(text) is
    'A IA que atende (21/12/2026): {resto, pergunta} quando o texto termina numa pergunta que é uma frase própria; null quando não termina em pergunta, é uma frase só, ou o corte cairia numa abreviação.';
  revoke all on function app.ia_ritmo_pergunta_final(text) from public, anon, authenticated;

  select pg_get_functiondef('app.ia_atendente_dizer(uuid, uuid, text, text, jsonb, bigint, text)'::regprocedure)
    into v_def;
  if position('depois_das_fotos' in v_def) = 0 then
    v_novo := v_def;
    -- as variáveis
    if (length(v_novo) - length(replace(v_novo, E'  v_pausa    interval;\n', ''))) / length(E'  v_pausa    interval;\n') <> 1 then
      raise exception 'ia_atendente_dizer: o trecho das variáveis não está como esperado';
    end if;
    v_novo := replace(v_novo, E'  v_pausa    interval;\n',
      E'  v_pausa    interval;\n'
      '  -- A pergunta depois das fotos (21/12/2026).\n'
      '  v_corte    text[];\n'
      '  v_depois   boolean := false;\n');
    -- o corte, logo depois de contar as partes
    if (length(v_novo) - length(replace(v_novo, E'  v_n := array_length(v_partes, 1);\n  for v_i in 1 .. v_n loop\n', ''))) / length(E'  v_n := array_length(v_partes, 1);\n  for v_i in 1 .. v_n loop\n') <> 1 then
      raise exception 'ia_atendente_dizer: o trecho das partes não está como esperado';
    end if;
    v_novo := replace(v_novo, E'  v_n := array_length(v_partes, 1);\n  for v_i in 1 .. v_n loop\n',
      E'  -- A pergunta depois das fotos (21/12/2026): a resposta leva as fotos do\n'
      '  -- anúncio e termina numa pergunta? A pergunta vira a última parte, sozinha,\n'
      '  -- e sai depois da última foto (public.wa_saida_proximos).\n'
      '  if coalesce((v_ritmo ->> ''ligado'')::boolean, true)\n'
      '     and coalesce((p_detalhes -> ''fotos_pedidas'' ->> ''pronta'')::boolean, false)\n'
      '     and v_texto !~* ''(https?://|www\\.)'' then\n'
      '    v_corte := app.ia_ritmo_pergunta_final(v_texto);\n'
      '    if v_corte is not null then\n'
      '      v_partes := app.ia_ritmo_partes(v_corte[1], (v_ritmo ->> ''letras_por_parte'')::int,\n'
      '                                      (v_ritmo ->> ''partes_max'')::int) || v_corte[2];\n'
      '      v_depois := true;\n'
      '    end if;\n'
      '  end if;\n'
      '  v_n := array_length(v_partes, 1);\n'
      '  for v_i in 1 .. v_n loop\n');
    -- a marca na linha do ritmo
    if (length(v_novo) - length(replace(v_novo,
          E'      insert into public.ia_ritmo (message_id, conversation_id, resposta_id, parte, de, digitar_s, enviar_em)\n      values (v_msgs[v_i], p_conversation_id, v_resp, v_i, v_n, v_digitar, v_sai);\n', '')))
       / length(E'      insert into public.ia_ritmo (message_id, conversation_id, resposta_id, parte, de, digitar_s, enviar_em)\n      values (v_msgs[v_i], p_conversation_id, v_resp, v_i, v_n, v_digitar, v_sai);\n') <> 1 then
      raise exception 'ia_atendente_dizer: o trecho do ritmo não está como esperado';
    end if;
    v_novo := replace(v_novo,
      E'      insert into public.ia_ritmo (message_id, conversation_id, resposta_id, parte, de, digitar_s, enviar_em)\n      values (v_msgs[v_i], p_conversation_id, v_resp, v_i, v_n, v_digitar, v_sai);\n',
      E'      insert into public.ia_ritmo (message_id, conversation_id, resposta_id, parte, de, digitar_s, enviar_em,\n'
      '                                   depois_das_fotos)\n'
      '      values (v_msgs[v_i], p_conversation_id, v_resp, v_i, v_n, v_digitar, v_sai,\n'
      '              v_depois and v_i = v_n);\n');
    execute v_novo;
  end if;

  -- -------------------------------------------------------------------
  -- 1c. As fotos não esperam a pergunta marcada
  -- -------------------------------------------------------------------
  select pg_get_functiondef('app.wa_atraso_do_envio(uuid)'::regprocedure) into v_def;
  if position('depois_das_fotos' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, E'         and x.created_at <= m.created_at;\n', '')))
       / length(E'         and x.created_at <= m.created_at;\n') <> 1 then
      raise exception 'wa_atraso_do_envio: o trecho da foto não está como esperado';
    end if;
    execute replace(v_def, E'         and x.created_at <= m.created_at;\n',
      E'         and x.created_at <= m.created_at\n'
      '         -- A pergunta depois das fotos (21/12/2026): a foto não a espera.\n'
      '         and not p.depois_das_fotos;\n');
  end if;

  -- -------------------------------------------------------------------
  -- 1d. A pergunta espera a última foto sair
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_pergunta_espera_as_fotos(p_message_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.ia_ritmo p
      join public.messages q on q.id = p.message_id
     where p.message_id = p_message_id
       and p.depois_das_fotos
       -- Teto: 3 minutos depois da hora dela, sai de qualquer jeito.
       and now() < p.enviar_em + interval '3 minutes'
       and exists (
             select 1 from public.messages f
              where f.conversation_id = q.conversation_id
                and f.author_kind = 'bot_ai'
                and f.direction = 'out'::app.msg_direction
                and f.type = 'image'::app.msg_type
                and f.created_at > q.created_at
                and f.created_at < q.created_at + interval '2 minutes'
                and (f.status = 'queued'::app.msg_status
                     -- e 3 s de folga depois da última foto sair
                     or f.sent_at > now() - interval '3 seconds')))
$$;
$ddl$;
  comment on function app.ia_pergunta_espera_as_fotos(uuid) is
    'A pergunta depois das fotos (21/12/2026, Imova): true enquanto a parte marcada em ia_ritmo.depois_das_fotos tem foto da IA da mesma resposta na fila (ou saída há menos de 3 s). Teto de 3 minutos depois de ia_ritmo.enviar_em. Lida por public.wa_saida_proximos.';
  revoke all on function app.ia_pergunta_espera_as_fotos(uuid) from public, anon, authenticated;
  grant execute on function app.ia_pergunta_espera_as_fotos(uuid) to service_role;

  select pg_get_functiondef('public.wa_saida_proximos(integer)'::regprocedure) into v_def;
  if position('ia_pergunta_espera_as_fotos' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, E'    v_msgid := (v_item ->> ''msg_id'')::bigint;\n', '')))
       / length(E'    v_msgid := (v_item ->> ''msg_id'')::bigint;\n') <> 1 then
      raise exception 'wa_saida_proximos: o trecho do item não está como esperado';
    end if;
    execute replace(v_def, E'    v_msgid := (v_item ->> ''msg_id'')::bigint;\n',
      E'    v_msgid := (v_item ->> ''msg_id'')::bigint;\n'
      '\n'
      '    -- A pergunta depois das fotos (21/12/2026, Imova): a pergunta do fim de uma\n'
      '    -- resposta da IA com as fotos do anúncio espera a última foto sair. Volta\n'
      '    -- para a fila em 3 s, como a janela de horário (sem contar tentativa).\n'
      '    if app.ia_pergunta_espera_as_fotos(v_mid) then\n'
      '      perform pgmq.set_vt(''wa_outbound'', v_msgid, 3);\n'
      '      v_recusados := v_recusados || jsonb_build_array(\n'
      '        jsonb_build_object(''message_id'', v_mid, ''motivo'', ''espera_as_fotos'', ''acao'', ''adiado''));\n'
      '      continue;\n'
      '    end if;\n');
  end if;

  -- -------------------------------------------------------------------
  -- 2. A hora da janela no aviso de espera
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.espera_janela_aviso(p_conversa uuid, p_agora timestamptz default now())
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
             when c.window_expires_at <= p_agora then ' · janela de 24 h fechada'
             else ' · janela fecha '
                  || case (c.window_expires_at at time zone 'America/Fortaleza')::date
                            - (p_agora at time zone 'America/Fortaleza')::date
                       when 0 then 'hoje '
                       when 1 then 'amanhã '
                       else to_char(c.window_expires_at at time zone 'America/Fortaleza', 'DD/MM ')
                     end
                  || to_char(c.window_expires_at at time zone 'America/Fortaleza', 'HH24"h"MI')
           end
      from public.conversations c
     where c.id = p_conversa and c.window_expires_at is not null), '')
$$;
$ddl$;
  comment on function app.espera_janela_aviso(uuid, timestamptz) is
    'O fim do aviso de espera (21/12/2026, Imova): " · janela fecha hoje 18h45" (amanhã, ou o dia) ou " · janela de 24 h fechada", pela conversations.window_expires_at, no fuso de Fortaleza; vazio sem janela.';
  revoke all on function app.espera_janela_aviso(uuid, timestamptz) from public, anon, authenticated;

  select pg_get_functiondef('app.avisos_push_varrer_espera(timestamptz)'::regprocedure) into v_def;
  if position('espera_janela_aviso' in v_def) = 0 then
    v_novo := v_def;
    if (length(v_novo) - length(replace(v_novo, E'app.espera_duracao(v_alvo) end as texto\n', '')))
       / length(E'app.espera_duracao(v_alvo) end as texto\n') <> 1 then
      raise exception 'avisos_push_varrer_espera: o trecho do 1º degrau não está como esperado';
    end if;
    v_novo := replace(v_novo, E'app.espera_duracao(v_alvo) end as texto\n',
      E'app.espera_duracao(v_alvo) end\n'
      '             -- A hora da janela (21/12/2026).\n'
      '             || app.espera_janela_aviso(e.conversation_id, p_agora) as texto\n');
    if (length(v_novo) - length(replace(v_novo, E'else ''sem responsável'' end\n', '')))
       / length(E'else ''sem responsável'' end\n') <> 1 then
      raise exception 'avisos_push_varrer_espera: o trecho da gestão não está como esperado';
    end if;
    v_novo := replace(v_novo, E'else ''sem responsável'' end\n',
      E'else ''sem responsável'' end\n'
      '             -- A hora da janela (21/12/2026).\n'
      '             || app.espera_janela_aviso(e.conversation_id, p_agora)\n');
    execute v_novo;
  end if;
end $imova$;
