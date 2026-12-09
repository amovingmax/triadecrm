import { describe, expect, it } from 'vitest';

import { contar, fraseDoAtalho } from './vantagens-dados';

describe('o atalho das vantagens para aprovar (09/12/2026)', () => {
  it('conta as vantagens e os imóveis sem repetir', () => {
    expect(
      contar([
        { imovel_codigo: 'TE0007' },
        { imovel_codigo: 'TE0007' },
        { imovel_codigo: 'IM0001' },
      ]),
    ).toEqual({ vantagens: 3, imoveis: 2 });
    expect(contar([])).toEqual({ vantagens: 0, imoveis: 0 });
  });

  it('a frase, no singular e no plural', () => {
    expect(fraseDoAtalho({ vantagens: 19, imoveis: 15 })).toBe(
      '19 vantagens de 15 imóveis esperam a sua aprovação.',
    );
    expect(fraseDoAtalho({ vantagens: 1, imoveis: 1 })).toBe(
      '1 vantagem de 1 imóvel espera a sua aprovação.',
    );
  });
});
