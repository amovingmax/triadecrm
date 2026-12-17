-- =====================================================================
-- A Meta fica sabendo quem virou visita e quem fechou (Imova, 17/12/2026)
--
-- Pedido do dono (17/12/2026): "Quero começar pelo item 1. Isso somente vale
-- para o ambiente da Imova." O item 1 é a metade que faltava do "pixel" de
-- 07/12: o CRM já guarda, de cada pessoa que chega tocando num anúncio de
-- clique para o WhatsApp, o código do clique (`anuncio_da_meta_pessoas.clique`,
-- o `ctwa_clid`). Falta devolver à Meta o que aconteceu depois, para ela
-- mostrar no Gerenciador quais anúncios dão visita e venda (e otimizar por isso).
--
-- Como a Meta pede (Conversions API for Business Messaging, Graph v27.0):
--   POST https://graph.facebook.com/v27.0/{dataset_id}/events
--   { "data": [{ "event_name", "event_time", "action_source": "business_messaging",
--                "messaging_channel": "whatsapp", "event_id",
--                "user_data": { "whatsapp_business_account_id", "ctwa_clid" } }] }
--   O conjunto de dados nasce de POST /{waba_id}/dataset (devolve o que já
--   existir). A chave precisa de whatsapp_business_management e
--   whatsapp_business_manage_events. event_time de até 7 dias atrás; um evento
--   velho no pedido derruba o pedido inteiro (por isso aqui é um por pedido).
--   A Meta não tira repetição nesse caminho: quem garante "uma vez" é o CRM.
--
-- Os eventos (funil Clientes):
--   * Visita marcada (slug demonstracao_marcada)  → QualifiedLead
--   * Negócio fechado (a etapa de ganho)           → Purchase
--   Cada negócio manda cada evento UMA vez (unique deal × evento), mesmo que a
--   etapa vá e volte. Só entra negócio cuja conversa chegou por um anúncio que
--   não foi marcado como "de fora" e que tem o código do clique.
--
-- O que esta migração faz:
--   1. `public.meta_conversoes`: a fila do que vai (e foi) para a Meta, com a
--      situação de cada evento (na_fila, enviando, enviado, recusado, vencido) e
--      a resposta da Meta. Leitura para quem vê tudo; escrita só do sistema.
--   2. O gatilho `zz_deal_stage_history_meta` (AFTER INSERT no histórico de
--      etapa) põe o evento na fila. Nunca derruba a mudança de etapa: erro vira
--      aviso no log.
--   3. `app.meta_conversoes_rodar()`, a cada minuto (pg_cron): confere as
--      respostas que chegaram (pg_net) e manda o que está na fila. Com a chave
--      `meta.conversoes` desligada, ou sem conjunto de dados, conta da WhatsApp
--      ou segredo, nada sai e a fila espera; o que passar de 7 dias vira
--      `vencido` (a Meta recusaria).
--   4. `public.meta_conversoes_resumo()`: os números por anúncio, para a tela.
--
-- NASCE DESLIGADA. Para ligar (uma vez, no banco da Imova, como postgres):
--   select app.gravar_segredo('meta_conversoes_token', '<chave>', 'Conversions API da Meta');
--   update public.app_settings
--      set value = value || jsonb_build_object('dataset_id', '<id>', 'waba_id', '<id>',
--                                              'ligado', true)
--    where key = 'meta.conversoes';
--   Para o 1º teste, 'teste' = '<TEST…>' (o código da aba "Testar eventos" do
--   Gerenciador de Eventos) manda tudo como teste; tirar depois.
--
-- O WhatsApp não é tocado: nada aqui escreve em messages ou conversations, nem
-- manda mensagem. É uma chamada à parte de anúncios da Meta, sem custo.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESLIGAR: update public.app_settings set value = value || '{"ligado": false}'
--   where key = 'meta.conversoes';  (a fila continua enchendo; nada sai)
-- COMO DESFAZER: select cron.unschedule('meta_conversoes');
--   drop trigger zz_deal_stage_history_meta on public.deal_stage_history;
--   drop function public.meta_conversoes_resumo(), app.meta_conversoes_rodar(),
--     app.meta_conversoes_conferir(), app.meta_conversoes_enviar(),
--     app.meta_conversao_da_etapa(), app.meta_conversao_enfileirar(uuid, integer, timestamptz);
--   drop table public.meta_conversoes;
--   delete from public.app_settings where key = 'meta.conversoes';
-- =====================================================================

do $conversoes$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A Meta saber quem virou visita é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;
  execute $ddl$

-- =====================================================================
-- 0. A chave (desligada)
-- =====================================================================
insert into public.app_settings (key, value, description) values
  ('meta.conversoes',
   jsonb_build_object('ligado', false, 'dataset_id', null, 'waba_id', null,
                      'versao', 'v27.0', 'teste', null),
   'Devolver à Meta quem virou visita (QualifiedLead) e quem fechou (Purchase), pelo código do clique do anúncio (Imova, 17/12/2026). ligado=false: a fila enche e nada sai. dataset_id: o conjunto de dados da conta do WhatsApp. teste: o código de "Testar eventos" do Gerenciador de Eventos, só no 1º teste. A chave da Meta fica no Vault (meta_conversoes_token).')
on conflict (key) do nothing;

-- =====================================================================
-- 1. A fila
-- =====================================================================
create table if not exists public.meta_conversoes (
  id              bigint generated always as identity primary key,
  deal_id         uuid not null references public.deals (id) on delete cascade,
  evento          text not null check (evento in ('QualifiedLead', 'Purchase')),
  conversation_id uuid references public.conversations (id) on delete set null,
  anuncio_id      text references public.anuncios_da_meta (anuncio_id) on delete set null,
  clique          text not null check (char_length(clique) between 1 and 500),
  -- Quando aconteceu (a mudança de etapa): é o event_time da Meta.
  aconteceu_em    timestamptz not null,
  -- O event_id da Meta: o mesmo negócio e evento dão sempre o mesmo id.
  event_id        text not null unique,
  situacao        text not null default 'na_fila'
                  check (situacao in ('na_fila', 'enviando', 'enviado', 'recusado', 'vencido')),
  tentativas      int not null default 0 check (tentativas >= 0),
  pedido_id       bigint,
  enviado_em      timestamptz,
  respondido_em   timestamptz,
  status_http     int,
  resposta        jsonb,
  teste           boolean not null default false,
  criado_em       timestamptz not null default now(),
  unique (deal_id, evento)
);
create index if not exists meta_conversoes_na_fila_idx
  on public.meta_conversoes (aconteceu_em) where situacao in ('na_fila', 'enviando');
create index if not exists meta_conversoes_anuncio_idx
  on public.meta_conversoes (anuncio_id);

alter table public.meta_conversoes enable row level security;
drop policy if exists meta_conversoes_ler on public.meta_conversoes;
create policy meta_conversoes_ler on public.meta_conversoes
  for select to authenticated using ((select app.sees_all()));
revoke all on public.meta_conversoes from anon;
revoke insert, update, delete, truncate on public.meta_conversoes from authenticated;

comment on table public.meta_conversoes is
  'O que o CRM devolve à Meta (Conversions API for Business Messaging) de cada negócio que veio por anúncio de clique para o WhatsApp (Imova, 17/12/2026): QualifiedLead na Visita marcada, Purchase no Negócio fechado. Uma vez por negócio e evento. Escrita só pelo sistema.';
comment on column public.meta_conversoes.clique is
  'O ctwa_clid do último clique da conversa (anuncio_da_meta_pessoas.clique) quando o evento entrou na fila.';
comment on column public.meta_conversoes.situacao is
  'na_fila: espera a chave ligada; enviando: pedido feito, resposta não conferida; enviado: a Meta aceitou; recusado: a Meta disse não (resposta guarda o motivo) ou 5 tentativas sem resposta; vencido: passou de 7 dias sem sair.';
comment on column public.meta_conversoes.teste is
  'Saiu com o código de teste do Gerenciador de Eventos: aparece só em "Testar eventos" e não conta para os anúncios.';

-- =====================================================================
-- 2. Entrar na fila
-- =====================================================================
-- Põe na fila o evento da etapa, se o negócio veio por anúncio. Devolve o id
-- novo, ou nulo (etapa sem evento, negócio sem anúncio, evento já na fila).
create or replace function app.meta_conversao_enfileirar(
  p_deal_id uuid, p_etapa_id integer, p_quando timestamptz)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_evento text;
  v_pessoa record;
  v_id     bigint;
begin
  select case
           when s.is_won then 'Purchase'
           when s.slug = 'demonstracao_marcada' then 'QualifiedLead'
         end
    into v_evento
    from public.stages s
    join public.pipelines p on p.id = s.pipeline_id
   where s.id = p_etapa_id
     and p.slug = 'produtor';
  if v_evento is null then
    return null;
  end if;

  -- O último clique de anúncio de qualquer conversa do negócio (ligada pelo
  -- negócio ou pela ficha). Anúncio marcado como "de fora" não conta.
  select ap.conversation_id, ap.anuncio_id, ap.clique
    into v_pessoa
    from public.deals d
    join public.conversations c
      on c.deal_id = d.id or (c.organization_id is not null and c.organization_id = d.organization_id)
    join public.anuncio_da_meta_pessoas ap on ap.conversation_id = c.id
    join public.anuncios_da_meta a on a.anuncio_id = ap.anuncio_id
   where d.id = p_deal_id
     and ap.clique is not null
     and a.da_imova is not false
   order by coalesce(ap.clique_em, ap.ultima_em) desc
   limit 1;
  if not found then
    return null;
  end if;

  insert into public.meta_conversoes
         (deal_id, evento, conversation_id, anuncio_id, clique, aconteceu_em, event_id)
  values (p_deal_id, v_evento, v_pessoa.conversation_id, v_pessoa.anuncio_id, v_pessoa.clique,
          coalesce(p_quando, now()), 'triade-' || p_deal_id::text || '-' || v_evento)
  on conflict do nothing
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.meta_conversao_da_etapa()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform app.meta_conversao_enfileirar(new.deal_id, new.to_stage_id, new.changed_at);
  exception when others then
    raise warning 'meta_conversoes: não pus na fila o negócio % (%): %',
      new.deal_id, new.to_stage_id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists zz_deal_stage_history_meta on public.deal_stage_history;
create trigger zz_deal_stage_history_meta
  after insert on public.deal_stage_history
  for each row execute function app.meta_conversao_da_etapa();

-- =====================================================================
-- 3. Mandar e conferir
-- =====================================================================
-- Manda até 20 eventos da fila, um por pedido (um evento recusado não leva os
-- outros junto). Devolve quantos pedidos fez.
create or replace function app.meta_conversoes_enviar()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg    jsonb;
  v_chave  text;
  v_url    text;
  v_teste  text;
  v_ev     record;
  v_corpo  jsonb;
  v_pedido bigint;
  v_n      integer := 0;
begin
  -- Passou de 7 dias (com folga de 1 hora): a Meta recusaria o pedido inteiro.
  update public.meta_conversoes
     set situacao = 'vencido', respondido_em = now()
   where situacao = 'na_fila'
     and aconteceu_em < now() - interval '7 days' + interval '1 hour';

  select a.value into v_cfg from public.app_settings a where a.key = 'meta.conversoes';
  if not coalesce((v_cfg ->> 'ligado')::boolean, false)
     or coalesce(v_cfg ->> 'dataset_id', '') !~ '^[0-9]{5,30}$'
     or coalesce(v_cfg ->> 'waba_id', '') !~ '^[0-9]{5,30}$' then
    return 0;
  end if;
  v_chave := app.segredo('meta_conversoes_token');
  if coalesce(v_chave, '') = '' then
    return 0;
  end if;
  v_url := 'https://graph.facebook.com/'
           || coalesce(nullif(v_cfg ->> 'versao', ''), 'v27.0')
           || '/' || (v_cfg ->> 'dataset_id') || '/events';
  v_teste := nullif(trim(coalesce(v_cfg ->> 'teste', '')), '');

  for v_ev in
    select m.id, m.evento, m.clique, m.aconteceu_em, m.event_id
      from public.meta_conversoes m
     where m.situacao = 'na_fila'
     order by m.aconteceu_em
     limit 20
     for update skip locked
  loop
    v_corpo := jsonb_build_object('data', jsonb_build_array(jsonb_build_object(
                 'event_name',        v_ev.evento,
                 'event_time',        extract(epoch from v_ev.aconteceu_em)::bigint,
                 'event_id',          v_ev.event_id,
                 'action_source',     'business_messaging',
                 'messaging_channel', 'whatsapp',
                 'user_data', jsonb_build_object(
                   'whatsapp_business_account_id', v_cfg ->> 'waba_id',
                   'ctwa_clid',                    v_ev.clique))));
    if v_teste is not null then
      v_corpo := v_corpo || jsonb_build_object('test_event_code', v_teste);
    end if;

    select net.http_post(
             url     := v_url,
             headers := jsonb_build_object('Content-Type', 'application/json',
                                           'Authorization', 'Bearer ' || v_chave),
             body    := v_corpo,
             timeout_milliseconds := 15000)
      into v_pedido;

    update public.meta_conversoes
       set situacao = 'enviando', pedido_id = v_pedido, enviado_em = now(),
           tentativas = tentativas + 1, teste = (v_teste is not null)
     where id = v_ev.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Lê o que a Meta respondeu (net._http_response). 200 com events_received:
-- enviado. 4xx: recusado, com o motivo. Sem resposta ou 5xx: volta para a fila
-- até a 5ª tentativa. Devolve quantos conferiu.
create or replace function app.meta_conversoes_conferir()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r     record;
  v_corpo jsonb;
  v_n     integer := 0;
begin
  for v_r in
    select m.id, m.tentativas, m.enviado_em, r.status_code, r.content, r.error_msg, r.timed_out,
           (r.id is not null) as respondeu
      from public.meta_conversoes m
      left join net._http_response r on r.id = m.pedido_id
     where m.situacao = 'enviando'
       and (r.id is not null or m.enviado_em < now() - interval '10 minutes')
     for update of m skip locked
  loop
    begin
      v_corpo := v_r.content::jsonb;
    exception when others then
      v_corpo := case when v_r.content is not null
                      then jsonb_build_object('texto', left(v_r.content, 2000)) end;
    end;
    if v_r.respondeu and v_r.status_code between 200 and 299
       and coalesce((v_corpo ->> 'events_received')::int, 0) >= 1 then
      update public.meta_conversoes
         set situacao = 'enviado', respondido_em = now(), status_http = v_r.status_code,
             resposta = v_corpo
       where id = v_r.id;
    elsif v_r.respondeu and v_r.status_code between 400 and 499 then
      update public.meta_conversoes
         set situacao = 'recusado', respondido_em = now(), status_http = v_r.status_code,
             resposta = v_corpo
       where id = v_r.id;
    else
      update public.meta_conversoes
         set situacao = case when v_r.tentativas >= 5 then 'recusado' else 'na_fila' end,
             respondido_em = now(), status_http = v_r.status_code,
             resposta = coalesce(v_corpo, jsonb_build_object(
                          'erro', coalesce(v_r.error_msg,
                                           case when v_r.timed_out then 'tempo esgotado'
                                                else 'sem resposta' end)))
       where id = v_r.id;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function app.meta_conversoes_rodar()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.meta_conversoes_conferir();
  perform app.meta_conversoes_enviar();
end $$;

revoke all on function app.meta_conversao_enfileirar(uuid, integer, timestamptz) from public, anon, authenticated;
revoke all on function app.meta_conversao_da_etapa()   from public, anon, authenticated;
revoke all on function app.meta_conversoes_enviar()    from public, anon, authenticated;
revoke all on function app.meta_conversoes_conferir()  from public, anon, authenticated;
revoke all on function app.meta_conversoes_rodar()     from public, anon, authenticated;

comment on function app.meta_conversoes_rodar() is
  'A cada minuto (pg_cron meta_conversoes): confere as respostas da Meta e manda o que está na fila de public.meta_conversoes, se a chave meta.conversoes estiver ligada (Imova, 17/12/2026).';

-- =====================================================================
-- 4. Os números para a tela
-- =====================================================================
create or replace function public.meta_conversoes_resumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg jsonb;
begin
  if not (select app.sees_all()) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  select a.value into v_cfg from public.app_settings a where a.key = 'meta.conversoes';
  return jsonb_build_object(
    'ligado',     coalesce((v_cfg ->> 'ligado')::boolean, false),
    -- Pronto = o envio sairia: conjunto de dados, conta do WhatsApp e a chave no Vault.
    'pronto',     coalesce(v_cfg ->> 'dataset_id', '') ~ '^[0-9]{5,30}$'
                  and coalesce(v_cfg ->> 'waba_id', '') ~ '^[0-9]{5,30}$'
                  and coalesce(app.segredo('meta_conversoes_token'), '') <> '',
    'em_teste',   nullif(trim(coalesce(v_cfg ->> 'teste', '')), '') is not null,
    'anuncios', coalesce((
      select jsonb_agg(jsonb_build_object(
               'anuncio_id', x.anuncio_id,
               'visitas',    x.visitas,
               'fechados',   x.fechados,
               'enviados',   x.enviados,
               'na_fila',    x.na_fila,
               'recusados',  x.recusados,
               'vencidos',   x.vencidos) order by x.anuncio_id)
        from (select m.anuncio_id,
                     count(*) filter (where m.evento = 'QualifiedLead')::int as visitas,
                     count(*) filter (where m.evento = 'Purchase')::int      as fechados,
                     count(*) filter (where m.situacao = 'enviado' and not m.teste)::int as enviados,
                     count(*) filter (where m.situacao in ('na_fila', 'enviando'))::int as na_fila,
                     count(*) filter (where m.situacao = 'recusado')::int as recusados,
                     count(*) filter (where m.situacao = 'vencido')::int  as vencidos
                from public.meta_conversoes m
               group by m.anuncio_id) x), '[]'::jsonb),
    'ultima_recusa', (
      select jsonb_build_object('em', m.respondido_em, 'evento', m.evento,
                                'motivo', coalesce(m.resposta #>> '{error,message}',
                                                   m.resposta ->> 'erro'))
        from public.meta_conversoes m
       where m.situacao = 'recusado'
       order by m.respondido_em desc nulls last
       limit 1));
end $$;
revoke all on function public.meta_conversoes_resumo() from public, anon;
grant execute on function public.meta_conversoes_resumo() to authenticated;
comment on function public.meta_conversoes_resumo() is
  'Quantas visitas e quantos fechamentos de cada anúncio da Meta o CRM devolveu à Meta, e o que ficou na fila, foi recusado ou venceu (Imova, 17/12/2026). Quem vê tudo.';

  $ddl$;

  -- O relógio: fora do bloco acima porque cron.schedule não roda dentro de execute
  -- com dólar aninhado de forma legível.
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('meta_conversoes', '* * * * *', 'select app.meta_conversoes_rodar()');
  end if;
end $conversoes$;
