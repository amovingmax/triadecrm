-- =====================================================================
-- A promessa da IA não é resposta — só na Imova (22/12/2026)
--
-- O DEFEITO. Quem espera resposta sai da lista quando alguém responde. Desde
-- 30/11 a fala da IA ao passar a conversa ("vou verificar e já te retorno") não
-- conta como resposta. Escapavam:
--   1. a fala que SÓ promete: a IA diz "sobre as fotos, vou verificar e te
--      retorno" sem passar a conversa, sem perguntar aos admins e sem pedido de
--      visita. Ninguém era avisado (16/12), e bastava a IA responder outra coisa
--      depois para a promessa sumir (as medidas dos lotes de Pipa, 16/11);
--   2. a passagem em DUAS mensagens (o ritmo de 14/12): só a primeira parte era
--      reconhecida, e a segunda contava como resposta;
--   3. o "Boa tarde!" sozinho da equipe, que contava como retorno (em 45 dias,
--      84 das 324 mensagens da equipe eram só a saudação);
--   4. a conversa concluída sozinha com o retorno ainda devendo.
-- E não havia como dizer "já resolvi" para quem foi atendido por telefone: o
-- cliente ficava na lista para sempre (uma espera de 01/12 seguia lá em 22/12).
--
-- A REGRA. Uma promessa fica devendo até: uma pessoa da equipe responder (mais que
-- uma saudação); a pergunta aos admins ou o pedido de visita ser decidido; alguém
-- marcar "Já resolvi"; ou a conversa ser concluída. Outra fala da IA não paga a
-- promessa que a própria IA fez, porque ela não tem como verificar. A exceção é a
-- passagem: se a IA voltou a atender e respondeu, vale, como já valia.
--
-- O QUE ENTRA:
--   1. `app.ia_texto_promete`, `app.so_saudacao`, `app.ia_falas_que_prometem` (cada
--      fala que promete, com todas as partes e o caminho: passou, pergunta, visita,
--      so_falou), `app.retornos_da_ia` (quando, como e por quem cada uma foi paga)
--      e `app.retornos_devidos` (quem está devendo agora; pergunta e visita já têm
--      lista própria, "Para decidir", e ficam de fora);
--   2. a regra única (`app.esperas_de_resposta`), a lista do Meu dia, o fechamento
--      da tarefa da passagem e a trava da conclusão automática leem essa conta;
--   3. `public.esperas_resolvidas` e `public.espera_resolver`: a pessoa diz que já
--      resolveu; se o cliente escreve de novo, a espera volta. Dá para desfazer;
--   4. UM lembrete a quem atende, quando faltam até 2 h de expediente para a
--      janela grátis de 24 h fechar (`app.avisos_push_varrer_janela`). Usa o
--      aviso "Cliente esperando resposta", então quem o desligou não recebe.
--
-- O QUE NÃO MUDA: o WhatsApp (nada é enviado, a entrada e a saída não são
-- tocadas), a IA (nenhuma chamada, nenhum prompt) e a KOMUNE.
--
-- COMO DESFAZER: trocar os trechos de volta nas funções da lista da seção 3;
-- drop function public.espera_resolver(uuid, boolean),
-- app.avisos_push_varrer_janela(timestamptz), app.retornos_devidos(timestamptz),
-- app.retornos_da_ia(timestamptz, timestamptz, uuid),
-- app.ia_falas_que_prometem(timestamptz), app.so_saudacao(text),
-- app.ia_texto_promete(text); drop table public.esperas_resolvidas.
-- =====================================================================

do $x$
declare
  t        record;
  v_def    text;
  v_n      int;
  v_funcao text;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A promessa da IA é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O que é uma fala que promete
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_texto_promete(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- Saem antes de procurar: "vou verificar a disponibilidade para a visita" (a vez é
  -- do cliente, que diz o dia) e a condição ("é só me avisar que vou verificar").
  select coalesce(
    regexp_replace(p_texto,
      '\mvou (verificar|consultar) a disponibilidade para a visita\M|\mque (eu )?vou (verificar|conferir|confirmar|checar|consultar|perguntar|levantar)\M',
      '', 'gi')
    ~* '\m(vou|irei) (verificar|conferir|confirmar|checar|consultar|perguntar|levantar)\M|\mestou verificando\M|\m(te|lhe) (dou (um )?)?retorn(o|arei)\M',
    false)
$$
  $ddl$;
  execute $c$comment on function app.ia_texto_promete(text) is
    'O texto promete um retorno ("vou verificar", "te retorno")? Só pela letra, sem IA (22/12/2026).'$c$;
  revoke all on function app.ia_texto_promete(text) from public, anon, authenticated;

  execute $ddl$
create or replace function app.so_saudacao(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- "*Rafael:*\nBoa tarde, Dora! Tudo bem?": sem a assinatura e a pontuação, só
  -- saudações e, no máximo, um nome. Sem texto (foto, áudio) não é saudação.
  select coalesce(
    x.t ~ '^(oi+|ol[aá]|bom dia|boa tarde|boa noite|tudo bem|tudo bom|como vai|meu amigo|minha amiga)( (oi+|ol[aá]|bom dia|boa tarde|boa noite|tudo bem|tudo bom|como vai|meu amigo|minha amiga))*( [a-záàâãéêíóôõúç]{3,})?( (oi+|ol[aá]|bom dia|boa tarde|boa noite|tudo bem|tudo bom|como vai|meu amigo|minha amiga))*$'
    and x.t !~ '\m(sim|n[aã]o|certo|pode|temos|tem|vendid[oa]|dispon[ií]vel|segue|seguem)\M', false)
    from (select btrim(regexp_replace(regexp_replace(
                   regexp_replace(lower(p_texto), '^\s*\*[^*]{1,60}:\*\s*', ''),
                   '[^a-záàâãéêíóôõúç ]', ' ', 'g'), '\s+', ' ', 'g')) as t) x
$$
  $ddl$;
  execute $c$comment on function app.so_saudacao(text) is
    'A mensagem é só uma saudação ("Boa tarde, Dora! Tudo bem?")? Não paga um retorno prometido (22/12/2026).'$c$;
  revoke all on function app.so_saudacao(text) from public, anon, authenticated;

  execute $ddl$
create or replace function app.ia_falas_que_prometem(p_desde timestamptz default '-infinity')
returns table (message_id uuid, resposta_id uuid, conversation_id uuid, em timestamptz, caminho text)
language sql
stable
security definer
set search_path = ''
as $$
  with falas as (
    select r.id, r.message_id, r.conversation_id,
           least(r.criada_em, (select m.created_at from public.messages m where m.id = r.message_id)) as em,
           case
             -- O pedido de visita e a pergunta aos admins primeiro: têm dono e lista
             -- próprios ("Para decidir"), mesmo quando a IA também passou a conversa.
             when exists (select 1 from public.visita_pedidos v
                           where v.conversation_id = r.conversation_id and v.ai_run_id = r.ai_run_id) then 'visita'
             when exists (select 1 from public.ia_decisoes d
                           where d.conversation_id = r.conversation_id and d.ai_run_id = r.ai_run_id) then 'pergunta'
             when r.acao = 'passou_para_pessoa' then 'passou'
             when not app.ia_texto_promete(r.corpo) then null
             -- "Ainda estou verificando", com a pergunta ou a visita ainda sem decisão:
             -- quem cobra é a lista delas, e esta fala não é promessa nova.
             when exists (select 1 from public.ia_decisoes d
                           where d.conversation_id = r.conversation_id
                             and (d.espera_mensagem_id = r.message_id
                                  or (d.criado_em <= r.criada_em
                                      and (d.decidido_em is null or d.decidido_em >= r.criada_em)))) then null
             when exists (select 1 from public.visita_pedidos v
                           where v.conversation_id = r.conversation_id
                             and v.criado_em <= r.criada_em
                             and (v.decidido_em is null or v.decidido_em >= r.criada_em)) then null
             else 'so_falou'
           end as caminho
      from public.ia_respostas r
     where r.criada_em >= p_desde
       and r.message_id is not null
       and r.acao in ('passou_para_pessoa', 'respondeu')
  )
  select x.message_id, f.id, f.conversation_id, f.em, f.caminho
    from falas f
    -- A fala pode sair em partes (public.ia_ritmo): todas prometem junto.
   cross join lateral (
     select f.message_id
     union
     select i.message_id from public.ia_ritmo i
      where i.conversation_id = f.conversation_id and i.resposta_id = f.id) x
   where f.caminho is not null
$$
  $ddl$;
  execute $c$comment on function app.ia_falas_que_prometem(timestamptz) is
    'As falas da IA que deixam um retorno devendo ao cliente, uma linha por mensagem: passou (para a equipe), pergunta (aos admins), visita (pedido a aprovar) e so_falou (22/12/2026, Imova).'$c$;
  revoke all on function app.ia_falas_que_prometem(timestamptz) from public, anon, authenticated;

  execute $ddl$
create table if not exists public.esperas_resolvidas (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  resolvida_em    timestamptz not null default now(),
  resolvida_por   uuid references public.profiles (id) on delete set null,
  desfeita_em     timestamptz,
  -- As promessas da equipe, anotadas na ficha, que esta marca deu por cumpridas.
  compromissos    uuid[] not null default '{}'
)
  $ddl$;

  execute $ddl$
create or replace function app.retornos_da_ia(
  p_desde timestamptz default '-infinity', p_agora timestamptz default now(), p_conversa uuid default null)
returns table (resposta_id uuid, conversation_id uuid, em timestamptz, caminho text,
               pago_em timestamptz, como text, por uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with falas as materialized (
    select f.* from app.ia_falas_que_prometem(p_desde) f
     where f.em <= p_agora and (p_conversa is null or f.conversation_id = p_conversa)
  ),
  uma as (
    select f.resposta_id, f.conversation_id, min(f.em) as em, min(f.caminho) as caminho
      from falas f group by 1, 2
  )
  select u.resposta_id, u.conversation_id, u.em, u.caminho, e.em, e.como, e.por
    from uma u
    left join lateral (
      select x.em, x.como, x.por
        from (
          -- Uma pessoa da equipe respondeu, e não só com uma saudação.
          (select m.created_at as em, 'equipe'::text as como, m.sent_by as por
             from public.messages m
            where m.conversation_id = u.conversation_id
              and m.created_at > u.em and m.created_at <= p_agora
              and m.direction = 'out'::app.msg_direction and m.origin = 'crm' and m.author_kind = 'human'
              and m.type <> 'reaction'::app.msg_type
              and (m.type <> 'template'::app.msg_type or m.sent_by is not null)
              and m.status <> 'failed'::app.msg_status
              and not app.so_saudacao(m.body)
            order by m.created_at limit 1)
          union all
          -- A pergunta aos admins: respondida (a IA leva a resposta) ou ignorada.
          (select d.decidido_em, case d.situacao when 'respondida' then 'decisao' else 'dispensada' end, d.decidido_por
             from public.ia_decisoes d
            where u.caminho in ('pergunta', 'visita')
              and d.conversation_id = u.conversation_id
              and d.situacao in ('respondida', 'ignorada')
              and d.decidido_em > u.em and d.decidido_em <= p_agora
            order by d.decidido_em limit 1)
          union all
          (select v.decidido_em, 'visita', v.decidido_por
             from public.visita_pedidos v
            where u.caminho in ('pergunta', 'visita')
              and v.conversation_id = u.conversation_id
              and v.situacao in ('aprovada', 'outro_dia', 'recusada')
              and v.decidido_em > u.em and v.decidido_em <= p_agora
            order by v.decidido_em limit 1)
          union all
          -- Passada para a equipe, a IA voltou a atender e respondeu de fato.
          (select m.created_at, 'ia', null::uuid
             from public.messages m
            where u.caminho = 'passou'
              and m.conversation_id = u.conversation_id
              and m.created_at > u.em and m.created_at <= p_agora
              and m.direction = 'out'::app.msg_direction and m.origin = 'crm' and m.author_kind = 'bot_ai'
              and m.type <> 'template'::app.msg_type
              and m.status <> 'failed'::app.msg_status
              and not exists (select 1 from falas f where f.message_id = m.id)
              -- "Ainda estou verificando a agenda" não é o retorno.
              and not app.ia_texto_promete(m.body)
            order by m.created_at limit 1)
          union all
          (select z.resolvida_em, 'resolvido', z.resolvida_por
             from public.esperas_resolvidas z
            where z.conversation_id = u.conversation_id and z.desfeita_em is null
              and z.resolvida_em > u.em and z.resolvida_em <= p_agora
            order by z.resolvida_em limit 1)
          union all
          -- Concluída sem retorno (o rastro do gatilho de `conversations`).
          (select min((a.new_data ->> 'arquivada_em')::timestamptz), 'concluida', null::uuid
             from public.audit_log a
            where a.table_name = 'conversations' and a.row_id = u.conversation_id::text
              and a.created_at > u.em
              and (a.new_data ->> 'arquivada_em')::timestamptz > u.em
              and (a.new_data ->> 'arquivada_em')::timestamptz <= p_agora)
        ) x
       where x.em is not null
       order by x.em
       limit 1) e on true
$$
  $ddl$;
  execute $c$comment on function app.retornos_da_ia(timestamptz, timestamptz, uuid) is
    'Cada fala da IA que prometeu um retorno, com quando, como (equipe, decisao, visita, ia, resolvido, dispensada, concluida) e por quem foi paga; nulo = devendo (22/12/2026, Imova).'$c$;
  revoke all on function app.retornos_da_ia(timestamptz, timestamptz, uuid) from public, anon, authenticated;

  execute $ddl$
create or replace function app.retornos_devidos(p_agora timestamptz default now())
returns table (conversation_id uuid, em timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  -- Quem está devendo agora, desde a primeira promessa não paga. Pergunta e visita
  -- ficam de fora: já são cobradas em "Para decidir".
  select r.conversation_id, min(r.em)
    from app.retornos_da_ia(p_agora - interval '60 days', p_agora) r
   where r.pago_em is null and r.caminho in ('passou', 'so_falou')
   group by r.conversation_id
$$
  $ddl$;
  execute $c$comment on function app.retornos_devidos(timestamptz) is
    'As conversas em que a IA prometeu um retorno (ao passar para a equipe ou só na fala) e ninguém deu (22/12/2026, Imova).'$c$;
  revoke all on function app.retornos_devidos(timestamptz) from public, anon, authenticated;

  -- -------------------------------------------------------------------
  -- 2. "Já resolvi"
  -- -------------------------------------------------------------------
  execute $c$comment on table public.esperas_resolvidas is
    'Alguém da equipe disse que já resolveu com o cliente por fora do CRM (telefone, pessoalmente). O que ele escreveu até ali deixa de contar como espera. Gravada só por public.espera_resolver (22/12/2026, Imova).'$c$;
  execute 'create index if not exists esperas_resolvidas_conversa on public.esperas_resolvidas (conversation_id, resolvida_em desc) where desfeita_em is null';
  execute 'create index if not exists esperas_resolvidas_quem on public.esperas_resolvidas (resolvida_por)';
  execute 'alter table public.esperas_resolvidas enable row level security';
  execute 'drop policy if exists esperas_resolvidas_select on public.esperas_resolvidas';
  execute 'create policy esperas_resolvidas_select on public.esperas_resolvidas for select to authenticated using ((select app.sees_all()))';
  execute 'revoke all on public.esperas_resolvidas from public, anon, authenticated';
  execute 'grant select on public.esperas_resolvidas to authenticated, service_role';

  execute $ddl$
create or replace function public.espera_resolver(p_conversa uuid, p_desfazer boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c        public.conversations%rowtype;
  v_marca  public.esperas_resolvidas%rowtype;
  v_feitos uuid[];
begin
  if auth.uid() is null or not app.can_write() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into c from public.conversations where id = p_conversa for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_inexistente');
  end if;
  if not (app.sees_all() or c.assignee_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;

  if coalesce(p_desfazer, false) then
    select * into v_marca from public.esperas_resolvidas e
     where e.conversation_id = p_conversa and e.desfeita_em is null and e.resolvida_por = auth.uid()
       and e.resolvida_em > now() - interval '1 hour'
     order by e.resolvida_em desc limit 1;
    if not found then
      return jsonb_build_object('ok', false, 'motivo', 'nada_a_desfazer');
    end if;
    update public.esperas_resolvidas set desfeita_em = now() where id = v_marca.id;
    update public.compromissos_da_conversa
       set status = 'aberto', cumprido_em = null, updated_at = now()
     where id = any (v_marca.compromissos) and status = 'cumprido';
  else
    if not exists (select 1 from app.esperas_de_resposta() e where e.conversation_id = p_conversa) then
      return jsonb_build_object('ok', false, 'motivo', 'nao_espera');
    end if;
    with feitos as (
      update public.compromissos_da_conversa k
         set status = 'cumprido', cumprido_em = now(), updated_at = now()
       where k.conversation_id = p_conversa and k.quem = 'equipe' and k.status = 'aberto'
      returning k.id)
    select coalesce(array_agg(f.id), '{}') into v_feitos from feitos f;
    insert into public.esperas_resolvidas (conversation_id, resolvida_por, compromissos)
    values (p_conversa, auth.uid(), v_feitos)
    returning * into v_marca;
  end if;

  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, old_data, new_data)
  values (auth.uid(), app.role()::text, case when p_desfazer then 'UPDATE' else 'INSERT' end,
          'esperas_resolvidas', v_marca.id::text, null,
          jsonb_build_object('conversation_id', p_conversa, 'desfeita', coalesce(p_desfazer, false)));
  return jsonb_build_object('ok', true, 'resolvida', not coalesce(p_desfazer, false));
end $$
  $ddl$;
  execute $c$comment on function public.espera_resolver(uuid, boolean) is
    'Só Imova: "Já resolvi". O cliente deixa de contar como espera até escrever de novo, e as promessas da equipe anotadas nele ficam cumpridas. p_desfazer devolve a última marca da própria pessoa (até 1 h). Não envia nada (22/12/2026).'$c$;
  revoke all on function public.espera_resolver(uuid, boolean) from public, anon;
  grant execute on function public.espera_resolver(uuid, boolean) to authenticated;

  -- -------------------------------------------------------------------
  -- 3. A regra única, a lista do Meu dia, a tarefa da passagem e o aviso de 24 h
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      (1, 'app.esperas_de_resposta(timestamptz)',
       E'  with teste as materialized (',
       E'  with devendo as materialized (\n'
       || E'    -- 22/12/2026: a IA prometeu um retorno e ninguém deu (app.retornos_devidos).\n'
       || E'    select d.conversation_id, d.em from app.retornos_devidos(p_agora) d\n  ),\n'
       || E'  teste as materialized (', 1),
      (2, 'app.esperas_de_resposta(timestamptz)',
       E'      from candidatas c\n      -- A última resposta do time',
       E'      from candidatas c\n      left join devendo dv on dv.conversation_id = c.id\n      -- A última resposta do time', 1),
      (3, 'app.esperas_de_resposta(timestamptz)',
       E'           and r.created_at <= p_agora\n',
       E'           and r.created_at <= p_agora\n'
       || E'           -- 22/12/2026: com um retorno devendo, o que a IA (ou só um "boa tarde")\n'
       || E'           -- disse depois da promessa não encerra a espera.\n'
       || E'           and (dv.em is null or r.created_at < dv.em)\n', 1),
      (4, 'app.esperas_de_resposta(timestamptz)',
       E'           and s.criada_em <= p_agora\n',
       E'           and s.criada_em <= p_agora\n           and (dv.em is null or s.criada_em < dv.em)\n', 1),
      (5, 'app.esperas_de_resposta(timestamptz)',
       E'      ) silencio\n',
       E'      ) silencio\n'
       || E'      -- 22/12/2026: "Já resolvi" (public.espera_resolver). O que ele escreveu até\n'
       || E'      -- ali não espera mais; se escrever de novo, volta.\n'
       || E'      cross join lateral (\n'
       || E'        select max(z.resolvida_em) as em from public.esperas_resolvidas z\n'
       || E'         where z.conversation_id = c.id and z.desfeita_em is null and z.resolvida_em <= p_agora\n'
       || E'      ) resolvida\n', 1),
      (6, 'app.esperas_de_resposta(timestamptz)',
       E'coalesce(silencio.em, ''-infinity''::timestamptz))\n      ) x',
       E'coalesce(silencio.em, ''-infinity''::timestamptz),\n                                       coalesce(resolvida.em, ''-infinity''::timestamptz))\n      ) x', 1),
      (7, 'app.esperas_de_resposta(timestamptz)',
       E'    select c.*, x.desde\n',
       E'    -- Devendo, a espera existe mesmo que a mensagem dele seja mais antiga.\n'
       || E'    select c.*, coalesce(x.desde, dv.em) as desde\n', 1),

      (10, 'app.conversas_esperando_gente(uuid)',
       E'  with quem_recebe as materialized (',
       E'  with devendo as materialized (\n'
       || E'    -- 22/12/2026: a IA prometeu um retorno e ninguém deu.\n'
       || E'    select d.conversation_id from app.retornos_devidos() d\n  ),\n'
       || E'  quem_recebe as materialized (', 1),
      (11, 'app.conversas_esperando_gente(uuid)',
       E'       where (c.last_outbound_at is null\n',
       E'       where (c.id in (select d.conversation_id from devendo d)\n              or c.last_outbound_at is null\n', 1),
      (12, 'app.conversas_esperando_gente(uuid)',
       E'         -- SUPRESSÃO PELO TELEFONE, e não só pela ficha.',
       E'         -- 22/12/2026: "Já resolvi" vale para o que ele escreveu até ali.\n'
       || E'         and not exists (select 1 from public.esperas_resolvidas z\n'
       || E'                          where z.conversation_id = c.id and z.desfeita_em is null\n'
       || E'                            and z.resolvida_em >= c.last_inbound_at)\n'
       || E'         -- SUPRESSÃO PELO TELEFONE, e não só pela ficha.', 1),

      (20, 'app.corretor_trava(uuid,uuid)',
       E'and t.created_by is not null) then ''tarefa_da_equipe''\n',
       E'and t.created_by is not null) then ''tarefa_da_equipe''\n'
       || E'    -- 22/12/2026: a IA prometeu um retorno e ninguém deu. Quem o Funil leu como\n'
       || E'    -- sem interesse continua podendo ser concluído.\n'
       || E'    when exists (select 1 from app.retornos_da_ia(now() - interval ''60 days'', now(), p_conversation_id) r\n'
       || E'                  where r.pago_em is null and r.caminho in (''passou'', ''so_falou''))\n'
       || E'     and not exists (select 1 from public.funil_clientes f\n'
       || E'                      where f.conversation_id = p_conversation_id\n'
       || E'                        and ''sem_interesse'' = any (f.motivos)) then ''retorno_prometido''\n', 1),

      (30, 'app.primeira_resposta_esperando()',
       E'     and c.arquivada_em is null\n',
       E'     and c.arquivada_em is null\n'
       || E'     -- 22/12/2026: "Já resolvi" vale para o que ele escreveu até ali.\n'
       || E'     and not exists (select 1 from public.esperas_resolvidas z\n'
       || E'                      where z.conversation_id = c.id and z.desfeita_em is null\n'
       || E'                        and z.resolvida_em >= c.last_inbound_at)\n', 1),
      (31, 'app.avisos_push_varrer()',
       E'       and c.last_inbound_at > now() - interval ''24 hours 15 minutes''\n       and c.arquivada_em is null\n',
       E'       and c.last_inbound_at > now() - interval ''24 hours 15 minutes''\n       and c.arquivada_em is null\n'
       || E'       and not exists (select 1 from public.esperas_resolvidas z\n'
       || E'                        where z.conversation_id = c.id and z.desfeita_em is null\n'
       || E'                          and z.resolvida_em >= c.last_inbound_at)\n', 1),
      (32, 'app.avisos_push_rodar()',
       E'    exception when others then raise warning ''avisos_push_varrer_espera: %'', sqlerrm; end;\n  end if;\n',
       E'    exception when others then raise warning ''avisos_push_varrer_espera: %'', sqlerrm; end;\n  end if;\n'
       || E'  -- 22/12/2026: um lembrete antes de a janela grátis de 24 h fechar.\n'
       || E'  if app.avisos_empresa() = ''imova''\n'
       || E'     and to_regprocedure(''app.avisos_push_varrer_janela(timestamptz)'') is not null then\n'
       || E'    begin\n'
       || E'      execute ''select app.avisos_push_varrer_janela(now())'' into v_espera;\n'
       || E'      v_novos := v_novos + coalesce(v_espera, 0);\n'
       || E'    exception when others then raise warning ''avisos_push_varrer_janela: %'', sqlerrm; end;\n  end if;\n', 1),
      (33, 'app.avisos_catalogo()',
       E'Quando um cliente espera a nossa resposta há 15 minutos de trabalho. Antes da primeira resposta, todos que atendem são avisados; depois, quem atende a conversa.',
       E'Quando um cliente espera a nossa resposta há 15 minutos de trabalho, e mais uma vez antes de a janela grátis de 24 horas fechar. Antes da primeira resposta, todos que atendem são avisados; depois, quem atende a conversa.', 1)
    ) as x (ordem, funcao, de, para, vezes)
    order by x.ordem
  loop
    -- As trocas de uma função entram juntas: uma sem a outra pode não fechar.
    if v_funcao is distinct from t.funcao then
      if v_funcao is not null then
        execute v_def;
      end if;
      v_funcao := t.funcao;
      v_def := pg_get_functiondef(t.funcao::regprocedure);
    end if;
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> t.vezes then
      raise exception 'Troca % em %: esperava % vez(es) e achei %. Nada foi trocado.', t.ordem, t.funcao, t.vezes, v_n;
    end if;
    v_def := replace(v_def, t.de, t.para);
  end loop;
  execute v_def;

  -- A tarefa "A IA passou o cliente para você" fecha quando ESSA passagem é paga.
  execute $ddl$
create or replace function app.passagens_respondidas_fechar()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
-- A tarefa "A IA passou o cliente para você" (origem system, nascida em
-- app.ia_atendente_* desde 06/11) avisa que o cliente espera. Dado o retorno, ela
-- não tem mais o que pedir: fecha. Quem diz se o retorno foi dado é
-- app.retornos_da_ia (22/12/2026): a equipe, a IA que voltou a atender, a decisão
-- da pergunta ou da visita, ou "Já resolvi".
-- A conversa concluída fecha as tarefas dela em app.concluir_fecha_tarefas.
--
-- A CONVERSA DA TAREFA é a da passagem que a criou: a tarefa não guarda a
-- conversa, mas nasce na mesma transação da linha `passou_para_pessoa` (em
-- 09/12, as 11 abertas acharam a sua no mesmo segundo). Não serve a ficha: 4
-- das 11 nasceram sem ficha (cliente novo), e numa ficha com duas conversas a
-- resposta a uma pessoa não responde a outra (08/12).
declare
  v_fechadas integer;
begin
  with alvo as materialized (
    select t.id as task_id, t.created_at, p.id as resposta_id
      from public.tasks t
     cross join lateral (
       select x.id
         from public.ia_respostas x
         join public.conversations c on c.id = x.conversation_id
        where x.acao = 'passou_para_pessoa'
          and x.criada_em between t.created_at - interval '2 minutes' and t.created_at + interval '2 minutes'
          and (t.organization_id is null or c.organization_id = t.organization_id)
        order by abs(extract(epoch from x.criada_em - t.created_at))
        limit 1) p
     where t.status in ('todo'::app.task_status, 'doing'::app.task_status)
       and t.origin = 'system'
       and starts_with(t.title, 'A IA passou o cliente para você: ')
  )
  update public.tasks t
     set status = 'done'::app.task_status,
         completed_at = now()
    from alvo a
   where t.id = a.task_id
     and exists (select 1
                   from app.retornos_da_ia((select min(b.created_at) from alvo b) - interval '5 minutes') r
                  where r.resposta_id = a.resposta_id
                    and r.como <> 'concluida');
  get diagnostics v_fechadas = row_count;
  return v_fechadas;
end $$
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O lembrete antes de a janela fechar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.avisos_push_varrer_janela(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  -- Fora do expediente ninguém é chamado.
  if app.minutos_no_expediente(p_agora - interval '1 minute', p_agora) <= 0 then
    return 0;
  end if;
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select d.pessoa, 'espera',
         'espera_janela:' || e.conversation_id || ':' || d.pessoa || ':' || extract(epoch from c.window_expires_at)::bigint,
         left(app.nome_da_conversa(e.conversation_id) || ' ainda espera resposta'
              || app.espera_janela_aviso(e.conversation_id, p_agora) || '. Depois, só com modelo pago', 240),
         app.caminho_da_conversa(e.conversation_id), e.conversation_id
    from app.esperas_de_resposta(p_agora) e
    join public.conversations c on c.id = e.conversation_id
   -- O tempo que resta é de expediente: a janela que fecha no sábado lembra na sexta.
   cross join lateral (select app.minutos_no_expediente(p_agora, c.window_expires_at) as resta) j
   cross join lateral app.avisos_destino_de_quem_espera(e.conversation_id, true) as d (pessoa)
   where c.window_expires_at > p_agora
     and j.resta <= 120
     -- Longe do aviso de 15 minutos, a não ser que o dia de trabalho esteja acabando.
     and (p_agora - e.desde >= interval '45 minutes'
          or (j.resta <= 15 and p_agora - e.desde >= interval '5 minutes'))
     and not app.espera_ilegivel(e.conversation_id, e.desde)
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$
  $ddl$;
  execute $c$comment on function app.avisos_push_varrer_janela(timestamptz) is
    'Um lembrete por janela, a quem atende, quando faltam até 2 h de expediente para a janela grátis de 24 h fechar e o cliente ainda espera (22/12/2026, Imova).'$c$;
  revoke all on function app.avisos_push_varrer_janela(timestamptz) from public, anon, authenticated;
end
$x$;
