-- =====================================================================
-- A visita conta, e quem fala em visitar não se perde (Imova, 22/12/2026)
-- =====================================================================
-- A varredura de 22/12 mediu, de 22/11 a 22/12: 61 leads novos, nenhuma visita
-- nos relatórios. Dois defeitos por trás do número:
--   * a visita que o admin aprova é gravada como TAREFA (`tasks`, tipo visita),
--     e os relatórios só leem `reunioes`: a única visita de cliente do período
--     (09/12) não aparecia em lugar nenhum;
--   * quem fala em visitar sem dizer o dia ("vou ver essa semana um horário para
--     visitar os terrenos", 21/12) não deixa rastro: não vira pedido, não vira
--     tarefa, e a conversa foi concluída sozinha uma hora depois.
--
-- ESTA MIGRAÇÃO SÓ CRIA AS PEÇAS COMUNS; quem as usa vem nas seguintes:
--   * `public.visita_resultados`: como foi a visita (gostou, não gostou, não foi,
--     remarcou), uma linha por visita. Hoje isso não fica ligado à visita: o que
--     existe é um registro de contato solto, com a lista de captação. Só função
--     do banco grava.
--   * `app.visitas_todas`: uma linha por visita, venha de `reunioes` ou de
--     `tasks`, com os nomes de coluna de `reunioes`. A visita que tem as duas
--     (a reunião com a tarefa-eco) aparece uma vez, pela reunião.
--   * `app.fala_de_visita(texto)`: o texto do cliente fala em ir ver o imóvel?
--     Regra fixa, sem IA e sem custo.
--   * `app.cliente_falou_em_visita(conversa, dias)`: a última vez que ELE falou
--     nisso no período, com a frase.
--
-- Não toca no WhatsApp, não envia nada e não chama IA. São só peças; quem muda
-- comportamento é cada migração que usa, só na Imova. A visão também é só da Imova:
-- o banco da KOMUNE não tem `visita_pedidos`.
--
-- COMO DESFAZER:
--   drop function app.cliente_falou_em_visita(uuid, int);
--   drop function app.fala_de_visita(text);
--   drop view app.visitas_todas;
--   drop table public.visita_resultados;
-- =====================================================================

create table if not exists public.visita_resultados (
  task_id         uuid primary key references public.tasks (id) on delete cascade,
  organization_id uuid references public.organizations (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  resultado       text not null check (resultado in ('gostou', 'nao_gostou', 'nao_foi', 'remarcou')),
  observacao      text check (observacao is null or char_length(observacao) <= 500),
  -- A tarefa do próximo passo que este resultado abriu (corrigir o resultado a troca).
  proxima_task_id uuid references public.tasks (id) on delete set null,
  registrado_por  uuid references public.profiles (id) on delete set null,
  registrado_em   timestamptz not null default now()
);
comment on table public.visita_resultados is
  'Como foi a visita do cliente ao imóvel, uma linha por tarefa de visita. Gravada só por função do banco (22/12/2026).';
create index if not exists visita_resultados_org on public.visita_resultados (organization_id);
create index if not exists visita_resultados_conversa on public.visita_resultados (conversation_id);
create index if not exists visita_resultados_quem on public.visita_resultados (registrado_por);
create index if not exists visita_resultados_proxima on public.visita_resultados (proxima_task_id);
alter table public.visita_resultados enable row level security;
drop policy if exists visita_resultados_select on public.visita_resultados;
create policy visita_resultados_select on public.visita_resultados for select to authenticated
  using ((select app.org_is_visible(organization_id)));
revoke all on public.visita_resultados from public, anon, authenticated;
grant select on public.visita_resultados to authenticated;
grant select on public.visita_resultados to service_role;

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'KOMUNE: a visão das visitas é só da Imova';
    return;
  end if;
  create index if not exists visita_pedidos_tarefa on public.visita_pedidos (task_id) where task_id is not null;
  create index if not exists tasks_visita_ficha on public.tasks (organization_id) where kind = 'visit'::app.task_kind;

  execute $ddl$
    create or replace view app.visitas_todas as
    select r.id, r.organization_id, r.deal_id, r.conversation_id, r.dono_id, r.titulo, r.formato,
           r.local, r.inicio, r.fim, r.estado, r.marcada_por, r.marcada_por_id, r.confirmada_em,
           r.task_id, r.criada_em, r.atualizada_em, r.observacao,
           r.contact_id, r.link, r.confirmada_por, r.remarcada_de
      from public.reunioes r
    union all
    select t.id, t.organization_id, t.deal_id,
           coalesce(p.conversation_id, cv.id),
           t.assignee_id, t.title, 'presencial'::text, null::text,
           t.due_at, t.due_at + interval '1 hour',
           case
             when vr.resultado = 'nao_foi' then 'nao_compareceu'
             -- Remarcou: o dia novo é outra visita; esta não conta.
             when vr.resultado = 'remarcou' then 'cancelada'
             when vr.resultado is not null then 'realizada'
             when t.status = 'cancelled'::app.task_status then 'cancelada'
             -- A tarefa que fechou junto com a conversa não prova que a visita aconteceu
             -- (a mesma regra de `app.funil_etapa_calcular`).
             when t.status = 'done'::app.task_status and t.concluida_com_conversa is null then 'realizada'
             -- O outro dia que a equipe propôs e o cliente ainda não confirmou.
             -- Passou o dia sem resposta: não houve visita combinada.
             when p.situacao = 'outro_dia' and p.resposta_do_cliente is null
               then case when t.due_at < now() then 'cancelada' else 'a_confirmar' end
             when p.resposta_do_cliente = 'confirmou' then 'confirmada'
             else 'marcada'
           end,
           -- O pedido que a IA levou ao admin é visita que a IA trouxe.
           case when p.id is not null then 'robo' else 'pessoa' end,
           coalesce(p.decidido_por, t.created_by),
           p.respondido_em, t.id, t.created_at, t.updated_at, vr.observacao,
           t.contact_id, null::text, p.respondido_por, null::uuid
      from public.tasks t
      left join lateral (
        select v.id, v.conversation_id, v.situacao, v.resposta_do_cliente, v.decidido_por, v.respondido_em,
               v.respondido_por
          from public.visita_pedidos v
         where v.task_id = t.id
         order by v.criado_em desc
         limit 1) p on true
      left join lateral (
        select c.id
          from public.conversations c
         where p.id is null
           and t.organization_id is not null
           and c.organization_id = t.organization_id
         order by c.last_message_at desc nulls last
         limit 1) cv on true
      left join public.visita_resultados vr on vr.task_id = t.id
     where t.kind = 'visit'::app.task_kind
       and t.due_at is not null
       -- A visita ao proprietário é captação, não visita de comprador.
       and not exists (select 1 from public.organizations o
                        where o.id = t.organization_id and o.kind = 'fornecedor'::app.org_kind)
       and not exists (select 1 from public.reunioes r where r.task_id = t.id)
  $ddl$;
  execute $ddl$ comment on view app.visitas_todas is
      'Toda visita, uma linha cada, com as colunas de public.reunioes: as reuniões e as tarefas do tipo visita que não têm reunião (a visita que o admin aprova mora em tasks). É daqui que relatório conta visita (22/12/2026).' $ddl$;
  revoke all on app.visitas_todas from public, anon, authenticated;
end $imova$;

create or replace function app.fala_de_visita(p_texto text)
returns boolean
language sql
stable
set search_path = ''
as $$
  -- Oração por oração: "hoje não consigo ir, posso visitar amanhã?" recusa hoje e pede
  -- amanhã. Uma que peça, sem recusar, basta.
  with t as (
    select regexp_replace(
             regexp_replace(lower(extensions.unaccent(coalesce(p_texto, ''))), '[ \t]+', ' ', 'g'),
             '\m(mas|porem|so que|entao)\M', ', ', 'g') as x
  ), o as (
    select btrim(r.partes[1]) as x, r.partes[2] ~ '\?' as pergunta
      from t cross join lateral regexp_matches(t.x, '([^.,;:!?\n]+)([.,;:!?\n]*)', 'g') r(partes)
  )
  select exists (
    select 1 from o
     where
    -- fala em ir ver...
    o.x ~ ('\m(visitar|visita|visitas)\M'
      || '|\mconhecer (o|os|a|as|esse|esses|essa|essas|este|estes|esta|estas) (terreno|terrenos|lote|lotes|local|imovel|lugar|area|casa|apartamento|apto|loja|sala)'
      || '|\mconhecer (de perto|pessoalmente|ai\M|la\M)'
      || '|\mver (de perto|pessoalmente|ao vivo)'
      || '|\mver (o|os|a|as|esse|esses|essa|essas|este|esta) (terreno|terrenos|lote|lotes|imovel|local|area|casa|apartamento|apto|loja|sala) ((no|na|nesse|nessa|neste|nesta) )?(pessoalmente|de perto|ai\M|la\M|amanha|hoje|segunda|terca|quarta|quinta|sexta|sabado|domingo|essa semana|esta semana|semana que vem|fim de semana)'
      -- "ir ver" é ir até lá; "ir ver o vídeo", não.
      || '|\m(ir|passar|pulo) (ai |la )?(pra |para )?(ver|olhar)\M(?! (o|a|os|as) (video|videos|foto|fotos|site|anuncio|mapa|planta|documentacao))'
      || '|\m(vou|posso|podemos|poderia|consigo|queria|quero|gostaria de|pretendo|da pra|da para|daria pra|daria para) (ir|passar) (ai|la|no (terreno|local|lote|imovel)|ao (terreno|local|lote))\M'
      || '|\m(posso|podemos|poderia|consigo|queria|quero|gostaria de|da pra|da para|daria pra|daria para) (ir|passar)( \w+){0,3} (amanha|hoje|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana|feriado)\M'
      || '|\m(estarei|vou estar|estou) (indo|em|por) (a |para |pra )?(pipa|tabatinga|tibau)\M'
      || '|\mvou (a|para|pra|em) (pipa|tabatinga|tibau)\M')
    -- ...e não está recusando ("não podemos marcar uma visita?" é pedido, não recusa;
    -- "não sei quando posso visitar" quer visitar)...
    and not (o.x ~ '\m(nao|nem) (?!sei\M)(\w+ ){0,4}(visitar|visita|conhecer|ir|passar|ver)\M'
             and not (o.pergunta and o.x ~ '\mnao (podemos|posso|poderia|poderiamos|da|daria|seria|tem como|consigo)\M'))
    and o.x !~ ('\mneste momento nao\M|\mno momento nao\M|\msem visita'
      -- ...nem contando que já foi...
      || '|\mja (visitei|visitamos|fiz|fizemos)\M'
      || '|\mja (fui|fomos|estive) (\w+ ){0,2}(visitar|ver|conhecer|olhar)\M'
      || '|\mja (conheco|fui|fomos|estive) (ai |la )?(o|a|no|na|ao|esse|essa|nesse|nessa) (terreno|lote|local|imovel|lugar|area|casa|apartamento)'
      -- ...nem agradecendo, desmarcando ou recebendo alguém em casa.
      || '|\m(pela|gostei (muito |bastante |demais )?da|gostamos (muito )?da|adorei a|amei a) visita'
      || '|\m(cancel\w*|desmarc\w*|desist\w*) .*visita'
      || '|\m(tenho|chegou|chegaram|recebendo|receber|recebi|com) (uma |umas |as |a )?visitas?\M'))
$$;
comment on function app.fala_de_visita(text) is
  'O texto do cliente fala em ir ver o imóvel (visitar, conhecer o terreno, passar aí, estarei em Pipa)? Regra fixa, por oração, sem IA. Recusa ("não consigo visitar"), quem já foi, agradecimento e cancelamento não contam (22/12/2026).';
revoke all on function app.fala_de_visita(text) from public, anon, authenticated;

create or replace function app.cliente_falou_em_visita(p_conversation_id uuid, p_dias int default 7)
returns table (em timestamptz, message_id uuid, frase text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.created_at, m.id, left(btrim(regexp_replace(coalesce(m.body, m.transcript), '\s+', ' ', 'g')), 160)
    from public.messages m
   where m.conversation_id = p_conversation_id
     and m.direction = 'in'::app.msg_direction
     and m.created_at > now() - make_interval(days => greatest(1, p_dias))
     and app.fala_de_visita(coalesce(m.body, m.transcript))
   order by m.created_at desc, m.id desc
   limit 1
$$;
comment on function app.cliente_falou_em_visita(uuid, int) is
  'A última vez que o CLIENTE falou em visitar nos últimos p_dias, com a hora, a mensagem e a frase. Vazio se não falou (22/12/2026).';
revoke all on function app.cliente_falou_em_visita(uuid, int) from public, anon, authenticated;
