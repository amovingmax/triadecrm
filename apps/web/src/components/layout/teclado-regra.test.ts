import { describe, expect, it } from 'vitest';

import { areaComTeclado } from './teclado-regra';

// O iPhone do dono, no Safari: 699 px sem teclado e 362 com ele (diário de 04/11/2026).
const IPHONE = { tela: 699, escala: 1 };

describe('areaComTeclado', () => {
  it('teclado fechado: nada a corrigir', () => {
    expect(areaComTeclado({ ...IPHONE, altura: 699, topo: 0 })).toBeNull();
  });

  it('a barra do navegador que some e volta não é teclado', () => {
    expect(areaComTeclado({ ...IPHONE, altura: 620, topo: 0 })).toBeNull();
  });

  it('teclado aberto: quem está preso embaixo sobe 337', () => {
    expect(areaComTeclado({ ...IPHONE, altura: 362, topo: 0 })).toEqual({
      cobre: 337,
      acima: 362,
      topo: 0,
    });
  });

  it('o Safari já empurrou a página inteira: o fim da tela encosta no teclado sozinho', () => {
    expect(areaComTeclado({ ...IPHONE, altura: 362, topo: 337 })).toEqual({
      cobre: 0,
      acima: 362,
      topo: 337,
    });
  });

  it('empurrou só um pedaço: falta subir o resto', () => {
    expect(areaComTeclado({ ...IPHONE, altura: 362, topo: 100 })).toEqual({
      cobre: 237,
      acima: 362,
      topo: 100,
    });
  });

  it('empurrão maior que o teclado é número de passagem do Safari', () => {
    expect(areaComTeclado({ ...IPHONE, altura: 362, topo: 500 })).toEqual({
      cobre: 0,
      acima: 362,
      topo: 337,
    });
  });

  it('no Android que encolhe a janela, a tela já é a área visível', () => {
    expect(areaComTeclado({ tela: 420, altura: 420, topo: 0, escala: 1 })).toBeNull();
  });

  it('com a pinça aberta, a área menor é o zoom, não o teclado', () => {
    expect(areaComTeclado({ ...IPHONE, altura: 350, topo: 40, escala: 2 })).toBeNull();
  });
});
