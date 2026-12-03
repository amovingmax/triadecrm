-- =====================================================================
-- O Diretor passa o trabalho na hora (Imova, 03/12/2026)
-- =====================================================================
-- Pedido do dono (03/12): "se chegou uma demanda para aquele agente, ele deve
-- estar trabalhando instantaneamente naquela demanda" e "um agente Diretor que
-- será o responsável por informar o que cada agente fará". A Etapa 1 (só o
-- site) mostrou o fluxo; esta é a Etapa 2.
--
-- ANTES: o Oportunidades, a Prospecção e a Avaliadora trabalhavam em horário
-- marcado (segunda e quinta às 10h, 10h30 e 10h45; todo dia às 6h15 e 6h30),
-- mesmo com a demanda pronta horas antes.
--
-- AGORA: `app.diretor_rodar()`, a cada minuto pelo pg_cron, olha o que
-- chegou e passa ao agente certo, anotando cada passagem em
-- `public.diretor_passagens` (a aba Agentes escuta esta tabela ao vivo). O
-- Diretor é regra, sem IA: não custa nada. O trabalho de cada agente é o
-- MESMO de antes, pelas mesmas funções, só que mais cedo:
--
--   * A coleta do Cientista acabou (fila vazia, nenhuma coleta rodando e a
--     veracidade já conferida depois da última): Oportunidades analisa os
--     terrenos novos (`oportunidades_rodar`) e a Prospecção refaz o público
--     dos anúncios cuja entrada mudou (`publico_rodar`). Uma vez por rodada,
--     como antes. Se a veracidade não terminar em 1 hora, passa assim mesmo.
--   * Um anúncio nosso foi criado ou mudado, e ninguém mexe nele há 30
--     minutos: a Prospecção refaz o público SÓ dele (`app.publico_pedir`),
--     e só se a entrada mudou. Não refaz os outros (não gasta a mais).
--   * O público ficou pronto (nada mais na fila, ou 2 horas depois): a
--     Prospecção monta os roteiros dos terrenos grandes que mudaram
--     (`compradoras_rodar`, que também renova a carga da Receita a cada 28 dias).
--   * O dia de uma conversa acabou e ela está parada há 3 horas: a Avaliadora
--     avalia o atendimento daquele dia (o mesmo `avaliar_atendimento`). A nota
--     é uma por conversa e dia, por isso o dia precisa ter acabado.
--   * O cliente esquentou há 12 horas: a Avaliadora procura o que deu certo
--     (`ia_acertos_enfileirar`, com a mesma espera de 12 horas).
--   * As oportunidades novas já foram analisadas: o aviso aos admins sai
--     (`oportunidades_avisar`), entre 8h e 20h em Natal.
--
-- O Corretor (10 s) e o Funil (1 min) já trabalham na hora e não mudam. A IA
-- que atende não muda. O freio do orçamento continua valendo: tudo passa
-- pelas mesmas portas (`app.ia_enfileirar`, `app.esteira_enfileirar`).
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   select cron.unschedule('diretor_rodar');
--   select cron.schedule('oportunidades_rodar', '0 13 * * 1,4', 'select app.oportunidades_rodar()');
--   select cron.schedule('oportunidades_avisar', '0 14 * * 1,4', 'select app.oportunidades_avisar()');
--   select cron.schedule('publico_rodar', '30 13 * * 1,4', 'select app.publico_rodar()');
--   select cron.schedule('compradoras_rodar', '45 13 * * 1,4', 'select app.compradoras_rodar()');
--   select cron.schedule('ia_juiza_enfileirar', '15 9 * * *', 'select app.ia_juiza_enfileirar()');
--   select cron.schedule('ia_acertos_enfileirar', '30 9 * * *', 'select app.ia_acertos_enfileirar()');
--   e, se quiser apagar o resto: reaplicar app.diario_tudo (20261201200000),
--   tirar `diretor_passagens` da publicação `supabase_realtime`, drop de
--   app.diretor_rodar, app.diretor_passar, app.diretor_marcas e
--   public.diretor_passagens. `app.publico_pedir` pode ficar (o
--   `publico_rodar` passou a usá-la, com o mesmo efeito).
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O Diretor é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. As passagens (o que a aba mostra) e as marcas (onde o Diretor parou)
  -- -------------------------------------------------------------------
  execute $ddl$
create table if not exists public.diretor_passagens (
  id              bigint generated always as identity primary key,
  em              timestamptz not null default clock_timestamp(),
  para            text not null check (para in ('corretor', 'cientista', 'avaliadora',
                                                'funil', 'oportunidades', 'prospeccao')),
  tarefa          text not null check (tarefa ~ '^[a-z_]{3,40}$'),
  -- Por que passou, em código curto (a frase fica na tela).
  porque          text not null check (porque ~ '^[a-z0-9_]{1,60}$'),
  quantos         integer not null default 1 check (quantos >= 1),
  conversation_id uuid references public.conversations (id) on delete set null,
  imovel_codigo   text check (char_length(imovel_codigo) between 1 and 80)
);
create index if not exists diretor_passagens_em_idx on public.diretor_passagens (em desc);

comment on table public.diretor_passagens is
  'O Diretor (Imova, 03/12/2026): cada trabalho que app.diretor_rodar passou a um agente, com o porquê e quantos. Só ids e códigos. Gravado só por app.diretor_passar.';

alter table public.diretor_passagens enable row level security;
drop policy if exists diretor_passagens_select on public.diretor_passagens;
create policy diretor_passagens_select on public.diretor_passagens
  for select to authenticated using ((select app.is_manager()));
revoke all on public.diretor_passagens from anon, authenticated, service_role;
grant select on public.diretor_passagens to authenticated, service_role;

create table if not exists app.diretor_marcas (
  chave       text primary key check (chave in ('mercado', 'anuncios', 'roteiro_pendente', 'avaliadora')),
  em          timestamptz,
  ultimo_erro text check (char_length(ultimo_erro) <= 2000),
  erro_em     timestamptz
);
alter table app.diretor_marcas enable row level security;
revoke all on table app.diretor_marcas from public, anon, authenticated;
comment on table app.diretor_marcas is
  'Até onde o Diretor já passou: a última coleta passada (mercado), o último anúncio mudado (anuncios) e o público que espera virar roteiro (roteiro_pendente); avaliadora só guarda o erro. Com o último erro de cada parte.';
  $ddl$;

  -- Começa de agora: o que já passou pelos horários antigos não é passado de novo.
  insert into app.diretor_marcas (chave, em)
  values ('mercado', (select max(c.fim) from public.mercado_coletas c)),
         ('anuncios', now()),
         ('roteiro_pendente', null),
         ('avaliadora', null)
  on conflict (chave) do nothing;

  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public'
                        and tablename = 'diretor_passagens') then
    execute 'alter publication supabase_realtime add table public.diretor_passagens';
  end if;

  -- -------------------------------------------------------------------
  -- 2. O público de UM anúncio (o publico_rodar passa a usar a mesma peça)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.publico_pedir(p_anuncio uuid, p_agora timestamptz default now())
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  p       record;
  v_chave text;
  v_job   text;
begin
  if not exists (select 1 from public.anuncios a
                  where a.id = p_anuncio and a.excluido_em is null and a.situacao in ('no_ar', 'rascunho')) then
    return false;
  end if;
  select x.situacao, x.chave, x.tentativas, x.enfileirado_em into p
    from public.anuncio_publico x where x.anuncio_id = p_anuncio;
  v_chave := md5(app.publico_entrada_bruta(p_anuncio)::text);
  if p.situacao = 'na_fila' then
    -- Parado na fila há mais de 20 horas: mais uma tentativa.
    if p.enfileirado_em >= p_agora - interval '20 hours' or p.tentativas >= 3 then
      return false;
    end if;
  elsif p.chave is not distinct from v_chave then
    return false;
  end if;
  insert into public.anuncio_publico (anuncio_id, situacao, chave, tentativas, enfileirado_em)
  values (p_anuncio, 'na_fila', v_chave, 1, p_agora)
  on conflict (anuncio_id) do update
     set situacao = 'na_fila', chave = excluded.chave, enfileirado_em = p_agora,
         tentativas = case when anuncio_publico.situacao = 'na_fila' then anuncio_publico.tentativas + 1 else 1 end;
  v_job := 'montar_publico:' || p_anuncio || ':' || left(v_chave, 12) || ':'
           || (select x.tentativas from public.anuncio_publico x where x.anuncio_id = p_anuncio);
  perform app.esteira_enfileirar('ai_jobs',
    jsonb_build_object('purpose', 'montar_publico', 'chave', v_job, 'anuncio_id', p_anuncio), v_job);
  return true;
end $$;
revoke all on function app.publico_pedir(uuid, timestamptz) from public, anon, authenticated;

create or replace function app.publico_rodar(p_agora timestamp with time zone default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r       record;
  v_n     integer := 0;
begin
  -- 1. O acerto das sugestões abertas (conta para a Avaliadora).
  update public.anuncio_publico_combina k
     set contato_em = x.contato_em, respondeu_em = x.respondeu_em, atualizado_em = p_agora
    from public.anuncio_publico_combina k2
    cross join lateral app.publico_acerto(k2.id) x
   where k.id = k2.id and k.situacao = 'aberta' and k.respondeu_em is null
     and (x.contato_em is distinct from k.contato_em or x.respondeu_em is distinct from k.respondeu_em);

  -- 2. O que ficou na fila volta, até três vezes; depois, erro.
  update public.anuncio_publico
     set situacao = case when feito_em is null then 'erro' else 'pronto' end,
         erro = 'A IA não respondeu depois de três tentativas.'
   where situacao = 'na_fila' and tentativas >= 3 and enfileirado_em < p_agora - interval '20 hours';

  -- 3. Os anúncios no ar ou em rascunho cujo público falta, ou cuja entrada mudou
  -- (a conta de cada um está em app.publico_pedir, que o Diretor também usa).
  for r in
    select a.id
      from public.anuncios a
     where a.excluido_em is null and a.situacao in ('no_ar', 'rascunho')
     order by (a.situacao = 'no_ar') desc, a.codigo
     limit 40
  loop
    if app.publico_pedir(r.id, p_agora) then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function app.publico_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. O Diretor
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diretor_passar(
  p_para text, p_tarefa text, p_porque text, p_quantos integer,
  p_conversa uuid default null, p_imovel text default null, p_em timestamptz default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.diretor_passagens (em, para, tarefa, porque, quantos, conversation_id, imovel_codigo)
  select coalesce(p_em, clock_timestamp()), p_para, p_tarefa, p_porque, p_quantos, p_conversa, p_imovel
   where coalesce(p_quantos, 0) >= 1;
$$;
revoke all on function app.diretor_passar(text, text, text, integer, uuid, text, timestamptz)
  from public, anon, authenticated;

create or replace function app.diretor_rodar(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res       jsonb := '{}'::jsonb;
  v_marca     timestamptz;
  v_fim       timestamptz;
  v_fila      bigint;
  v_n         integer;
  v_r         jsonb;
  v_cfg       jsonb;
  v_hoje      date := (p_agora at time zone 'America/Fortaleza')::date;
  v_dias      integer;
  v_treino    uuid;
  v_ultimo    timestamptz;
  v_ate       timestamptz;
  r           record;
begin
  -- Um Diretor por vez: se o minuto anterior ainda está rodando, este sai.
  if not pg_try_advisory_xact_lock(hashtext('app.diretor_rodar')) then
    return jsonb_build_object('rodou', false, 'motivo', 'ocupado');
  end if;

  -- A. A coleta do Cientista acabou: Oportunidades e o público de cada anúncio.
  begin
    if app.mercado_ligado() then
      select m.em into v_marca from app.diretor_marcas m where m.chave = 'mercado';
      select max(c.fim) into v_fim from public.mercado_coletas c where c.fim is not null;
      select coalesce(sum(x.queue_length), 0) into v_fila from pgmq.metrics('mercado_coleta') x;
      if v_fim is not null and v_fim > coalesce(v_marca, '-infinity'::timestamptz)
         and v_fila = 0
         and not exists (select 1 from public.mercado_coletas c
                          where c.fim is null and c.inicio > p_agora - interval '3 hours')
         and (not exists (select 1 from app.mercado_pendencias q
                           where q.chave = 'veracidade' and (q.pendente or q.ultima_fim is null or q.ultima_fim < v_fim))
              or v_fim < p_agora - interval '1 hour') then
        v_n := app.oportunidades_rodar(p_agora);
        perform app.diretor_passar('oportunidades', 'avaliar_oportunidade', 'coleta_acabou', v_n);
        v_res := v_res || jsonb_build_object('oportunidades', v_n);
        v_n := app.publico_rodar(p_agora);
        perform app.diretor_passar('prospeccao', 'montar_publico', 'coleta_acabou', v_n);
        v_res := v_res || jsonb_build_object('publico', v_n);
        update app.diretor_marcas set em = v_fim where chave = 'mercado';
        update app.diretor_marcas set em = p_agora where chave = 'roteiro_pendente';
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'mercado';
  end;

  -- B. Um anúncio nosso foi criado ou mudado, e ninguém mexe nele há 30 minutos:
  -- só o público dele, e só se a entrada mudou.
  begin
    select m.em into v_marca from app.diretor_marcas m where m.chave = 'anuncios';
    v_ate := p_agora - interval '30 minutes';
    v_ultimo := null;
    v_n := 0;
    for r in
      select a.id, a.codigo, a.updated_at
        from public.anuncios a
       where a.updated_at > coalesce(v_marca, p_agora) and a.updated_at <= v_ate
       order by a.updated_at
       limit 30
    loop
      if app.publico_pedir(r.id, p_agora) then
        perform app.diretor_passar('prospeccao', 'montar_publico', 'anuncio_mudou', 1, null, r.codigo);
        v_n := v_n + 1;
      end if;
      v_ultimo := r.updated_at;
    end loop;
    if v_ultimo is not null then
      update app.diretor_marcas set em = v_ultimo where chave = 'anuncios';
      if v_n > 0 then
        update app.diretor_marcas set em = p_agora where chave = 'roteiro_pendente';
        v_res := v_res || jsonb_build_object('publico_do_anuncio', v_n);
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'anuncios';
  end;

  -- C. O público ficou pronto: os roteiros dos terrenos grandes.
  begin
    select m.em into v_marca from app.diretor_marcas m where m.chave = 'roteiro_pendente';
    if v_marca is not null
       and (not exists (select 1 from public.anuncio_publico p
                         where p.situacao = 'na_fila' and p.enfileirado_em > p_agora - interval '20 hours')
            or v_marca < p_agora - interval '2 hours') then
      v_r := app.compradoras_rodar(p_agora);
      perform app.diretor_passar('prospeccao', 'montar_roteiro', 'publico_pronto',
                                 coalesce((v_r ->> 'roteiros')::integer, 0));
      if v_r ->> 'carga' is not null then
        perform app.diretor_passar('prospeccao', 'carregar_empresas', 'carga_vencida', 1);
      end if;
      update app.diretor_marcas set em = null where chave = 'roteiro_pendente';
      v_res := v_res || jsonb_build_object('roteiros', v_r);
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'roteiro_pendente';
  end;

  -- D. As oportunidades novas já foram analisadas: o aviso aos admins, em horário de gente.
  begin
    if extract(hour from p_agora at time zone 'America/Fortaleza') between 8 and 19
       and exists (select 1 from public.mercado_oportunidades o
                    where o.situacao = 'aberta' and o.avisado_em is null)
       and not exists (select 1 from public.mercado_oportunidades o
                        where o.situacao = 'na_fila' and o.enfileirado_em > p_agora - interval '2 hours') then
      v_res := v_res || jsonb_build_object('avisos', app.oportunidades_avisar(p_agora));
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'mercado';
  end;

  -- E. O dia da conversa acabou e ela está parada há 3 horas: a Avaliadora avalia o atendimento.
  begin
    v_cfg := app.ia_juiza_config();
    if coalesce((v_cfg ->> 'ligada')::boolean, false) then
      v_dias := greatest(least(coalesce((v_cfg ->> 'dias_para_tras')::int, 7), 30), 1);
      v_treino := app.ia_conversa_de_treino();
      v_n := 0;
      for r in
        select x.conversation_id, x.dia
          from (select q.conversation_id, (q.criada_em at time zone 'America/Fortaleza')::date as dia
                  from public.ia_respostas q
                 where q.message_id is not null and q.acao <> 'retomou'
                   and q.criada_em >= ((v_hoje - v_dias)::timestamp at time zone 'America/Fortaleza')
                   and q.criada_em <  (v_hoje::timestamp at time zone 'America/Fortaleza')
                   and q.conversation_id is distinct from v_treino
                 group by 1, 2) x
         where not exists (select 1 from public.ia_atendimento_notas n
                            where n.conversation_id = x.conversation_id and n.dia = x.dia)
           and not exists (select 1 from public.ingest_dedup d
                            where d.queue = 'ai_jobs'
                              and d.idempotency_key = 'avaliar_atendimento:' || x.conversation_id || ':' || x.dia)
           and not exists (select 1 from public.ia_trabalho_adiado t
                            where t.chave = 'avaliar_atendimento:' || x.conversation_id || ':' || x.dia)
           and coalesce((select max(m.created_at) from public.messages m
                          where m.conversation_id = x.conversation_id), '-infinity'::timestamptz)
               <= p_agora - interval '3 hours'
         order by x.dia, x.conversation_id
         limit 50
      loop
        v_r := app.ia_enfileirar('avaliar_atendimento',
                                 jsonb_build_object('conversation_id', r.conversation_id, 'dia', r.dia),
                                 r.conversation_id::text || ':' || r.dia::text);
        if coalesce((v_r ->> 'enfileirado')::boolean, false) then
          perform app.diretor_passar('avaliadora', 'avaliar_atendimento', 'conversa_esfriou', 1, r.conversation_id);
          v_n := v_n + 1;
        end if;
      end loop;
      if v_n > 0 then
        v_res := v_res || jsonb_build_object('atendimentos', v_n);
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'avaliadora';
  end;

  -- F. O cliente esquentou há 12 horas (ou um acerto parado voltou): a Avaliadora procura o que deu certo.
  begin
    if exists (select 1 from public.funil_mudancas fm
                where ((fm.de = 'frio' and fm.para in ('morno', 'quente')) or (fm.de = 'morno' and fm.para = 'quente'))
                  and fm.em <= p_agora - interval '12 hours' and fm.em > p_agora - interval '35 days'
                  and not exists (select 1 from public.ia_acertos a where a.mudanca_id = fm.id))
       or exists (select 1 from public.ia_acertos a
                   where a.situacao = 'na_fila' and a.enfileirado_em < p_agora - interval '20 hours') then
      v_n := app.ia_acertos_enfileirar(p_agora);
      insert into public.diretor_passagens (em, para, tarefa, porque, quantos, conversation_id)
      select clock_timestamp(), 'avaliadora', 'aprender_acerto',
             case when a.tentativas > 1 then 'acerto_parado' else 'esquentou_ha_12h' end, 1, a.conversation_id
        from public.ia_acertos a
       where a.situacao = 'na_fila' and a.enfileirado_em = p_agora;
      if v_n > 0 then
        v_res := v_res || jsonb_build_object('acertos', v_n);
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'avaliadora';
  end;

  return jsonb_build_object('rodou', true) || v_res;
end $$;
revoke all on function app.diretor_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O diário mostra as passagens (id 'passagem:N', agente 'diretor')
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
  -- A sugestão de etapa nasce no banco, pela regra, sem tarefa na fila.
  select 'etapa:' || s.id, null, 'funil', 'sugerir_etapa', 'feito',
         s.criada_em, s.criada_em, s.conversation_id, null, s.motivo,
         app.diario_com_quem(s.conversation_id), '{}'::jsonb, 'funil'
    from public.funil_sugestoes s
   where s.criada_em >= p_desde and s.criada_em < p_ate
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

  -- -------------------------------------------------------------------
  -- 5. O relógio: sai o horário marcado de cada um, entra o Diretor a cada minuto
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname)
       from cron.job j
      where j.jobname in ('oportunidades_rodar', 'oportunidades_avisar', 'publico_rodar',
                          'compradoras_rodar', 'ia_juiza_enfileirar', 'ia_acertos_enfileirar');
    perform cron.schedule('diretor_rodar', '* * * * *', $cron$select app.diretor_rodar()$cron$);
  end if;
end
$imova$;
