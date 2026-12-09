import { describe, expect, it } from 'vitest';

import { contar, fraseDoAtalho } from './vantagens-dados';

describe('o atalho das vantagens dos anúncios (09/12/2026)', () => {
  it('conta as que esperam, os imóveis delas sem repetir, e as que a IA usa', () => {
    expect(
      contar([
        { imovel_codigo: 'TE0007', status: 'aprovado' },
        { imovel_codigo: 'TE0007', status: 'aprovado' },
        { imovel_codigo: 'TE0008', status: 'proposto' },
        { imovel_codigo: 'IM0001', status: 'proposto' },
        { imovel_codigo: 'IM0001', status: 'proposto' },
      ]),
    ).toEqual({ vantagens: 3, imoveis: 2, emUso: 2 });
    expect(contar([])).toEqual({ vantagens: 0, imoveis: 0, emUso: 0 });
  });

  it('a frase, no singular e no plural, com as que a IA usa', () => {
    expect(fraseDoAtalho({ vantagens: 17, imoveis: 14, emUso: 2 })).toBe(
      '17 vantagens de 14 imóveis esperam a sua aprovação. A IA usa 2.',
    );
    expect(fraseDoAtalho({ vantagens: 1, imoveis: 1, emUso: 0 })).toBe(
      '1 vantagem de 1 imóvel espera a sua aprovação.',
    );
    expect(fraseDoAtalho({ vantagens: 0, imoveis: 0, emUso: 2 })).toBe(
      'Nada esperando a sua aprovação. A IA usa 2.',
    );
  });
});
