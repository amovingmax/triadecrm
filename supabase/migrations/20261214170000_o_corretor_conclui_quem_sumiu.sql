-- =====================================================================
-- O Corretor conclui a conversa de quem parou de responder (Imova, 14/12/2026)
-- =====================================================================
-- Pedido do dono (14/12): "Percebi que a IA ainda não finaliza as conversas de
-- verdade sozinha. Isso deve ser implementado."
--
-- POR QUE NÃO CONCLUÍA: as regras de 07/12 e 10/12 só pegam dois finais raros:
--   * so_encerrou: o cliente só se despediu e a IA ficou calada;
--   * sem_interesse: o Funil leu "sem interesse" e a última palavra é nossa.
-- Em 7 dias elas concluíram 4 conversas. O final mais comum ficou de fora: a
-- última palavra é NOSSA (a resposta, as fotos, a retomada) e o cliente some.
-- Em 14/12 havia 33 conversas de clientes abertas assim, paradas de 2 a 47 dias.
--
-- O QUE MUDA (caso `sumiu`): `app.corretor_concluir()` julga, uma vez cada, a
-- última mensagem da conversa (sem reação nem aviso do sistema) quando ela tem
-- 48 horas (`corretor.conclui.sumiu_horas`) e:
--   * é NOSSA (da IA ou da equipe), ou
--   * é do cliente, mas só uma despedida curta ("ok", "obg", "tá", "valeu", 👍).
-- E a retomada não está para sair (`ia_retomada_plano` aguardando ou na fila):
-- quem ainda vai ser chamado de novo não é concluído antes da chamada.
--
-- Travas: as MESMAS de antes (`app.corretor_trava`: escreveram depois, pergunta
-- aberta aos admins, pedido de visita, visita/reunião marcada, cliente quente,
-- tarefa aberta da equipe, não é cliente nem teste, bloqueada) e uma nova:
--   * prometemos_voltar: a nossa última mensagem é uma promessa ("vou
--     verificar e te retorno", "lhe dou um retorno"), ou o Funil anotou uma
--     promessa da equipe nela ou depois dela, ou ela é a fala da IA ao passar
--     o cliente para a equipe. Quem espera uma resposta nossa não é concluído.
--     (`app.esperas_de_resposta` não serve aqui: ela não conta a resposta dada
--     pelo celular, origin echo.)
--
-- A conclusão é a mesma do botão (tarefas, Meu dia, volta quando o cliente
-- escreve, Reabrir). No diário do Corretor o motivo é `cliente_sumiu`.
--
-- Vale também para as conversas antigas: na primeira rodada as paradas há mais
-- de 48 h sem trava são concluídas de uma vez (ensaio de 14/12 no CHANGELOG).
--
-- A IA não muda. Custo de IA: zero. Na KOMUNE não faz nada.
--
-- COMO DESLIGAR SÓ ESTE CASO (os outros continuam):
--   update public.app_settings set value = jsonb_set(value, '{sumiu_ligado}', 'false')
--    where key = 'corretor.conclui';
-- COMO DESFAZER: reaplicar `app.corretor_concluir` da 20261210200000; depois
--   delete from public.corretor_conclusoes where caso = 'sumiu';
--   voltar a restrição corretor_conclusoes_caso e o índice da 20261210200000;
--   drop function app.corretor_prometeu_voltar(uuid, uuid);
--   drop function app.corretor_despedida(text);
-- (Reabrir as conversas concluídas: pela tela, em Concluídas.)
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O Corretor conclui a conversa só na Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A tabela aceita o caso novo
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.corretor_conclusoes drop constraint if exists corretor_conclusoes_caso;
alter table public.corretor_conclusoes add constraint corretor_conclusoes_caso check (
  (caso = 'so_encerrou' and ia_resposta_id is not null and mensagem_id is null)
  or (caso in ('sem_interesse', 'sumiu') and mensagem_id is not null and ia_resposta_id is null));
-- A mesma mensagem pode ser julgada uma vez em cada caso (segurada como "sem
-- interesse" e, dois dias depois, julgada de novo como "sumiu").
drop index if exists public.corretor_conclusoes_mensagem_uma_vez;
create unique index if not exists corretor_conclusoes_mensagem_uma_vez
  on public.corretor_conclusoes (caso, mensagem_id) where mensagem_id is not null;
comment on table public.corretor_conclusoes is
  'Cada fim de conversa julgado uma vez: o silêncio do Corretor quando o cliente só encerrou (caso so_encerrou, 07/12/2026), a nossa última mensagem a quem o Funil leu como sem interesse (caso sem_interesse, 10/12/2026) ou a última mensagem de quem parou de responder há 48 h (caso sumiu, 14/12/2026). Concluiu a conversa, ou segurou e por quê (trava). Gravada só por app.corretor_concluir.';
comment on column public.corretor_conclusoes.silencio_em is
  'A hora do silêncio do Corretor (so_encerrou) ou da última mensagem julgada (sem_interesse, sumiu).';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. Ligado, com 48 horas
  -- -------------------------------------------------------------------
  update public.app_settings
     set value = value || jsonb_build_object('sumiu_ligado', true, 'sumiu_horas', 48)
   where key = 'corretor.conclui'
     and not (value ? 'sumiu_ligado');

  -- -------------------------------------------------------------------
  -- 3. A despedida curta do cliente
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.corretor_despedida(p_texto text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- Sem pontuação nem emoji, sobra só a despedida (ou nada: só um 👍 ou 🙏).
  select length(coalesce(p_texto, '')) <= 40
     and btrim(regexp_replace(regexp_replace(lower(coalesce(p_texto, '')), '[^a-záàâãéêíóôõúç ]', ' ', 'g'),
                              '\s+', ' ', 'g'))
         ~ '^((ok+|okay|blz|beleza|t[aá]|ta bom|t[aá] bom|tranquilo|certo|show|perfeito|combinado|entendi|entendido|ah|de nada|valeu|vlw|obg|obgd|obrigad[oa]|muito obrigad[oa]|grat[oa]|agrade[cç]o)( |$))*$'
$$;
comment on function app.corretor_despedida(text) is
  'A mensagem do cliente é só uma despedida curta ("ok", "obg", "tá bom", "valeu", 👍), sem pergunta nem pedido. Usada pelo caso sumiu do Corretor (14/12/2026).';
revoke all on function app.corretor_despedida(text) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A trava nova: prometemos voltar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.corretor_prometeu_voltar(p_conversation_id uuid, p_ultima uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    -- A nossa última mensagem (da IA ou da equipe), até a mensagem julgada.
    select m.id, m.body, m.created_at
      from public.messages m, public.messages u
     where u.id = p_ultima
       and m.conversation_id = p_conversation_id
       and m.direction = 'out'::app.msg_direction
       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
       and m.created_at <= u.created_at
     order by m.created_at desc, m.id desc
     limit 1
  )
  select coalesce(
    -- A última frase nossa é uma promessa de voltar.
    (select o.body ~* '(te|lhe|já te|ja te|vou te|eu te) (dou (um )?)?retorn|vou (verificar|conferir|confirmar|checar|consultar|ver |perguntar|levantar)|ainda estou verificando|assim que (eu )?(tiver|souber|confirmar|receber)|confirmo com (você|voce|vc)|aguarde (que|um)'
       from o)
    -- A IA passou o cliente para a equipe ("já vou te passar para um corretor").
    or exists (select 1 from public.ia_respostas p, o
                where p.message_id = o.id and p.acao = 'passou_para_pessoa')
    -- O Funil anotou uma promessa da equipe nessa mensagem ou depois dela.
    or exists (select 1
                 from public.compromissos_da_conversa k
                 left join public.messages km on km.id = k.message_id, o
                where k.conversation_id = p_conversation_id
                  and k.quem = 'equipe'
                  and k.status = 'aberto'
                  and (k.created_at > o.created_at or km.created_at >= o.created_at)),
    false)
$$;
comment on function app.corretor_prometeu_voltar(uuid, uuid) is
  'A nossa última mensagem (até p_ultima) promete voltar ao cliente, é a fala da IA ao passar para a equipe, ou o Funil anotou uma promessa da equipe nela ou depois dela. Trava prometemos_voltar do caso sumiu do Corretor (14/12/2026).';
revoke all on function app.corretor_prometeu_voltar(uuid, uuid) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. A rodada, com os três casos
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.corretor_concluir(p_limite int default 20)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg      jsonb := coalesce((select s.value from public.app_settings s where s.key = 'corretor.conclui'),
                               '{}'::jsonb);
  v_espera   interval := make_interval(mins => greatest(coalesce((v_cfg ->> 'espera_min')::int, 60), 10));
  v_desde    timestamptz := coalesce((v_cfg ->> 'desde')::timestamptz, 'infinity'::timestamptz);
  v_desde_si timestamptz := coalesce((v_cfg ->> 'sem_interesse_desde')::timestamptz, 'infinity'::timestamptz);
  v_sumiu    boolean := coalesce((v_cfg ->> 'sumiu_ligado')::boolean, false);
  v_sumiu_h  interval := make_interval(hours => greatest(coalesce((v_cfg ->> 'sumiu_horas')::int, 48), 24));
  v_limite   int := greatest(coalesce(p_limite, 20), 1);
  x          record;
  v_trava    text;
  v_fechadas int;
  v_n        int := 0;
begin
  if not coalesce((v_cfg ->> 'ligado')::boolean, false) or not app.concluir_ligado() then
    return 0;
  end if;

  -- 1) O silêncio do Corretor: o cliente só encerrou (07/12/2026).
  for x in
    select r.id, r.conversation_id, r.em_resposta_a, r.criada_em
      from public.ia_respostas r
     where r.acao = 'nao_respondeu'
       and r.em_resposta_a is not null
       and r.criada_em >= v_desde
       and r.criada_em <= clock_timestamp() - v_espera
       and not exists (select 1 from public.corretor_conclusoes k where k.ia_resposta_id = r.id)
     order by r.criada_em
     limit v_limite
  loop
    v_fechadas := 0;
    -- A mensagem nova do cliente atualiza esta mesma linha da conversa. Com ela
    -- presa, uma mensagem chegando agora espera esta conclusão terminar (e a traz
    -- de volta), ou termina antes e a trava abaixo a vê.
    perform 1 from public.conversations c where c.id = x.conversation_id for update;
    v_trava := app.corretor_trava(x.conversation_id, x.em_resposta_a);

    if v_trava is null then
      update public.conversations
         set arquivada_em = now(), arquivada_por = null, updated_at = now()
       where id = x.conversation_id and arquivada_em is null;
      v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
      insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                         conversation_id, motivo, origem, chave)
      values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
              x.conversation_id, 'cliente_so_encerrou', 'banco', 'concluir_conversa:' || x.id);
    end if;

    insert into public.corretor_conclusoes (caso, ia_resposta_id, conversation_id, silencio_em, resultado,
                                            trava, tarefas_fechadas)
    values ('so_encerrou', x.id, x.conversation_id, x.criada_em,
            case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
    v_n := v_n + 1;
  end loop;

  -- 2) O cliente sem interesse, com a última palavra nossa (10/12/2026).
  for x in
    select f.conversation_id, u.id as mensagem_id, u.created_at
      from public.funil_clientes f
      join public.conversations c on c.id = f.conversation_id and c.arquivada_em is null
      cross join lateral (
        select m.id, m.direction, m.created_at
          from public.messages m
         where m.conversation_id = f.conversation_id
           and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
         order by m.created_at desc, m.id desc
         limit 1) u
     where f.temperatura = 'frio'
       and 'sem_interesse' = any (f.motivos)
       and u.direction = 'out'::app.msg_direction
       and u.created_at >= v_desde_si
       and u.created_at <= clock_timestamp() - v_espera
       -- O Funil leu a conversa depois da última mensagem do cliente.
       and f.atualizada_em >= (select max(m.created_at) from public.messages m
                                where m.conversation_id = f.conversation_id
                                  and m.direction = 'in'::app.msg_direction
                                  and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type))
       and not exists (select 1 from public.corretor_conclusoes k
                        where k.caso = 'sem_interesse' and k.mensagem_id = u.id)
     order by u.created_at
     limit v_limite
  loop
    v_fechadas := 0;
    perform 1 from public.conversations c where c.id = x.conversation_id for update;
    -- A referência é a nossa última mensagem: se alguém escreveu depois, segura.
    v_trava := app.corretor_trava(x.conversation_id, x.mensagem_id);

    if v_trava is null then
      update public.conversations
         set arquivada_em = now(), arquivada_por = null, updated_at = now()
       where id = x.conversation_id and arquivada_em is null;
      v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
      insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                         conversation_id, motivo, origem, chave)
      values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
              x.conversation_id, 'cliente_sem_interesse', 'banco',
              'concluir_conversa:msg:' || x.mensagem_id);
    end if;

    insert into public.corretor_conclusoes (caso, mensagem_id, conversation_id, silencio_em, resultado,
                                            trava, tarefas_fechadas)
    values ('sem_interesse', x.mensagem_id, x.conversation_id, x.created_at,
            case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
    v_n := v_n + 1;
  end loop;

  -- 3) Quem parou de responder: a última mensagem tem 48 h e é nossa, ou é só
  --    uma despedida do cliente (14/12/2026).
  if v_sumiu then
    for x in
      select c.id as conversation_id, u.id as mensagem_id, u.created_at, u.direction
        from public.conversations c
        cross join lateral (
          select m.id, m.direction, m.body, m.created_at
            from public.messages m
           where m.conversation_id = c.id
             and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
           order by m.created_at desc, m.id desc
           limit 1) u
       where c.arquivada_em is null
         and c.channel = 'whatsapp'::app.channel
         and u.created_at <= clock_timestamp() - v_sumiu_h
         and (u.direction = 'out'::app.msg_direction or app.corretor_despedida(u.body))
         and not exists (select 1 from public.corretor_conclusoes k
                          where k.caso = 'sumiu' and k.mensagem_id = u.id)
         -- Quem ainda vai ser chamado de novo pela retomada espera a chamada.
         and coalesce(app.ia_retomada_plano(c.id, now()) ->> 'situacao', '') not in ('aguardando', 'na_fila')
       order by u.created_at
       limit v_limite
    loop
      v_fechadas := 0;
      perform 1 from public.conversations c where c.id = x.conversation_id for update;
      v_trava := app.corretor_trava(x.conversation_id, x.mensagem_id);
      if v_trava is null and app.corretor_prometeu_voltar(x.conversation_id, x.mensagem_id) then
        v_trava := 'prometemos_voltar';
      end if;

      if v_trava is null then
        update public.conversations
           set arquivada_em = now(), arquivada_por = null, updated_at = now()
         where id = x.conversation_id and arquivada_em is null;
        v_fechadas := app.concluir_fecha_tarefas(x.conversation_id);
        insert into public.agentes_diario (agente, tarefa, situacao, comecou_em, terminou_em,
                                           conversation_id, motivo, origem, chave)
        values ('corretor', 'concluir_conversa', 'feito', clock_timestamp(), clock_timestamp(),
                x.conversation_id, 'cliente_sumiu', 'banco',
                'concluir_conversa:sumiu:' || x.mensagem_id);
      end if;

      insert into public.corretor_conclusoes (caso, mensagem_id, conversation_id, silencio_em, resultado,
                                              trava, tarefas_fechadas)
      values ('sumiu', x.mensagem_id, x.conversation_id, x.created_at,
              case when v_trava is null then 'concluiu' else 'segurou' end, v_trava, v_fechadas);
      v_n := v_n + 1;
    end loop;
  end if;
  return v_n;
end $$;
comment on function app.corretor_concluir(int) is
  'O Corretor conclui a conversa (Imova): (1) cada silêncio dele quando o cliente só encerrou (07/12/2026), (2) a nossa última mensagem a quem o Funil leu como sem interesse (10/12/2026) e (3) a última mensagem de quem parou de responder há 48 h, nossa ou só uma despedida do cliente, sem retomada por sair (14/12/2026). Cada um julgado uma vez; se app.corretor_trava (e, no caso 3, app.corretor_prometeu_voltar) não acha nada pendente, conclui como o botão (arquivada_por nulo = o Corretor), fecha as tarefas como o botão e anota no diário da aba Agentes. Devolve quantos julgou. pg_cron a cada 5 minutos.';
revoke all on function app.corretor_concluir(int) from public, anon, authenticated;
  $ddl$;
end
$imova$;
