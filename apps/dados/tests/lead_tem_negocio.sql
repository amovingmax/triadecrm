-- Todo lead de cliente tem um negócio (o da ficha). Sem ele, o fechamento nunca chega ao
-- fato_lead e a taxa de fechamento fica em 0 sem ninguém perceber: foi o que aconteceu até
-- 21/12/2026, quando o elo era conversations.deal_id, que o CRM não preenche.
-- Aviso, não erro: uma ficha pode chegar antes do negócio ser criado.
{{ config(severity='warn') }}
select chegada_id, organization_id, inicio_em
from {{ ref('fato_lead') }}
where e_cliente and deal_id is null
