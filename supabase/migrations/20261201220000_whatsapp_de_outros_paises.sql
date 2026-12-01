-- =====================================================================
-- WhatsApp de outros países (01/12/2026)
-- =====================================================================
-- Pedido: "o CRM só aceita WhatsApp no padrão de números brasileiros, porém é
-- necessário que ele aceite todos os padrões de números; mesmo que seja de outro
-- país, a gente deve conseguir cadastrar e falar com eles."
--
-- Onde travava: `app.normalize_phone_br` só devolvia `+55…`. O gatilho de
-- `organizations` e o de `contacts` recusam o que ela não reconhece (23514), e
-- `quick_create_organization` responde `telefone_invalido`. A conversa já aceitava
-- qualquer país (`conversations.peer_phone_e164` confere `^\+[1-9][0-9]{7,14}$`), e
-- o envio pela Cloud API também: o bloqueio era só no cadastro.
--
-- A regra nova, uma frase: **com "+" na frente e um código de país que não é o 55, o
-- número vale como veio** (E.164: o código do país e o número, de 8 a 15 dígitos no
-- total). Sem o "+", nada muda: continua a regra do Brasil (DDD 84 por padrão, nono
-- dígito, DDD da Anatel), porque é assim que o time digita o número daqui.
--
-- Por que o "+" decide, e não o tamanho: "33 6 95 38 68 29" (França sem o "+") tem
-- 11 dígitos e começa num DDD válido (33, Minas). Sem um sinal, o CRM não tem como
-- saber se é Minas com um dígito errado ou a França. O "+" é o sinal que o mundo
-- inteiro usa para "aqui começa o código do país"; o `telefoneDoCartao` das
-- Conversas já seguia a mesma regra.
--
-- O nome da função fica (`_br`): ela é chamada por 36 migrações e pelos workers, e
-- trocar o nome não muda o que ela faz. O comentário diz a regra nova.
--
-- Quem ganha de uma vez, sem mexer em mais nada: o cadastro rápido, a ficha, as
-- pessoas ligadas ao parceiro, a importação, o disparo por planilha, a API e a
-- busca por telefone. Os números que já estão gravados (todos `+55…`) dão o mesmo
-- resultado: entram pelo caminho do Brasil, como antes.
--
-- Fica de fora, de propósito: a LIGAÇÃO pelo navegador (Twilio) continua só para
-- números do Brasil (`^\+55` nas funções de ligar). Ligar para fora tem outra tarifa
-- e outra liberação na Twilio; é outra mudança.

create or replace function app.normalize_phone_br(p text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d = '' then
    return null;
  end if;

  -- NOVO (01/12/2026): número de outro país. O "+" vem antes do primeiro dígito
  -- ("+33 6 95…", "(+351) 912…") e o código não é o 55. Vale como veio, desde que
  -- caiba no E.164: começa em 1–9 e tem de 8 a 15 dígitos, a mesma regra de
  -- `conversations.peer_phone_e164`. Com "+55" segue a regra do Brasil, abaixo.
  if p ~ '^[^0-9]*\+' and left(d, 2) <> '55' then
    if d ~ '^[1-9][0-9]{7,14}$' then
      return '+' || d;
    end if;
    return null;
  end if;

  -- DDI 55 (+55 84 ..., 0055 84 ...). Só quando sobra um número completo com DDD,
  -- para não confundir com o DDD 55 (RS) de um número já sem DDI.
  if left(d, 4) = '0055' and length(d) >= 14 then
    d := substr(d, 5);
  elsif left(d, 2) = '55' and length(d) >= 12 then
    d := substr(d, 3);
  end if;

  -- 0 de operadora / discagem nacional (0 84 99999 9999, 021 84 ...).
  if left(d, 1) = '0' and length(d) in (11, 12) then
    d := substr(d, 2);
  elsif left(d, 1) = '0' and length(d) in (13, 14) then   -- 0 + código de operadora (2 díg.) + DDD + número
    d := substr(d, 4);
  end if;

  -- Sem DDD: número local de Natal/Grande Natal (DDD 84).
  if length(d) in (8, 9) then
    d := '84' || d;
  end if;

  -- Celular antigo de 8 dígitos (6xxx-xxxx a 9xxx-xxxx) recebe o nono dígito.
  if length(d) = 10 and substr(d, 3, 1) between '6' and '9' then
    d := substr(d, 1, 2) || '9' || substr(d, 3);
  end if;

  -- Validação final: DDD da Anatel, celular 11 dígitos começando em 9, fixo 10
  -- dígitos começando em 2–5.
  if length(d) not in (10, 11) then
    return null;
  end if;
  if not app.ddd_br_valido(substr(d, 1, 2)) then
    return null;
  end if;
  if length(d) = 11 and substr(d, 3, 1) <> '9' then
    return null;
  end if;
  if length(d) = 10 and substr(d, 3, 1) not between '2' and '5' then
    return null;
  end if;

  return '+55' || d;
end $$;
comment on function app.normalize_phone_br(text) is
  'Telefone em qualquer formato -> E.164; NULL se inválido (RF-BAS-05). Com "+" e código de país diferente de 55: vale como veio (8 a 15 dígitos, desde 01/12/2026). Sem o "+" ou com +55: regra do Brasil, DDD 84 padrão, insere o 9 em celular antigo, DDD validado contra a numeração da Anatel (app.ddd_br_valido).';
