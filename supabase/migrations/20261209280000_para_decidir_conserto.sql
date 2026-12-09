-- =====================================================================
-- Para decidir: o conserto depois da revisão (Imova, 09/12/2026)
-- =====================================================================
-- Pedido do dono (09/12): "pode montar", depois da revisão de qualidade do bloco
-- "Para decidir" (migração 20261209270000), que achou:
--   1. o botão de quem tem ficha abria Conversas vazia: o endereço era sempre
--      `?cliente=`, que só acha conversa sem ficha. As 9 etapas sugeridas de hoje
--      são todas de clientes com ficha. Agora é `app.caminho_da_conversa`, o mesmo
--      caminho do aviso no celular (`?org=` com ficha, `?cliente=` sem);
--   2. o número prometia uma lista e o botão abria um só: agora cada grupo traz
--      `itens` (até 10, do mais antigo), um por conversa, lote ou terreno, cada um
--      com o próprio endereço; a tela abre a lista quando há mais de um;
--   3. as construtoras nunca saíam: só uma ficha criada tirava o terreno. Agora
--      sai quando a equipe marca qualquer construtora daquele terreno (ficha ou
--      "não serve"), e só conta terreno no ar (o TE0006 é rascunho);
--   4. cada pessoa vê só o que pode decidir: pergunta da IA e pedido de visita só
--      admin (só admin responde, `ia_decisao_decidir`/`visita_pedido_*`);
--      vantagens e régua admin e gestor (as telas pedem `requireRole('admin',
--      'gestor')`); o resto, quem decide (`app.is_manager`);
--   5. o que a tela não mostra não conta: vantagem vencida (a lista de Vantagens
--      só mostra `valido_ate >= hoje`), lote de imóvel que saiu do ar (a aba Lotes
--      só mostra o da Prospecção com o anúncio no ar), nota sugerida com mais de
--      30 dias (`ia_notas_sugeridas_abertas`);
--   6. "e mais N" contava itens, não pessoas: agora vem `pessoas` (conversas,
--      lotes, terrenos ou imóveis diferentes).
-- Também: a etapa sugerida traz para qual etapa (`detalhe`), para decidir sem abrir.
--
-- Fica como está: o formato de antes (total, tipo, n, desde, nomes, link)
-- continua, a tela antiga segue funcionando até o site novo subir. Cada tela de
-- decisão, a aba Agentes, a IA e o worker não mudam. Na KOMUNE não faz nada.
--
-- COMO DESFAZER: rodar de novo o corpo da função de 20261209270000.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Para decidir é só da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function public.para_decidir()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v jsonb;
  -- Quem pode decidir o quê (a tela de cada grupo e a função que decide).
  v_admin  boolean := app.is_admin();
  v_gestao boolean := app.admin_ou_gestor();
  v_hoje   date := (now() at time zone 'America/Fortaleza')::date;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('total', 0, 'grupos', '[]'::jsonb);
  end if;

  with
  -- Uma linha por coisa a decidir: o grupo, quando nasceu, de quem é (`chave`:
  -- a conversa, o lote, o terreno ou o imóvel), o nome, um detalhe e o endereço.
  itens as (
    select 1 as ordem, 'pergunta_ia' as tipo, d.criado_em as em,
           d.conversation_id::text as chave,
           app.chamado_primeiro_nome(c.peer_nome) as nome, null::text as detalhe,
           app.caminho_da_conversa(d.conversation_id) as link, true as lista
      from public.ia_decisoes d
      join public.conversations c on c.id = d.conversation_id
     where v_admin
       and d.situacao in ('aberta', 'consultando')
       and app.diario_com_quem(d.conversation_id) <> 'teste'
    union all
    select 2, 'visita', v.criado_em, v.conversation_id::text,
           app.chamado_primeiro_nome(c.peer_nome), null,
           app.caminho_da_conversa(v.conversation_id), true
      from public.visita_pedidos v
      join public.conversations c on c.id = v.conversation_id
     where v_admin
       and v.situacao = 'pendente'
       and app.diario_com_quem(v.conversation_id) <> 'teste'
    union all
    select 3, 'etapa', s.criada_em, s.conversation_id::text,
           app.chamado_primeiro_nome(c.peer_nome), 'para ' || st.name,
           app.caminho_da_conversa(s.conversation_id), true
      from public.funil_sugestoes s
      join public.conversations c on c.id = s.conversation_id
      left join public.stages st on st.id = s.para_etapa
     where s.situacao = 'aberta'
       and app.diario_com_quem(s.conversation_id) <> 'teste'
    union all
    select 4, 'vantagens', g.criado_em, g.imovel_codigo, g.imovel_codigo, null,
           '/anuncios/vantagens', false
      from public.mercado_argumentos g
     where v_gestao
       and g.status = 'proposto'
       and g.valido_ate >= v_hoje
    union all
    select 5, 'oportunidades', o.enfileirado_em, o.id::text, null, null,
           '/anuncios/oportunidades?aba=melhores', false
      from public.mercado_oportunidades o
     where o.situacao = 'aberta'
       and coalesce((app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean, false)
    union all
    select 6, 'lotes', l.criado_em, l.id::text, split_part(l.nome, ' · ', 1), null,
           '/ligar?lote=' || l.id, true
      from public.lotes_de_clientes l
      join public.anuncios a on a.id = l.anuncio_id
     where l.feito_por = 'prospeccao' and l.excluido_em is null
       and a.situacao = 'no_ar' and a.excluido_em is null
       and not exists (select 1 from public.lotes_de_clientes_envios e where e.lote_id = l.id)
    union all
    select 7, 'construtoras', r.feito_em, a.id::text, a.codigo, null,
           '/anuncios/' || a.id, true
      from public.terreno_roteiro r
      join public.anuncios a on a.id = r.anuncio_id
     where r.situacao = 'pronto' and app.terreno_grande(a.id)
       and a.situacao = 'no_ar' and a.excluido_em is null
       and not exists (select 1 from public.terreno_compradoras t where t.anuncio_id = a.id)
    union all
    select 8, 'regua', f.criada_em, f.id::text, null, null, '/agentes/temperatura', false
      from public.funil_regua_sugestoes f
     where v_gestao
       and f.situacao = 'aberta'
    union all
    select 9, 'notas', n.criado_em, n.id::text, null, null, '/ia?aba=caderno', false
      from public.ia_notas_sugeridas n
     where n.situacao = 'sugerida'
       and n.criado_em > now() - interval '30 days'
  ),
  -- Uma linha por conversa, lote ou terreno (duas perguntas na mesma conversa
  -- são um lugar só para abrir).
  lugares as (
    select i.ordem, i.tipo, i.chave, min(i.em) as em,
           (array_agg(i.nome order by i.em))[1] as nome,
           (array_agg(i.detalhe order by i.em))[1] as detalhe,
           (array_agg(i.link order by i.em))[1] as link,
           bool_and(i.lista) as lista
      from itens i
     group by i.ordem, i.tipo, i.chave
  ),
  grupos as (
    select i.ordem, i.tipo, count(*) as n, min(i.em) as desde,
           (select count(*) from lugares l where l.tipo = i.tipo) as pessoas,
           -- Os nomes, do mais antigo para o mais novo (até 3), um por lugar.
           (select coalesce(jsonb_agg(y.nome order by y.em), '[]'::jsonb)
              from (select l.nome, l.em from lugares l
                     where l.tipo = i.tipo and l.nome is not null
                     order by l.em limit 3) y) as nomes,
           -- Cada lugar com o seu endereço (até 10), só nos grupos em que cada um
           -- se decide num lugar próprio.
           (select coalesce(jsonb_agg(jsonb_build_object(
                     'nome', y.nome, 'detalhe', y.detalhe, 'desde', y.em, 'link', y.link)
                     order by y.em), '[]'::jsonb)
              from (select l.* from lugares l
                     where l.tipo = i.tipo and l.lista
                     order by l.em limit 10) y) as itens,
           (select l.link from lugares l where l.tipo = i.tipo order by l.em limit 1) as link
      from itens i
     group by i.ordem, i.tipo
  )
  select jsonb_build_object(
           'total', coalesce((select sum(g.n) from grupos g), 0),
           'grupos', coalesce((select jsonb_agg(jsonb_build_object(
                                        'tipo', g.tipo, 'n', g.n, 'pessoas', g.pessoas,
                                        'desde', g.desde, 'nomes', g.nomes,
                                        'link', g.link, 'itens', g.itens)
                                      order by g.ordem)
                                 from grupos g), '[]'::jsonb))
    into v;
  return v;
end
$function$
$ddl$;
  execute $ddl$
comment on function public.para_decidir() is
  'Para decidir, num lugar só (09/12/2026, conserto da revisão no mesmo dia): o que os agentes prepararam e espera alguém da equipe, agrupado, com cada lugar e o seu endereço, para o bloco do Meu dia. Só Imova; cada grupo só para quem pode decidi-lo.'
$ddl$;
  execute 'revoke all on function public.para_decidir() from public, anon';
  execute 'grant execute on function public.para_decidir() to authenticated';
end
$imova$;
