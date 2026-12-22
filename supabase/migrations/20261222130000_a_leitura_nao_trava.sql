-- =====================================================================
-- A leitura dos clientes não trava mais (22/12/2026)
-- =====================================================================
-- Medido em produção (Imova) em 22/12: a leitura que preenche a ficha e a
-- temperatura de cada cliente parou em 20/12. Havia 33 conversas pendentes; as 20
-- mais antigas não tinham nada para ler (a última mensagem era foto ou documento)
-- ou já tinham falhado naquela janela. Como a rodada pega sempre as 20 mais
-- antigas, as 13 novas nunca chegaram à vez. Quem escreveu desde então ficou sem
-- ficha e com temperatura "frio", e o aviso de cliente quente não saiu.
--
-- O QUE MUDA
--   1. Só entra na rodada a conversa que tem TEXTO (ou transcrição) depois do que
--      já foi lido, e cuja janela ainda não foi para a fila. Vaga nenhuma fica
--      presa. A regra do que é "depois do lido" é a mesma de `app.ia_entrada_da_ficha`.
--      A mensagem da fila leva a `chave`: falha passageira ganha as 3 tentativas que a
--      esteira já dá às outras tarefas (antes, a primeira falha matava a janela).
--   2. A janela passa a ser identificada pelo que a leitura enxerga (`app.ia_chave_da_janela`).
--      Efeito bom: o áudio transcrito DEPOIS da leitura abre janela nova (antes,
--      só na mensagem seguinte). Quem está preso ganha uma tentativa nova, uma vez.
--   3. Ao gravar a ficha, só conta como novidade o que dá para ler (texto,
--      transcrição, ou áudio ainda sem transcrição). Foto não segura a marca.
--   4. Limpa, uma vez, a marca de quem não tem nada para ler.
--   5. Só na Imova: um vigia. Se 3 ou mais conversas esperam leitura há mais de 2 h
--      e nenhuma ficha foi gravada nesse tempo, abre UMA tarefa para um admin.
--      Sem push, sem mensagem.
--
-- Vale nas duas empresas (a fila é a mesma), menos o vigia. Não toca no WhatsApp.
-- CUSTO: nada nesta migração. Publicada na Imova, as conversas paradas são lidas
-- (cerca de US$ 0,001 cada, medido em dezembro).
-- ORDEM: publicar o worker de IA ANTES desta migração. Ele traz o conserto da data
-- que parecia telefone (a janela do Thiago), e cada janela só tem uma tentativa.
--
-- COMO DESFAZER: reaplicar as duas funções da 20260917100000 e a
-- `app.ia_gravar_ficha` da 20261201140000; `select cron.unschedule('ia_leitura_vigiar')`;
-- `drop function app.ia_leitura_vigiar()`, `app.ia_tem_o_que_ler(uuid)`, `app.ia_chave_da_janela(uuid)`.
-- =====================================================================

-- 1. O que há para ler ------------------------------------------------------
create or replace function app.ia_tem_o_que_ler(p_conversation_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(m.created_at)
    from public.messages m
    left join public.ficha_da_conversa f on f.conversation_id = m.conversation_id
   where m.conversation_id = p_conversation_id
     and coalesce(m.body, m.transcript) is not null
     and (f.analisada_em is null
          or (m.created_at, m.id) > (f.analisada_em,
                coalesce(f.ultima_mensagem_analisada, '00000000-0000-0000-0000-000000000000'::uuid)))
$$;
comment on function app.ia_tem_o_que_ler(uuid) is
  'A hora da última mensagem com texto (ou transcrição) que a leitura ainda não leu; nulo quando não há nada para ler. A mesma janela de app.ia_entrada_da_ficha (22/12/2026).';
revoke all on function app.ia_tem_o_que_ler(uuid) from public, anon, authenticated;

create or replace function app.ia_chave_da_janela(p_conversation_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- Quantas mensagens legíveis e a hora da última: só a hora não basta (duas
  -- mensagens na mesma transação têm a mesma).
  select p_conversation_id::text || ':t'
      || coalesce((select count(*)::text || '@' || max(m.created_at)::text
                     from public.messages m
                    where m.conversation_id = p_conversation_id
                      and coalesce(m.body, m.transcript) is not null), 'vazia')
$$;
comment on function app.ia_chave_da_janela(uuid) is
  'A chave da janela de leitura de uma conversa, pelo que a leitura enxerga (22/12/2026).';
revoke all on function app.ia_chave_da_janela(uuid) from public, anon, authenticated;

create or replace function app.ia_conversas_para_analisar(p_limite int default 20)
returns table (conversation_id uuid, pendente_desde timestamptz, mensagens_novas int)
language sql
stable
security definer
set search_path = ''
as $$
  with cfg as (
    select coalesce((value -> 'ficha' ->> 'debounce_min')::int, 10) as debounce_min,
           coalesce((value -> 'ficha' ->> 'teto_min')::int, 30)     as teto_min,
           coalesce(value -> 'ficha' -> 'numeros_internos', '[]'::jsonb) as internos,
           coalesce((value -> 'modulos' ->> 'ficha')::boolean, false)    as ligado
      from public.app_settings where key = 'ia.crm_inteligente'
  )
  select c.id, c.ia_pendente_desde,
         (select count(*)::int from public.messages m
           where m.conversation_id = c.id
             and (c.ia_analisada_em is null or m.created_at > c.ia_analisada_em))
    from public.conversations c, cfg
   where cfg.ligado
     and c.ia_pendente_desde is not null
     -- parou de falar há tempo suficiente...
     and (c.last_message_at <= now() - make_interval(mins => cfg.debounce_min)
          -- ...ou está numa conversa contínua e já passou do teto sem análise.
          or c.ia_pendente_desde <= now() - make_interval(mins => cfg.teto_min))
     -- número do próprio time não vira ficha.
     and not (cfg.internos ? c.peer_phone_e164)
     -- 22/12/2026: tem o que ler, e esta janela ainda não foi para a fila. Sem isto,
     -- 20 conversas sem nada para ler ocupavam todas as vagas da rodada.
     and app.ia_tem_o_que_ler(c.id) is not null
     and not exists (select 1 from public.ingest_dedup d
                      where d.queue = 'ai_jobs'
                        and d.idempotency_key = 'analisar_conversa:' || app.ia_chave_da_janela(c.id)
                        and (d.msg_id is not null or d.processed_at is not null))
   order by c.ia_pendente_desde
   limit greatest(1, least(p_limite, 100))
$$;

-- 2. As duas funções grandes: só o trecho que muda ----------------------------
do $m$
declare
  v text;
  v_antes text;
begin
  -- a) enfileirar: a chave pelo que a leitura enxerga.
  v := pg_get_functiondef('app.ia_enfileirar_analises(int)'::regprocedure);
  v_antes := v;
  v := regexp_replace(v,
         'v_conversa::text \|\| '':'' \|\|\s+coalesce\(\(select count\(\*\)::text \|\| ''@'' \|\| max\(m\.created_at\)::text\s+from public\.messages m where m\.conversation_id = v_conversa\), ''vazia''\)\);',
         'app.ia_chave_da_janela(v_conversa));');
  if v = v_antes then
    raise exception 'app.ia_enfileirar_analises mudou: o trecho da chave não foi achado';
  end if;
  v_antes := v;
  v := replace(v, $a$jsonb_build_object('conversation_id', v_conversa),$a$,
                  $b$jsonb_build_object('conversation_id', v_conversa, 'chave', app.ia_chave_da_janela(v_conversa)),$b$);
  if v = v_antes then
    raise exception 'app.ia_enfileirar_analises mudou: o trecho do trabalho não foi achado';
  end if;
  execute v;

  -- b) gravar: foto sozinha não é novidade; áudio sem transcrição ainda é.
  v := pg_get_functiondef('app.ia_gravar_ficha(uuid, jsonb, bigint, text, uuid)'::regprocedure);
  v_antes := v;
  v := replace(v,
$a$                                   coalesce(v_ultima, '00000000-0000-0000-0000-000000000000'::uuid))
  ) into v_tem_novidade;$a$,
$b$                                   coalesce(v_ultima, '00000000-0000-0000-0000-000000000000'::uuid))
       -- 22/12/2026: só o que a leitura enxerga (ou vai enxergar, no áudio que
       -- espera a transcrição). Foto ou documento sozinho não segura a marca.
       and (coalesce(m.body, m.transcript) is not null or m.type = 'audio'::app.msg_type)
  ) into v_tem_novidade;$b$);
  if v = v_antes then
    raise exception 'app.ia_gravar_ficha mudou: o trecho da novidade não foi achado';
  end if;
  execute v;
end $m$;

-- 3. A marca de quem não tem nada para ler ------------------------------------
update public.conversations c
   set ia_pendente_desde = null
 where c.ia_pendente_desde is not null
   and app.ia_tem_o_que_ler(c.id) is null
   and not exists (select 1 from public.messages m
                    where m.conversation_id = c.id
                      and m.type = 'audio'::app.msg_type
                      and coalesce(m.body, m.transcript) is null
                      and m.created_at > coalesce(c.ia_analisada_em, '-infinity'::timestamptz));

-- 4. O vigia, só na Imova -----------------------------------------------------
do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'KOMUNE: o vigia da leitura é só da Imova';
    return;
  end if;

  execute $ddl$
    create or replace function app.ia_leitura_vigiar(p_agora timestamptz default now())
    returns uuid
    language plpgsql
    security definer
    set search_path = ''
    as $f$
    declare
      v_n     int;
      v_desde timestamptz;
      v_dono  uuid;
      v_task  uuid;
      v_titulo constant text := 'A leitura dos clientes parou';
    begin
      if not coalesce((select (s.value -> 'modulos' ->> 'ficha')::boolean
                         from public.app_settings s where s.key = 'ia.crm_inteligente'), false) then
        return null;
      end if;
      select count(*), min(x.em) into v_n, v_desde
        from (select app.ia_tem_o_que_ler(c.id) as em
                from public.conversations c
                left join public.app_settings s on s.key = 'ia.crm_inteligente'
               where c.ia_pendente_desde is not null
                 and not (coalesce(s.value -> 'ficha' -> 'numeros_internos', '[]'::jsonb) ? c.peer_phone_e164)
                 -- Quem pediu para sair não é lido, e não é leitura parada.
                 and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
                 -- A janela que já teve a vez e falhou conta só no dia em que falhou.
                 and not exists (select 1 from public.ingest_dedup d
                                  where d.queue = 'ai_jobs'
                                    and d.idempotency_key = 'analisar_conversa:' || app.ia_chave_da_janela(c.id)
                                    and d.processed_at < p_agora - interval '24 hours')) x
       where x.em < p_agora - interval '2 hours';
      -- Uma ou duas podem ser um caso difícil; três sem nenhuma ficha gravada é parada.
      if v_n < 3
         or exists (select 1 from public.ficha_da_conversa f where f.updated_at > p_agora - interval '2 hours')
         or exists (select 1 from public.tasks t
                     where t.title like v_titulo || '%' and t.origin = 'system'
                       and (t.status in ('todo'::app.task_status, 'doing'::app.task_status)
                            or t.created_at > p_agora - interval '20 hours')) then
        return null;
      end if;
      select p.id into v_dono from public.profiles p
       where p.is_active and p.role = 'admin' order by p.created_at limit 1;
      if v_dono is null then
        return null;
      end if;
      insert into public.tasks (title, kind, due_at, assignee_id, origin, priority)
      values (v_titulo || ': ' || v_n || ' conversas esperam desde '
                || to_char(v_desde at time zone 'America/Fortaleza', 'DD/MM "às" HH24:MI')
                || '. Sem ela, cliente novo fica sem ficha e sem temperatura. Avisar quem cuida do CRM.',
              'other'::app.task_kind, p_agora, v_dono, 'system', 1)
      returning id into v_task;
      return v_task;
    end $f$
  $ddl$;
  execute $ddl$ comment on function app.ia_leitura_vigiar(timestamptz) is
    'Abre uma tarefa para um admin quando 3 ou mais conversas esperam a leitura há mais de 2 h e nenhuma ficha foi gravada nesse tempo. No máximo uma por dia; sem push e sem mensagem (22/12/2026).' $ddl$;
  execute $ddl$ revoke all on function app.ia_leitura_vigiar(timestamptz) from public, anon, authenticated $ddl$;
  -- De hora em hora, das 8h às 18h de Fortaleza, de segunda a sexta.
  perform cron.schedule('ia_leitura_vigiar', '5 11-21 * * 1-5', 'select app.ia_leitura_vigiar()');
end $imova$;
