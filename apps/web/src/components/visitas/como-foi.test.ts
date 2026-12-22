import { describe, expect, it } from 'vitest';

import {
  jaDaParaDizer,
  lerResposta,
  porQueNaoGravou,
  RESPOSTAS,
  resultadoNaAgenda,
} from './como-foi';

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

  it('pergunta a partir de uma hora antes, a mesma folga do banco', () => {
    const agora = Date.parse('2026-12-22T14:50:00-03:00');
    expect(jaDaParaDizer('2026-12-22T15:00:00-03:00', agora)).toBe(true);
    expect(jaDaParaDizer('2026-12-21T15:00:00-03:00', agora)).toBe(true);
    expect(jaDaParaDizer('2026-12-23T15:00:00-03:00', agora)).toBe(false);
    expect(jaDaParaDizer('lixo', agora)).toBe(false);
  });

  it('a Agenda mostra a resposta, com a observação embaixo', () => {
    expect(resultadoNaAgenda('gostou', 'quer parcelar')).toEqual({
      tom: 'sucesso',
      rotulo: 'Foi e gostou',
      desfecho: 'quer parcelar',
      trofeu: false,
    });
    expect(resultadoNaAgenda('nao_gostou', null)?.desfecho).toBe('Foi e não gostou');
    expect(resultadoNaAgenda('nao_foi', null)).toBeNull();
  });
});
