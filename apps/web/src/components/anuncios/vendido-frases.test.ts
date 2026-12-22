import { describe, expect, it } from 'vitest';

import { fraseDoVendido, rotuloDoVendido } from './vendido-frases';

describe('fraseDoVendido', () => {
  it('conta quantos clientes saíram das sugestões', () => {
    expect(fraseDoVendido(7, false)).toBe('7 clientes sugeridos para ele saíram das listas.');
    expect(fraseDoVendido(1, false)).toBe('1 cliente sugerido para ele saiu das listas.');
  });

  it('sem sugestão aberta, diz só que não será mais oferecido', () => {
    expect(fraseDoVendido(0, false)).toBe('Ele não será mais sugerido a ninguém.');
    expect(fraseDoVendido(undefined, false)).toBe('Ele não será mais sugerido a ninguém.');
  });

  it('avisa quando o anúncio sai do portal junto', () => {
    expect(fraseDoVendido(2, true)).toContain('próxima leitura do Grupo OLX');
  });
});

describe('rotuloDoVendido', () => {
  it('fala do negócio do anúncio', () => {
    expect(rotuloDoVendido('venda')).toBe('Vendido');
    expect(rotuloDoVendido('aluguel')).toBe('Alugado');
    expect(rotuloDoVendido('venda_aluguel')).toBe('Vendido ou alugado');
  });
});
