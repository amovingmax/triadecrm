import { describe, expect, it } from 'vitest';

import {
  abreLista,
  detalheDaDecisao,
  detalheDoItem,
  lerParaDecidir,
  segundaLinha,
  tituloDaDecisao,
} from './para-decidir';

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

  it('cada lugar com o seu endereço; endereço de fora fica de fora', () => {
    const r = lerParaDecidir({
      grupos: [
        {
          tipo: 'etapa',
          n: 2,
          pessoas: 2,
          desde: '2026-11-30T17:59:41-03:00',
          nomes: ['Evandro', 'Thiago'],
          link: '/conversas?org=a',
          itens: [
            {
              nome: 'Evandro',
              detalhe: 'para Perdido',
              desde: '2026-11-30T17:59:41-03:00',
              link: '/conversas?org=a',
            },
            { nome: 'Thiago', detalhe: null, desde: 'não é data', link: '/conversas?cliente=b' },
            { nome: 'Fora', link: 'https://exemplo.com' },
          ],
        },
        { tipo: 'regua', n: 1, link: '//exemplo.com' },
      ],
    });
    expect(r.grupos.map((g) => g.tipo)).toEqual(['etapa']);
    const g = r.grupos[0]!;
    expect(g.itens!.map((i) => i.nome)).toEqual(['Evandro', 'Thiago']);
    expect(abreLista(g)).toBe(true);
    expect(detalheDoItem(g.itens![0]!)).toBe('para Perdido · desde 30/11');
    expect(detalheDoItem(g.itens![1]!)).toBe('');
    expect(abreLista({ ...g, itens: g.itens!.slice(0, 1) })).toBe(false);
  });

  it('"e mais" conta lugares, e data que não é data não aparece', () => {
    expect(
      detalheDaDecisao({
        tipo: 'vantagens',
        n: 16,
        pessoas: 14,
        desde: 'lixo',
        nomes: ['TE0001_IMOVA', 'IM0001', 'SA0012'],
        link: '/',
      }),
    ).toBe('TE0001, IM0001, SA0012 e mais 11');
  });
});

describe('conferir o mercado da semana (10/12/2026)', () => {
  it('lê o grupo, dá o título e o detalhe, e leva à tela', () => {
    const { grupos } = lerParaDecidir({
      grupos: [
        {
          tipo: 'mercado',
          n: 1,
          desde: '2026-12-07T09:00:00-03:00',
          nomes: [],
          link: '/anuncios/mercado-da-semana',
        },
      ],
    });
    expect(grupos).toHaveLength(1);
    const g = grupos[0]!;
    expect(tituloDaDecisao(g)).toBe('Conferir o mercado da semana (basta 1 anúncio)');
    expect(detalheDaDecisao(g)).toBe('Sem isso, as vantagens aprovadas voltam para aprovação');
    expect(abreLista(g)).toBe(false);
  });

  it('com o prazo do banco (consertos de 10/12), a linha diz até quando e cabe no celular', () => {
    const { grupos } = lerParaDecidir({
      grupos: [
        {
          tipo: 'mercado',
          n: 1,
          desde: '2026-12-07T09:00:00-03:00',
          nomes: ['domingo, 13/12'],
          link: '/anuncios/mercado-da-semana',
        },
      ],
    });
    const linha = detalheDaDecisao(grupos[0]!);
    expect(linha).toBe('Até domingo, 13/12. Sem isso, as vantagens voltam');
    expect(linha.length).toBeLessThanOrEqual(55);
  });
});

describe('visitas e mensagem que não chegou (22/12/2026)', () => {
  const { grupos } = lerParaDecidir({
    grupos: [
      {
        tipo: 'visita_sem_dia',
        n: 2,
        pessoas: 2,
        desde: '2026-12-21T10:00:00-03:00',
        nomes: ['Arthur', 'Ali'],
        link: '/conversas?org=a',
        itens: [
          { id: 'a', nome: 'Arthur', detalhe: 'responder até 18h17', link: '/conversas?org=a' },
          { id: 'b', nome: 'Ali', detalhe: null, link: '/conversas?org=b' },
        ],
      },
      {
        tipo: 'visita_como_foi',
        n: 1,
        nomes: ['Marcelo'],
        link: '/agenda',
        itens: [
          {
            id: 't1',
            nome: 'Marcelo',
            detalhe: 'visita de 09/12 às 15h00 · TE0002',
            link: '/agenda',
          },
        ],
      },
      { tipo: 'mensagem_falhou', n: 1, nomes: ['Carolina'], link: '/conversas?org=c' },
    ],
  });

  it('lê os três grupos, com o id de cada item', () => {
    expect(grupos.map((g) => g.tipo)).toEqual([
      'visita_sem_dia',
      'visita_como_foi',
      'mensagem_falhou',
    ]);
    expect(grupos[0]!.itens!.map((i) => i.id)).toEqual(['a', 'b']);
    expect(abreLista(grupos[0]!)).toBe(true);
  });

  it('os títulos dizem o que falta fazer', () => {
    expect(grupos.map(tituloDaDecisao)).toEqual([
      '2 clientes falaram em visitar e estão sem data',
      'Como foi a visita?',
      '1 cliente não recebeu a nossa última mensagem',
    ]);
  });

  it('com um cliente só, a segunda linha conta o caso; com vários, os nomes', () => {
    expect(segundaLinha(grupos[1]!)).toBe('Marcelo · visita de 09/12 às 15h00 · TE0002');
    expect(segundaLinha(grupos[0]!)).toBe('Arthur, Ali · esperando desde 21/12');
    expect(segundaLinha(grupos[2]!)).toBe('Carolina');
  });
});
