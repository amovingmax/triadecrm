-- =====================================================================
-- O Funil não esquece o que o cliente contou (Imova, 01/12/2026)
-- =====================================================================
-- Etapa 2 do Funil, parte 1. A leitura do cliente (`leitura-do-cliente`) vê só
-- as mensagens novas e recebe o perfil anterior; a regra 8 do prompt manda
-- devolver "só o que mudou ou ficou mais preciso". Mas `app.ia_gravar_ficha`
-- montava `ficha_da_conversa.dados_extraidos` do zero a cada leitura: o que a
-- leitura não repetia sumia. Em 01/12, 40 das 69 informações que os clientes
-- deram tinham sumido, em 19 das 27 conversas (o imóvel de interesse, 15 vezes).
-- O Corretor recebe esse perfil como "o que já se sabe dele"; a tela do
-- cliente, os relatórios e o conselho também o leem.
--
-- O QUE MUDA:
--   * na leitura do cliente, o campo que a leitura não devolve continua o mesmo;
--     o que ela devolve troca (o vazio não apaga o que já se sabia);
--   * quem volta depois de mais de 28 dias sem escrever recomeça do zero, como a
--     temperatura do Funil (20261130180000);
--   * o que sumiu volta, tirado das leituras guardadas em `ai_runs` (a mais
--     recente de cada campo). Essas leituras guardam a etiqueta da mensagem
--     (m1, m2...), não o id: o item recuperado fica com `message_id` nulo e
--     `recuperado_de` = o id da leitura. Quem lê o perfil usa só o `valor`.
--     A recuperação fica em `app.ficha_recuperar_perfil()`, chamada aqui uma vez.
--     A recuperação não mexe em `updated_at`: a próxima ação da IA
--     (`app.proxima_acao_da_ia`) usa essa data como a do fato.
--
-- O QUE NÃO MUDA: o prompt, o modelo, o resto da ficha (resumo, sinais,
-- temperatura, compromissos, sugestões de campo) e a leitura de outros prompts.
-- Nada chama a IA, manda mensagem ou muda negócio. Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.ia_gravar_ficha` da 20260917110000 (é a que
-- estava no ar) e apagar `app.ficha_recuperar_perfil()`. Para tirar o que foi
-- recuperado:
--   update public.ficha_da_conversa f
--      set dados_extraidos = (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
--                               from jsonb_each(f.dados_extraidos) e
--                              where not (e.value ? 'recuperado_de'))
--    where exists (select 1 from jsonb_each(f.dados_extraidos) e where e.value ? 'recuperado_de');
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A leitura do cliente é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function app.ia_gravar_ficha(p_conversation_id uuid, p_saida jsonb, p_ai_run_id bigint default null::bigint, p_prompt_version text default null::text, p_ate_message_id uuid default null::uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_conversa public.conversations%rowtype;
  v_ultima   uuid;
  v_ultima_em timestamptz;
  v_tem_novidade boolean;
  v_sinais   jsonb;
  v_dados    jsonb;
  v_perfil_antes jsonb;
  v_lida_antes   timestamptz;
  v_corte    timestamptz;
  v_novos    int := 0;
  v_cumpridos int := 0;
  v_sugestoes int := 0;
  v_descartados int := 0;
  v_liga_sugestao boolean;
  v_item     jsonb;
  v_msg      uuid;
begin
  select * into v_conversa from public.conversations where id = p_conversation_id;
  if not found then
    raise exception 'conversa % não existe', p_conversation_id using errcode = '22023';
  end if;

  -- Quem fecha a janela é a mensagem que a análise leu. Sem ela (chamada antiga
  -- ou worker que não a informou), vale a última da conversa.
  select m.id, m.created_at into v_ultima, v_ultima_em
    from public.messages m
   where m.conversation_id = p_conversation_id
     and (p_ate_message_id is null or m.id = p_ate_message_id)
   order by m.created_at desc, m.id desc
   limit 1;

  -- ----- os sinais, um a um -----
  v_sinais := '[]'::jsonb;
  for v_item in select * from jsonb_array_elements(coalesce(p_saida -> 'sinais', '[]'::jsonb)) loop
    v_msg := app.ia_uuid(v_item ->> 'messageId');
    if not app.ia_mensagem_da_conversa(v_msg, p_conversation_id) then
      v_descartados := v_descartados + 1;
      continue;
    end if;
    v_sinais := v_sinais || jsonb_build_array(jsonb_build_object(
      'tipo',       v_item ->> 'tipo',
      'polaridade', v_item ->> 'polaridade',
      'forca',      v_item ->> 'forca',
      'message_id', v_msg,
      'trecho',     left(coalesce(v_item ->> 'trecho', ''), 120)
    ));
  end loop;

  -- ----- os dados extraídos -----
  v_dados := '{}'::jsonb;
  for v_item in select * from jsonb_array_elements(coalesce(p_saida -> 'dadosExtraidos', '[]'::jsonb)) loop
    v_msg := app.ia_uuid(v_item ->> 'messageId');
    if not app.ia_mensagem_da_conversa(v_msg, p_conversation_id) then
      v_descartados := v_descartados + 1;
      continue;
    end if;
    v_dados := v_dados || jsonb_build_object(v_item ->> 'campo', jsonb_build_object(
      'valor',      left(coalesce(v_item ->> 'valor', ''), 200),
      'confianca',  (v_item ->> 'confianca')::numeric,
      'message_id', v_msg
    ));
  end loop;

  -- O perfil da leitura do cliente (Imova) se soma ao que já se sabia: a leitura
  -- vê só as mensagens novas e devolve só o que mudou (regra 8 do prompt), e o
  -- campo que ela não devolve continua o mesmo. O campo que ela devolve troca,
  -- menos o que vem vazio: vazio não apaga o que o cliente já contou. Quem volta
  -- depois de mais de 28 dias sem escrever recomeça do zero, como a temperatura
  -- do Funil.
  if p_prompt_version like 'leitura-do-cliente@%' then
    select f.dados_extraidos, f.analisada_em into v_perfil_antes, v_lida_antes
      from public.ficha_da_conversa f
     where f.conversation_id = p_conversation_id
       for update;
    select max(x.em) filter (where x.anterior is not null and x.em - x.anterior > interval '28 days')
      into v_corte
      from (select m.created_at as em, lag(m.created_at) over (order by m.created_at, m.id) as anterior
              from public.messages m
             where m.conversation_id = p_conversation_id
               and m.direction = 'in'::app.msg_direction
               and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
               and m.created_at <= coalesce(v_ultima_em, now())) x;
    if jsonb_typeof(v_perfil_antes) = 'object' and (v_corte is null or v_lida_antes >= v_corte) then
      v_dados := v_perfil_antes || coalesce((
        select jsonb_object_agg(e.key, e.value)
          from jsonb_each(v_dados) e
         where nullif(btrim(coalesce(e.value ->> 'valor', '')), '') is not null
            or nullif(btrim(coalesce(v_perfil_antes -> e.key ->> 'valor', '')), '') is null), '{}'::jsonb);
    end if;
  end if;

  -- ----- a ficha -----
  insert into public.ficha_da_conversa as f (
    conversation_id, organization_id, resumo, intencao, score_intencao, motivo, sentimento,
    sinais, objecoes, alertas, dados_extraidos, proxima_acao, proxima_acao_em, confianca,
    dados_insuficientes, ultima_mensagem_analisada, analisada_em, analises_incrementais,
    prompt_version, ai_run_id, updated_at
  )
  values (
    p_conversation_id, v_conversa.organization_id,
    left(p_saida ->> 'resumo', 600), p_saida ->> 'intencao',
    (p_saida ->> 'scoreIntencao')::smallint, left(p_saida ->> 'motivo', 280),
    p_saida ->> 'sentimento', v_sinais,
    coalesce((select array_agg(v) from jsonb_array_elements_text(coalesce(p_saida -> 'objecoes', '[]'::jsonb)) as v), '{}'),
    coalesce((select array_agg(v) from jsonb_array_elements_text(coalesce(p_saida -> 'alertas',  '[]'::jsonb)) as v), '{}'),
    v_dados,
    left(p_saida -> 'proximaAcao' ->> 'descricao', 200),
    app.ia_prazo(p_saida -> 'proximaAcao' ->> 'prazo'),
    (p_saida ->> 'confianca')::numeric,
    coalesce((p_saida ->> 'dadosInsuficientes')::boolean, true),
    v_ultima, coalesce(v_ultima_em, now()), 1, p_prompt_version, p_ai_run_id, now()
  )
  on conflict (conversation_id) do update set
    organization_id = excluded.organization_id,
    resumo = excluded.resumo, intencao = excluded.intencao,
    score_intencao = excluded.score_intencao, motivo = excluded.motivo,
    sentimento = excluded.sentimento, sinais = excluded.sinais,
    objecoes = excluded.objecoes, alertas = excluded.alertas,
    dados_extraidos = excluded.dados_extraidos,
    proxima_acao = excluded.proxima_acao, proxima_acao_em = excluded.proxima_acao_em,
    confianca = excluded.confianca, dados_insuficientes = excluded.dados_insuficientes,
    ultima_mensagem_analisada = excluded.ultima_mensagem_analisada,
    analisada_em = excluded.analisada_em,
    analises_incrementais = f.analises_incrementais + 1,
    prompt_version = excluded.prompt_version, ai_run_id = excluded.ai_run_id,
    updated_at = now();

  -- ----- os compromissos novos -----
  for v_item in select * from jsonb_array_elements(coalesce(p_saida -> 'compromissosNovos', '[]'::jsonb)) loop
    v_msg := app.ia_uuid(v_item ->> 'messageId');
    if not app.ia_mensagem_da_conversa(v_msg, p_conversation_id) then
      v_descartados := v_descartados + 1;
      continue;
    end if;
    -- A mesma promessa, achada de novo na análise seguinte, não vira uma segunda
    -- linha: análise incremental relê mensagem que já foi lida.
    if exists (
      select 1 from public.compromissos_da_conversa c
       where c.conversation_id = p_conversation_id
         and c.message_id = v_msg
         and lower(c.o_que) = lower(left(v_item ->> 'oQue', 280))
    ) then
      continue;
    end if;
    insert into public.compromissos_da_conversa
      (conversation_id, organization_id, quem, o_que, prazo, message_id)
    values (p_conversation_id, v_conversa.organization_id,
            case when v_item ->> 'quem' = 'equipe' then 'equipe' else 'parceiro' end,
            left(v_item ->> 'oQue', 280), app.ia_prazo(v_item ->> 'prazo'), v_msg);
    v_novos := v_novos + 1;
  end loop;

  -- ----- os compromissos cumpridos -----
  for v_item in select * from jsonb_array_elements(coalesce(p_saida -> 'compromissosCumpridos', '[]'::jsonb)) loop
    v_msg := app.ia_uuid(v_item ->> 'messageId');
    if not app.ia_mensagem_da_conversa(v_msg, p_conversation_id) then
      v_descartados := v_descartados + 1;
      continue;
    end if;
    update public.compromissos_da_conversa
       set status = 'cumprido', cumprido_message_id = v_msg, cumprido_em = now(), updated_at = now()
     where id = app.ia_uuid(v_item ->> 'id')
       and conversation_id = p_conversation_id
       and status = 'aberto';
    if found then v_cumpridos := v_cumpridos + 1; end if;
  end loop;

  -- ----- as sugestões de campo -----
  select coalesce((value -> 'modulos' ->> 'sugestoes_de_campo')::boolean, false)
    into v_liga_sugestao
    from public.app_settings where key = 'ia.crm_inteligente';

  if coalesce(v_liga_sugestao, false) and v_conversa.organization_id is not null then
    for v_item in select * from jsonb_array_elements(coalesce(p_saida -> 'dadosExtraidos', '[]'::jsonb)) loop
      v_msg := app.ia_uuid(v_item ->> 'messageId');
      continue when v_msg is null;
      -- Só campo que o CRM não sabe, e só o que a tela sabe mostrar. Campo cheio
      -- não vira sugestão nem para conferência: a IA não discute com gente.
      if not app.ia_campo_vazio(v_conversa.organization_id, v_item ->> 'campo') then
        continue;
      end if;
      if exists (
        select 1 from public.sugestoes_de_campo s
         where s.entidade = 'organization' and s.entidade_id = v_conversa.organization_id
           and s.campo = v_item ->> 'campo' and s.status = 'pendente'
      ) then
        continue;
      end if;
      insert into public.sugestoes_de_campo
        (conversation_id, organization_id, entidade, entidade_id, campo, valor, confianca, message_id)
      values (p_conversation_id, v_conversa.organization_id, 'organization',
              v_conversa.organization_id, v_item ->> 'campo',
              left(v_item ->> 'valor', 500),
              least(1, greatest(0, coalesce((v_item ->> 'confianca')::numeric, 0))), v_msg);
      v_sugestoes := v_sugestoes + 1;
    end loop;
  end if;

  -- ----- a conversa sai da fila, se não houver novidade -----
  -- Mensagem que chegou depois do que foi lido mantém a conversa pendente: ela
  -- abre a janela seguinte em vez de morrer entre uma análise e outra.
  select exists (
    select 1 from public.messages m
     where m.conversation_id = p_conversation_id
       and (m.created_at, m.id) > (coalesce(v_ultima_em, now()),
                                   coalesce(v_ultima, '00000000-0000-0000-0000-000000000000'::uuid))
  ) into v_tem_novidade;

  update public.conversations
     set ia_analisada_em = coalesce(v_ultima_em, now()),
         ia_pendente_desde = case when v_tem_novidade then ia_pendente_desde else null end,
         updated_at = now()
   where id = p_conversation_id;

  return jsonb_build_object(
    'gravada', true,
    'compromissos_novos', v_novos,
    'compromissos_cumpridos', v_cumpridos,
    'sugestoes', v_sugestoes,
    'evidencias_descartadas', v_descartados,
    'janela_fechada_em', v_ultima_em,
    'chegou_mensagem_nova', v_tem_novidade
  );
end $$
  $ddl$;

  execute $ddl$
comment on function app.ia_gravar_ficha(uuid, jsonb, bigint, text, uuid) is
  'Grava a saída de ficha-da-conversa@v1 numa transação só, conferindo cada evidência contra as mensagens da própria conversa: o que apontar para mensagem que não é desta conversa é descartado e contado. Não move etapa, não escreve em campo de gente e não aplica sugestão nenhuma. Na leitura do cliente (Imova), o perfil se soma ao anterior: o campo que a leitura não devolve continua; quem volta depois de mais de 28 dias sem escrever recomeça do zero (01/12/2026).';
  $ddl$;

  -- O que sumiu volta: a leitura mais recente de cada campo, desde que o cliente
  -- voltou (se voltou depois de mais de 28 dias). Só entra o campo que a ficha
  -- não tem (ou tem vazio): o que está nela é o da última leitura. Fica numa
  -- função para o teste provar a regra; rodar de novo não traz nada repetido.
  execute $ddl$
create or replace function app.ficha_recuperar_perfil()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  with corte as (
    select f.conversation_id,
           (select max(x.em)
              from (select m.created_at as em, lag(m.created_at) over (order by m.created_at, m.id) as anterior
                      from public.messages m
                     where m.conversation_id = f.conversation_id
                       and m.direction = 'in'::app.msg_direction
                       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)) x
             where x.anterior is not null and x.em - x.anterior > interval '28 days') as corte
      from public.ficha_da_conversa f
     where f.prompt_version like 'leitura-do-cliente@%'
       and jsonb_typeof(f.dados_extraidos) = 'object'
  ), achados as (
    select distinct on (a.conversation_id, d ->> 'campo')
           a.conversation_id,
           d ->> 'campo' as campo,
           jsonb_build_object(
             'valor',         left(btrim(d ->> 'valor'), 200),
             'confianca',     case when d ->> 'confianca' ~ '^[0-9]+(\.[0-9]+)?$'
                                   then least(1, (d ->> 'confianca')::numeric) end,
             'message_id',    null,
             'recuperado_de', a.id) as item
      from public.ai_runs a
      join corte c on c.conversation_id = a.conversation_id
      cross join lateral jsonb_array_elements(
             case when jsonb_typeof(a.output -> 'dadosExtraidos') = 'array'
                  then a.output -> 'dadosExtraidos' else '[]'::jsonb end) d
     where a.prompt_version like 'leitura-do-cliente@%'
       and a.status = 'ok'
       and (c.corte is null or a.created_at >= c.corte)
       -- A etiqueta (m1, m2...) é o que o modelo devolveu; outra coisa o banco
       -- já tinha descartado.
       and coalesce(d ->> 'messageId', '') ~ '^m[0-9]+$'
       and nullif(btrim(coalesce(d ->> 'campo', '')), '') is not null
       and nullif(btrim(coalesce(d ->> 'valor', '')), '') is not null
     order by a.conversation_id, d ->> 'campo', a.created_at desc, a.id desc
  ), por_conversa as (
    select h.conversation_id, jsonb_object_agg(h.campo, h.item) as recuperados
      from achados h
      join public.ficha_da_conversa f on f.conversation_id = h.conversation_id
     where nullif(btrim(coalesce(f.dados_extraidos -> h.campo ->> 'valor', '')), '') is null
     group by h.conversation_id
  )
  update public.ficha_da_conversa f
     set dados_extraidos = f.dados_extraidos || p.recuperados
    from por_conversa p
   where p.conversation_id = f.conversation_id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
  $ddl$;
  execute $ddl$
comment on function app.ficha_recuperar_perfil() is
  'Devolve ao perfil da leitura do cliente (Imova) o que as leituras guardadas em ai_runs acharam e a ficha perdeu antes de 01/12/2026. Não mexe em updated_at. Devolve quantas fichas mudaram.';
  $ddl$;
  execute $ddl$ revoke all on function app.ficha_recuperar_perfil() from public, anon, authenticated, service_role $ddl$;

  perform app.ficha_recuperar_perfil();
end
$imova$;
