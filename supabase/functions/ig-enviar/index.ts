// =============================================================================
// TRIADE — `ig-enviar`: a resposta que uma PESSOA escreveu no CRM sai pelo direct.
//
// Quem é a pessoa e se pode mandar (perfil, janela de 24 h, quem pediu para parar,
// tamanho, CPF) sai do Postgres, com a sessão dela (`ig_enviar_preparar`). Só então
// a Meta é chamada, UMA vez: sem resposta da Meta não se tenta de novo sozinho,
// porque a mensagem pode ter saído. Se saiu, o eco do webhook corrige a linha.
// =============================================================================

import { erro, exigirMetodo, json, preflight, registrar } from '../_compartilhado/http.ts';
import { erroDaMeta, pedirAoInstagram, type RespostaDaMeta } from '../_compartilhado/instagram.ts';
import { ErroDeBanco, rpcDoUsuario, rpcServico } from '../_compartilhado/postgrest.ts';
import { SegredoAusente } from '../_compartilhado/segredos.ts';

type Preparo = {
  ok: boolean;
  motivo?: string;
  repetido?: boolean;
  situacao?: string;
  mensagem_id?: string;
  para?: string;
  texto?: string;
};

const RECUSAS: Record<string, string> = {
  sem_permissao: 'Seu perfil não responde pelo CRM.',
  conversa_desconhecida: 'Esta conversa não existe mais.',
  texto_vazio: 'Escreva a mensagem.',
  texto_longo: 'A mensagem passou do tamanho que o Instagram aceita. Divida em duas.',
  tem_cpf: 'A mensagem tem um CPF. Tire o número e mande de novo.',
  pediu_para_parar: 'Esta pessoa pediu para não receber mensagens.',
  janela_fechada: 'Passaram 24 horas desde a última mensagem da pessoa. O Instagram só libera quando ela escrever de novo.',
};

/** A frase para quem atende. O código fica no log. */
function fraseDaRecusa(r: RespostaDaMeta): string {
  const { codigo } = erroDaMeta(r);
  if (codigo === 190) return 'O Instagram desconectou do CRM. Avise quem cuida dos Ajustes.';
  if (codigo === 10) return 'O Instagram não deixa mais responder esta conversa pelo CRM.';
  if (codigo === 4 || codigo === 613 || r.status === 429) return 'Muitas mensagens de uma vez. Espere um minuto.';
  return 'O Instagram não aceitou a mensagem.';
}

Deno.serve(async (req: Request): Promise<Response> => {
  const pre = preflight(req);
  if (pre) return pre;
  const metodo = exigirMetodo(req, ['POST']);
  if (metodo) return metodo;
  const autorizacao = req.headers.get('authorization');
  if (!autorizacao) return erro(401, 'sem_sessao', 'Sua sessão expirou. Entre de novo.');

  let pedido: { conversa_id?: unknown; texto?: unknown; pedido_id?: unknown };
  try {
    const cru = await req.text();
    if (cru.length > 16 * 1024) return erro(413, 'texto_longo', RECUSAS.texto_longo);
    pedido = JSON.parse(cru);
  } catch (e) {
    return erro(400, 'json_invalido', 'O pedido não é um JSON válido.', e);
  }

  let preparo: Preparo;
  try {
    preparo = await rpcDoUsuario<Preparo>(
      'ig_enviar_preparar',
      { p_conversa: pedido.conversa_id, p_texto: pedido.texto, p_pedido: pedido.pedido_id },
      autorizacao,
    );
  } catch (e) {
    if (e instanceof ErroDeBanco && (e.status === 401 || e.status === 403)) {
      return erro(401, 'sem_sessao', 'Sua sessão expirou. Entre de novo.', e);
    }
    return erro(500, 'falha_ao_conferir', 'Não consegui mandar agora. Tente de novo.', e);
  }
  if (!preparo.ok) {
    const motivo = preparo.motivo ?? 'sem_permissao';
    return erro(409, motivo, RECUSAS[motivo] ?? 'Não consegui mandar agora. Tente de novo.');
  }
  if (preparo.repetido) {
    return json({ ok: preparo.situacao !== 'failed', repetido: true, mensagem_id: preparo.mensagem_id });
  }

  const concluir = (mid: string | null, motivo: string | null) =>
    rpcServico('ig_enviar_concluir', { p_mensagem: preparo.mensagem_id, p_mid: mid, p_erro: motivo });

  let r: RespostaDaMeta;
  try {
    r = await pedirAoInstagram('me/messages', {
      metodo: 'POST',
      corpo: { recipient: { id: preparo.para }, message: { text: preparo.texto } },
    });
  } catch (e) {
    if (e instanceof SegredoAusente) {
      const frase = 'O Instagram ainda não está ligado ao CRM.';
      await concluir(null, frase);
      return erro(503, 'integracao_nao_configurada', frase, e);
    }
    const frase = 'O Instagram não confirmou. Confira lá antes de mandar de novo.';
    await concluir(null, frase);
    return erro(504, 'sem_confirmacao', frase, e);
  }

  const mid = typeof r.corpo.message_id === 'string' ? r.corpo.message_id : null;
  if (!r.ok || mid === null) {
    const frase = fraseDaRecusa(r);
    registrar('erro', { funcao: 'ig-enviar', mensagem: preparo.mensagem_id, meta: erroDaMeta(r) });
    await concluir(null, frase);
    return json({ ok: false, codigo: 'meta_recusou', mensagem: frase }, 502);
  }
  await concluir(mid, null);
  return json({ ok: true, mensagem_id: preparo.mensagem_id });
});
