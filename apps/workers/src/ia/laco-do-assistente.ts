/**
 * O laço do Assistente Imova: a fila própria, ao lado do laço de quem atende o cliente.
 *
 * Roda no mesmo processo do worker-ai e com as mesmas chaves, mas **não encosta no laço dos
 * clientes**: lê outra fila (`assistente_jobs`), tem ritmo próprio (o admin está olhando a
 * tela) e nenhum erro dele sobe. Se o banco sai do ar, ele espera e tenta de novo; quem
 * decide derrubar o worker continua sendo só a fila dos clientes.
 *
 * Um pedido por vez: hoje são poucos admins, e a tela só deixa um pedido em andamento por chat.
 */
import type { ClienteDoBanco } from '../fila/esteira';
import type { Logger } from '../lib/log';

import { tratarPedidoDoAssistente } from './assistente';
import type { ContextoDaIa } from './execucao';
import { FILAS_DA_IA, concluirDaIa, falharDaIa, lerFilaDaIa } from './fila';

const DESCANSO_MS = 2_000;
const DEPOIS_DE_ERRO_MS = 15_000;

function esperar(ms: number, parada: AbortSignal): Promise<void> {
  return new Promise((resolva) => {
    if (parada.aborted) {
      resolva();
      return;
    }
    const fim = (): void => {
      clearTimeout(relogio);
      parada.removeEventListener('abort', fim);
      resolva();
    };
    const relogio = setTimeout(fim, ms);
    parada.addEventListener('abort', fim, { once: true });
  });
}

export async function rodarAssistente(argumentos: {
  readonly contexto: ContextoDaIa;
  readonly cliente: ClienteDoBanco;
  readonly logger: Logger;
  readonly umaVez: boolean;
  readonly parada: AbortSignal;
  readonly descansoMs?: number;
  readonly depoisDeErroMs?: number;
}): Promise<{ readonly tratados: number; readonly custoUsd: number }> {
  const { contexto, cliente, logger, umaVez, parada } = argumentos;
  const contagem = { tratados: 0, custoUsd: 0 };
  let avisou = false;

  while (!parada.aborted) {
    let lidas: number;
    try {
      const mensagens = await lerFilaDaIa(cliente, 1, FILAS_DA_IA.assistente);
      lidas = mensagens.length;
      avisou = false;
      for (const m of mensagens) {
        const chave = typeof m.mensagem.chave === 'string' ? m.mensagem.chave : `msg:${m.msg_id}`;
        try {
          const r = await tratarPedidoDoAssistente(contexto, m.mensagem);
          await concluirDaIa(cliente, m.msg_id, chave, FILAS_DA_IA.assistente);
          if (r.feito) contagem.tratados += 1;
          contagem.custoUsd += r.custoUsd ?? 0;
        } catch (erro) {
          // Só o banco chega aqui: a volta da fila encontra o pedido "pensando" e o encerra.
          await falharDaIa(
            cliente,
            m.msg_id,
            chave,
            erro instanceof Error ? erro.message : String(erro),
            FILAS_DA_IA.assistente,
          );
        }
      }
    } catch (erro) {
      // Uma linha de log por queda, e não uma a cada tentativa.
      if (!avisou) {
        logger.warn('o assistente não leu a fila dele; tenta de novo', {
          erro: erro instanceof Error ? erro.message.slice(0, 300) : String(erro),
        });
        avisou = true;
      }
      if (umaVez) break;
      await esperar(argumentos.depoisDeErroMs ?? DEPOIS_DE_ERRO_MS, parada);
      continue;
    }
    if (lidas > 0) continue;
    if (umaVez) break;
    await esperar(argumentos.descansoMs ?? DESCANSO_MS, parada);
  }
  return contagem;
}
