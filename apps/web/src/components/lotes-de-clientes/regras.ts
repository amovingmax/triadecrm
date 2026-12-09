/**
 * Lotes de clientes (Imova, 03/12/2026): quem entra num lote, em que situação cada
 * cliente está para receber mensagem e as frases que a tela mostra.
 *
 * O lote guarda as características; quem entra é a conta abaixo, refeita a cada
 * leitura. Entra quem tem TODAS as características escolhidas; dentro de cada uma
 * vale qualquer opção marcada (quente OU morno). Quem foi tirado à mão não volta.
 */

export type Temperatura = 'quente' | 'morno' | 'frio';
export type Finalidade = 'comprar' | 'alugar';

/** Uma linha de `public.clientes_para_lotes()`. */
export type ClienteDoLote = {
  /** `conversations.id`. */
  id: string;
  /** `organizations.id`: é por ela que a conversa abre. */
  organizacao: string | null;
  nome: string;
  /** Já mascarado pelo banco para o SDR. */
  telefone: string;
  /** Nula no Parceiro que a Prospecção indicou: o Funil não lê Parceiro. */
  temperatura: Temperatura | null;
  /** Já fechou algo com a Imova (aba Consultoria). */
  parceiro: boolean;
  /** Os anúncios para os quais a Prospecção indicou esta pessoa (09/12/2026). */
  indicado_para: string[];
  /** O porquê de cada indicação, pelo código do anúncio. */
  indicado_porque: Record<string, string>;
  imoveis: string[];
  imovel: string | null;
  imovel_titulo: string | null;
  imovel_capa: string | null;
  tipo: string | null;
  regiao: string | null;
  cidade: string | null;
  metragem: number | null;
  preco: number | null;
  preco_do_cliente: boolean;
  finalidade: Finalidade | null;
  etapa: string | null;
  origem: string | null;
  ia_atende: boolean;
  responsavel: string | null;
  responsavel_nome: string | null;
  ultima_do_cliente: string | null;
  ultima_nossa: string | null;
  nao_contatar: boolean;
};

/**
 * `publico` é a característica do lote que a Prospecção monta (09/12/2026):
 * "indicados pela Prospecção para TE0007". Não aparece nos cartões de montar.
 */
export type CampoDeLista =
  'temp' | 'imovel' | 'tipo' | 'regiao' | 'etapa' | 'origem' | 'fin' | 'resp' | 'publico';
export type CampoDeFaixa = 'm2' | 'preco';
export type Campo = CampoDeLista | CampoDeFaixa | 'ultima';
export type ModoDaFaixa = 'min' | 'max' | 'exato' | 'entre';

export type Criterio =
  | { campo: CampoDeLista; valores: string[] }
  | { campo: CampoDeFaixa; modo: ModoDaFaixa; de?: number | null; ate?: number | null }
  | { campo: 'ultima'; modo: 'dentro' | 'mais'; dias: number | null };

export type Lote = {
  id: string;
  nome: string;
  criterios: Criterio[];
  tirados: string[];
  criado_em: string;
  criado_por: string | null;
  /** `prospeccao`: montado pela Prospecção com os indicados de um anúncio. */
  feito_por: 'prospeccao' | null;
  anuncio_id: string | null;
  /** O anúncio do lote da Prospecção, com a capa. */
  anuncio: {
    codigo: string;
    titulo: string | null;
    situacao: string;
    excluido: boolean;
    capa: string | null;
  } | null;
};

/**
 * O que {imóvel} vira na mensagem a um lote: no da Prospecção, o anúncio do lote;
 * nos outros, nada (cada cliente recebe o imóvel dele).
 */
export function imovelDoLote(l: Pick<Lote, 'feito_por' | 'anuncio' | 'criterios'>): string | null {
  if (l.feito_por !== 'prospeccao') return null;
  return l.anuncio?.titulo?.trim() || codigoDoLote(l);
}

/** Os lotes que aparecem nas listas: os da equipe e os da Prospecção com o anúncio no ar. */
export function lotesVisiveis<T extends Pick<Lote, 'feito_por' | 'anuncio'>>(
  lotes: readonly T[],
): T[] {
  return lotes.filter((l) => l.feito_por !== 'prospeccao' || loteDaProspeccaoVisivel(l));
}

/** O lote da Prospecção aparece só enquanto o anúncio dele está no ar. */
export function loteDaProspeccaoVisivel(l: Pick<Lote, 'feito_por' | 'anuncio'>): boolean {
  return l.feito_por === 'prospeccao' && l.anuncio?.situacao === 'no_ar' && !l.anuncio.excluido;
}

export function daProspeccao(l: Pick<Lote, 'feito_por'>): boolean {
  return l.feito_por === 'prospeccao';
}

/** O código do anúncio de um lote da Prospecção (o da característica, senão o do anúncio). */
export function codigoDoLote(l: Pick<Lote, 'criterios' | 'anuncio'>): string | null {
  const k = l.criterios.find((x) => x.campo === 'publico');
  if (k && 'valores' in k && k.valores[0]) return k.valores[0];
  return l.anuncio?.codigo ?? null;
}

export const CAMPOS_DE_LISTA: readonly CampoDeLista[] = [
  'temp',
  'imovel',
  'tipo',
  'regiao',
  'etapa',
  'origem',
  'fin',
  'resp',
  'publico',
];

/** As características, na ordem dos cartões do passo 1. */
export const CAMPOS: readonly { campo: Campo; rotulo: string }[] = [
  { campo: 'temp', rotulo: 'Temperatura' },
  { campo: 'imovel', rotulo: 'Imóvel de interesse' },
  { campo: 'm2', rotulo: 'Metragem' },
  { campo: 'tipo', rotulo: 'Tipo de imóvel' },
  { campo: 'regiao', rotulo: 'Região' },
  { campo: 'preco', rotulo: 'Faixa de preço' },
  { campo: 'etapa', rotulo: 'Etapa do funil' },
  { campo: 'origem', rotulo: 'De onde veio' },
  { campo: 'ultima', rotulo: 'Última conversa' },
  { campo: 'fin', rotulo: 'O que quer' },
  { campo: 'resp', rotulo: 'Quem atende' },
];

export const ROTULO_DA_TEMPERATURA: Record<Temperatura, string> = {
  quente: 'Quente',
  morno: 'Morno',
  frio: 'Frio',
};
export const ROTULO_DA_FINALIDADE: Record<Finalidade, string> = {
  comprar: 'Comprar',
  alugar: 'Alugar',
};
/** O valor de "Quem atende" quando a IA está atendendo a conversa. */
export const QUEM_ATENDE_IA = 'IA';

export function ehCampoDeLista(c: Campo): c is CampoDeLista {
  return (CAMPOS_DE_LISTA as readonly string[]).includes(c);
}

export function rotuloDoCampo(c: Campo): string {
  if (c === 'publico') return 'Indicados pela Prospecção';
  return CAMPOS.find((x) => x.campo === c)?.rotulo ?? c;
}

/** Um critério vazio, do jeito que nasce ao tocar no cartão. */
export function criterioNovo(campo: Campo): Criterio {
  if (campo === 'm2' || campo === 'preco') return { campo, modo: 'min', de: null, ate: null };
  if (campo === 'ultima') return { campo, modo: 'dentro', dias: null };
  return { campo, valores: [] };
}

/** O critério está preenchido o bastante para valer? Um vazio não filtra ninguém. */
export function ativo(k: Criterio): boolean {
  if ('valores' in k) return k.valores.length > 0;
  if ('dias' in k) return k.dias != null && k.dias > 0;
  if (k.modo === 'min' || k.modo === 'exato') return k.de != null;
  if (k.modo === 'max') return k.ate != null;
  return k.de != null || k.ate != null;
}

function naFaixa(v: number | null, k: Extract<Criterio, { campo: CampoDeFaixa }>): boolean {
  if (v == null) return false;
  if (k.modo === 'min') return k.de == null || v >= k.de;
  if (k.modo === 'max') return k.ate == null || v <= k.ate;
  if (k.modo === 'exato') return v === k.de;
  return (k.de == null || v >= k.de) && (k.ate == null || v <= k.ate);
}

/** Horas desde a última mensagem do cliente; sem mensagem dele, infinitas. */
export function horasDesde(iso: string | null, agora: number): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  return Math.max(0, (agora - new Date(iso).getTime()) / 3_600_000);
}

/** O valor do cliente para uma característica de lista. */
export function valorDoCliente(c: ClienteDoLote, campo: CampoDeLista): string[] {
  switch (campo) {
    case 'temp':
      return c.temperatura ? [c.temperatura] : [];
    case 'imovel':
      return c.imoveis;
    case 'tipo':
      return c.tipo ? [c.tipo] : [];
    case 'regiao':
      return c.regiao ? [c.regiao] : [];
    case 'etapa':
      return c.etapa ? [c.etapa] : [];
    case 'origem':
      return c.origem ? [c.origem] : [];
    case 'fin':
      return c.finalidade ? [c.finalidade] : [];
    case 'resp':
      return [c.ia_atende ? QUEM_ATENDE_IA : (c.responsavel ?? '')].filter(Boolean);
    case 'publico':
      return c.indicado_para;
  }
}

export function casa(c: ClienteDoLote, k: Criterio, agora: number): boolean {
  if ('valores' in k) {
    const dele = valorDoCliente(c, k.campo);
    return dele.some((v) => k.valores.includes(v));
  }
  if ('dias' in k) {
    const dias = horasDesde(c.ultima_do_cliente, agora) / 24;
    return k.modo === 'mais' ? dias > (k.dias ?? 0) : dias <= (k.dias ?? 0);
  }
  return naFaixa(k.campo === 'm2' ? c.metragem : c.preco, k);
}

export function quemEntra(
  clientes: readonly ClienteDoLote[],
  criterios: readonly Criterio[],
  tirados: readonly string[] = [],
  agora = Date.now(),
): ClienteDoLote[] {
  const valem = criterios.filter(ativo);
  // Quem não tem temperatura (o Parceiro que a Prospecção indicou) só entra no lote da
  // Prospecção: os lotes da equipe continuam sendo de clientes com temperatura.
  const daProspeccao = valem.some((k) => k.campo === 'publico');
  return clientes.filter(
    (c) =>
      !tirados.includes(c.id) &&
      (c.temperatura !== null || daProspeccao) &&
      valem.every((k) => casa(c, k, agora)),
  );
}

/**
 * Como a mensagem chega a cada um:
 * - `gratis`: falou nas últimas 24 h, recebe o texto na hora, sem custo;
 * - `modelo`: fora das 24 h, recebe antes o modelo aprovado pela Meta (R$ 0,32);
 * - `saiu`: pediu para não receber (ou está bloqueado);
 * - `cortesia`: recebeu mensagem nossa nas últimas 72 h e ainda não respondeu.
 */
export type Situacao = 'gratis' | 'modelo' | 'saiu' | 'cortesia';

export function situacao(c: ClienteDoLote, agora = Date.now()): Situacao {
  if (c.nao_contatar) return 'saiu';
  const doCliente = c.ultima_do_cliente ? new Date(c.ultima_do_cliente).getTime() : 0;
  const nossa = c.ultima_nossa ? new Date(c.ultima_nossa).getTime() : 0;
  if (nossa > doCliente && agora - nossa < 72 * 3_600_000) return 'cortesia';
  return horasDesde(c.ultima_do_cliente, agora) < 24 ? 'gratis' : 'modelo';
}

export function contar(lista: readonly ClienteDoLote[], agora = Date.now()) {
  const r = {
    gratis: [] as ClienteDoLote[],
    modelo: [] as ClienteDoLote[],
    fora: [] as ClienteDoLote[],
    quente: 0,
    morno: 0,
    frio: 0,
    /** Parceiros sem temperatura (indicados pela Prospecção). */
    parceiro: 0,
  };
  for (const c of lista) {
    const s = situacao(c, agora);
    (s === 'gratis' ? r.gratis : s === 'modelo' ? r.modelo : r.fora).push(c);
    if (c.temperatura) r[c.temperatura]++;
    else r.parceiro++;
  }
  return r;
}

// ---------------------------------------------------------------------------
// Frases
// ---------------------------------------------------------------------------

export function numero(v: number): string {
  return v.toLocaleString('pt-BR');
}

/** "R$ 334,5 mil", "R$ 1,05 mi", "R$ 1.600". */
export function precoCurto(v: number): string {
  if (v >= 1_000_000) return `R$ ${numero(Math.round(v / 10_000) / 100)} mi`;
  if (v >= 10_000) return `R$ ${numero(Math.round(v / 100) / 10)} mil`;
  return `R$ ${numero(v)}`;
}

export function textoDaFaixa(k: Extract<Criterio, { campo: CampoDeFaixa }>): string {
  const f = k.campo === 'm2' ? (v: number) => `${numero(v)} m²` : precoCurto;
  if (k.modo === 'min') return k.de != null ? `a partir de ${f(k.de)}` : '';
  if (k.modo === 'max') return k.ate != null ? `até ${f(k.ate)}` : '';
  if (k.modo === 'exato') return k.de != null ? `exatamente ${f(k.de)}` : '';
  if (k.de != null && k.ate != null) return `de ${f(k.de)} a ${f(k.ate)}`;
  if (k.de != null) return `a partir de ${f(k.de)}`;
  if (k.ate != null) return `até ${f(k.ate)}`;
  return '';
}

/** "ou" no fim: "Quente ou morno", "TE0005, TE0007 ou TE0008". */
export function juntar(itens: readonly string[], ultimo = 'ou'): string {
  if (itens.length <= 1) return itens[0] ?? '';
  return `${itens.slice(0, -1).join(', ')} ${ultimo} ${itens[itens.length - 1]}`;
}

/** O rótulo curto de um critério, para os chips. `nomes` traduz os valores. */
export function rotuloDoCriterio(
  k: Criterio,
  nomes: (campo: CampoDeLista, v: string) => string,
): string {
  if (k.campo === 'publico') return `Indicados pela Prospecção para ${juntar(k.valores)}`;
  if ('valores' in k) return juntar(k.valores.map((v) => nomes(k.campo, v)));
  if (k.campo === 'ultima') {
    if (k.dias == null) return '';
    const d = k.dias === 1 ? '1 dia' : `${k.dias} dias`;
    return k.modo === 'mais' ? `Sem conversa há mais de ${d}` : `Conversou nos últimos ${d}`;
  }
  const t = textoDaFaixa(k);
  return k.campo === 'm2' ? `Metragem ${t}` : `Preço ${t}`;
}

/** Um nome pronto para o lote, tirado das características. */
export function nomeSugerido(
  criterios: readonly Criterio[],
  nomes: (campo: CampoDeLista, v: string) => string,
): string {
  const partes = criterios.filter(ativo).map((k) => rotuloDoCriterio(k, nomes));
  const nome = partes.join(' · ');
  if (!nome) return 'Todos os clientes';
  return nome.length > 80 ? `${nome.slice(0, 77)}...` : nome;
}

/** "há 3 h", "há 2 dias", "nunca escreveu". */
export function quando(iso: string | null, agora = Date.now()): string {
  const h = horasDesde(iso, agora);
  if (!Number.isFinite(h)) return 'nunca escreveu';
  if (h < 1) return 'agora há pouco';
  if (h < 24) return `há ${Math.floor(h)} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

// ---------------------------------------------------------------------------
// Sugestões prontas
// ---------------------------------------------------------------------------

export type Sugestao = { id: string; nome: string; descricao: string; criterios: Criterio[] };

/**
 * As sugestões do topo: montadas com o que a base tem hoje. Uma sugestão que não
 * pegaria ninguém não aparece.
 */
export function sugestoes(clientes: readonly ClienteDoLote[], agora = Date.now()): Sugestao[] {
  const lista: Sugestao[] = [
    {
      id: 'quentes',
      nome: 'Quentes de todos os imóveis',
      descricao: 'Quem está mais perto de fechar.',
      criterios: [{ campo: 'temp', valores: ['quente'] }],
    },
  ];

  // A região com mais clientes interessados.
  const porRegiao = new Map<string, Set<string>>();
  for (const c of clientes) {
    if (!c.regiao || !c.imovel) continue;
    const s = porRegiao.get(c.regiao) ?? new Set<string>();
    for (const i of c.imoveis) s.add(i);
    porRegiao.set(c.regiao, s);
  }
  const regiao = [...porRegiao.entries()]
    .map(([r, imoveis]) => ({ r, n: clientes.filter((c) => c.regiao === r).length, imoveis }))
    .sort((a, b) => b.n - a.n)[0];
  if (regiao && regiao.n >= 2) {
    lista.push({
      id: `regiao-${regiao.r}`,
      nome: `Interessados em ${regiao.r}`,
      descricao: `Quem perguntou de imóvel em ${regiao.r}.`,
      criterios: [{ campo: 'regiao', valores: [regiao.r] }],
    });
  }

  lista.push(
    {
      id: 'sumiram',
      nome: 'Mornos que sumiram há 3 dias',
      descricao: 'Perguntaram e pararam de responder.',
      criterios: [
        { campo: 'temp', valores: ['morno'] },
        { campo: 'ultima', modo: 'mais', dias: 3 },
      ],
    },
    {
      id: 'visita',
      nome: 'Visita marcada ou feita',
      descricao: 'Para confirmar ou pedir a proposta.',
      criterios: [{ campo: 'etapa', valores: ['Visita marcada', 'Visita realizada'] }],
    },
  );
  return lista.filter((s) => quemEntra(clientes, s.criterios, [], agora).length > 0);
}

// ---------------------------------------------------------------------------
// Mensagem ao lote (parte 2, 03/12/2026)
// ---------------------------------------------------------------------------

/** O que a Meta cobra por modelo de marketing entregue (conferido em 17/11/2026: R$ 0,3217). */
export const PRECO_DO_MODELO = 0.32;

export function reais(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * O texto de UM cliente: {nome} vira o primeiro nome e {imóvel} o imóvel de
 * interesse. Sem nome, a palavra sai com a vírgula dela ("Oi, {nome}, tudo bem?"
 * vira "Oi, tudo bem?"); sem imóvel, "o imóvel". A mesma conta de
 * `app.lote_texto_para` no banco, que é quem vale na hora de mandar.
 */
export function textoPara(
  texto: string,
  c: Pick<ClienteDoLote, 'nome' | 'imovel' | 'imovel_titulo'>,
  /** No lote da Prospecção, {imóvel} é o anúncio do lote (09/12/2026). */
  imovelFixo?: string | null,
): string {
  const primeiro = c.nome.trim().split(/\s+/)[0] ?? '';
  const nome = /^\p{L}[\p{L}'-]*$/u.test(primeiro)
    ? primeiro.charAt(0).toLocaleUpperCase('pt-BR') + primeiro.slice(1).toLocaleLowerCase('pt-BR')
    : null;
  let t = texto;
  if (nome) {
    t = t.replace(/\{nome\}/giu, nome);
  } else {
    t = t.replace(/,? *\{nome\}/giu, '').replace(/^[\s,;]+/u, '');
  }
  const imovel = imovelFixo?.trim() || c.imovel_titulo?.trim() || c.imovel || 'o imóvel';
  return t.replace(/\{im[oó]vel\}/giu, imovel).trim();
}
