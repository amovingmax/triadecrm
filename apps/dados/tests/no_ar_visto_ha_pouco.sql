-- Anúncio "no ar" apareceu nos 8 dias antes da última coleta (é a regra do CRM, que o lab só lê).
-- Se falhar, o CRM parou de vencer anúncio sumido e a oferta está inchada. Folga de 2 dias.
select anuncio_id, ultima_vez_visto
from {{ ref('fato_anuncio') }}
where no_ar
  and ultima_vez_visto::date < (select max(dia_coleta) from {{ ref('stg_coletas') }}) - 10
