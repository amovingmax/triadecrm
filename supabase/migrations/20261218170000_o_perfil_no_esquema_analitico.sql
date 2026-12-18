-- =====================================================================
-- O perfil no esquema analítico (Imova, 18/12/2026)
-- =====================================================================
-- Pedido do usuário: "separa os corretores das métricas". Na Imova, quem não
-- é cliente é Parceiro (`public.consultoria`, desde 23/11/2026), com uma das
-- três tags: proprietario, colaborador (o corretor parceiro) ou inquilino.
-- Nenhum deles é lead de compra ou aluguel: o laboratório de dados
-- (`apps/dados`) passa a tirá-los da taxa de visita, do tempo de resposta e
-- dos dias até fechar, e a contá-los à parte.
--
-- A view tem só o id da ficha, a tag e desde quando: nenhum nome (LGPD, como
-- o resto do esquema `analitica`). Quem lê é o `analitica_leitura`.
--
-- Só na Imova (a 20261218150000 também): na KOMUNE não faz nada.
--
-- COMO DESFAZER: `drop view analitica.perfis;`
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O esquema analítico é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace view analitica.perfis as
select c.organization_id, c.tipo, c.desde
from public.consultoria c;
comment on view analitica.perfis is
  'Quem é Parceiro na Imova (proprietario, colaborador, inquilino; nulo = sem tag), por id. Sem linha = Cliente. Sem nome.';

grant select on analitica.perfis to analitica_leitura;
revoke all on analitica.perfis from public, anon, authenticated;
  $ddl$;
end $imova$;
