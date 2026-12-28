-- =====================================================================
-- O direct do Instagram no CRM (28/12/2026), só na Imova
--
-- Pedido do dono (28/12/2026): "Quero receber as mensagens do direct direto no
-- crm tambem". Até aqui só entrava WhatsApp: quem escrevia no direct ficava só
-- no Instagram, sem aviso e sem ninguém saber no CRM.
--
-- O que esta migração faz:
--   1. O direct mora em tabelas próprias (`ig_conta`, `ig_conversas`,
--      `ig_mensagens`, `ig_entregas`), como os grupos de WhatsApp. `conversations`
--      e `messages` são presas ao telefone, e no direct não existe telefone.
--   2. `ig_webhook_receber`: a Edge Function `ig-webhook` entrega o que a Meta
--      mandou. Grava mensagem, foto, resposta a story, reação, edição, mensagem
--      apagada e leitura, e também o que a equipe respondeu pelo próprio
--      Instagram (o eco). Um item com defeito não derruba os outros: fica em
--      `ig_entregas` com o erro e é tentado de novo.
--   3. `ig_enviar_preparar` e `ig_enviar_concluir`: a resposta escrita por uma
--      PESSOA no CRM, só dentro das 24 horas depois da última mensagem do cliente.
--   4. O aviso no celular "Mensagem no Instagram".
--   5. `app.ig_rotina` (cron): repete o que falhou, busca foto e nome que faltam e
--      renova a chave da Meta, que vence a cada 60 dias.
--   6. Retenção igual à do WhatsApp: texto 12 meses, foto e áudio 365 dias.
--
-- O WHATSAPP NÃO É TOCADO: nada aqui lê ou escreve em `messages`, `conversations`,
-- filas ou funções `wa_*`. NENHUMA IA lê ou responde o direct.
--
-- NASCE DESLIGADO: sem a chave `meta_ig_access_token` no Vault nada é chamado, e
-- sem `ig_conta` a aba não aparece. Guia: docs/operacao/instagram-no-crm.md.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: tirar do cron `ig_rotina` e `ig_retencao`; drop das funções
-- ig_* de `public` e `app`; drop das quatro tabelas. O tipo de aviso
-- `instagram` pode ficar.
-- =====================================================================

do $imova$
declare
  v_def text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O direct do Instagram é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;

  execute $ddl$
-- =====================================================================
-- 1. As tabelas
-- =====================================================================
create table if not exists public.ig_conta (
  id                text primary key check (id ~ '^[0-9]{3,40}$'),
  username          text,
  nome              text,
  conectada_em      timestamptz not null default now(),
  conferida_em      timestamptz,
  campos            text[] not null default '{}',
  token_renovado_em timestamptz,
  token_vence_em    timestamptz,
  ultima_entrega_em timestamptz,
  erro              text,
  erro_em           timestamptz
);
comment on table public.ig_conta is
  'A conta profissional do Instagram ligada ao CRM (28/12/2026, Imova). Nasce sozinha quando a chave da Meta funciona. A chave em si fica no Vault (meta_ig_access_token), nunca aqui.';

create table if not exists public.ig_conversas (
  id                 uuid primary key default gen_random_uuid(),
  conta_id           text not null,
  igsid              text not null check (igsid ~ '^[0-9]{3,40}$'),
  username           text,
  nome               text,
  perfil_lido_em     timestamptz,
  perfil_tentativas  smallint not null default 0,
  perfil_proxima_em  timestamptz not null default now(),
  atendente_id       uuid references public.profiles (id) on delete set null,
  ultima_em          timestamptz,
  ultima_recebida_em timestamptz,
  ultima_nossa_em    timestamptz,
  resumo             text,
  resumo_nosso       boolean not null default false,
  nao_lidas          int not null default 0 check (nao_lidas >= 0),
  nao_quer_em        timestamptz,
  criada_em          timestamptz not null default now(),
  unique (conta_id, igsid)
);
create index if not exists ig_conversas_lista_idx on public.ig_conversas (ultima_em desc nulls last);
comment on table public.ig_conversas is
  'Uma conversa do direct por pessoa (28/12/2026, Imova). A pessoa é o igsid, o número que o Instagram dá a ela só para esta conta: não é telefone nem o @. Escrita só pelas funções ig_*.';
comment on column public.ig_conversas.nao_quer_em is
  'Quando a pessoa pediu para parar (app.wa_parece_optout). Com isto preenchido o CRM não manda nada para ela.';

create table if not exists public.ig_mensagens (
  id               uuid primary key default gen_random_uuid(),
  conversa_id      uuid not null references public.ig_conversas (id) on delete cascade,
  mid              text,
  parte            smallint not null default 0,
  direcao          app.msg_direction not null,
  origem           text not null check (origem in ('cliente', 'crm', 'instagram')),
  tipo             text not null default 'texto'
                     check (tipo in ('texto', 'imagem', 'video', 'audio', 'arquivo',
                                     'story', 'publicacao', 'outro')),
  situacao         app.msg_status not null,
  texto            text,
  link             text,
  media_url        text,
  media_path       text,
  media_mime       text,
  midia_tentativas smallint not null default 0,
  midia_proxima_em timestamptz not null default now(),
  responde_a_mid   text,
  resposta_a_story boolean not null default false,
  reacao           text,
  enviada_por      uuid references public.profiles (id) on delete set null,
  pedido_id        uuid unique,
  erro             text,
  anuncio          jsonb,
  bruto            jsonb,
  criada_em        timestamptz not null default now(),
  gravada_em       timestamptz not null default now(),
  lida_em          timestamptz,
  editada_em       timestamptz,
  apagada_em       timestamptz,
  constraint ig_mensagens_origem_direcao check ((origem = 'cliente') = (direcao = 'in'::app.msg_direction)),
  -- O que sai do CRM não leva CPF (ADR-09). O que chega nunca se perde por isso.
  constraint ig_mensagens_sem_cpf_na_saida check (origem <> 'crm' or texto is null or not app.tem_cpf(texto))
);
create unique index if not exists ig_mensagens_mid_idx on public.ig_mensagens (mid, parte) where mid is not null;
create index if not exists ig_mensagens_fio_idx on public.ig_mensagens (conversa_id, criada_em);
create index if not exists ig_mensagens_midia_idx on public.ig_mensagens (gravada_em)
  where media_url is not null and media_path is null;
create index if not exists ig_mensagens_saindo_idx on public.ig_mensagens (gravada_em)
  where situacao = 'queued'::app.msg_status;
comment on table public.ig_mensagens is
  'As mensagens do direct (28/12/2026, Imova). origem: cliente, crm (uma pessoa respondeu por aqui) ou instagram (a equipe respondeu pelo próprio aplicativo). media_url vence em poucos dias: o arquivo é copiado para o balde privado mensagens.';

create table if not exists public.ig_entregas (
  id          bigint generated always as identity primary key,
  assinatura  text not null unique,
  itens       jsonb not null,
  corpo       jsonb,
  tentativas  smallint not null default 1,
  erro        text,
  recebida_em timestamptz not null default now()
);
create index if not exists ig_entregas_erro_idx on public.ig_entregas (recebida_em) where erro is not null;
comment on table public.ig_entregas is
  'O que a Meta mandou do direct, como veio, por 30 dias (28/12/2026, Imova). Serve para tentar de novo o que falhou e para conferir formato novo. Ninguém do CRM lê: só o serviço.';

alter table public.ig_conta     enable row level security;
alter table public.ig_conversas enable row level security;
alter table public.ig_mensagens enable row level security;
alter table public.ig_entregas  enable row level security;

-- Ler: quem vê todas as conversas. Escrever: só pelas funções abaixo.
drop policy if exists ig_conta_select on public.ig_conta;
create policy ig_conta_select on public.ig_conta
  for select to authenticated using ((select app.sees_all()));
drop policy if exists ig_conversas_select on public.ig_conversas;
create policy ig_conversas_select on public.ig_conversas
  for select to authenticated using ((select app.sees_all()));
drop policy if exists ig_mensagens_select on public.ig_mensagens;
create policy ig_mensagens_select on public.ig_mensagens
  for select to authenticated using ((select app.sees_all()));

revoke all on public.ig_conta, public.ig_conversas, public.ig_mensagens, public.ig_entregas from anon, authenticated;
grant select on public.ig_conta, public.ig_conversas to authenticated;
-- `bruto` (o aviso cru da Meta) e `media_url` (o endereço público do arquivo) não vão à tela.
grant select (id, conversa_id, mid, parte, direcao, origem, tipo, situacao, texto, link,
              media_path, media_mime, midia_tentativas, responde_a_mid, resposta_a_story, reacao,
              enviada_por, erro, anuncio, criada_em, lida_em, editada_em, apagada_em)
  on public.ig_mensagens to authenticated;
grant all on public.ig_conta, public.ig_conversas, public.ig_mensagens, public.ig_entregas to service_role;

-- Auditar envio (CLAUDE.md): a resposta escrita no CRM e quem pediu para parar.
drop trigger if exists audit_ig_mensagens on public.ig_mensagens;
create trigger audit_ig_mensagens after insert on public.ig_mensagens
  for each row when (new.origem = 'crm') execute function app.audit();
drop trigger if exists audit_ig_conversas on public.ig_conversas;
create trigger audit_ig_conversas after update of nao_quer_em on public.ig_conversas
  for each row when (old.nao_quer_em is distinct from new.nao_quer_em) execute function app.audit();
  $ddl$;

  execute $ddl$
-- =====================================================================
-- 2. O que chega
-- =====================================================================
create or replace function app.ig_nome_da_conversa(p_conversa uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(c.nome), ''), '@' || nullif(btrim(c.username), ''), 'alguém')
    from public.ig_conversas c where c.id = p_conversa
$$;

-- A frase curta da lista, quando a mensagem não tem texto.
create or replace function app.ig_resumo(p_tipo text, p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(coalesce(nullif(btrim(regexp_replace(p_texto, '\s+', ' ', 'g')), ''),
    case p_tipo when 'imagem' then 'Foto' when 'video' then 'Vídeo' when 'audio' then 'Áudio'
                when 'arquivo' then 'Arquivo' when 'story' then 'Falou de um story'
                when 'publicacao' then 'Mandou uma publicação' else 'Mensagem' end), 160)
$$;

-- O aviso no celular: quem atende a conversa ou, sem ninguém, todos que atendem.
-- Um por minuto por conversa. Mensagem velha (reentrega da Meta) não toca.
create or replace function app.ig_avisar(p_conversa uuid, p_em timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer := 0;
begin
  if p_em < now() - interval '10 minutes' then
    return 0;
  end if;
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho)
  select q.pessoa, 'instagram',
         'instagram:' || c.id || ':' || q.pessoa || ':' || (extract(epoch from p_em)::bigint / 60),
         left('Nova mensagem no Instagram de ' || app.ig_nome_da_conversa(c.id), 240),
         '/conversas?aba=instagram&direct=' || c.id
    from public.ig_conversas c
   cross join app.avisos_quem_atende() as q (pessoa)
   where c.id = p_conversa
     and (c.atendente_id is null or c.atendente_id = q.pessoa
          or not exists (select 1 from app.avisos_quem_atende() as a (id) where a.id = c.atendente_id))
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
exception when others then
  -- Aviso nunca derruba a gravação da mensagem.
  raise warning 'ig_avisar: %', sqlerrm;
  return 0;
end $$;

-- Aplica UM item já traduzido pela Edge Function. Repetir não muda nada.
create or replace function app.ig_aplicar_item(p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tipo   text := p ->> 'tipo';
  v_conta  text := p ->> 'conta';
  v_pessoa text := p ->> 'pessoa';
  v_mid    text := nullif(p ->> 'mid', '');
  v_em     timestamptz;
  v_nosso  boolean := coalesce((p ->> 'nosso')::boolean, false);
  v_conv   public.ig_conversas%rowtype;
  v_msg    public.ig_mensagens%rowtype;
  v_partes jsonb;
  v_parte  jsonb;
  v_i      integer;
  v_novas  integer := 0;
  v_n      integer;
  v_texto  text;
  v_ultimo record;
begin
  v_em := least(coalesce(to_timestamp((p ->> 'em')::numeric / 1000.0), now()), now());

  -- O que mexe em mensagem que já existe.
  if v_tipo = 'reacao' then
    update public.ig_mensagens set reacao = nullif(p ->> 'emoji', '') where mid = v_mid and parte = 0;
    return case when found then 'reacao' else 'mensagem_desconhecida' end;
  elsif v_tipo = 'edicao' then
    update public.ig_mensagens set texto = p ->> 'texto', editada_em = v_em
     where mid = v_mid and parte = 0 and apagada_em is null;
    return case when found then 'edicao' else 'mensagem_desconhecida' end;
  elsif v_tipo = 'apagada' then
    -- A pessoa apagou no Instagram: o conteúdo sai do CRM também. O arquivo do
    -- balde sai na rotina (`ig_pendencias`), que lê `media_path` da apagada.
    update public.ig_mensagens
       set apagada_em = coalesce(apagada_em, v_em), texto = null, link = null, media_url = null, bruto = null
     where mid = v_mid;
    if not found then
      return 'mensagem_desconhecida';
    end if;
    -- Uma mensagem com várias fotos são várias linhas: a conversa é uma só.
    select * into v_msg from public.ig_mensagens where mid = v_mid order by parte desc limit 1;
    update public.ig_conversas set resumo = 'Mensagem apagada'
     where id = v_msg.conversa_id and ultima_em <= v_msg.criada_em;
    return 'apagada';
  elsif v_tipo = 'leitura' then
    -- A pessoa leu: vale para tudo que mandamos até ali.
    update public.ig_mensagens m
       set lida_em = v_em, situacao = 'read'::app.msg_status
      from public.ig_conversas c
     where c.id = m.conversa_id and c.conta_id = v_conta and c.igsid = v_pessoa
       and m.direcao = 'out'::app.msg_direction and m.lida_em is null
       and m.situacao <> 'failed'::app.msg_status
       -- A nossa hora é a do banco e a da leitura é a da Meta: 1 s de folga.
       and m.criada_em <= v_em + interval '1 second';
    return 'leitura';
  elsif v_tipo is distinct from 'mensagem' then
    raise exception 'item do direct com tipo desconhecido: %', coalesce(v_tipo, 'vazio') using errcode = '22023';
  end if;

  if v_mid is null or v_pessoa is null or v_conta is null then
    raise exception 'mensagem do direct sem mid, pessoa ou conta' using errcode = '22023';
  end if;

  insert into public.ig_conversas (conta_id, igsid) values (v_conta, v_pessoa)
  on conflict (conta_id, igsid) do nothing;
  -- A trava da conversa: duas entregas ao mesmo tempo entram em fila.
  select * into v_conv from public.ig_conversas
   where conta_id = v_conta and igsid = v_pessoa for update;

  v_texto := nullif(p ->> 'texto', '');

  -- O ECO DO QUE SAIU DO CRM. A Meta avisa também do que nós mesmos mandamos, e o
  -- aviso pode chegar antes de a função gravar o mid: adota a linha que está saindo.
  if v_nosso then
    if exists (select 1 from public.ig_mensagens m where m.mid = v_mid) then
      return 'repetida';
    end if;
    update public.ig_mensagens m
       set mid = v_mid, situacao = 'sent'::app.msg_status, erro = null
     where m.id = (select x.id from public.ig_mensagens x
                    where x.conversa_id = v_conv.id and x.origem = 'crm' and x.mid is null
                      and x.texto = v_texto and x.gravada_em > now() - interval '10 minutes'
                    order by x.gravada_em limit 1);
    if found then
      return 'eco_do_crm';
    end if;
  end if;

  v_partes := case when jsonb_typeof(p -> 'partes') = 'array' and jsonb_array_length(p -> 'partes') > 0
                   then p -> 'partes' else '[{"tipo":"texto"}]'::jsonb end;
  for v_i in 0 .. least(jsonb_array_length(v_partes), 10) - 1 loop
    v_parte := v_partes -> v_i;
    insert into public.ig_mensagens
      (conversa_id, mid, parte, direcao, origem, tipo, situacao, texto, link, media_url,
       responde_a_mid, resposta_a_story, anuncio, bruto, criada_em)
    values
      (v_conv.id, v_mid, v_i,
       case when v_nosso then 'out' else 'in' end::app.msg_direction,
       case when v_nosso then 'instagram' else 'cliente' end,
       case when v_parte ->> 'tipo' in ('texto', 'imagem', 'video', 'audio', 'arquivo', 'story', 'publicacao')
            then v_parte ->> 'tipo' else 'outro' end,
       case when v_nosso then 'sent' else 'received' end::app.msg_status,
       case when v_i = 0 then v_texto end,
       left(v_parte ->> 'link', 2000),
       left(v_parte ->> 'url', 4000),
       nullif(p ->> 'responde_a_mid', ''),
       coalesce((p ->> 'resposta_a_story')::boolean, false),
       case when jsonb_typeof(p -> 'anuncio') = 'object' then p -> 'anuncio' end,
       case when v_parte ->> 'tipo' = 'outro' then p -> 'bruto' end,
       -- Partes da mesma mensagem ficam na ordem em que vieram.
       v_em + v_i * interval '1 millisecond')
    on conflict (mid, parte) where mid is not null do nothing;
    get diagnostics v_n = row_count;
    v_novas := v_novas + v_n;
  end loop;
  if v_novas = 0 then
    return 'repetida';
  end if;

  -- A lista mostra a mensagem mais nova, mesmo que a Meta entregue fora de ordem.
  select m.tipo, m.texto, m.direcao, m.criada_em into v_ultimo
    from public.ig_mensagens m
   where m.conversa_id = v_conv.id order by m.criada_em desc limit 1;
  update public.ig_conversas c
     set ultima_em = v_ultimo.criada_em,
         resumo = app.ig_resumo(v_ultimo.tipo, v_ultimo.texto),
         resumo_nosso = v_ultimo.direcao = 'out'::app.msg_direction,
         ultima_recebida_em = case when v_nosso then c.ultima_recebida_em
                                   else greatest(c.ultima_recebida_em, v_em) end,
         ultima_nossa_em = case when v_nosso then greatest(c.ultima_nossa_em, v_em)
                                else c.ultima_nossa_em end,
         -- Respondeu pelo Instagram: o que estava por ler foi lido.
         nao_lidas = case when v_nosso and v_em >= coalesce(c.ultima_recebida_em, v_em) then 0
                          when v_nosso then c.nao_lidas else c.nao_lidas + 1 end,
         nao_quer_em = case when not v_nosso and c.nao_quer_em is null and app.wa_parece_optout(v_texto)
                            then v_em else c.nao_quer_em end
   where c.id = v_conv.id;

  if not v_nosso then
    perform app.ig_avisar(v_conv.id, v_em);
  end if;
  return case when v_nosso then 'eco' else 'mensagem' end;
end $$;

-- Aplica uma entrega inteira. Item com defeito não leva os outros junto.
create or replace function app.ig_aplicar(p_itens jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item  jsonb;
  v_erros text[] := '{}';
  v_feito text;
  v_conta jsonb := '{}'::jsonb;
begin
  for v_item in select x from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) x loop
    begin
      v_feito := app.ig_aplicar_item(v_item);
      v_conta := v_conta || jsonb_build_object(v_feito, coalesce((v_conta ->> v_feito)::int, 0) + 1);
    exception when others then
      v_erros := v_erros || (sqlstate || ': ' || left(sqlerrm, 200));
    end;
  end loop;
  return jsonb_build_object('feitos', v_conta, 'erros', to_jsonb(v_erros));
end $$;

create or replace function public.ig_webhook_receber(p_assinatura text, p_itens jsonb, p_corpo jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id  bigint;
  v_res jsonb;
begin
  if p_assinatura is null or p_assinatura !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_itens) is distinct from 'array' then
    raise exception 'Entrega do direct inválida' using errcode = '22023';
  end if;
  insert into public.ig_entregas (assinatura, itens, corpo) values (p_assinatura, p_itens, p_corpo)
  on conflict (assinatura) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('duplicado', true);
  end if;
  v_res := app.ig_aplicar(p_itens);
  if jsonb_array_length(v_res -> 'erros') > 0 then
    update public.ig_entregas set erro = left((v_res -> 'erros')::text, 1000) where id = v_id;
  end if;
  update public.ig_conta set ultima_entrega_em = now()
   where id in (select distinct x ->> 'conta' from jsonb_array_elements(p_itens) x);
  return v_res || jsonb_build_object('duplicado', false);
end $$;
comment on function public.ig_webhook_receber(text, jsonb, jsonb) is
  'A entrada do direct do Instagram (28/12/2026, Imova). Só a Edge Function ig-webhook chama, depois de conferir a assinatura da Meta.';
  $ddl$;

  execute $ddl$
-- =====================================================================
-- 3. O que a equipe faz: ler e responder
-- =====================================================================
create or replace function public.ig_marcar_lida(p_conversa uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update public.ig_conversas set nao_lidas = 0 where id = p_conversa and nao_lidas > 0;
  return jsonb_build_object('ok', true);
end $$;

-- A pessoa pediu para parar e depois voltou a escrever: alguém da equipe confere e libera.
create or replace function public.ig_liberar_envio(p_conversa uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update public.ig_conversas set nao_quer_em = null
   where id = p_conversa and nao_quer_em is not null and ultima_recebida_em > nao_quer_em;
  return case when found then jsonb_build_object('ok', true)
              else jsonb_build_object('ok', false, 'motivo', 'pediu_para_parar') end;
end $$;

-- Confere tudo e guarda a resposta ANTES de falar com a Meta. `p_pedido` é o id que a
-- tela sorteia: tocar duas vezes em enviar não manda duas vezes.
create or replace function public.ig_enviar_preparar(p_conversa uuid, p_texto text, p_pedido uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c       public.ig_conversas%rowtype;
  m       public.ig_mensagens%rowtype;
  v_texto text := btrim(coalesce(p_texto, ''), E' \t\r\n');
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if p_pedido is null then
    return jsonb_build_object('ok', false, 'motivo', 'pedido_incompleto');
  end if;
  select * into c from public.ig_conversas where id = p_conversa for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_desconhecida');
  end if;
  select * into m from public.ig_mensagens where pedido_id = p_pedido;
  if found then
    return jsonb_build_object('ok', true, 'repetido', true, 'mensagem_id', m.id, 'situacao', m.situacao);
  end if;
  if v_texto = '' then
    return jsonb_build_object('ok', false, 'motivo', 'texto_vazio');
  end if;
  -- O teto da Meta é em bytes, e letra com acento conta dois.
  if octet_length(v_texto) > 1000 then
    return jsonb_build_object('ok', false, 'motivo', 'texto_longo');
  end if;
  if app.tem_cpf(v_texto) then
    return jsonb_build_object('ok', false, 'motivo', 'tem_cpf');
  end if;
  if c.nao_quer_em is not null then
    return jsonb_build_object('ok', false, 'motivo', 'pediu_para_parar');
  end if;
  if c.ultima_recebida_em is null or c.ultima_recebida_em <= now() - interval '24 hours' then
    return jsonb_build_object('ok', false, 'motivo', 'janela_fechada');
  end if;

  insert into public.ig_mensagens (conversa_id, direcao, origem, tipo, situacao, texto, enviada_por, pedido_id)
  values (c.id, 'out'::app.msg_direction, 'crm', 'texto', 'queued'::app.msg_status, v_texto, auth.uid(), p_pedido)
  returning * into m;
  return jsonb_build_object('ok', true, 'repetido', false, 'mensagem_id', m.id,
                            'para', c.igsid, 'texto', v_texto);
end $$;

create or replace function public.ig_enviar_concluir(p_mensagem uuid, p_mid text, p_erro text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.ig_mensagens%rowtype;
begin
  select * into m from public.ig_mensagens where id = p_mensagem and origem = 'crm' for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'mensagem_desconhecida');
  end if;
  if nullif(p_mid, '') is null then
    update public.ig_mensagens set situacao = 'failed'::app.msg_status, erro = left(coalesce(p_erro, 'A Meta não respondeu.'), 500)
     where id = m.id and mid is null;
    return jsonb_build_object('ok', true, 'situacao', 'failed');
  end if;
  -- O eco pode ter chegado antes e virado outra linha: fica só a do CRM, que diz quem mandou.
  if m.mid is null then
    delete from public.ig_mensagens where mid = p_mid and origem = 'instagram' and conversa_id = m.conversa_id;
    update public.ig_mensagens set mid = p_mid, situacao = 'sent'::app.msg_status, erro = null where id = m.id;
  end if;
  update public.ig_conversas c
     set ultima_em = greatest(c.ultima_em, m.criada_em),
         resumo = case when m.criada_em >= coalesce(c.ultima_em, m.criada_em) then app.ig_resumo('texto', m.texto) else c.resumo end,
         resumo_nosso = case when m.criada_em >= coalesce(c.ultima_em, m.criada_em) then true else c.resumo_nosso end,
         ultima_nossa_em = greatest(c.ultima_nossa_em, m.criada_em),
         atendente_id = m.enviada_por,
         nao_lidas = case when coalesce(c.ultima_recebida_em, m.criada_em) <= m.criada_em then 0 else c.nao_lidas end
   where c.id = m.conversa_id;
  return jsonb_build_object('ok', true, 'situacao', 'sent');
end $$;
  $ddl$;

  execute $ddl$
-- =====================================================================
-- 4. A rotina: o que falta buscar na Meta
-- =====================================================================
create or replace function public.ig_pendencias(p_pegar boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perfis uuid[];
  v_midias uuid[];
begin
  select coalesce(array_agg(x.id), '{}') into v_perfis
    from (select c.id from public.ig_conversas c
           where c.perfil_lido_em is null and c.perfil_tentativas < 3 and c.perfil_proxima_em <= now()
             and c.ultima_recebida_em is not null
           order by c.criada_em desc limit 10 for update skip locked) x;
  select coalesce(array_agg(x.id), '{}') into v_midias
    from (select m.id from public.ig_mensagens m
           where m.media_url is not null and m.media_path is null and m.apagada_em is null
             and m.midia_tentativas < 5 and m.midia_proxima_em <= now()
           order by m.gravada_em limit 5 for update skip locked) x;

  -- Quem pega já conta a tentativa e marca a próxima: 2, 8, 18 e 32 minutos depois. Sem
  -- isto, cada mensagem nova tentava de novo, e uma falha curta da Meta gastava todas as
  -- tentativas em segundos; e dois pedidos juntos copiavam o mesmo arquivo.
  if p_pegar then
    update public.ig_conversas
       set perfil_tentativas = perfil_tentativas + 1,
           perfil_proxima_em = now() + make_interval(mins => 2 * (perfil_tentativas + 1) * (perfil_tentativas + 1))
     where id = any (v_perfis);
    update public.ig_mensagens
       set midia_tentativas = midia_tentativas + 1,
           midia_proxima_em = now() + make_interval(mins => 2 * (midia_tentativas + 1) * (midia_tentativas + 1))
     where id = any (v_midias);
  end if;

  return jsonb_build_object(
    -- Sem conta ainda (acabou de ganhar a chave), ou uma vez por dia. Depois de um
    -- erro, espera 1 hora, para não bater na porta da Meta a cada minuto.
    'conferir_conta', not exists (
        select 1 from public.ig_conta c
         where (c.conferida_em > now() - interval '1 day' and c.erro is null)
            or c.erro_em > now() - interval '1 hour')
      and not exists (
        select 1 from public.app_settings s
         where s.key = 'instagram.direct'
           and (s.value ->> 'erro_em')::timestamptz > now() - interval '1 hour'),
    -- A chave vale 60 dias e só renova depois de 24 h de vida: uma vez por semana.
    'renovar_token', exists (
        select 1 from public.ig_conta c
         where coalesce(c.token_renovado_em, c.conectada_em - interval '5 days 23 hours') < now() - interval '7 days'
           and (c.erro_em is null or c.erro_em < now() - interval '1 hour')),
    'perfis', coalesce((
        select jsonb_agg(jsonb_build_object('conversa_id', c.id, 'igsid', c.igsid))
          from public.ig_conversas c where c.id = any (v_perfis)), '[]'::jsonb),
    'midias', coalesce((
        select jsonb_agg(jsonb_build_object('mensagem_id', m.id, 'conversa_id', m.conversa_id, 'url', m.media_url, 'tipo', m.tipo))
          from public.ig_mensagens m where m.id = any (v_midias)), '[]'::jsonb),
    'apagar', coalesce((
        select jsonb_agg(jsonb_build_object('mensagem_id', x.id, 'caminho', x.media_path))
          from (select m.id, m.media_path from public.ig_mensagens m
                 where m.media_path is not null
                   and (m.apagada_em is not null or m.criada_em < now() - interval '365 days')
                 limit 20) x), '[]'::jsonb));
end $$;

create or replace function public.ig_perfil_gravar(p_conversa uuid, p_nome text, p_username text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ig_conversas
     set nome = coalesce(nullif(left(btrim(p_nome), 200), ''), nome),
         username = coalesce(nullif(left(btrim(p_username), 80), ''), username),
         perfil_lido_em = case when nullif(btrim(coalesce(p_nome, p_username)), '') is not null then now() end
   where id = p_conversa
$$;

create or replace function public.ig_midia_gravar(p_mensagem uuid, p_caminho text, p_mime text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ig_mensagens
     set media_path = nullif(p_caminho, ''),
         media_mime = coalesce(nullif(p_mime, ''), media_mime),
         media_url = case when nullif(p_caminho, '') is null then media_url end
   where id = p_mensagem
$$;

-- O arquivo já saiu do balde.
create or replace function public.ig_midia_apagada(p_mensagem uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ig_mensagens set media_path = null, media_url = null where id = p_mensagem
$$;

create or replace function public.ig_conta_gravar(p_id text, p_username text, p_nome text, p_campos text[], p_erro text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Sem id, foi erro antes de saber qual é a conta: vai para a conta que já existe
  -- ou, na primeira ligação, para a configuração (é o que segura a repetição).
  if p_id is null then
    update public.ig_conta set erro = left(p_erro, 500), erro_em = now();
    if not found then
      update public.app_settings
         set value = value || jsonb_build_object('erro', left(p_erro, 500), 'erro_em', now())
       where key = 'instagram.direct';
    end if;
    return;
  end if;
  update public.app_settings set value = value - 'erro' - 'erro_em'
   where key = 'instagram.direct' and value ? 'erro';
  insert into public.ig_conta (id, username, nome, campos, conferida_em, erro, erro_em)
  values (p_id, p_username, p_nome, coalesce(p_campos, '{}'), now(), left(p_erro, 500),
          case when p_erro is not null then now() end)
  on conflict (id) do update
     set username = coalesce(excluded.username, public.ig_conta.username),
         nome = coalesce(excluded.nome, public.ig_conta.nome),
         campos = excluded.campos, conferida_em = now(),
         erro = excluded.erro, erro_em = excluded.erro_em;
end $$;

create or replace function public.ig_token_gravar(p_token text, p_vale_segundos integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if length(coalesce(p_token, '')) < 20 or coalesce(p_vale_segundos, 0) <= 0 then
    raise exception 'Chave do Instagram inválida' using errcode = '22023';
  end if;
  select s.id into v_id from vault.secrets s where s.name = 'meta_ig_access_token';
  if v_id is null then
    perform vault.create_secret(p_token, 'meta_ig_access_token', 'Instagram: chave do direct (renova sozinha)');
  else
    perform vault.update_secret(v_id, p_token);
  end if;
  update public.ig_conta
     set token_renovado_em = now(), token_vence_em = now() + make_interval(secs => p_vale_segundos);
end $$;

-- De minuto em minuto: repete a entrega que falhou, fecha a resposta que ficou no
-- meio do caminho e, só se houver o que buscar, chama a Edge Function ig-rotina.
create or replace function app.ig_rotina()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e       record;
  v_res   jsonb;
  v_pend  jsonb;
  v_url   text;
  v_refez integer := 0;
begin
  for e in select id, itens from public.ig_entregas
            where erro is not null and tentativas < 5
              and recebida_em < now() - make_interval(mins => tentativas * tentativas)
            order by id limit 20
  loop
    v_res := app.ig_aplicar(e.itens);
    update public.ig_entregas
       set tentativas = tentativas + 1,
           erro = case when jsonb_array_length(v_res -> 'erros') > 0 then left((v_res -> 'erros')::text, 1000) end
     where id = e.id;
    v_refez := v_refez + 1;
  end loop;

  -- Não se sabe se saiu: não manda de novo sozinho. Se saiu, o eco da Meta corrige.
  update public.ig_mensagens
     set situacao = 'failed'::app.msg_status, erro = 'Sem confirmação do Instagram. Confira lá antes de mandar de novo.'
   where situacao = 'queued'::app.msg_status and gravada_em < now() - interval '3 minutes';

  if app.segredo('meta_ig_access_token') is null then
    return jsonb_build_object('refeitas', v_refez, 'ligado', false);
  end if;
  -- Só olha: quem pega e conta a tentativa é a função que vai buscar.
  v_pend := public.ig_pendencias(false);
  if not (v_pend ->> 'conferir_conta')::boolean and not (v_pend ->> 'renovar_token')::boolean
     and jsonb_array_length(v_pend -> 'perfis') = 0 and jsonb_array_length(v_pend -> 'midias') = 0
     and jsonb_array_length(v_pend -> 'apagar') = 0 then
    return jsonb_build_object('refeitas', v_refez, 'ligado', true, 'chamou', false);
  end if;
  select s.value ->> 'funcao_url' into v_url from public.app_settings s where s.key = 'instagram.direct';
  if v_url is null or v_url !~ '^https?://[A-Za-z0-9.:_-]+(/[A-Za-z0-9/_-]*)?$' then
    return jsonb_build_object('refeitas', v_refez, 'ligado', true, 'chamou', false, 'motivo', 'sem_url');
  end if;
  perform net.http_post(url := rtrim(v_url, '/') || '/ig-rotina',
                        headers := jsonb_build_object('Content-Type', 'application/json'),
                        body := '{}'::jsonb, timeout_milliseconds := 30000);
  return jsonb_build_object('refeitas', v_refez, 'ligado', true, 'chamou', true);
end $$;

-- A mesma régua do WhatsApp (PRD §10.6): texto 12 meses; entrega crua 30 dias.
-- Foto e áudio (365 dias) saem do balde pela rotina, que sabe apagar arquivo.
create or replace function app.ig_aplicar_retencao()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
  v jsonb := '{}'::jsonb;
begin
  update public.ig_mensagens set texto = null, link = null, media_url = null, bruto = null, anuncio = null
   where criada_em < now() - interval '12 months'
     and (texto is not null or link is not null or media_url is not null or bruto is not null or anuncio is not null);
  get diagnostics n = row_count; v := v || jsonb_build_object('ig_mensagens_texto', n);
  update public.ig_conversas set resumo = null
   where ultima_em < now() - interval '12 months' and resumo is not null;
  delete from public.ig_entregas where recebida_em < now() - interval '30 days';
  get diagnostics n = row_count; v := v || jsonb_build_object('ig_entregas', n);
  insert into public.retention_runs (report) values (v);
  return v;
end $$;

insert into public.app_settings (key, value, description) values
  ('instagram.direct', jsonb_build_object('funcao_url', null),
   'O direct do Instagram (28/12/2026). funcao_url: o endereço das Edge Functions deste projeto (…/functions/v1), para a rotina que busca fotos e nomes e renova a chave.')
on conflict (key) do nothing;

-- Quem pode chamar o quê.
revoke all on function app.ig_nome_da_conversa(uuid), app.ig_resumo(text, text), app.ig_avisar(uuid, timestamptz),
  app.ig_aplicar_item(jsonb), app.ig_aplicar(jsonb), app.ig_rotina(), app.ig_aplicar_retencao()
  from public, anon, authenticated;
revoke all on function public.ig_webhook_receber(text, jsonb, jsonb), public.ig_enviar_concluir(uuid, text, text),
  public.ig_pendencias(boolean), public.ig_perfil_gravar(uuid, text, text), public.ig_midia_gravar(uuid, text, text),
  public.ig_midia_apagada(uuid), public.ig_conta_gravar(text, text, text, text[], text), public.ig_token_gravar(text, integer),
  public.ig_marcar_lida(uuid), public.ig_liberar_envio(uuid), public.ig_enviar_preparar(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.ig_webhook_receber(text, jsonb, jsonb), public.ig_enviar_concluir(uuid, text, text),
  public.ig_pendencias(boolean), public.ig_perfil_gravar(uuid, text, text), public.ig_midia_gravar(uuid, text, text),
  public.ig_midia_apagada(uuid), public.ig_conta_gravar(text, text, text, text[], text), public.ig_token_gravar(text, integer)
  to service_role;
grant execute on function public.ig_marcar_lida(uuid), public.ig_liberar_envio(uuid),
  public.ig_enviar_preparar(uuid, text, uuid) to authenticated;
  $ddl$;

  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and tablename = 'ig_conversas') then
      alter publication supabase_realtime add table public.ig_conversas;
    end if;
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and tablename = 'ig_mensagens') then
      -- Só o que a tela precisa para saber que mudou; quem busca o texto é a consulta.
      alter publication supabase_realtime add table public.ig_mensagens (id, conversa_id);
    end if;
  end if;

  -- O tipo novo de aviso, por cima do que já existe (sem reescrever a lista dos outros).
  v_def := (select pg_get_constraintdef(c.oid) from pg_constraint c
             where c.conname = 'push_fila_tipo_check' and c.conrelid = 'app.push_fila'::regclass);
  if v_def is null then
    raise exception 'push_fila_tipo_check não existe: confira os avisos no celular antes';
  end if;
  if strpos(v_def, '''instagram''') = 0 then
    v_def := regexp_replace(v_def, '\]\)(\)*)$', ', ''instagram''::text])\1');
    if strpos(v_def, '''instagram''') = 0 then
      raise exception 'Não consegui acrescentar o tipo de aviso instagram';
    end if;
    execute 'alter table app.push_fila drop constraint push_fila_tipo_check';
    execute 'alter table app.push_fila add constraint push_fila_tipo_check ' || v_def;
  end if;

  v_def := pg_get_functiondef('app.avisos_catalogo()'::regprocedure);
  if strpos(v_def, '''instagram''') = 0 then
    v_def := regexp_replace(v_def, '\)\n    \) as v \(tipo, nome, descricao, ordem, empresa\)',
      E'),\n      (''instagram'', ''Mensagem no Instagram'', ''Quando alguém escreve no direct do Instagram: para quem atende a conversa ou, sem ninguém nela, para todos que atendem.'', 22, ''imova'')\n    ) as v (tipo, nome, descricao, ordem, empresa)');
    if strpos(v_def, '''instagram''') = 0 then
      raise exception 'Não consegui acrescentar o aviso do Instagram ao catálogo';
    end if;
    execute v_def;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    -- Sem a chave da Meta, a rotina não chama nada.
    perform cron.schedule('ig_rotina', '* * * * *', $cron$select app.ig_rotina()$cron$);
    perform cron.schedule('ig_retencao', '25 7 * * *', $cron$select app.ig_aplicar_retencao()$cron$);
  end if;
end
$imova$;
