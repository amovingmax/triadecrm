-- Nenhum anúncio pode sair do ar antes de ter sido visto pela primeira vez.
select anuncio_id from {{ ref('fato_anuncio') }}
where saiu_do_ar_em < primeira_vez_visto
