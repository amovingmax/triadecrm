// =============================================================================
// TRIADE — `ig-rotina`: busca na Meta o que falta do direct do Instagram.
//
// Quem chama é o banco (`app.ig_rotina`, pg_cron, de minuto em minuto, só quando há
// o que fazer). O pedido não diz nada: O QUE fazer sai de `public.ig_pendencias`.
// Por isso não precisa de segredo de quem chama (verify_jwt = false): repetir o
// pedido não busca nem renova nada que já não estivesse na vez, e a resposta só
// conta quantas coisas foram feitas.
//
// Guia: docs/operacao/instagram-no-crm.md.
// =============================================================================

import { erro, exigirMetodo, json, preflight, registrar } from '../_compartilhado/http.ts';
import { resolverPendencias } from '../_compartilhado/instagram.ts';
import { SegredoAusente } from '../_compartilhado/segredos.ts';

Deno.serve(async (req: Request): Promise<Response> => {
  const pre = preflight(req);
  if (pre) return pre;
  const metodo = exigirMetodo(req, ['POST']);
  if (metodo) return metodo;
  try {
    const feitas = await resolverPendencias();
    registrar('info', { funcao: 'ig-rotina', feitas });
    return json({ ok: true, feitas });
  } catch (e) {
    if (e instanceof SegredoAusente) {
      return erro(503, 'integracao_nao_configurada', 'O Instagram ainda não está ligado ao CRM.', e);
    }
    return erro(500, 'falha_na_rotina', 'A rotina do Instagram falhou.', e);
  }
});
