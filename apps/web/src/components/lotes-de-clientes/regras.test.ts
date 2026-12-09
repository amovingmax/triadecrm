import { describe, expect, it } from 'vitest';

import {
  type ClienteDoLote,
  type Criterio,
  ativo,
  contar,
  nomeSugerido,
  quemEntra,
  loteDaProspeccaoVisivel,
  rotuloDoCriterio,
  situacao,
  sugestoes,
  textoDaFaixa,
  textoPara,
} from './regras';

const AGORA = new Date('2026-12-03T15:00:00-03:00').getTime();
const horasAtras = (h: number) => new Date(AGORA - h * 3_600_000).toISOString();

function cliente(p: Partial<ClienteDoLote> & { id: string }): ClienteDoLote {
  return {
    organizacao: `org-${p.id}`,
    nome: `Cliente ${p.id}`,
    telefone: '(84) 90000-0000',
    temperatura: 'morno',
    parceiro: false,
    indicado_para: [],
    indicado_porque: {},
    imoveis: [],
    imovel: null,
    imovel_titulo: null,
    imovel_capa: null,
    tipo: null,
    regiao: null,
    cidade: null,
    metragem: null,
    preco: null,
    preco_do_cliente: false,
    finalidade: null,
    etapa: null,
    origem: null,
    ia_atende: true,
    responsavel: null,
    responsavel_nome: null,
    ultima_do_cliente: horasAtras(2),
    ultima_nossa: null,
    nao_contatar: false,
    ...p,
  };
}

const BASE = [
  cliente({
    id: 'a',
    temperatura: 'quente',
    imoveis: ['TE0007'],
    imovel: 'TE0007',
    regiao: 'Pipa',
    metragem: 1338,
  }),
  cliente({
    id: 'b',
    temperatura: 'morno',
    imoveis: ['TE0008', 'TE0007'],
    imovel: 'TE0008',
    regiao: 'Pipa',
    metragem: 2000,
    ultima_do_cliente: horasAtras(100),
  }),
  cliente({
    id: 'c',
    temperatura: 'frio',
    imoveis: ['IM0001'],
    imovel: 'IM0001',
    regiao: 'Ponta Negra',
    metragem: 450,
  }),
  cliente({
    id: 'd',
    temperatura: 'quente',
    regiao: null,
    metragem: null,
    ia_atende: false,
    responsavel: 'p1',
  }),
];

const ids = (l: ClienteDoLote[]) => l.map((c) => c.id).sort();

describe('quem entra no lote', () => {
  it('sem característica, entram todos', () => {
    expect(ids(quemEntra(BASE, [], [], AGORA))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('dentro de uma característica vale qualquer opção marcada', () => {
    const k: Criterio[] = [{ campo: 'temp', valores: ['quente', 'morno'] }];
    expect(ids(quemEntra(BASE, k, [], AGORA))).toEqual(['a', 'b', 'd']);
  });

  it('entre características, precisa ter todas', () => {
    const k: Criterio[] = [
      { campo: 'temp', valores: ['quente', 'morno'] },
      { campo: 'regiao', valores: ['Pipa'] },
    ];
    expect(ids(quemEntra(BASE, k, [], AGORA))).toEqual(['a', 'b']);
  });

  it('imóvel vale qualquer um dos que o cliente perguntou', () => {
    expect(ids(quemEntra(BASE, [{ campo: 'imovel', valores: ['TE0007'] }], [], AGORA))).toEqual([
      'a',
      'b',
    ]);
  });

  it('metragem a partir de, até, exatamente e entre; sem metragem não entra', () => {
    expect(ids(quemEntra(BASE, [{ campo: 'm2', modo: 'min', de: 1000 }], [], AGORA))).toEqual([
      'a',
      'b',
    ]);
    expect(ids(quemEntra(BASE, [{ campo: 'm2', modo: 'max', ate: 1338 }], [], AGORA))).toEqual([
      'a',
      'c',
    ]);
    expect(ids(quemEntra(BASE, [{ campo: 'm2', modo: 'exato', de: 450 }], [], AGORA))).toEqual([
      'c',
    ]);
    expect(
      ids(quemEntra(BASE, [{ campo: 'm2', modo: 'entre', de: 400, ate: 1500 }], [], AGORA)),
    ).toEqual(['a', 'c']);
  });

  it('última conversa: nos últimos dias ou sem conversa há mais de', () => {
    expect(ids(quemEntra(BASE, [{ campo: 'ultima', modo: 'mais', dias: 3 }], [], AGORA))).toEqual([
      'b',
    ]);
    expect(ids(quemEntra(BASE, [{ campo: 'ultima', modo: 'dentro', dias: 1 }], [], AGORA))).toEqual(
      ['a', 'c', 'd'],
    );
  });

  it('quem atende: a IA ou a pessoa', () => {
    expect(ids(quemEntra(BASE, [{ campo: 'resp', valores: ['p1'] }], [], AGORA))).toEqual(['d']);
    expect(ids(quemEntra(BASE, [{ campo: 'resp', valores: ['IA'] }], [], AGORA))).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('quem foi tirado à mão não entra', () => {
    expect(ids(quemEntra(BASE, [{ campo: 'regiao', valores: ['Pipa'] }], ['a'], AGORA))).toEqual([
      'b',
    ]);
  });

  it('característica pela metade não filtra ninguém', () => {
    const k: Criterio[] = [
      { campo: 'm2', modo: 'min', de: null },
      { campo: 'temp', valores: [] },
    ];
    expect(k.some(ativo)).toBe(false);
    expect(quemEntra(BASE, k, [], AGORA)).toHaveLength(4);
  });
});

describe('situação de cada cliente para a mensagem', () => {
  it('24 h abertas, fora das 24 h, pediu para sair e cortesia de 72 h', () => {
    expect(situacao(cliente({ id: '1', ultima_do_cliente: horasAtras(3) }), AGORA)).toBe('gratis');
    expect(situacao(cliente({ id: '2', ultima_do_cliente: horasAtras(30) }), AGORA)).toBe('modelo');
    expect(situacao(cliente({ id: '3', nao_contatar: true }), AGORA)).toBe('saiu');
    expect(
      situacao(
        cliente({ id: '4', ultima_do_cliente: horasAtras(100), ultima_nossa: horasAtras(30) }),
        AGORA,
      ),
    ).toBe('cortesia');
    // Mandamos há mais de 72 h e ele não respondeu: volta a poder receber.
    expect(
      situacao(
        cliente({ id: '5', ultima_do_cliente: horasAtras(200), ultima_nossa: horasAtras(80) }),
        AGORA,
      ),
    ).toBe('modelo');
  });

  it('conta por situação e por temperatura', () => {
    const ct = contar(BASE, AGORA);
    expect(ct.gratis.map((c) => c.id)).toEqual(['a', 'c', 'd']);
    expect(ct.modelo.map((c) => c.id)).toEqual(['b']);
    expect([ct.quente, ct.morno, ct.frio]).toEqual([2, 1, 1]);
  });
});

describe('frases', () => {
  const nomes = (_c: string, v: string) =>
    v === 'quente' ? 'Quente' : v === 'morno' ? 'Morno' : v;

  it('faixas', () => {
    expect(textoDaFaixa({ campo: 'm2', modo: 'min', de: 1000 })).toBe('a partir de 1.000 m²');
    expect(textoDaFaixa({ campo: 'preco', modo: 'max', ate: 500_000 })).toBe('até R$ 500 mil');
    expect(textoDaFaixa({ campo: 'preco', modo: 'entre', de: 334_500, ate: 1_050_000 })).toBe(
      'de R$ 334,5 mil a R$ 1,05 mi',
    );
  });

  it('rótulo e nome sugerido', () => {
    expect(rotuloDoCriterio({ campo: 'temp', valores: ['quente', 'morno'] }, nomes)).toBe(
      'Quente ou Morno',
    );
    expect(rotuloDoCriterio({ campo: 'ultima', modo: 'mais', dias: 3 }, nomes)).toBe(
      'Sem conversa há mais de 3 dias',
    );
    expect(
      nomeSugerido(
        [
          { campo: 'temp', valores: ['quente'] },
          { campo: 'm2', modo: 'min', de: 1000 },
        ],
        nomes,
      ),
    ).toBe('Quente · Metragem a partir de 1.000 m²');
    expect(nomeSugerido([], nomes)).toBe('Todos os clientes');
  });
});

describe('sugestões prontas', () => {
  it('só aparece sugestão que pega alguém; a região mais procurada entra', () => {
    const s = sugestoes(BASE, AGORA).map((x) => x.id);
    expect(s).toContain('quentes');
    expect(s).toContain('regiao-Pipa');
    expect(s).not.toContain('visita');
    expect(s).toContain('sumiram');
  });
});

describe('textoPara (mensagem ao lote)', () => {
  const base = { nome: 'ana maria', imovel: 'IM0001', imovel_titulo: 'Casa na Estrela do Mar' };
  it('põe o primeiro nome e o título do imóvel', () => {
    expect(textoPara('Oi, {nome}! Sobre {imóvel}: ainda tem interesse?', base)).toBe(
      'Oi, Ana! Sobre Casa na Estrela do Mar: ainda tem interesse?',
    );
  });
  it('sem título, o código; sem imóvel, "o imóvel"; {imovel} sem acento também vale', () => {
    expect(textoPara('{imovel}', { ...base, imovel_titulo: null })).toBe('IM0001');
    expect(textoPara('Sobre {imóvel}', { ...base, imovel: null, imovel_titulo: null })).toBe(
      'Sobre o imóvel',
    );
  });
  it('sem nome (telefone no lugar), a palavra sai com a vírgula', () => {
    const semNome = { ...base, nome: '(84) 99923-0001' };
    expect(textoPara('Oi, {nome}, tudo bem?', semNome)).toBe('Oi, tudo bem?');
    expect(textoPara('{nome}, temos novidade', semNome)).toBe('temos novidade');
  });
});

describe('lote da Prospecção (09/12/2026)', () => {
  const indicados = [
    cliente({ id: 'q', temperatura: 'quente', indicado_para: ['TE0007'] }),
    cliente({ id: 'p', temperatura: null, parceiro: true, indicado_para: ['TE0007', 'IM0001'] }),
    cliente({ id: 'o', temperatura: 'frio', indicado_para: ['IM0001'] }),
  ];
  const doTe0007: Criterio[] = [{ campo: 'publico', valores: ['TE0007'] }];

  it('entra quem a Prospecção indicou para o anúncio, Parceiro incluído', () => {
    expect(quemEntra(indicados, doTe0007, [], AGORA).map((c) => c.id)).toEqual(['q', 'p']);
  });

  it('quem foi tirado à mão não volta', () => {
    expect(quemEntra(indicados, doTe0007, ['p'], AGORA).map((c) => c.id)).toEqual(['q']);
  });

  it('o Parceiro sem temperatura não entra no filtro de temperatura e conta à parte', () => {
    expect(
      quemEntra(indicados, [{ campo: 'temp', valores: ['frio', 'quente'] }], [], AGORA),
    ).toHaveLength(2);
    const ct = contar(indicados, AGORA);
    expect([ct.quente, ct.frio, ct.parceiro]).toEqual([1, 1, 1]);
  });

  it('o Parceiro sem temperatura não entra nos lotes da equipe', () => {
    expect(quemEntra(indicados, [], [], AGORA).map((c) => c.id)).toEqual(['q', 'o']);
    expect(
      quemEntra(indicados, [{ campo: 'ultima', modo: 'dentro', dias: 30 }], [], AGORA).map(
        (c) => c.id,
      ),
    ).toEqual(['q', 'o']);
  });

  it('{imóvel} vira o anúncio do lote da Prospecção', () => {
    const c = { nome: 'Marina Alves', imovel: 'IM0001', imovel_titulo: 'Casa na Estrela do Mar' };
    expect(textoPara('Oi, {nome}! Sobre {imóvel}.', c, 'Terreno em Pipa')).toBe(
      'Oi, Marina! Sobre Terreno em Pipa.',
    );
    expect(textoPara('Sobre {imóvel}.', c)).toBe('Sobre Casa na Estrela do Mar.');
  });

  it('o lote da Prospecção só aparece com o anúncio no ar', () => {
    const anuncio = {
      codigo: 'TE0007',
      titulo: 'T',
      situacao: 'no_ar',
      excluido: false,
      capa: null,
    };
    expect(loteDaProspeccaoVisivel({ feito_por: 'prospeccao', anuncio })).toBe(true);
    expect(
      loteDaProspeccaoVisivel({
        feito_por: 'prospeccao',
        anuncio: { ...anuncio, situacao: 'pausado' },
      }),
    ).toBe(false);
    expect(
      loteDaProspeccaoVisivel({ feito_por: 'prospeccao', anuncio: { ...anuncio, excluido: true } }),
    ).toBe(false);
    expect(loteDaProspeccaoVisivel({ feito_por: 'prospeccao', anuncio: null })).toBe(false);
    expect(loteDaProspeccaoVisivel({ feito_por: null, anuncio })).toBe(false);
  });

  it('o rótulo diz de quem é a indicação', () => {
    expect(rotuloDoCriterio(doTe0007[0]!, (_c, v) => v)).toBe(
      'Indicados pela Prospecção para TE0007',
    );
  });
});
