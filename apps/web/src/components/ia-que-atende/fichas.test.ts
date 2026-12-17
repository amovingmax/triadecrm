import { describe, expect, it } from 'vitest';

import {
  acharFicha,
  contarInstrucoes,
  emFrase,
  lerNota,
  montarFichas,
  partirEmItens,
  tituloCurto,
  tituloDaFicha,
  validadeDoMercado,
  type AnuncioDaFicha,
  type NotaDoCaderno,
} from './fichas';

const nota = (id: number, texto: string, extra: Partial<NotaDoCaderno> = {}): NotaDoCaderno => ({
  id,
  texto,
  origem: 'tela',
  criadoEm: '2026-12-17T10:00:00-03:00',
  anuncioIds: null,
  papel: null,
  ...extra,
});

const anuncio = (id: string, extra: Partial<AnuncioDaFicha> = {}): AnuncioDaFicha => ({
  id,
  codigo: id.toUpperCase(),
  titulo: `Imóvel ${id}`,
  situacao: 'no_ar',
  tipo: 'terreno',
  negocio: 'venda',
  preco_venda: 100000,
  preco_aluguel: null,
  periodo_aluguel: 'mensal',
  area_util: null,
  area_total: 1000,
  quartos: null,
  suites: null,
  banheiros: null,
  vagas: null,
  condominio: null,
  iptu: null,
  bairro: 'Pipa',
  cidade: 'Tibau do Sul',
  endereco: null,
  capa: null,
  ...extra,
});

describe('partirEmItens', () => {
  it('separa os itens pela letra depois de ponto, dois-pontos ou do começo', () => {
    expect(partirEmItens('É o terreno de 900 m². (a) Tem água. (b) Não tem luz (dono, 16/12).')).toEqual({
      abertura: 'É o terreno de 900 m².',
      itens: [
        { letra: 'a', texto: 'Tem água.' },
        { letra: 'b', texto: 'Não tem luz (dono, 16/12).' },
      ],
    });
  });

  it('a letra citada no meio da frase continua frase', () => {
    const r = partirEmItens('(a) Siga a nota 10 (f) e o "corretor" (d). (b) Fim.');
    expect(r.itens.map((i) => i.letra)).toEqual(['a', 'b']);
    expect(r.itens[0]!.texto).toBe('Siga a nota 10 (f) e o "corretor" (d).');
  });

  it('item depois de aspas e depois da data de quem ensinou', () => {
    const r = partirEmItens('(a) Diga: "Quer a planta?" (b) Respondeu: siga. (c) Fim (dono, 16/12) (d) "É longe": só.');
    expect(r.itens.map((i) => i.letra)).toEqual(['a', 'b', 'c', 'd']);
    expect(r.itens[2]!.texto).toBe('Fim (dono, 16/12)');
  });

  it('nota sem itens é só abertura', () => {
    expect(partirEmItens('Cliente que veio de um anúncio.')).toEqual({
      abertura: 'Cliente que veio de um anúncio.',
      itens: [],
    });
  });

  it('abertura + itens guardam o texto inteiro (nada some da tela)', () => {
    const corpo = 'Abre aqui: (a) um; (b) dois! (c) três (equipe, 17/12).';
    const r = partirEmItens(corpo);
    const junto = [r.abertura, ...r.itens.map((i) => `(${i.letra}) ${i.texto}`)].join(' ');
    expect(junto.replace(/\s+/g, '')).toBe(corpo.replace(/\s+/g, ''));
  });
});

describe('lerNota', () => {
  it('ficha principal, continuação, assunto e mercado', () => {
    expect(lerNota(nota(54, 'FICHA 4. TERRENO EM PIPA, TIBAU DO SUL (dono, 16/12): seis lotes. (a) Um.'), true))
      .toMatchObject({ rotulo: 'Ficha do imóvel', numero: 'Ficha 4', abertura: 'seis lotes.' });
    expect(lerNota(nota(79, 'FICHA 4. TERRENOS EM PIPA, CONTINUAÇÃO: (a) Escritura.')).rotulo).toBe('Continuação');
    expect(lerNota(nota(88, 'FICHA 4. TERRENOS EM PIPA, LINK DO MAPA (dono, 16/12): mande o link.')).rotulo).toBe(
      'Link do mapa',
    );
    expect(lerNota(nota(60, 'MERCADO · TERRENO DE 900 M² EM NATAL: Dados. (a) Preço.')).rotulo).toBe('Mercado');
  });

  it('geral numerada, título sem número e título com parêntese comprido', () => {
    expect(lerNota(nota(49, '8. A IMOVA E A DOCUMENTAÇÃO: Fatos. (a) CRECI.')).rotulo).toBe('A Imova e a documentação');
    expect(lerNota(nota(58, 'FERIADOS E RECESSOS: Nestes dias a equipe não atende.'))).toMatchObject({
      rotulo: 'Feriados e recessos',
      abertura: 'Nestes dias a equipe não atende.',
    });
    const longa = `16. CONVERSA QUE CATIVA (dono, 14/12; ${'vale mais que as outras notas; '.repeat(6)}): Fale bem.`;
    const lida = lerNota(nota(84, longa));
    expect(lida.rotulo).toBe('Conversa que cativa');
    expect(lida.abertura).toMatch(/^\(dono, 14\/12;/);
  });

  it('sem título, a primeira frase curta faz o papel dele', () => {
    expect(lerNota(nota(81, 'Cliente que veio de um anúncio. Quando a conversa diz o anúncio, é dele.'))).toMatchObject({
      rotulo: 'Cliente que veio de um anúncio',
      abertura: 'Quando a conversa diz o anúncio, é dele.',
    });
  });
});

describe('montarFichas', () => {
  const pipa = ['te7', 'te8', 'te5'];
  const notas = [
    nota(41, '0. COMO LER ESTE CADERNO: (a) Nada de inventar.'),
    nota(42, '1. VOZ: Cordial.'),
    nota(76, '9b. REGRAS FIRMES, CONTINUAÇÃO: (h) Mais.'),
    nota(50, '9. REGRAS FIRMES: (a) Curto.'),
    nota(59, '10. VANTAGENS DE MERCADO: (a) Siga.'),
    nota(81, 'Cliente que veio de um anúncio.'),
    nota(85, 'FICHA 4. TERRENOS EM PIPA, CONTINUAÇÃO: (a) Direto com o dono.', { papel: 'ficha', anuncioIds: pipa }),
    nota(54, 'FICHA 4. TERRENO EM PIPA, VIZINHO AO PARQUE: (a) Seis lotes. (b) Água.', {
      papel: 'ficha',
      anuncioIds: ['te7', 'te8'],
    }),
    nota(64, 'MERCADO · TERRENOS EM PIPA: (a) Abaixo da média.', { anuncioIds: pipa }),
    nota(88, 'FICHA 4. TERRENOS EM PIPA, LINK DO MAPA: mande.', { anuncioIds: ['te5'] }),
    nota(63, 'MERCADO · TERRENO EM CAPIM MACIO: (a) Raro.', { anuncioIds: ['te1'] }),
    nota(90, 'FICHA 10. CASA DE OUTRO LUGAR: (a) Saiu.', { papel: 'ficha', anuncioIds: ['excluido'] }),
  ];
  const anuncios = [
    anuncio('te5', { situacao: 'pausado', titulo: '4 terrenos para venda com 2.550 m² cada em Pipa - Tibau do Sul' }),
    anuncio('te7', { titulo: 'Terreno à venda com 1.338 m² em Pipa - Tibau do Sul/RN - Ao lado do Parque Estadual' }),
    anuncio('te8', { titulo: '3 terrenos à venda com 2.000 m² cada em Pipa' }),
    anuncio('te1', { titulo: 'Terreno à venda com 3.000 m² em Capim Macio - Natal/RN', bairro: 'Capim Macio' }),
    anuncio('sem', { situacao: 'rascunho', titulo: 'Casa sem instrução | R$ 100 mil' }),
  ];
  const caderno = montarFichas(notas, anuncios);

  it('as gerais seguem o número da nota (9b depois do 9), e as sem número vão no fim', () => {
    expect(caderno.gerais.map((n) => n.id)).toEqual([41, 42, 50, 76, 59, 81]);
  });

  it('os anúncios que dividem notas viram uma ficha só', () => {
    const f = acharFicha(caderno, 'te5')!;
    expect(f.anuncios.map((a) => a.id)).toEqual(['te7', 'te8', 'te5']);
    expect(f.chave).toBe('te7');
    expect(f.notas.map((n) => n.id)).toEqual([54, 85, 88]);
    expect(f.mercado.map((n) => n.id)).toEqual([64]);
    expect(tituloDaFicha(f)).toBe('Terreno em Pipa');
    expect(contarInstrucoes(f)).toBe(2 + 1 + 1 + 1);
  });

  it('toda nota cai em um lugar só (nada se perde)', () => {
    const naTela = [...caderno.gerais, ...caderno.fichas.flatMap((f) => [...f.notas, ...f.mercado])];
    expect(naTela.map((n) => n.id).sort((a, b) => a - b)).toEqual(notas.map((n) => n.id).sort((a, b) => a - b));
  });

  it('o anúncio sem nota ganha ficha vazia, no fim; o excluído aparece pela nota', () => {
    const ultima = caderno.fichas.at(-1)!;
    expect(ultima.chave).toBe('sem');
    expect(contarInstrucoes(ultima)).toBe(0);
    expect(tituloDaFicha(ultima)).toBe('Casa sem instrução');
    const fora = acharFicha(caderno, 'excluido')!;
    expect(fora.anuncios).toEqual([]);
    expect(fora.anunciosFora).toEqual(['excluido']);
  });

  it('a ficha de um anúncio só tem o título dele, curto', () => {
    expect(tituloDaFicha(acharFicha(caderno, 'te1')!)).toBe('Terreno à venda com 3.000 m² em Capim Macio');
  });
});

describe('textos', () => {
  it('emFrase mantém siglas e nomes', () => {
    expect(emFrase('E-MAIL PARA OFERTAS')).toBe('E-mail para ofertas');
    expect(emFrase('NOVIDADE DOS LOTES DE PIPA')).toBe('Novidade dos lotes de Pipa');
    expect(emFrase('O CRECI DA IMOVA')).toBe('O CRECI da Imova');
  });

  it('tituloCurto corta no primeiro separador', () => {
    expect(tituloCurto('Repasse Loja de Plantas + Casa Anexa | R$ 120 mil | Aluguel R$ 5.500')).toBe(
      'Repasse Loja de Plantas + Casa Anexa',
    );
    expect(tituloCurto('Terreno Comercial 3.500–5.000 m² na Área da BONOR')).toBe(
      'Terreno Comercial 3.500–5.000 m² na Área da BONOR',
    );
    expect(tituloCurto('Sala comercial 38m2 - Ponta Negra - Natal -RN ( AV. Engenheiro Roberto Freire )')).toBe(
      'Sala comercial 38m2',
    );
  });

  it('validade do mercado', () => {
    expect(validadeDoMercado('Dados reunidos em novembro de 2026, valem até 15/03/2027 (renovados)')).toBe('15/03/2027');
    expect(validadeDoMercado('sem data')).toBeNull();
  });
});
