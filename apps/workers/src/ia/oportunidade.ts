/**
 * O agente Oportunidades (Imova, 01/12/2026): um terreno do mercado que pede bem menos que os
 * parecidos vale a equipe procurar o dono?
 *
 * Segunda e quinta, depois da coleta de mercado, `app.oportunidades_rodar` (migração
 * 20261201230000) põe na fila `avaliar_oportunidade` cada terreno à venda que pede por m² de
 * 25% a 60% menos que os parecidos. Aqui a IA lê o anúncio pela porta do banco
 * (`public.oportunidade_entrada`), diz se vale olhar ou se é erro / não comparável
 * (`oportunidade-de-captacao@v1`) e devolve por `public.oportunidade_gravar`. O que vale vai
 * para Anúncios → Oportunidades; quem decide é a equipe. Ninguém fala com dono nem com
 * imobiliária daqui.
 *
 * Se o orçamento acabar ou a resposta não der para ler, a oportunidade fica na fila e o
 * relógio tenta de novo na rodada seguinte (até três vezes). Se o modelo recusar ou falhar de
 * vez, ou se o anúncio tiver dado pessoal que a conferência acusa mesmo sem os números
 * longos, fica como erro. Só rede, 429 e 5xx voltam para a fila agora.
 *
 * O texto da IA passa pela rede (`motivoParaNaoMostrar`): o "porquê" que ela segura vira a
 * conta, escrita aqui; o "conferir" que ela segura sai. O log leva só ids, a situação e o
 * custo.
 */
import { z } from 'zod';

import {
  type EntradaDaOportunidade,
  motivoParaNaoMostrar,
  numeroBR,
  numerosDaOportunidade,
  oportunidadeDeCaptacaoV2,
  quantoMenos,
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

/** O que `app.oportunidades_rodar` põe na fila (mais a `chave`, que a esteira usa). */
export const payloadDaOportunidade = z.object({
  purpose: z.literal('avaliar_oportunidade'),
  oportunidade_id: uuid,
  chave: z.string().min(1).max(200).optional(),
});

const textoOuNulo = z.string().nullable().optional();
const numeroOuNulo = z.number().nullable().optional();

/** O que `public.oportunidade_entrada` devolve. */
const entradaDoBanco = z.object({
  existe: z.boolean(),
  situacao: textoOuNulo,
  anuncio: z
    .object({
      fonte: textoOuNulo,
      tipo: textoOuNulo,
      sub: textoOuNulo,
      subtipo: textoOuNulo,
      titulo: textoOuNulo,
      area_util: numeroOuNulo,
      area_total: numeroOuNulo,
      area_ref: numeroOuNulo,
      preco: numeroOuNulo,
      m2: numeroOuNulo,
      bairro: textoOuNulo,
      cidade: textoOuNulo,
      localidade: textoOuNulo,
      logradouro: textoOuNulo,
      atributos: z.record(z.string(), z.unknown()).nullable().optional(),
      conferido: z.boolean().optional(),
      visto_desde: textoOuNulo,
    })
    .optional(),
  regiao: z.object({ nome: textoOuNulo, cidade: textoOuNulo }).nullable().optional(),
  parecidos: z
    .object({
      n: numeroOuNulo,
      mediana: numeroOuNulo,
      q1: numeroOuNulo,
      q3: numeroOuNulo,
      exemplos: z
        .array(
          z.object({ area: numeroOuNulo, preco: numeroOuNulo, m2: numeroOuNulo }).passthrough(),
        )
        .optional(),
    })
    .optional(),
});

export interface ResultadoDaOportunidade {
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

const positivo = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

/** "frente_mar" → "frente mar": só os atributos que a fonte marcou como verdadeiros. */
export function atributosLigados(atributos: Record<string, unknown> | null | undefined): string[] {
  if (!atributos) return [];
  return Object.entries(atributos)
    .filter(([, v]) => v === true)
    .map(([k]) => k.replace(/_/g, ' ').slice(0, 40))
    .slice(0, 30);
}

/** O "porquê" que vai ao cartão quando a rede segura o da IA: a conta, com os números do banco. */
export function porqueDaConta(m2: number, mediana: number, n: number): string {
  return `Pede R$ ${numeroBR(m2)} por m², ${quantoMenos(m2, mediana)}% menos que a mediana dos ${n} parecidos (R$ ${numeroBR(mediana)} por m²).`;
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
  id: string,
  motivo: string,
  aiRunId: number | null = null,
): Promise<void> {
  await rpc(contexto, 'oportunidade_gravar', {
    p_id: id,
    p_vale: null,
    p_ai_run_id: aiRunId,
    p_prompt_version: `${oportunidadeDeCaptacaoV2.id}@v${oportunidadeDeCaptacaoV2.versao}`,
    p_erro: motivo,
  });
}

export async function avaliarOportunidade(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDaOportunidade> {
  const lido = payloadDaOportunidade.safeParse(bruto);
  if (!lido.success) {
    const problemas = lido.error.issues
      .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('; ');
    throw new ErroDeterministico(`payload da oportunidade fora do contrato — ${problemas}`);
  }
  const payload = lido.data;
  if (contexto.empresa !== 'imova') return { feito: false, motivo: 'so_na_imova' };

  const bruta = entradaDoBanco.safeParse(
    await rpc(contexto, 'oportunidade_entrada', { p_id: payload.oportunidade_id }),
  );
  if (!bruta.success) {
    throw new ErroDeterministico(
      `oportunidade_entrada fora do contrato — ${bruta.error.issues[0]?.message ?? '?'}`,
    );
  }
  const e = bruta.data;
  if (!e.existe) return { feito: false, motivo: 'oportunidade_nao_existe' };
  // A mesma oportunidade entregue de novo pela fila.
  if (e.situacao !== 'na_fila') return { feito: false, motivo: 'ja_avaliada' };

  const a = e.anuncio;
  const p = e.parecidos;
  const areaRef = positivo(a?.area_ref);
  const preco = positivo(a?.preco);
  const m2 = positivo(a?.m2);
  const n = positivo(p?.n);
  const mediana = positivo(p?.mediana);
  if (
    !a ||
    !p ||
    areaRef === null ||
    preco === null ||
    m2 === null ||
    n === null ||
    mediana === null
  ) {
    await gravarErro(contexto, payload.oportunidade_id, 'sem_dados');
    return { feito: false, motivo: 'sem_dados' };
  }

  const lugar =
    [a.bairro, a.localidade, a.cidade, a.logradouro]
      .map((x) => corte(x, 120))
      .filter((x): x is string => x !== null)
      .join(' · ') || '(sem lugar)';
  const entrada: EntradaDaOportunidade = {
    // Nunca um pedaço do uuid: oito algarismos seguidos parecem telefone para a conferência.
    leadId: leadIdCurto(payload.oportunidade_id),
    titulo: corte(a.titulo, 300),
    lugar: lugar.slice(0, 400),
    anuncio: {
      fonte: corte(a.fonte, 120),
      sub: corte(a.sub, 40) ?? 'terreno',
      subtipo: corte(a.subtipo, 80),
      areaUtil: positivo(a.area_util),
      areaTotal: positivo(a.area_total),
      areaRef,
      preco,
      m2,
      atributos: atributosLigados(a.atributos),
      conferido: a.conferido === true,
      noArDesde: corte(a.visto_desde, 10),
    },
    regiao: {
      nome: corte(e.regiao?.nome, 120) ?? '(sem nome)',
      cidade: corte(e.regiao?.cidade, 120) ?? '?',
    },
    parecidos: {
      n: Math.round(n),
      mediana: Math.round(mediana),
      q1: Math.round(positivo(p.q1) ?? 0),
      q3: Math.round(positivo(p.q3) ?? 0),
      exemplos: (p.exemplos ?? [])
        .map((x) => ({ area: positivo(x.area), preco: positivo(x.preco), m2: positivo(x.m2) }))
        .filter(
          (x): x is { area: number; preco: number; m2: number } =>
            x.area !== null && x.preco !== null && x.m2 !== null,
        )
        .slice(0, 5),
    },
  };

  // A conferência de dado pessoal antes de gastar: o título e o lugar vêm da fonte. Se ela
  // acusar algo, saem os números longos (10 e depois 4 algarismos); se ainda acusar, fica como
  // erro sem chamar o modelo (a chamada barrada abriria uma tarefa para a equipe).
  const contato = { leadId: entrada.leadId, nome: null, empresa: null };
  let segura = entrada;
  for (const minimo of [10, 4]) {
    if (problemasDaChamada(oportunidadeDeCaptacaoV2, segura, contato).length === 0) break;
    segura = {
      ...segura,
      titulo: segura.titulo === null ? null : semNumerosLongos(segura.titulo, minimo),
      lugar: semNumerosLongos(segura.lugar, minimo),
    };
  }
  if (problemasDaChamada(oportunidadeDeCaptacaoV2, segura, contato).length > 0) {
    await gravarErro(contexto, payload.oportunidade_id, 'dado_pessoal');
    return { feito: false, motivo: 'dado_pessoal' };
  }

  let executada;
  try {
    executada = await executar(contexto, oportunidadeDeCaptacaoV2, segura, contato, {});
  } catch (erro) {
    // Fica na fila: o relógio tenta de novo na rodada seguinte.
    if (erro instanceof OrcamentoEsgotadoError) return { feito: false, motivo: 'orcamento' };
    if (erro instanceof RespostaIlegivelError) return { feito: false, motivo: 'resposta_ilegivel' };
    if (erro instanceof ChamadaBloqueadaError) {
      await gravarErro(contexto, payload.oportunidade_id, 'dado_pessoal', erro.aiRunId ?? null);
      return { feito: false, motivo: 'dado_pessoal', aiRunId: erro.aiRunId };
    }
    if (erro instanceof AlvoSuprimidoError) {
      await gravarErro(contexto, payload.oportunidade_id, 'alvo_suprimido');
      return { feito: false, motivo: 'alvo_suprimido' };
    }
    if (
      erro instanceof RecusaDoModeloError ||
      (erro instanceof ErroDoModelo && !erro.transitorio)
    ) {
      await gravarErro(contexto, payload.oportunidade_id, 'erro_do_modelo');
      return { feito: false, motivo: 'erro_do_modelo' };
    }
    // Rede, 429 e 5xx: volta para a fila com backoff.
    throw erro;
  }

  const s = executada.saida;
  const numerosConhecidos = numerosDaOportunidade(segura);
  let porque = corte(s.porque, 300);
  let conferir = s.vale ? corte(s.conferir, 300) : null;
  const seguradas: string[] = [];
  if (porque !== null && motivoParaNaoMostrar(porque, numerosConhecidos) !== null) {
    seguradas.push(`porque:${motivoParaNaoMostrar(porque, numerosConhecidos)}`);
    porque = null;
  }
  if (conferir !== null && motivoParaNaoMostrar(conferir, numerosConhecidos) !== null) {
    seguradas.push(`conferir:${motivoParaNaoMostrar(conferir, numerosConhecidos)}`);
    conferir = null;
  }
  // O cartão que vale sempre tem um porquê: sem o da IA, a conta.
  if (s.vale && porque === null) porque = porqueDaConta(m2, mediana, Math.round(n));

  const r = await rpc(contexto, 'oportunidade_gravar', {
    p_id: payload.oportunidade_id,
    p_vale: s.vale,
    p_descarte: s.vale ? null : (s.descarte ?? 'outro'),
    p_porque: porque,
    p_conferir: conferir,
    p_ai_run_id: executada.aiRunId,
    p_prompt_version: executada.promptVersion,
  });
  const situacao = typeof r.situacao === 'string' ? r.situacao : null;
  contexto.logger.info('o agente Oportunidades olhou um terreno', {
    oportunidade_id: payload.oportunidade_id,
    vale: s.vale,
    descarte: s.vale ? null : s.descarte,
    situacao,
    seguradas,
    motivo: r.ok === true ? null : String(r.motivo ?? 'recusada'),
    custo_usd: executada.custoUsd,
  });
  return {
    feito: r.ok === true,
    motivo: r.ok === true ? (situacao ?? 'avaliada') : String(r.motivo ?? 'recusada'),
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { situacao, seguradas },
  };
}
