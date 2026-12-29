// =============================================================================
// TRIADE — `google-agenda-rotina`: leva as visitas e reuniões ao Google Agenda de cada um.
//
// Quem chama é o banco (`app.google_agenda_rotina`, pg_cron, de minuto em minuto, só quando
// há diferença). O pedido não diz nada: O QUE gravar e apagar sai de
// `public.google_agenda_pendencias`. Por isso não precisa de segredo de quem chama
// (verify_jwt = false): repetir o pedido não faz nada que já não estivesse na vez.
//
// Guia: docs/operacao/google-agenda-pessoal.md.
// =============================================================================

import { copiar } from '../_compartilhado/google-agenda.ts';
import { erro, exigirMetodo, json, preflight, registrar } from '../_compartilhado/http.ts';
import { SegredoAusente } from '../_compartilhado/segredos.ts';

Deno.serve(async (req: Request): Promise<Response> => {
  const pre = preflight(req);
  if (pre) return pre;
  const metodo = exigirMetodo(req, ['POST']);
  if (metodo) return metodo;
  try {
    const feito = await copiar();
    registrar('info', { funcao: 'google-agenda-rotina', ...feito });
    return json({ ok: true, ...feito });
  } catch (e) {
    if (e instanceof SegredoAusente) {
      return erro(503, 'integracao_nao_configurada', 'O Google Agenda ainda não está ligado ao CRM.', e);
    }
    return erro(500, 'falha_na_rotina', 'A cópia para o Google Agenda falhou.', e);
  }
});
