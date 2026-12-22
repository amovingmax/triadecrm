import { describe, expect, it } from 'vitest';

import { esperaPedeBotao, fraseDaRecusa } from './ja-resolvi';

// "Já resolvi" (22/12/2026, só na Imova).

describe('esperaPedeBotao', () => {
  const agora = Date.parse('2026-12-22T14:00:00-03:00');
  it('só depois de uma hora de espera: antes disso, é só responder', () => {
    expect(esperaPedeBotao('2026-12-22T13:30:00-03:00', agora)).toBe(false);
    expect(esperaPedeBotao('2026-12-22T13:00:00-03:00', agora)).toBe(true);
    expect(esperaPedeBotao('2026-12-01T09:00:00-03:00', agora)).toBe(true);
  });
  it('quem não espera não ganha botão', () => {
    expect(esperaPedeBotao(null, agora)).toBe(false);
    expect(esperaPedeBotao('sem data', agora)).toBe(false);
  });
});

describe('fraseDaRecusa', () => {
  it('nunca mostra código na tela', () => {
    expect(fraseDaRecusa('nao_espera')).toBe('Este cliente já não está esperando resposta.');
    expect(fraseDaRecusa('outra_coisa')).toBe('Não consegui marcar agora. Tente de novo.');
    expect(fraseDaRecusa(null)).toBe('Não consegui marcar agora. Tente de novo.');
  });
});
