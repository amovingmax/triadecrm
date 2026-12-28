/** Uma resposta guardada, como `public.ia_decisao_guardada` devolve (28/12/2026). */
export interface Guardada {
  readonly id: string;
  readonly texto: string;
  readonly por: string | null;
  readonly guardadaEm: string;
  readonly valeAte: string;
  readonly podeCancelar: boolean;
}

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

/** A linha sem o que a faixa precisa fica de fora, em vez de aparecer pela metade. */
export function lerGuardadas(valor: unknown): Guardada[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((linha) => {
    const v = (linha ?? {}) as Record<string, unknown>;
    const id = texto(v.id);
    const corpo = texto(v.texto);
    const guardadaEm = texto(v.guardada_em);
    const valeAte = texto(v.vale_ate);
    if (id === null || corpo === null || guardadaEm === null || valeAte === null) return [];
    return [
      {
        id,
        texto: corpo,
        por: texto(v.por),
        guardadaEm,
        valeAte,
        podeCancelar: v.pode_cancelar === true,
      },
    ];
  });
}
