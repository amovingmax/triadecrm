{# O nome de cada medida para quem lê. Medida nova na serie_das_metricas: acrescente aqui. #}
{% macro nome_da_medida(coluna) %}
  case {{ coluna }}
    when 'lead_para_visita' then 'leads que combinaram visita, por canal'
    when 'tempo_de_resposta_x_visita' then 'leads que combinaram visita, por tempo de espera'
    when 'minutos_ate_resposta' then 'minutos até a primeira resposta'
    when 'taxa_de_fechamento' then 'leads que fecharam negócio, por canal'
    when 'dias_ate_fechar' then 'dias até fechar negócio, por canal'
    when 'giro_do_mercado' then 'anúncios de concorrentes que saíram do ar, por tipo'
    else {{ coluna }}
  end
{% endmacro %}
