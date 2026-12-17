-- =====================================================================
-- A IA que atende lê a ficha do anúncio — só na Imova (17/12/2026)
--
-- Pedido do usuário: "a IA que atende deve ter a capacidade de ler as fichas
-- de todos os anúncios, inclusive dos que ainda virão; será a partir dali que
-- a IA irá tirar informações sobre o anúncio para responder os leads".
--
-- `app.ia_atendente_imoveis` (a lista de imóveis que vai ao modelo) passa a
-- mandar, de cada anúncio do CRM, também:
--   * `ficha`: as respostas da ficha (20261217170000), cruas; o robô as
--     escreve como "Rótulo: resposta" (`@komune/prompts`, ficha-do-anuncio.ts);
--   * `largura_terreno` e `comprimento_terreno`: as medidas do terreno, que
--     ficavam só na tela.
-- A lista é lida a cada resposta, de `public.anuncios`: anúncio novo e ficha
-- preenchida agora entram na próxima resposta, sem mexer em nada.
--
-- Fora essas três linhas, a função é a de 20261119120000, linha por linha.
-- Os anúncios feitos à mão no Canal Pro não têm ficha: continuam iguais.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.ia_atendente_imoveis` de 20261119120000. O
-- robô aceita a lista com ou sem os campos novos.
-- =====================================================================

do $ia_ficha$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A IA que atende é só da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  execute $ddl$
create or replace function app.ia_atendente_imoveis()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_crm    jsonb := '[]'::jsonb;
  v_manual jsonb := '[]'::jsonb;
  -- Sem a regra do relatório (banco sem a 20261105150000), tudo conta como no ar.
  v_ativo  text := case when to_regprocedure('app.canal_pro_ativo_no_relatorio(text)') is not null
                        then 'app.canal_pro_ativo_no_relatorio(j ->> ''situacao'')'
                        else 'true' end;
begin
  if to_regclass('public.anuncios') is not null then
    begin
      execute $q$
        select coalesce(jsonb_agg(jsonb_build_object(
                 'codigo',          j ->> 'codigo',
                 'situacao',        j ->> 'situacao',
                 'titulo',          nullif(j ->> 'titulo', ''),
                 'tipo',            j ->> 'tipo',
                 'negocio',         j ->> 'negocio',
                 'preco_venda',     (j ->> 'preco_venda')::bigint,
                 'preco_aluguel',   (j ->> 'preco_aluguel')::bigint,
                 'periodo_aluguel', j ->> 'periodo_aluguel',
                 'condominio',      (j ->> 'condominio')::bigint,
                 'iptu',            (j ->> 'iptu')::bigint,
                 'iptu_periodo',    j ->> 'iptu_periodo',
                 'area_util',       (j ->> 'area_util')::int,
                 'area_total',      (j ->> 'area_total')::int,
                 'quartos',         (j ->> 'quartos')::int,
                 'suites',          (j ->> 'suites')::int,
                 'banheiros',       (j ->> 'banheiros')::int,
                 'vagas',           (j ->> 'vagas')::int,
                 'caracteristicas', coalesce(j -> 'caracteristicas', '[]'::jsonb),
                 'bairro',          j ->> 'bairro',
                 'cidade',          j ->> 'cidade',
                 'estado',          j ->> 'estado',
                 'rua',             case when j ->> 'mostrar_endereco' in ('completo', 'rua')
                                         then nullif(j ->> 'endereco', '') end,
                 'numero',          case when j ->> 'mostrar_endereco' = 'completo'
                                         then nullif(j ->> 'numero', '') end,
                 'complemento',     case when j ->> 'mostrar_endereco' = 'completo'
                                         then nullif(j ->> 'complemento', '') end,
                 -- Inteira desde 09/11/2026: medidas, esquina e frente moram aqui.
                 'descricao',       nullif(j ->> 'descricao', ''),
                 -- 17/12/2026: as medidas do terreno e a ficha do anúncio.
                 'largura_terreno',     (j ->> 'largura_terreno')::numeric,
                 'comprimento_terreno', (j ->> 'comprimento_terreno')::numeric,
                 'ficha',               coalesce(j -> 'ficha', '{}'::jsonb))
               order by j ->> 'codigo'), '[]'::jsonb)
          from (select to_jsonb(a) as j from public.anuncios a) s
         where (j ->> 'excluido_em') is null
      $q$ into v_crm;
    exception when others then
      raise warning 'ia_atendente_imoveis: não consegui ler public.anuncios: %', sqlerrm;
      v_crm := '[]'::jsonb;
    end;
  end if;

  if to_regclass('public.anuncios_no_canal_pro') is not null then
    begin
      execute format($q$
        select coalesce(jsonb_agg(jsonb_build_object(
                 'codigo',        j ->> 'codigo',
                 'situacao',      case when %s then 'no_ar' else 'pausado' end,
                 'titulo',        nullif(j ->> 'titulo', ''),
                 'tipo',          coalesce(j ->> 'tipo_crm', j ->> 'tipo'),
                 'negocio',       j ->> 'negocio',
                 'preco_venda',   (j ->> 'preco_venda')::bigint,
                 'preco_aluguel', (j ->> 'preco_aluguel')::bigint,
                 'area_util',     (j ->> 'area')::int,
                 'quartos',       (j ->> 'quartos')::int,
                 'bairro',        j ->> 'bairro',
                 'cidade',        j ->> 'cidade',
                 'rua',           nullif(j ->> 'endereco', ''))
               order by j ->> 'codigo'), '[]'::jsonb)
          from (select to_jsonb(m) as j from public.anuncios_no_canal_pro m) s
         where (j ->> 'excluido_em') is null
           and coalesce((j ->> 'no_relatorio')::boolean, true)
           and (j ->> 'anuncio_id') is null
           -- 19/11/2026: a cópia marcada como excluída no Canal Pro não entra, e
           -- a linha de um código que o CRM tem é o próprio anúncio do CRM (que
           -- já está na lista, com a situação do CRM).
           and (j ->> 'marcado_excluido_em') is null
           and not exists (select 1 from public.anuncios a
                            where a.excluido_em is null and a.codigo = j ->> 'codigo')
      $q$, v_ativo) into v_manual;
    exception when others then
      raise warning 'ia_atendente_imoveis: não consegui ler public.anuncios_no_canal_pro: %', sqlerrm;
      v_manual := '[]'::jsonb;
    end;
  end if;

  return v_crm || v_manual;
end $$
  $ddl$;
  execute $ddl$
comment on function app.ia_atendente_imoveis() is
  'Os imóveis que a IA que atende conhece: os da aba Anúncios (menos os excluídos), com a descrição inteira desde 09/11/2026 e, desde 17/12/2026, as medidas do terreno e a ficha do anúncio (`ficha`), e os anúncios feitos à mão no Canal Pro que não estão no CRM (nem pelo código, desde 19/11/2026) e não foram marcados como excluídos (os inativos no relatório vão como pausado). Endereço só até onde o anúncio mostra.'
  $ddl$;
  execute 'revoke all on function app.ia_atendente_imoveis() from public, anon, authenticated';
end $ia_ficha$;
