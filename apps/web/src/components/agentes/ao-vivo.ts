import {
  AGENTES,
  type Agente,
  type CartaoDoAgente,
  type Estado,
  TAREFAS,
  estadoDoAgente,
  fraseDoEstado,
} from './agentes-dados';

/**
 * A aba Agentes, ao vivo (Imova, 03/12/2026).
 *
 * O painel é relido 4 s depois de cada aviso do diário, mas uma resposta do Corretor leva uns
 * 4 s: quando a releitura chegava, a tarefa já tinha acabado e ele nunca aparecia trabalhando. Agora
 * o próprio aviso do diário (`agentes_diario` no Realtime) entra aqui na hora:
 *   - tarefa começou: o agente está trabalhando, com a frase do que está fazendo
 *     ("Respondendo Rafael");
 *   - tarefa acabou bem: ele continua na mesa por SEGURA_MS ("Respondeu Rafael agora há pouco"),
 *     para dar tempo de a equipe ver;
 *   - tarefa sem nada a fazer ou que parou: não conta.
 * "Agora" e a ficha usam esta MESMA regra (`estadoAoVivo`), então nunca discordam.
 * O aviso traz só ids e códigos; o primeiro nome do cliente é lido depois, pelo diário.
 */

/** Quanto tempo o agente fica na mesa depois de acabar a tarefa. */
export const SEGURA_MS = 60_000;
/** Tarefa aberta há mais que isto foi interrompida (a mesma regra do diário). */
const VELHA_MS = 10 * 60_000;

export interface TarefaAoVivo {
  readonly id: number;
  readonly agente: Agente;
  readonly tarefa: string;
  readonly situacao: string;
  readonly comecou: number;
  readonly terminou: number | null;
  readonly conversa: string | null;
  /** "Rafael", "a equipe" ou null enquanto o nome não chegou. */
  readonly quem: string | null;
}

const NO_GERUNDIO: Readonly<Record<string, string>> = {
  responder: 'Respondendo',
  retomar: 'Retomando a conversa',
  responder_decisao: 'Respondendo com a decisão dos admins',
  concluir_conversa: 'Concluindo a conversa',
  resumir_passagem: 'Resumindo a conversa para a equipe',
  descobrir_chegada: 'Descobrindo de onde o cliente veio',
  sugerir_nota: 'Pensando numa nota para o caderno',
  aconselhar_imovel: 'Escrevendo o conselho de venda do imóvel',
  ler_conversa: 'Lendo a conversa',
  sugerir_passo: 'Pensando no próximo passo',
  sugerir_etapa: 'Vendo se a etapa muda',
  mudar_etapa: 'Mudando a etapa',
  avaliar_atendimento: 'Avaliando o atendimento',
  aprender_acerto: 'Estudando o que fez o cliente esquentar',
  avaliar_oportunidade: 'Analisando uma oportunidade',
  montar_publico: 'Escrevendo o público de um anúncio',
  carregar_empresas: 'Atualizando a lista de construtoras',
  montar_roteiro: 'Escrevendo o roteiro de ligação de um terreno',
  coletar: 'Coletando anúncios do mercado',
  estudar_imovel: 'Estudando um imóvel nosso',
};

const hora = (v: unknown): number | null => {
  const t = typeof v === 'string' ? Date.parse(v) : Number.NaN;
  return Number.isFinite(t) ? t : null;
};

/** Lê a linha que o Realtime mandou (`payload.new`); o que não for uma tarefa vira null. */
export function lerAviso(novo: unknown): TarefaAoVivo | null {
  if (!novo || typeof novo !== 'object') return null;
  const v = novo as Record<string, unknown>;
  const id = typeof v.id === 'number' ? v.id : Number(v.id);
  const comecou = hora(v.comecou_em);
  if (!Number.isInteger(id) || id <= 0 || comecou === null) return null;
  if (!(AGENTES as readonly unknown[]).includes(v.agente)) return null;
  if (typeof v.tarefa !== 'string' || typeof v.situacao !== 'string') return null;
  return {
    id,
    agente: v.agente as Agente,
    tarefa: v.tarefa,
    situacao: v.situacao,
    comecou,
    terminou: hora(v.terminou_em),
    conversa: typeof v.conversation_id === 'string' ? v.conversation_id : null,
    quem: null,
  };
}

/** Junta o aviso à lista (o fim da tarefa substitui o começo, mantendo o nome) e tira o que já passou. */
export function juntarAviso(
  lista: readonly TarefaAoVivo[],
  t: TarefaAoVivo,
  agora: number = Date.now(),
): TarefaAoVivo[] {
  const antes = lista.find((x) => x.id === t.id);
  const nova = antes ? { ...t, quem: t.quem ?? antes.quem } : t;
  return [nova, ...lista.filter((x) => x.id !== t.id)].filter((x) => vale(x, agora));
}

/** Põe o nome de quem está na tarefa, quando ele chega. */
export function comQuem(lista: readonly TarefaAoVivo[], id: number, quem: string): TarefaAoVivo[] {
  return lista.map((x) => (x.id === id ? { ...x, quem } : x));
}

const fazendo = (x: TarefaAoVivo, agora: number) =>
  x.situacao === 'fazendo' && agora - x.comecou < VELHA_MS;
const acabouAgora = (x: TarefaAoVivo, agora: number) =>
  x.situacao === 'feito' && x.terminou !== null && agora - x.terminou < SEGURA_MS;

/** Ainda serve para alguma coisa? (fazendo, ou acabou bem há menos de um minuto) */
export function vale(x: TarefaAoVivo, agora: number = Date.now()): boolean {
  return fazendo(x, agora) || acabouAgora(x, agora);
}

function fraseFazendo(x: TarefaAoVivo): string {
  const verbo = NO_GERUNDIO[x.tarefa] ?? 'Trabalhando';
  if (!x.quem) return verbo;
  if (x.quem === 'a equipe') return `${verbo} (com a equipe)`;
  return x.tarefa === 'responder' ? `${verbo} ${x.quem}` : `${verbo} · ${x.quem}`;
}

function fraseFeita(x: TarefaAoVivo): string {
  const verbo = TAREFAS[x.tarefa] ?? 'Terminou uma tarefa';
  const quem = !x.quem
    ? ''
    : x.quem === 'a equipe'
      ? ' (com a equipe)'
      : x.tarefa === 'responder'
        ? ` ${x.quem}`
        : ` · ${x.quem}`;
  return `${verbo}${quem} agora há pouco`;
}

/**
 * O estado e a frase do agente, juntando o painel com o que chegou ao vivo.
 *   1. Uma tarefa aberta agora: trabalhando, "Respondendo Rafael" (vale até sobre o "com problema").
 *   2. O painel diz trabalhando: fica o que o painel diz.
 *   3. Acabou bem há menos de um minuto (pelo aviso ou pelo painel) e não está com problema:
 *      continua na mesa, "Respondeu Rafael agora há pouco".
 *   4. Senão, o que o painel diz.
 */
export function estadoAoVivo(
  c: CartaoDoAgente,
  lista: readonly TarefaAoVivo[],
  agora: number = Date.now(),
): { estado: Estado; frase: string; fazendo: string | null } {
  const minhas = lista.filter((x) => x.agente === c.agente).sort((a, b) => b.comecou - a.comecou);
  const abertas = minhas.filter((x) => fazendo(x, agora));
  if (abertas.length > 0) {
    const f = fraseFazendo(abertas[0]!);
    const frase = abertas.length > 1 ? `${f} e mais ${abertas.length - 1}` : f;
    return { estado: 'trabalhando', frase, fazendo: frase };
  }
  const doPainel = estadoDoAgente(c, agora);
  if (doPainel === 'trabalhando') {
    const frase = fraseDoEstado(c, agora);
    return { estado: doPainel, frase, fazendo: frase };
  }
  if (doPainel === 'parado') {
    const feita = minhas.find((x) => acabouAgora(x, agora));
    if (feita) {
      const frase = fraseFeita(feita);
      return { estado: 'trabalhando', frase, fazendo: frase };
    }
    const u = c.ultima;
    const em = hora(u?.em);
    if (u && u.situacao === 'feito' && em !== null && agora - em < SEGURA_MS && agora >= em) {
      const frase = `${TAREFAS[u.tarefa] ?? 'Terminou uma tarefa'} agora há pouco`;
      return { estado: 'trabalhando', frase, fazendo: frase };
    }
  }
  return { estado: doPainel, frase: fraseDoEstado(c, agora), fazendo: null };
}

/** A próxima vez que alguém deve deixar de aparecer trabalhando (para a tela se refazer). */
export function proximaMudanca(
  lista: readonly TarefaAoVivo[],
  cartoes: readonly CartaoDoAgente[],
  agora: number = Date.now(),
): number | null {
  const fins: number[] = [];
  for (const x of lista) {
    if (fazendo(x, agora)) fins.push(x.comecou + VELHA_MS);
    else if (acabouAgora(x, agora) && x.terminou !== null) fins.push(x.terminou + SEGURA_MS);
  }
  for (const c of cartoes) {
    const em = hora(c.ultima?.em);
    if (c.ultima?.situacao === 'feito' && em !== null && agora - em < SEGURA_MS) {
      fins.push(em + SEGURA_MS);
    }
  }
  const futuros = fins.filter((t) => t > agora);
  return futuros.length ? Math.min(...futuros) : null;
}
