-- =====================================================================
-- "Ignorar" no aviso de pedido de visita (Imova, 30/12/2026)
-- =====================================================================
-- Pedido do dono (30/12), vendo o cartão do pedido de visita no topo da tela: "Tem que
-- ter o botão de ignorar". É o mesmo que ele pediu em 21/12 para o aviso de decisão:
-- "somente ignora -> o aviso some".
--
-- O QUE MUDA:
--   * `visita_pedidos.situacao` ganha 'ignorada'.
--   * `public.visita_pedido_ignorar(id)`: um admin ignora o pedido aberto. O aviso some
--     para todos (a lista, o push, a cobrança e o "Para decidir" só olham 'pendente').
--     Nada é mandado ao cliente, nada entra na Agenda, e a IA segue como estava na
--     conversa. O primeiro admin vale, como nas outras decisões.
--   * O aviso só some, e nada mais acontece (dono, 30/12). O pedido aberto segura duas
--     automações: a retomada (a IA escrever sozinha a quem ficou quieto) e a conclusão
--     automática do Corretor. Ignorar não solta nenhuma das duas: elas continuam esperando
--     até o cliente escrever de novo.
--   * O ignorado não volta sozinho. `app.visita_pedidos_completar` (a cada minuto) abre
--     pedido para quem falou em visitar DEPOIS do pedido anterior; o cliente que falou de
--     novo com o aviso ainda aberto ganharia outro um minuto depois de ignorado. Agora o
--     que ele disse até a hora do "Ignorar" está ignorado (também em `app.visita_sem_dia`,
--     que alimenta o "Para decidir"). Se ele falar em visita depois, nasce pedido novo.
--   * O retorno que a IA prometeu ("vou ver com a equipe") deixa de ser cobrado, contado
--     como 'dispensada' (sem retorno), igual ao aviso de decisão ignorado.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop function public.visita_pedido_ignorar(uuid);
--   trocar as linhas 'ignorada' por 'recusada' e reaplicar o check de `situacao` de
--   20261124190000. As cinco funções trocadas podem ficar: sem 'ignorada', nada muda nelas.
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O pedido de visita é da Imova: nada muda neste banco.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A situação nova
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.visita_pedidos drop constraint if exists visita_pedidos_situacao_check;
alter table public.visita_pedidos add constraint visita_pedidos_situacao_check
  check (situacao in ('pendente', 'aprovada', 'outro_dia', 'recusada', 'substituida', 'ignorada'));
comment on column public.visita_pedidos.situacao is
  'pendente, aprovada, outro_dia (a equipe propôs outro horário), recusada (não é possível), substituida (o cliente fez outro pedido) ou ignorada (um admin tirou o aviso da tela sem responder nada ao cliente, 30/12/2026).';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A porta: ignorar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.visita_pedido_ignorar(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  p    public.visita_pedidos%rowtype;
  v_eu uuid := auth.uid();
begin
  if v_eu is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into p from public.visita_pedidos where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  -- Qualquer admin decide; o primeiro vale.
  if p.situacao <> 'pendente' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidido', 'situacao', p.situacao,
                              'por', (select t.full_name from public.team_directory t where t.id = p.decidido_por));
  end if;

  update public.visita_pedidos
     set situacao = 'ignorada', decidido_por = v_eu, decidido_em = now()
   where id = p.id;

  return jsonb_build_object('ok', true);
end $$;
comment on function public.visita_pedido_ignorar(uuid) is
  'Um admin ignora o pedido de visita (Imova, 30/12/2026): o aviso some para todos e nada mais acontece (nenhuma mensagem ao cliente, nada na Agenda, a IA fica como estava). O primeiro admin vale. Se o cliente falar em visita de novo, nasce outro pedido.';
revoke all on function public.visita_pedido_ignorar(uuid) from public, anon;
grant execute on function public.visita_pedido_ignorar(uuid) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. As trocas, no texto da função que está no banco
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      ('app.visita_sem_dia(uuid, integer)',
       $a$(p.situacao = 'pendente' or p.criado_em >= v.em - interval '10 minutes')$a$,
       $b$(p.situacao = 'pendente' or p.criado_em >= v.em - interval '10 minutes'
                                 -- 30/12/2026: o que ele disse até a hora do "Ignorar" está ignorado.
                                 or (p.situacao = 'ignorada' and p.decidido_em >= v.em))$b$),
      ('app.visita_pedidos_completar(timestamptz)',
       $a$(p.situacao = 'pendente' or p.criado_em >= a.em - interval '10 minutes')$a$,
       $b$(p.situacao = 'pendente' or p.criado_em >= a.em - interval '10 minutes'
                               -- 30/12/2026: o que ele disse até a hora do "Ignorar" está ignorado.
                               or (p.situacao = 'ignorada' and p.decidido_em >= a.em))$b$),
      ('app.retornos_da_ia(timestamptz, timestamptz, uuid)',
       $a$(select v.decidido_em, 'visita', v.decidido_por$a$,
       $b$(select v.decidido_em, case v.situacao when 'ignorada' then 'dispensada' else 'visita' end, v.decidido_por$b$),
      ('app.retornos_da_ia(timestamptz, timestamptz, uuid)',
       $a$v.situacao in ('aprovada', 'outro_dia', 'recusada')$a$,
       $b$v.situacao in ('aprovada', 'outro_dia', 'recusada', 'ignorada')$b$),
      -- Ignorar não solta a retomada nem a conclusão automática: valem as travas do pedido
      -- aberto, até o cliente escrever de novo.
      ('app.ia_retomada_impedimento(uuid, timestamptz)',
       $a$where v.conversation_id = c.id and v.situacao = 'pendente') then$a$,
       $b$where v.conversation_id = c.id
                and (v.situacao = 'pendente'
                     or (v.situacao = 'ignorada' and v.decidido_em >= c.last_inbound_at))) then$b$),
      ('app.corretor_trava(uuid, uuid)',
       $a$and v.situacao = 'pendente') then 'pedido_de_visita'$a$,
       $b$and (v.situacao = 'pendente'
                         or (v.situacao = 'ignorada'
                             and v.decidido_em >= (select x.last_inbound_at from public.conversations x
                                                    where x.id = p_conversation_id)))) then 'pedido_de_visita'$b$)
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end
$imova$;
