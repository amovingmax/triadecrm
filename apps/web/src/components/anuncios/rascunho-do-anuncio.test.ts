import { describe, expect, it } from 'vitest';

import { lerRascunho, VALIDADE_MS } from './rascunho-do-anuncio';

const VAZIO = {
  titulo: '',
  caracteristicas: [] as string[],
  proprietario: null as { id: string } | null,
  ficha: {} as Record<string, string>,
};
const AGORA = 1_800_000_000_000;
const guardado = (valores: unknown, em = AGORA - 1000, base = 'b1') =>
  JSON.stringify({ valores, base, em });

describe('lerRascunho', () => {
  it('devolve o que foi digitado, com a base e a hora', () => {
    const valores = {
      titulo: 'Casa em Pipa',
      caracteristicas: ['piscina'],
      proprietario: { id: 'x' },
      ficha: { escritura: 'sim' },
    };
    expect(lerRascunho(guardado(valores), VAZIO, AGORA)).toEqual({
      valores,
      base: 'b1',
      em: AGORA - 1000,
    });
  });

  it('nada guardado, texto estragado e formato errado viram nada', () => {
    expect(lerRascunho(null, VAZIO, AGORA)).toBeNull();
    expect(lerRascunho('{', VAZIO, AGORA)).toBeNull();
    expect(lerRascunho('null', VAZIO, AGORA)).toBeNull();
    expect(lerRascunho(guardado([]), VAZIO, AGORA)).toBeNull();
    expect(lerRascunho(JSON.stringify({ valores: {} }), VAZIO, AGORA)).toBeNull();
  });

  it('vence depois da validade, e desconfia de hora no futuro', () => {
    expect(lerRascunho(guardado({}, AGORA - VALIDADE_MS - 1), VAZIO, AGORA)).toBeNull();
    expect(lerRascunho(guardado({}, AGORA + 10 * 60_000), VAZIO, AGORA)).toBeNull();
  });

  it('campo que saiu do formulário some; campo novo ou de outro tipo fica no padrão', () => {
    const r = lerRascunho(
      guardado({ titulo: 'Sala', antigo: 'x', caracteristicas: 'piscina', ficha: null }),
      VAZIO,
      AGORA,
    );
    expect(r?.valores).toEqual({ ...VAZIO, titulo: 'Sala' });
  });
});
