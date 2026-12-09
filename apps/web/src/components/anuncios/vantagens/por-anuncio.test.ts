import { describe, expect, it } from 'vitest';

import type {
  ImovelComVantagens,
  VantagemDoMercado,
  VantagemNaTela,
} from '@/components/admin/mercado-vantagens-regras';

import {
  anuncioDaFicha,
  contagemDosFiltros,
  juntarComAnuncios,
  noFiltro,
  resumoDasVantagens,
  type AnuncioDaLista,
} from './por-anuncio';

function item(
  extra: Partial<VantagemDoMercado> = {},
  situacao: VantagemNaTela['situacao'] = 'proposta',
): VantagemNaTela {
  return { v: { id: 'v', aprovado_em: null, ...extra } as VantagemDoMercado, situacao };
}

function imovel(codigo: string, partes: Partial<ImovelComVantagens> = {}): ImovelComVantagens {
  return {
    codigo,
    titulo: `Título ${codigo}`,
    propostas: [],
    emUso: [],
    fora: [],
    naoDiga: [],
    ultimaConta: null,
    ...partes,
  };
}

function anuncio(codigo: string, extra: Partial<AnuncioDaLista> = {}): AnuncioDaLista {
  return {
    codigo,
    titulo: `Anúncio ${codigo}`,
    situacao: 'no_ar',
    bairro: 'Pipa',
    cidade: 'Tibau do Sul',
    capa: `${codigo}/capa.jpg`,
    negocio: 'venda',
    preco_venda: 500000,
    preco_aluguel: null,
    periodo_aluguel: 'mensal',
    ...extra,
  } as AnuncioDaLista;
}

describe('as vantagens por anúncio (09/12/2026, proposta B)', () => {
  const imoveis = [
    imovel('TE0007', { emUso: [item({ id: 'a' }, 'aprovada'), item({ id: 'b' }, 'aprovada')] }),
    imovel('TE0008', { propostas: [item({ id: 'c', aprovado_em: '2026-11-27T12:42:00Z' })] }),
    imovel('IM0001', { propostas: [item({ id: 'd' }), item({ id: 'e' })] }),
    imovel('Terreno Capim Macio', { propostas: [item({ id: 'f' })] }),
    imovel('PT0001', { fora: [item({ id: 'g' }, 'vencida')] }),
  ];
  const anuncios = [
    anuncio('TE0005', { situacao: 'pausado' }),
    anuncio('TE0007'),
    anuncio('TE0008'),
    anuncio('IM0001', { bairro: 'Ponta Negra', cidade: 'Natal', preco_venda: 1050000 }),
    anuncio('PT0001', { capa: null }),
  ];
  const lista = juntarComAnuncios(imoveis, anuncios);

  it('a que voltou para aprovação vem primeiro, depois as que esperam, as que a IA usa e o resto', () => {
    expect(lista.map((a) => a.codigo)).toEqual([
      'TE0008',
      'IM0001',
      'Terreno Capim Macio',
      'TE0007',
      'PT0001',
      'TE0005',
    ]);
    expect(lista[0]!.voltou).toBe(true);
    expect(lista.find((a) => a.codigo === 'IM0001')!.voltou).toBe(false);
  });

  it('o anúncio traz capa, lugar, preço e situação; o imóvel só do portal entra sem foto', () => {
    const im = lista.find((a) => a.codigo === 'IM0001')!;
    expect(im).toMatchObject({
      lugar: 'Ponta Negra · Natal',
      situacao: 'No ar',
      capa: 'IM0001/capa.jpg',
      noCrm: true,
    });
    expect(im.preco).toMatch(/^R\$\s1\.050\.000$/);
    const portal = lista.find((a) => a.codigo === 'Terreno Capim Macio')!;
    expect(portal).toMatchObject({
      noCrm: false,
      capa: null,
      lugar: null,
      preco: null,
      situacao: null,
    });
    expect(lista.find((a) => a.codigo === 'TE0005')!.situacao).toBe('Fora do ar');
  });

  it('o anúncio sem vantagem nenhuma também entra, com a lista vazia', () => {
    const te5 = lista.find((a) => a.codigo === 'TE0005')!;
    expect(te5.im).toMatchObject({ propostas: [], emUso: [], fora: [] });
  });

  it('os filtros e os números do alto', () => {
    expect(contagemDosFiltros(lista)).toEqual({ todos: 6, esperando: 3, em_uso: 1, sem: 2 });
    expect(noFiltro(lista, 'sem').map((a) => a.codigo)).toEqual(['PT0001', 'TE0005']);
    expect(resumoDasVantagens(lista)).toEqual({ esperando: 4, emUso: 2, anunciosParaOlhar: 3 });
  });

  it('a ficha abre o escolhido; se ele saiu do filtro, o primeiro', () => {
    expect(anuncioDaFicha(lista, 'TE0007')!.codigo).toBe('TE0007');
    expect(anuncioDaFicha(noFiltro(lista, 'esperando'), 'TE0007')!.codigo).toBe('TE0008');
    expect(anuncioDaFicha([], null)).toBeNull();
  });

  it('um código repetido na lista de anúncios aparece uma vez só', () => {
    const dobrada = juntarComAnuncios(imoveis, [anuncio('TE0007'), anuncio('TE0007')]);
    expect(dobrada.filter((a) => a.codigo === 'TE0007')).toHaveLength(1);
  });
});
