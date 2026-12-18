-- Nada pode acontecer antes da chegada do lead: resposta, visita e fechamento vêm depois.
-- Tempo negativo é sinal de janela errada no fato_lead ou de data errada na origem.
select chegada_id, minutos_ate_resposta, dias_ate_visita, dias_ate_fechar
from {{ ref('fato_lead') }}
where minutos_ate_resposta < 0 or minutos_ate_resposta_equipe < 0
   or dias_ate_visita < 0 or dias_ate_fechar < 0
