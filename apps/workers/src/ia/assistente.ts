/**
 * O Assistente Imova (30/12/2026): o Claude dentro do CRM, respondendo a um admin.
 *
 * O caminho: `public.assistente_pedir` grava o pedido e o põe na fila `assistente_jobs`; aqui
 * a IA trabalha em quantos passos precisar (ferramentas do banco, com os olhos do admin que
 * pediu; cada passo aparece na tela) e devolve a fala e, às vezes, uma lista de leads;
 * `public.assistente_responder` grava. O que muda alguma coisa (mensagem, visita, etapa,
 * caderno, preço, lote) NÃO sai daqui: vira um cartão, e só o admin confirma, na tela.
 *
 * ## O que vai ao modelo
 *
 * Do lead, o código curto ("lead-3fa29c") e o nome curto ("Marina C."), montados no banco; o
 * nome inteiro volta só na tela. Nas consultas e tabelas do CRM, os ids viram apelidos.
 * Telefone, e-mail e documento que aparecerem no pedido, no chat ou nas conversas lidas viram
 * marcadores numa máscara só (`Pseudonimizador`), para o `[[TELEFONE_1]]` de uma busca ser o
 * mesmo da resposta. A volta troca o marcador pelo original, já na tela do admin.
 *
 * ## Erro não repete
 *
 * Cada ida ao modelo é paga, e o admin está olhando a tela. Falhou: o pedido fica "falhou" com
 * o motivo, a mensagem da fila é concluída, e quem repete é o admin, se quiser.
 */
import { z } from 'zod';

import {
  type EntradaDoAssistente,
  MAX_VOLTAS_DO_ASSISTENTE,
  type MapaDePseudonimos,
  Pseudonimizador,
  type SaidaDoAssistente,
  assistenteImovaV1,
  avisosDaMensagem,
  reidratar,
  verificarSemPiiNaConversa,
} from '@komune/prompts';

import { ErroDaEsteira } from '../fila/esteira';
import { limparTexto } from './atendente';
import { ErroDoModelo, RecusaDoModeloError, RespostaIlegivelError } from './cliente';
import {
  ChamadaBloqueadaError,
  type ContextoDaIa,
  type FerramentaDoLaco,
  OrcamentoEsgotadoError,
  TetoDoLacoError,
  executarComFerramentas,
} from './execucao';

/** O admin vê os passos na tela: passou disso, a próxima ida não sai. A fila espera 6 min. */
const PRAZO_MS = 240_000;
/** O que uma ferramenta devolve ao modelo, no máximo. Além disso, corta linhas e avisa. */
export const TETO_DO_RESULTADO = 24_000;

const payload = z.object({ pedido: z.number().int().positive() });

const lidoDoBanco = z.object({
  existe: z.boolean(),
  ler: z.boolean().optional(),
  situacao: z.string().optional(),
  pedido: z.string().optional(),
  admin: z.string().nullable().optional(),
  agora: z.string().optional(),
  aberta: z.object({ lead: z.string(), nome: z.string(), inteiro: z.string().optional() }).nullable().optional(),
  historico: z.array(z.object({ quem: z.enum(['admin', 'assistente']), texto: z.string() })).optional(),
});

/** Por que o pedido não teve resposta. A tela traduz (`apps/web/.../assistente/regras.ts`). */
export type MotivoDaFalha =
  | 'interrompido'
  | 'orcamento'
  | 'dado_pessoal'
  | 'demorou'
  | 'parado'
  | 'recusou'
  | 'ilegivel'
  | 'fora_do_ar'
  | 'erro';

export interface ResultadoDoAssistente {
  readonly feito: boolean;
  readonly motivo?: string;
  readonly custoUsd?: number;
}

/** Aplica `f` a todo texto de um valor de JSON. */
function emTodoTexto(valor: unknown, f: (t: string) => string): unknown {
  if (typeof valor === 'string') return f(valor);
  if (Array.isArray(valor)) return valor.map((v) => emTodoTexto(v, f));
  if (typeof valor === 'object' && valor !== null) {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, emTodoTexto(v, f)]));
  }
  return valor;
}

export interface NomeDoLead {
  /** O que o modelo lê: "Marina C.". */
  readonly curto: string;
  /** O que o admin lê: "Marina Costa". */
  readonly inteiro: string;
}

/** Guarda o nome de cada lead que apareceu, para a fala mostrar gente, e nunca o código. */
function anotarNomes(valor: unknown, nomes: Map<string, NomeDoLead>): void {
  if (Array.isArray(valor)) {
    for (const v of valor) anotarNomes(v, nomes);
    return;
  }
  if (typeof valor !== 'object' || valor === null) return;
  const o = valor as Record<string, unknown>;
  if (typeof o.lead === 'string' && typeof o.nome === 'string') {
    nomes.set(o.lead, { curto: o.nome, inteiro: typeof o.inteiro === 'string' ? o.inteiro : o.nome });
  }
  for (const v of Object.values(o)) anotarNomes(v, nomes);
}

/** O nome inteiro fica do lado de cá; e nulo, texto vazio e lista vazia só gastam leitura. */
function enxugar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(enxugar);
  if (typeof valor !== 'object' || valor === null) return valor;
  return Object.fromEntries(
    Object.entries(valor)
      .filter(([k, v]) => k !== 'inteiro' && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0))
      .map(([k, v]) => [k, enxugar(v)]),
  );
}

/**
 * Para o admin: o código do lead sai, e "Marina C." vira "Marina Costa" (só quando um lead só
 * tem aquele nome curto).
 */
export function comNomes(texto: string, nomes: ReadonlyMap<string, NomeDoLead>): string {
  let t = texto
    .replace(/\s*\((lead-[0-9a-f]{6})\)/gi, '')
    .replace(/lead-[0-9a-f]{6}/gi, (c) => nomes.get(c.toLowerCase())?.inteiro ?? 'este lead');
  const porCurto = new Map<string, Set<string>>();
  for (const n of nomes.values()) {
    if (n.curto !== n.inteiro) porCurto.set(n.curto, (porCurto.get(n.curto) ?? new Set()).add(n.inteiro));
  }
  for (const [curto, inteiros] of porCurto) {
    const [inteiro] = inteiros;
    if (inteiros.size !== 1 || inteiro === undefined) continue;
    t = t.replaceAll(curto, (_, onde: number, tudo: string) => {
      // "…para a Camila F." no fim da frase: o ponto da abreviação era também o final.
      const acabou = curto.endsWith('.') && /^(?:\s*$|\s*\n|\s+\p{Lu})/u.test(tudo.slice(onde + curto.length));
      return acabou ? `${inteiro}.` : inteiro;
    });
  }
  return t.replace(/[ \t]{2,}/g, ' ').trim();
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const INSTANTE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)/g;
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "2026-12-30T17:20:00+00:00" → "30 dez 2026 às 14h20": em algarismos, a trava lê telefone. */
function quando(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // Natal é UTC-3 o ano todo.
  const l = new Date(d.getTime() - 3 * 3_600_000);
  const dois = (n: number): string => String(n).padStart(2, '0');
  return `${l.getUTCDate()} ${MESES[l.getUTCMonth()]} ${l.getUTCFullYear()} às ${dois(l.getUTCHours())}h${dois(l.getUTCMinutes())}`;
}

/** Os ids que o modelo não precisa ver, na ida; e o caminho de volta. */
export class Apelidos {
  private readonly porApelido = new Map<string, string>();

  /** `leads`: o que o banco disse que é gente (a conversa ou a ficha → o código do lead). */
  trocar(texto: string, leads: Readonly<Record<string, { lead?: string }>>): string {
    return texto.replace(UUID, (id) => {
      const lead = leads[id]?.lead;
      if (lead !== undefined) return lead;
      const apelido = `id-${id.slice(0, 8)}`;
      this.porApelido.set(apelido, id);
      return apelido;
    });
  }

  devolver(texto: string): string {
    return texto.replace(/id-[0-9a-f]{8}/g, (a) => this.porApelido.get(a) ?? a);
  }
}

/** Corta a lista maior até caber, e diz que cortou: meia linha de JSON confunde o modelo. */
export function caber(valor: Record<string, unknown>, teto = TETO_DO_RESULTADO): string {
  let texto = JSON.stringify(valor);
  if (texto.length <= teto) return texto;
  const maior = Object.entries(valor)
    .filter((e): e is [string, unknown[]] => Array.isArray(e[1]))
    .sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)[0];
  if (maior !== undefined) {
    const [chave, lista] = maior;
    let n = lista.length;
    while (n > 0 && texto.length > teto) {
      n = Math.floor(n * Math.min(0.9, teto / texto.length));
      texto = JSON.stringify({
        ...valor,
        [chave]: lista.slice(0, n),
        cortado: `vieram só ${n} de ${lista.length}: peça menos colunas, um filtro ou a página seguinte`,
      });
    }
  }
  return texto.length <= teto ? texto : `${texto.slice(0, teto)}… (cortado: peça um pedaço menor)`;
}

/** O que ainda parecer telefone ou documento depois da máscara (um id comprido, por exemplo). */
function semSobra(texto: string): string {
  let t = texto;
  for (let i = 0; i < 6; i += 1) {
    const problemas = verificarSemPiiNaConversa(t);
    if (problemas.length === 0) break;
    for (const p of problemas) t = t.replaceAll(p.trecho, '[número oculto]');
  }
  return t;
}

async function rpc(
  contexto: ContextoDaIa,
  funcao: string,
  argumentos: Record<string, unknown>,
): Promise<unknown> {
  const { data, error } = await contexto.cliente.rpc(funcao, argumentos);
  if (error) throw new ErroDaEsteira(funcao, error.message);
  return data;
}

export async function falharPedido(
  contexto: ContextoDaIa,
  pedido: number,
  motivo: MotivoDaFalha,
): Promise<void> {
  await rpc(contexto, 'assistente_falhar', { p_pedido: pedido, p_motivo: motivo });
}

function motivoDoErro(erro: unknown): MotivoDaFalha {
  if (erro instanceof OrcamentoEsgotadoError) return 'orcamento';
  if (erro instanceof ChamadaBloqueadaError) return 'dado_pessoal';
  if (erro instanceof TetoDoLacoError) return erro.motivo === 'parado' ? 'parado' : 'demorou';
  if (erro instanceof RecusaDoModeloError) return 'recusou';
  if (erro instanceof RespostaIlegivelError) return 'ilegivel';
  if (erro instanceof ErroDoModelo) return erro.transitorio ? 'fora_do_ar' : 'erro';
  return 'erro';
}

/** O que vai para `public.assistente_responder`, já com os nomes e números de verdade. */
export function saidaParaOBanco(
  s: SaidaDoAssistente,
  mapa: MapaDePseudonimos,
  nomes: ReadonlyMap<string, NomeDoLead>,
): Record<string, unknown> {
  const paraOAdmin = (t: string): string => limparTexto(comNomes(reidratar(t, mapa), nomes));
  return {
    fala: paraOAdmin(s.fala),
    cartao: s.cartao,
    leads: s.leads.map((l) => ({ lead: l.lead.toLowerCase(), porque: paraOAdmin(l.porque) })),
  };
}

export async function tratarPedidoDoAssistente(
  contexto: ContextoDaIa,
  mensagem: unknown,
): Promise<ResultadoDoAssistente> {
  const p = payload.safeParse(mensagem);
  if (!p.success) return { feito: false, motivo: 'payload_fora_do_contrato' };
  const pedido = p.data.pedido;
  if (contexto.empresa !== 'imova') return { feito: false, motivo: 'so_na_imova' };

  const l = lidoDoBanco.parse(await rpc(contexto, 'assistente_pedido', { p_id: pedido }));
  if (!l.existe) return { feito: false, motivo: 'pedido_nao_existe' };
  if (l.ler !== true) {
    // O robô caiu no meio da primeira vez: a chamada já foi paga, não se paga outra sozinha.
    if (l.situacao === 'pensando') await falharPedido(contexto, pedido, 'interrompido');
    return { feito: false, motivo: `ja_${l.situacao ?? 'tratado'}` };
  }

  const comecou = Date.now();
  const leadId = `chat-${pedido}`;
  const mascara = new Pseudonimizador({ leadId });
  const proteger = (t: string): string => mascara.proteger(t);
  const nomes = new Map<string, NomeDoLead>();
  const apelidos = new Apelidos();
  let parado = false;
  anotarNomes(l.aberta, nomes);
  const entrada: EntradaDoAssistente = {
    agora: l.agora ?? '',
    admin: (l.admin ?? '').slice(0, 80) || 'admin',
    aberta: l.aberta == null ? null : { lead: l.aberta.lead, nome: l.aberta.nome },
    historico: (l.historico ?? []).map((h) => ({ quem: h.quem, texto: proteger(h.texto).slice(0, 3100) })),
    pedido: proteger(l.pedido ?? '').slice(0, 2000),
  };
  // Tudo o que a IA leu: é contra isto que os números da mensagem são conferidos.
  const lido: string[] = [entrada.pedido, ...entrada.historico.map((h) => h.texto)];

  const ferramenta =
    (nome: string): FerramentaDoLaco =>
    async (pedida) => {
      const args = emTodoTexto(pedida ?? {}, (t) => apelidos.devolver(reidratar(t, mascara.mapa))) as Record<string, unknown>;
      if (typeof args.mensagem === 'string') {
        // O que o cliente vai ler: sem código de lead, e com os números conferidos contra o que ela leu.
        args.mensagem = limparTexto(comNomes(args.mensagem, nomes));
        args.avisos = avisosDaMensagem(args.mensagem as string, lido.map((t) => reidratar(t, mascara.mapa)));
      }
      const r = (await rpc(contexto, 'assistente_ferramenta', {
        p_pedido: pedido,
        p_nome: nome,
        p_args: args,
      })) as Record<string, unknown>;
      if (r.parado === true) parado = true;
      const { apelidos: gente, ...resto } = r;
      const leads = (gente ?? {}) as Record<string, { lead?: string }>;
      anotarNomes(Object.values(leads), nomes);
      anotarNomes(resto, nomes);
      const legivel = emTodoTexto(enxugar(resto), (t) =>
        proteger(apelidos.trocar(t, leads).replace(INSTANTE, quando)),
      ) as Record<string, unknown>;
      const texto = semSobra(caber(legivel));
      lido.push(texto);
      return { texto, ...(typeof r.erro === 'string' ? { erro: true } : {}) };
    };

  try {
    const executada = await executarComFerramentas(
      contexto,
      assistenteImovaV1,
      entrada,
      { leadId },
      {},
      Object.fromEntries((assistenteImovaV1.ferramentas ?? []).map((f) => [f.nome, ferramenta(f.nome)])),
      { maxVoltas: MAX_VOLTAS_DO_ASSISTENTE, prazoMs: PRAZO_MS, parar: () => parado },
    );
    const responder = (saida: Record<string, unknown>): Promise<unknown> =>
      rpc(contexto, 'assistente_responder', {
        p_pedido: pedido,
        p_saida: saida,
        p_ai_run_id: executada.aiRunId,
        p_prompt_version: executada.promptVersion,
      });
    let r = (await responder(saidaParaOBanco(executada.saida, mascara.mapa, nomes))) as {
      ok?: boolean;
      motivo?: string;
    };
    if (r.ok !== true && r.motivo !== 'pedido_ja_respondido') {
      // Resposta vazia: o admin não fica sem nada.
      contexto.logger.warn('a resposta do assistente foi recusada pelo banco', { pedido, motivo: r.motivo ?? null });
      r = (await responder({ fala: 'Não consegui montar a resposta. Pode pedir de outro jeito?', cartao: 'nenhum' })) as {
        ok?: boolean;
        motivo?: string;
      };
    }
    // Só o que não identifica ninguém: nem nome, nem texto.
    contexto.logger.info('pedido do assistente respondido', {
      pedido,
      cartao: executada.saida.cartao,
      voltas: executada.voltas,
      ferramentas: executada.chamadas.map((c) => c.nome),
      custo_usd: Math.round(executada.custoUsd * 1e6) / 1e6,
      latencia_ms: Date.now() - comecou,
    });
    return {
      feito: r.ok === true,
      custoUsd: executada.custoUsd,
      ...(r.ok === true ? {} : { motivo: r.motivo ?? 'recusado' }),
    };
  } catch (erro) {
    const motivo = motivoDoErro(erro);
    contexto.logger.warn('pedido do assistente sem resposta', {
      pedido,
      motivo,
      erro: erro instanceof Error ? erro.message.slice(0, 300) : String(erro),
    });
    await falharPedido(contexto, pedido, motivo);
    return { feito: false, motivo };
  }
}
