import { describe, expect, it } from 'vitest';

import { detalheDaDecisao, lerParaDecidir, tituloDaDecisao } from './para-decidir';

describe('para decidir', () => {
  it('lê o que o banco devolve e deixa de fora o que não reconhece', () => {
    const r = lerParaDecidir({
      total: 99,
      grupos: [
        {
          tipo: 'etapa',
          n: 8,
          desde: '2026-11-30T17:59:41-03:00',
          nomes: ['Evandro', 'Thiago', 'Katia'],
          link: '/conversas?cliente=x',
        },
        { tipo: 'desconhecido', n: 3, link: '/x' },
        { tipo: 'vantagens', n: 0, link: '/anuncios/vantagens' },
        { tipo: 'lotes', n: '5', nomes: ['IM0001', null, ''], link: '/ligar' },
      ],
    });
    expect(r.grupos.map((g) => g.tipo)).toEqual(['etapa', 'lotes']);
    expect(r.total).toBe(13);
    expect(r.grupos[1]!.nomes).toEqual(['IM0001']);
    expect(lerParaDecidir(null)).toEqual({ total: 0, grupos: [] });
  });

  it('o título diz quantos, no singular e no plural', () => {
    const g = { desde: null, nomes: [], link: '/' };
    expect(tituloDaDecisao({ ...g, tipo: 'pergunta_ia', n: 1 })).toBe(
      'A IA tem uma pergunta para vocês',
    );
    expect(tituloDaDecisao({ ...g, tipo: 'etapa', n: 8 })).toBe('8 etapas sugeridas pelo Funil');
    expect(tituloDaDecisao({ ...g, tipo: 'vantagens', n: 1 })).toBe(
      '1 vantagem de imóvel para aprovar',
    );
    expect(tituloDaDecisao({ ...g, tipo: 'lotes', n: 5 })).toBe(
      '5 lotes prontos, sem mensagem enviada',
    );
  });

  it('o detalhe dá os nomes, "e mais" só nos de cliente, e desde quando', () => {
    expect(
      detalheDaDecisao({
        tipo: 'etapa',
        n: 8,
        desde: '2026-11-30T17:59:41-03:00',
        nomes: ['Evandro', 'Thiago', 'Katia'],
        link: '/',
      }),
    ).toBe('Evandro, Thiago, Katia e mais 5 · esperando desde 30/11');
    expect(
      detalheDaDecisao({
        tipo: 'vantagens',
        n: 16,
        desde: null,
        nomes: ['TE0001_IMOVA', 'IM0001'],
        link: '/',
      }),
    ).toBe('TE0001, IM0001');
  });
});
