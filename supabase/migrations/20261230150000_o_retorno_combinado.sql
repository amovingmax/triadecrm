-- =====================================================================
-- O retorno combinado: a IA chama o cliente no dia que ele pediu (Imova, 30/12/2026)
-- =====================================================================
-- O caso que pediu isto: em 30/12 a cliente escreveu "seria melhor se conversássemos na
-- segunda-feira para agendar um dia e horário", a IA respondeu "Combinado" e passou a
-- conversa para a equipe. A leitura do cliente anotou certo (compromisso da equipe, prazo
-- 04/01), mas ninguém executa: na segunda alguém teria de lembrar. Pedido do dono: "a IA
-- que atende deve ter isso como uma tarefa futura e quando chegar o dia ela deve enviar
-- essa mensagem ao lead (o modelo aprovado, "Bom dia"), e assim que ela responder a IA que
-- atende prossegue o atendimento".
--
-- O QUE MUDA:
--   1. `public.ia_retornos`: a tarefa futura da IA, uma por combinado. Nasce, sem IA nova,
--      do compromisso que a leitura do cliente já grava, e SÓ quando o cliente pediu para
--      conversar em outro dia. "Vou verificar e retorno", mandar foto ou valor, ligação e
--      visita continuam com a equipe: "Bom dia!" não responde nada disso.
--   2. NO DIA (9h, ou a hora que o cliente disse), a rodada de 5 minutos confere de novo e
--      manda a saudação: o modelo aprovado com a janela de 24 h fechada, a mesma frase sem
--      custo com ela aberta. Domingo, feriado e fora do horário passam para o próximo
--      horário permitido. Um envio por combinado.
--   3. NÃO SAI se, antes, o cliente escreveu ou a equipe falou com ele naquele dia, se há
--      visita marcada ou pedida, se ele perdeu o interesse, se o negócio fechou, se a
--      conversa foi concluída ou se combinaram outro dia.
--   4. SE ERA PARA SAIR E NÃO SAIU (IA desligada na conversa, modelo sem aprovação, recusa
--      da porteira ou da Meta), os admins recebem o aviso "A IA precisa de você" e a
--      cobrança volta para a equipe.
--   5. Enquanto está marcado: a equipe não é cobrada por esse retorno (nem no aviso de
--      espera, no Meu dia ou no "esperando a gente"), a retomada automática não chama
--      antes, o Corretor não conclui a conversa, e a próxima ação do negócio diz o dia e a
--      hora certos. Se ele escrever outra coisa antes, a espera volta a contar dali.
--   6. Quando o cliente responde, a IA lê, junto do "Bom dia!", qual era o combinado.
--   7. A tela mostra o combinado na conversa, e quem é da equipe muda o dia ou cancela.
--
-- O QUE NÃO MUDA: o caminho de envio e as travas do WhatsApp (`messages_guard`,
-- `pode_enviar`, janela, tetos, supressão), o prompt da IA que atende, o worker, os modelos
-- e a KOMUNE, onde esta migração não faz nada. Nenhuma chamada de IA a mais.
--
-- CUSTO: um modelo de marketing da Meta por combinado, quando a janela já fechou.
--
-- COMO DESLIGAR, sem migração: update public.app_settings
--   set value = value || '{"ligado": false}' where key = 'ia.retorno_combinado';
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O retorno combinado é da Imova: nada muda neste banco.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. Os ajustes e a tabela
  -- -------------------------------------------------------------------
  insert into public.app_settings (key, value, description)
  values ('ia.retorno_combinado',
          '{"ligado": true, "hora": "09:00", "ate_dias": 120, "manha": "GEN-ABR-OLA-MANHA", "tarde": "GEN-ABR-OLA-TARDE", "noite": "GEN-ABR-OLA-NOITE"}'::jsonb,
          'A IA chama o cliente no dia que ele pediu, só da Imova: a hora quando ele não disse uma e o modelo de cada parte do dia.')
  on conflict (key) do nothing;

  execute $ddl$
create table public.ia_retornos (
  id                 uuid primary key default gen_random_uuid(),
  conversation_id    uuid not null references public.conversations (id) on delete cascade,
  compromisso_id     uuid unique references public.compromissos_da_conversa (id) on delete set null,
  pedido_message_id  uuid references public.messages (id) on delete set null,
  pedido_em          timestamptz not null,
  assunto            text not null check (char_length(assunto) between 1 and 280),
  combinado_para     date not null,
  quando             timestamptz not null,
  situacao           text not null default 'marcado' check (situacao in ('marcado', 'enviado', 'cancelado', 'nao_saiu')),
  motivo             text check (char_length(motivo) <= 300),
  message_id         uuid unique references public.messages (id) on delete set null,
  com_modelo         boolean not null default false,
  enviado_em         timestamptz,
  mudado_por         uuid references public.profiles (id) on delete set null,
  marcado_em         timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  -- O retorno que a IA prometeu está garantido (ou perdeu a razão de ser)? Falso devolve a
  -- cobrança para a equipe: não saiu, ou alguém da equipe disse que chama ele mesmo.
  vale               boolean not null generated always as
                       (situacao in ('marcado', 'enviado')
                        or (situacao = 'cancelado' and coalesce(motivo, '') <> 'cancelado_pela_equipe')) stored,
  constraint ia_retornos_enviado_tem_data check (situacao <> 'enviado' or enviado_em is not null)
);
comment on table public.ia_retornos is
  'O dia em que o cliente pediu para conversar de novo, como tarefa futura da IA (Imova, 30/12/2026): quando ela chama, se saiu e por que não. Gravada só pelas funções `ia_retorno*`.';
create unique index ia_retornos_um_por_conversa on public.ia_retornos (conversation_id) where situacao = 'marcado';
create index ia_retornos_conversa_idx on public.ia_retornos (conversation_id, pedido_em desc);
create index ia_retornos_na_hora_idx on public.ia_retornos (quando) where situacao = 'marcado';
create index ia_retornos_pedido_idx on public.ia_retornos (pedido_message_id);
create index ia_retornos_quem_idx on public.ia_retornos (mudado_por);
alter table public.ia_retornos enable row level security;
create policy ia_retornos_select on public.ia_retornos for select to authenticated using ((select app.sees_all()));
revoke all on public.ia_retornos from public, anon, authenticated;
grant select on public.ia_retornos to authenticated, service_role;
create trigger audit_ia_retornos after insert or delete or update on public.ia_retornos
  for each row execute function app.audit();

create or replace function app.ia_retorno_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $f$
  select '{"ligado": false, "hora": "09:00", "ate_dias": 120}'::jsonb
         || coalesce((select s.value from public.app_settings s
                       where s.key = 'ia.retorno_combinado' and jsonb_typeof(s.value) = 'object'), '{}'::jsonb)
$f$;
revoke all on function app.ia_retorno_config() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. O que é um retorno combinado. Na dúvida, não é: fica com a equipe, como antes
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_retorno_e_so_conversar(p_o_que text)
returns boolean
language sql
immutable
set search_path = ''
as $f$
  -- O compromisso É voltar a conversar ("Retornar ao cliente na segunda para acertar o dia
  -- da visita"), e não depende de nada que só a equipe tem ou faz.
  select coalesce(
    x.t ~ '^(retornar|retomar|chamar|contatar|contactar|conversar|falar|(entrar|entrar novamente|voltar a entrar) em contato|fazer (novo )?contato|dar retorno|voltar a (falar|chamar|conversar))\M'
    -- Descobrir ou decidir alguma coisa.
    and x.t !~ '\m(verific|consult|conferi|checa|levant|pesquis|busc|procur|avali|negoci|aprov|calcul|simul)|\mconfirmar (se|com|as? (disponib|informa)|os? (valor|pre[cç]o|dado))'
    -- Mandar ou contar alguma coisa.
    and x.t !~ '\m(envi|mand|encaminh)|\mpara (informar|dizer|avisar|responder|esclarecer|passar|explicar|apresentar|mostrar|oferecer)\M'
    -- "Retornar com" o valor, a busca, a resposta: só a equipe tem.
    and x.t !~ '\mcom\M(?! (o |a )?(cliente|lead|contato|interessad))|\msobre (o |a |os |as )?(valor|pre[cç]o|disponib|possib|condi|document|financ)'
    -- Dinheiro e proprietário são da equipe.
    and x.t !~ '\m(contra)?propostas?\M|\mdescontos?\M|propriet[aá]ri'
    -- Ligação e reunião: "Bom dia!" por escrito não é o que ele pediu.
    and x.t !~ '\mlig(ar|a|ue|uem|a[cç])|telef|v[ií]deo|\mreuni', false)
    from (select regexp_replace(lower(btrim(p_o_que)), '^(a )?(equipe|imova|ia|corretor|corretora) (deve |vai |precisa |ir[aá] )?', '') as t) x
$f$;
comment on function app.ia_retorno_e_so_conversar(text) is
  'O compromisso é só voltar a conversar com o cliente, sem depender de resposta, documento, valor, ligação ou proprietário (Imova, 30/12/2026)? Só pela letra, sem IA. É o que a IA pode cumprir com uma saudação.';
revoke all on function app.ia_retorno_e_so_conversar(text) from public, anon, authenticated;

-- Ele disse a hora (ou a parte do dia)? Sem isso, a hora do prazo é só o costume da leitura.
create or replace function app.ia_retorno_fala_de_hora(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $f$
  select coalesce(lower(p_texto) ~ '\d ?(h|hs|horas?)\M|\d[:h]\d{2}|[aà]s \d|\m(meio[- ]dia|manh[aã]|tarde|noite)\M', false)
$f$;
revoke all on function app.ia_retorno_fala_de_hora(text) from public, anon, authenticated;

create or replace function app.ia_retorno_fala_de_dia(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $f$
  select coalesce(lower(p_texto) ~
    '\m(segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|amanh[aã]|semana|m[eê]s|feriado|carnaval|ano novo|r[eé]veillon|janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|mais tarde|lunes|martes|mi[eé]rcoles|jueves|viernes|ma[nñ]ana|monday|tuesday|wednesday|thursday|friday|tomorrow|next week)\M|\mdia \d{1,2}\M|\m\d{1,2}/\d{1,2}\M|\mdaqui a\M|\mdepois d[aeo]s?\M|\m\d{1,2} ?(h|hs|horas)\M|\m\d{1,2}[:h]\d{2}\M', false)
$f$;
revoke all on function app.ia_retorno_fala_de_dia(text) from public, anon, authenticated;

-- O dia que a leitura anotou é o que o cliente escreveu? Um dia da semana dito por ele tem
-- de ser o do prazo; "amanhã", sozinho, é o dia seguinte ao da mensagem.
create or replace function app.ia_retorno_dia_confere(p_texto text, p_pedido date, p_dia date)
returns boolean
language sql
immutable
set search_path = ''
as $f$
  select case
           when cardinality(x.dias) > 0 then extract(dow from p_dia)::int = any (x.dias)
           when x.t ~ '\mdepois de amanh[aã]\M' then p_dia = p_pedido + 2
           when x.t ~ '\m(amanh[aã]|tomorrow)\M'
            and x.t !~ '\m(semana|m[eê]s|janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\M|\mdia \d|\d/\d|\mdepois d' then p_dia = p_pedido + 1
           else true
         end
    from (select lower(coalesce(p_texto, '')) as t,
                 array(select d.n from (values
                   (0, '\m(domingo|sunday)\M'), (1, '\m(segunda|lunes|monday)\M'), (2, '\m(ter[cç]a|martes|tuesday)\M'),
                   (3, '\m(quarta|mi[eé]rcoles|wednesday)\M'), (4, '\m(quinta|jueves|thursday)\M'),
                   (5, '\m(sexta|viernes|friday)\M'), (6, '\m(s[aá]bado|saturday)\M')) d(n, de)
                  where lower(coalesce(p_texto, '')) ~ d.de) as dias) x
$f$;
revoke all on function app.ia_retorno_dia_confere(text, date, date) from public, anon, authenticated;

-- A hora em que sai: a que ele disse (entre 7h e 20h) ou a da casa, no dia combinado. Se ali
-- não pode (domingo, feriado, fora do horário), o próximo horário permitido.
create or replace function app.ia_retorno_quando(p_conversa uuid, p_prazo timestamptz, p_agora timestamptz)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $f$
declare
  c        public.conversations%rowtype;
  v_local  timestamp := p_prazo at time zone 'America/Fortaleza';
  v_padrao time := coalesce(nullif(app.ia_retorno_config() ->> 'hora', ''), '09:00')::time;
  v_hora   time;
  v_dia    date := v_local::date;
  v_em     timestamptz;
  v_abre   timestamptz;
begin
  select * into c from public.conversations where id = p_conversa;
  v_hora := case when v_local::time between time '07:00' and time '20:00' then v_local::time else v_padrao end;
  for i in 1..15 loop
    v_em := (v_dia + v_hora) at time zone 'America/Fortaleza';
    if v_em > p_agora then
      v_abre := app.ia_retorno_abre(c.id, v_em);
      if v_abre = v_em or (v_abre at time zone 'America/Fortaleza')::date = v_dia then
        return v_abre;
      end if;
    end if;
    v_dia := v_dia + 1;
    v_hora := v_padrao;
  end loop;
  return null;
end $f$;
revoke all on function app.ia_retorno_quando(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- `p_em` se dá para chamar nessa hora; senão, quando abre. Conversa que ainda vai estar
-- aberta segue a hora de puxar assunto; fechada, a janela dos modelos.
create or replace function app.ia_retorno_abre(p_conversa uuid, p_em timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $f$
  select case when (x.j ->> 'aberta')::boolean then p_em else (x.j ->> 'abre_em')::timestamptz end
    from (select case when coalesce(c.window_expires_at > p_em + interval '1 minute', false)
                      then app.janela_de_falar(p_em)
                      else app.janela_do_canal('whatsapp'::app.channel, p_em, app.ja_respondeu(c.organization_id)) end as j
            from public.conversations c where c.id = p_conversa) x
$f$;
revoke all on function app.ia_retorno_abre(uuid, timestamptz) from public, anon, authenticated;

-- Por que o retorno perdeu a razão de ser, ou nulo. `p_quando` nulo: ainda não há dia, só o
-- que vale desde o pedido (usado para marcar).
create or replace function app.ia_retorno_fim(p_conversa uuid, p_pedido_em timestamptz,
                                              p_marcado_em timestamptz default null, p_quando timestamptz default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $f$
declare
  c       public.conversations%rowtype;
  v_desde timestamptz;
  v_texto text;
begin
  select * into c from public.conversations where id = p_conversa;
  if not found then
    return 'conversa_inexistente';
  end if;
  if c.bloqueada_em is not null then
    return 'conversa_bloqueada';
  end if;
  if c.arquivada_em is not null and c.arquivada_por is not null and c.arquivada_em > p_pedido_em then
    return 'conversa_concluida';
  end if;
  select case when a.etiqueta = 'nao_contatar' then 'nao_contatar'
              when a.etiqueta = 'sem_interesse' or a.marcada = 'sem_interesse' then 'cliente_sem_interesse' end
    into v_texto
    from public.atitudes a where a.conversation_id = c.id;
  if v_texto is not null then
    return v_texto;
  end if;
  if exists (select 1 from public.deals d
              where d.organization_id = any (array(select app.ia_retomada_fichas(c.id)))
                and ((d.status = 'won'::app.deal_status and d.won_at >= p_pedido_em)
                     or (d.status = 'lost'::app.deal_status and d.lost_at >= p_pedido_em))) then
    return 'negocio_fechado';
  end if;
  if app.ia_retomada_tem_visita(c.id, p_pedido_em) then
    return 'visita_marcada';
  end if;
  -- O pedido SEM DIA não conta: `visita_pedidos_completar` abre um para quem só falou em
  -- visitar, minutos depois, e o dia é justamente o que ficou para conversar.
  if exists (select 1 from public.visita_pedidos v
              where v.conversation_id = c.id
                and ((v.situacao = 'pendente' and v.data is not null and v.criado_em > p_pedido_em)
                     or (v.situacao in ('aprovada', 'outro_dia')
                         and coalesce(v.decidido_em, v.criado_em) > p_pedido_em))) then
    return 'pediu_visita';
  end if;
  if exists (select 1 from public.esperas_resolvidas z
              where z.conversation_id = c.id and z.desfeita_em is null
                and z.resolvida_em > coalesce(p_marcado_em, p_pedido_em)) then
    return 'a_equipe_resolveu';
  end if;
  if p_quando is null then
    return null;
  end if;

  -- No dia combinado, alguém já começou a conversa. No mesmo dia do pedido ("me chama às
  -- 15h"), vale a última hora: o "ok, obrigado" de depois do pedido não conta.
  v_desde := case when (p_quando at time zone 'America/Fortaleza')::date = (p_marcado_em at time zone 'America/Fortaleza')::date
                  then greatest(p_marcado_em, p_quando - interval '1 hour')
                  else date_trunc('day', p_quando at time zone 'America/Fortaleza') at time zone 'America/Fortaleza' end;
  if exists (select 1 from public.messages m
              where m.conversation_id = c.id and m.direction = 'in'::app.msg_direction
                and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                and m.created_at >= v_desde) then
    return 'cliente_ja_escreveu';
  end if;
  if exists (select 1 from public.messages m
              where m.conversation_id = c.id and m.direction = 'out'::app.msg_direction
                and m.author_kind = 'human' and m.type <> 'reaction'::app.msg_type
                and m.status <> 'failed'::app.msg_status
                and m.created_at >= v_desde) then
    return 'a_equipe_ja_chamou';
  end if;
  return null;
end $f$;
comment on function app.ia_retorno_fim(uuid, timestamptz, timestamptz, timestamptz) is
  'Por que a IA não precisa mais chamar o cliente no dia combinado (Imova, 30/12/2026): conversa_bloqueada, conversa_concluida, nao_contatar, cliente_sem_interesse, negocio_fechado, visita_marcada, pediu_visita, a_equipe_resolveu, cliente_ja_escreveu, a_equipe_ja_chamou, ou nulo.';
revoke all on function app.ia_retorno_fim(uuid, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. Marcar: do compromisso que a leitura do cliente gravou
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_retornos_marcar(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  x        record;
  v_pedido record;
  v_texto  text;
  v_dia    date;
  v_hoje   date := (p_agora at time zone 'America/Fortaleza')::date;
  v_hora   time;
  v_prazo  timestamptz;
  v_quando timestamptz;
  v_n      integer := 0;
begin
  for x in
    select k.id, k.conversation_id, k.o_que, k.prazo, k.created_at, m.created_at as fala_em,
           c.organization_id, c.contact_id, c.peer_phone_e164
      from public.compromissos_da_conversa k
      join public.conversations c on c.id = k.conversation_id and c.channel = 'whatsapp'::app.channel
      join public.messages m on m.id = k.message_id
     where k.quem = 'equipe' and k.status = 'aberto'
       and k.prazo >= v_hoje::timestamp at time zone 'America/Fortaleza'
       and k.prazo < p_agora + make_interval(days => coalesce((app.ia_retorno_config() ->> 'ate_dias')::int, 120))
       and app.ia_retorno_e_so_conversar(k.o_que)
       and not exists (select 1 from public.ia_retornos n where n.compromisso_id = k.id)
     order by m.created_at, k.created_at
     limit 200
  loop
    v_dia  := (x.prazo at time zone 'America/Fortaleza')::date;
    -- O pedido: a última fala do cliente até ali, com o que ele escreveu logo antes.
    select m.id, m.created_at into v_pedido
      from public.messages m
     where m.conversation_id = x.conversation_id and m.direction = 'in'::app.msg_direction
       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
       and m.created_at <= x.fala_em and m.created_at > x.fala_em - interval '2 days'
     order by m.created_at desc, m.id desc limit 1;
    continue when not found;
    select string_agg(coalesce(nullif(btrim(m.body), ''), m.transcript), ' ' order by m.created_at) into v_texto
      from public.messages m
     where m.conversation_id = x.conversation_id and m.direction = 'in'::app.msg_direction
       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
       and m.created_at <= v_pedido.created_at and m.created_at > v_pedido.created_at - interval '15 minutes';

    -- A hora só vale se ele falou dela. Para hoje, precisa dela e de meia hora de folga.
    v_prazo := case when app.ia_retorno_fala_de_hora(v_texto) then x.prazo
                    else v_dia::timestamp at time zone 'America/Fortaleza' end;
    v_hora  := (v_prazo at time zone 'America/Fortaleza')::time;
    continue when v_dia = v_hoje
              and (v_hora not between time '07:00' and time '20:00' or v_prazo < p_agora + interval '30 minutes');

    -- Foi ELE quem falou do dia, e é esse o dia. Pedido de ligação fica com a equipe.
    continue when not app.ia_retorno_fala_de_dia(v_texto)
               or not app.ia_retorno_dia_confere(v_texto, (v_pedido.created_at at time zone 'America/Fortaleza')::date, v_dia)
               or lower(v_texto) ~ '\m(lig(a|ar|ue|uem|a[cç][aã]o)|telefon\w*)\M';

    -- O mesmo pedido, lido de novo; ou o dia que já está marcado, repetido.
    continue when exists (select 1 from public.ia_retornos n
                           where n.conversation_id = x.conversation_id
                             and (n.pedido_em >= v_pedido.created_at
                                  or (n.combinado_para = v_dia
                                      and (n.situacao = 'marcado' or n.pedido_em > v_pedido.created_at - interval '1 day'))));

    -- Foi a IA quem combinou, sem ficar de descobrir nada, e ninguém da equipe entrou.
    continue when not exists (select 1 from public.ia_respostas r
                               where r.conversation_id = x.conversation_id and r.message_id is not null
                                 and r.criada_em > v_pedido.created_at and r.criada_em <= x.created_at)
               or exists (select 1 from public.ia_respostas r
                           where r.conversation_id = x.conversation_id
                             and r.criada_em > v_pedido.created_at and r.criada_em <= x.created_at
                             and r.corpo ~* '\m(vou|irei|estou) (verific|conferi|consult|checa|levanta|pergunt|pesquis)')
               or exists (select 1 from public.messages m
                           where m.conversation_id = x.conversation_id and m.direction = 'out'::app.msg_direction
                             and m.author_kind = 'human' and m.type <> 'reaction'::app.msg_type
                             and m.status <> 'failed'::app.msg_status and m.created_at > v_pedido.created_at)
               or exists (select 1 from public.ia_decisoes d
                           where d.conversation_id = x.conversation_id and d.criado_em > v_pedido.created_at
                             and d.situacao in ('aberta', 'consultando'));

    continue when not app.ia_atende(x.conversation_id)
               or coalesce(app.diario_com_quem(x.conversation_id), '') not in ('cliente', 'teste')
               or app.wa_motivo_de_recusa(x.organization_id, x.contact_id, x.peer_phone_e164) is not null
               or app.ia_retorno_fim(x.conversation_id, v_pedido.created_at) is not null;

    v_quando := app.ia_retorno_quando(x.conversation_id, v_prazo, p_agora);
    continue when v_quando is null;

    -- Combinaram outro dia: vale o último.
    update public.ia_retornos
       set situacao = 'cancelado', motivo = 'combinaram_outro_dia', atualizado_em = p_agora
     where conversation_id = x.conversation_id and situacao = 'marcado';
    insert into public.ia_retornos
      (conversation_id, compromisso_id, pedido_message_id, pedido_em, assunto, combinado_para, quando, marcado_em, atualizado_em)
    values (x.conversation_id, x.id, v_pedido.id, v_pedido.created_at, x.o_que, v_dia, v_quando, p_agora, p_agora);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $f$;
comment on function app.ia_retornos_marcar(timestamptz) is
  'Transforma em tarefa futura da IA o compromisso "o cliente pediu para conversar em tal dia" (Imova, 30/12/2026). Só quando ele falou do dia, a IA combinou e nada depende da equipe; na dúvida não marca. Devolve quantos marcou.';
revoke all on function app.ia_retornos_marcar(timestamptz) from public, anon, authenticated;

-- O compromisso e a próxima ação do negócio andam com o retorno.
create or replace function app.ia_retornos_depois()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
begin
  if tg_op = 'UPDATE' and new.situacao is distinct from old.situacao then
    if new.situacao = 'enviado' then
      update public.compromissos_da_conversa
         set status = 'cumprido', cumprido_message_id = new.message_id, cumprido_em = new.enviado_em, updated_at = now()
       where id = new.compromisso_id and status = 'aberto';
    elsif new.situacao = 'cancelado' and new.vale then
      update public.compromissos_da_conversa set status = 'cancelado', updated_at = now()
       where id = new.compromisso_id and status = 'aberto';
    elsif new.situacao = 'nao_saiu' and old.situacao = 'enviado' then
      update public.compromissos_da_conversa
         set status = 'aberto', cumprido_message_id = null, cumprido_em = null, updated_at = now()
       where id = new.compromisso_id and status = 'cumprido' and cumprido_message_id is not distinct from old.message_id;
    end if;
  end if;
  update public.proximas_acoes_automaticas a
     set calculada_em = '-infinity'
    from public.deals d
    join public.conversations c on c.id = new.conversation_id and c.organization_id = d.organization_id
   where d.id = a.deal_id;
  return null;
end $f$;
revoke all on function app.ia_retornos_depois() from public, anon, authenticated;
create trigger ia_retornos_depois after insert or update of situacao, quando on public.ia_retornos
  for each row execute function app.ia_retornos_depois();
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. No dia: conferir e mandar
  -- -------------------------------------------------------------------
  execute $ddl$
-- A saudação da parte do dia: "Bom dia!", "Boa tarde!" ou "Boa noite!".
create or replace function app.ia_retorno_modelo(p_em timestamptz)
returns public.message_templates
language sql
stable
security definer
set search_path = ''
as $f$
  select t.* from public.message_templates t
   where t.channel = 'whatsapp'::app.channel
     and t.template_code = app.ia_retorno_config() ->>
           (case when extract(hour from p_em at time zone 'America/Fortaleza') < 12 then 'manha'
                 when extract(hour from p_em at time zone 'America/Fortaleza') < 18 then 'tarde' else 'noite' end)
$f$;
revoke all on function app.ia_retorno_modelo(timestamptz) from public, anon, authenticated;

create or replace function app.ia_retorno_mandar(p_id uuid, p_agora timestamptz default now())
returns text
language plpgsql
security definer
set search_path = ''
as $f$
declare
  n        public.ia_retornos%rowtype;
  c        public.conversations%rowtype;
  t        public.message_templates%rowtype;
  v_aberta boolean;
  v_motivo text;
  v_msg    uuid;
  v_nova   text;
begin
  select * into n from public.ia_retornos where id = p_id for update skip locked;
  if not found or n.situacao <> 'marcado' or n.quando > p_agora then
    return null;
  end if;

  v_motivo := app.ia_retorno_fim(n.conversation_id, n.pedido_em, n.marcado_em, n.quando);
  if v_motivo is not null then
    update public.ia_retornos set situacao = 'cancelado', motivo = v_motivo, atualizado_em = p_agora where id = n.id;
    return 'cancelado';
  end if;

  select * into c from public.conversations where id = n.conversation_id;
  select * into t from app.ia_retorno_modelo(p_agora);
  v_aberta := coalesce(c.window_expires_at > p_agora + interval '1 minute', false);
  if (p_agora at time zone 'America/Fortaleza')::date > (n.quando at time zone 'America/Fortaleza')::date then
    -- Um "Bom dia!" no dia errado não é o combinado: volta para a equipe.
    v_motivo := coalesce(n.motivo, 'passou_do_dia');
  elsif not app.ia_atende(c.id) then
    v_motivo := 'a_ia_nao_atende';
  elsif t.id is null then
    v_motivo := 'modelo_inexistente';
  elsif not v_aberta
        and not (t.is_active and coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false)) then
    v_motivo := 'modelo_nao_aprovado_na_meta';
  else
    v_motivo := app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164);
  end if;

  if v_motivo is null then
    begin
      -- As três saudações não têm variável: o corpo do modelo é a mensagem.
      insert into public.messages (conversation_id, direction, type, status, body, template_id, template_params, author_kind, origin)
      values (c.id, 'out'::app.msg_direction,
              case when v_aberta then 'text' else 'template' end::app.msg_type, 'queued'::app.msg_status,
              t.body, t.id, '{}'::jsonb, 'bot_fixed', 'crm')
      returning id into v_msg;
    exception when others then
      v_motivo := coalesce(substring(sqlerrm from '^Envio recusado: ([a-z0-9_]+) \('), left(sqlerrm, 250));
      -- O teto do dia ou a saúde do número: tenta de novo na próxima rodada, até o fim do dia.
      if app.envio_motivo_de_espera(v_motivo) then
        update public.ia_retornos set motivo = v_motivo, atualizado_em = p_agora
         where id = n.id and motivo is distinct from v_motivo;
        return 'esperando';
      end if;
    end;
  end if;

  v_nova := case when v_msg is null then 'nao_saiu' else 'enviado' end;
  update public.ia_retornos
     set situacao = v_nova, motivo = left(v_motivo, 300), message_id = v_msg,
         com_modelo = v_msg is not null and not v_aberta,
         enviado_em = case when v_msg is not null then p_agora end, atualizado_em = p_agora
   where id = n.id;
  return v_nova;
end $f$;
comment on function app.ia_retorno_mandar(uuid, timestamptz) is
  'A IA chama o cliente no dia combinado (Imova, 30/12/2026): confere se ainda faz sentido e põe a saudação na fila, pela mesma porteira de toda mensagem. Devolve enviado, cancelado, nao_saiu, esperando ou nulo.';
revoke all on function app.ia_retorno_mandar(uuid, timestamptz) from public, anon, authenticated;

create or replace function app.ia_retornos_rodar(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
  x         record;
  v_marcou  integer := 0;
  v_fim     text;
  v_deu     text;
  v_contas  jsonb := '{}'::jsonb;
begin
  if not coalesce((app.ia_retorno_config() ->> 'ligado')::boolean, false) then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('ia_retornos_rodar', 0)) then
    return jsonb_build_object('rodou', false, 'motivo', 'outra_rodada');
  end if;

  -- Marcar não pode segurar o que já é para sair.
  begin
    v_marcou := app.ia_retornos_marcar(p_agora);
  exception when others then
    raise warning 'ia_retornos_marcar: % (%)', sqlerrm, sqlstate;
  end;

  for x in select n.id, n.conversation_id, n.pedido_em, n.marcado_em, n.quando
             from public.ia_retornos n where n.situacao = 'marcado' order by n.quando limit 200
  loop
    begin
      if x.quando <= p_agora then
        v_deu := app.ia_retorno_mandar(x.id, p_agora);
      else
        -- O que já se sabe antes do dia: marcou visita, perdeu o interesse, fechou…
        v_fim := app.ia_retorno_fim(x.conversation_id, x.pedido_em, x.marcado_em);
        v_deu := null;
        if v_fim is not null then
          update public.ia_retornos set situacao = 'cancelado', motivo = v_fim, atualizado_em = p_agora
           where id = x.id and situacao = 'marcado';
          v_deu := 'cancelado';
        end if;
      end if;
      if v_deu is not null then
        v_contas := v_contas || jsonb_build_object(v_deu, coalesce((v_contas ->> v_deu)::int, 0) + 1);
      end if;
    exception when others then
      raise warning 'ia_retornos_rodar (%): % (%)', x.id, sqlerrm, sqlstate;
    end;
  end loop;

  -- Saiu da fila e a Meta recusou.
  update public.ia_retornos n
     set situacao = 'nao_saiu', motivo = 'nao_entregue', atualizado_em = p_agora
    from public.messages m
   where n.situacao = 'enviado' and n.enviado_em > p_agora - interval '2 days'
     and m.id = n.message_id and m.status = 'failed'::app.msg_status;

  -- Era para sair e não saiu: os admins sabem na hora, uma vez.
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select d.id, 'passagem', 'retorno_nao_saiu:' || n.id || ':' || d.id,
         left('Chame você · ' || app.nome_da_conversa(n.conversation_id)
              || ': o combinado era para hoje e a mensagem da IA não saiu. ' || n.assunto, 240),
         app.caminho_da_conversa(n.conversation_id), n.conversation_id
    from public.ia_retornos n
   cross join public.team_directory d
   where n.situacao = 'nao_saiu' and n.atualizado_em > p_agora - interval '1 hour'
     and d.is_active and d.role = 'admin'
  on conflict (chave) do nothing;

  return jsonb_build_object('rodou', true, 'marcados', v_marcou) || v_contas;
end $f$;
comment on function app.ia_retornos_rodar(timestamptz) is
  'A rodada de 5 minutos do retorno combinado (Imova, 30/12/2026): marca os novos, cancela os que perderam a razão, manda os da hora e avisa os admins do que não saiu.';
revoke all on function app.ia_retornos_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A tela: ver, mudar o dia, cancelar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_retorno_da_conversa(p_conversation_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $f$
  select jsonb_build_object(
           'id', n.id, 'quando', n.quando, 'assunto', n.assunto, 'marcado_em', n.marcado_em,
           'texto', (select t.body from app.ia_retorno_modelo(n.quando) t),
           'com_modelo', not coalesce(c.window_expires_at > n.quando + interval '1 minute', false),
           'pode_mudar', app.is_manager())
    from public.ia_retornos n
    join public.conversations c on c.id = n.conversation_id
   where n.conversation_id = p_conversation_id and n.situacao = 'marcado'
     and auth.uid() is not null and app.conversa_visivel(p_conversation_id)
$f$;
comment on function public.ia_retorno_da_conversa(uuid) is
  'O dia em que a IA vai chamar este cliente, como ele pediu, ou nulo (Imova, 30/12/2026). Para quem vê a conversa.';
revoke all on function public.ia_retorno_da_conversa(uuid) from public, anon;
grant execute on function public.ia_retorno_da_conversa(uuid) to authenticated;

create or replace function public.ia_retorno_mudar(p_id uuid, p_quando timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $f$
declare
  n      public.ia_retornos%rowtype;
  v_abre timestamptz;
begin
  select * into n from public.ia_retornos where id = p_id for update;
  if auth.uid() is null or not app.is_manager()
     or (n.id is not null and not app.conversa_visivel(n.conversation_id)) then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if n.id is null or n.situacao <> 'marcado' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_saiu');
  end if;
  if p_quando is null or p_quando < now() + interval '5 minutes'
     or p_quando > now() + make_interval(days => coalesce((app.ia_retorno_config() ->> 'ate_dias')::int, 120)) then
    return jsonb_build_object('ok', false, 'motivo', 'data_invalida');
  end if;
  v_abre := app.ia_retorno_abre(n.conversation_id, p_quando);
  if v_abre is distinct from p_quando then
    return jsonb_build_object('ok', false, 'motivo', 'fora_do_horario', 'abre_em', v_abre);
  end if;
  update public.ia_retornos
     set quando = p_quando, combinado_para = (p_quando at time zone 'America/Fortaleza')::date,
         motivo = null, mudado_por = auth.uid(), atualizado_em = now()
   where id = n.id;
  -- Na hora, e não na rodada de um minuto: a tela não pode dizer o contrário do clique.
  perform app.proxima_acao_gravar(d.id)
     from public.deals d
     join public.conversations c on c.id = n.conversation_id and c.organization_id = d.organization_id;
  return jsonb_build_object('ok', true, 'quando', p_quando);
end $f$;
comment on function public.ia_retorno_mudar(uuid, timestamptz) is
  'Alguém da equipe muda o dia ou a hora em que a IA chama o cliente (Imova, 30/12/2026). Fora do horário de envio não grava: devolve quando abre.';
revoke all on function public.ia_retorno_mudar(uuid, timestamptz) from public, anon;
grant execute on function public.ia_retorno_mudar(uuid, timestamptz) to authenticated;

create or replace function public.ia_retorno_cancelar(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $f$
declare
  n public.ia_retornos%rowtype;
begin
  select * into n from public.ia_retornos where id = p_id for update;
  if auth.uid() is null or not app.is_manager()
     or (n.id is not null and not app.conversa_visivel(n.conversation_id)) then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if n.id is null or n.situacao <> 'marcado' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_saiu');
  end if;
  update public.ia_retornos
     set situacao = 'cancelado', motivo = 'cancelado_pela_equipe', mudado_por = auth.uid(), atualizado_em = now()
   where id = n.id;
  -- Na hora, e não na rodada de um minuto: a tela não pode dizer o contrário do clique.
  perform app.proxima_acao_gravar(d.id)
     from public.deals d
     join public.conversations c on c.id = n.conversation_id and c.organization_id = d.organization_id;
  return jsonb_build_object('ok', true);
end $f$;
comment on function public.ia_retorno_cancelar(uuid) is
  'Alguém da equipe decide que a IA não chama mais o cliente no dia combinado (Imova, 30/12/2026): o retorno volta a ser da equipe.';
revoke all on function public.ia_retorno_cancelar(uuid) from public, anon;
grant execute on function public.ia_retorno_cancelar(uuid) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. As trocas, no texto da função que está no banco
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      -- A equipe não é cobrada pelo que a IA já ficou de fazer.
      ('app.retornos_da_ia(timestamptz, timestamptz, uuid)',
       E'          -- Concluída sem retorno (o rastro do gatilho',
       E'          -- 30/12/2026: a IA vai chamar (ou chamou) no dia que o cliente pediu.\n'
       || E'          (select n.marcado_em, ''combinado'', null::uuid\n'
       || E'             from public.ia_retornos n\n'
       || E'            where u.caminho in (''passou'', ''so_falou'')\n'
       || E'              and n.conversation_id = u.conversation_id and n.vale\n'
       || E'              and n.pedido_em < u.em and n.marcado_em > u.em and n.marcado_em <= p_agora\n'
       || E'            order by n.marcado_em limit 1)\n'
       || E'          union all\n'
       || E'          -- Concluída sem retorno (o rastro do gatilho'),

      -- Nem o cliente conta como "esperando a gente" pelo que pediu para depois...
      ('app.esperas_de_resposta(timestamptz)',
       E'        select max(z.resolvida_em) as em from public.esperas_resolvidas z\n'
       || E'         where z.conversation_id = c.id and z.desfeita_em is null and z.resolvida_em <= p_agora\n',
       E'        select greatest(\n'
       || E'          (select max(z.resolvida_em) from public.esperas_resolvidas z\n'
       || E'            where z.conversation_id = c.id and z.desfeita_em is null and z.resolvida_em <= p_agora),\n'
       || E'          -- 30/12/2026: até o pedido, quem responde é a IA, no dia que ele escolheu.\n'
       || E'          (select max(n.pedido_em) from public.ia_retornos n\n'
       || E'            where n.conversation_id = c.id and n.vale and n.marcado_em <= p_agora)) as em\n'),
      -- ... e o "ok, obrigado" de depois não reabre a cobrança: a promessa já tem quem cumpra,
      -- a não ser que a equipe tenha ficado de descobrir outra coisa.
      ('app.corretor_prometeu_voltar(uuid, uuid)',
       E'  select coalesce(\n    -- A última frase nossa é uma promessa de voltar.\n',
       E'  -- 30/12/2026: a promessa de falar no dia que ele pediu é da IA (`ia_retornos`).\n'
       || E'  select not exists (\n'
       || E'    select 1 from public.ia_retornos n, o\n'
       || E'     where n.conversation_id = p_conversation_id and n.vale\n'
       || E'       and n.pedido_em < o.created_at and n.marcado_em > o.created_at\n'
       || E'       and not exists (select 1 from public.compromissos_da_conversa k\n'
       || E'                        where k.conversation_id = p_conversation_id and k.quem = ''equipe''\n'
       || E'                          and k.status = ''aberto'' and k.created_at > o.created_at\n'
       || E'                          and not app.ia_retorno_e_so_conversar(k.o_que))\n'
       || E'  ) and coalesce(\n    -- A última frase nossa é uma promessa de voltar.\n'),
      -- O resumo da manhã e a lista antiga do Meu dia.
      ('app.conversas_esperando_gente(uuid)',
       E'                            and z.resolvida_em >= c.last_inbound_at)\n',
       E'                            and z.resolvida_em >= c.last_inbound_at)\n'
       || E'         -- 30/12/2026: nem quem pediu para conversar em outro dia, se não escreveu mais nada.\n'
       || E'         and not exists (select 1 from public.ia_retornos n\n'
       || E'                          where n.conversation_id = c.id and n.vale\n'
       || E'                            and not exists (select 1 from public.messages m\n'
       || E'                                             where m.conversation_id = c.id\n'
       || E'                                               and m.direction = ''in''::app.msg_direction\n'
       || E'                                               and m.type not in (''reaction''::app.msg_type, ''system''::app.msg_type)\n'
       || E'                                               and m.created_at > n.pedido_em\n'
       || E'                                               and not app.mensagem_encerra(m.id)))\n'),

      -- Ninguém chama antes do dia, nem insiste logo depois.
      ('app.ia_retomada_impedimento(uuid, timestamptz)',
       E'  -- Nem quem pediu visita e espera',
       E'  -- 30/12/2026: nem quem pediu para conversar em outro dia (`ia_retornos`).\n'
       || E'  if exists (select 1 from public.ia_retornos n\n'
       || E'              where n.conversation_id = c.id\n'
       || E'                and (n.situacao = ''marcado''\n'
       || E'                     or (n.situacao = ''enviado'' and n.enviado_em >= c.last_inbound_at))) then\n'
       || E'    return ''retorno_combinado'';\n'
       || E'  end if;\n'
       || E'  -- Nem quem pediu visita e espera'),

      -- Quem tem dia marcado para conversar não é conversa encerrada.
      ('app.corretor_trava(uuid, uuid)',
       E'and t.created_by is not null) then ''tarefa_da_equipe''\n',
       E'and t.created_by is not null) then ''tarefa_da_equipe''\n'
       || E'    when exists (select 1 from public.ia_retornos n\n'
       || E'                  where n.conversation_id = p_conversation_id and n.situacao = ''marcado'') then ''retorno_combinado''\n'),

      -- A próxima ação do negócio diz o dia certo.
      ('app.proxima_acao_da_ia(uuid, timestamptz)',
       E'  )\n  select x.texto, x.em, x.motivo\n    from (select * from leitura union all select * from resumo) x\n',
       E'  ), combinado as (\n'
       || E'    -- 30/12/2026: o dia que o cliente pediu vale mais que as duas leituras.\n'
       || E'    select case when n.situacao = ''marcado''\n'
       || E'                then ''A IA vai chamar em '' || to_char(n.quando at time zone ''America/Fortaleza'', ''DD/MM, "às" HH24"h"MI'') || ''. Combinado: '' || n.assunto\n'
       || E'                else ''Chamar de novo se não responder à IA, que chamou em '' || to_char(n.enviado_em at time zone ''America/Fortaleza'', ''DD/MM, "às" HH24"h"MI'') || ''. '' || n.assunto end as texto,\n'
       || E'           case when n.situacao = ''marcado'' then n.quando else n.enviado_em + interval ''1 day'' end as em,\n'
       || E'           case when n.situacao = ''marcado'' then ''O cliente pediu para conversar nesse dia''\n'
       || E'                else ''A IA chamou no dia combinado e ele ainda não respondeu'' end as motivo,\n'
       || E'           ''infinity''::timestamptz as quando\n'
       || E'      from public.ia_retornos n\n'
       || E'      join public.conversations c on c.id = n.conversation_id\n'
       || E'      join d on d.organization_id = c.organization_id\n'
       || E'     where n.situacao = ''marcado''\n'
       || E'        or (n.situacao = ''enviado'' and coalesce(c.last_inbound_at, ''-infinity'') < n.enviado_em\n'
       || E'            and not exists (select 1 from public.messages m\n'
       || E'                             where m.conversation_id = c.id and m.author_kind = ''human''\n'
       || E'                               and m.direction = ''out''::app.msg_direction and m.created_at > n.enviado_em))\n'
       || E'     order by n.situacao = ''marcado'' desc, n.quando desc\n'
       || E'     limit 1\n'
       || E'  )\n'
       || E'  select x.texto, x.em, x.motivo\n'
       || E'    from (select * from leitura union all select * from resumo union all select * from combinado) x\n'),

      -- A IA lê o "Bom dia!" sabendo qual era o combinado.
      ('public.ia_entrada_do_atendente(uuid)',
       E'               when m.author_kind = ''bot_ai'' then coalesce(app.sem_assinatura(m.body), m.body)\n',
       E'               -- A chamada no dia que o cliente pediu (30/12/2026).\n'
       || E'               when m.author_kind = ''bot_fixed'' and exists (select 1 from public.ia_retornos n where n.message_id = m.id) then\n'
       || E'                 ''[você chamou o cliente no dia que ele pediu. O combinado: '' || (select n.assunto from public.ia_retornos n where n.message_id = m.id) || ''] '' || m.body\n'
       || E'               when m.author_kind = ''bot_ai'' then coalesce(app.sem_assinatura(m.body), m.body)\n')
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('ia_retornos_rodar', '*/5 * * * *', $cron$select app.ia_retornos_rodar()$cron$);
  end if;
end
$imova$;

notify pgrst, 'reload schema';
