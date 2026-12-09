/**
 * As vantagens por anúncio (09/12/2026, a proposta B escolhida pelo dono: "lista e ficha").
 *
 * Pedido: "essa tela fique mais organizada e seja possível a gente visualizar as vantagens
 * aprovadas também... uma tela onde veríamos todas as vantagens aprovadas para cada
 * anúncio", com a foto do anúncio como capa e as vantagens de cada anúncio dentro dele.
 *
 * Aqui só a conta: juntar os imóveis com vantagem (`porImovel`, o mesmo de Ajustes) com os
 * anúncios do CRM (foto de capa, lugar, preço, situação), na ordem da tela, com os filtros.
 * O imóvel que tem vantagem e não está nos Anúncios do CRM (só no portal) entra sem foto;
 * o anúncio sem vantagem nenhuma entra em "Sem vantagem".
 */
import type { ImovelComVantagens } from '@/components/admin/mercado-vantagens-regras';

import { SITUACOES, precoDoAnuncio, type AnuncioNaLista } from '../tipos';

export type AnuncioDaLista = Pick<
  AnuncioNaLista,
  | 'codigo'
  | 'titulo'
  | 'situacao'
  | 'bairro'
  | 'cidade'
  | 'capa'
  | 'negocio'
  | 'preco_venda'
  | 'preco_aluguel'
  | 'periodo_aluguel'
>;

export type AnuncioComVantagens = {
  codigo: string;
  titulo: string;
  /** "Ponta Negra · Natal"; nulo quando o imóvel não está nos Anúncios do CRM. */
  lugar: string | null;
  preco: string | null;
  /** "No ar", "Rascunho", "Fora do ar"; nulo fora dos Anúncios do CRM. */
  situacao: string | null;
  /** O caminho da capa no balde público `anuncios`. */
  capa: string | null;
  noCrm: boolean;
  im: ImovelComVantagens;
  /** Uma vantagem que já tinha sido aprovada voltou para aprovação: a IA parou de usar. */
  voltou: boolean;
};

export type FiltroDasVantagens = 'todos' | 'esperando' | 'em_uso' | 'sem';

export const FILTROS_DAS_VANTAGENS: readonly { id: FiltroDasVantagens; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'esperando', rotulo: 'Esperando aprovação' },
  { id: 'em_uso', rotulo: 'A IA usa' },
  { id: 'sem', rotulo: 'Sem vantagem' },
];

function vazio(codigo: string, titulo: string): ImovelComVantagens {
  return { codigo, titulo, propostas: [], emUso: [], fora: [], naoDiga: [], ultimaConta: null };
}

function peso(a: AnuncioComVantagens): number {
  if (a.voltou) return 0;
  if (a.im.propostas.length > 0) return 1;
  if (a.im.emUso.length > 0) return 2;
  return 3;
}

/**
 * Cada anúncio do CRM (sem os excluídos: quem chama passa a lista da aba) com as suas
 * vantagens, mais os imóveis com vantagem que não estão nos Anúncios. Ordem: o que voltou
 * para aprovação, o que espera, o que a IA usa, o resto; depois o código.
 */
export function juntarComAnuncios(
  imoveis: readonly ImovelComVantagens[],
  anuncios: readonly AnuncioDaLista[],
): AnuncioComVantagens[] {
  const porCodigo = new Map(imoveis.map((im) => [im.codigo, im]));
  const lista: AnuncioComVantagens[] = [];
  const vistos = new Set<string>();
  for (const a of anuncios) {
    if (vistos.has(a.codigo)) continue;
    vistos.add(a.codigo);
    const im = porCodigo.get(a.codigo) ?? vazio(a.codigo, a.titulo);
    lista.push({
      codigo: a.codigo,
      titulo: a.titulo?.trim() || im.titulo,
      lugar: [a.bairro, a.cidade].filter((p) => p && p.trim()).join(' · ') || null,
      preco: precoDoAnuncio(a),
      situacao: SITUACOES[a.situacao] ?? null,
      capa: a.capa,
      noCrm: true,
      im,
      voltou: false,
    });
  }
  for (const im of imoveis) {
    if (vistos.has(im.codigo)) continue;
    lista.push({
      codigo: im.codigo,
      titulo: im.titulo,
      lugar: null,
      preco: null,
      situacao: null,
      capa: null,
      noCrm: false,
      im,
      voltou: false,
    });
  }
  for (const item of lista) {
    item.voltou = item.im.propostas.some((x) => x.v.aprovado_em !== null);
  }
  return lista.sort((a, b) => peso(a) - peso(b) || a.codigo.localeCompare(b.codigo, 'pt-BR'));
}

export function noFiltro(
  lista: readonly AnuncioComVantagens[],
  filtro: FiltroDasVantagens,
): AnuncioComVantagens[] {
  switch (filtro) {
    case 'esperando':
      return lista.filter((a) => a.im.propostas.length > 0);
    case 'em_uso':
      return lista.filter((a) => a.im.emUso.length > 0);
    case 'sem':
      return lista.filter((a) => a.im.propostas.length === 0 && a.im.emUso.length === 0);
    default:
      return [...lista];
  }
}

export function contagemDosFiltros(
  lista: readonly AnuncioComVantagens[],
): Record<FiltroDasVantagens, number> {
  return {
    todos: lista.length,
    esperando: noFiltro(lista, 'esperando').length,
    em_uso: noFiltro(lista, 'em_uso').length,
    sem: noFiltro(lista, 'sem').length,
  };
}

/** Os três números do alto da tela. */
export function resumoDasVantagens(lista: readonly AnuncioComVantagens[]): {
  esperando: number;
  emUso: number;
  anunciosParaOlhar: number;
} {
  return {
    esperando: lista.reduce((s, a) => s + a.im.propostas.length, 0),
    emUso: lista.reduce((s, a) => s + a.im.emUso.length, 0),
    anunciosParaOlhar: lista.filter((a) => a.im.propostas.length > 0).length,
  };
}

/** O anúncio aberto na ficha: o escolhido, se ainda estiver no filtro; senão, o primeiro. */
export function anuncioDaFicha(
  lista: readonly AnuncioComVantagens[],
  codigo: string | null,
): AnuncioComVantagens | null {
  return lista.find((a) => a.codigo === codigo) ?? lista[0] ?? null;
}
