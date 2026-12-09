import { describe, expect, it } from 'vitest';

import {
  consequenciasDaSugestao,
  fraseDaSugestao,
  fraseDoCaso,
  fraseDoResumo,
} from './temperatura-dados';
import {
  fraseDoEsperando,
  linhasDaEntrega,
  linhasDoAcerto,
  type CartaoDoAgente,
} from './agentes-dados';

const DESDE = '2026-12-01T15:00:00-03:00';

describe('a conferência da temperatura (09/12/2026)', () => {
  it('conta o que aconteceu com cada cliente conferido', () => {
    expect(
      fraseDoCaso({
        temperatura: 'quente',
        resultado: 'acertou',
        o_que_houve: 'marcou_visita',
        desde: DESDE,
      }),
    ).toBe('Quente desde 01/12: marcou visita em até 7 dias.');
    expect(
      fraseDoCaso({
        temperatura: 'quente',
        resultado: 'errou',
        o_que_houve: 'nao_pediu_visita',
        desde: DESDE,
      }),
    ).toBe('Quente desde 01/12: não pediu visita nem proposta em 7 dias.');
    expect(
      fraseDoCaso({
        temperatura: 'frio',
        resultado: 'acertou',
        o_que_houve: 'sumiu',
        desde: DESDE,
      }),
    ).toBe('Frio desde 01/12: sumiu, como o Funil disse.');
    expect(
      fraseDoCaso({
        temperatura: 'frio',
        resultado: 'acertou',
        o_que_houve: 'escreveu_sem_pedir',
        desde: DESDE,
      }),
    ).toBe('Frio desde 01/12: escreveu, mas não pediu visita nem proposta.');
    expect(
      fraseDoCaso({
        temperatura: 'frio',
        resultado: 'errou',
        o_que_houve: 'pediu_visita',
        desde: DESDE,
      }),
    ).toBe('Frio desde 01/12, mas pediu visita ou proposta em até 7 dias.');
  });

  it('resume os acertos e diz nada quando não houve nenhum', () => {
    expect(fraseDoResumo({ acertou: 1, errou: 4 })).toBe('1 de 5 acertou');
    expect(fraseDoResumo({ acertou: 3, errou: 0 })).toBe('3 de 3 acertaram');
    expect(fraseDoResumo({ acertou: 0, errou: 0 })).toBeNull();
    expect(fraseDoResumo(undefined)).toBeNull();
  });

  it('explica a sugestão e o que muda se aprovar', () => {
    const s = { de: 6, para: 7, quentes: 5, certos: 1 };
    expect(fraseDaSugestao(s)).toBe(
      'Dos 5 clientes que o Funil marcou como quentes pelos pontos, só 1 pediu visita ou proposta em 7 dias. Sugiro exigir 7 pontos em vez de 6 para um cliente ser quente.',
    );
    expect(fraseDaSugestao({ ...s, certos: 0 })).toContain('nenhum pediu visita');
    expect(consequenciasDaSugestao(s)[0]).toBe(
      'Quem tem 6 pontos, e não pediu visita nem proposta, passa a morno.',
    );
  });

  it('a aba Agentes mostra a conferência na Avaliadora e o acerto no Funil', () => {
    const base = {
      hoje: { feitas: 0, erros: 0 },
      semana: { feitas: 0, erros: 0 },
      agora: 0,
      ultima: null,
      ultimoErro: null,
      esperando: { n: 0, itens: [] },
    };
    const avaliadora = {
      ...base,
      agente: 'avaliadora',
      entregas: { temperaturas: 3 },
      acertos: {},
    } as unknown as CartaoDoAgente;
    expect(linhasDaEntrega(avaliadora).map((l) => l.texto)).toContain(
      '3 temperaturas do Funil conferidas',
    );
    const funil = {
      ...base,
      agente: 'funil',
      entregas: {},
      acertos: { temperatura_certa: 4, temperatura_conferida: 6 },
    } as unknown as CartaoDoAgente;
    expect(linhasDoAcerto(funil).map((l) => l.texto)).toContain(
      '4 de 6 temperaturas certas em 30 dias',
    );
    expect(
      fraseDoEsperando({ tipo: 'regua', nome: null, detalhe: '7.0', link: '/agentes/temperatura' }),
    ).toBe('Ajuste da temperatura para aprovar: quente a partir de 7 pontos');
  });
});
