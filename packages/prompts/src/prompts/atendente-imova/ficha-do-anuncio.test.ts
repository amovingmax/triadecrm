import { describe, expect, it } from 'vitest';

import { linhaDaFicha, medidasDoTerreno } from './ficha-do-anuncio';
import { linhaDoImovelV2, montarBaseV2 } from './v2';

describe('linhaDaFicha', () => {
  it('escreve rótulo e resposta, na ordem dos rótulos e não na do objeto', () => {
    expect(linhaDaFicha({ murado: 'Sim', topografia: 'Plano', perto: ['Praia', 'Mercado'] })).toBe(
      'O que tem perto: Praia, Mercado; Terreno plano ou inclinado: Plano; Murado: Sim',
    );
  });

  it('vazia, nula, lista ou só com "Não sei" dá null', () => {
    expect(linhaDaFicha({})).toBeNull();
    expect(linhaDaFicha(null)).toBeNull();
    expect(linhaDaFicha(['Sim'])).toBeNull();
    expect(linhaDaFicha({ sol: 'Não sei', restricao: ['Não sei'], murado: '  ' })).toBeNull();
  });

  it('chave que a IA ainda não conhece entra com o nome da chave, no fim', () => {
    expect(linhaDaFicha({ piso_novo: 'Porcelanato', murado: 'Sim' })).toBe(
      'Murado: Sim; piso novo: Porcelanato',
    );
  });

  it('problema na matrícula vai com o aviso de passar para a equipe', () => {
    expect(linhaDaFicha({ matricula: 'Tem' })).toBe(
      'Dívida, penhora ou problema na matrícula: Tem (não detalhe ao cliente; passe a conversa para a equipe)',
    );
    expect(linhaDaFicha({ matricula: 'Nenhum' })).toBe(
      'Dívida, penhora ou problema na matrícula: Nenhum',
    );
  });

  it('telefone escrito na ficha não chega ao modelo', () => {
    expect(linhaDaFicha({ visitas: 'Chave com o porteiro, (84) 99988-7766' })).toBe(
      'Visitas: Chave com o porteiro, (telefone)',
    );
  });
});

describe('medidasDoTerreno', () => {
  it('frente e fundo, só uma, ou nada', () => {
    expect(medidasDoTerreno(12.5, 30)).toBe('medidas 12,5 m de frente × 30 m de fundo');
    expect(medidasDoTerreno(10, null)).toBe('medidas 10 m de frente');
    expect(medidasDoTerreno(null, undefined)).toBeNull();
    expect(medidasDoTerreno(0, 0)).toBeNull();
  });
});

describe('a linha do imóvel com a ficha', () => {
  const casa = {
    codigo: 'IM0009',
    situacao: 'no_ar',
    tipo: 'casa',
    negocio: 'venda',
    preco_venda: 450000,
    quartos: 3,
    suites: 1,
    vagas: 2,
    bairro: 'Ponta Negra',
    cidade: 'Natal',
    estado: 'RN',
    largura_terreno: 10,
    comprimento_terreno: 25,
    ficha: {
      pagamento: ['Financiamento', 'FGTS'],
      averbada: 'Sim',
      documentacao: 'Escritura registrada',
    },
    descricao: 'Casa térrea.',
  };

  it('a IA lê quartos, vagas, medidas e as respostas da equipe', () => {
    const linha = linhaDoImovelV2(casa);
    expect(linha).toContain('3 quartos (1 suíte), 2 vagas');
    expect(linha).toContain('medidas 10 m de frente × 25 m de fundo');
    expect(linha).toContain(
      '  Detalhes do anúncio: Formas de pagamento aceitas: Financiamento, FGTS; Construção averbada (sem averbação o banco não financia): Sim; Documentação: Escritura registrada',
    );
    // A descrição continua por último.
    expect(linha.trim().endsWith('Descrição: Casa térrea.')).toBe(true);
  });

  it('sem ficha e sem medidas, a linha é a de antes, byte a byte', () => {
    const { ficha: _f, largura_terreno: _l, comprimento_terreno: _c, ...antes } = casa;
    const linha = linhaDoImovelV2({ ...antes, ficha: {} });
    expect(linha).toBe(linhaDoImovelV2(antes));
    expect(linha).not.toContain('Detalhes do anúncio');
    expect(linha).not.toContain('medidas');
  });

  it('todo anúncio que existir entra na base com a sua ficha', () => {
    const base = montarBaseV2({
      caderno: [],
      imoveis: [casa, { codigo: 'TE0042', tipo: 'terreno', ficha: { murado: 'Sim' } }],
    });
    expect(base).toContain('IMÓVEIS (aba Anúncios; 2 no total)');
    expect(base).toContain('- TE0042');
    expect(base).toContain('Detalhes do anúncio: Murado: Sim');
  });
});
