-- Função do schema `app` fechada para fora, e duas peças da Imova que sobravam na
-- KOMUNE — 22/12/2026
--
-- Achado pelo CI, que desde hoje monta um banco por empresa (teste 09 e `db lint`).
--
--   1. `lote_criterios_validos`, `lote_tipo_do_texto`, `lote_finalidade_do_texto` e
--      `compradoras_cidade` nasceram com o EXECUTE de fábrica do Postgres, que a chave
--      pública herda. Não era brecha: quem não fez login não entra no schema `app`, e
--      elas só tratam texto. Quem as chama são funções SECURITY DEFINER do dono do
--      banco, e para essas nada muda.
--   2. `public.clientes_para_lotes` e `app.ia_atendente_enfileirar` são recriadas por
--      migrações sem a trava da empresa. Na KOMUNE elas citam tabela e função que só a
--      Imova tem, e nada as chama: saem de lá. Na Imova ficam como estão.
--
-- COMO DESFAZER: `grant execute on function app.<nome> to public`. As duas da KOMUNE
-- não funcionavam; não há o que devolver.

revoke all on function app.lote_criterios_validos(jsonb), app.lote_tipo_do_texto(text),
  app.lote_finalidade_do_texto(text) from public, anon, authenticated;

do $x$
begin
  -- Só a Imova tem as empresas que podem comprar (20261202140000).
  if to_regprocedure('app.compradoras_cidade(text)') is not null then
    revoke all on function app.compradoras_cidade(text) from public, anon, authenticated;
  end if;

  if (select i.empresa from app.identidade i) = 'komune' then
    drop function if exists public.clientes_para_lotes();
    drop function if exists app.ia_atendente_enfileirar(integer);
  end if;
end $x$;
