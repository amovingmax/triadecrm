-- =====================================================================
-- Para decidir, num lugar só (Imova, 09/12/2026)
-- =====================================================================
-- Pedido do dono (09/12): "pode começar pelo 4", item 4 da varredura ("o que os
-- agentes preparam e ninguém decide").
--
-- O QUE A VARREDURA ACHOU (produção, 09/12): os agentes deixam decisões
-- prontas em cinco telas diferentes, e quase nada é decidido:
--   * 94 oportunidades de captação abertas (16 "as melhores"), 0 decididas por
--     pessoa (aba Oportunidades, dentro de Anúncios);
--   * 16 vantagens dos imóveis esperando aprovação desde 27/11
--     (/anuncios/vantagens);
--   * 8 etapas sugeridas pelo Funil, nenhuma decidida (só dentro de cada conversa);
--   * 5 lotes prontos pela Prospecção, 0 mensagens enviadas (Lotes);
--   * 4 terrenos grandes com construtoras para ligar e nenhuma ficha criada.
-- O resumo existe por agente na aba Agentes ("Esperando vocês", até 5 por
-- agente), mas ninguém abre a aba Agentes para trabalhar; a tela que a equipe
-- abre é o Meu dia.
--
-- O QUE MUDA: `public.para_decidir()` junta tudo numa lista curta, um grupo por
-- linha, com a quantidade, até 3 nomes e o endereço de onde se decide. A tela é
-- o bloco "Para decidir" do Meu dia, logo abaixo do "Precisa de você". Só para
-- quem decide (`app.is_manager()`); teste e treino não contam (mesma régua da
-- aba Agentes, `app.diario_com_quem`).
--   Ordem: pergunta da IA aos admins, pedido de visita, etapa sugerida pelo Funil,
--   vantagens para aprovar, melhores oportunidades, lotes prontos sem envio,
--   construtoras para ligar, ajuste da régua do Funil, notas sugeridas.
--
-- Fica como está: cada tela onde a decisão é tomada, a aba Agentes, os avisos no
-- celular, a IA e o worker. Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop function public.para_decidir();
--   (o site volta para a versão anterior.)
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
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('total', 0, 'grupos', '[]'::jsonb);
  end if;

  with
  -- Uma linha por coisa a decidir: o grupo, quando nasceu, o nome (quando é de um
  -- cliente) e o endereço daquela coisa.
  itens as (
    select 1 as ordem, 'pergunta_ia' as tipo, d.criado_em as em,
           app.chamado_primeiro_nome(c.peer_nome) as nome,
           '/conversas?cliente=' || d.conversation_id as link
      from public.ia_decisoes d
      join public.conversations c on c.id = d.conversation_id
     where d.situacao in ('aberta', 'consultando')
       and app.diario_com_quem(d.conversation_id) <> 'teste'
    union all
    select 2, 'visita', v.criado_em, app.chamado_primeiro_nome(c.peer_nome),
           '/conversas?cliente=' || v.conversation_id
      from public.visita_pedidos v
      join public.conversations c on c.id = v.conversation_id
     where v.situacao = 'pendente'
       and app.diario_com_quem(v.conversation_id) <> 'teste'
    union all
    select 3, 'etapa', s.criada_em, app.chamado_primeiro_nome(c.peer_nome),
           '/conversas?cliente=' || s.conversation_id
      from public.funil_sugestoes s
      join public.conversations c on c.id = s.conversation_id
     where s.situacao = 'aberta'
       and app.diario_com_quem(s.conversation_id) <> 'teste'
    union all
    select 4, 'vantagens', g.criado_em, g.imovel_codigo, '/anuncios/vantagens'
      from public.mercado_argumentos g
     where g.status = 'proposto'
    union all
    select 5, 'oportunidades', o.enfileirado_em, null, '/anuncios/oportunidades?aba=melhores'
      from public.mercado_oportunidades o
     where o.situacao = 'aberta'
       and coalesce((app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean, false)
    union all
    select 6, 'lotes', l.criado_em, split_part(l.nome, ' · ', 1), '/ligar'
      from public.lotes_de_clientes l
     where l.feito_por = 'prospeccao' and l.excluido_em is null
       and not exists (select 1 from public.lotes_de_clientes_envios e where e.lote_id = l.id)
    union all
    select 7, 'construtoras', r.feito_em, a.codigo, '/anuncios/' || a.id
      from public.terreno_roteiro r
      join public.anuncios a on a.id = r.anuncio_id
     where r.situacao = 'pronto' and app.terreno_grande(a.id)
       and not exists (select 1 from public.terreno_compradoras t
                        where t.anuncio_id = a.id and t.situacao = 'ficha')
    union all
    select 8, 'regua', f.criada_em, null, '/agentes/temperatura'
      from public.funil_regua_sugestoes f
     where f.situacao = 'aberta'
    union all
    select 9, 'notas', n.criado_em, null, '/ia?aba=caderno'
      from public.ia_notas_sugeridas n
     where n.situacao = 'sugerida'
  ),
  grupos as (
    select i.ordem, i.tipo, count(*) as n, min(i.em) as desde,
           -- Os nomes, sem repetir, do mais antigo para o mais novo (até 3).
           (select coalesce(jsonb_agg(y.nome order by y.em), '[]'::jsonb)
              from (select x.nome, x.em
                      from (select distinct on (j.nome) j.nome, j.em
                              from itens j
                             where j.tipo = i.tipo and j.nome is not null
                             order by j.nome, j.em) x
                     order by x.em
                     limit 3) y) as nomes,
           -- Um só: o endereço dele; vários: a tela do grupo (para os de cliente,
           -- a conversa do mais antigo).
           (select j.link from itens j where j.tipo = i.tipo order by j.em limit 1) as link
      from itens i
     group by i.ordem, i.tipo
  )
  select jsonb_build_object(
           'total', coalesce((select sum(g.n) from grupos g), 0),
           'grupos', coalesce((select jsonb_agg(jsonb_build_object(
                                        'tipo', g.tipo, 'n', g.n, 'desde', g.desde,
                                        'nomes', g.nomes, 'link', g.link)
                                      order by g.ordem)
                                 from grupos g), '[]'::jsonb))
    into v;
  return v;
end
$function$
$ddl$;
  execute $ddl$
comment on function public.para_decidir() is
  'Para decidir, num lugar só (09/12/2026): o que os agentes prepararam e espera alguém da equipe, agrupado, para o bloco do Meu dia. Só Imova, só quem decide.'
$ddl$;
  execute 'revoke all on function public.para_decidir() from public, anon';
  execute 'grant execute on function public.para_decidir() to authenticated';
end
$imova$;
