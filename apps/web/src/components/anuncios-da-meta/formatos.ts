/**
 * Os textos da tela Anúncios da Meta (07/12/2026).
 *
 * Quem conta é o banco (`relatorio_imova_anuncios_da_meta`); aqui só se põe em
 * palavras: o número para ler e para copiar, a situação da conversa, o motivo da
 * temperatura e o resumo das temperaturas de cada anúncio.
 */
import { motivoDoCodigo, ordenarMotivos } from '@/components/conversas/funil-regra';
import { formatarTelefone } from '@/components/parceiros/formatos';

import type {
  AnuncioDaMetaComPessoas,
  ImovelParaEscolher,
  PessoaDoAnuncioDaMeta,
  VideoDoAnuncioDaMeta,
} from '@/components/relatorios/dados-vende';

/** "+55 84 99929-0074", como no resto do CRM; número de fora do Brasil no formato do país. */
export function telefoneDaPessoa(e164: string | null | undefined): string {
  return formatarTelefone(e164) || 'sem número';
}

/**
 * Os números de um anúncio para colar em outra campanha: um por linha, com o +55,
 * sem repetir e sem os vazios.
 */
export function numerosParaCopiar(pessoas: readonly PessoaDoAnuncioDaMeta[]): string {
  const vistos = new Set<string>();
  for (const p of pessoas) {
    const t = p.telefone?.trim();
    if (t) vistos.add(t);
  }
  return [...vistos].join('\n');
}

/** Quantos números o botão copia. */
export function quantosNumeros(pessoas: readonly PessoaDoAnuncioDaMeta[]): number {
  const t = numerosParaCopiar(pessoas);
  return t ? t.split('\n').length : 0;
}

/** "Concluída", "Esperando a gente" ou "Esperando o cliente". */
export function situacaoDaPessoa(p: PessoaDoAnuncioDaMeta): string {
  if (p.concluida) return 'Concluída';
  if (p.esperando === 'gente') return 'Esperando a gente';
  if (p.esperando === 'cliente') return 'Esperando o cliente';
  return 'Aberta';
}

/** O primeiro motivo da temperatura, do jeito que o Funil mostra ("pediu visita"). */
export function motivoDaTemperatura(motivos: readonly string[] | null | undefined): string | null {
  const primeiro = ordenarMotivos(motivos ?? [])[0];
  return primeiro ? motivoDoCodigo(primeiro).texto : null;
}

/** O primeiro nome de quem atende, ou "Ninguém". */
export function quemAtende(nome: string | null | undefined): string {
  const primeiro = nome?.trim().split(/\s+/)[0];
  return primeiro || 'Ninguém';
}

export type FatiaDeTemperatura = { temperatura: 'quente' | 'morno' | 'frio'; n: number };

/** Quantas pessoas de cada temperatura, do quente ao frio, só as que têm alguma. */
export function temperaturasDoAnuncio(a: AnuncioDaMetaComPessoas): FatiaDeTemperatura[] {
  return (['quente', 'morno', 'frio'] as const)
    .map((temperatura) => ({ temperatura, n: a.pessoas.filter((p) => p.temperatura === temperatura).length }))
    .filter((f) => f.n > 0);
}

/** "1 quente · 2 mornos · 1 frio", ou "ninguém com temperatura". */
export function legendaDasTemperaturas(fatias: readonly FatiaDeTemperatura[]): string {
  if (fatias.length === 0) return 'ninguém com temperatura';
  const palavra: Record<FatiaDeTemperatura['temperatura'], [string, string]> = {
    quente: ['quente', 'quentes'],
    morno: ['morno', 'mornos'],
    frio: ['frio', 'frios'],
  };
  return fatias.map((f) => `${f.n} ${palavra[f.temperatura][f.n === 1 ? 0 : 1]}`).join(' · ');
}

/**
 * A etiqueta da conversa de quem veio pelo anúncio, igual à do banco
 * (`app.anuncio_da_meta_da_conversa`): o nome que a equipe deu, ou o título.
 */
export function etiquetaDoAnuncio(a: Pick<AnuncioDaMetaComPessoas, 'nome' | 'titulo'>): string {
  return `Anúncio Meta · ${a.nome?.trim() || a.titulo?.trim() || 'sem título'}`;
}

/** A etiqueta de quem veio pelo vídeo do anúncio: a parte comum dos nomes, ou o título. */
export function etiquetaDoVideo(v: Pick<VideoDoAnuncioDaMeta, 'nome' | 'titulo'>): string {
  return `Vídeo do anúncio · ${v.nome?.trim() || v.titulo?.trim() || 'sem título'}`;
}

/**
 * O "ID do anúncio" do Gerenciador da Meta como o banco aceita: só números (5 a 30), sem
 * os espaços de quem colou. Qualquer outra coisa: null.
 */
export function codigoDoAnuncio(texto: string): string | null {
  const codigo = texto.replace(/\s+/g, '');
  return /^[0-9]{5,30}$/.test(codigo) ? codigo : null;
}

/** Minúsculo e sem acento, para a busca. */
function chaveDeBusca(t: string): string {
  return t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * A lista para escolher o imóvel do anúncio: os já escolhidos primeiro (sempre à vista),
 * depois os que batem com a busca (código ou título), os que estão no ar antes.
 */
export function imoveisParaEscolher(
  todos: readonly ImovelParaEscolher[],
  escolhidos: readonly string[],
  busca: string,
): ImovelParaEscolher[] {
  const termo = chaveDeBusca(busca.trim());
  const marcados = new Set(escolhidos);
  const bate = (i: ImovelParaEscolher) =>
    termo === '' || chaveDeBusca(`${i.codigo} ${i.titulo ?? ''}`).includes(termo);
  const primeiro = todos.filter((i) => marcados.has(i.codigo));
  const resto = todos
    .filter((i) => !marcados.has(i.codigo) && bate(i))
    .sort((a, b) => Number(b.no_ar) - Number(a.no_ar) || a.codigo.localeCompare(b.codigo, 'pt-BR'));
  return [...primeiro, ...resto];
}

// ---------------------------------------------------------------------------
// Escolher os anúncios que aparecem nesta aba (08/12/2026, proposta D). A escolha só
// mexe na aba: a conversa, o lead, a etiqueta e a IA não mudam.
// ---------------------------------------------------------------------------

/** A situação na Meta que não pede decisão: o anúncio não traz ninguém agora. */
const PARADOS_NA_META = new Set(['desativado', 'rascunho']);

export type AnunciosSeparados = {
  /** Os que aparecem nesta aba, cada um no seu cartão. */
  naAba: AnuncioDaMetaComPessoas[];
  /** Ninguém decidiu ainda, e o anúncio está vivo na Meta (ou não se sabe). */
  paraDecidir: AnuncioDaMetaComPessoas[];
  /** Fora desta aba: só uma linha no fim, com "Voltar para a aba". */
  fora: AnuncioDaMetaComPessoas[];
  /** Desativados e rascunhos da conta que ninguém decidiu: só uma linha no fim. */
  parados: AnuncioDaMetaComPessoas[];
};

/** Em qual parte da tela cada anúncio fica. */
export function separarAnuncios(anuncios: readonly AnuncioDaMetaComPessoas[]): AnunciosSeparados {
  const r: AnunciosSeparados = { naAba: [], paraDecidir: [], fora: [], parados: [] };
  for (const a of anuncios) {
    const naAba = naAbaDoAnuncio(a);
    if (naAba === true) r.naAba.push(a);
    else if (naAba === false) r.fora.push(a);
    else if (a.na_meta && PARADOS_NA_META.has(a.na_meta) && a.pessoas.length === 0) r.parados.push(a);
    else r.paraDecidir.push(a);
  }
  return r;
}

/** A chave da aba; sem ela (ou sem a migração de 08/12/2026), a marca "é da Imova". */
export function naAbaDoAnuncio(a: Pick<AnuncioDaMetaComPessoas, 'na_aba' | 'da_imova'>): boolean | null {
  return a.na_aba ?? a.da_imova;
}

/** "Natal" de "Natal (RN)" e "João Pessoa" de "João Pessoa (PB) + 17 km". */
export function cidadeDaRegiao(regiao: string | null | undefined): string | null {
  const cidade = regiao?.split(/[(+]/)[0]?.trim();
  return cidade || null;
}

/**
 * O nome do cartão: o que a equipe deu; sem ele, a campanha com o público (como a
 * leitura da Meta vai nomear: "Terreno PIPA · público de Natal"); sem campanha, o título.
 */
export function nomeDoAnuncio(
  a: Pick<AnuncioDaMetaComPessoas, 'nome' | 'titulo' | 'campanha' | 'regiao' | 'conjunto'>,
): string {
  const nome = a.nome?.trim();
  if (nome) return nome;
  const campanha = a.campanha?.trim();
  if (campanha) {
    const cidade = cidadeDaRegiao(a.regiao);
    return cidade ? `${campanha} · público de ${cidade}` : campanha;
  }
  return a.titulo?.trim() || a.conjunto?.trim() || 'Anúncio sem título';
}

/** Os códigos de imóvel no nome da campanha ("Terreno PIPA · TE0007 TE0008"). */
export function codigosNaCampanha(campanha: string | null | undefined): string[] {
  const achados = campanha?.toUpperCase().match(/\b[A-Z]{2}\d{4}\b/g) ?? [];
  return [...new Set(achados)];
}

export type AvisoDaCampanha =
  | { tipo: 'lido'; codigos: string[] }
  | { tipo: 'sem_codigo'; sugestao: string | null };

/**
 * O que a tela diz do nome da campanha: o imóvel foi lido dele, ou falta o código (com
 * o nome sugerido, quando a equipe já deu os imóveis à mão). Sem campanha: nada.
 */
export function avisoDaCampanha(
  a: Pick<AnuncioDaMetaComPessoas, 'campanha' | 'imoveis'>,
): AvisoDaCampanha | null {
  const campanha = a.campanha?.trim();
  if (!campanha) return null;
  const codigos = codigosNaCampanha(campanha);
  if (codigos.length > 0) return { tipo: 'lido', codigos };
  const dados = a.imoveis.map((i) => i.codigo);
  return { tipo: 'sem_codigo', sugestao: dados.length > 0 ? `${campanha} · ${dados.join(' ')}` : null };
}

/** Por que o anúncio pede decisão. */
export function porqueDecidir(a: Pick<AnuncioDaMetaComPessoas, 'pessoas' | 'lido_da_meta_em'>): string {
  const n = a.pessoas.length;
  if (n === 1) return '1 pessoa já chegou por ele, e ninguém escolheu se ele fica nesta aba.';
  if (n > 1) return `${n} pessoas já chegaram por ele, e ninguém escolheu se ele fica nesta aba.`;
  return a.lido_da_meta_em ? 'Novo na conta da Imova na Meta.' : 'Ninguém escolheu ainda.';
}

/** "Ninguém ainda", "1 pessoa: Carla" ou "3 pessoas: Ana, Bia e Caio". */
export function quemTrouxe(pessoas: readonly Pick<PessoaDoAnuncioDaMeta, 'nome'>[]): string {
  if (pessoas.length === 0) return 'Ninguém ainda';
  const nomes = pessoas.map((p) => p.nome?.trim() || 'sem nome');
  const lista = nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
  return `${nomes.length === 1 ? '1 pessoa' : `${nomes.length} pessoas`}: ${lista}`;
}

/** "Ativo na Meta", "Pausado na Meta"...; nulo quando a leitura não disse. */
export function situacaoNaMeta(naMeta: AnuncioDaMetaComPessoas['na_meta']): string | null {
  switch (naMeta) {
    case 'ativo':
      return 'Ativo na Meta';
    case 'pausado':
      return 'Pausado na Meta';
    case 'desativado':
      return 'Desativado na Meta';
    case 'rascunho':
      return 'Rascunho na Meta';
    default:
      return null;
  }
}

/**
 * Todos os números da tela para outra campanha: os dos anúncios desta aba e os de quem
 * veio pelo vídeo deles, um por linha, sem repetir.
 */
export function todosOsNumeros(
  anuncios: readonly Pick<AnuncioDaMetaComPessoas, 'pessoas'>[],
  videos: readonly Pick<VideoDoAnuncioDaMeta, 'pessoas'>[],
): string {
  return numerosParaCopiar([...anuncios.flatMap((a) => a.pessoas), ...videos.flatMap((v) => v.pessoas)]);
}

/** O aviso depois de escolher, para o Desfazer dizer o que muda (e que o resto do CRM não muda). */
export function textoDaEscolha(nome: string, para: boolean | null, antes: boolean | null): string {
  if (para === true) return antes === false ? `“${nome}” voltou para esta aba.` : `“${nome}” fica nesta aba.`;
  if (para === false) {
    const onde = antes === true ? `“${nome}” saiu desta aba.` : `“${nome}” ficou fora desta aba.`;
    return `${onde} As conversas e os leads continuam no CRM.`;
  }
  return `“${nome}” voltou para “Para decidir”.`;
}
