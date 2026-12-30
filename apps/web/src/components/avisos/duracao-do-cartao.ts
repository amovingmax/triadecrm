/** Quanto o cartão de espera ou de lead fica no celular: dá para ler e tocar. */
const NO_CELULAR_MS = 8_000;

/**
 * Quanto o cartão fica na tela (30/12/2026). No computador ele tem um canto só dele e pode
 * esperar a pessoa; no celular cobre a busca e o título, então sai logo. Quem espera continua
 * em "Precisa de você" e em Conversas, e o aviso do celular chega à parte.
 */
export function duracaoDoCartao(noComputadorMs: number): number {
  return window.matchMedia('(max-width: 767px)').matches ? NO_CELULAR_MS : noComputadorMs;
}
