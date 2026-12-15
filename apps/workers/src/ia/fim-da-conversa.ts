/**
 * O fim da conversa (Imova, 15/12/2026): a mensagem do cliente pede resposta, ou só
 * encerra a conversa?
 *
 * Pedido do dono: o aviso "cliente esperando resposta" só para quem espera de verdade. A
 * regra do banco (`app.espera_despedida_regra`) decide o óbvio sem custo; o que ela não sabe
 * ("Nada não, já resolvi. Obrigado!") a rotina `app.espera_julgar_pedir` (pg_cron) põe na
 * fila `ai_jobs` como `julgar_despedida`, uma vez por mensagem, e aqui a IA julga
 * (`fim-da-conversa@v1`). O julgamento volta por `public.espera_julgar_gravar`.
 *
 * Nada aqui fala com o cliente nem mexe na conversa. Se o modelo falhar, recusar ou o
 * orçamento acabar, grava-se nada: a mensagem continua contando como "pede resposta" (o
 * aviso sai, como antes). Só rede, 429 e 5xx voltam para a fila.
 */
import { z } from 'zod';

import { type EntradaDoFimDaConversa, fimDaConversaV1 } from '@komune/prompts';

import { ErroDaEsteira } from '../fila/esteira';
import { buscarContatoDaFicha } from './banco';
import { ErroDoModelo, RecusaDoModeloError, RespostaIlegivelError } from './cliente';
import { ErroDeterministico } from './erros';
import {
  AlvoSuprimidoError,
  ChamadaBloqueadaError,
  OrcamentoEsgotadoError,
  type ContextoDaIa,
  executar,
  leadIdCurto,
} from './execucao';

const uuid = z.string().uuid();

/** O que `app.espera_julgar_pedir` põe na fila (mais a `chave`, que a esteira usa). */
export const payloadDoFimDaConversa = z.object({
  purpose: z.literal('julgar_despedida'),
  mensagem_id: uuid,
  chave: z.string().min(1).max(200).optional(),
});

const textoOuNulo = z.string().nullable().optional();

/** O que `public.espera_julgar_entrada` devolve. */
const entradaDoBanco = z.object({
  existe: z.boolean(),
  /** Ainda vale julgar: sem julgamento, e a mensagem ainda é do cliente e sem resposta depois. */
  julgar: z.boolean().optional(),
  conversation_id: uuid.nullable().optional(),
  organization_id: uuid.nullable().optional(),
  contact_id: uuid.nullable().optional(),
  telefone: textoOuNulo,
  nome: textoOuNulo,
  mensagem: textoOuNulo,
  antes: z
    .array(z.object({ quem: z.enum(['cliente', 'imova']), texto: z.string() }))
    .nullable()
    .optional(),
});

export interface ResultadoDoFimDaConversa {
  readonly feito: boolean;
  readonly motivo?: string;
  readonly aiRunId?: number;
  readonly custoUsd?: number;
  readonly detalhes?: Record<string, unknown>;
}

const corte = (texto: string | null | undefined, maximo: number): string | null => {
  const limpo = (texto ?? '').replace(/\s+/g, ' ').trim();
  return limpo === '' ? null : limpo.slice(0, maximo);
};

/** As falas de antes, cortadas, sem as vazias, até as 8 mais novas. */
export function falasDeAntes(
  antes: readonly { quem: 'cliente' | 'imova'; texto: string }[] | null | undefined,
): EntradaDoFimDaConversa['antes'] {
  return (antes ?? [])
    .flatMap((f) => {
      const texto = corte(f.texto, 400);
      return texto === null ? [] : [{ quem: f.quem, texto }];
    })
    .slice(-8);
}

async function rpc(
  contexto: ContextoDaIa,
  funcao: string,
  argumentos: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await contexto.cliente.rpc(funcao, argumentos);
  // Erro de RPC é rede ou banco fora do ar: volta para a fila com backoff.
  if (error) throw new ErroDaEsteira(funcao, error.message);
  return (data ?? {}) as Record<string, unknown>;
}

export async function julgarDespedida(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoFimDaConversa> {
  const lido = payloadDoFimDaConversa.safeParse(bruto);
  if (!lido.success) {
    const problemas = lido.error.issues
      .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('; ');
    throw new ErroDeterministico(`payload do fim da conversa fora do contrato — ${problemas}`);
  }
  const payload = lido.data;
  if (contexto.empresa !== 'imova') return { feito: false, motivo: 'so_na_imova' };

  const bruta = entradaDoBanco.safeParse(
    await rpc(contexto, 'espera_julgar_entrada', { p_mensagem_id: payload.mensagem_id }),
  );
  if (!bruta.success) {
    throw new ErroDeterministico(
      `espera_julgar_entrada fora do contrato — ${bruta.error.issues[0]?.message ?? '?'}`,
    );
  }
  const e = bruta.data;
  if (!e.existe) return { feito: false, motivo: 'mensagem_nao_existe' };
  // Já julgada, ou alguém respondeu antes de a fila chegar aqui: nada a fazer.
  if (e.julgar !== true) return { feito: false, motivo: 'nao_precisa' };
  const mensagem = corte(e.mensagem, 400);
  if (mensagem === null) return { feito: false, motivo: 'sem_texto' };

  const leadId = leadIdCurto(e.organization_id ?? e.conversation_id ?? payload.mensagem_id);
  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    e.organization_id ?? null,
    e.contact_id ?? null,
    e.telefone ?? null,
  );
  const contato = {
    leadId,
    nome: ficha.nome ?? e.nome ?? null,
    empresa: ficha.empresa,
    telefones: ficha.telefones,
    emails: ficha.emails,
    instagram: ficha.instagram,
  };
  const vinculos = {
    organizationId: e.organization_id ?? null,
    contactId: e.contact_id ?? null,
    conversationId: e.conversation_id ?? null,
  };
  const entrada: EntradaDoFimDaConversa = { leadId, antes: falasDeAntes(e.antes), mensagem };

  let executada;
  try {
    executada = await executar(contexto, fimDaConversaV1, entrada, contato, vinculos);
  } catch (erro) {
    if (erro instanceof OrcamentoEsgotadoError) return { feito: false, motivo: 'orcamento' };
    if (erro instanceof ChamadaBloqueadaError) {
      return { feito: false, motivo: 'dado_pessoal', aiRunId: erro.aiRunId };
    }
    if (erro instanceof AlvoSuprimidoError) return { feito: false, motivo: 'alvo_suprimido' };
    if (
      erro instanceof RecusaDoModeloError ||
      erro instanceof RespostaIlegivelError ||
      (erro instanceof ErroDoModelo && !erro.transitorio)
    ) {
      return { feito: false, motivo: 'erro_do_modelo' };
    }
    // Rede, 429 e 5xx: volta para a fila com backoff.
    throw erro;
  }

  const s = executada.saida;
  const r = await rpc(contexto, 'espera_julgar_gravar', {
    p_mensagem_id: payload.mensagem_id,
    p_pede_resposta: s.pedeResposta,
    p_porque: corte(s.porque, 160),
    p_ai_run_id: executada.aiRunId,
    p_prompt_version: executada.promptVersion,
  });
  // Só o que não identifica ninguém: nem nome, nem o texto.
  contexto.logger.info('mensagem do cliente julgada', {
    mensagem_id: payload.mensagem_id,
    pede_resposta: s.pedeResposta,
    gravado: r.ok === true,
    custo_usd: executada.custoUsd,
  });
  return {
    feito: r.ok === true,
    ...(r.ok === true ? {} : { motivo: String(r.motivo ?? 'recusada') }),
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { pede_resposta: s.pedeResposta },
  };
}
