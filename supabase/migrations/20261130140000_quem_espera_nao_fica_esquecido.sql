-- =====================================================================
-- Quem espera a nossa resposta não fica esquecido (Imova, 30/11/2026)
--
-- Pedido do dono em 30/11/2026: "Corrija os erros que ficaram pendentes".
--
-- O CASO. Em 30/11, às 9h56, um cliente perguntou sobre a casa da Av. Estrela
-- do Mar. A IA disse "Vou verificar e te retorno" e pediu a decisão aos admins.
-- O aviso saiu uma vez, ninguém respondeu, e às 13h06 ele ainda esperava.
-- Quatro falhas, a mesma causa: o sistema tratava a promessa da IA como resposta.
--
--   1. O AVISO DE DECISÃO SAÍA UMA VEZ SÓ. Agora há lembrete a cada admin ativo,
--      em minutos de expediente: aos 10, 30 e 60, e depois de hora em hora, até
--      alguém responder (`app.avisos_push_varrer_lembretes`). No computador, o
--      cartão abre e toca de novo a cada lembrete (`lembrete` em
--      `public.ia_decisoes_abertas`), para quem não tem celular registrado.
--   2. O CLIENTE NÃO SABIA DE NADA (parte do item 24 da entrevista de 24/11:
--      "2 h úteis: 1 mensagem de espera"). Com 2 h de expediente sem nenhuma fala
--      nossa, a IA diz UMA vez que ainda está verificando
--      (`app.ia_decisoes_avisar_espera`, pg_cron de minuto em minuto). Sai por
--      `app.ia_decisao_falar`, com a porteira de sempre. Recusada (janela
--      fechada, por exemplo), fica o motivo e não há nova tentativa.
--   3. O ALERTA DE ESPERA (15 min e 1 h) NÃO SAÍA QUANDO A IA PASSAVA A CONVERSA:
--      a fala da passagem contava como resposta. Em 24/11, às 17h49, um cliente
--      pediu uma visita, a IA disse "te retorno pra combinarmos" e, até 30/11,
--      não havia mensagem nossa nem alerta de espera nessa conversa.
--      `app.esperas_de_resposta` não conta mais essa fala. A decisão aberta
--      continua fora dessa conta: quem cuida dela é o lembrete, e contar nos
--      dois avisaria em dobro. (O "Resposta atrasada" de 24 h, dividido com a
--      KOMUNE, não muda aqui e ainda conta a fala da passagem.)
--   4. A RETOMADA AUTOMÁTICA PODIA CHAMAR QUEM ESPERAVA UMA DECISÃO, como se ele
--      tivesse parado de responder (a do cliente de 30/11 estava marcada para
--      01/12, às 8h). `app.ia_retomada_impedimento` devolve
--      'esperando_decisao' enquanto houver decisão aberta ou em consulta.
--
-- O lembrete e a mensagem PARAM quando: um admin decide ou vai consultar o
-- proprietário (o cliente já foi avisado), alguém da equipe escreve na conversa,
-- ou ela é concluída ou bloqueada. Fora do expediente (`primeira_resposta`)
-- nada disto sai, e o tempo não conta. O primeiro aviso segue na hora.
--
-- Para mudar os tempos, sem deploy, no banco da Imova:
--   update public.app_settings
--      set value = value || '{"minutos": [5, 15, 60], "cliente_min": 90}'::jsonb
--    where key = 'ia.decisao_lembrete';
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: select cron.unschedule('ia_decisoes_espera'); reaplicar
-- `app.avisos_push_varrer_decisoes` e `public.ia_decisoes_abertas` da
-- 20261125200000, `app.esperas_de_resposta` da 20261111200000 e
-- `app.ia_retomada_impedimento` da 20261125150000; drop das funções
-- `app.ia_decisoes_avisar_espera`, `app.avisos_push_varrer_lembretes`,
-- `app.ia_decisoes_esperando`, `app.ia_decisao_lembrete_numero`,
-- `app.ia_decisao_lembrete_config`, `app.ia_decisao_aviso` e
-- `app.ia_decisao_texto_da_espera`; apagar a chave `ia.decisao_lembrete`. As
-- colunas `espera_*` de `ia_decisoes` podem ficar.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O lembrete da decisão é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. Os tempos e o registro da mensagem de espera
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_decisoes
  add column if not exists espera_em timestamptz,
  add column if not exists espera_mensagem_id uuid references public.messages (id) on delete set null,
  add column if not exists espera_motivo text check (espera_motivo is null or char_length(espera_motivo) <= 300);
comment on column public.ia_decisoes.espera_em is
  'Quando a IA tentou dizer ao cliente que ainda está verificando (30/11/2026). Uma tentativa por decisão: espera_mensagem_id é a mensagem que saiu; espera_motivo, por que não saiu.';

insert into public.app_settings (key, value, description)
values ('ia.decisao_lembrete',
        '{"minutos": [10, 30, 60], "depois_a_cada": 60, "cliente_min": 120}'::jsonb,
        'A decisão que a IA pediu e ninguém respondeu (30/11/2026), em minutos de expediente: quando os admins recebem cada lembrete (minutos), de quanto em quanto depois do último (depois_a_cada) e quando a IA diz ao cliente que ainda está verificando (cliente_min).')
on conflict (key) do nothing;

create or replace function app.ia_decisao_lembrete_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select '{"minutos": [10, 30, 60], "depois_a_cada": 60, "cliente_min": 120}'::jsonb
         || coalesce((select s.value from public.app_settings s where s.key = 'ia.decisao_lembrete'), '{}'::jsonb)
$$;
revoke all on function app.ia_decisao_lembrete_config() from public, anon, authenticated;

-- Quantos lembretes já valem com tantos minutos de espera (10, 30, 60, 120...).
create or replace function app.ia_decisao_lembrete_numero(p_minutos numeric) returns integer
language sql stable security definer set search_path = '' as $$
  with cfg as (
    select x.c, greatest(coalesce((x.c ->> 'depois_a_cada')::numeric, 60), 1) as cada
      from (select app.ia_decisao_lembrete_config() as c) x
  ),
  degraus as (
    select m.v::numeric as minuto
      from cfg cross join lateral jsonb_array_elements_text(cfg.c -> 'minutos') as m (v)
  )
  select ((select count(*) from degraus d where p_minutos >= d.minuto)
          + coalesce((select floor(greatest(p_minutos - max(d.minuto), 0) / (select cada from cfg))
                        from degraus d), 0))::integer
$$;
revoke all on function app.ia_decisao_lembrete_numero(numeric) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. As decisões que ainda esperam de verdade
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisoes_esperando(p_agora timestamptz default now())
returns table (id uuid, conversation_id uuid, minutos numeric, minutos_sem_fala numeric, lembrete integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.conversation_id, t.minutos,
         app.minutos_no_expediente(greatest(d.criado_em, f.em), p_agora),
         app.ia_decisao_lembrete_numero(t.minutos)
    from public.ia_decisoes d
    join public.conversations c on c.id = d.conversation_id
   cross join lateral (select app.minutos_no_expediente(d.criado_em, p_agora) as minutos) t
   -- A última vez que falamos com o cliente (a IA pode ter respondido outra coisa).
   cross join lateral (
     select max(m.created_at) as em
       from public.messages m
      where m.conversation_id = d.conversation_id
        and m.direction = 'out'::app.msg_direction
        and m.status <> 'failed'::app.msg_status
        and m.created_at <= p_agora
   ) f
   where d.situacao = 'aberta'
     and d.criado_em <= p_agora
     and c.arquivada_em is null
     and c.bloqueada_em is null
     -- Alguém da equipe escreveu depois: o cliente já está sendo atendido.
     and not exists (
       select 1 from public.messages m
        where m.conversation_id = d.conversation_id
          and m.direction = 'out'::app.msg_direction
          and m.author_kind = 'human'
          and m.type <> 'template'::app.msg_type
          and m.status <> 'failed'::app.msg_status
          and m.created_at > d.criado_em
          and m.created_at <= p_agora)
$$;
comment on function app.ia_decisoes_esperando(timestamptz) is
  'As decisões abertas que ainda esperam um admin (Imova, 30/11/2026): sem consulta ao proprietário, sem mensagem da equipe depois, conversa não concluída nem bloqueada. minutos = expediente desde o pedido; minutos_sem_fala = desde a nossa última mensagem; lembrete = quantos lembretes já valem.';
revoke all on function app.ia_decisoes_esperando(timestamptz) from public, anon, authenticated;

-- O texto do aviso: o mesmo no primeiro e nos lembretes.
create or replace function app.ia_decisao_aviso(p_id uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when d.tipo = 'proposta'
              then 'Proposta: ' || coalesce(app.nome_da_conversa(d.conversation_id), 'um cliente')
                   || ' oferece ' || app.ia_decisao_reais(d.valor_proposto)
                   || coalesce(' por ' || regexp_replace(app.visita_pedido_imovel(d.anuncio_id), '^(o|a) ', ''), '')
                   || coalesce(' (anunciado por ' || app.ia_decisao_reais(d.valor_anunciado) || ')', '')
              else 'Pergunta de ' || coalesce(app.nome_da_conversa(d.conversation_id), 'um cliente')
                   || ': “' || d.pergunta || '”' end
    from public.ia_decisoes d
   where d.id = p_id
$$;
revoke all on function app.ia_decisao_aviso(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. O lembrete no celular
  -- -------------------------------------------------------------------
  execute $ddl$
-- Uma linha por decisão, admin e número do lembrete (a chave única impede repetir).
-- Quem estava atrasado (rodada parada, publicação) recebe só o lembrete atual.
create or replace function app.avisos_push_varrer_lembretes(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  -- Fora do expediente o tempo não anda, e ninguém é chamado.
  if app.minutos_no_expediente(p_agora - interval '1 minute', p_agora) <= 0 then
    return 0;
  end if;
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select t.id, 'decisao_pedida', 'decisao_lembrete:' || e.id || ':' || t.id || ':' || e.lembrete,
         left('Cliente esperando desde '
              || to_char(d.criado_em at time zone 'America/Fortaleza',
                         case when (d.criado_em at time zone 'America/Fortaleza')::date
                                   = (p_agora at time zone 'America/Fortaleza')::date
                              then 'HH24:MI' else 'DD/MM HH24:MI' end)
              || ' · ' || app.ia_decisao_aviso(d.id), 240),
         app.caminho_da_conversa(d.conversation_id),
         d.conversation_id
    from app.ia_decisoes_esperando(p_agora) e
    join public.ia_decisoes d on d.id = e.id
   cross join public.team_directory t
   where e.lembrete > 0
     and t.is_active and t.role = 'admin'
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
comment on function app.avisos_push_varrer_lembretes(timestamptz) is
  'O lembrete da decisão sem resposta (Imova, 30/11/2026), para cada admin ativo, só no expediente: aos 10, 30 e 60 minutos e depois de hora em hora (app_settings ia.decisao_lembrete), até alguém responder. Chamada por app.avisos_push_varrer_decisoes.';
revoke all on function app.avisos_push_varrer_lembretes(timestamptz) from public, anon, authenticated;

create or replace function app.avisos_push_varrer_decisoes()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
  v_l integer := 0;
begin
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select t.id, 'decisao_pedida', 'decisao_pedida:' || d.id || ':' || t.id,
         left(app.ia_decisao_aviso(d.id), 240),
         app.caminho_da_conversa(d.conversation_id),
         d.conversation_id
    from public.ia_decisoes d
   cross join public.team_directory t
   where d.situacao = 'aberta'
     and d.criado_em > now() - interval '2 minutes'
     and t.is_active and t.role = 'admin'
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  -- Um erro no lembrete não pode levar junto o primeiro aviso.
  begin v_l := app.avisos_push_varrer_lembretes(now());
  exception when others then raise warning 'avisos_push_varrer_lembretes: %', sqlerrm; end;
  return v_n + coalesce(v_l, 0);
end $$;
comment on function app.avisos_push_varrer_decisoes() is
  'Rodada dos avisos (Imova, 25/11/2026): um aviso "Proposta" ou "Pergunta" para cada admin ativo, por decisão que a IA pediu nos últimos 2 minutos, e, desde 30/11/2026, os lembretes das que ninguém respondeu. O toque abre a conversa.';
revoke all on function app.avisos_push_varrer_decisoes() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O cartão do computador sabe de cada lembrete
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisoes_abertas()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_admin() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', d.id,
             'conversa_id', d.conversation_id,
             'cliente', app.nome_da_conversa(d.conversation_id),
             'primeiro_nome', app.ia_decisao_primeiro_nome(d.conversation_id),
             'caminho', app.caminho_da_conversa(d.conversation_id),
             'tipo', d.tipo,
             'situacao', d.situacao,
             'pergunta', d.pergunta,
             'resposta_da_ia', d.resposta_da_ia,
             'sugestoes', d.sugestoes,
             'imovel_codigo', d.imovel_codigo,
             'imovel', app.visita_pedido_imovel(d.anuncio_id),
             'titulo', app.visita_pedido_titulo(d.anuncio_id),
             'area', (select a.area_total from public.anuncios a where a.id = d.anuncio_id),
             'valor_anunciado', d.valor_anunciado,
             'valor_proposto', d.valor_proposto,
             'consultando_por', (select t.full_name from public.team_directory t where t.id = d.consultando_por),
             'consultando_em', d.consultando_em,
             -- 30/11/2026: quantos lembretes já valem (0 = nenhum). A tela toca de novo a cada um.
             'lembrete', coalesce((select e.lembrete from app.ia_decisoes_esperando(now()) e where e.id = d.id), 0),
             'criado_em', d.criado_em) order by d.criado_em)
      from public.ia_decisoes d
     where d.situacao in ('aberta', 'consultando')), '[]'::jsonb);
end $$;
comment on function public.ia_decisoes_abertas() is
  'As decisões que a IA pediu e esperam um admin (Imova, 25/11/2026), da mais antiga à mais nova, abertas ou consultando o proprietário. lembrete (30/11/2026) = quantos lembretes já valem; a tela toca de novo a cada um. Só admin; para os outros, lista vazia.';
revoke all on function public.ia_decisoes_abertas() from public, anon;
grant execute on function public.ia_decisoes_abertas() to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A IA diz ao cliente, uma vez, que ainda está verificando
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisao_texto_da_espera(p_nome text) returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_nome), '') || ', ainda', 'Ainda')
         || ' estou verificando. Assim que eu tiver a resposta, te retorno por aqui.'
$$;
revoke all on function app.ia_decisao_texto_da_espera(text) from public, anon, authenticated;

create or replace function app.ia_decisoes_avisar_espera(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_min numeric := greatest(coalesce((app.ia_decisao_lembrete_config() ->> 'cliente_min')::numeric, 120), 1);
  d     record;
  v_r   jsonb;
  v_ok  boolean;
  v_n   integer := 0;
begin
  if app.minutos_no_expediente(p_agora - interval '1 minute', p_agora) <= 0 then
    return 0;
  end if;
  for d in
    select x.id, x.conversation_id
      from public.ia_decisoes x
      join app.ia_decisoes_esperando(p_agora) e on e.id = x.id
     where x.espera_em is null
       and e.minutos_sem_fala >= v_min
       -- Uma por dia na conversa, mesmo que a pergunta nova substitua a anterior.
       and not exists (select 1 from public.ia_decisoes o
                        where o.conversation_id = x.conversation_id
                          and o.espera_em > p_agora - interval '24 hours')
       -- O cliente acabou de escrever: a IA está respondendo, e as duas falas se cruzariam.
       and not exists (select 1 from public.messages m
                        where m.conversation_id = x.conversation_id
                          and m.direction = 'in'::app.msg_direction
                          and m.created_at > p_agora - interval '5 minutes'
                          and m.created_at <= p_agora)
     order by x.criado_em
       for update of x skip locked
  loop
    begin
      v_r := app.ia_decisao_falar(d.conversation_id,
                                  app.ia_decisao_texto_da_espera(app.ia_decisao_primeiro_nome(d.conversation_id)),
                                  null, jsonb_build_object('decisao', d.id, 'espera', true),
                                  null, 'espera-da-decisao');
    exception when others then
      v_r := jsonb_build_object('ok', false, 'erro', sqlerrm);
    end;
    v_ok := coalesce((v_r ->> 'ok')::boolean, false);
    update public.ia_decisoes
       set espera_em = p_agora,
           espera_mensagem_id = case when v_ok then (v_r ->> 'message_id')::uuid end,
           espera_motivo = case when not v_ok
                                then left(coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada'), 300) end
     where id = d.id;
    if v_ok then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
comment on function app.ia_decisoes_avisar_espera(timestamptz) is
  'A mensagem de espera (Imova, 30/11/2026): com 2 h de expediente (cliente_min) sem decisão e sem fala nossa, a IA diz ao cliente que ainda está verificando. Uma tentativa por decisão e uma por dia na conversa, só no expediente, pela porteira de sempre; se não sai, o motivo fica em espera_motivo. Chamada pelo pg_cron a cada minuto.';
revoke all on function app.ia_decisoes_avisar_espera(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O alerta de espera não conta a fala da passagem como resposta
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.esperas_de_resposta(p_agora timestamptz default now())
returns table (conversation_id uuid, organization_id uuid, assignee_id uuid,
               desde timestamptz, minutos numeric)
language sql
stable
security definer
set search_path = ''
as $$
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
           and r.type <> 'template'::app.msg_type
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
      -- A primeira mensagem do cliente depois da resposta e da conclusão.
      cross join lateral (
        select min(m.created_at) as desde
          from public.messages m
         where m.conversation_id = c.id
           and m.direction = 'in'::app.msg_direction
           and m.created_at <= p_agora
           and m.type <> 'reaction'::app.msg_type
           and coalesce(m.tipo_na_meta, '') <> 'request_welcome'
           and m.created_at > greatest(coalesce(resp.em, '-infinity'::timestamptz),
                                       coalesce(concl.em, '-infinity'::timestamptz))
      ) x
  )
  select e.id, e.organization_id, e.assignee_id, e.desde,
         app.minutos_no_expediente(e.desde, p_agora)
    from com_espera e
   where e.desde is not null
     and app.wa_motivo_de_recusa(e.organization_id, e.contact_id, e.peer_phone_e164) is null
$$;
comment on function app.esperas_de_resposta(timestamptz) is
  'As conversas em que o cliente espera resposta (11/11/2026): a última palavra é dele e ninguém do time (gente ou IA que atende; modelo, mensagem que falhou e, desde 30/11/2026, a fala da IA ao passar a conversa não contam) respondeu depois. desde = a primeira mensagem dele depois da última resposta e da última conclusão (reação e abertura do chat não contam); minutos = minutos de expediente até p_agora. Fora: concluída/arquivada, bloqueada, suprimida ou apagada, conversa de teste da IA. Só a Imova.';
revoke all on function app.esperas_de_resposta(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. A retomada não chama quem espera uma decisão
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_retomada_impedimento(p_conversation_id uuid, p_ancora timestamptz default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c        public.conversations%rowtype;
  v_motivo text;
  v_fichas uuid[];
begin
  if not coalesce((app.ia_retomada_config() ->> 'ligada')::boolean, false) then
    return 'retomada_desligada';
  end if;
  select * into c from public.conversations where id = p_conversation_id;
  if not found then
    return 'conversa_inexistente';
  end if;
  if c.channel <> 'whatsapp'::app.channel then
    return 'nao_e_whatsapp';
  end if;
  if c.arquivada_em is not null then
    return 'conversa_concluida';
  end if;
  if c.last_inbound_at is null then
    return 'o_cliente_nunca_escreveu';
  end if;
  if p_ancora is not null and c.last_inbound_at is distinct from p_ancora then
    return 'o_cliente_respondeu';
  end if;
  -- Silêncio é a Imova ter falado por último. Cliente que falou por último
  -- espera a IA que atende (ou se despediu, e ela ficou quieta).
  if not exists (select 1 from public.messages m
                  where m.conversation_id = c.id
                    and m.direction = 'out'::app.msg_direction
                    and m.status <> 'failed'::app.msg_status
                    and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                    and m.created_at > c.last_inbound_at) then
    return 'o_cliente_falou_por_ultimo';
  end if;
  -- Só se retoma a conversa que a IA atendeu: ela respondeu o cliente depois da
  -- última mensagem dele (a mensagem automática da casa não conta).
  if app.ia_retomada_inicio(c.id) is null then
    return 'a_ia_nao_respondeu_o_cliente';
  end if;
  -- Ligada, não bloqueada, robô não pausado, não parada, não passada, ninguém
  -- do time escreveu, e no treino só a do treino e as de teste.
  if not app.ia_atende(c.id) then
    return 'a_ia_nao_atende';
  end if;
  -- 30/11/2026: quem espera uma decisão nossa não é quem parou de responder.
  if exists (select 1 from public.ia_decisoes d
              where d.conversation_id = c.id and d.situacao in ('aberta', 'consultando')) then
    return 'esperando_decisao';
  end if;
  v_motivo := app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164);
  if v_motivo is not null then
    return v_motivo;
  end if;
  if to_regclass('public.atitudes') is not null then
    select case when a.etiqueta = 'nao_contatar' then 'nao_contatar'
                when a.etiqueta = 'sem_interesse' or a.marcada = 'sem_interesse' then 'cliente_sem_interesse' end
      into v_motivo
      from public.atitudes a where a.conversation_id = c.id;
    if v_motivo is not null then
      return v_motivo;
    end if;
  end if;
  v_fichas := array(select app.ia_retomada_fichas(c.id));
  if exists (select 1 from public.deals d
              where d.organization_id = any(v_fichas)
                and ((d.status = 'won'::app.deal_status and d.won_at >= c.last_inbound_at)
                     or (d.status = 'lost'::app.deal_status and d.lost_at >= c.last_inbound_at))) then
    return 'negocio_fechado';
  end if;
  if app.ia_retomada_tem_visita(c.id, c.last_inbound_at) then
    return 'visita_marcada';
  end if;
  if exists (select 1 from public.ia_retomadas r
              where r.conversation_id = c.id and r.ancora_em = c.last_inbound_at and r.encerra)
     or exists (select 1 from public.ia_retomada_leituras l
                 where l.conversation_id = c.id and l.ancora_em = c.last_inbound_at and l.situacao = 'encerra') then
    return 'a_ia_encerrou';
  end if;
  return null;
end $$;
comment on function app.ia_retomada_impedimento(uuid, timestamptz) is
  'Por que a retomada não pode seguir nesta conversa agora (retomada_desligada, conversa_concluida, o_cliente_respondeu, o_cliente_falou_por_ultimo, a_ia_nao_atende, esperando_decisao, supressão de app.wa_motivo_de_recusa, nao_contatar, cliente_sem_interesse, negocio_fechado, visita_marcada, a_ia_encerrou...), ou null.';
revoke all on function app.ia_retomada_impedimento(uuid, timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 8. O relógio da mensagem de espera
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('ia_decisoes_espera', '* * * * *', $cron$select app.ia_decisoes_avisar_espera()$cron$);
  end if;
end
$imova$;
