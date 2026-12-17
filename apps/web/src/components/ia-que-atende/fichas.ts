/**
 * O caderno da IA em fichas (Imova, 17/12/2026): cada imóvel com a ficha dele e o que
 * vale para todos em "Instruções gerais". Só organiza o que a tela mostra: o texto de
 * cada nota é o mesmo que a IA lê, e o endereço (`ia_caderno.anuncio_ids`) ela não lê.
 *
 * Aqui ficam as contas sem banco (testadas em `fichas.test.ts`): juntar notas e
 * anúncios em fichas, partir uma nota em itens e dar a ela um rótulo curto.
 */
import type { Negocio, PeriodoAluguel, Situacao } from '@/components/anuncios/tipos';

import { partirNota } from './formas';

export type PapelDaNota = 'ficha' | 'geral' | 'licoes' | null;

export interface NotaDoCaderno {
  readonly id: number;
  readonly texto: string;
  readonly origem: 'treino' | 'correcao' | 'tela' | 'resposta' | 'acerto';
  readonly criadoEm: string;
  /** Em qual ficha a nota mora; nulo ou vazio = Instruções gerais. */
  readonly anuncioIds: readonly string[] | null;
  /** `ficha` = a nota onde o próximo item da ficha entra; as marcadas não se movem. */
  readonly papel: PapelDaNota;
}

/** O que a ficha mostra de cada anúncio (vem de `anuncios_na_lista`). */
export interface AnuncioDaFicha {
  readonly id: string;
  readonly codigo: string;
  readonly titulo: string;
  readonly situacao: Situacao;
  readonly tipo: string;
  readonly negocio: Negocio;
  readonly preco_venda: number | null;
  readonly preco_aluguel: number | null;
  readonly periodo_aluguel: PeriodoAluguel;
  readonly area_util: number | null;
  readonly area_total: number | null;
  readonly quartos: number | null;
  readonly suites: number | null;
  readonly banheiros: number | null;
  readonly vagas: number | null;
  readonly condominio: number | null;
  readonly iptu: number | null;
  readonly bairro: string | null;
  readonly cidade: string | null;
  readonly endereco: string | null;
  readonly capa: string | null;
}

export interface Ficha {
  /** O endereço da ficha na tela: o id do primeiro anúncio dela. */
  readonly chave: string;
  readonly anuncios: readonly AnuncioDaFicha[];
  /** Ids que as notas citam e que não estão mais na lista (anúncio excluído). */
  readonly anunciosFora: readonly string[];
  /** As instruções, da ficha principal às avulsas; MERCADO fica em `mercado`. */
  readonly notas: readonly NotaDoCaderno[];
  readonly mercado: readonly NotaDoCaderno[];
}

export interface CadernoEmFichas {
  readonly gerais: readonly NotaDoCaderno[];
  readonly fichas: readonly Ficha[];
}

const ORDEM_DA_SITUACAO: Readonly<Record<AnuncioDaFicha['situacao'], number>> = {
  no_ar: 0,
  pausado: 1,
  rascunho: 2,
};

const temEndereco = (n: NotaDoCaderno): boolean => (n.anuncioIds?.length ?? 0) > 0;

export const eMercado = (n: NotaDoCaderno): boolean => /^MERCADO\s*·/u.test(n.texto.trim());

/**
 * Junta notas e anúncios em fichas. Os anúncios que dividem uma nota são o mesmo imóvel
 * (os três de Pipa); o anúncio sem nota também ganha a ficha dele, vazia.
 */
export function montarFichas(
  notas: readonly NotaDoCaderno[],
  anuncios: readonly AnuncioDaFicha[],
): CadernoEmFichas {
  // União dos anúncios que aparecem juntos numa nota.
  const pai = new Map<string, string>();
  const raiz = (x: string): string => {
    let r = x;
    while (pai.get(r) !== r) r = pai.get(r) ?? r;
    pai.set(x, r);
    return r;
  };
  const juntar = (a: string, b: string) => {
    const ra = raiz(a);
    const rb = raiz(b);
    if (ra !== rb) pai.set(rb, ra);
  };
  for (const a of anuncios) pai.set(a.id, a.id);
  for (const n of notas) {
    for (const id of n.anuncioIds ?? []) if (!pai.has(id)) pai.set(id, id);
    const [primeiro, ...resto] = n.anuncioIds ?? [];
    if (primeiro) for (const id of resto) juntar(primeiro, id);
  }

  const porAnuncio = new Map(anuncios.map((a) => [a.id, a]));
  const grupos = new Map<string, { anuncios: AnuncioDaFicha[]; fora: string[]; notas: NotaDoCaderno[] }>();
  const grupo = (id: string) => {
    const r = raiz(id);
    let g = grupos.get(r);
    if (!g) {
      g = { anuncios: [], fora: [], notas: [] };
      grupos.set(r, g);
    }
    return g;
  };
  for (const id of pai.keys()) {
    const a = porAnuncio.get(id);
    if (a) grupo(id).anuncios.push(a);
    else grupo(id).fora.push(id);
  }
  const gerais: NotaDoCaderno[] = [];
  for (const n of notas) {
    if (temEndereco(n)) grupo(n.anuncioIds![0]!).notas.push(n);
    else gerais.push(n);
  }

  const fichas: Ficha[] = [];
  for (const g of grupos.values()) {
    // Só ficha que mostra alguma coisa: anúncio da lista ou nota.
    if (g.anuncios.length === 0 && g.notas.length === 0) continue;
    const anunciosDaFicha = [...g.anuncios].sort(
      (a, b) =>
        ORDEM_DA_SITUACAO[a.situacao] - ORDEM_DA_SITUACAO[b.situacao] ||
        a.codigo.localeCompare(b.codigo, 'pt-BR'),
    );
    const doImovel = g.notas.filter((n) => !eMercado(n)).sort(ordemDasNotasDaFicha);
    const mercado = g.notas.filter(eMercado).sort((a, b) => a.id - b.id);
    fichas.push({
      chave: anunciosDaFicha[0]?.id ?? [...g.fora].sort()[0]!,
      anuncios: anunciosDaFicha,
      anunciosFora: [...g.fora].sort(),
      notas: doImovel,
      mercado,
    });
  }
  // Primeiro quem tem instrução; entre elas, o imóvel no ar antes; depois pelo nome.
  fichas.sort((a, b) => {
    const vazia = Number(contarInstrucoes(a) === 0) - Number(contarInstrucoes(b) === 0);
    if (vazia !== 0) return vazia;
    const sa = a.anuncios[0] ? ORDEM_DA_SITUACAO[a.anuncios[0].situacao] : 3;
    const sb = b.anuncios[0] ? ORDEM_DA_SITUACAO[b.anuncios[0].situacao] : 3;
    return sa - sb || tituloDaFicha(a).localeCompare(tituloDaFicha(b), 'pt-BR');
  });
  return { gerais: [...gerais].sort(ordemDasGerais), fichas };
}

/** A ficha principal primeiro (a mais antiga marcada), depois as outras na ordem do caderno. */
function ordemDasNotasDaFicha(a: NotaDoCaderno, b: NotaDoCaderno): number {
  const pa = a.papel === 'ficha' ? 0 : 1;
  const pb = b.papel === 'ficha' ? 0 : 1;
  return pa - pb || a.id - b.id;
}

/** "0." … "9", "9b", "10" … pela ordem do número; as sem número, depois, pela ordem do caderno. */
function ordemDasGerais(a: NotaDoCaderno, b: NotaDoCaderno): number {
  const na = numeroDaGeral(a.texto);
  const nb = numeroDaGeral(b.texto);
  if (na && nb) return na[0] - nb[0] || na[1].localeCompare(nb[1]) || a.id - b.id;
  if (na) return -1;
  if (nb) return 1;
  return a.id - b.id;
}

function numeroDaGeral(texto: string): [number, string] | null {
  const m = /^(\d+)([a-z]?)\s*[.)]\s/u.exec(texto.trim());
  return m ? [Number(m[1]), m[2] ?? ''] : null;
}

/** A ficha de um endereço (`chave` ou o id de qualquer anúncio dela). */
export function acharFicha(caderno: CadernoEmFichas, chave: string): Ficha | null {
  return (
    caderno.fichas.find(
      (f) => f.chave === chave || f.anuncios.some((a) => a.id === chave) || f.anunciosFora.includes(chave),
    ) ?? null
  );
}

/** Todos os ids de anúncio da ficha (os da lista e os que só as notas citam). */
export function idsDaFicha(f: Ficha): string[] {
  return [...f.anuncios.map((a) => a.id), ...f.anunciosFora];
}

// ---------------------------------------------------------------------------
// Uma nota por dentro
// ---------------------------------------------------------------------------

export interface ItemDaNota {
  readonly letra: string | null;
  readonly texto: string;
}

export interface NotaEmItens {
  /** O rótulo curto do bloco ("Ficha do imóvel", "Continuação", "Mercado", "Voz"…). */
  readonly rotulo: string;
  /** O número da nota no caderno ("4", "9b", "MERCADO"), para quem quer a origem. */
  readonly numero: string | null;
  /**
   * O cabeçalho como está no caderno ("FICHA 4. TERRENO EM PIPA, … (dono, 16/12)"),
   * que o rótulo encurta: aparece em "Mostrar origem", para nada sumir da tela.
   */
  readonly cabecalho: string | null;
  /** O que vem antes do "(a)": a frase que apresenta o imóvel ou a regra. */
  readonly abertura: string | null;
  readonly itens: readonly ItemDaNota[];
}

/**
 * Os itens "(a) … (b) …" da nota, para ler em lista. Só a letra sozinha entre
 * parênteses, depois de espaço ou do começo, conta como item: "(dono, 16/12)" e
 * "nota 16 (c)" no meio da frase continuam frase (a letra de "(c)" ali vem depois de
 * palavra, e o item vem depois de ponto, dois-pontos ou do começo).
 */
export function partirEmItens(corpo: string): { abertura: string | null; itens: ItemDaNota[] } {
  const limpo = corpo.trim();
  // Depois de ponto, com ou sem aspas fechando a fala ("…cada um?" (b) …), ou depois da
  // data de quem ensinou ("… (dono, 16/12) (d) …").
  const marca = /(^|[.:;!?]["”]?\s+|\d{2}\/\d{2}\)\s+|\n\s*)\(([a-z])\)\s+/gu;
  const cortes: { inicio: number; fim: number; letra: string }[] = [];
  for (let m = marca.exec(limpo); m !== null; m = marca.exec(limpo)) {
    const inicio = m.index + m[1]!.length;
    cortes.push({ inicio, fim: m.index + m[0].length, letra: m[2]! });
  }
  if (cortes.length === 0) return { abertura: limpo || null, itens: [] };
  const abertura = limpo.slice(0, cortes[0]!.inicio).trim() || null;
  const itens = cortes.map((c, i) => ({
    letra: c.letra,
    texto: limpo.slice(c.fim, cortes[i + 1]?.inicio ?? limpo.length).trim(),
  }));
  return { abertura, itens };
}

/** Os rótulos dos títulos que o caderno escreve em maiúsculas e a tela mostra em frase. */
const SIGLAS = new Set(['IA', 'FGTS', 'CRECI', 'RN', 'GPS', 'IPTU', 'ITBI', 'CNPJ', 'CPF', 'PIX']);
const NOMES: Readonly<Record<string, string>> = {
  imova: 'Imova',
  pipa: 'Pipa',
  natal: 'Natal',
  mercado: 'mercado',
};

/** "A IMOVA E A DOCUMENTAÇÃO" → "A Imova e a documentação". */
export function emFrase(titulo: string): string {
  const palavras = titulo
    .trim()
    .split(/(\s+)/u)
    .map((p) => {
      if (/^\s+$/u.test(p)) return p;
      const nua = p.replace(/[^\p{L}]/gu, '');
      if (SIGLAS.has(nua)) return p;
      const minuscula = p.toLocaleLowerCase('pt-BR');
      const nome = NOMES[nua.toLocaleLowerCase('pt-BR')];
      return nome ? minuscula.replace(nua.toLocaleLowerCase('pt-BR'), nome) : minuscula;
    })
    .join('');
  return palavras.charAt(0).toLocaleUpperCase('pt-BR') + palavras.slice(1);
}

const MAIUSCULAS = 'A-ZÀ-ÖØ-Þ';

/**
 * O título que `partirNota` não acha: "FERIADOS E RECESSOS: …" (sem número) e
 * "16. CONVERSA QUE CATIVA (dono, 14/12; … muito texto …): …" (o parêntese passa do
 * tamanho que ela olha). O título é o trecho em maiúsculas do começo; o parêntese
 * continua no texto, porque ali há regra (o que vale mais que o quê).
 */
function tituloSemPadrao(p: ReturnType<typeof partirNota>): ReturnType<typeof partirNota> {
  if (p.titulo) return p;
  const forma = new RegExp(`^([${MAIUSCULAS}][${MAIUSCULAS}0-9 ,\\-–]{2,80}?)\\s*(:\\s+|(?=\\())`, 'u');
  const m = forma.exec(p.corpo);
  if (!m || !/[A-ZÀ-Þ]{3}/u.test(m[1]!)) return p;
  return { ...p, titulo: m[1]!.trim(), corpo: p.corpo.slice(m[0].length).trim() };
}

const semParenteses = (t: string): string => t.replace(/\s*\([^)]*\)\s*/gu, ' ').replace(/\s+/gu, ' ').trim();

/**
 * A nota pronta para ler: rótulo curto, abertura e itens. `principal` é a primeira
 * ficha do imóvel (a que se apresenta); as outras do mesmo imóvel são continuação.
 */
export function lerNota(nota: NotaDoCaderno, principal = false): NotaEmItens {
  const partida = tituloSemPadrao(partirNota(nota.texto));
  const { abertura, itens } = partirEmItens(partida.corpo);
  const inteiro = nota.texto.trim();
  const cabecalho =
    inteiro.length > partida.corpo.length
      ? inteiro.slice(0, inteiro.length - partida.corpo.length).replace(/[\s:]+$/u, '') || null
      : null;
  const titulo = partida.titulo ? semParenteses(partida.titulo) : null;
  let rotulo: string;
  if (partida.numero === 'MERCADO') rotulo = 'Mercado';
  else if (partida.numero?.startsWith('FICHA')) {
    if (titulo && /,\s*CONTINUAÇÃO$/u.test(titulo)) rotulo = 'Continuação';
    else if (principal || !titulo) rotulo = 'Ficha do imóvel';
    // "FICHA 4. TERRENOS EM PIPA, LINK DO MAPA": o assunto é o último pedaço.
    else rotulo = emFrase(titulo.split(',').at(-1)!.trim());
  } else if (titulo) rotulo = emFrase(titulo);
  else {
    // Nota sem título ("Cliente que veio de um anúncio. Quando…"): a primeira frase,
    // se for curta, faz o papel dele.
    const frase = /^([^.!?:]{6,70})[.!?:]\s+(.+)$/su.exec(abertura ?? '');
    if (frase && itens.length === 0) {
      return { rotulo: frase[1]!.trim(), numero: null, cabecalho, abertura: frase[2]!.trim(), itens };
    }
    rotulo = 'Anotação';
  }
  return {
    rotulo,
    numero: partida.numero ? partida.numero.replace(/^FICHA\s+/u, 'Ficha ') : null,
    cabecalho,
    abertura,
    itens,
  };
}

/** Quantas instruções a ficha tem: cada item conta, e a nota sem itens conta uma. */
export function contarInstrucoes(f: { notas: readonly NotaDoCaderno[]; mercado: readonly NotaDoCaderno[] }): number {
  return [...f.notas, ...f.mercado].reduce((soma, n) => {
    const { itens } = partirEmItens(partirNota(n.texto).corpo);
    return soma + Math.max(1, itens.length);
  }, 0);
}

/** "valem até 15/03/2027" da nota MERCADO, para o subtítulo da seção. */
export function validadeDoMercado(texto: string): string | null {
  return /valem?\s+até\s+(\d{2}\/\d{2}\/\d{4})/u.exec(texto)?.[1] ?? null;
}

// ---------------------------------------------------------------------------
// O nome da ficha
// ---------------------------------------------------------------------------

/** "Repasse Loja de Plantas + Casa Anexa | R$ 120 mil | …" → "Repasse Loja de Plantas + Casa Anexa". */
export function tituloCurto(titulo: string): string {
  const corte = titulo.split(/\s+[|–(-]\s*|\s+-\s*/u)[0]?.trim();
  return corte && corte.length >= 8 ? corte : titulo.trim();
}

/**
 * O nome da ficha. Um anúncio só: o título dele, curto. Mais de um (os três de Pipa):
 * o começo do título da ficha principal ("Terreno em Pipa"), escrito em frase, com os
 * nomes de lugar como os anúncios os escrevem.
 */
export function tituloDaFicha(f: Ficha): string {
  const primeiro = f.anuncios[0];
  if (f.anuncios.length === 1 && primeiro) return tituloCurto(primeiro.titulo);
  const principal = f.notas.find((n) => n.papel === 'ficha');
  const titulo = principal ? partirNota(principal.texto).titulo : null;
  if (titulo) {
    const lugares = new Map<string, string>();
    for (const a of f.anuncios) {
      for (const p of `${a.bairro ?? ''} ${a.cidade ?? ''} ${a.titulo}`.split(/[^\p{L}]+/u)) {
        if (/^\p{Lu}/u.test(p)) lugares.set(p.toLocaleLowerCase('pt-BR'), p);
      }
    }
    const curto = emFrase(semParenteses(titulo).split(',')[0]!.trim());
    return curto.replace(/\p{L}+/gu, (p, i: number) => (i === 0 ? p : (lugares.get(p) ?? p)));
  }
  if (primeiro) return tituloCurto(primeiro.titulo);
  return 'Imóvel fora da lista';
}

/** "Pipa, Tibau do Sul": o lugar da ficha (o do primeiro anúncio). */
export function lugarDaFicha(f: Ficha): string | null {
  const a = f.anuncios[0];
  if (!a) return null;
  return [a.bairro, a.cidade].filter((p): p is string => !!p && p.trim() !== '').join(', ') || null;
}
