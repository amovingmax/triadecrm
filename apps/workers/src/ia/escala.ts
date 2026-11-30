/**
 * A escala do worker de IA: quantas tarefas da fila rodam ao mesmo tempo (30/11/2026).
 *
 * Pedido do dono da Imova: "o agente corretor deve conseguir falar com mais de um
 * cliente simultaneamente". Até aqui o worker lia até três tarefas e fazia uma de cada
 * vez: o segundo cliente esperava a resposta do primeiro e as tarefas internas que
 * estivessem na frente (ler a conversa, dar nota ao dia...).
 *
 * ## As regras
 *
 *   1. Até `vagas` tarefas ao mesmo tempo.
 *   2. Na mesma conversa, UMA por vez e na ordem da fila: o cliente nunca recebe duas
 *      respostas cruzadas. O banco também protege (`app.ia_atendente_dizer` trava a
 *      conversa e recusa resposta velha ou repetida); aqui nem se chega a pagar por ela.
 *   3. Tarefa interna (sem cliente esperando a resposta) ocupa no máximo `internas`
 *      vagas. As outras ficam para quem espera.
 *   4. O worker lê adiante, mas pouco (`lerAte`): o que ele lê fica invisível na fila
 *      por 5 minutos. O que esperou demais (`validadeMs`) é largado sem rodar e a fila
 *      entrega de novo; rodar depois disso seria arriscar pagar duas vezes. Largar não
 *      gasta tentativa, que só conta em `esteira_fila_falhar`.
 *   5. Na parada, tudo o que já foi lido termina, com todas as vagas abertas para caber
 *      no `kill_timeout`. Se o banco sai do ar, nada novo começa, o que está rodando
 *      termina e o erro sobe (o Fly religa o worker).
 *
 * Só a Imova roda em paralelo. Na KOMUNE, e quando o banco não diz de quem é, a escala é
 * a de antes: lê três, faz as três na ordem, lê de novo.
 *
 * O freio do orçamento é conferido antes de cada chamada. Com N tarefas juntas, até N
 * podem passar por ele antes de a primeira ser contada: no limite, o gasto passa do teto
 * pelo custo dessas poucas chamadas (frações de centavo a poucos centavos de dólar).
 */
import type { Logger } from '../lib/log';

import type { MensagemDaFila } from './fila';

export interface Escala {
  /** Tarefas ao mesmo tempo. */
  readonly vagas: number;
  /** Quantas das vagas as tarefas internas podem ocupar. */
  readonly internas: number;
  /** Só lê mais da fila com até tantas tarefas em mãos (rodando ou esperando a vez). */
  readonly lerAte: number;
  /** Depois de tanto tempo esperando a vez, a tarefa é largada. `null`: nunca. */
  readonly validadeMs: number | null;
}

/** Como sempre foi. */
export const ESCALA_UMA_POR_VEZ: Escala = { vagas: 1, internas: 1, lerAte: 0, validadeMs: null };

/** 150 s de espera mais os 120 s do limite de uma chamada cabem nos 300 s da fila. */
export const ESCALA_DA_IMOVA: Escala = { vagas: 5, internas: 2, lerAte: 12, validadeMs: 150_000 };

export function escalaDaEmpresa(empresa: string | null | undefined): Escala {
  return empresa === 'imova' ? ESCALA_DA_IMOVA : ESCALA_UMA_POR_VEZ;
}

/**
 * As tarefas em que há um cliente esperando a resposta. A retomada não está aqui: ela
 * fala com o cliente, mas ninguém a espera.
 */
const COM_CLIENTE_ESPERANDO: ReadonlySet<unknown> = new Set(['draft_reply', 'responder_decisao']);

/** A conversa da tarefa. Tarefa sem conversa não espera nenhuma outra. */
function assuntoDa(mensagem: MensagemDaFila): string {
  const conversa = mensagem.mensagem.conversation_id;
  return typeof conversa === 'string' && conversa !== ''
    ? `conversa:${conversa.toLowerCase()}`
    : `msg:${mensagem.msg_id}`;
}

interface Item {
  readonly mensagem: MensagemDaFila;
  readonly assunto: string;
  readonly interna: boolean;
  readonly lidaEm: number;
}

export async function rodarEscala(argumentos: {
  readonly escala: Escala;
  readonly porLeitura: number;
  readonly descansoMs: number;
  /** Esvazia a fila e sai, em vez de ficar ligado. */
  readonly umaVez: boolean;
  readonly parada: AbortSignal;
  readonly ler: (quantidade: number) => Promise<readonly MensagemDaFila[]>;
  /** Faz a tarefa e a conclui (ou falha) na fila. Só rejeita se nem isso der. */
  readonly tratar: (mensagem: MensagemDaFila) => Promise<void>;
  readonly depoisDeLer: (lidas: number) => Promise<void>;
  readonly logger: Logger;
  readonly agora?: () => number;
}): Promise<void> {
  const { escala, parada, logger } = argumentos;
  const agora = argumentos.agora ?? Date.now;

  const esperando: Item[] = [];
  const rodando = new Set<Promise<void>>();
  const ocupados = new Set<string>();
  let internasRodando = 0;
  let fatal: { readonly erro: unknown } | null = null;
  let acordar: (() => void) | null = null;

  const emMaos = (): number => esperando.length + rodando.size;

  /** Espera até `descansoMs`, ou até uma tarefa terminar ou a parada ser pedida. */
  const descansar = (): Promise<void> =>
    new Promise((resolva) => {
      if (parada.aborted) {
        resolva();
        return;
      }
      const fim = (): void => {
        clearTimeout(relogio);
        parada.removeEventListener('abort', fim);
        acordar = null;
        resolva();
      };
      const relogio = setTimeout(fim, argumentos.descansoMs);
      parada.addEventListener('abort', fim, { once: true });
      acordar = fim;
    });

  const comecar = (item: Item): void => {
    ocupados.add(item.assunto);
    if (item.interna) internasRodando += 1;
    const tarefa: Promise<void> = (async () => {
      try {
        await argumentos.tratar(item.mensagem);
      } catch (erro) {
        fatal ??= { erro };
      }
    })().then(() => {
      rodando.delete(tarefa);
      ocupados.delete(item.assunto);
      if (item.interna) internasRodando -= 1;
      comecarOQueDer();
      acordar?.();
    });
    rodando.add(tarefa);
  };

  const comecarOQueDer = (): void => {
    if (fatal !== null) return;
    const limiteDeInternas = parada.aborted ? escala.vagas : escala.internas;
    // O assunto de quem ficou esperando também segura os seguintes: a ordem da conversa.
    const segurados = new Set(ocupados);
    let i = 0;
    while (i < esperando.length && rodando.size < escala.vagas) {
      const item = esperando[i] as Item;
      if (escala.validadeMs !== null && agora() - item.lidaEm > escala.validadeMs) {
        esperando.splice(i, 1);
        logger.warn('tarefa largada: esperou demais a vez, e a fila entrega de novo', {
          proposito: item.mensagem.mensagem.purpose,
          msg_id: item.mensagem.msg_id,
        });
        continue;
      }
      const semVagaInterna = item.interna && internasRodando >= limiteDeInternas;
      if (segurados.has(item.assunto) || semVagaInterna) {
        segurados.add(item.assunto);
        i += 1;
        continue;
      }
      esperando.splice(i, 1);
      segurados.add(item.assunto);
      comecar(item);
    }
  };

  while (!parada.aborted && fatal === null) {
    if (emMaos() > escala.lerAte) {
      await descansar();
      comecarOQueDer();
      continue;
    }
    let lidas: number;
    try {
      const novas = await argumentos.ler(argumentos.porLeitura);
      lidas = novas.length;
      const lidaEm = agora();
      for (const mensagem of novas) {
        esperando.push({
          mensagem,
          assunto: assuntoDa(mensagem),
          interna: !COM_CLIENTE_ESPERANDO.has(mensagem.mensagem.purpose),
          lidaEm,
        });
      }
      comecarOQueDer();
      await argumentos.depoisDeLer(lidas);
    } catch (erro) {
      fatal ??= { erro };
      break;
    }
    if (lidas > 0) continue;
    if (argumentos.umaVez && emMaos() === 0) break;
    await descansar();
    comecarOQueDer();
  }

  // Quem termina chama os seguintes, então basta esperar não sobrar ninguém rodando.
  comecarOQueDer();
  while (rodando.size > 0) await Promise.race(rodando);

  const falha = fatal as { readonly erro: unknown } | null;
  if (falha !== null) throw falha.erro;
}
