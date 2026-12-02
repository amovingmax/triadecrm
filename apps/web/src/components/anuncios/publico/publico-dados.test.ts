import { describe, expect, it } from 'vitest';

import {
  fraseDaSituacao,
  fraseDoContato,
  fraseDosCodigos,
  lerPublico,
  linkDaConversa,
  rotuloDaFinalidade,
  rotuloDoPagamento,
} from './publico-dados';

/**
 * O público de cada anúncio (Prospecção, 02/12/2026): a tela lê o que o banco manda, diz em que
 * pé está, quem foi chamado e quem respondeu, e leva à conversa do cliente.
 */
const BRUTO = {
  situacao: 'pronto',
  feito_em: '2026-12-03T13:31:00Z',
  quem_compra: 'Quem quer construir casa de praia em Pipa.',
  finalidades: ['construir', 'temporada'],
  pagamentos: ['a_vista', 'fgts'],
  por_que: 'Pede perto dos parecidos.',
  perguntas: 'Escritura e medidas.',
  onde_achar: 'Portais e anúncio pago.',
  combina: [
    {
      id: 'k1',
      conversation_id: 'c1',
      nome: 'Maria',
      temperatura: 'morno',
      codigos: ['TE0005_IMOVA'],
      porque: 'Procurava terreno em Pipa.',
      contato_em: null,
      respondeu_em: null,
    },
    { id: 'k2', conversation_id: 'c2', porque: '' },
  ],
};

describe('a leitura', () => {
  it('lê o público e quem combina; item sem porquê não entra', () => {
    const p = lerPublico(BRUTO)!;
    expect(p).toMatchObject({
      situacao: 'pronto',
      quemCompra: 'Quem quer construir casa de praia em Pipa.',
      finalidades: ['construir', 'temporada'],
    });
    expect(p.combina).toHaveLength(1);
    expect(p.combina[0]).toMatchObject({ nome: 'Maria', codigos: ['TE0005_IMOVA'] });
  });

  it('sem resposta do banco (quem não é da gestão), nada', () => {
    expect(lerPublico(null)).toBeNull();
  });

  it('situação desconhecida é "ainda não"', () => {
    expect(lerPublico({ situacao: 'qualquer' })!.situacao).toBe('ainda_nao');
  });
});

describe('as frases', () => {
  it('em que pé está', () => {
    expect(fraseDaSituacao(lerPublico(BRUTO)!)).toBe('Revisto em 03/12.');
    expect(fraseDaSituacao(lerPublico({ ...BRUTO, situacao: 'na_fila' })!)).toBe(
      'Revendo agora. Revisto em 03/12.',
    );
    expect(fraseDaSituacao(lerPublico({ situacao: 'ainda_nao' })!)).toContain(
      'ainda não olhou este anúncio',
    );
    expect(fraseDaSituacao(lerPublico({ situacao: 'na_fila' })!)).toBe(
      'A Prospecção está olhando este anúncio.',
    );
    expect(fraseDaSituacao(lerPublico({ situacao: 'erro' })!)).toContain('não conseguiu');
  });

  it('quem foi chamado e quem respondeu', () => {
    const q = lerPublico(BRUTO)!.combina[0]!;
    expect(fraseDoContato(q)).toBeNull();
    expect(fraseDoContato({ ...q, contatoEm: '2026-12-03T15:00:00Z' })).toBe(
      'Chamado em 03/12 · ainda não respondeu',
    );
    expect(
      fraseDoContato({
        ...q,
        contatoEm: '2026-12-03T15:00:00Z',
        respondeuEm: '2026-12-04T12:00:00Z',
      }),
    ).toBe('Chamado em 03/12 · respondeu em 04/12');
  });

  it('de que imóveis perguntou, os rótulos e o link da conversa', () => {
    expect(fraseDosCodigos([])).toBeNull();
    expect(fraseDosCodigos(['TE0004'])).toBe('Perguntou do TE0004');
    expect(fraseDosCodigos(['TE0004', 'TE0006', 'IM0001'])).toBe(
      'Perguntou do TE0004, do TE0006 e do IM0001',
    );
    expect(rotuloDaFinalidade('uso_comercial')).toBe('Uso comercial');
    expect(rotuloDoPagamento('fgts')).toBe('FGTS');
    expect(linkDaConversa('c1')).toBe('/conversas?cliente=c1');
  });
});
