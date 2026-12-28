-- =====================================================================
-- A resposta espera o cliente: o aviso de decisão com a janela fechada
-- (Imova, 28/12/2026)
-- =====================================================================
-- O caso (28/12): o Cleyton perguntou no domingo, 10:30, se podia pôr adesivo na
-- fachada. A resposta foi escrita no aviso na segunda, 13:21; a janela de 24 h
-- tinha fechado às 10:30 e a Meta recusou. A tela disse "A IA vai responder o
-- cliente", o aviso sumiu, e o cliente ficou sem a resposta. Pedido do dono:
-- "sim, pode corrigir o aviso de decisões da Imova".
--
-- O QUE MUDA:
--   1. Janela fechada: a resposta (sugerida, escrita, aceitar, recusar, outro
--      valor) fica GUARDADA em `ia_decisoes` em vez de ser recusada. Nada é
--      mandado, nenhum modelo, nenhum custo.
--   2. O cliente escreveu (gatilho `messages_resposta_guardada`): a resposta sai
--      na hora, pela porteira de sempre.
--        * só um cumprimento ("Boa tarde"): a resposta guardada é a resposta a
--          ele, e a IA não fala em cima;
--        * trouxe assunto: sai a guardada, e a IA responde a mensagem nova também.
--      Não sai se ele pediu para sair, se alguém da equipe já escreveu a ele
--      (o cumprimento não conta) ou depois de 7 dias (como na mensagem ao lote).
--      Recusada pela porteira: continua guardada para a próxima mensagem dele.
--   3. "Vou consultar o proprietário" com a janela fechada: a consulta vale, e a
--      tela diz que o cliente não foi avisado.
--   4. "Já coloquei no caderno" com a janela fechada: recusa ('janela_fechada').
--      Antes a IA gastava uma leitura para ser recusada e o aviso voltava.
--   5. O cumprimento da equipe ("Boa tarde!", modelo) não conta mais como
--      "alguém já respondeu" no "Já coloquei no caderno".
--   6. O cliente manda duas mensagens seguidas: a fala que leva a decisão de um
--      admin não é mais cancelada no meio (`app.ia_ritmo_parar`).
--   7. `ia_decisoes_abertas` diz até quando vai a janela e se o cliente foi
--      avisado da consulta; `ia_decisao_guardada` (a faixa na conversa) e
--      `ia_decisao_guardada_cancelar` são novas.
--
-- O QUE NÃO MUDA: a porteira, os modelos, os robôs (worker-wa e worker-ai) e a
-- KOMUNE, onde esta migração não faz nada. O que já foi recusado antes não é
-- guardado agora: ninguém recebe mensagem por causa da publicação.
--
-- COMO DESFAZER:
--   drop trigger messages_resposta_guardada on public.messages;
--   drop function app.messages_resposta_guardada(), app.ia_decisao_soltar(uuid),
--     public.ia_decisao_guardada(uuid), public.ia_decisao_guardada_cancelar(uuid);
--   reaplicar `public.ia_decisao_decidir` e `public.ia_decisao_dizer` de
--   20261125200000, `public.ia_decisoes_abertas`, `public.ia_decisao_no_caderno`
--   e `app.ia_decisao_time_escreveu` de 20261208150000 e `app.ia_ritmo_parar` de
--   20261214150000; depois, drop das funções app.ia_decisao_guardar(uuid, text) e
--   app.ia_decisao_janela_aberta(uuid). As colunas `guardada_*` podem ficar.
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O aviso de decisão é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A resposta guardada
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_decisoes
  add column if not exists guardada_texto  text,
  add column if not exists guardada_em     timestamptz,
  add column if not exists guardada_fim    text,
  add column if not exists guardada_fim_em timestamptz;
alter table public.ia_decisoes drop constraint if exists ia_decisoes_guardada_check;
alter table public.ia_decisoes add constraint ia_decisoes_guardada_check
  check ((guardada_em is null) = (guardada_texto is null)
         and (guardada_fim is null) = (guardada_fim_em is null)
         and (guardada_fim is null or guardada_em is not null)
         and (guardada_texto is null or char_length(guardada_texto) between 1 and 1000)
         and (guardada_fim is null or guardada_fim in
              ('enviada', 'pediu_para_sair', 'time_ja_respondeu', 'venceu', 'cancelada')));
create index if not exists ia_decisoes_guardadas on public.ia_decisoes (conversation_id)
  where guardada_em is not null and guardada_fim is null;

comment on column public.ia_decisoes.guardada_texto is
  'A resposta decidida com a janela de 24 h fechada (28/12/2026): espera o cliente escrever e sai sozinha (app.ia_decisao_soltar).';
comment on column public.ia_decisoes.guardada_fim is
  'O que aconteceu com a resposta guardada: enviada, pediu_para_sair, time_ja_respondeu, venceu (7 dias sem o cliente escrever) ou cancelada (um admin tirou). Nulo com guardada_em = ainda espera.';

create or replace function app.ia_decisao_janela_aberta(p_conversa uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.window_expires_at > now() from public.conversations c where c.id = p_conversa), false)
$$;
comment on function app.ia_decisao_janela_aberta(uuid) is
  'A janela de 24 h desta conversa está aberta agora? Fechada, a resposta do aviso de decisão fica guardada (28/12/2026).';
revoke all on function app.ia_decisao_janela_aberta(uuid) from public, anon, authenticated;

create or replace function app.ia_decisao_guardar(p_id uuid, p_texto text) returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.ia_decisoes
     set guardada_texto = left(btrim(p_texto), 1000), guardada_em = now(),
         guardada_fim = null, guardada_fim_em = null, motivo = null
   where id = p_id
$$;
revoke all on function app.ia_decisao_guardar(uuid, text) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A decisão (cópia da 20261125200000; muda o que está marcado 28/12/2026)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisao_decidir(
  p_id uuid, p_escolha text, p_valor bigint default null, p_texto text default null,
  p_sugestao integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d        public.ia_decisoes%rowtype;
  v_eu     uuid := auth.uid();
  v_nome   text;
  v_imovel text;
  v_texto  text;
  v_r      jsonb := null;
  v_msg    uuid;
  v_saiu   boolean := false;
  v_aberta boolean;
  v_como   text;
  v_erro   text;
  v_link   text;
  v_det    jsonb;
begin
  if v_eu is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into d from public.ia_decisoes where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  -- Qualquer admin decide; o primeiro vale.
  if d.situacao not in ('aberta', 'consultando') then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidido', 'situacao', d.situacao,
                              'por', (select t.full_name from public.team_directory t where t.id = d.decidido_por));
  end if;
  if (d.tipo = 'proposta' and p_escolha not in ('aceitar', 'recusar', 'contraproposta', 'consultar'))
     or (d.tipo = 'pergunta' and p_escolha not in ('sugestao', 'escrita'))
     or p_escolha is null then
    return jsonb_build_object('ok', false, 'motivo', 'escolha_invalida');
  end if;
  if p_escolha = 'consultar' and d.situacao = 'consultando' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_consultando');
  end if;
  if p_escolha = 'contraproposta' and coalesce(p_valor, 0) <= 0 then
    return jsonb_build_object('ok', false, 'motivo', 'valor_invalido');
  end if;
  -- 28/12/2026: fechada, nada é tentado; a resposta fica guardada.
  v_aberta := app.ia_decisao_janela_aberta(d.conversation_id);
  if p_escolha = 'sugestao' then
    v_texto := d.sugestoes -> coalesce(p_sugestao, -1) ->> 'resposta';
    if nullif(btrim(coalesce(v_texto, '')), '') is null then
      return jsonb_build_object('ok', false, 'motivo', 'sugestao_invalida');
    end if;
  end if;
  if p_escolha = 'escrita' then
    v_texto := left(nullif(btrim(regexp_replace(coalesce(p_texto, ''), '[ \t]+', ' ', 'g')), ''), 600);
    if v_texto is null then
      return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
    end if;
    -- A IA só ajusta o tom: o worker escreve e devolve por `public.ia_decisao_dizer`,
    -- que manda ou, com a janela fechada, guarda (28/12/2026).
    update public.ia_decisoes
       set situacao = 'respondida', escolha = 'escrita', texto_decidido = v_texto,
           decidido_por = v_eu, decidido_em = now()
     where id = d.id;
    perform app.esteira_enfileirar(
      'ai_jobs',
      jsonb_build_object('purpose', 'responder_decisao', 'chave', 'responder_decisao:' || d.id,
                         'decisao_id', d.id, 'conversation_id', d.conversation_id),
      'responder_decisao:' || d.id);
    return jsonb_build_object('ok', true, 'escolha', 'escrita', 'ia_escreve', true,
                              'guardada', not v_aberta, 'janela_fechada', not v_aberta);
  end if;

  v_nome := app.ia_decisao_primeiro_nome(d.conversation_id);
  v_imovel := app.visita_pedido_imovel(d.anuncio_id);
  v_det := jsonb_build_object('decisao', d.id, 'escolha', p_escolha, 'decidido_por', v_eu);

  -- 28/12/2026: a janela fechou. A decisão vale agora; a mensagem espera o cliente
  -- escrever (`app.ia_decisao_soltar`). O link da reunião só é criado na hora de sair.
  if not v_aberta and p_escolha <> 'consultar' then
    if p_escolha <> 'sugestao' then
      v_texto := app.ia_decisao_texto(p_escolha, v_nome, v_imovel, d.valor_proposto, d.valor_anunciado, p_valor);
    end if;
    update public.ia_decisoes
       set situacao = 'respondida', escolha = p_escolha,
           valor_decidido = case when p_escolha = 'contraproposta' then p_valor end,
           texto_decidido = case when p_escolha = 'sugestao' then v_texto end,
           decidido_por = v_eu, decidido_em = now()
     where id = d.id;
    perform app.ia_decisao_guardar(d.id, v_texto);
    return jsonb_build_object('ok', true, 'escolha', p_escolha, 'mensagem_saiu', false,
                              'guardada', true, 'janela_fechada', true, 'mensagem', v_texto);
  end if;

  -- Aceitar: a resposta leva o link da reunião online (o mesmo da IA, nota 5 b do
  -- caderno). Sem o link (agenda não configurada, IA fora da conversa), o aceite vai
  -- sem ele.
  if p_escolha = 'aceitar' then
    v_texto := app.ia_decisao_texto('aceitar', v_nome, v_imovel, d.valor_proposto, d.valor_anunciado, null);
    begin
      v_r := public.ia_atendente_enviar_link(d.conversation_id, null, 'reuniao', null, v_texto,
                                             null, 'aviso-de-decisao');
    exception when others then
      v_r := jsonb_build_object('ok', false, 'motivo', left(sqlerrm, 200));
    end;
    if coalesce((v_r ->> 'ok')::boolean, false) then
      v_saiu := true;
      v_como := 'ia';
      v_msg := (v_r ->> 'mensagem_id')::uuid;
      v_link := v_r ->> 'link';
    else
      v_texto := app.ia_decisao_texto('aceitar_sem_link', v_nome, v_imovel, d.valor_proposto, d.valor_anunciado, null);
      v_r := null;
    end if;
  elsif p_escolha <> 'sugestao' then
    v_texto := app.ia_decisao_texto(p_escolha, v_nome, v_imovel, d.valor_proposto, d.valor_anunciado, p_valor);
  end if;

  if not v_saiu then
    if v_aberta then
      v_r := app.ia_decisao_falar(d.conversation_id, v_texto, v_eu, v_det);
    else
      -- Só o "consultar" chega aqui fechado: não há o que mandar nem guardar.
      v_r := jsonb_build_object('ok', false, 'motivo', 'janela_fechada');
    end if;
    v_saiu := coalesce((v_r ->> 'ok')::boolean, false);
    v_como := v_r ->> 'como';
    v_msg := case when v_saiu then (v_r ->> 'message_id')::uuid end;
    if not v_saiu then
      v_erro := coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada');
    end if;
  end if;

  if p_escolha = 'consultar' then
    update public.ia_decisoes
       set situacao = 'consultando', consultando_por = v_eu, consultando_em = now(),
           mensagem_consulta_id = v_msg,
           motivo = case when not v_saiu then left('aviso ao cliente não saiu: ' || v_erro, 300) end
     where id = d.id;
  else
    update public.ia_decisoes
       set situacao = 'respondida', escolha = p_escolha,
           valor_decidido = case when p_escolha = 'contraproposta' then p_valor end,
           texto_decidido = case when p_escolha = 'sugestao' then v_texto end,
           decidido_por = v_eu, decidido_em = now(), mensagem_id = v_msg,
           motivo = case when not v_saiu then left('mensagem não saiu: ' || v_erro, 300) end
     where id = d.id;
  end if;

  return jsonb_build_object(
    'ok', true, 'escolha', p_escolha,
    'mensagem_saiu', v_saiu, 'como', v_como,
    'guardada', false, 'janela_fechada', not v_aberta,
    'mensagem', case when v_link is not null then v_texto || E'\n\n' || v_link else v_texto end,
    'erro_da_mensagem', v_erro);
end $$;
comment on function public.ia_decisao_decidir(uuid, text, bigint, text, integer) is
  'A decisão de um admin sobre o que a IA perguntou (Imova, 25/11/2026). Proposta: aceitar (com o link da reunião), recusar, contraproposta (p_valor) ou consultar (o cliente é avisado e a decisão continua aberta). Pergunta: sugestao (p_sugestao, a posição começando em 0) ou escrita (p_texto; a IA ajusta o tom pelo worker). O primeiro admin que decide vale. A mensagem sai como da IA; com a IA fora da conversa, em nome de quem decidiu. Desde 28/12/2026, com a janela de 24 h fechada a resposta fica guardada (guardada = true) e sai quando o cliente escrever.';
revoke all on function public.ia_decisao_decidir(uuid, text, bigint, text, integer) from public, anon;
grant execute on function public.ia_decisao_decidir(uuid, text, bigint, text, integer) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A resposta escrita: manda, ou guarda com a janela fechada
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisao_dizer(p_id uuid, p_texto text,
                                                   p_ai_run_id bigint default null,
                                                   p_prompt_version text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d       public.ia_decisoes%rowtype;
  v_texto text := left(nullif(btrim(coalesce(p_texto, '')), ''), 600);
  v_r     jsonb;
  v_saiu  boolean;
begin
  select * into d from public.ia_decisoes where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if d.situacao <> 'respondida' or d.escolha is distinct from 'escrita' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_e_resposta_escrita');
  end if;
  if d.mensagem_id is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ja_respondida');
  end if;
  -- 28/12/2026: a mesma decisão entregue de novo pela fila.
  if d.guardada_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ja_guardada');
  end if;
  -- Sem o texto da IA (o modelo falhou ou a rede de segurança segurou), vai o que o
  -- admin escreveu, com a primeira letra maiúscula e o ponto final: foi ele quem decidiu.
  if v_texto is null then
    v_texto := upper(substr(btrim(d.texto_decidido), 1, 1)) || substr(btrim(d.texto_decidido), 2);
    if v_texto !~ '[.!?…]$' then
      v_texto := v_texto || '.';
    end if;
  end if;
  -- 28/12/2026: a janela fechou. Fica guardada, já no tom certo, até o cliente escrever.
  if not app.ia_decisao_janela_aberta(d.conversation_id) then
    perform app.ia_decisao_guardar(d.id, v_texto);
    return jsonb_build_object('ok', false, 'motivo', 'guardada', 'mensagem', v_texto);
  end if;
  v_r := app.ia_decisao_falar(d.conversation_id, v_texto, d.decidido_por,
                              jsonb_build_object('decisao', d.id, 'escolha', 'escrita',
                                                 'reescrita', p_texto is not null),
                              p_ai_run_id, p_prompt_version);
  v_saiu := coalesce((v_r ->> 'ok')::boolean, false);
  update public.ia_decisoes
     set mensagem_id = case when v_saiu then (v_r ->> 'message_id')::uuid end,
         texto_decidido = d.texto_decidido,
         motivo = case when not v_saiu
                       then left('mensagem não saiu: ' || coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada'), 300) end
   where id = d.id;
  return jsonb_build_object('ok', v_saiu, 'mensagem', v_texto, 'como', v_r ->> 'como',
                            'motivo', case when not v_saiu then coalesce(v_r ->> 'motivo', 'recusada') end);
end $$;
comment on function public.ia_decisao_dizer(uuid, text, bigint, text) is
  'Porta do worker de IA (Imova, 25/11/2026): manda ao cliente a resposta que um admin escreveu no aviso de decisão, com o tom ajustado pela IA; sem o texto da IA, vai o do admin. Uma vez por decisão. Desde 28/12/2026, com a janela de 24 h fechada guarda a resposta (motivo "guardada") para sair quando o cliente escrever.';
revoke all on function public.ia_decisao_dizer(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.ia_decisao_dizer(uuid, text, bigint, text) to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O cliente escreveu: a resposta guardada sai
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisao_soltar(p_message_id uuid) returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m        public.messages%rowtype;
  d        public.ia_decisoes%rowtype;
  v_cumpr  boolean;
  v_sair   boolean;
  v_fim    text;
  v_r      jsonb;
  v_texto  text;
  v_msg    uuid;
  v_resp   uuid;
  v_desvio interval;
  v_n      integer := 0;
begin
  select * into m from public.messages where id = p_message_id;
  if not found or m.direction <> 'in'::app.msg_direction
     or m.type in ('reaction'::app.msg_type, 'system'::app.msg_type) then
    return 0;
  end if;
  -- Mensagem antiga (histórico, entrega muito atrasada) não abre a janela.
  if not app.ia_decisao_janela_aberta(m.conversation_id) then
    return 0;
  end if;
  v_cumpr := m.type = 'text'::app.msg_type and app.ia_so_cumprimento(m.body);
  v_sair  := m.type = 'text'::app.msg_type and app.wa_parece_optout(m.body);

  for d in
    select x.* from public.ia_decisoes x
     where x.conversation_id = m.conversation_id
       and x.guardada_em is not null and x.guardada_fim is null
     order by x.guardada_em, x.id
       for update skip locked
  loop
    v_fim := case
      when d.guardada_em <= now() - interval '7 days' then 'venceu'
      when v_sair then 'pediu_para_sair'
      -- Alguém da equipe já falou com ele; o cumprimento (modelo) não é resposta.
      when exists (select 1 from public.messages h
                    where h.conversation_id = d.conversation_id
                      and h.direction = 'out'::app.msg_direction
                      and h.author_kind = 'human'
                      and h.type not in ('template'::app.msg_type, 'reaction'::app.msg_type)
                      and h.status <> 'failed'::app.msg_status
                      and h.created_at > d.guardada_em) then 'time_ja_respondeu'
    end;
    if v_fim is not null then
      update public.ia_decisoes set guardada_fim = v_fim, guardada_fim_em = now() where id = d.id;
      continue;
    end if;

    v_r := null;
    v_msg := null;
    v_texto := d.guardada_texto;
    -- O aceite leva o link da reunião, criado agora; sem link, vai sem ele.
    if d.escolha = 'aceitar' then
      begin
        v_r := public.ia_atendente_enviar_link(d.conversation_id, null, 'reuniao', null, v_texto,
                                               null, 'aviso-de-decisao');
      exception when others then
        v_r := jsonb_build_object('ok', false, 'motivo', left(sqlerrm, 200));
      end;
      if coalesce((v_r ->> 'ok')::boolean, false) then
        v_msg := (v_r ->> 'mensagem_id')::uuid;
      else
        v_texto := app.ia_decisao_texto('aceitar_sem_link', app.ia_decisao_primeiro_nome(d.conversation_id),
                                        app.visita_pedido_imovel(d.anuncio_id), d.valor_proposto,
                                        d.valor_anunciado, null);
      end if;
    end if;
    if v_msg is null then
      v_r := app.ia_decisao_falar(d.conversation_id, v_texto, d.decidido_por,
                                  jsonb_build_object('decisao', d.id, 'escolha', d.escolha,
                                                     'decidido_por', d.decidido_por, 'guardada', true));
      if coalesce((v_r ->> 'ok')::boolean, false) then
        v_msg := (v_r ->> 'message_id')::uuid;
      end if;
    end if;

    if v_msg is null then
      -- A porteira recusou: continua guardada para a próxima mensagem dele.
      update public.ia_decisoes
         set motivo = left('a resposta guardada não saiu: '
                           || coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada'), 300)
       where id = d.id;
      continue;
    end if;

    update public.ia_decisoes
       set guardada_fim = 'enviada', guardada_fim_em = now(), mensagem_id = v_msg, motivo = null
     where id = d.id;
    v_n := v_n + 1;

    -- A que esta fala responde. Só cumprimento: a ele, e a IA não fala em cima. Trouxe
    -- assunto: à pergunta de antes, e a fila da IA (`app.ia_atendente_enfileirar`) vê
    -- que a mensagem nova ainda espera resposta.
    update public.ia_respostas r
       set em_resposta_a = case when v_cumpr then m.id
                                else coalesce(d.em_resposta_a,
                                       (select a.id from public.messages a
                                         where a.conversation_id = m.conversation_id
                                           and a.direction = 'in'::app.msg_direction
                                           and a.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                           and a.created_at < m.created_at
                                         order by a.created_at desc, a.id desc limit 1)) end
     where r.message_id = v_msg
    returning r.id into v_resp;

    -- O texto já estava pronto: a primeira parte sai em 4 segundos, e não no tempo de
    -- quem leu e escreveu agora. Assim ela chega antes do que a IA for dizer em seguida.
    select min(p.enviar_em) - (now() + interval '4 seconds') into v_desvio
      from public.ia_ritmo p where p.resposta_id = v_resp;
    if v_desvio > interval '0' then
      update public.ia_ritmo set enviar_em = enviar_em - v_desvio where resposta_id = v_resp;
    end if;
  end loop;
  return v_n;
end $$;
comment on function app.ia_decisao_soltar(uuid) is
  'O cliente escreveu (28/12/2026, Imova): manda a resposta que um admin deu com a janela de 24 h fechada. Não manda se ele pediu para sair, se a equipe já respondeu ou depois de 7 dias; recusada pela porteira, continua guardada. Só cumprimento: a IA não responde em cima; com assunto, a IA também responde.';
revoke all on function app.ia_decisao_soltar(uuid) from public, anon, authenticated;

create or replace function app.messages_resposta_guardada() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Barato quando não há nada guardado: o índice parcial responde.
  if exists (select 1 from public.ia_decisoes x
              where x.conversation_id = new.conversation_id
                and x.guardada_em is not null and x.guardada_fim is null) then
    begin
      perform app.ia_decisao_soltar(new.id);
    exception when others then
      -- A mensagem que chegou vale mais que a resposta guardada.
      raise warning 'ia_decisao_soltar(%): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
revoke all on function app.messages_resposta_guardada() from public, anon, authenticated;

-- O nome importa: os gatilhos rodam em ordem alfabética, e este precisa vir depois de
-- `messages_after_write`, que abre a janela de 24 h.
drop trigger if exists messages_resposta_guardada on public.messages;
create trigger messages_resposta_guardada
  after insert on public.messages
  for each row when (new.direction = 'in'::app.msg_direction)
  execute function app.messages_resposta_guardada();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A faixa na conversa, e tirar da espera
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisao_guardada(p_conversation_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id,
           'texto', d.guardada_texto,
           'pergunta', d.pergunta,
           'por', (select t.full_name from public.team_directory t where t.id = d.decidido_por),
           'guardada_em', d.guardada_em,
           'vale_ate', d.guardada_em + interval '7 days',
           'pode_cancelar', app.is_admin()) order by d.guardada_em, d.id), '[]'::jsonb)
    from public.ia_decisoes d
   where d.conversation_id = p_conversation_id
     and auth.uid() is not null
     and app.conversa_visivel(p_conversation_id)
     and d.guardada_em > now() - interval '7 days'
     and d.guardada_fim is null
$$;
comment on function public.ia_decisao_guardada(uuid) is
  'As respostas do aviso de decisão guardadas nesta conversa (Imova, 28/12/2026): foram decididas com a janela de 24 h fechada e saem quando o cliente escrever. Para quem vê a conversa; pode_cancelar só para admin.';
revoke all on function public.ia_decisao_guardada(uuid) from public, anon;
grant execute on function public.ia_decisao_guardada(uuid) to authenticated;

create or replace function public.ia_decisao_guardada_cancelar(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d public.ia_decisoes%rowtype;
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into d from public.ia_decisoes where id = p_id for update;
  if not found or d.guardada_em is null then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if d.guardada_fim is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ja_saiu', 'fim', d.guardada_fim);
  end if;
  update public.ia_decisoes set guardada_fim = 'cancelada', guardada_fim_em = now() where id = d.id;
  return jsonb_build_object('ok', true);
end $$;
comment on function public.ia_decisao_guardada_cancelar(uuid) is
  'Um admin tira a resposta guardada (Imova, 28/12/2026): ela não sai mais quando o cliente escrever. O registro fica (guardada_fim = cancelada).';
revoke all on function public.ia_decisao_guardada_cancelar(uuid) from public, anon;
grant execute on function public.ia_decisao_guardada_cancelar(uuid) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. As trocas pequenas, no texto da função que está no banco
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      -- A tela sabe da janela e se o cliente foi avisado da consulta.
      ('public.ia_decisoes_abertas()',
       E'''criado_em'', d.criado_em) order by d.criado_em)',
       E'''criado_em'', d.criado_em,\n'
       || E'             -- 28/12/2026: até quando a resposta sai na hora; depois, fica guardada.\n'
       || E'             ''janela_ate'', (select c.window_expires_at from public.conversations c where c.id = d.conversation_id),\n'
       || E'             ''cliente_avisado'', d.mensagem_consulta_id is not null) order by d.criado_em)'),

      -- O caderno com a janela fechada: não gasta a IA para ser recusada.
      ('public.ia_decisao_no_caderno(uuid)',
       E'    return jsonb_build_object(''ok'', false, ''motivo'', ''so_pergunta'');\n  end if;\n',
       E'    return jsonb_build_object(''ok'', false, ''motivo'', ''so_pergunta'');\n  end if;\n'
       || E'  -- 28/12/2026: com a janela de 24 h fechada a IA não tem como responder agora.\n'
       || E'  if not app.ia_decisao_janela_aberta(d.conversation_id) and app.ia_atende(d.conversation_id)\n'
       || E'     and not app.ia_decisao_time_escreveu(d.id) then\n'
       || E'    return jsonb_build_object(''ok'', false, ''motivo'', ''janela_fechada'');\n  end if;\n'),

      -- O "Boa tarde!" que reabre a conversa não é a resposta da equipe.
      ('app.ia_decisao_time_escreveu(uuid)',
       E'       and m.author_kind = ''human''\n',
       E'       and m.author_kind = ''human''\n'
       || E'       and m.type <> ''template''::app.msg_type\n'),

      -- A fala com a decisão de um admin sai inteira, mesmo que o cliente escreva em cima.
      ('app.ia_ritmo_parar()',
       E'array[''decisao_pedida'', ''fotos_pedidas'', ''foto_pedida'']',
       E'array[''decisao_pedida'', ''fotos_pedidas'', ''foto_pedida'', ''decisao'']')
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end
$imova$;
