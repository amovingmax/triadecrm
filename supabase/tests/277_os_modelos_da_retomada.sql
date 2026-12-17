-- =====================================================================
-- pgTAP — Os modelos da retomada do 3º e do 7º dia (migração 20261217233000)
--
-- Prova que os dois modelos existem (na Imova), usam só as variáveis que a
-- retomada preenche, não começam nem terminam em variável, entram na lista
-- que vai à Meta com o nome esperado e que a retomada continua só no dia 1.
-- =====================================================================
begin;
select plan(9);

select is((select count(*)::int from public.message_templates
            where template_code in ('IMV-RETOMADA-DIA3', 'IMV-RETOMADA-DIA7')
              and is_active and category = 'marketing' and channel = 'whatsapp'::app.channel),
          case when (select i.empresa from app.identidade i) = 'komune' then 0 else 2 end,
          'os dois modelos existem, ligados e de marketing (na KOMUNE, nenhum)');

select ok(coalesce(bool_and(app.modelo_variaveis(body) <@ array['nome', 'imovel', 'saudacao']), true),
          'só variáveis que a retomada preenche')
  from public.message_templates where template_code like 'IMV-RETOMADA-DIA%';

select ok(coalesce(bool_and(body !~ '^\s*\{\{' and body !~ '\}\}\s*$'), true),
          'nenhum começa nem termina em variável (a Meta recusa)')
  from public.message_templates where template_code like 'IMV-RETOMADA-DIA%';

select ok(coalesce(bool_and(body !~ '\?\s*$'), true),
          'terminam no gancho, sem pergunta (decisão de 25/11)')
  from public.message_templates where template_code like 'IMV-RETOMADA-DIA%';

select is((select app.modelo_renderizar(body, '{"nome": "Mariana", "imovel": "de Ponta Negra (código AP0012)"}'::jsonb)
             from public.message_templates where template_code = 'IMV-RETOMADA-DIA3'),
          case when (select i.empresa from app.identidade i) = 'komune' then null
               else 'Olá, Mariana! Aqui é da Imova. Passando para saber se você ainda tem interesse no imóvel de Ponta Negra (código AP0012). Se quiser, te mando mais fotos e detalhes ou combinamos uma visita.' end,
          'o 3º dia, preenchido');

select is((select app.modelo_renderizar(body, '{"nome": "tudo bem", "imovel": "que você estava vendo"}'::jsonb)
             from public.message_templates where template_code = 'IMV-RETOMADA-DIA7'),
          case when (select i.empresa from app.identidade i) = 'komune' then null
               else 'Olá, tudo bem! Aqui é da Imova. Lembrei de você por causa do imóvel que você estava vendo. Se ainda estiver procurando, me conta o que é mais importante para você que eu separo outras opções parecidas.' end,
          'o 7º dia, sem nome nem imóvel');

select is((select count(*)::int from jsonb_array_elements(public.wa_modelos_para_meta()) m
            where m ->> 'nome_sugerido' in ('imv_retomada_dia3_v1', 'imv_retomada_dia7_v1')
              and m ->> 'categoria' = 'MARKETING'),
          case when (select i.empresa from app.identidade i) = 'komune' then 0 else 2 end,
          'vão à Meta como imv_retomada_dia3_v1 e imv_retomada_dia7_v1, MARKETING');

select is(app.ia_retomada_dias(app.ia_retomada_config()), array[1],
          'a retomada continua só no dia 1: nada sai antes de alguém escolher os modelos na tela');

select is(app.ia_retomada_config() -> 'modelos', '{}'::jsonb, 'nenhum modelo escolhido ainda');

select * from finish();
rollback;
