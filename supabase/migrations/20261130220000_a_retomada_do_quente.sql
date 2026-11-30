-- =====================================================================
-- O Funil, parte 4: a retomada do cliente quente em 4 horas
-- (Imova, 30/11/2026)
-- =====================================================================
-- Etapa 1 do Funil, aprovada pelo dono em 30/11/2026: se um cliente QUENTE para
-- de responder, a retomada sai depois de 4 h, e não de 20 h. No horário
-- permitido, dentro das 24 h, sem pergunta. Para mornos e frios, nada muda.
--
-- COMO FUNCIONA:
--   * As 4 h contam da resposta da IA ou de quando ele ficou quente, o que for
--     mais tarde: o aviso aos admins (parte 3) sai antes, e a equipe tem tempo
--     de responder primeiro. Se alguém da equipe escrever, a IA para.
--   * Fora do horário, espera a próxima abertura, se ainda couber até 23 h
--     depois da última mensagem dele. Se não adiantar, vale a regra de todos.
--   * É outra tentativa (`ia_retomadas.antecipada`), antes da das 20 h. SE SAIR,
--     a das 20 h não sai. SE NÃO SAIR (a IA achou cedo, ele esfriou, erro), a das
--     20 h continua valendo, e a antecipada não se repete no mesmo silêncio. Sem
--     essa separação, um "agora não" às 4 h cancelaria a mensagem de hoje.
--   * O texto da antecipada é o `retomar-conversa@v3`. A das 20 h segue na v2.
--   * O intervalo de 48 h (`intervalo_min_horas`) vale também quando ele responde
--     entre uma e outra: a antecipada não sai nas 48 h depois de outra retomada,
--     e nenhuma outra sai nas 48 h depois dela.
--   * Só para a resposta da IA que sair depois de `quente_desde` (a hora em que
--     isto foi publicado): quem já estava calado não recebe nada de repente.
--
-- PARA TODOS: quem tem pedido de visita esperando os admins não é retomado
-- ('esperando_visita'). Ele espera a nossa resposta, como em
-- 'esperando_decisao'. Vale também para a das 20 h.
--
-- CONSERTO: desde 27/11/2026, "Corrigir" uma retomada gravava a correção no
-- caderno, ao contrário do que a tela diz. Nenhuma retomada tinha saído. Volta a
-- ficar só registrada em `ia_respostas`.
--
-- PUBLICAR O WORKER ANTES DESTA MIGRAÇÃO: sem a v3 no ar, a antecipada sairia com
-- o texto da v2. O worker novo funciona com o banco de antes.
--
-- `app.ia_retomada_agir` e `public.ia_retomada_dizer` não mudam. As funções abaixo
-- são as de produção em 30/11/2026, só com as mudanças desta parte.
--
-- PARA DESLIGAR SÓ ISTO, na hora e sem publicar nada:
--   update public.app_settings set value = value - 'quente_desde'
--    where key = 'ia.retomada';
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: rodar a linha acima e apagar as linhas com `antecipada`; voltar
-- a restrição `ia_retomadas_um_por_dia` a (conversation_id, ancora_em, dias) e
-- tirar a coluna; reaplicar `ia_retomada_config`, `_plano`, `_desistir`,
-- `_entrada` e `ia_retomadas_rodar` da 20261125150000 e `ia_retomada_impedimento`
-- da 20261130140000; drop de `app.ia_retomada_antecipar` e
-- `app.ia_retomada_quente_em`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A retomada do cliente quente é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A tentativa antecipada, separada da das 20 h
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_retomadas add column if not exists antecipada boolean not null default false;
comment on column public.ia_retomadas.antecipada is
  'A retomada do cliente quente no Funil, 4 h depois (30/11/2026). Se saiu, a das 20 h não sai; se foi pulada, a das 20 h continua valendo.';
alter table public.ia_retomadas drop constraint if exists ia_retomadas_um_por_dia;
alter table public.ia_retomadas add constraint ia_retomadas_um_por_dia
  unique (conversation_id, ancora_em, dias, antecipada);
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. Quando ela pode sair
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_retomada_config()
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'ligada', false,
           'ligada_em', null,
           'dias', '[1]'::jsonb,
           'modelos', '{}'::jsonb,
           'texto_de_horas', 20,
           'texto_ate_horas', 23,
           'intervalo_min_horas', 48,
           -- O cliente quente no Funil (30/11/2026): sem 'quente_desde', não vale.
           'quente_de_horas', 4,
           'quente_desde', null,
           'por_rodada', 30)
      || coalesce((select s.value from public.app_settings s where s.key = 'ia.retomada'), '{}'::jsonb)
$$;

-- A hora da antecipada neste silêncio, sem olhar o horário de envio; null quando ela
-- não vale. `p_ancora` é a última mensagem do cliente; `p_inicio`, a resposta da IA.
create or replace function app.ia_retomada_quente_em(p_conversation_id uuid, p_ancora timestamptz,
                                                     p_inicio timestamptz)
returns timestamptz
language sql
stable security definer
set search_path = ''
as $$
  with cfg as (
    select (x.c ->> 'quente_desde')::timestamptz as desde,
           app.ia_retomada_horas(x.c, 'quente_de_horas', 4) as espera,
           app.ia_retomada_horas(x.c, 'intervalo_min_horas', 48) as intervalo
      from (select app.ia_retomada_config() as c) x
  ),
  hora as (
    select greatest(p_inicio, f.desde) + cfg.espera as em, cfg.intervalo
      from cfg
      join public.funil_clientes f
        on f.conversation_id = p_conversation_id and f.temperatura = 'quente'
     where p_inicio >= cfg.desde
  )
  select h.em from hora h
   where not exists (
           select 1 from public.ia_retomadas r
            where r.conversation_id = p_conversation_id
              and ((r.ancora_em = p_ancora and r.antecipada)
                   or (r.situacao = 'enviada' and r.resolvida_em > h.em - h.intervalo)))
$$;
revoke all on function app.ia_retomada_quente_em(uuid, timestamptz, timestamptz) from public, anon, authenticated;
  $ddl$;

  execute $ddl$
create or replace function app.ia_retomada_impedimento(p_conversation_id uuid, p_ancora timestamptz default null::timestamptz)
returns text
language plpgsql
stable security definer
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
  -- Nem quem pediu visita e espera a resposta dos admins (30/11/2026).
  if exists (select 1 from public.visita_pedidos v
              where v.conversation_id = c.id and v.situacao = 'pendente') then
    return 'esperando_visita';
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
  $ddl$;

  execute $ddl$
create or replace function app.ia_retomada_plano(p_conversation_id uuid, p_agora timestamptz default now())
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_cfg    jsonb := app.ia_retomada_config();
  v_dias   int[] := app.ia_retomada_dias(app.ia_retomada_config());
  v_n      int;
  v_de     interval := app.ia_retomada_horas(app.ia_retomada_config(), 'texto_de_horas', 20);
  v_ate    interval := app.ia_retomada_horas(app.ia_retomada_config(), 'texto_ate_horas', 23);
  v_interv interval := app.ia_retomada_horas(app.ia_retomada_config(), 'intervalo_min_horas', 48);
  c        public.conversations%rowtype;
  v_motivo text;
  v_ancora timestamptz;
  v_inicio timestamptz;
  v_feito  int;
  v_ultima timestamptz;
  q        public.ia_retomadas%rowtype;
  v_resp   boolean;
  v_pular  jsonb := '[]'::jsonb;
  k        int;
  v_dia    int;
  v_tipo   text;
  v_devida timestamptz;
  v_expira timestamptz;
  v_quando timestamptz;
  v_janela jsonb;
  v_quente timestamptz;
  v_antes  timestamptz;
begin
  v_n := coalesce(cardinality(v_dias), 0);
  v_motivo := app.ia_retomada_impedimento(p_conversation_id, null);
  if v_motivo = 'retomada_desligada' then
    return jsonb_build_object('situacao', 'desligada');
  end if;
  if v_motivo is not null then
    return jsonb_build_object('situacao', 'parada', 'motivo', v_motivo);
  end if;

  select * into c from public.conversations where id = p_conversation_id;
  -- A âncora (a chave do silêncio) é a última mensagem do cliente; os dias contam
  -- a partir da resposta da IA a ela (`v_inicio`). A janela de 24 h, do cliente.
  v_ancora := c.last_inbound_at;
  v_inicio := app.ia_retomada_inicio(c.id);
  if v_inicio < coalesce((v_cfg ->> 'ligada_em')::timestamptz, '-infinity'::timestamptz) then
    return jsonb_build_object('situacao', 'parada', 'motivo', 'o_silencio_comecou_antes_de_ligar',
                              'ancora_em', v_ancora);
  end if;

  select * into q from public.ia_retomadas r
   where r.conversation_id = c.id and r.ancora_em = v_ancora and r.situacao = 'na_fila'
   limit 1;
  if found then
    return jsonb_build_object('situacao', 'na_fila', 'etapa', q.etapa, 'total', v_n, 'dias', q.dias,
                              'tipo', q.tipo, 'ancora_em', v_ancora, 'quando', q.criada_em,
                              'pular', '[]'::jsonb);
  end if;

  -- 30/11/2026: a antecipada que não saiu não conta (a das 20 h continua valendo); a
  -- que saiu segura as seguintes pelo intervalo mínimo, mesmo que ele tenha respondido.
  select coalesce(max(r.dias) filter (where r.ancora_em = v_ancora
                                        and not (r.antecipada and r.situacao = 'pulada')), 0),
         max(r.resolvida_em) filter (where r.situacao = 'enviada' and (r.ancora_em = v_ancora or r.antecipada))
    into v_feito, v_ultima
    from public.ia_retomadas r where r.conversation_id = c.id;
  -- A janela de horário de todo envio proativo, com a mesma pergunta que a
  -- porteira faz (`app.pode_enviar`).
  v_resp := c.organization_id is not null and app.ja_respondeu(c.organization_id);

  for k in 1 .. v_n loop
    v_dia := v_dias[k];
    -- Mudar a lista não repete: dia igual ou menor que o maior já feito passou.
    continue when v_dia <= v_feito;
    v_tipo := case when v_dia = 1 then 'texto' else 'modelo' end;
    if v_tipo = 'texto' then
      v_devida := v_inicio + v_de;
      v_expira := v_ancora + least(v_ate, interval '23 hours 30 minutes');
    else
      v_devida := v_inicio + make_interval(days => v_dia);
      v_expira := case when k < v_n then v_inicio + make_interval(days => v_dias[k + 1])
                       else v_devida + interval '3 days' end;
    end if;
    if v_ultima is not null then
      v_devida := greatest(v_devida, v_ultima + v_interv);
    end if;
    v_quando := greatest(p_agora, v_devida);
    v_janela := app.janela_do_canal(c.channel, v_quando, v_resp);
    if not coalesce((v_janela ->> 'aberta')::boolean, false) then
      v_quando := (v_janela ->> 'abre_em')::timestamptz;
    end if;
    -- O cliente quente no Funil (30/11/2026): o mesmo texto do dia 1, mais cedo. Só
    -- quando adianta de verdade; senão, segue a regra de todos.
    if v_tipo = 'texto' then
      v_quente := app.ia_retomada_quente_em(c.id, v_ancora, v_inicio);
      v_antes := greatest(p_agora, v_quente);
      if v_quente is not null then
        v_janela := app.janela_do_canal(c.channel, v_antes, v_resp);
        if not coalesce((v_janela ->> 'aberta')::boolean, false) then
          v_antes := (v_janela ->> 'abre_em')::timestamptz;
        end if;
        if v_antes < v_expira and (v_quando is null or v_quando >= v_expira or v_antes < v_quando) then
          return jsonb_build_object(
            'situacao', case when v_antes <= p_agora then 'devida' else 'aguardando' end,
            'etapa', k, 'total', v_n, 'dias', v_dia, 'tipo', v_tipo, 'ancora_em', v_ancora,
            'devida_em', v_quente, 'expira_em', v_expira, 'quando', v_antes,
            'modelo', null, 'pular', v_pular, 'antecipada', true);
        end if;
      end if;
    end if;
    if v_quando is null or v_quando >= v_expira then
      -- Não cabe no horário antes de vencer. Quando já devia ter saído, a
      -- rodada registra o pulo; antes disso, o plano só passa à seguinte.
      if p_agora >= v_devida or v_devida >= v_expira then
        v_pular := v_pular || jsonb_build_array(jsonb_build_object(
                     'etapa', k, 'dias', v_dia, 'tipo', v_tipo,
                     'motivo', case when v_devida >= v_expira then 'intervalo_minimo_entre_etapas'
                                    when v_tipo = 'texto' then 'sem_horario_permitido_nas_24_horas'
                                    else 'passou_da_hora' end));
      end if;
      continue;
    end if;
    return jsonb_build_object(
      'situacao', case when v_quando <= p_agora then 'devida' else 'aguardando' end,
      'etapa', k, 'total', v_n, 'dias', v_dia, 'tipo', v_tipo, 'ancora_em', v_ancora,
      'devida_em', v_devida, 'expira_em', v_expira, 'quando', v_quando,
      'modelo', case when v_tipo = 'modelo' then v_cfg -> 'modelos' ->> v_dia::text end,
      'pular', v_pular);
  end loop;
  return jsonb_build_object('situacao', 'acabou', 'total', v_n, 'ancora_em', v_ancora, 'pular', v_pular);
end $$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. Pôr na fila, escrever e desistir
  -- -------------------------------------------------------------------
  execute $ddl$
-- Põe a antecipada na fila do worker. Com a conversa travada, o plano é feito de
-- novo: o cliente pode ter escrito, esfriado ou sido atendido pela equipe.
create or replace function app.ia_retomada_antecipar(p_conversation_id uuid, p_agora timestamptz default now())
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plano jsonb;
  v_id    uuid;
begin
  perform 1 from public.conversations where id = p_conversation_id for update;
  v_plano := app.ia_retomada_plano(p_conversation_id, p_agora);
  if v_plano ->> 'situacao' is distinct from 'devida'
     or not coalesce((v_plano ->> 'antecipada')::boolean, false) then
    return false;
  end if;
  -- Sem orçamento de IA, nada é gravado: tenta na próxima rodada, ou fica a das 20 h.
  if not coalesce((app.ia_pode_gastar('draft_reply') ->> 'pode')::boolean, false) then
    return false;
  end if;
  insert into public.ia_retomadas (conversation_id, ancora_em, etapa, dias, tipo, situacao, antecipada)
  values (p_conversation_id, (v_plano ->> 'ancora_em')::timestamptz, (v_plano ->> 'etapa')::int,
          (v_plano ->> 'dias')::int, 'texto', 'na_fila', true)
  on conflict on constraint ia_retomadas_um_por_dia do nothing
  returning id into v_id;
  if v_id is null then
    return false;
  end if;
  perform app.esteira_enfileirar('ai_jobs',
            jsonb_build_object('purpose', 'retomar_conversa',
                               'retomada_id', v_id,
                               'conversation_id', p_conversation_id,
                               'chave', 'retomar_conversa:' || v_id::text),
            'retomar_conversa:' || v_id::text);
  return true;
end $$;
revoke all on function app.ia_retomada_antecipar(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.ia_retomada_desistir(p_retomada_id uuid, p_motivo text, p_encerra boolean default false, p_ai_run_id bigint default null::bigint, p_prompt_version text default null::text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ia_retomadas
     set situacao = 'pulada',
         motivo = left(coalesce(nullif(btrim(coalesce(p_motivo, '')), ''), 'a_ia_nao_retomou'), 300),
         -- A antecipada nunca encerra o silêncio: a das 20 h decide de novo (30/11/2026).
         encerra = coalesce(p_encerra, false) and not antecipada,
         ai_run_id = p_ai_run_id, prompt_version = left(p_prompt_version, 80), resolvida_em = now()
   where id = p_retomada_id and situacao = 'na_fila';
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'ja_resolvida');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ia_retomada_entrada(p_retomada_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  r        public.ia_retomadas%rowtype;
  v_motivo text;
begin
  select * into r from public.ia_retomadas where id = p_retomada_id;
  if not found then
    return jsonb_build_object('existe', false);
  end if;
  if r.situacao <> 'na_fila' then
    return jsonb_build_object('existe', true, 'pode', false, 'motivo', 'ja_resolvida');
  end if;
  v_motivo := app.ia_retomada_impedimento(r.conversation_id, r.ancora_em);
  -- Entre a fila e aqui ele pode ter esfriado: fica para a das 20 h (30/11/2026).
  if v_motivo is null and r.antecipada
     and not exists (select 1 from public.funil_clientes f
                      where f.conversation_id = r.conversation_id and f.temperatura = 'quente') then
    v_motivo := 'deixou_de_ser_quente';
  end if;
  return public.ia_entrada_do_atendente(r.conversation_id)
      || jsonb_build_object(
           'retomada_id', r.id,
           'etapa', r.etapa,
           'dias', r.dias,
           'antecipada', r.antecipada,
           'pode', v_motivo is null,
           'motivo', v_motivo,
           'horas_sem_resposta', greatest(floor(extract(epoch from now() - r.ancora_em) / 3600)::int, 1),
           'imovel', app.ia_retomada_imovel(r.conversation_id));
end $$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A rodada de 5 minutos
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_retomadas_rodar(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg    jsonb := app.ia_retomada_config();
  v_dias   int[] := app.ia_retomada_dias(app.ia_retomada_config());
  v_limite int := least(greatest(coalesce((app.ia_retomada_config() ->> 'por_rodada')::int, 30), 1), 200);
  v_min    interval;
  v_quente interval;
  v_max    interval;
  v_n      int := 0;
  x        record;
  p        jsonb;
  v_plano  jsonb;
begin
  if not coalesce((v_cfg ->> 'ligada')::boolean, false) or cardinality(v_dias) = 0 then
    return 0;
  end if;
  if not coalesce((app.ia_atendente_config() ->> 'ligada')::boolean, false) then
    return 0;
  end if;
  -- Uma rodada por vez: duas rodadas juntas não mandam a mesma etapa (a
  -- restrição única também não deixaria), nem gastam a mesma consulta.
  if not pg_try_advisory_xact_lock(hashtext('app.ia_retomadas_rodar')) then
    return 0;
  end if;

  -- O texto que a IA não escreveu a tempo (worker parado, erro) não fica na
  -- fila para sempre: a janela de 24 h não espera.
  update public.ia_retomadas r
     set situacao = 'pulada', motivo = 'a_ia_nao_escreveu_a_tempo', resolvida_em = now()
   where r.situacao = 'na_fila'
     and (r.criada_em < p_agora - interval '2 hours'
          or r.ancora_em + app.ia_retomada_horas(v_cfg, 'texto_ate_horas', 23) < p_agora);
  -- A leitura que não voltou em 2 h falhou: o modelo daquele dia não sai.
  update public.ia_retomada_leituras l
     set situacao = 'falhou', motivo = 'a_ia_nao_leu_a_tempo', resolvida_em = now()
   where l.situacao = 'na_fila' and l.criada_em < p_agora - interval '2 hours';

  v_min := case when v_dias[1] = 1 then app.ia_retomada_horas(v_cfg, 'texto_de_horas', 20)
                else make_interval(days => v_dias[1]) end;
  -- O cliente quente entra na lista antes (30/11/2026).
  v_quente := case when v_dias[1] = 1 and v_cfg ->> 'quente_desde' is not null
                   then app.ia_retomada_horas(v_cfg, 'quente_de_horas', 4) end;
  v_max := make_interval(days => v_dias[cardinality(v_dias)] + 4)
           + app.ia_retomada_horas(v_cfg, 'intervalo_min_horas', 48);

  for x in
    select c.id, c.last_inbound_at <= p_agora - v_min as de_todos
      from public.conversations c
     where c.channel = 'whatsapp'::app.channel
       and c.bloqueada_em is null
       and c.arquivada_em is null
       and not c.bot_paused
       and c.last_inbound_at is not null
       and (c.last_inbound_at <= p_agora - v_min
            or (c.last_inbound_at <= p_agora - v_quente
                and exists (select 1 from public.funil_clientes f
                             where f.conversation_id = c.id and f.temperatura = 'quente')))
       and c.last_inbound_at > p_agora - v_max
       and app.ia_atende(c.id)
       and app.ia_retomada_inicio(c.id) is not null
     order by c.last_inbound_at
  loop
    exit when v_n >= v_limite;
    v_plano := app.ia_retomada_plano(x.id, p_agora);
    if coalesce((v_plano ->> 'antecipada')::boolean, false) then
      if v_plano ->> 'situacao' = 'devida' and app.ia_retomada_antecipar(x.id, p_agora) then
        v_n := v_n + 1;
      end if;
      continue;
    end if;
    -- Quem só entrou por ser quente não muda nada na regra de todos antes da hora dela.
    continue when not x.de_todos;
    for p in select * from jsonb_array_elements(coalesce(v_plano -> 'pular', '[]'::jsonb)) loop
      perform app.ia_retomada_pular(x.id, (v_plano ->> 'ancora_em')::timestamptz, (p ->> 'etapa')::int,
                                    (p ->> 'dias')::int, p ->> 'tipo', p ->> 'motivo');
    end loop;
    if v_plano ->> 'situacao' = 'devida' and app.ia_retomada_agir(x.id, v_plano, p_agora) then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. "Corrigir" de uma retomada não vai para o caderno (conserto)
  -- -------------------------------------------------------------------
  -- A 20261125150000 pôs essa exceção; a 20261127200000 (a trava do caderno)
  -- reescreveu a função sem ela. Troca só a condição: a trava fica.
  declare
    v_def text := pg_get_functiondef('public.ia_resposta_avaliar(uuid,text,text)'::regprocedure);
    v_de  constant text := 'if p_avaliacao = ''corrigir'' then';
  begin
    if position('r.acao <> ''retomou''' in v_def) = 0 then
      if (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 then
        raise exception 'ia_resposta_avaliar não está como se esperava: nada foi trocado.';
      end if;
      execute replace(v_def, v_de, 'if p_avaliacao = ''corrigir'' and r.acao <> ''retomou'' then');
    end if;
  end;

  -- -------------------------------------------------------------------
  -- 6. Vale daqui para a frente
  -- -------------------------------------------------------------------
  execute $ddl$
insert into public.app_settings (key, value, description)
values ('ia.retomada', jsonb_build_object('quente_desde', now()),
        'A IA que atende retoma o contato com o cliente que parou de responder (Imova).')
on conflict (key) do update set value = public.app_settings.value || excluded.value;
  $ddl$;
end
$imova$;
