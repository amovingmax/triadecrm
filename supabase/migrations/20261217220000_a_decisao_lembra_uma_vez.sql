-- =====================================================================
-- A decisão pedida pela IA avisa na hora e lembra UMA vez — só na Imova
-- (17/12/2026)
--
-- Pedido do usuário: "a IA está bastante dependente da gente pelos avisos;
-- esses avisos estão sendo enviados à equipe com muita frequência". Escolha
-- dele no mesmo dia: "1 aviso + 1 lembrete".
--
-- O QUE SE VIU (10 a 17/12): 19 decisões pedidas viraram 168 avisos
-- "Decisão para a IA" no celular. Cada decisão avisa os 4 admins e lembrava
-- aos 10, 30 e 60 minutos de expediente e depois de hora em hora até alguém
-- responder (20261130140000); duas de 16/12 à noite deram 28 avisos cada até
-- o meio-dia de 17/12.
--
-- AGORA: o aviso na hora (não muda) e um lembrete só, com 60 minutos de
-- expediente. `depois_a_cada` vai a 525.600 minutos de expediente (mais de
-- dois anos): na conta de `app.ia_decisao_lembrete_numero`, nunca chega o
-- segundo. A mensagem ao cliente com 2 h ("ainda estou verificando",
-- `cliente_min`) não muda. Só a configuração: nenhuma função muda.
--
-- Para mudar de novo, sem publicar nada:
--   update public.app_settings
--      set value = value || '{"minutos": [10, 30, 60], "depois_a_cada": 60}'::jsonb
--    where key = 'ia.decisao_lembrete';
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: a linha acima (os tempos de 30/11/2026).
-- =====================================================================

do $lembra$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O lembrete da decisão é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  update public.app_settings
     set value = coalesce(value, '{}'::jsonb) || '{"minutos": [60], "depois_a_cada": 525600}'::jsonb,
         description = 'A decisão que a IA pediu e ninguém respondeu, em minutos de expediente: quando os admins recebem cada lembrete (minutos), de quanto em quanto depois do último (depois_a_cada) e quando a IA diz ao cliente que ainda está verificando (cliente_min). Desde 17/12/2026, um lembrete só, com 60 min (depois_a_cada enorme).'
   where key = 'ia.decisao_lembrete';
  if not found then
    insert into public.app_settings (key, value, description)
    values ('ia.decisao_lembrete',
            '{"minutos": [60], "depois_a_cada": 525600, "cliente_min": 120}'::jsonb,
            'A decisão que a IA pediu e ninguém respondeu (17/12/2026): um lembrete só, com 60 min de expediente.');
  end if;
end $lembra$;
