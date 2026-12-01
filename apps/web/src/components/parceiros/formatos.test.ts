import { describe, expect, it } from 'vitest';

import { dicaDoTelefone, formatarProximaAcao, formatarTelefone } from './formatos';

/**
 * O contrato que importa aqui é a SEPARAÇÃO da frase: só o dígito pode receber a
 * IBM Plex Mono. Vestir "em 4 d" inteiro de mono põe preposição e unidade em outra
 * família no meio de uma linha de Poppins, contra a regra escrita no próprio
 * `formatos.ts`. Os testes fixam qual pedaço é número e qual é palavra.
 */
describe('formatarProximaAcao', () => {
  const emDias = (dias: number) => {
    const alvo = new Date();
    alvo.setHours(12, 0, 0, 0);
    alvo.setDate(alvo.getDate() + dias);
    return formatarProximaAcao(alvo.toISOString());
  };

  it('devolve nulo quando não há próxima ação', () => {
    expect(formatarProximaAcao(null)).toBeNull();
    expect(formatarProximaAcao(undefined)).toBeNull();
  });

  it('não põe número nenhum em "hoje", "amanhã" e "ontem"', () => {
    for (const [dias, texto] of [
      [0, 'hoje'],
      [1, 'amanhã'],
      [-1, 'ontem'],
    ] as const) {
      const acao = emDias(dias);
      expect(acao?.numero).toBeNull();
      expect(acao?.texto).toBe(texto);
    }
  });

  it('isola o dígito e deixa "em" e "d" como palavra', () => {
    const acao = emDias(4);
    expect(acao).toMatchObject({ prefixo: 'em ', numero: '4', sufixo: ' d', atrasada: false });
    expect(acao?.texto).toBe('em 4 d');
  });

  it('isola o dígito também no atraso, e marca a linha como atrasada', () => {
    const acao = emDias(-3);
    expect(acao).toMatchObject({ prefixo: '', numero: '3', sufixo: ' d atrás', atrasada: true });
    expect(acao?.texto).toBe('3 d atrás');
  });

  it('marca atraso em "ontem" e nunca em "hoje" ou "amanhã"', () => {
    expect(emDias(-1)?.atrasada).toBe(true);
    expect(emDias(0)?.atrasada).toBe(false);
    expect(emDias(1)?.atrasada).toBe(false);
  });
});

describe('o WhatsApp de outro país na tela', () => {
  const PADRAO = 'Com DDD.';

  it('a dica diz o país e como o número vai ser salvo', () => {
    expect(dicaDoTelefone('+33 6 95 38 68 29', PADRAO)).toBe(
      'Fora do Brasil (França): +33 695 386 829.',
    );
    expect(dicaDoTelefone('+84 99999-1234', PADRAO)).toBe(
      'Fora do Brasil (Vietnã): +84 999 991 234.',
    );
  });

  it('número do Brasil, vazio ou incompleto ficam com a dica de sempre', () => {
    expect(dicaDoTelefone('(84) 99999-1234', PADRAO)).toBe(PADRAO);
    expect(dicaDoTelefone('+55 84 99999-1234', PADRAO)).toBe(PADRAO);
    expect(dicaDoTelefone('', PADRAO)).toBe(PADRAO);
    expect(dicaDoTelefone('+33 6', PADRAO)).toBe(PADRAO);
  });

  it('a ficha mostra o número de fora com o código separado', () => {
    expect(formatarTelefone('+33695386829')).toBe('+33 695 386 829');
    expect(formatarTelefone('+5584999991234')).toBe('+55 84 99999-1234');
  });
});
