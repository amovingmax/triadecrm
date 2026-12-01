/**
 * A Avaliadora devolve ao Corretor o que deu certo (Imova, 01/12/2026).
 *
 * Uma vez por dia, `app.ia_acertos_enfileirar` (migração 20261201200000) põe na fila
 * `aprender_acerto` cada cliente que o Funil esquentou depois de uma mensagem nossa. Aqui a
 * Avaliadora lê a conversa em volta pela porta do banco (`public.ia_acerto_entrada`), pergunta
 * ao modelo "a nossa mensagem ajudou?" (`licao-do-acerto@v1`) e devolve por
 * `public.ia_acerto_gravar`, que confere a mensagem nossa e a reação do cliente e só deixa
 * SUGERIDA a lição que a IA ainda não faz. Ninguém escreve no caderno daqui: quem guarda é a
 * gestão, com um clique na aba Caderno.
 *
 * Nada aqui fala com cliente nem mexe no atendimento. Se o orçamento acabar, o acerto fica na
 * fila e o relógio tenta de novo no dia seguinte (até três vezes); a resposta que não deu para
 * ler também. Se o modelo recusar ou falhar de vez, ou se a conversa tiver dado pessoal que a
 * conferência acusa mesmo sem os números longos, o acerto fica como erro. Só rede, 429 e 5xx
 * voltam para a fila agora, porque repetir resolve.
 *
 * O log não leva nome, texto da conversa nem a lição: só ids, a situação e o custo.
 */
import { z } from 'zod';

import {
  type EntradaDaLicaoDoAcerto,
  licaoDoAcertoV1,
  motivoParaNaoSugerirANota,
  reidratar,
} from '@komune/prompts';

import { ErroDaEsteira } from '../fila/esteira';
import { buscarContatoDaFicha } from './banco';
import { problemasDaChamada, semNumerosLongos } from './blindagem';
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

/** O que `app.ia_acertos_enfileirar` põe na fila (mais a `chave`, que a esteira usa). */
export const payloadDoAcerto = z.object({
  purpose: z.literal('aprender_acerto'),
  acerto_id: uuid,
  conversation_id: uuid.optional(),
  chave: z.string().min(1).max(200).optional(),
});

const textoOuNulo = z.string().nullable().optional();

/** O que `public.ia_acerto_entrada` devolve. */
const entradaDoBanco = z.object({
  existe: z.boolean(),
  situacao: textoOuNulo,
  conversation_id: uuid.nullable().optional(),
  organization_id: uuid.nullable().optional(),
  contact_id: uuid.nullable().optional(),
  nome: textoOuNulo,
  de: textoOuNulo,
  para: textoOuNulo,
  quando: textoOuNulo,
  motivos: z.array(z.string()).optional(),
  mensagens: z
    .array(
      z.object({
        id: uuid,
        de: z.enum(['cliente', 'ia', 'equipe', 'automatica']),
        nome: textoOuNulo,
        quando: z.string(),
        depois: z.boolean(),
        texto: z.string(),
      }),
    )
    .optional(),
  caderno: z.array(z.object({ id: z.number(), texto: z.string() })).optional(),
  abertas: z.array(z.object({ id: uuid, texto: z.string().nullable() })).optional(),
});

export interface ResultadoDoAcerto {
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

/** O que vai ao banco quando não houve avaliação de verdade (erro, sem conversa). */
async function gravarSemAvaliacao(
  contexto: ContextoDaIa,
  acertoId: string,
  ajudou: 'erro' | 'incerto',
  porque: string,
  aiRunId: number | null = null,
): Promise<Record<string, unknown>> {
  return rpc(contexto, 'ia_acerto_gravar', {
    p_acerto_id: acertoId,
    p_ajudou: ajudou,
    p_porque: porque,
    p_ai_run_id: aiRunId,
    p_prompt_version: `${licaoDoAcertoV1.id}@v${licaoDoAcertoV1.versao}`,
  });
}

export async function aprenderComOAcerto(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoAcerto> {
  const lido = payloadDoAcerto.safeParse(bruto);
  if (!lido.success) {
    const problemas = lido.error.issues
      .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('; ');
    throw new ErroDeterministico(`payload do acerto fora do contrato — ${problemas}`);
  }
  const payload = lido.data;
  if (contexto.empresa !== 'imova') return { feito: false, motivo: 'so_na_imova' };

  const bruta = entradaDoBanco.safeParse(
    await rpc(contexto, 'ia_acerto_entrada', { p_acerto_id: payload.acerto_id }),
  );
  if (!bruta.success) {
    throw new ErroDeterministico(
      `ia_acerto_entrada fora do contrato — ${bruta.error.issues[0]?.message ?? '?'}`,
    );
  }
  const e = bruta.data;
  if (!e.existe) return { feito: false, motivo: 'acerto_nao_existe' };
  // O mesmo acerto entregue de novo pela fila.
  if (e.situacao !== 'na_fila') return { feito: false, motivo: 'ja_avaliado' };

  const doBanco = (e.mensagens ?? [])
    .map((m) => ({ ...m, texto: corte(m.texto, 600) }))
    .filter((m): m is typeof m & { texto: string } => m.texto !== null)
    .slice(-18);
  if (doBanco.length === 0 || !doBanco.some((m) => m.de === 'ia' || m.de === 'equipe')) {
    await gravarSemAvaliacao(
      contexto,
      payload.acerto_id,
      'incerto',
      'Sem mensagem nossa na conversa lida.',
    );
    return { feito: false, motivo: 'sem_mensagem_nossa' };
  }
  const de = e.de === 'morno' ? 'morno' : 'frio';
  const para = e.para === 'quente' ? 'quente' : 'morno';
  const abertas = (e.abertas ?? []).filter(
    (l): l is { id: string; texto: string } => !!corte(l.texto, 300),
  );

  const leadId = leadIdCurto(e.organization_id ?? e.conversation_id ?? payload.acerto_id);
  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    e.organization_id ?? null,
    e.contact_id ?? null,
    null,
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
    conversationId: e.conversation_id ?? payload.conversation_id ?? null,
  };
  const entrada: EntradaDaLicaoDoAcerto = {
    leadId,
    esquentou: {
      de,
      para,
      quando: corte(e.quando, 20) ?? '?',
      motivos: (e.motivos ?? []).map((m) => m.slice(0, 80)).slice(0, 20),
    },
    mensagens: doBanco.map((m, i) => ({
      n: i + 1,
      de: m.de,
      nome: m.de === 'equipe' ? (corte(m.nome, 60) ?? 'Equipe') : null,
      quando: m.quando.slice(0, 20),
      depois: m.depois,
      texto: m.texto,
    })),
    caderno: (e.caderno ?? [])
      .slice(0, 200)
      .map((k) => ({ id: k.id, texto: k.texto.slice(0, 2100) })),
    licoesAbertas: abertas.slice(0, 50).map((l) => l.texto.slice(0, 300)),
  };

  // A conferência de dado pessoal antes de gastar: se ela acusar algo nas falas, sai todo
  // trecho sem letra com 10 algarismos ou mais e, se ainda acusar, com 4 ou mais (o telefone
  // repartido). Se ainda assim acusar, a avaliação fica como erro SEM chamar o modelo: a
  // chamada barrada abriria uma tarefa para a equipe, e aqui ninguém precisa agir.
  let segura = entrada;
  for (const minimo of [10, 4]) {
    if (problemasDaChamada(licaoDoAcertoV1, segura, contato).length === 0) break;
    segura = {
      ...segura,
      mensagens: segura.mensagens.map((m) => ({ ...m, texto: semNumerosLongos(m.texto, minimo) })),
    };
  }
  const acusa = problemasDaChamada(licaoDoAcertoV1, segura, contato);
  if (acusa.length > 0) {
    await gravarSemAvaliacao(contexto, payload.acerto_id, 'erro', 'dado_pessoal');
    contexto.logger.warn('a Avaliadora não leu um acerto: dado pessoal na conversa', {
      acerto_id: payload.acerto_id,
      tipos: [...new Set(acusa.map((p) => p.tipo))],
    });
    return { feito: false, motivo: 'dado_pessoal' };
  }

  let executada;
  try {
    executada = await executar(contexto, licaoDoAcertoV1, segura, contato, vinculos);
  } catch (erro) {
    // O acerto fica na fila: o relógio tenta de novo amanhã.
    if (erro instanceof OrcamentoEsgotadoError) return { feito: false, motivo: 'orcamento' };
    if (erro instanceof ChamadaBloqueadaError) {
      await gravarSemAvaliacao(
        contexto,
        payload.acerto_id,
        'erro',
        'dado_pessoal',
        erro.aiRunId ?? null,
      );
      return { feito: false, motivo: 'dado_pessoal', aiRunId: erro.aiRunId };
    }
    if (erro instanceof AlvoSuprimidoError) {
      await gravarSemAvaliacao(contexto, payload.acerto_id, 'erro', 'alvo_suprimido');
      return { feito: false, motivo: 'alvo_suprimido' };
    }
    // A resposta que não deu para ler: o acerto fica na fila, e o relógio tenta de novo no
    // dia seguinte (até três vezes no total).
    if (erro instanceof RespostaIlegivelError) return { feito: false, motivo: 'resposta_ilegivel' };
    if (
      erro instanceof RecusaDoModeloError ||
      (erro instanceof ErroDoModelo && !erro.transitorio)
    ) {
      await gravarSemAvaliacao(contexto, payload.acerto_id, 'erro', 'erro_do_modelo');
      return { feito: false, motivo: 'erro_do_modelo' };
    }
    // Rede, 429 e 5xx: volta para a fila com backoff.
    throw erro;
  }

  const s = executada.saida;
  // O número que o modelo deu vira a mensagem de verdade; o banco confere de novo.
  const dita = s.mensagemQueAjudou === null ? undefined : doBanco[s.mensagemQueAjudou - 1];
  const reacao = s.reacaoDoCliente === null ? undefined : doBanco[s.reacaoDoCliente - 1];
  const ditoId =
    dita !== undefined && (dita.de === 'ia' || dita.de === 'equipe') && !dita.depois
      ? dita.id
      : null;
  const reacaoId = reacao !== undefined && reacao.de === 'cliente' ? reacao.id : null;
  const igualA = s.igualA === null ? null : (abertas[s.igualA - 1]?.id ?? null);

  // A rede: a lição não tem número nenhum, marcador, código, contato, "corretor" nem
  // "equipe". O que ela segura não vai ao banco, que então anota "segurada".
  let licao = s.ajudou === 'sim' ? corte(s.licao, 300) : null;
  let segurou: string | null = null;
  if (licao !== null) {
    segurou = motivoParaNaoSugerirANota(licao, []);
    if (segurou !== null) licao = null;
  }

  const r = await rpc(contexto, 'ia_acerto_gravar', {
    p_acerto_id: payload.acerto_id,
    p_ajudou: s.ajudou,
    p_porque: corte(reidratar(s.porque, executada.mapa), 300),
    p_dito: s.ajudou === 'sim' ? ditoId : null,
    p_reacao: s.ajudou === 'sim' ? reacaoId : null,
    p_ja_faz: s.ajudou === 'sim' && s.jaFaz,
    p_contraria: s.ajudou === 'sim' && s.contraria,
    p_licao: licao,
    p_igual_a: s.ajudou === 'sim' ? igualA : null,
    p_ai_run_id: executada.aiRunId,
    p_prompt_version: executada.promptVersion,
  });
  const situacao = typeof r.situacao === 'string' ? r.situacao : null;
  // Só o que não identifica ninguém: nem nome, nem a conversa, nem a lição.
  contexto.logger.info('a Avaliadora olhou um acerto', {
    acerto_id: payload.acerto_id,
    ajudou: s.ajudou,
    situacao,
    segurada: segurou,
    motivo: r.ok === true ? null : String(r.motivo ?? 'recusada'),
    custo_usd: executada.custoUsd,
  });
  return {
    feito: r.ok === true,
    motivo: r.ok === true ? (situacao ?? 'avaliado') : String(r.motivo ?? 'recusada'),
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { situacao, segurada: segurou },
  };
}
