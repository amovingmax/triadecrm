-- =====================================================================
-- Os modelos da retomada do 3º e do 7º dia — só na Imova (17/12/2026)
--
-- Pedido do dono ("Quero", 17/12/2026): a IA que atende chama de novo quem
-- esfriou também no 3º e no 7º dia. Fora da janela de 24 h o WhatsApp só
-- aceita modelo aprovado pela Meta, pago por envio (MARKETING, ~R$ 0,32), e a
-- Imova não tinha modelo para isso. Esta migração cria os dois no CRM; a
-- sincronização do worker-wa (`workers wa --sincronizar-modelos`) pede a
-- aprovação à Meta com os nomes `imv_retomada_dia3_v1` e `imv_retomada_dia7_v1`.
--
-- AS VARIÁVEIS são as que a retomada preenche sozinha (`app.ia_retomada_enviar`):
--   {{nome}}   primeiro nome do cliente, ou "tudo bem" sem nome
--              ("Olá, Mariana!" / "Olá, tudo bem!");
--   {{imovel}} o pedaço do imóvel de que falavam ("de Ponta Negra (código
--              AP0012)"), ou "que você estava vendo" sem imóvel definido.
-- Nenhuma no começo nem no fim do texto (a Meta recusa). Como a mensagem do
-- dia 1 (decisão de 25/11), termina no gancho, sem pergunta.
--
-- NADA SAI SÓ POR ESTA MIGRAÇÃO. A retomada continua com `dias` = [1]. Para
-- ligar, depois da aprovação, na tela da IA que atende (Retomada): dias 1, 3 e
-- 7, com IMV-RETOMADA-DIA3 no 3 e IMV-RETOMADA-DIA7 no 7.
--
-- KOMUNE: nada (a retomada é só da Imova).
--
-- COMO DESFAZER (no banco da Imova):
--   update public.message_templates set is_active = false
--    where template_code in ('IMV-RETOMADA-DIA3', 'IMV-RETOMADA-DIA7');
--   (e apagar os dois modelos no Gerenciador do WhatsApp da Meta)
-- =====================================================================

do $x$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A retomada é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;

  insert into public.message_templates (template_code, name, channel, category, segment, kind,
                                        language, body, variables, botoes, is_active, version)
  values
    ('IMV-RETOMADA-DIA3', 'Retomada da IA: 3º dia sem resposta', 'whatsapp'::app.channel,
     'marketing', 'GEN', 'retomada', 'pt_BR',
     'Olá, {{nome}}! Aqui é da Imova. Passando para saber se você ainda tem interesse no imóvel {{imovel}}. Se quiser, te mando mais fotos e detalhes ou combinamos uma visita.',
     '["imovel", "nome"]'::jsonb, '[]'::jsonb, true, 1),
    ('IMV-RETOMADA-DIA7', 'Retomada da IA: 7º dia sem resposta', 'whatsapp'::app.channel,
     'marketing', 'GEN', 'retomada', 'pt_BR',
     'Olá, {{nome}}! Aqui é da Imova. Lembrei de você por causa do imóvel {{imovel}}. Se ainda estiver procurando, me conta o que é mais importante para você que eu separo outras opções parecidas.',
     '["imovel", "nome"]'::jsonb, '[]'::jsonb, true, 1)
  on conflict (template_code) do nothing;
end
$x$;
