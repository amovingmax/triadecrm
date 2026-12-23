-- Imóveis à venda pedindo bem menos que os parecidos. No `lab terminal`:
--   .read consultas/oportunidades.sql
-- É a mesma conta do painel `lab oportunidades`: mudar a regra aqui muda lá também.
-- Rode `lab oportunidades` uma vez antes: é ele que cria os dois arquivos de correção lidos aqui.
--
-- Parecido = mesma região, mesmo tipo e tamanho quase igual (de 20% menor a 25% maior).
-- Fica de fora da conta, dos dois lados: casa e apartamento sem área construída, lançamento "a partir de",
-- venda da Caixa, vários imóveis num anúncio só, imóvel de outra cidade e anúncio repetido.
-- sobra_antes_da_reforma = revender 10% abaixo do preço dos parecidos mais baratos, com 6% de corretagem,
-- menos o preço pedido e 5% de custos de compra. sobra_no_pior_caso é a mesma conta, só que revendendo pelo
-- preço dos muito baratos (de cada 10 parecidos, 1 pede menos que isso). Não desconta reforma, imposto
-- sobre o lucro nem tempo parado.
-- É uma lista para conferir, não para comprar: o anúncio pode ter a área errada ou o imóvel ser velho.
with conferidos as (
    -- O que se viu ao abrir o anúncio. area_certa e preco_certo valem mais que os do site.
    select codigo, decisao, area_certa, preco_certo
    from read_csv('dados/oportunidades_conferidas.csv', header = true, columns = {
        'codigo': 'varchar', 'conferido_em': 'date', 'decisao': 'varchar',
        'area_certa': 'double', 'preco_certo': 'double', 'nota': 'varchar'})
),
fora_da_conta as (
    -- Anúncios que o título entrega (lançamento, Caixa, vários imóveis, outra cidade).
    select codigo
    from read_csv('dados/anuncios_fora_da_conta.csv', header = true,
                  columns = {'codigo': 'varchar', 'motivo': 'varchar'})
),
corrigidos as (
    select
        anuncio.* replace (
            coalesce(conferidos.area_certa, anuncio.area_em_m2) as area_em_m2,
            coalesce(conferidos.preco_certo, anuncio.preco) as preco,
            coalesce(conferidos.preco_certo, anuncio.preco)
                / coalesce(conferidos.area_certa, anuncio.area_em_m2) as preco_por_m2
        )
    from facil.anuncios_dos_concorrentes as anuncio
    join bronze.mercado_anuncios as original on original.id = anuncio.codigo_do_anuncio
    left join conferidos on conferidos.codigo = anuncio.codigo_do_anuncio
    where anuncio.esta_no_ar and anuncio.venda_ou_aluguel = 'venda' and not anuncio.preco_parece_erro
      and anuncio.preco > 0 and anuncio.area_em_m2 > 0
      and anuncio.codigo_do_anuncio not in (select codigo from fora_da_conta)
      and coalesce(conferidos.decisao, '') <> 'descartar'
      -- sem área construída, a única área que existe é a do terreno
      and (anuncio.tipo_do_imovel in ('terreno', 'terreno_condominio', 'gleba')
           or original.area_util is not null or conferidos.area_certa is not null)
),
anuncios as (
    -- O mesmo imóvel anunciado duas vezes (mesma região, tipo, preço e área) conta uma vez.
    select *
    from corrigidos
    qualify row_number() over (
        partition by codigo_da_regiao, tipo_do_imovel, preco, area_em_m2
        order by codigo_do_anuncio in (select codigo from conferidos) desc, codigo_do_anuncio) = 1
),
-- fim da base limpa (o painel no navegador usa só o que está acima desta linha para as médias da região)
comparacao as (
    select
        anuncio.codigo_do_anuncio,
        count(*) as quantos_parecidos,
        median(parecido.preco_por_m2) as preco_por_m2_do_meio,
        quantile_cont(parecido.preco_por_m2, 0.25) as preco_por_m2_dos_mais_baratos,
        quantile_cont(parecido.preco_por_m2, 0.10) as preco_por_m2_dos_muito_baratos,
        count(*) filter (where parecido.preco_por_m2 <= anuncio.preco_por_m2 * 1.2) as outros_tao_baratos
    from anuncios as anuncio
    join anuncios as parecido
      on parecido.codigo_da_regiao = anuncio.codigo_da_regiao
     and parecido.tipo_do_imovel = anuncio.tipo_do_imovel
     and parecido.codigo_do_anuncio <> anuncio.codigo_do_anuncio
     and parecido.area_em_m2 between anuncio.area_em_m2 * 0.8 and anuncio.area_em_m2 * 1.25
    group by anuncio.codigo_do_anuncio
)
select
    anuncio.regiao,
    anuncio.tipo_do_imovel,
    anuncio.area_em_m2,
    anuncio.preco,
    round(anuncio.preco_por_m2) as preco_por_m2,
    round(comparacao.preco_por_m2_do_meio) as preco_por_m2_dos_parecidos,
    comparacao.quantos_parecidos,
    round(100 - 100 * anuncio.preco_por_m2 / comparacao.preco_por_m2_do_meio) as porcentagem_abaixo_dos_parecidos,
    round(comparacao.preco_por_m2_dos_mais_baratos * anuncio.area_em_m2 * 0.90 * 0.94 - anuncio.preco * 1.05)
        as sobra_antes_da_reforma,
    round(comparacao.preco_por_m2_dos_muito_baratos * anuncio.area_em_m2 * 0.90 * 0.94 - anuncio.preco * 1.05)
        as sobra_no_pior_caso,
    anuncio.vezes_que_baixou_o_preco,
    anuncio.visto_pela_primeira_vez_em,
    anuncio.codigo_do_anuncio
from anuncios as anuncio
join comparacao using (codigo_do_anuncio)
where comparacao.quantos_parecidos >= 6
  and comparacao.outros_tao_baratos <= 1
  and anuncio.preco_por_m2 between comparacao.preco_por_m2_do_meio * 0.35 and comparacao.preco_por_m2_do_meio * 0.65
order by sobra_no_pior_caso / anuncio.preco desc;
