import { describe, expect, it } from 'vitest';

import { AGENTES, QUEM } from './agentes-dados';
import { FICHAS } from './fichas';

describe('as fichas aprovadas em 04/12', () => {
  it('cada um dos seis tem função, o que faz, o que não faz, o resultado e quem passa', () => {
    for (const a of AGENTES) {
      expect(QUEM[a].funcao.length).toBeGreaterThan(0);
      expect(FICHAS[a].faco.length).toBeGreaterThan(0);
      expect(FICHAS[a].naoFaco.length).toBeGreaterThan(0);
      expect(FICHAS[a].resultado.length).toBeGreaterThan(0);
      expect(FICHAS[a].quemPassa.startsWith('o Diretor')).toBe(true);
    }
  });

  it('não sobra nada "em breve": os 7 passos foram ao ar', () => {
    const emBreve = AGENTES.flatMap((a) => FICHAS[a].faco.filter((i) => i.emBreve).map(() => a));
    // A etapa do Funil foi ao ar com o passo 3, em 07/12; o aviso do Cientista, com o 5, em 09/12;
    // o lote da Prospecção, com o 6, e a conferência da temperatura, com o 7, em 09/12.
    expect(emBreve).toEqual([]);
  });

  it('o Corretor só conversa e nunca fala dos outros agentes ao cliente', () => {
    expect(FICHAS.corretor.naoFaco).toContain(
      'Nunca falo ao cliente do Funil, da Avaliadora ou de qualquer outro agente.',
    );
    expect(FICHAS.corretor.faco.some((i) => /resumo|conselho|origem|nota/u.test(i.texto))).toBe(
      false,
    );
  });
});
