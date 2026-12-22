import { describe, expect, it } from 'vitest';

import { lerResposta, porQueNaoGravou, RESPOSTAS } from './como-foi';

describe('como foi a visita (22/12/2026)', () => {
  it('quatro respostas, cada uma com o próximo passo dito antes do toque', () => {
    expect(RESPOSTAS.map((r) => r.resultado)).toEqual([
      'gostou',
      'nao_gostou',
      'nao_foi',
      'remarcou',
    ]);
    expect(RESPOSTAS.every((r) => r.explica.length > 0)).toBe(true);
  });

  it('lê a resposta do banco, e o que não reconhece vira erro', () => {
    expect(lerResposta({ ok: true, proximo_passo: 'Ligar para Marcelo' })).toEqual({
      ok: true,
      motivo: null,
      proximoPasso: 'Ligar para Marcelo',
    });
    expect(lerResposta(null).ok).toBe(false);
  });

  it('diz por que não gravou', () => {
    expect(porQueNaoGravou('ainda_nao_aconteceu')).toBe('A visita ainda não aconteceu.');
    expect(porQueNaoGravou('outro')).toBe('Tente de novo.');
  });
});
