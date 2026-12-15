/**
 * Os números de uma ficha (15/12/2026).
 *
 * Uma ficha pode ter mais de um número de WhatsApp, e cada número é uma conversa
 * (`conversations`): na Imova, a ficha "Keliane" tinha o ...7411 ("Beatriz" no
 * WhatsApp) e o ...7706 ("Turismar Natal"), pessoas diferentes. A tela da ficha
 * junta as mensagens de todos numa linha do tempo, mas o cabeçalho, a faixa de
 * concluída e a caixa de resposta são de UM número. Até aqui era sempre o da
 * mensagem mais recente, e o aviso "Turismar ainda espera resposta" abria a
 * conversa concluída da Beatriz, sem jeito de responder à Turismar.
 *
 * Agora o número em foco é o pedido (pelo aviso, `?conversa=`, ou pela fileira
 * de números na tela) e, sem pedido, o da mensagem mais recente, como antes.
 */

type FioParaEscolha = {
  id: string;
  last_message_at: string | null;
};

/** O número em foco: o pedido, se for desta ficha; senão o da mensagem mais recente. */
export function escolherFio<F extends FioParaEscolha>(
  fios: readonly F[],
  pedidoId: string | null,
): F | null {
  if (pedidoId) {
    const pedido = fios.find((f) => f.id === pedidoId);
    if (pedido) return pedido;
  }
  return (
    [...fios].sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''))[0] ??
    null
  );
}

type NumeroCru = {
  id: string;
  peer_phone_e164: string;
  peer_nome: string | null;
  arquivada_em: string | null;
  last_message_at: string | null;
};

export type NumeroDaFicha = {
  id: string;
  /** "Turismar Natal · …7706"; sem nome do WhatsApp, só o fim do número. */
  rotulo: string;
  concluida: boolean;
};

/**
 * Os números da ficha para a fileira, do mais recente ao mais antigo. Vazio quando
 * a ficha tem um número só: aí não há o que escolher, e a fileira não aparece.
 * O número aparece só pelo fim (quatro dígitos), como no resto da tela.
 */
export function numerosDaFicha(fios: readonly NumeroCru[]): NumeroDaFicha[] {
  if (fios.length < 2) return [];
  return [...fios]
    .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''))
    .map((f) => {
      const fim = `…${f.peer_phone_e164.replace(/\D/g, '').slice(-4)}`;
      const nome = f.peer_nome?.trim();
      return {
        id: f.id,
        rotulo: nome ? `${nome} · ${fim}` : fim,
        concluida: f.arquivada_em !== null,
      };
    });
}
