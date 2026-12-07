import { describe, expect, it } from 'vitest';

import { mexeNaTela } from './ao-vivo';

const naTela = new Set(['c-na-tela']);

describe('o que faz a tela dos anúncios buscar de novo', () => {
  it('mensagem que chega por um anúncio, de gente nova ou de quem já está na tela', () => {
    const anuncio = { anuncio: { id: '120209876543210000', titulo: 'Terrenos na Mata da Pipa' } };
    expect(mexeNaTela('messages', { conversation_id: 'c-nova', direction: 'in', conteudo: anuncio }, naTela)).toBe(true);
    expect(mexeNaTela('messages', { conversation_id: 'c-na-tela', direction: 'in', conteudo: anuncio }, naTela)).toBe(true);
  });
  it('qualquer mensagem numa conversa da tela (muda a situação)', () => {
    expect(mexeNaTela('messages', { conversation_id: 'c-na-tela', direction: 'out', conteudo: {} }, naTela)).toBe(true);
  });
  it('mudança numa conversa da tela (concluída, quem atende)', () => {
    expect(mexeNaTela('conversations', { id: 'c-na-tela' }, naTela)).toBe(true);
    expect(mexeNaTela('conversations', { id: 'c-de-fora' }, naTela)).toBe(false);
  });
  it('não busca pelo resto do CRM', () => {
    expect(mexeNaTela('messages', { conversation_id: 'c-de-fora', direction: 'in', conteudo: {} }, naTela)).toBe(false);
    expect(mexeNaTela('messages', { conversation_id: 'c-de-fora', direction: 'in', conteudo: null }, naTela)).toBe(false);
    // Anúncio numa mensagem que sai não é gente chegando.
    expect(
      mexeNaTela('messages', { conversation_id: 'c-de-fora', direction: 'out', conteudo: { anuncio: {} } }, naTela),
    ).toBe(false);
    expect(mexeNaTela('messages', null, naTela)).toBe(false);
    expect(mexeNaTela('messages', 'qualquer', naTela)).toBe(false);
  });
});
