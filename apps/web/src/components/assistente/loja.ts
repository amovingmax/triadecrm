'use client';

import { useSyncExternalStore } from 'react';

/**
 * O estado do Assistente Imova (30/12/2026): se o painel está aberto, em que chat, e qual
 * conversa de cliente está na tela.
 *
 * Mora fora do React porque três lugares que não são parentes falam dele: o botão no
 * cabeçalho, o painel na casca e a tela de Conversas, que conta qual cliente está aberto.
 * Trocar de tela não fecha o painel nem apaga o que a pessoa estava escrevendo.
 */

export type ConversaNaTela = { readonly id: string; readonly nome: string };

export type EstadoDoAssistente = {
  /** O painel está montado: a pessoa é admin e a empresa tem o módulo. */
  readonly disponivel: boolean;
  readonly aberto: boolean;
  /** Janela larga, com as conversas anteriores ao lado. */
  readonly grande: boolean;
  /** O chat com o assistente. Nulo = chat novo, ainda sem pedido. */
  readonly chatId: string | null;
  /** O que está escrito no campo e ainda não foi mandado. */
  readonly texto: string;
  /** A conversa de cliente aberta em Conversas. */
  readonly naTela: ConversaNaTela | null;
};

const INICIAL: EstadoDoAssistente = {
  disponivel: false,
  aberto: false,
  grande: true,
  chatId: null,
  texto: '',
  naTela: null,
};

const CHAVE_DO_TAMANHO = 'triade.assistente.tamanho';

let estado: EstadoDoAssistente = INICIAL;
const ouvintes = new Set<() => void>();

function mudar(parte: Partial<EstadoDoAssistente>): void {
  estado = { ...estado, ...parte };
  for (const avisar of ouvintes) avisar();
}

function inscrever(avisar: () => void): () => void {
  ouvintes.add(avisar);
  return () => ouvintes.delete(avisar);
}

/** Lê um pedaço do estado. O pedaço tem de ser estável (campo do estado, não objeto novo). */
export function useAssistente<T>(ler: (e: EstadoDoAssistente) => T): T {
  return useSyncExternalStore(
    inscrever,
    () => ler(estado),
    () => ler(INICIAL),
  );
}

export const assistente = {
  disponibilizar(sim: boolean): void {
    if (!sim) return mudar({ disponivel: false, aberto: false });
    let grande = true;
    try {
      grande = window.localStorage.getItem(CHAVE_DO_TAMANHO) !== 'pequeno';
    } catch {
      // Navegador sem armazenamento: fica o tamanho padrão.
    }
    mudar({ disponivel: true, grande });
  },
  abrir(): void {
    mudar({ aberto: true });
  },
  fechar(): void {
    mudar({ aberto: false });
  },
  alternar(): void {
    mudar({ aberto: !estado.aberto });
  },
  mudarTamanho(grande: boolean): void {
    try {
      window.localStorage.setItem(CHAVE_DO_TAMANHO, grande ? 'grande' : 'pequeno');
    } catch {
      // Sem armazenamento, o tamanho vale só até recarregar.
    }
    mudar({ grande });
  },
  irPara(chatId: string | null): void {
    mudar({ chatId });
  },
  escrever(texto: string): void {
    mudar({ texto });
  },
  /** A tela de Conversas conta qual cliente está aberto (nulo ao sair). */
  olhar(naTela: ConversaNaTela | null): void {
    if (estado.naTela?.id === naTela?.id && estado.naTela?.nome === naTela?.nome) return;
    mudar({ naTela });
  },
};
