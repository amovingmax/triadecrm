/** Quanto a área visível tem de encolher para contar como teclado aberto (o mesmo da conversa). */
const TECLADO_PX = 120;

export type AreaComTeclado = {
  /** Quanto o teclado cobre do fim da tela: o que falta subir de quem está preso embaixo. */
  readonly cobre: number;
  /** A altura que sobrou acima do teclado. */
  readonly acima: number;
  /** Onde ela começa: o Safari pode ter empurrado a página para mostrar o campo. */
  readonly topo: number;
};

/**
 * A área acima do teclado, ou nulo com ele fechado (30/12/2026). Conta pura, como a da
 * conversa (`area-visivel.ts`), porque o teclado do iPhone não se reproduz fora do iPhone.
 *
 * `tela` é a altura de quem está preso nas bordas (`position: fixed`), medida por uma sonda:
 * no iPhone ela não muda com o teclado, e no Android que encolhe a janela ela encolhe junto —
 * aí não há o que corrigir, e a conta dá nulo.
 */
export function areaComTeclado({
  tela,
  altura,
  topo,
  escala,
}: {
  tela: number;
  /** `visualViewport.height`. */
  altura: number;
  /** `visualViewport.offsetTop`. */
  topo: number;
  /** `visualViewport.scale`: com a pinça aberta, a área menor não é teclado. */
  escala: number;
}): AreaComTeclado | null {
  if (escala > 1.05 || tela - altura <= TECLADO_PX) return null;
  const empurrao = Math.max(0, Math.min(topo, tela - altura));
  return {
    cobre: Math.round(tela - altura - empurrao),
    acima: Math.round(altura),
    topo: Math.round(empurrao),
  };
}
