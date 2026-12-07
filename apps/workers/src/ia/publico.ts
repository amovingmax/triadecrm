/**
 * A Prospecção (Imova, 02/12/2026): o público de cada anúncio e quem da base combina.
 *
 * Segunda e quinta, depois da coleta de mercado, `app.publico_rodar` (migração 20261202100000)
 * põe na fila `montar_publico` cada anúncio no ar ou em rascunho cujo público falta ou cuja
 * entrada mudou. Aqui a IA lê o anúncio pela porta do banco (`public.publico_entrada`), escreve
 * o público (`publico-do-anuncio@v1`) e diz quem da base combina; o worker grava por
 * `public.publico_gravar`. A equipe vê na ficha do anúncio; ninguém é chamado sozinho.
 *
 * Os clientes da base vão ao modelo como `c1`, `c2`...: o id da conversa nunca sai daqui. O
 * texto da IA passa pela rede (`motivoParaNaoMostrar`): o "quem compra" segurado deixa o público
 * anterior (vira erro); os outros textos segurados saem; o "porque" de quem combina é conferido
 * com os números do anúncio e do resumo daquela pessoa, e o segurado tira a pessoa da lista.
 *
 * Se o orçamento acabar ou a resposta não der para ler, o anúncio fica na fila e o relógio
 * tenta de novo na rodada seguinte (até três vezes). O log leva só ids, contagens e o custo.
 */
import { z } from 'zod';

import {
  type EntradaDoPublico,
  motivoParaNaoMostrar,
  numerosDoPublico,
  publicoDoAnuncioV2,
} from '@komune/prompts';

import { ErroDaEsteira } from '../fila/esteira';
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

/** O que `app.publico_rodar` põe na fila (mais a `chave`, que a esteira usa). */
export const payloadDoPublico = z.object({
  purpose: z.literal('montar_publico'),
  anuncio_id: uuid,
  chave: z.string().min(1).max(200).optional(),
});

const textoOuNulo = z.string().nullable().optional();
const numeroOuNulo = z.number().nullable().optional();

/** O que `public.publico_entrada` devolve. */
const entradaDoBanco = z.object({
  existe: z.boolean(),
  situacao: textoOuNulo,
  chave: textoOuNulo,
  anuncio: z
    .object({
      codigo: textoOuNulo,
      situacao: textoOuNulo,
      tipo: textoOuNulo,
      negocio: textoOuNulo,
      preco_venda: numeroOuNulo,
      preco_aluguel: numeroOuNulo,
      condominio: numeroOuNulo,
      area_util: numeroOuNulo,
      area_total: numeroOuNulo,
      quartos: numeroOuNulo,
      suites: numeroOuNulo,
      vagas: numeroOuNulo,
      largura: numeroOuNulo,
      comprimento: numeroOuNulo,
      bairro: textoOuNulo,
      cidade: textoOuNulo,
      caracteristicas: z.array(z.string()).nullable().optional(),
      titulo: textoOuNulo,
      descricao: textoOuNulo,
    })
    .optional(),
  mercado: z
    .object({
      regiao: textoOuNulo,
      n: numeroOuNulo,
      mediana_m2: numeroOuNulo,
      q1: numeroOuNulo,
      q3: numeroOuNulo,
      mediana_preco: numeroOuNulo,
    })
    .nullable()
    .optional(),
  procura: z
    .object({
      conversas: numeroOuNulo,
      leads: numeroOuNulo,
      compra: numeroOuNulo,
      aluguel: numeroOuNulo,
      mcmv: numeroOuNulo,
      perguntas: z.array(z.string()).nullable().optional(),
      perfis: z.array(z.string()).nullable().optional(),
    })
    .optional(),
  base: z
    .array(z.object({ conversation_id: uuid, resumo: z.string().nullable().optional() }))
    .nullable()
    .optional(),
});

export interface ResultadoDoPublico {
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

const naoNegativo = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

const positivo = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

const contagem = (v: number | null | undefined): number =>
  Math.max(0, Math.round(naoNegativo(v) ?? 0));

/** "sala_comercial" → "sala comercial". */
export function rotuloDoTipo(tipo: string | null | undefined): string {
  return (corte(tipo, 40) ?? 'imóvel').replace(/_/g, ' ');
}

export interface EntradaMontada {
  readonly entrada: EntradaDoPublico;
  /** `c1` → o id da conversa. */
  readonly ids: ReadonlyMap<string, string>;
}

/** A entrada do banco virando a do modelo, com os clientes da base como `c1`, `c2`... */
export function montarEntrada(
  anuncioId: string,
  e: z.infer<typeof entradaDoBanco>,
): EntradaMontada | null {
  const a = e.anuncio;
  if (!a) return null;
  const situacao = a.situacao === 'no_ar' || a.situacao === 'rascunho' ? a.situacao : null;
  const negocio =
    a.negocio === 'venda' || a.negocio === 'aluguel' || a.negocio === 'venda_aluguel'
      ? a.negocio
      : null;
  if (situacao === null || negocio === null) return null;
  const m = e.mercado;
  const n = positivo(m?.n);
  const ids = new Map<string, string>();
  const base = (e.base ?? [])
    .map((b) => ({ conversa: b.conversation_id, resumo: corte(b.resumo, 400) }))
    .filter((b): b is { conversa: string; resumo: string } => b.resumo !== null)
    .slice(0, 40)
    .map((b, i) => {
      const id = `c${i + 1}`;
      ids.set(id, b.conversa);
      return { id, resumo: b.resumo };
    });
  return {
    ids,
    entrada: {
      // Nunca um pedaço do uuid: oito algarismos seguidos parecem telefone para a conferência.
      leadId: leadIdCurto(anuncioId),
      anuncio: {
        codigo: corte(a.codigo, 60) ?? '(sem código)',
        situacao,
        tipo: rotuloDoTipo(a.tipo),
        negocio,
        precoVenda: positivo(a.preco_venda),
        precoAluguel: positivo(a.preco_aluguel),
        condominio: positivo(a.condominio),
        areaUtil: positivo(a.area_util),
        areaTotal: positivo(a.area_total),
        quartos: naoNegativo(a.quartos),
        suites: naoNegativo(a.suites),
        vagas: naoNegativo(a.vagas),
        largura: positivo(a.largura),
        comprimento: positivo(a.comprimento),
        bairro: corte(a.bairro, 120),
        cidade: corte(a.cidade, 120),
        caracteristicas: (a.caracteristicas ?? [])
          .map((c) => corte(c, 60))
          .filter((c): c is string => c !== null)
          .slice(0, 30),
      },
      titulo: corte(a.titulo, 200),
      descricao: corte(a.descricao, 1500),
      mercado:
        m && n !== null
          ? {
              regiao: corte(m.regiao, 120) ?? '(região)',
              n: Math.round(n),
              medianaM2: Math.round(naoNegativo(m.mediana_m2) ?? 0),
              q1: Math.round(naoNegativo(m.q1) ?? 0),
              q3: Math.round(naoNegativo(m.q3) ?? 0),
              medianaPreco: Math.round(naoNegativo(m.mediana_preco) ?? 0),
            }
          : null,
      procura: {
        conversas: contagem(e.procura?.conversas),
        leads: contagem(e.procura?.leads),
        compra: contagem(e.procura?.compra),
        aluguel: contagem(e.procura?.aluguel),
        mcmv: contagem(e.procura?.mcmv),
      },
      perguntas: (e.procura?.perguntas ?? [])
        .map((p) => corte(p, 150))
        .filter((p): p is string => p !== null)
        .slice(0, 10),
      perfis: (e.procura?.perfis ?? [])
        .map((p) => corte(p, 400))
        .filter((p): p is string => p !== null)
        .slice(0, 10),
      base,
    },
  };
}

/** Troca nos textos de fora (título, descrição, perguntas, perfis e resumos da base). */
function nosTextos(e: EntradaDoPublico, troca: (t: string) => string): EntradaDoPublico {
  return {
    ...e,
    titulo: e.titulo === null ? null : troca(e.titulo),
    descricao: e.descricao === null ? null : troca(e.descricao),
    perguntas: e.perguntas.map(troca),
    perfis: e.perfis.map(troca),
    base: e.base.map((b) => ({ ...b, resumo: troca(b.resumo) })),
  };
}

/**
 * A conferência de dado pessoal antes de gastar: os textos de fora perdem os números longos (10
 * e depois 4 algarismos) se ela acusar algo ("R$ 1.700.000, 450" parece telefone). Devolve a
 * entrada segura, ou null se ainda acusar. O ensaio usa a mesma, para testar o caminho real.
 */
export function entradaSegura(entrada: EntradaDoPublico): EntradaDoPublico | null {
  const contato = { leadId: entrada.leadId, nome: null, empresa: null };
  let segura = entrada;
  for (const minimo of [10, 4]) {
    if (problemasDaChamada(publicoDoAnuncioV2, segura, contato).length === 0) return segura;
    segura = nosTextos(segura, (t) => semNumerosLongos(t, minimo));
  }
  return problemasDaChamada(publicoDoAnuncioV2, segura, contato).length === 0 ? segura : null;
}

export interface PublicoConferido {
  readonly quemCompra: string | null;
  readonly porQue: string | null;
  readonly perguntas: string | null;
  readonly ondeAchar: string | null;
  readonly combina: readonly { conversationId: string; porque: string }[];
  readonly seguradas: readonly string[];
}

/** A rede do texto que vai à equipe, campo a campo, e quem combina com o id de verdade. */
export function conferirSaida(
  entrada: EntradaDoPublico,
  ids: ReadonlyMap<string, string>,
  s: {
    quemCompra: string;
    porQue: string;
    perguntas: string;
    ondeAchar: string;
    combina: readonly { id: string; porque: string }[];
  },
): PublicoConferido {
  const conhecidos = numerosDoPublico(entrada);
  const seguradas: string[] = [];
  const conferir = (campo: string, texto: string, maximo: number): string | null => {
    const t = corte(texto, maximo);
    if (t === null) return null;
    const motivo = motivoParaNaoMostrar(t, conhecidos);
    if (motivo !== null) {
      seguradas.push(`${campo}:${motivo}`);
      return null;
    }
    return t;
  };
  const vistos = new Set<string>();
  const combina: { conversationId: string; porque: string }[] = [];
  for (const c of s.combina) {
    const conversa = ids.get(c.id);
    if (!conversa || vistos.has(conversa)) {
      seguradas.push(`combina:${conversa ? 'repetido' : 'id_desconhecido'}`);
      continue;
    }
    // O porquê de uma pessoa só pode usar os números do anúncio e do resumo dela.
    const daPessoa = numerosDoPublico({
      ...entrada,
      perguntas: [],
      perfis: [],
      base: entrada.base.filter((b) => b.id === c.id),
    });
    const porque = corte(c.porque, 200);
    const motivo = porque === null ? 'vazio' : motivoParaNaoMostrar(porque, daPessoa);
    if (porque === null || motivo !== null) {
      seguradas.push(`combina:${motivo ?? 'vazio'}`);
      continue;
    }
    vistos.add(conversa);
    combina.push({ conversationId: conversa, porque });
  }
  return {
    quemCompra: conferir('quemCompra', s.quemCompra, 300),
    porQue: conferir('porQue', s.porQue, 300),
    perguntas: conferir('perguntas', s.perguntas, 250),
    ondeAchar: conferir('ondeAchar', s.ondeAchar, 300),
    combina: combina.slice(0, 5),
    seguradas,
  };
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

async function gravarErro(
  contexto: ContextoDaIa,
  anuncioId: string,
  chave: string | null,
  motivo: string,
  aiRunId: number | null = null,
): Promise<void> {
  await rpc(contexto, 'publico_gravar', {
    p_anuncio: anuncioId,
    p_chave: chave,
    p_ai_run_id: aiRunId,
    p_prompt_version: `${publicoDoAnuncioV2.id}@v${publicoDoAnuncioV2.versao}`,
    p_erro: motivo,
  });
}

export async function montarPublico(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoPublico> {
  const lido = payloadDoPublico.safeParse(bruto);
  if (!lido.success) {
    const problemas = lido.error.issues
      .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('; ');
    throw new ErroDeterministico(`payload do público fora do contrato — ${problemas}`);
  }
  const payload = lido.data;
  if (contexto.empresa !== 'imova') return { feito: false, motivo: 'so_na_imova' };

  const bruta = entradaDoBanco.safeParse(
    await rpc(contexto, 'publico_entrada', { p_anuncio: payload.anuncio_id }),
  );
  if (!bruta.success) {
    throw new ErroDeterministico(
      `publico_entrada fora do contrato — ${bruta.error.issues[0]?.message ?? '?'}`,
    );
  }
  const e = bruta.data;
  if (!e.existe) return { feito: false, motivo: 'anuncio_nao_existe' };
  // O mesmo anúncio entregue de novo pela fila.
  if (e.situacao !== 'na_fila') return { feito: false, motivo: 'ja_feito' };
  const chave = corte(e.chave, 64);

  const montada = montarEntrada(payload.anuncio_id, e);
  if (montada === null) {
    await gravarErro(contexto, payload.anuncio_id, chave, 'fora_do_ar');
    return { feito: false, motivo: 'fora_do_ar' };
  }

  // A conferência de dado pessoal antes de gastar; se ainda acusar, fica como erro sem chamar.
  const contato = { leadId: montada.entrada.leadId, nome: null, empresa: null };
  const segura = entradaSegura(montada.entrada);
  if (segura === null) {
    await gravarErro(contexto, payload.anuncio_id, chave, 'dado_pessoal');
    return { feito: false, motivo: 'dado_pessoal' };
  }

  let executada;
  try {
    executada = await executar(contexto, publicoDoAnuncioV2, segura, contato, {});
  } catch (erro) {
    // Fica na fila: o relógio tenta de novo na rodada seguinte.
    if (erro instanceof OrcamentoEsgotadoError) return { feito: false, motivo: 'orcamento' };
    if (erro instanceof RespostaIlegivelError) return { feito: false, motivo: 'resposta_ilegivel' };
    if (erro instanceof ChamadaBloqueadaError) {
      await gravarErro(contexto, payload.anuncio_id, chave, 'dado_pessoal', erro.aiRunId ?? null);
      return { feito: false, motivo: 'dado_pessoal', aiRunId: erro.aiRunId };
    }
    if (erro instanceof AlvoSuprimidoError) {
      await gravarErro(contexto, payload.anuncio_id, chave, 'alvo_suprimido');
      return { feito: false, motivo: 'alvo_suprimido' };
    }
    if (
      erro instanceof RecusaDoModeloError ||
      (erro instanceof ErroDoModelo && !erro.transitorio)
    ) {
      await gravarErro(contexto, payload.anuncio_id, chave, 'erro_do_modelo');
      return { feito: false, motivo: 'erro_do_modelo' };
    }
    // Rede, 429 e 5xx: volta para a fila com backoff.
    throw erro;
  }

  const s = executada.saida;
  const c = conferirSaida(segura, montada.ids, s);
  if (c.quemCompra === null) {
    // Sem o "quem compra", o público anterior fica (ou nenhum).
    await gravarErro(contexto, payload.anuncio_id, chave, 'texto_segurado', executada.aiRunId);
    contexto.logger.warn('a Prospecção teve o "quem compra" segurado pela rede', {
      anuncio_id: payload.anuncio_id,
      seguradas: c.seguradas,
      custo_usd: executada.custoUsd,
    });
    return {
      feito: false,
      motivo: 'texto_segurado',
      aiRunId: executada.aiRunId,
      custoUsd: executada.custoUsd,
      detalhes: { seguradas: c.seguradas },
    };
  }

  const r = await rpc(contexto, 'publico_gravar', {
    p_anuncio: payload.anuncio_id,
    p_chave: chave,
    p_quem_compra: c.quemCompra,
    p_finalidades: s.finalidades,
    p_pagamentos: s.pagamentos,
    p_por_que: c.porQue,
    p_perguntas: c.perguntas,
    p_onde_achar: c.ondeAchar,
    p_combina: c.combina.map((x) => ({ conversation_id: x.conversationId, porque: x.porque })),
    p_ai_run_id: executada.aiRunId,
    p_prompt_version: executada.promptVersion,
  });
  const combina = typeof r.combina === 'number' ? r.combina : 0;
  contexto.logger.info('a Prospecção escreveu o público de um anúncio', {
    anuncio_id: payload.anuncio_id,
    base: segura.base.length,
    combina_sugeridos: s.combina.length,
    combina_gravados: combina,
    seguradas: c.seguradas,
    motivo: r.ok === true ? null : String(r.motivo ?? 'recusada'),
    custo_usd: executada.custoUsd,
  });
  return {
    feito: r.ok === true,
    motivo: r.ok === true ? 'pronto' : String(r.motivo ?? 'recusada'),
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { combina, seguradas: c.seguradas },
  };
}
