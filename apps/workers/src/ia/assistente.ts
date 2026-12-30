/**
 * O Assistente Imova (30/12/2026): o pedido que um admin escreveu no chat do CRM.
 *
 * O caminho: `public.assistente_pedir` grava o pedido e o põe na fila `assistente_jobs`; aqui
 * a IA lê o que precisa (ferramentas do banco, só leitura, com os olhos do admin que pediu) e
 * devolve uma fala e, às vezes, um cartão; `public.assistente_responder` grava. A mensagem
 * para o cliente NÃO sai daqui: vira um rascunho, e só o admin manda, na tela.
 *
 * ## O que vai ao modelo
 *
 * Do lead, só o código curto ("lead-3fa29c") e o nome curto ("Marina C."), montados no banco.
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

/** O admin está esperando na frente da tela: passou disso, a próxima ida não sai. */
const PRAZO_MS = 75_000;

const payload = z.object({ pedido: z.number().int().positive() });

const lidoDoBanco = z.object({
  existe: z.boolean(),
  ler: z.boolean().optional(),
  situacao: z.string().optional(),
  pedido: z.string().optional(),
  admin: z.string().nullable().optional(),
  agora: z.string().optional(),
  aberta: z.object({ lead: z.string(), nome: z.string() }).nullable().optional(),
  historico: z.array(z.object({ quem: z.enum(['admin', 'assistente']), texto: z.string() })).optional(),
});

/** Por que o pedido não teve resposta. A tela traduz (`apps/web/.../assistente/regras.ts`). */
export type MotivoDaFalha =
  | 'interrompido'
  | 'orcamento'
  | 'dado_pessoal'
  | 'demorou'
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

/** Guarda o nome curto de cada lead que apareceu, para a fala nunca mostrar o código. */
function anotarNomes(valor: unknown, nomes: Map<string, string>): void {
  if (Array.isArray(valor)) {
    for (const v of valor) anotarNomes(v, nomes);
    return;
  }
  if (typeof valor !== 'object' || valor === null) return;
  const o = valor as Record<string, unknown>;
  if (typeof o.lead === 'string' && typeof o.nome === 'string') nomes.set(o.lead, o.nome);
  for (const v of Object.values(o)) anotarNomes(v, nomes);
}

/** "A Marina C. (lead-3fa29c) decidiu" → "A Marina C. decidiu"; o código sozinho vira o nome. */
export function semCodigoDeLead(texto: string, nomes: ReadonlyMap<string, string>): string {
  return texto
    .replace(/\s*\((lead-[0-9a-f]{6})\)/gi, '')
    .replace(/lead-[0-9a-f]{6}/gi, (c) => nomes.get(c.toLowerCase()) ?? 'este lead')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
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
  if (erro instanceof TetoDoLacoError) return 'demorou';
  if (erro instanceof RecusaDoModeloError) return 'recusou';
  if (erro instanceof RespostaIlegivelError) return 'ilegivel';
  if (erro instanceof ErroDoModelo) return erro.transitorio ? 'fora_do_ar' : 'erro';
  return 'erro';
}

/** O que vai para `public.assistente_responder`, já com os nomes e números de verdade. */
export function saidaParaOBanco(
  s: SaidaDoAssistente,
  mapa: MapaDePseudonimos,
  nomes: ReadonlyMap<string, string>,
  lido: readonly string[],
): Record<string, unknown> {
  const volta = (t: string): string => reidratar(t, mapa);
  const mensagem = s.mensagem === null ? null : limparTexto(semCodigoDeLead(volta(s.mensagem), nomes));
  return {
    fala: limparTexto(semCodigoDeLead(volta(s.fala), nomes)),
    cartao: s.cartao,
    lead: s.lead?.toLowerCase() ?? null,
    mensagem,
    avisos: s.cartao === 'mensagem' && mensagem !== null ? avisosDaMensagem(mensagem, lido.map(volta)) : [],
    leads: s.leads.map((l) => ({
      lead: l.lead.toLowerCase(),
      porque: limparTexto(semCodigoDeLead(volta(l.porque), nomes)),
    })),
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
  const nomes = new Map<string, string>();
  anotarNomes(l.aberta, nomes);
  const entrada: EntradaDoAssistente = {
    agora: l.agora ?? '',
    admin: (l.admin ?? '').slice(0, 80) || 'admin',
    aberta: l.aberta ?? null,
    historico: (l.historico ?? []).map((h) => ({ quem: h.quem, texto: proteger(h.texto).slice(0, 1300) })),
    pedido: proteger(l.pedido ?? '').slice(0, 2000),
  };
  // Tudo o que a IA leu: é contra isto que os números da mensagem são conferidos.
  const lido: string[] = [entrada.pedido, ...entrada.historico.map((h) => h.texto)];

  const ferramenta =
    (nome: string): FerramentaDoLaco =>
    async (args) => {
      const r = await rpc(contexto, 'assistente_ferramenta', {
        p_pedido: pedido,
        p_nome: nome,
        p_args: emTodoTexto(args ?? {}, (t) => reidratar(t, mascara.mapa)),
      });
      anotarNomes(r, nomes);
      const texto = JSON.stringify(emTodoTexto(r, proteger));
      lido.push(texto);
      return { texto };
    };

  try {
    const executada = await executarComFerramentas(
      contexto,
      assistenteImovaV1,
      entrada,
      { leadId },
      {},
      Object.fromEntries((assistenteImovaV1.ferramentas ?? []).map((f) => [f.nome, ferramenta(f.nome)])),
      { maxVoltas: MAX_VOLTAS_DO_ASSISTENTE, prazoMs: PRAZO_MS },
    );
    const responder = (saida: Record<string, unknown>): Promise<unknown> =>
      rpc(contexto, 'assistente_responder', {
        p_pedido: pedido,
        p_saida: saida,
        p_ai_run_id: executada.aiRunId,
        p_prompt_version: executada.promptVersion,
      });
    let r = (await responder(saidaParaOBanco(executada.saida, mascara.mapa, nomes, lido))) as {
      ok?: boolean;
      motivo?: string;
    };
    if (r.ok !== true && r.motivo !== 'pedido_ja_respondido') {
      // O cartão não se sustenta (lead que não existe, texto vazio): o admin não fica sem resposta.
      contexto.logger.warn('o cartão do assistente foi recusado pelo banco', { pedido, motivo: r.motivo ?? null });
      r = (await responder({
        fala:
          r.motivo === 'lead_desconhecido'
            ? 'Não consegui identificar o lead. Me diga o nome completo ou o telefone.'
            : 'Não consegui montar a mensagem. Pode pedir de outro jeito?',
        cartao: 'nenhum',
      })) as { ok?: boolean; motivo?: string };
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
