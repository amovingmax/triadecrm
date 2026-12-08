-- =====================================================================
-- "Já coloquei no caderno" no aviso de decisão (Imova, 08/12/2026)
-- =====================================================================
-- Pedido do dono (08/12), vendo o aviso da Keliane (sala do Brisa Mall):
-- "quero que tenha uma opção de 'já coloquei no caderno' [...] Clicando nessa
-- opção o aviso deve fechar e a IA deve ler as novas instruções e responder
-- [...] se a informação que o cliente pediu não tiver no caderno o aviso
-- deverá aparecer novamente". Protótipo aprovado ("Pode construir").
--
-- O QUE MUDA:
--   * `ia_decisoes.escolha` ganha 'caderno' (só no aviso de PERGUNTA).
--   * `public.ia_decisao_no_caderno(id)`: o admin diz que a resposta já está no
--     caderno. O aviso fecha para todos (respondida, escolha 'caderno', sem
--     texto: a sugestão "Guardar para os próximos clientes?" não aparece, porque
--     `app.ia_nota_enfileirar` só olha `texto_decidido`). Então:
--       - alguém da equipe já escreveu ao cliente depois da pergunta: só fecha
--         (caderno_resultado 'time_ja_respondeu');
--       - a IA está parada na conversa: só fecha ('ia_parada');
--       - orçamento de IA no limite: só fecha ('sem_orcamento');
--       - senão, põe na fila da IA um `draft_reply` com `do_caderno` = o aviso.
--   * O worker relê o caderno inteiro (como em toda resposta) e:
--       - responde a pergunta com o caderno por
--         `public.ia_atendente_responder_do_caderno` ('respondeu');
--       - se o caderno não tiver a resposta, abre o aviso de novo por
--         `public.ia_atendente_pedir_decisao_de_novo` ('voltou'), SEM outra
--         mensagem ao cliente (ele já recebeu o "Vou verificar"). O aviso novo
--         leva `voltou_de` (a tela mostra "Voltou: a resposta não está no
--         caderno") e herda a mensagem de espera do anterior;
--       - se só parte estiver no caderno, responde essa parte e o aviso volta
--         com o que falta ('respondeu_parte').
--   * `public.ia_decisoes_abertas()` diz se o aviso voltou do caderno.
--
-- AS TRAVAS DA RESPOSTA (a porta não usa `em_resposta_a`, porque a pergunta já
-- teve o "Vou verificar"; as travas são as do aviso):
--   - o aviso precisa ser 'caderno' e ainda sem resultado;
--   - alguém da equipe escreveu depois da pergunta: não sai;
--   - o cliente escreveu depois do clique: não sai (a resposta a essa mensagem
--     nova já lê o caderno);
--   - o resto é a porteira de sempre (`app.ia_atendente_dizer`: IA atende, teto
--     por hora, janela, supressão).
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop function public.ia_decisao_no_caderno(uuid);
--   drop function public.ia_decisao_do_caderno_entrada(uuid);
--   drop function public.ia_atendente_responder_do_caderno(uuid, text, boolean, jsonb, bigint, text);
--   drop function public.ia_atendente_pedir_decisao_de_novo(uuid, text, text, jsonb, boolean, bigint, text);
--   reaplicar `public.ia_decisoes_abertas` de 20261130140000 e o check de
--   `escolha` de 20261125200000 (depois de trocar as linhas 'caderno'). As
--   colunas novas podem ficar.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Já coloquei no caderno é só da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A escolha nova e o que aconteceu depois
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_decisoes drop constraint if exists ia_decisoes_escolha_check;
alter table public.ia_decisoes add constraint ia_decisoes_escolha_check
  check (escolha is null or escolha in
         ('aceitar', 'recusar', 'contraproposta', 'sugestao', 'escrita', 'caderno'));

alter table public.ia_decisoes
  add column if not exists caderno_resultado text,
  add column if not exists caderno_em timestamptz,
  add column if not exists voltou_de uuid references public.ia_decisoes (id) on delete set null;
alter table public.ia_decisoes drop constraint if exists ia_decisoes_caderno_resultado_check;
alter table public.ia_decisoes add constraint ia_decisoes_caderno_resultado_check
  check (caderno_resultado is null or caderno_resultado in
         ('respondeu', 'respondeu_parte', 'voltou', 'time_ja_respondeu', 'ia_parada',
          'sem_orcamento', 'chegou_mensagem_nova', 'nao_saiu'));
create index if not exists ia_decisoes_voltou_de on public.ia_decisoes (voltou_de) where voltou_de is not null;

comment on column public.ia_decisoes.caderno_resultado is
  'Só na escolha "caderno" (08/12/2026): o que aconteceu depois do "Já coloquei no caderno". respondeu / respondeu_parte (a IA respondeu com o caderno; na parte, o aviso voltou com o resto), voltou (o caderno não tinha a resposta: há um aviso novo com voltou_de), time_ja_respondeu, ia_parada, sem_orcamento (só fechou), chegou_mensagem_nova (o cliente escreveu antes; a resposta a ele já lê o caderno), nao_saiu (a porteira recusou; o aviso volta). Nulo = a IA ainda vai responder.';
comment on column public.ia_decisoes.voltou_de is
  'O aviso de antes, quando este voltou depois do "Já coloquei no caderno" porque o caderno não tinha a resposta (08/12/2026).';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. O que a equipe ou o cliente escreveram (as travas)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisao_time_escreveu(p_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.ia_decisoes d
      join public.messages m on m.conversation_id = d.conversation_id
     where d.id = p_id
       and m.direction = 'out'::app.msg_direction
       and m.author_kind = 'human'
       and m.status <> 'failed'::app.msg_status
       and m.created_at > d.criado_em)
$$;
comment on function app.ia_decisao_time_escreveu(uuid) is
  'Alguém da equipe escreveu ao cliente depois que a IA pediu esta decisão (08/12/2026)? Então o "Já coloquei no caderno" só fecha o aviso.';
revoke all on function app.ia_decisao_time_escreveu(uuid) from public, anon, authenticated;

create or replace function app.ia_decisao_cliente_escreveu(p_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.ia_decisoes d
      join public.messages m on m.conversation_id = d.conversation_id
     where d.id = p_id
       and d.decidido_em is not null
       and m.direction = 'in'::app.msg_direction
       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
       and m.created_at > d.decidido_em)
$$;
comment on function app.ia_decisao_cliente_escreveu(uuid) is
  'O cliente escreveu depois do "Já coloquei no caderno" (08/12/2026)? Então a resposta a essa mensagem nova é que responde, já lendo o caderno.';
revoke all on function app.ia_decisao_cliente_escreveu(uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. O botão
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisao_no_caderno(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d        public.ia_decisoes%rowtype;
  v_eu     uuid := auth.uid();
  v_ultima uuid;
  v_freio  jsonb;
  v_res    text;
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
  if d.tipo <> 'pergunta' then
    return jsonb_build_object('ok', false, 'motivo', 'so_pergunta');
  end if;

  update public.ia_decisoes
     set situacao = 'respondida', escolha = 'caderno', decidido_por = v_eu, decidido_em = now()
   where id = d.id;

  if app.ia_decisao_time_escreveu(d.id) then
    v_res := 'time_ja_respondeu';
  elsif not app.ia_atende(d.conversation_id) then
    v_res := 'ia_parada';
  else
    select m.id into v_ultima from public.messages m
     where m.conversation_id = d.conversation_id
       and m.direction = 'in'::app.msg_direction
       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
     order by m.created_at desc, m.id desc
     limit 1;
    v_freio := app.ia_pode_gastar('draft_reply');
    if v_ultima is null then
      v_res := 'nao_saiu';
    elsif not coalesce((v_freio ->> 'pode')::boolean, false) then
      v_res := 'sem_orcamento';
    else
      perform app.esteira_enfileirar('ai_jobs',
                jsonb_build_object('purpose', 'draft_reply',
                                   'conversation_id', d.conversation_id,
                                   'message_id', v_ultima,
                                   'do_caderno', d.id),
                'draft_reply:caderno:' || d.id::text);
    end if;
  end if;

  if v_res is not null then
    update public.ia_decisoes set caderno_resultado = v_res, caderno_em = now() where id = d.id;
  end if;
  return jsonb_build_object('ok', true, 'escolha', 'caderno', 'ia_responde', v_res is null,
                            'motivo', v_res);
end $$;
comment on function public.ia_decisao_no_caderno(uuid) is
  '"Já coloquei no caderno" (Imova, 08/12/2026): o admin diz que a resposta a esta pergunta já está no caderno. O aviso fecha para todos e, se ninguém da equipe escreveu ao cliente depois e a IA atende a conversa, a IA relê o caderno e responde (draft_reply com do_caderno). Sem a resposta no caderno, o aviso volta (ia_atendente_pedir_decisao_de_novo). Só admin, só aviso de pergunta; o primeiro admin vale.';
revoke all on function public.ia_decisao_no_caderno(uuid) from public, anon;
grant execute on function public.ia_decisao_no_caderno(uuid) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A porta do worker: o que ele lê e por onde devolve
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisao_do_caderno_entrada(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
             'existe', true,
             'conversation_id', d.conversation_id,
             'em_resposta_a', d.em_resposta_a,
             'pergunta', d.pergunta,
             'resposta_da_ia', d.resposta_da_ia,
             'imovel_codigo', d.imovel_codigo,
             'escolha', d.escolha,
             'situacao', d.situacao,
             'caderno_resultado', d.caderno_resultado,
             'time_escreveu', app.ia_decisao_time_escreveu(d.id),
             'cliente_escreveu', app.ia_decisao_cliente_escreveu(d.id))
      from public.ia_decisoes d
     where d.id = p_id), jsonb_build_object('existe', false))
$$;
comment on function public.ia_decisao_do_caderno_entrada(uuid) is
  'O que o worker lê antes de responder com o caderno (08/12/2026): a pergunta, a mensagem dela, o que a IA já disse e as travas.';
revoke all on function public.ia_decisao_do_caderno_entrada(uuid) from public, anon, authenticated;
grant execute on function public.ia_decisao_do_caderno_entrada(uuid) to service_role;

-- A resposta com o caderno. p_parte: a IA respondeu só parte e vai pedir o resto.
create or replace function public.ia_atendente_responder_do_caderno(
  p_decisao_id uuid, p_texto text, p_parte boolean default false,
  p_detalhes jsonb default '{}'::jsonb, p_ai_run_id bigint default null,
  p_prompt_version text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d   public.ia_decisoes%rowtype;
  v_r jsonb;
begin
  select * into d from public.ia_decisoes where id = p_decisao_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if d.escolha is distinct from 'caderno' or d.situacao <> 'respondida' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_e_do_caderno');
  end if;
  if d.caderno_resultado is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ja_resolvida', 'resultado', d.caderno_resultado);
  end if;
  if app.ia_decisao_time_escreveu(d.id) then
    update public.ia_decisoes set caderno_resultado = 'time_ja_respondeu', caderno_em = now() where id = d.id;
    return jsonb_build_object('ok', false, 'motivo', 'time_ja_respondeu');
  end if;
  if app.ia_decisao_cliente_escreveu(d.id) then
    update public.ia_decisoes set caderno_resultado = 'chegou_mensagem_nova', caderno_em = now() where id = d.id;
    return jsonb_build_object('ok', false, 'motivo', 'chegou_mensagem_nova');
  end if;

  v_r := app.ia_atendente_dizer(d.conversation_id, null, p_texto, 'respondeu',
                                coalesce(p_detalhes, '{}'::jsonb)
                                  || jsonb_build_object('do_caderno', d.id, 'parte', coalesce(p_parte, false)),
                                p_ai_run_id, p_prompt_version);
  if coalesce((v_r ->> 'ok')::boolean, false) then
    update public.ia_decisoes
       set caderno_resultado = case when coalesce(p_parte, false) then 'respondeu_parte' else 'respondeu' end,
           caderno_em = now(),
           mensagem_id = (v_r ->> 'message_id')::uuid
     where id = d.id;
  else
    -- Não saiu (porteira, IA parada, teto): o aviso volta pelo worker.
    update public.ia_decisoes
       set caderno_resultado = 'nao_saiu', caderno_em = now(),
           motivo = left('a resposta com o caderno não saiu: ' || coalesce(v_r ->> 'motivo', 'recusada'), 300)
     where id = d.id;
  end if;
  return v_r;
end $$;
comment on function public.ia_atendente_responder_do_caderno(uuid, text, boolean, jsonb, bigint, text) is
  'A resposta da IA depois do "Já coloquei no caderno" (08/12/2026). Não usa em_resposta_a (a pergunta já teve o "Vou verificar"): as travas são as do aviso (é do caderno, ainda sem resultado, a equipe não escreveu depois, o cliente não escreveu depois do clique) e a porteira de sempre (app.ia_atendente_dizer).';
revoke all on function public.ia_atendente_responder_do_caderno(uuid, text, boolean, jsonb, bigint, text) from public, anon, authenticated;
grant execute on function public.ia_atendente_responder_do_caderno(uuid, text, boolean, jsonb, bigint, text) to service_role;

-- O aviso volta: o caderno não tinha a resposta (ou só parte dela).
create or replace function public.ia_atendente_pedir_decisao_de_novo(
  p_decisao_id uuid, p_pergunta text default null, p_imovel_codigo text default null,
  p_sugestoes jsonb default '[]'::jsonb, p_parte boolean default false,
  p_ai_run_id bigint default null, p_prompt_version text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d    public.ia_decisoes%rowtype;
  v_r  jsonb;
  v_id uuid;
begin
  select * into d from public.ia_decisoes where id = p_decisao_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if d.escolha is distinct from 'caderno' or d.situacao <> 'respondida' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_e_do_caderno');
  end if;
  if exists (select 1 from public.ia_decisoes n where n.voltou_de = d.id) then
    return jsonb_build_object('ok', false, 'motivo', 'ja_voltou');
  end if;
  -- Depois de responder tudo, ou quando a equipe ou o cliente já seguiram a conversa, não volta.
  if d.caderno_resultado is not null and d.caderno_resultado not in ('respondeu_parte', 'nao_saiu') then
    return jsonb_build_object('ok', false, 'motivo', 'ja_resolvida', 'resultado', d.caderno_resultado);
  end if;
  if app.ia_decisao_time_escreveu(d.id) then
    update public.ia_decisoes
       set caderno_resultado = coalesce(caderno_resultado, 'time_ja_respondeu'), caderno_em = now()
     where id = d.id;
    return jsonb_build_object('ok', false, 'motivo', 'time_ja_respondeu');
  end if;

  v_r := public.ia_atendente_pedir_decisao(
           d.conversation_id, d.em_resposta_a, 'pergunta',
           coalesce(nullif(btrim(coalesce(p_pergunta, '')), ''), d.pergunta),
           coalesce(nullif(btrim(coalesce(p_imovel_codigo, '')), ''), d.imovel_codigo),
           null, coalesce(p_sugestoes, '[]'::jsonb), d.resposta_da_ia,
           p_ai_run_id, p_prompt_version);
  if not coalesce((v_r ->> 'ok')::boolean, false) then
    return v_r;
  end if;
  v_id := (v_r ->> 'decisao_id')::uuid;
  -- O cliente já ouviu o "Vou verificar" e, talvez, a mensagem de espera: não ouve de novo.
  update public.ia_decisoes
     set voltou_de = d.id, espera_em = d.espera_em, espera_mensagem_id = d.espera_mensagem_id
   where id = v_id;
  update public.ia_decisoes
     set caderno_resultado = case when d.caderno_resultado = 'respondeu_parte' then 'respondeu_parte'
                                  else 'voltou' end,
         caderno_em = coalesce(caderno_em, now())
   where id = d.id;
  return v_r || jsonb_build_object('voltou_de', d.id);
end $$;
comment on function public.ia_atendente_pedir_decisao_de_novo(uuid, text, text, jsonb, boolean, bigint, text) is
  'O aviso volta depois do "Já coloquei no caderno" (08/12/2026): o caderno não tinha a resposta, ou só parte. O aviso novo leva voltou_de, a mesma mensagem da pergunta, a mesma fala da IA e a espera do anterior; o cliente não recebe nada.';
revoke all on function public.ia_atendente_pedir_decisao_de_novo(uuid, text, text, jsonb, boolean, bigint, text) from public, anon, authenticated;
grant execute on function public.ia_atendente_pedir_decisao_de_novo(uuid, text, text, jsonb, boolean, bigint, text) to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A tela: o aviso diz que voltou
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
             -- 08/12/2026: voltou depois do "Já coloquei no caderno"; parte = a IA já respondeu uma parte.
             'voltou_do_caderno', d.voltou_de is not null,
             'voltou_com_parte', coalesce((select a.caderno_resultado = 'respondeu_parte'
                                             from public.ia_decisoes a where a.id = d.voltou_de), false),
             'criado_em', d.criado_em) order by d.criado_em)
      from public.ia_decisoes d
     where d.situacao in ('aberta', 'consultando')), '[]'::jsonb);
end $$;
  $ddl$;
end
$imova$;
