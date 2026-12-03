import type { EnvioDoLote, ItemDoEnvio } from './dados';
import { quando } from './regras';

/**
 * Conversas › Lotes (Imova, 03/12/2026, parte 3): dentro do lote, os clientes
 * separados pelo que fizeram com a última mensagem ao lote, como no protótipo C.
 */
export type Separacao = 'responderam' | 'sem' | 'fila' | 'nao' | 'todos';

export const SEPARACOES: readonly { id: Separacao; rotulo: string }[] = [
  { id: 'responderam', rotulo: 'Responderam' },
  { id: 'sem', rotulo: 'Sem resposta' },
  { id: 'fila', rotulo: 'Na fila' },
  { id: 'nao', rotulo: 'Não receberam' },
  { id: 'todos', rotulo: 'Todos' },
];

/**
 * Onde UM cliente cai. Sem item, ele não estava no lote quando a mensagem saiu:
 * não recebeu. Respondeu ao modelo ou ao texto conta como resposta, como no
 * andamento da aba Lotes.
 */
export function separacaoDoItem(it: ItemDoEnvio | undefined): Exclude<Separacao, 'todos'> {
  if (!it) return 'nao';
  if (it.respondeu_em || it.respondeu_ao_texto) return 'responderam';
  if (it.status === 'enviada' || it.status === 'esperando') return 'sem';
  if (it.status === 'pendente' || it.status === 'respondeu') return 'fila';
  return 'nao';
}

/**
 * Os ids de conversa em cada separação. "Todos" são os clientes do lote e, depois
 * deles, quem recebeu a mensagem e saiu do lote depois: a resposta dele também
 * interessa.
 */
export function separar(
  membros: readonly string[],
  envio: EnvioDoLote | null,
): Record<Separacao, string[]> {
  const r: Record<Separacao, string[]> = { responderam: [], sem: [], fila: [], nao: [], todos: [] };
  const itens = new Map((envio?.itens ?? []).map((i) => [i.conversa, i]));
  const vistos = new Set<string>();
  const ids = [...membros, ...(envio?.itens ?? []).map((i) => i.conversa)];
  for (const id of ids) {
    if (vistos.has(id)) continue;
    vistos.add(id);
    r.todos.push(id);
    if (envio) r[separacaoDoItem(itens.get(id))].push(id);
  }
  return r;
}

/** A separação que abre: quem respondeu, se houver; senão, todos. */
export function separacaoInicial(s: Record<Separacao, string[]>): Separacao {
  return s.responderam.length ? 'responderam' : 'todos';
}

/** A segunda linha do lote na lista: "6 clientes · mensagem há 2 h · 1 respondeu". */
export function resumoDoLote(n: number, envio: EnvioDoLote | null, agora = Date.now()): string {
  const quantos = `${n} ${n === 1 ? 'cliente' : 'clientes'}`;
  if (!envio) return `${quantos} · nenhuma mensagem ainda`;
  if (envio.status === 'enviando') return `${quantos} · mensagem saindo`;
  if (envio.status === 'pausado' || envio.status === 'parado')
    return `${quantos} · mensagem ${envio.status === 'pausado' ? 'pausada' : 'parada'}`;
  const resp = envio.itens.filter((i) => separacaoDoItem(i) === 'responderam').length;
  const quandoFoi = quando(envio.criado_em, agora);
  return `${quantos} · mensagem ${quandoFoi}${resp ? ` · ${resp} ${resp === 1 ? 'respondeu' : 'responderam'}` : ''}`;
}
