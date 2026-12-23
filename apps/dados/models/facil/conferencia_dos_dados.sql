-- Dá para confiar nos dados? Cada linha é uma pergunta, contada de novo a cada consulta.
--
-- Pergunta nova: uma linha em `perguntas` (assunto, o que se confere, tabela da facil, quais linhas
-- entram, o que faz a linha ter problema, colunas para mostrar, o que significa). O número e a
-- consulta de "veja_quais" saem do mesmo lugar, então nunca discordam.
{%- set no_ar = 'esta_no_ar' -%}
{%- set anuncio = 'regiao, tipo_do_imovel, preco, area_em_m2, o_que_conferir, link_do_anuncio' -%}
{%- set perguntas = [
  ('Anúncios', 'Tem link, região, área e preço?', 'anuncios_dos_concorrentes', no_ar,
   '(link_do_anuncio is null or regiao is null or area_em_m2 is null or preco is null)', anuncio,
   'Falta algum dado básico do anúncio.'),
  ('Anúncios', 'O preço é o mesmo que está no link?', 'anuncios_dos_concorrentes',
   no_ar ~ " and regexp_matches(link_do_anuncio, '-RS[0-9]+/')",
   "abs(preco - cast(regexp_extract(link_do_anuncio, '-RS([0-9]+)/', 1) as bigint)) > 1", anuncio,
   'O portal Chaves na Mão põe o preço no link. Diferente = o anúncio mudou depois da última coleta.'),
  ('Anúncios', 'Venda ou aluguel é o mesmo que está no link?', 'anuncios_dos_concorrentes', no_ar,
   "case venda_ou_aluguel when 'venda' then not contains(link_do_anuncio, 'venda') else not regexp_matches(link_do_anuncio, 'alug|loca') end",
   'venda_ou_aluguel, ' ~ anuncio,
   'O site guarda o imóvel como venda e como aluguel ao mesmo tempo. Abra o link para saber qual é o preço.'),
  ('Anúncios', 'O preço por m² é possível?', 'anuncios_dos_concorrentes', no_ar, 'preco_parece_erro', anuncio,
   'Erro de digitação de quem anunciou. Já fica fora das comparações.'),
  ('Anúncios', 'A área é a mesma que está no título?', 'anuncios_dos_concorrentes',
   no_ar ~ " and regexp_matches(titulo_do_anuncio, '[0-9] ?(m²|m2|M²|M2)')",
   "contains(coalesce(o_que_conferir, ''), ' m²')", 'titulo_do_anuncio, ' ~ anuncio,
   'Quem anunciou escreveu uma área no título e outra no cadastro. Em casa, quase sempre o título fala do terreno.'),
  ('Anúncios', 'O preço é o mesmo que está no título?', 'anuncios_dos_concorrentes',
   no_ar ~ " and contains(titulo_do_anuncio, 'R$')", "contains(coalesce(o_que_conferir, ''), 'o título diz R$')",
   'titulo_do_anuncio, ' ~ anuncio,
   'Quase sempre o dono mudou o preço e esqueceu o título. Vale o da tabela, mas confirme.'),
  ('Anúncios', 'O preço é do imóvel inteiro, e só dele?', 'anuncios_dos_concorrentes', no_ar,
   "regexp_matches(coalesce(o_que_conferir, ''), 'só o mínimo|leilão|mais de um imóvel|outra cidade|construção')", anuncio,
   'Lançamento, leilão, vários lotes num anúncio só, terreno com casa em cima ou outra cidade. Já fica fora das comparações.'),
  ('Anúncios', 'Apareceu na última leitura do site?', 'anuncios_dos_concorrentes', no_ar,
   "contains(coalesce(o_que_conferir, ''), 'última leitura')", 'visto_pela_ultima_vez_em, ' ~ anuncio,
   'Apareceu nos últimos 8 dias, mas não na leitura mais nova. Pode ter saído: abra o link.'),
  ('Anúncios', 'O imóvel aparece uma vez só?', 'anuncios_dos_concorrentes', no_ar, 'anuncio_repetido', anuncio,
   'O mesmo imóvel anunciado duas vezes. Para contar sem repetir: where not anuncio_repetido'),
  ('Anúncios', 'Tem 5 ou mais parecidos para comparar o preço?', 'anuncios_dos_concorrentes', no_ar,
   'quantos_parecidos < 5', 'quantos_parecidos, ' ~ anuncio,
   'Não é erro: há poucos do mesmo tamanho naquela região. A porcentagem fica vazia, em vez de inventada.'),
  ('Atendimento', 'As horas estão em ordem?', 'leads', 'true',
   '(respondemos_em < chegou_em or combinou_visita_em < chegou_em or fechou_negocio_em < chegou_em or chegou_em > now())',
   'chegou_em, respondemos_em, combinou_visita_em, codigo_do_lead',
   'Resposta ou visita antes de o lead chegar seria erro na nossa conta.'),
  ('Atendimento', 'Sabemos por onde o cliente chegou?', 'leads', 'e_cliente', "canal_de_chegada = 'nao_identificado'",
   'chegou_em, canal_de_chegada, codigo_do_lead', 'Falta marcar o canal na ficha, no CRM.'),
  ('Atendimento', 'A visita que já passou tem resultado?', 'visitas', 'dia_e_hora_da_visita < now()', 'not visita_aconteceu',
   'dia_e_hora_da_visita, codigo_do_imovel, codigo_da_visita', 'Falta alguém dizer no CRM se a visita aconteceu.'),
  ('Atendimento', 'Quem está em Visita marcada tem visita na agenda?', 'negocios', "etapa = 'Visita marcada'",
   'codigo_da_ficha not in (select codigo_da_ficha from facil.visitas where codigo_da_ficha is not null)',
   'etapa, entrou_na_etapa_em, codigo_do_negocio',
   'A pessoa foi posta na etapa sem a visita ser marcada na Agenda, então ela não conta como visita.'),
  ('Imóveis da Imova', 'Os nossos no ar têm preço e área?', 'imoveis_da_imova', 'esta_no_ar',
   '(preco is null or area_em_m2 is null)', 'codigo_do_imovel, preco, area_em_m2', 'Falta completar o cadastro do imóvel.'),
] %}
with contas as (
  select
    0 as posicao_na_lista,
    'Cópia do CRM' as assunto,
    'Cada linha do CRM está aqui, igual em todas as colunas?' as o_que_conferimos,
    -- prova de mais de um dia e meio não vale: aparece como "não conferido"
    coalesce(sum(linhas_no_crm) filter (where conferido_em > now() - interval 36 hours), 0) as quantos_conferidos,
    coalesce(sum(linhas_diferentes), 0) as quantos_com_problema,
    'Compara todas as tabelas com o CRM logo depois da cópia, uma vez por dia. Diferente = não confie até a próxima cópia.' as o_que_significa,
    'select tabela, linhas_no_crm, linhas_aqui, linhas_diferentes, conferido_em from prata.stg_conferencia_da_copia;' as veja_quais
  from {{ ref('stg_conferencia_da_copia') }}
  union all
  select
    1, 'Anúncios', 'A última leitura dos sites é recente (5 dias ou menos)?', 1,
    (max(dia_coleta) < current_date - 5)::int,
    'Os sites são lidos toda segunda e quinta. Entre uma leitura e outra, um preço pode mudar no site e aqui não.',
    'select max(dia_da_coleta) as ultima_leitura from facil.anuncios_que_entraram_e_sairam;'
  from {{ ref('stg_coletas') }}
  {%- for assunto, pergunta, tabela, quais, problema, colunas, significa in perguntas %}
  union all
  select
    {{ loop.index + 1 }}, '{{ assunto }}', '{{ pergunta }}', count(*), count(*) filter (where {{ problema | replace('facil.visitas', ref('visitas') | string) }}),
    '{{ significa }}',
    '{{ ('select ' ~ colunas ~ ' from facil.' ~ tabela ~ ' where ' ~ quais ~ ' and ' ~ problema ~ ';') | replace("'", "''") }}'
  from {{ ref(tabela) }}
  where {{ quais }}
  {%- endfor %}
)
select
  assunto,
  o_que_conferimos,
  quantos_conferidos,
  quantos_com_problema,
  case
    when quantos_conferidos = 0 then 'não conferido'
    when quantos_com_problema = 0 then 'certo'
    -- cópia, leitura atrasada e horas fora de ordem são erro nosso; o resto vem de quem escreveu
    when assunto = 'Cópia do CRM' or starts_with(o_que_conferimos, 'A última leitura')
      or starts_with(o_que_conferimos, 'As horas') then 'ERRO NOSSO'
    else 'olhe antes de usar'
  end as resultado,
  o_que_significa,
  veja_quais,
  posicao_na_lista
from contas
order by posicao_na_lista
