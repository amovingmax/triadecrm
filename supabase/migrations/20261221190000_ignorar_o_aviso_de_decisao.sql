-- =====================================================================
-- "Ignorar" no aviso de decisão (Imova, 21/12/2026)
-- =====================================================================
-- Pedido do dono (21/12), vendo o aviso do Arthur (terrenos de Pipa, "quer ver
-- no mapa, de cima, onde fica cada lote"): "Ignore esse aviso e tire da tela.
-- Quero que também crie uma opção de ignorar o aviso, em que somente ignora ->
-- o aviso some".
--
-- O QUE MUDA:
--   * `ia_decisoes.situacao` ganha 'ignorada'.
--   * `public.ia_decisao_ignorar(id)`: um admin ignora o aviso aberto (pergunta
--     ou proposta, aberta ou consultando o proprietário). O aviso some para
--     todos, porque a lista, o push e os lembretes só olham 'aberta' e
--     'consultando'. NADA mais acontece: nenhuma mensagem ao cliente (nem o
--     "ainda estou verificando" da espera), a IA continua como estava na
--     conversa, e nenhuma nota é sugerida (`app.ia_nota_enfileirar` só olha
--     'respondida' com texto).
--   * O primeiro admin vale, como nas outras escolhas: depois de ignorado, quem
--     tentar responder recebe 'ja_decidido'.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop function public.ia_decisao_ignorar(uuid);
--   trocar as linhas 'ignorada' (por 'respondida') e reaplicar o check de
--   `situacao` de 20261125200000 ('aberta', 'consultando', 'respondida',
--   'substituida').
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Ignorar o aviso de decisão é só da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A situação nova
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_decisoes drop constraint if exists ia_decisoes_situacao_check;
alter table public.ia_decisoes add constraint ia_decisoes_situacao_check
  check (situacao in ('aberta', 'consultando', 'respondida', 'substituida', 'ignorada'));
comment on column public.ia_decisoes.situacao is
  'aberta, consultando (o cliente foi avisado de que a Imova consulta o proprietário), respondida, substituida (outra decisão da mesma conversa tomou o lugar) ou ignorada (um admin tirou o aviso da tela sem responder nada ao cliente, 21/12/2026).';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A porta: ignorar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisao_ignorar(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d    public.ia_decisoes%rowtype;
  v_eu uuid := auth.uid();
begin
  if v_eu is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into d from public.ia_decisoes where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  -- Qualquer admin decide; o primeiro vale.
  if d.situacao not in ('aberta', 'consultando') then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidido', 'situacao', d.situacao,
                              'por', (select t.full_name from public.team_directory t where t.id = d.decidido_por));
  end if;

  update public.ia_decisoes
     set situacao = 'ignorada', decidido_por = v_eu, decidido_em = now()
   where id = d.id;

  return jsonb_build_object('ok', true);
end $$;
comment on function public.ia_decisao_ignorar(uuid) is
  'Um admin ignora o aviso de decisão (Imova, 21/12/2026): o aviso some para todos e nada mais acontece (nenhuma mensagem ao cliente, a IA fica como estava, nenhuma nota sugerida). O primeiro admin vale.';
revoke all on function public.ia_decisao_ignorar(uuid) from public, anon;
grant execute on function public.ia_decisao_ignorar(uuid) to authenticated;
  $ddl$;
end $imova$;
