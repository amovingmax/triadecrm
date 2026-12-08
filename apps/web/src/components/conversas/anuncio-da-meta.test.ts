import { describe, expect, it } from 'vitest';

import { montarAnunciosNasConversas } from './anuncio-da-meta-dados';

describe('a etiqueta do anúncio da Meta nas conversas', () => {
  it('uma etiqueta por conversa, como o banco mandou', () => {
    const mapa = montarAnunciosNasConversas([
      { conversation_id: 'c-escaber', como: 'anuncio', rotulo: 'Anúncio Meta · Pipa · Natal', anuncio_id: '52601390294491' },
      { conversation_id: 'c-janio', como: 'video', rotulo: 'Vídeo do anúncio · Pipa', anuncio_id: null },
    ]);
    expect(mapa.get('c-escaber')).toEqual({ como: 'anuncio', rotulo: 'Anúncio Meta · Pipa · Natal' });
    expect(mapa.get('c-janio')).toEqual({ como: 'video', rotulo: 'Vídeo do anúncio · Pipa' });
  });
  it('o que vem fora da forma fica de fora, sem derrubar a lista', () => {
    expect(montarAnunciosNasConversas(null).size).toBe(0);
    expect(montarAnunciosNasConversas({ x: 1 }).size).toBe(0);
    const mapa = montarAnunciosNasConversas([
      null,
      'texto',
      { conversation_id: 'c1', como: 'outro', rotulo: 'X' },
      { conversation_id: 'c2', como: 'anuncio', rotulo: '   ' },
      { conversation_id: 3, como: 'anuncio', rotulo: 'X' },
      { conversation_id: 'c4', como: 'anuncio', rotulo: 'Anúncio Meta · Pipa' },
    ]);
    expect([...mapa.keys()]).toEqual(['c4']);
  });
});
