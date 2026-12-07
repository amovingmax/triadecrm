-- =====================================================================
-- O Funil muda a etapa quando é fato (Imova, 07/12/2026)
-- =====================================================================
-- Passo 3 das funções dos agentes. Decisão 9 da entrevista de 04/12/2026: o Funil
-- muda a etapa do negócio sozinho quando é fato (visita na agenda, visita feita,
-- proposta), anotando "mudado pelo Funil", e a equipe pode desfazer. Em 07/12 o dono
-- concordou que só o que está REGISTRADO no CRM muda sozinho, e o que o Funil só leu
-- na conversa continua sugestão ("Concordo, pode montar no localhost").
--
-- O QUE MUDA. Na rotina de cada minuto (`app.funil_sugerir_etapas`, no fim de
-- `app.funil_rodar`), quando a etapa calculada vem de um destes três fatos, o Funil
-- muda a etapa em vez de deixar a sugestão esperando a equipe:
--   visita_na_agenda  há uma visita futura na agenda (reunião marcada ou confirmada,
--                     ou a visita aceita pelo aviso do celular)       → Visita marcada
--   visita_feita      a equipe registrou a visita como feita          → Visita realizada
--   fez_proposta      o cliente fez uma proposta (aviso de decisão)
--                     que os admins não recusaram                     → Proposta
-- A regra de cada fato é a de 30/11 (`app.funil_etapa_calcular`), sem mudança: só
-- para a frente, nunca "Negócio fechado", o que uma pessoa fez depois do fato vence,
-- a reserva que espera o cliente confirmar não conta e concluir a conversa não prova
-- visita.
--
-- CONTINUA SÓ SUGESTÃO: Perdido e Nutrição, e o que o Funil só leu na conversa
-- (visita_combinada, visita_contada, proposta_na_conversa).
--
-- COMO FICA ANOTADO:
--   * no histórico do negócio, "Mudado pelo Funil: <o fato>." (sem `changed_by`, como
--     as mudanças do CRM sozinho);
--   * na tabela das sugestões, a linha fica com situacao = 'mudada' (sem
--     `decidida_por`); a sugestão que já estava aberta para o mesmo fato é a que muda;
--   * o próximo passo é o mesmo que o "Mudar etapa" da equipe escreve (Fazer a visita,
--     Enviar a proposta, Acompanhar a proposta);
--   * no diário dos agentes, "Mudou a etapa" (`mudar_etapa`).
-- Nada vai ao cliente, nenhum aviso novo no celular, nenhuma chamada de IA. Se a
-- mudança falhar, a sugestão fica aberta para a equipe, como antes.
--
-- DESFAZER (a equipe, na conversa): `public.funil_mudanca_desfazer` volta o negócio à
-- etapa de antes, em nome de quem clicou, com o motivo no histórico; a linha fica
-- 'desfeita'. O mesmo fato não muda a etapa de novo: só um fato mais novo.
--
-- O núcleo da mudança (`app.funil_etapa_aplicar`) passa a ser o mesmo do "Mudar etapa"
-- da equipe: `public.funil_sugestao_confirmar` chama-o, com o resultado de antes.
--
-- DESLIGAR, sem publicar nada (o Funil volta a só sugerir):
--   update public.app_settings set value = jsonb_set(value, '{ligado}', 'false')
--    where key = 'funil.muda_etapa';
-- COMO DESFAZER A MIGRAÇÃO: desligar; reaplicar `app.funil_sugerir_etapas` e
-- `public.funil_sugestao_confirmar` da 20261130233000 e `app.diario_tudo` da
-- 20261203150000; drop de `public.funil_mudanca_desfazer(bigint)`,
-- `app.funil_etapa_aplicar(bigint, uuid)` e `app.funil_muda_sozinho(text)`;
--   update public.funil_sugestoes set situacao = 'aceita' where situacao in ('mudada', 'desfeita');
-- e a restrição funil_sugestoes_situacao_check volta à de 30/11; drop das colunas
-- desfeita_em e desfeita_por;
--   delete from public.app_settings where key = 'funil.muda_etapa';
-- Na KOMUNE não faz nada.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O Funil que muda a etapa é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A tabela: a mudança do Funil e o desfazer da equipe
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.funil_sugestoes drop constraint if exists funil_sugestoes_situacao_check;
alter table public.funil_sugestoes add constraint funil_sugestoes_situacao_check
  check (situacao in ('aberta', 'aceita', 'recusada', 'retirada', 'mudada', 'desfeita'));
alter table public.funil_sugestoes
  add column if not exists desfeita_em  timestamptz,
  add column if not exists desfeita_por uuid references public.profiles (id) on delete set null;

comment on table public.funil_sugestoes is
  'A etapa que o Funil sugere para o negócio de um cliente, com o motivo, e o que a equipe decidiu (Imova, 30/11/2026). Desde 07/12/2026, quando o fato está registrado no CRM (visita na agenda, visita feita, proposta), o Funil muda a etapa sozinho (situacao mudada) e a equipe pode desfazer (desfeita). Escrita só por app.funil_sugerir_etapas, app.funil_etapa_aplicar, public.funil_sugestao_confirmar, public.funil_sugestao_recusar e public.funil_mudanca_desfazer.';
comment on column public.funil_sugestoes.situacao is
  'aberta: esperando a equipe; aceita: uma pessoa mudou a etapa; recusada: "Agora não"; retirada: o fato deixou de valer ou a etapa mudou por outro caminho; mudada: o Funil mudou sozinho (07/12/2026); desfeita: o Funil mudou e a equipe desfez.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A chave: ligado
  -- -------------------------------------------------------------------
  insert into public.app_settings (key, value, description)
  values ('funil.muda_etapa', jsonb_build_object('ligado', true),
          'O Funil muda a etapa sozinho quando o fato está no CRM: visita na agenda, visita feita, proposta (07/12/2026). Desligado, ele só sugere.')
  on conflict (key) do nothing;

  -- -------------------------------------------------------------------
  -- 3. Quais fatos mudam sozinhos, e o núcleo da mudança
  -- -------------------------------------------------------------------
  execute $ddl$
-- Os fatos registrados no CRM. O que vem só da leitura da conversa, Perdido e
-- Nutrição continuam com a equipe.
create or replace function app.funil_muda_sozinho(p_motivo text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_motivo in ('visita_na_agenda', 'visita_feita', 'fez_proposta'), false)
$$;
revoke all on function app.funil_muda_sozinho(text) from public, anon, authenticated;

-- Muda a etapa de uma sugestão aberta: em nome de quem clicou (p_quem) ou do Funil
-- (p_quem nulo). Confere tudo de novo antes. O mesmo caminho do "Mudar etapa" de
-- 30/11: o motivo no histórico, a visita como próxima ação, nenhum compromisso novo.
create or replace function app.funil_etapa_aplicar(p_id bigint, p_quem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s         public.funil_sugestoes%rowtype;
  d         public.deals%rowtype;
  x         record;
  v_cfg     jsonb := app.ficha_automatica_config();
  v_texto   text;
  v_antes   text;
  v_espera  boolean;       -- o cliente escreveu por último, e nem a IA respondeu
  v_acao    text;
  v_acao_em timestamptz;
begin
  select * into s from public.funil_sugestoes f where f.id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if s.situacao <> 'aberta' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', s.situacao);
  end if;
  select * into d from public.deals y where y.id = s.deal_id for update;
  if d.stage_id <> s.de_etapa then
    return jsonb_build_object('ok', false, 'motivo', 'etapa_mudou');
  end if;
  -- O fato ainda vale? (A visita pode ter sido cancelada há segundos.)
  select * into x from app.funil_etapa_calcular(s.conversation_id, now()) y
   where y.deal_id = s.deal_id and y.para_etapa = s.para_etapa;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_vale_mais');
  end if;
  if p_quem is null then
    -- O Funil só muda o que é fato no CRM, e só com a chave ligada.
    if not app.funil_muda_sozinho(x.motivo)
       or not coalesce((select (a.value ->> 'ligado')::boolean from public.app_settings a
                         where a.key = 'funil.muda_etapa'), false) then
      return jsonb_build_object('ok', false, 'motivo', 'fica_com_a_equipe');
    end if;
  elsif x.motivo in ('sem_interesse', 'fechou_com_outro', 'visita_combinada') then
    -- Estes pedem um dado (o motivo da perda, a data da visita): vão pela folha de mover.
    return jsonb_build_object('ok', false, 'motivo', 'precisa_da_folha');
  end if;

  -- O próximo passo da etapa nova, com o texto e o prazo de `proxima_acao_calcular`.
  -- Ela só conta resposta de gente: numa conversa que a IA já respondeu, escreveria
  -- "Responder a mensagem". Se o cliente espera mesmo, quem escreve é ela.
  select coalesce(max(m.created_at) filter (where m.direction = 'in'::app.msg_direction)
                  > max(m.created_at) filter (where m.direction = 'out'::app.msg_direction
                                                and m.status not in ('queued'::app.msg_status, 'failed'::app.msg_status)),
                  true)
    into v_espera
    from public.messages m
   where m.conversation_id = s.conversation_id
     and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type);
  if x.motivo = 'visita_na_agenda' or not v_espera then
    select n.texto, n.em into v_acao, v_acao_em
      from public.stages st
      join (values
        ('demonstracao_marcada',   'Fazer a visita',            x.quando),
        ('demonstracao_realizada', 'Enviar a proposta',         app.proxima_acao_dia(now(), 1)),
        ('parceria_aceita',        'Acompanhar a proposta',
           app.proxima_acao_dia(now(), coalesce((v_cfg ->> 'acompanhar_em_dias')::int, 3))),
        ('nutricao',               'Reativar com uma novidade',
           app.proxima_acao_dia(now(), coalesce((v_cfg ->> 'reativar_em_dias')::int, 30)))
      ) n (slug, texto, em) on n.slug = st.slug
     where st.id = s.para_etapa;
  end if;

  -- O motivo vai no mesmo comando, para o histórico; o GUC cobre a repetição do
  -- mesmo texto, como em `public.move_deal`.
  v_texto := case when p_quem is null then 'Mudado pelo Funil: ' else 'Sugestão do Funil: ' end
             || app.funil_sugestao_texto(x.motivo, x.quando);
  v_antes := current_setting('app.stage_reason', true);
  perform set_config('app.stage_reason', v_texto, true);
  update public.deals y
     set stage_id = s.para_etapa,
         stage_change_reason = v_texto,
         -- Negócio sem dono: quem move assume, como na folha de mover. O Funil não assume.
         owner_id = coalesce(y.owner_id, p_quem),
         next_action = v_acao,
         next_action_at = v_acao_em
   where y.id = d.id;
  perform set_config('app.stage_reason', coalesce(v_antes, ''), true);

  update public.funil_sugestoes f
     set situacao = case when p_quem is null then 'mudada' else 'aceita' end,
         decidida_em = now(), decidida_por = p_quem,
         motivo = x.motivo, fato_em = x.fato_em, quando = x.quando,
         texto = app.funil_sugestao_texto(x.motivo, x.quando)
   where f.id = s.id;

  -- O cliente está esperando: a regra escreve "Responder a mensagem" já, sem esperar
  -- o próximo minuto.
  if v_acao is null then
    begin
      perform app.proxima_acao_gravar(d.id);
    exception when others then
      raise warning 'proxima_acao_gravar (%): % (%)', d.id, sqlerrm, sqlstate;
    end;
  end if;
  return jsonb_build_object('ok', true, 'para', (select st.name from public.stages st where st.id = s.para_etapa));
end $$;
comment on function app.funil_etapa_aplicar(bigint, uuid) is
  'Muda a etapa de uma sugestão aberta do Funil, conferindo tudo de novo (Imova, 07/12/2026): p_quem = quem clicou em "Mudar etapa"; nulo = o Funil sozinho, só para visita na agenda, visita feita e proposta, com a chave funil.muda_etapa ligada.';
revoke all on function app.funil_etapa_aplicar(bigint, uuid) from public, anon, authenticated;

create or replace function public.funil_sugestao_confirmar(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu uuid := auth.uid();
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  return app.funil_etapa_aplicar(p_id, v_eu);
end $$;
comment on function public.funil_sugestao_confirmar(bigint) is
  'A equipe aceita a etapa sugerida pelo Funil (Imova, 30/11/2026; admin, gestor e SDR): confere tudo de novo e muda a etapa em nome de quem clicou (app.funil_etapa_aplicar, 07/12/2026). precisa_da_folha = pede um dado e sai por move_deal.';
revoke all on function public.funil_sugestao_confirmar(bigint) from public, anon;
grant execute on function public.funil_sugestao_confirmar(bigint) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A rotina: o fato do CRM muda a etapa; o resto continua sugestão
  -- -------------------------------------------------------------------
  execute $ddl$
-- Devolve quantas linhas novas nasceram (sugestões e mudanças).
create or replace function app.funil_sugerir_etapas(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n      int := 0;
  v_ligado boolean := coalesce((select (a.value ->> 'ligado')::boolean from public.app_settings a
                                 where a.key = 'funil.muda_etapa'), false);
  v_auto   boolean;
  v_id     bigint;
  v_r      jsonb;
  k        record;
  a        public.funil_sugestoes%rowtype;
  x        record;
begin
  -- 1. A etapa já mudou. Se uma pessoa levou para a sugerida (pelo botão, pela
  -- folha ou pelo quadro), foi aceita; se foi o CRM sozinho, ou outra etapa, sai.
  update public.funil_sugestoes s
     set situacao     = case when h.changed_at is not null then 'aceita' else 'retirada' end,
         decidida_por = h.changed_by,
         decidida_em  = coalesce(h.changed_at, p_agora)
    from public.deals d
    left join lateral (
      select y.changed_by, y.changed_at
        from public.deal_stage_history y
        join public.funil_sugestoes z on z.deal_id = y.deal_id and z.situacao = 'aberta'
       where y.deal_id = d.id and y.to_stage_id = z.para_etapa
         and y.changed_at >= z.criada_em and y.changed_by is not null
       order by y.changed_at, y.id
       limit 1) h on true
   where d.id = s.deal_id and s.situacao = 'aberta' and d.stage_id <> s.de_etapa;

  -- 2. Cada conversa com movimento nos últimos 60 dias, ou com sugestão aberta.
  for k in
    select c.id
      from public.funil_clientes f
      join public.conversations c on c.id = f.conversation_id
     where (f.temperatura <> 'fora' and c.last_inbound_at > p_agora - interval '60 days')
        or exists (select 1 from public.funil_sugestoes s
                    where s.conversation_id = c.id and s.situacao = 'aberta')
     order by c.last_inbound_at desc nulls last
     limit 1000
  loop
    -- Uma conversa com problema não segura as outras.
    begin
      a := null;
      select * into a from public.funil_sugestoes s
       where s.conversation_id = k.id and s.situacao = 'aberta';
      x := null;
      select * into x from app.funil_etapa_calcular(k.id, p_agora);
      -- O fato está no CRM: o Funil muda a etapa (07/12/2026).
      v_auto := v_ligado and x.deal_id is not null and app.funil_muda_sozinho(x.motivo);

      if x.deal_id is not null and a.id is not null
         and a.deal_id = x.deal_id and a.para_etapa = x.para_etapa then
        -- A mesma sugestão: só acompanha o motivo e a data (a visita remarcada). Se o
        -- fato é do CRM, o Funil muda a etapa por ela mesma (a aberta antes de 07/12).
        update public.funil_sugestoes s
           set motivo = x.motivo, fato_em = x.fato_em, quando = x.quando,
               texto = app.funil_sugestao_texto(x.motivo, x.quando)
         where s.id = a.id and (s.motivo, s.fato_em, s.quando) is distinct from (x.motivo, x.fato_em, x.quando);
        v_id := a.id;
      else
        if a.id is not null then
          update public.funil_sugestoes s set situacao = 'retirada', decidida_em = p_agora where s.id = a.id;
        end if;
        if x.deal_id is null
           -- "Agora não", ou o Funil mudou e a equipe desfez: só um fato mais novo volta.
           or exists (select 1 from public.funil_sugestoes s
                       where s.deal_id = x.deal_id and s.para_etapa = x.para_etapa
                         and s.situacao in ('recusada', 'desfeita') and s.fato_em >= x.fato_em)
           -- Outra conversa da mesma ficha já sugeriu.
           or exists (select 1 from public.funil_sugestoes s
                       where s.deal_id = x.deal_id and s.situacao = 'aberta') then
          continue;
        end if;
        insert into public.funil_sugestoes (deal_id, conversation_id, de_etapa, para_etapa, motivo,
                                            texto, fato_em, quando, criada_em)
        values (x.deal_id, k.id, x.de_etapa, x.para_etapa, x.motivo,
                app.funil_sugestao_texto(x.motivo, x.quando), x.fato_em, x.quando, p_agora)
        returning id into v_id;
        v_n := v_n + 1;
      end if;
      if v_auto then
        -- Se a mudança falhar, a sugestão fica aberta para a equipe, como antes.
        begin
          v_r := app.funil_etapa_aplicar(v_id, null);
          if not coalesce((v_r ->> 'ok')::boolean, false) then
            raise warning 'funil_etapa_aplicar (%): %', v_id, v_r;
          end if;
        exception when others then
          raise warning 'funil_etapa_aplicar (%): % (%)', v_id, sqlerrm, sqlstate;
        end;
      end if;
    exception when others then
      raise warning 'funil_sugerir_etapas (%): % (%)', k.id, sqlerrm, sqlstate;
    end;
  end loop;
  return v_n;
end $$;
comment on function app.funil_sugerir_etapas(timestamptz) is
  'Cria, atualiza e encerra as sugestões de etapa do Funil (Imova, 30/11/2026) e, desde 07/12/2026, com a chave funil.muda_etapa ligada, muda a etapa quando o fato está no CRM (visita na agenda, visita feita, proposta). Chamada no fim de app.funil_rodar.';
revoke all on function app.funil_sugerir_etapas(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O que a equipe faz: desfazer
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.funil_mudanca_desfazer(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu    uuid := auth.uid();
  s       public.funil_sugestoes%rowtype;
  d       public.deals%rowtype;
  v_texto text;
  v_antes text;
begin
  if v_eu is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into s from public.funil_sugestoes f where f.id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if s.situacao = 'desfeita' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_desfeita');
  end if;
  if s.situacao <> 'mudada' then
    return jsonb_build_object('ok', false, 'motivo', 'nao_foi_o_funil');
  end if;
  select * into d from public.deals y where y.id = s.deal_id for update;
  if d.stage_id <> s.para_etapa then
    return jsonb_build_object('ok', false, 'motivo', 'etapa_mudou');
  end if;

  v_texto := 'Desfeito pela equipe: o Funil tinha mudado para '
             || (select st.name from public.stages st where st.id = s.para_etapa) || '.';
  v_antes := current_setting('app.stage_reason', true);
  perform set_config('app.stage_reason', v_texto, true);
  update public.deals y
     set stage_id = s.de_etapa,
         stage_change_reason = v_texto
   where y.id = d.id;
  perform set_config('app.stage_reason', coalesce(v_antes, ''), true);

  update public.funil_sugestoes f
     set situacao = 'desfeita', desfeita_em = now(), desfeita_por = v_eu
   where f.id = s.id;

  -- A próxima ação volta a ser a da etapa de antes, já.
  begin
    perform app.proxima_acao_gravar(d.id);
  exception when others then
    raise warning 'proxima_acao_gravar (%): % (%)', d.id, sqlerrm, sqlstate;
  end;
  return jsonb_build_object('ok', true, 'para', (select st.name from public.stages st where st.id = s.de_etapa));
end $$;
comment on function public.funil_mudanca_desfazer(bigint) is
  'A equipe desfaz a etapa que o Funil mudou sozinho (Imova, 07/12/2026; admin, gestor e SDR): o negócio volta à etapa de antes, em nome de quem clicou. O mesmo fato não muda a etapa de novo.';
revoke all on function public.funil_mudanca_desfazer(bigint) from public, anon;
grant execute on function public.funil_mudanca_desfazer(bigint) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O diário: "Mudou a etapa" no lugar de "Sugeriu mudar a etapa"
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diario_tudo(p_desde timestamp with time zone, p_ate timestamp with time zone)
returns table(id text, diario_id bigint, agente text, tarefa text, situacao text,
              comecou_em timestamp with time zone, terminou_em timestamp with time zone,
              conversation_id uuid, imovel_codigo text, motivo text, com_quem text, numeros jsonb, origem text)
language sql
stable security definer
set search_path = ''
as $$
  select 'tarefa:' || d.id, d.id, d.agente, d.tarefa,
         -- A tarefa que passou de 10 minutos sem fim foi interrompida (o worker caiu no meio).
         case when d.situacao = 'fazendo' and d.comecou_em < clock_timestamp() - interval '10 minutes'
              then 'parou' else d.situacao end,
         d.comecou_em, d.terminou_em, d.conversation_id, d.imovel_codigo, d.motivo,
         case when d.conversation_id is null then null else app.diario_com_quem(d.conversation_id) end,
         '{}'::jsonb, d.origem
    from public.agentes_diario d
   where d.situacao <> 'nada_a_fazer' and d.comecou_em >= p_desde and d.comecou_em < p_ate
  union all
  select 'coleta:' || c.id, null, 'cientista', 'coletar',
         case c.situacao when 'ok' then 'feito' when 'erro' then 'erro'
              else case when c.inicio < clock_timestamp() - interval '2 hours' then 'parou' else 'fazendo' end end,
         c.inicio, c.fim, null, null, null, null,
         jsonb_build_object('fonte', c.fonte, 'anuncios', coalesce(c.quantos, 0), 'novos', coalesce(c.novos, 0)),
         'mercado'
    from public.mercado_coletas c
   where c.inicio >= p_desde and c.inicio < p_ate
  union all
  select 'estudo:' || m.id, null, 'cientista', 'estudar_imovel', 'feito',
         m.executado_em, m.executado_em, null, m.imovel_codigo, null, null,
         jsonb_build_object('vantagens', coalesce(m.n_argumentos, 0)), 'mercado'
    from public.mercado_motor_execucoes m
   where m.executado_em >= p_desde and m.executado_em < p_ate
  union all
  -- A sugestão de etapa nasce no banco, pela regra, sem tarefa na fila. Desde 07/12/2026,
  -- quando o fato está no CRM, o Funil muda a etapa: "Mudou a etapa", na hora em que mudou.
  select 'etapa:' || s.id, null, 'funil', x.tarefa, 'feito',
         x.em, x.em, s.conversation_id, null, s.motivo,
         app.diario_com_quem(s.conversation_id), '{}'::jsonb, 'funil'
    from public.funil_sugestoes s
   cross join lateral (
     select case when s.situacao in ('mudada', 'desfeita') then 'mudar_etapa' else 'sugerir_etapa' end as tarefa,
            case when s.situacao in ('mudada', 'desfeita') then s.decidida_em else s.criada_em end as em) x
   where x.em >= p_desde and x.em < p_ate
  union all
  -- O que o Diretor passou: a tarefa é a que ele passou; para quem e quantos vão em `numeros`.
  select 'passagem:' || p.id, null, 'diretor', p.tarefa, 'feito',
         p.em, p.em, p.conversation_id, p.imovel_codigo, p.porque,
         case when p.conversation_id is null then null else app.diario_com_quem(p.conversation_id) end,
         jsonb_build_object('para', p.para, 'quantos', p.quantos), 'diretor'
    from public.diretor_passagens p
   where p.em >= p_desde and p.em < p_ate
$$;
  $ddl$;
end $imova$;
