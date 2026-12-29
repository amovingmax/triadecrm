// =============================================================================
// TRIADE — `google-agenda`: a pessoa liga e desliga o próprio Google Agenda (só na Imova).
//
//   POST {acao: 'ligar'}      com a sessão dela → o endereço do Google para onde ir;
//   GET  ?code&state          a volta do Google → guarda a chave, cria a agenda "Imova" e
//                             manda a pessoa para a página pública de resultado do CRM;
//   POST {acao: 'desligar'}   com a sessão dela → apaga a agenda "Imova" e esquece a chave.
//
// Quem é a pessoa sai do Postgres, com a sessão dela (`google_agenda_pedir`); na volta, do
// bilhete assinado (`criarEstado`). Por isso verify_jwt = false: o Google chama sem sessão.
//
// Guia: docs/operacao/google-agenda-pessoal.md.
// =============================================================================

import {
  copiar,
  desligar,
  enderecoDoConsentimento,
  ligar,
  pessoaDoEstado,
  RecusaDoGoogle,
} from '../_compartilhado/google-agenda.ts';
import { erro, exigirMetodo, json, preflight, registrar } from '../_compartilhado/http.ts';
import { ErroDeBanco, rpcDoUsuario, rpcServico } from '../_compartilhado/postgrest.ts';
import { SegredoAusente } from '../_compartilhado/segredos.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

type Enderecos = { funcao_url: string | null; crm_url: string | null };

/** `…/functions/v1/google-agenda`: tem de ser igual, letra por letra, ao cadastrado no Google. */
async function lerEnderecos(): Promise<{ volta: string; crm: string }> {
  const e = await rpcServico<Enderecos | null>('google_agenda_enderecos');
  if (!e?.funcao_url || !e.crm_url) throw new SegredoAusente("app_settings['google.agenda']");
  return { volta: `${e.funcao_url.replace(/\/+$/, '')}/google-agenda`, crm: e.crm_url.replace(/\/+$/, '') };
}

async function voltaDoGoogle(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const { volta, crm } = await lerEnderecos();
  const ir = (resultado: string): Response =>
    new Response(null, {
      status: 303,
      headers: { Location: `${crm}/auth/google-agenda?resultado=${resultado}`, 'Cache-Control': 'no-store' },
    });

  if (q.get('error')) return ir('recusada');
  const pessoa = await pessoaDoEstado(q.get('state'));
  const codigo = q.get('code');
  if (!pessoa || !codigo) return ir('vencida');

  try {
    const resultado = await ligar(pessoa, codigo, volta);
    if (resultado === 'ligada') {
      // O que já está marcado vai agora, sem esperar o próximo minuto; se cair, o cron repete.
      const primeira = copiar(pessoa).catch((e) => registrar('aviso', { funcao: 'google-agenda', interno: String(e) }));
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(primeira);
      else await primeira;
    }
    return ir(resultado);
  } catch (e) {
    registrar('erro', { funcao: 'google-agenda', pessoa, interno: e instanceof Error ? e.message : String(e) });
    // A mesma página recarregada: o código do Google só vale uma vez.
    if (e instanceof RecusaDoGoogle && e.semAcesso) return ir('vencida');
    return ir('falhou');
  }
}

async function pedidoDaPessoa(req: Request): Promise<Response> {
  const autorizacao = req.headers.get('authorization');
  if (!autorizacao) return erro(401, 'sem_sessao', 'Sua sessão expirou. Entre de novo.');
  const { acao } = (await req.json().catch(() => ({}))) as { acao?: unknown };
  if (acao !== 'ligar' && acao !== 'desligar') return erro(400, 'pedido_invalido', 'Diga se é para ligar ou desligar.');

  let pessoa: string;
  try {
    pessoa = await rpcDoUsuario<string>('google_agenda_pedir', {}, autorizacao);
  } catch (e) {
    if (e instanceof ErroDeBanco && e.status === 401) {
      return erro(401, 'sem_sessao', 'Sua sessão expirou. Entre de novo.', e);
    }
    if (e instanceof ErroDeBanco && e.status === 403) {
      return erro(403, 'sem_permissao', 'Seu perfil não usa a Agenda.', e);
    }
    throw e;
  }

  if (acao === 'ligar') {
    const { volta } = await lerEnderecos();
    return json({ ok: true, url: await enderecoDoConsentimento(pessoa, volta) });
  }
  try {
    return json({ ok: true, ...(await desligar(pessoa)) });
  } catch (e) {
    if (e instanceof RecusaDoGoogle) {
      return erro(502, 'google_fora', 'O Google não respondeu. Tente de novo em um minuto.', e, { pessoa });
    }
    throw e;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const pre = preflight(req);
  if (pre) return pre;
  const metodo = exigirMetodo(req, ['GET', 'POST']);
  if (metodo) return metodo;
  try {
    return req.method === 'GET' ? await voltaDoGoogle(req) : await pedidoDaPessoa(req);
  } catch (e) {
    if (e instanceof SegredoAusente) {
      return erro(503, 'integracao_nao_configurada', 'O Google Agenda ainda não foi liberado para a Imova.', e);
    }
    return erro(500, 'falha', 'Não consegui falar com o Google agora. Tente de novo.', e);
  }
});
