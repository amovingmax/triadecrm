/**
 * A IA que atende nunca para por causa de um número (Imova, 27/11/2026).
 *
 * Pedido do dono: "É extremamente importante que a IA não pare de atender os clientes. Ela
 * sempre deve responder a mensagens dos clientes."
 *
 * O que acontecia: a conferência de dado pessoal da chamada (`prepararChamada`, em
 * `@komune/prompts`) recusa a chamada inteira quando enxerga algo que parece telefone,
 * e-mail ou @, e a IA passava a conversa para a equipe sem responder. Como o caderno e os
 * anúncios vão em TODA resposta, uma nota com "1.338,99, 2.021" (19/11/2026) derrubou todas
 * as conversas por 40 minutos.
 *
 * O que muda: a conferência continua a mesma (nada de dado pessoal vai ao modelo), mas em vez
 * de recusar, o worker TIRA o trecho acusado do que a IA lê nesta resposta e responde:
 *   1. a base (caderno e anúncios) passa, texto a texto, pela mesma varredura da montagem
 *      (`varrerMontagem`), e o trecho acusado vira "[número tirado]" / "[contato tirado]";
 *   2. antes de gastar, a chamada é conferida (`prepararChamada`, sem modelo); se ainda
 *      acusar algo, o trecho sai de onde estiver (base ou mensagem do cliente), e depois, se
 *      preciso, todo número comprido sai; são três tentativas;
 *   3. só se as três falharem a chamada segue como antes (e aí o bloqueio de sempre).
 * Nota do caderno que precisou de corte vira tarefa para a gestão corrigir (uma por nota
 * por dia), porque a IA está lendo a nota sem o número.
 */
import {
  PiiNaChamadaError,
  type ContextoDoContato,
  type ProblemaDePii,
  type PromptVersionado,
  prepararChamada,
  varrerMontagem,
} from '@komune/prompts';

import type { ContextoDaIa } from './execucao';

export const NUMERO_TIRADO = '[número tirado]';
export const CONTATO_TIRADO = '[contato tirado]';

/**
 * Põe um "e" entre o preço (número com ponto de milhar) e o número que vem logo depois:
 * "R$ 1.700.000, 450 m²" vira "R$ 1.700.000, e 450 m²". Nada se perde, e a conferência, que
 * não atravessa palavra, deixa de ler os dois como um telefone. Só vírgula, ponto e vírgula e
 * abre-parêntese separam: um telefone escrito com ponto, espaço ou hífen continua inteiro. Com
 * um número logo antes ("84 3.222, 1188"), não é preço, e nada muda.
 */
export function precoLongeDaArea(texto: string): string {
  return texto.replace(
    /((?<!\d[\s().-]{0,3})\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?\s*[,;(]\s*)(?=\d)/g,
    '$1e ',
  );
}

const FAIXA_DE_VALOR =
  /(R\$\s?\d{1,3}(?:\.?\d{3})+)\s*[-\u2010-\u2015]\s*((?:R\$\s?)?\d{1,3}(?:\.?\d{3})+)(?![\d.,-]*\d)/g;

/**
 * Faixa de preço ("3000-3600") e fixo sem DDD ("3222-1188") têm a mesma forma. A faixa sobe e
 * é de número redondo; o que não for assim fica como está, e a conferência decide.
 */
function eFaixaDeValor(de: string, ate: string): boolean {
  const [menor, maior] = [de, ate].map((v) => Number(v.replace(/\D/g, ''))) as [number, number];
  return maior > menor && menor % 50 === 0 && maior % 50 === 0;
}

/**
 * O mesmo texto com as medidas e os valores separados por palavra (30/12/2026), para a
 * conferência não somar dois números de imóvel e ler um telefone. Nada se perde:
 *   - "450 m²" vira "450 metros quadrados" (o "²" conta como o algarismo 2);
 *   - "R$3000-3600" vira "R$3000 a 3600" (só com o R$ na frente e valores redondos que sobem);
 *   - o preço colado no número seguinte ganha um "e" (`precoLongeDaArea`).
 * A conferência não muda. Isto só é usado quando ela acusa, e o texto separado passa por ela
 * de novo, inteira: telefone de verdade não tem R$, m² nem ponto de milhar.
 */
export function medidasSeparadas(texto: string): string {
  return precoLongeDaArea(
    texto
      .replace(/(\d)\s*m[²2](?![\p{L}\p{N}])/giu, '$1 metros quadrados')
      .replace(FAIXA_DE_VALOR, (faixa, de: string, ate: string) =>
        eFaixaDeValor(de, ate) ? `${de} a ${ate}` : faixa,
      ),
  );
}

/** Do que mexe menos no texto ao que mexe mais: na maior parte das vezes o "e" já basta. */
const SEPARACOES = [precoLongeDaArea, medidasSeparadas] as const;

const marcaDo = (tipo: string): string => (tipo === 'TELEFONE' ? NUMERO_TIRADO : CONTATO_TIRADO);

/** Onde a base precisou de corte: o caminho do texto e o tipo do que saiu. */
export interface Corte {
  readonly onde: string;
  readonly tipos: readonly string[];
}

/** Troca, num texto, cada ocorrência do trecho pela marca. */
function trocar(texto: string, trecho: string, marca: string): string {
  return trecho === '' ? texto : texto.split(trecho).join(marca);
}

/**
 * Tira de um texto o que a varredura da montagem acusaria. Primeiro separa as medidas
 * (`medidasSeparadas`, sem perda, e aí `tipos` volta vazio); só o que ainda acusar é cortado.
 * Repete até limpar (a troca pode juntar pedaços), no máximo cinco vezes.
 */
export function blindarTexto(texto: string): { texto: string; tipos: string[] } {
  if (varrerMontagem(texto).length === 0) return { texto, tipos: [] };
  // Antes de cortar, separa as medidas: quase sempre basta, e a IA continua lendo o número.
  for (const separar of SEPARACOES) {
    const separado = separar(texto);
    if (varrerMontagem(separado).length === 0) return { texto: separado, tipos: [] };
  }
  let atual = medidasSeparadas(texto);
  const tipos: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const problemas = varrerMontagem(atual);
    if (problemas.length === 0) break;
    for (const p of problemas) {
      atual = trocar(atual, p.trecho, marcaDo(p.tipo));
      tipos.push(p.tipo);
    }
  }
  return { texto: atual, tipos };
}

const E_MAIL = /[^\s@]+@[^\s@]+/g;
const ARROBA = /@[A-Za-z0-9._]*[A-Za-z0-9_]/g;
const INSTAGRAM = /(?:www\.)?instagram\.com\/\S+/gi;

/**
 * O corte forte: todo trecho sem letra com `minimo` algarismos ou mais vira "[número
 * tirado]", e e-mail, @ e endereço do Instagram viram "[contato tirado]".
 */
export function semNumerosLongos(texto: string, minimo: number): string {
  return texto
    .replace(INSTAGRAM, CONTATO_TIRADO)
    .replace(E_MAIL, CONTATO_TIRADO)
    .replace(ARROBA, CONTATO_TIRADO)
    .replace(/[^\p{L}]+/gu, (pedaco) => {
      const digitos = pedaco.match(/\p{Nd}/gu)?.length ?? 0;
      if (digitos < minimo) return pedaco;
      const inicio = pedaco.search(/\p{Nd}/u);
      let fim = pedaco.length - 1;
      while (fim > inicio && !/\p{Nd}/u.test(pedaco[fim] ?? '')) fim -= 1;
      return `${pedaco.slice(0, inicio)}${NUMERO_TIRADO}${pedaco.slice(fim + 1)}`;
    });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Data e hora do banco ("2026-11-27 16:36:00.24-03"): registro, não texto para a IA. */
const DATA_E_HORA =
  /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?([+-]\d{2}(:?\d{2})?|Z)?$/;
/**
 * Chave de identificador, endereço, data ou versão: o valor não é texto para a IA ler, e
 * não muda (a `versao` da base, com `caderno_mudou_em`, vai só para o registro da resposta).
 */
const CHAVE_DE_IDENTIFICADOR =
  /^(id|codigo|chave|caminho|url|link|versao)$|_id$|Id$|_url$|Url$|_em$/;

/**
 * Aplica a troca a todo texto de um objeto (cópia), anotando onde mudou. Identificadores
 * (uuid, `id`, `codigo`, endereço) ficam como estão: o worker os usa depois.
 */
export function mapearTextos<T>(
  valor: T,
  troca: (texto: string) => string,
  cortes: { onde: string; antes: string; depois: string }[] = [],
  caminho = '',
): T {
  if (typeof valor === 'string') {
    if (UUID.test(valor) || DATA_E_HORA.test(valor)) return valor;
    const depois = troca(valor);
    if (depois !== valor) cortes.push({ onde: caminho, antes: valor, depois });
    return depois as T;
  }
  if (Array.isArray(valor)) {
    return valor.map((v, i) => mapearTextos(v, troca, cortes, `${caminho}[${i}]`)) as T;
  }
  if (valor !== null && typeof valor === 'object') {
    const copia: Record<string, unknown> = {};
    for (const [chave, v] of Object.entries(valor as Record<string, unknown>)) {
      copia[chave] = CHAVE_DE_IDENTIFICADOR.test(chave)
        ? v
        : mapearTextos(v, troca, cortes, caminho === '' ? chave : `${caminho}.${chave}`);
    }
    return copia as T;
  }
  return valor;
}

/** A base com cada texto passado pela varredura da montagem, e onde houve corte. */
export function blindarBase<T>(base: T): { base: T; cortes: Corte[] } {
  const tiposPorCaminho = new Map<string, string[]>();
  const brutos: { onde: string; antes: string; depois: string }[] = [];
  const blindada = mapearTextos(
    base,
    (texto) => {
      const r = blindarTexto(texto);
      if (r.tipos.length > 0) tiposPorCaminho.set(texto, r.tipos);
      return r.texto;
    },
    brutos,
  );
  return {
    base: blindada,
    // Medida só separada não é corte: a IA lê o número, e não há nota para a gestão corrigir.
    cortes: brutos
      .filter((c) => tiposPorCaminho.has(c.antes))
      .map((c) => ({
        onde: c.onde,
        tipos: [...new Set(tiposPorCaminho.get(c.antes) ?? [])],
      })),
  };
}

/** Os ids das notas do caderno que precisaram de corte ("caderno[3].texto" → base.caderno[3].id). */
export function notasCortadas(
  base: { readonly caderno?: readonly { readonly id: number }[] },
  cortes: readonly Corte[],
): number[] {
  const ids = new Set<number>();
  for (const c of cortes) {
    const m = /^caderno\[(\d+)\]/.exec(c.onde);
    const nota = m === null ? undefined : base.caderno?.[Number(m[1])];
    if (nota !== undefined) ids.add(nota.id);
  }
  return [...ids];
}

/** O que a conferência da chamada acusaria (vazio = a chamada sai). Não chama o modelo. */
export function problemasDaChamada<Entrada, Saida>(
  prompt: PromptVersionado<Entrada, Saida>,
  entrada: unknown,
  contato: ContextoDoContato,
): readonly ProblemaDePii[] {
  try {
    prepararChamada(prompt, entrada, contato);
    return [];
  } catch (erro) {
    if (erro instanceof PiiNaChamadaError) return erro.problemas;
    throw erro;
  }
}

/**
 * A entrada com as medidas separadas, se só isso bastar para a conferência não acusar nada;
 * senão, nulo. É a primeira coisa a tentar diante de um bloqueio, porque não perde nada.
 */
export function comMedidasSeparadas<Entrada, Saida, E>(
  prompt: PromptVersionado<Entrada, Saida>,
  entrada: E,
  contato: ContextoDoContato,
): E | null {
  for (const separar of SEPARACOES) {
    const separada = mapearTextos(entrada, separar);
    try {
      if (problemasDaChamada(prompt, separada, contato).length === 0) return separada;
    } catch {
      // Não é dado pessoal (a entrada saiu do contrato, ou o texto trocado deixou de caber).
    }
  }
  return null;
}

/** Os campos de texto de fora que a conferência lê na entrada da IA que atende. */
interface EntradaComMensagens {
  readonly mensagens: readonly { readonly texto?: string | null }[];
  readonly cliente?: unknown;
}

/**
 * Aplica a troca só às falas da conversa e ao que se sabe do cliente (os campos de fora que a
 * conferência lê); o resto da entrada é do CRM (a hora, os links, os ids) e não muda.
 */
function nasMensagens<E extends EntradaComMensagens>(
  entrada: E,
  troca: (texto: string) => string,
): E {
  return {
    ...entrada,
    mensagens: entrada.mensagens.map((m) =>
      typeof m.texto === 'string' ? { ...m, texto: troca(m.texto) } : m,
    ),
    ...(entrada.cliente === undefined ? {} : { cliente: mapearTextos(entrada.cliente, troca) }),
  };
}

export interface Blindada<B, E> {
  readonly base: B;
  readonly entrada: E;
  /** Quantas tentativas de corte foram precisas depois da base (0 = nenhuma). */
  readonly tentativas: number;
  /** A conferência ainda acusa algo depois das três: a chamada segue como antes. */
  readonly aindaAcusa: boolean;
  /** Os tipos que a conferência acusou (sem os trechos: são dado pessoal). */
  readonly tipos: readonly string[];
}

/**
 * As três tentativas antes de gastar: (1) tira cada trecho acusado de onde estiver, na base e
 * nas falas; (2) tira todo trecho sem letra com 10 algarismos ou mais, e todo contato; (3) nas
 * falas, tira também os de 4 algarismos ou mais (o telefone repartido entre duas mensagens).
 * `montar` refaz o prompt a partir da base (o caderno vai no sistema).
 */
export function blindarChamada<B, E extends EntradaComMensagens, Saida>(opcoes: {
  base: B;
  entrada: E;
  contato: ContextoDoContato;
  montar: (base: B) => PromptVersionado<E, Saida>;
}): Blindada<B, E> {
  let base = opcoes.base;
  let entrada = opcoes.entrada;
  // Antes de cortar: as medidas separadas por palavra, sem perder nada.
  for (const separar of SEPARACOES) {
    if (problemasDaChamada(opcoes.montar(base), entrada, opcoes.contato).length === 0) break;
    base = mapearTextos(base, separar);
    entrada = nasMensagens(entrada, separar);
  }
  const tipos = new Set<string>();
  for (let tentativa = 0; tentativa <= 3; tentativa += 1) {
    const problemas = problemasDaChamada(opcoes.montar(base), entrada, opcoes.contato);
    if (problemas.length === 0)
      return { base, entrada, tentativas: tentativa, aindaAcusa: false, tipos: [...tipos] };
    for (const p of problemas) tipos.add(p.tipo);
    if (tentativa === 0) {
      for (const p of problemas) {
        const marca = marcaDo(p.tipo);
        base = mapearTextos(base, (t) => trocar(t, p.trecho, marca));
        entrada = nasMensagens(entrada, (t) => trocar(t, p.trecho, marca));
      }
    } else if (tentativa === 1) {
      base = mapearTextos(base, (t) => semNumerosLongos(t, 10));
      entrada = nasMensagens(entrada, (t) => semNumerosLongos(t, 10));
    } else if (tentativa === 2) {
      entrada = nasMensagens(entrada, (t) => semNumerosLongos(t, 4));
    }
  }
  return { base, entrada, tentativas: 3, aindaAcusa: true, tipos: [...tipos] };
}

/**
 * A mesma proteção para uma leitura INTERNA (30/11/2026): em 28/11 o conselheiro foi
 * bloqueado porque a ficha do cliente dizia "1.700.000, 450" (preço e área). Duas
 * tentativas: o trecho acusado e, se ainda acusar, todo trecho sem letra com 10 algarismos
 * ou mais. Se não bastar (ou se o texto trocado deixar de caber na entrada), devolve a
 * entrada original, e `executar` bloqueia como sempre.
 *
 * NÃO use onde a saída vai ao cliente ou substitui um dado guardado: o modelo pode repetir
 * "[número tirado]". É o caso da resposta escrita pelo admin (`resposta-da-decisao`), da
 * retomada, da nota sugerida e da leitura do cliente, que troca o perfil inteiro.
 */
export function blindarEntrada<Entrada, Saida>(
  prompt: PromptVersionado<Entrada, Saida>,
  entrada: Entrada,
  contato: ContextoDoContato,
): { entrada: Entrada; tipos: readonly string[] } {
  let atual = entrada;
  const tipos = new Set<string>();
  for (let tentativa = 0; tentativa <= 2; tentativa += 1) {
    let problemas: readonly ProblemaDePii[];
    try {
      problemas = problemasDaChamada(prompt, atual, contato);
    } catch {
      // Não é dado pessoal (a entrada saiu do contrato): quem trata é `executar`.
      return { entrada, tipos: [...tipos] };
    }
    if (problemas.length === 0) return { entrada: atual, tipos: [...tipos] };
    if (tentativa === 0) {
      // Antes de cortar: as medidas separadas por palavra, sem perder nada.
      const separada = comMedidasSeparadas(prompt, atual, contato);
      if (separada !== null) return { entrada: separada, tipos: [] };
    }
    for (const p of problemas) tipos.add(p.tipo);
    if (tentativa === 0) {
      for (const p of problemas)
        atual = mapearTextos(atual, (t) => trocar(t, p.trecho, marcaDo(p.tipo)));
    } else if (tentativa === 1) {
      atual = mapearTextos(atual, (t) => semNumerosLongos(t, 10));
    }
  }
  return { entrada, tipos: [...tipos] };
}

/**
 * A leitura do cliente (01/12/2026): desde a 20261201140000 o banco soma o perfil, e o que o
 * cliente disse fica nele até mudar. Um valor com números que a conferência lê como telefone
 * (preço e área colados, "R$ 1.700.000, 450 m²") bloquearia toda leitura daquele cliente
 * dali em diante. No ensaio em produção de 01/12, uma leitura já estava parada assim.
 *
 * Aqui não há marca, porque a leitura grava o perfil e o modelo poderia repetir
 * "[número tirado]". Quando a chamada acusar, a leitura desta vez vai sem os itens do perfil
 * que têm algarismo. Eles continuam na ficha: o que a leitura não devolve, o banco mantém.
 * Se ainda acusar (o problema está na conversa ou no resumo), devolve a entrada como veio, e
 * `executar` bloqueia como sempre.
 */
export function perfilSemNumeros<
  Entrada,
  Saida,
  E extends { readonly perfilAnterior: readonly { readonly valor: string }[] },
>(
  prompt: PromptVersionado<Entrada, Saida>,
  entrada: E,
  contato: ContextoDoContato,
): { entrada: E; tirados: number; tipos: readonly string[] } {
  const comoVeio = { entrada, tirados: 0, tipos: [] as readonly string[] };
  let problemas: readonly ProblemaDePii[];
  try {
    problemas = problemasDaChamada(prompt, entrada, contato);
  } catch {
    // Não é dado pessoal (a entrada saiu do contrato): quem trata é `executar`.
    return comoVeio;
  }
  if (problemas.length === 0) return comoVeio;
  const separada = comMedidasSeparadas(prompt, entrada, contato);
  if (separada !== null) return { ...comoVeio, entrada: separada };
  const tipos = [...new Set(problemas.map((p) => p.tipo))];
  const semNumero = entrada.perfilAnterior.filter((p) => !/[0-9]/.test(p.valor));
  const tirados = entrada.perfilAnterior.length - semNumero.length;
  if (tirados === 0) return { ...comoVeio, tipos };
  const candidata = { ...entrada, perfilAnterior: semNumero };
  try {
    if (problemasDaChamada(prompt, candidata, contato).length > 0) return { ...comoVeio, tipos };
  } catch {
    return { ...comoVeio, tipos };
  }
  return { entrada: candidata, tirados, tipos };
}

/**
 * A data que parecia telefone (22/12/2026). A conferência lê os textos de fora colados um no
 * outro: a promessa terminava em "(17/12)." e o prazo dela começava em "17/12 09:00", e a
 * junção tem doze algarismos que começam pelo DDD 17. Como a promessa e o resumo só mudam
 * quando uma leitura passa, a ficha daquele cliente travou em 16/12 e não voltaria sozinha,
 * justamente a de quem marcou data de visita.
 *
 * E o preço colado na área, no resumo anterior ("R$ 1.700.000, 450 m²"): dez algarismos que
 * começam pelo DDD 17. A primeira versão mandava a leitura sem o resumo, e o resumo novo, que
 * toma o lugar dele, esquecia o que veio antes (três clientes, em 22/12/2026, às 13h01).
 *
 * Tenta nesta ordem e para na primeira que passa, da que não perde nada para a que perde mais:
 * os textos com as medidas separadas (`medidasSeparadas`); sem os prazos das promessas; o
 * resumo com o número comprido trocado por "[número tirado]"; sem o resumo; e, por fim, sem os
 * itens do perfil com número. São textos que o próprio CRM guardou. O filtro não afrouxa: se
 * ainda acusar (o problema está no que o cliente escreveu agora), devolve a entrada como veio,
 * e `executar` bloqueia como sempre.
 */
export function leituraSemDatasColadas<
  Entrada,
  Saida,
  E extends {
    readonly fichaAnterior: string | null;
    readonly perfilAnterior: readonly { readonly valor: string }[];
    readonly compromissosAbertos: readonly { readonly prazo: string | null }[];
  },
>(
  prompt: PromptVersionado<Entrada, Saida>,
  entrada: E,
  contato: ContextoDoContato,
): { entrada: E; ficouDeFora: readonly string[] } {
  const limpa = (e: E): boolean => {
    try {
      return problemasDaChamada(prompt, e, contato).length === 0;
    } catch {
      // Não é dado pessoal (a entrada saiu do contrato): quem trata é `executar`.
      return false;
    }
  };
  if (limpa(entrada)) return { entrada, ficouDeFora: [] };
  // As falas e o perfil também: a faixa "R$3000-3600" escrita numa mensagem travava a leitura
  // daquele cliente para sempre (30/12/2026).
  const soComMedidas = comMedidasSeparadas(prompt, entrada, contato);
  if (soComMedidas !== null) return { entrada: soComMedidas, ficouDeFora: [] };
  const separada = mapearTextos(entrada, medidasSeparadas);
  const resumo = separada.fichaAnterior;
  const semPrazos = {
    ...separada,
    compromissosAbertos: separada.compromissosAbertos.map((c) => ({ ...c, prazo: null })),
  };
  const semNumeroComprido = (minimo: number): E => ({
    ...semPrazos,
    fichaAnterior: resumo === null ? null : semNumerosLongos(resumo, minimo),
  });
  const semResumo = { ...semPrazos, fichaAnterior: null };
  const semNumeros = {
    ...semResumo,
    perfilAnterior: separada.perfilAnterior.filter((p) => !/[0-9]/.test(p.valor)),
  };
  const tentativas: readonly { entrada: E; ficouDeFora: readonly string[] }[] = [
    { entrada: semPrazos, ficouDeFora: ['prazos'] },
    { entrada: semNumeroComprido(8), ficouDeFora: ['prazos', 'número do resumo'] },
    { entrada: semNumeroComprido(5), ficouDeFora: ['prazos', 'número do resumo'] },
    { entrada: semResumo, ficouDeFora: ['prazos', 'resumo'] },
    { entrada: semNumeros, ficouDeFora: ['prazos', 'resumo', 'perfil com número'] },
  ];
  return tentativas.find((t) => limpa(t.entrada)) ?? { entrada, ficouDeFora: [] };
}

/** Uma tarefa por nota por dia, por processo do worker. */
const avisadas = new Map<number, string>();

/** A gestão fica sabendo que a IA está lendo uma nota sem o número (e corrige a nota). */
export async function avisarNotasCortadas(
  contexto: ContextoDaIa,
  ids: readonly number[],
): Promise<void> {
  const hoje = new Date().toISOString().slice(0, 10);
  const novas = ids.filter((id) => avisadas.get(id) !== hoje);
  if (novas.length === 0) return;
  for (const id of novas) avisadas.set(id, hoje);
  try {
    const { data } = await contexto.cliente
      .from('profiles')
      .select('id')
      .eq('is_active', true)
      .eq('role', 'admin')
      .order('created_at')
      .limit(1)
      .maybeSingle();
    const dono = (data as { id: string } | null)?.id ?? null;
    if (dono === null) return;
    const { error } = await contexto.cliente.from('tasks').insert({
      title:
        `Caderno da IA: ${novas.length === 1 ? 'a nota' : 'as notas'} ${novas.map((id) => `[${id}]`).join(', ')} ` +
        'tem número que parece telefone (ou e-mail/@). A IA continua respondendo, mas lê a nota sem esse ' +
        'trecho: corrija a nota na aba Caderno (separe os números com palavras).',
      kind: 'other',
      due_at: new Date().toISOString(),
      assignee_id: dono,
      origin: 'ai',
      priority: 1,
    });
    if (error)
      contexto.logger.warn('não deu para abrir a tarefa da nota cortada', { erro: error.message });
  } catch (erro) {
    contexto.logger.warn('não deu para abrir a tarefa da nota cortada', {
      erro: erro instanceof Error ? erro.message : String(erro),
    });
  }
}
