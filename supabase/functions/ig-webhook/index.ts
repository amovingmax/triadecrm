// =============================================================================
// TRIADE — `ig-webhook`: a porta de entrada do direct do Instagram.
//
// A mesma ordem do `wa-webhook`, em função separada para o WhatsApp não depender
// de nada daqui: corpo cru com teto, assinatura `X-Hub-Signature-256` em tempo
// constante, só então o JSON, e o Postgres grava. Sem segredo, recusa fechada.
//
// DOIS SEGREDOS POSSÍVEIS. A documentação da Meta diz "App Secret" sem dizer se é o
// do app ou o do produto Instagram (28/12/2026). `meta_ig_app_secret` é o do
// Instagram; `meta_ig_app_secret_do_app`, opcional, é o do app. Vale o que conferir.
//
// SEM FILA. O banco aplica na mesma transação e guarda o que veio; o que falhar é
// tentado de novo por `app.ig_rotina`. Foto e nome são buscados depois de responder
// à Meta, e a rotina repete o que não deu.
//
// NENHUMA RESPOSTA SAI DAQUI. Guia: docs/operacao/instagram-no-crm.md.
// =============================================================================

import { iguaisEmTempoConstante } from '../_compartilhado/assinatura.ts';
import { erro, exigirMetodo, json, registrar } from '../_compartilhado/http.ts';
import { resolverPendencias } from '../_compartilhado/instagram.ts';
import { rpcServico } from '../_compartilhado/postgrest.ts';
import { segredo, SegredoAusente } from '../_compartilhado/segredos.ts';
import { assinarComoMeta } from '../wa-webhook/assinatura-meta.ts';
import { extrairDoDirect } from './extrair.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const TAMANHO_MAXIMO = 1024 * 1024;
const RECUSA = 'Chamada recusada: assinatura ausente ou inválida.';

async function segredosDaAssinatura(): Promise<string[]> {
  const achados: string[] = [];
  for (const nome of ['meta_ig_app_secret', 'meta_ig_app_secret_do_app']) {
    try {
      achados.push((await segredo(nome)).trim());
    } catch (e) {
      if (!(e instanceof SegredoAusente)) throw e;
    }
  }
  return achados;
}

/** Depois de responder à Meta: ela espera pouco e não tem nada a ver com a foto. */
function depois(tarefa: Promise<unknown>): void {
  const segura = tarefa.catch((e) =>
    registrar('aviso', { funcao: 'ig-webhook', depois: e instanceof Error ? e.message.slice(0, 200) : 'erro' }),
  );
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(segura);
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const token = url.searchParams.get('hub.verify_token');
    let esperado: string;
    try {
      esperado = (await segredo('meta_ig_verify_token')).trim();
    } catch (e) {
      return erro(503, 'integracao_nao_configurada', 'O direct do Instagram ainda não está configurado.', e);
    }
    if (
      url.searchParams.get('hub.mode') !== 'subscribe' ||
      token === null ||
      !iguaisEmTempoConstante(token, esperado)
    ) {
      registrar('erro', { funcao: 'ig-webhook', recusa: 'handshake' });
      return json({ ok: false, codigo: 'handshake_invalido', mensagem: RECUSA }, 401);
    }
    return new Response(url.searchParams.get('hub.challenge') ?? '', {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const metodo = exigirMetodo(req, ['GET', 'POST']);
  if (metodo) return metodo;

  if (Number(req.headers.get('content-length') ?? '0') > TAMANHO_MAXIMO) {
    return erro(413, 'corpo_grande_demais', 'O lote enviado é grande demais.');
  }
  let corpoCru: string;
  try {
    corpoCru = await req.text();
  } catch (e) {
    return erro(400, 'corpo_ilegivel', 'Não consegui ler o corpo da chamada.', e);
  }
  if (corpoCru.length > TAMANHO_MAXIMO) {
    return erro(413, 'corpo_grande_demais', 'O lote enviado é grande demais.');
  }

  let chaves: string[];
  try {
    chaves = await segredosDaAssinatura();
  } catch (e) {
    return erro(500, 'falha_ao_ler_segredo', 'Não consegui conferir a chamada agora.', e);
  }
  if (chaves.length === 0) {
    return erro(503, 'integracao_nao_configurada', 'O direct do Instagram ainda não está configurado.');
  }
  const recebida = req.headers.get('x-hub-signature-256') ?? '';
  let confere = false;
  for (const chave of chaves) {
    if (iguaisEmTempoConstante(await assinarComoMeta(chave, corpoCru), recebida)) confere = true;
  }
  if (!confere) {
    registrar('erro', { funcao: 'ig-webhook', recusa: recebida === '' ? 'assinatura_ausente' : 'assinatura_invalida' });
    return json({ ok: false, codigo: 'assinatura_invalida', mensagem: RECUSA }, 401);
  }

  let corpo: unknown;
  try {
    corpo = JSON.parse(corpoCru);
  } catch (e) {
    return erro(400, 'json_invalido', 'O corpo assinado não é um JSON válido.', e);
  }
  const { itens, ignorados } = extrairDoDirect(corpo);
  if (itens.length === 0) {
    registrar('info', { funcao: 'ig-webhook', itens: 0, ignorados });
    return json({ ok: true, itens: 0 });
  }

  // Corpo igual tem assinatura igual: a reentrega da Meta cai na mesma linha.
  const entrega = recebida.slice('sha256='.length);
  try {
    const r = await rpcServico<{ duplicado: boolean; feitos?: unknown; erros?: unknown[] }>('ig_webhook_receber', {
      p_assinatura: entrega,
      p_itens: itens,
      p_corpo: corpo,
    });
    registrar(r.erros?.length ? 'erro' : 'info', {
      funcao: 'ig-webhook',
      entrega: entrega.slice(0, 12),
      itens: itens.length,
      ignorados,
      duplicado: r.duplicado,
      feitos: r.feitos,
      erros: r.erros,
    });
    if (!r.duplicado) depois(resolverPendencias());
    return json({ ok: true, itens: itens.length, duplicado: r.duplicado });
  } catch (e) {
    // 500 é o certo: a Meta reentrega por até 36 h, e reentregar não duplica nada.
    return erro(500, 'falha_ao_gravar', 'Recebi o lote mas não consegui gravar. Reenvie em alguns minutos.', e);
  }
});
