/**
 * A Prospecção, Etapa 2 (Imova, 02/12/2026): o roteiro da ligação da equipe para construtoras e
 * incorporadoras, um por terreno de R$ 1 milhão ou mais.
 *
 * `app.compradoras_rodar` (migração 20261202140000) põe na fila `montar_roteiro` cada terreno
 * grande cujo roteiro falta ou cuja entrada mudou. Aqui a IA lê o terreno, o mercado e o público
 * (`public.roteiro_entrada`), escreve o roteiro (`roteiro-do-terreno@v1`) e o worker grava por
 * `public.roteiro_gravar`. O texto passa pela rede (`motivoParaNaoMostrar`): a apresentação
 * segurada deixa o roteiro anterior (vira erro); os outros campos segurados saem.
 */
import { z } from 'zod';

import {
  type EntradaDoRoteiro,
  motivoParaNaoMostrar,
  numerosDoRoteiro,
  roteiroDoTerrenoV2,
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

export const payloadDoRoteiro = z.object({
  purpose: z.literal('montar_roteiro'),
  anuncio_id: z.string().uuid(),
  chave: z.string().min(1).max(200).optional(),
});

const textoOuNulo = z.string().nullable().optional();
const numeroOuNulo = z.number().nullable().optional();

const entradaDoBanco = z.object({
  existe: z.boolean(),
  situacao: textoOuNulo,
  chave: textoOuNulo,
  anuncio: z
    .object({
      codigo: textoOuNulo,
      situacao: textoOuNulo,
      preco_venda: numeroOuNulo,
      area_total: numeroOuNulo,
      largura: numeroOuNulo,
      comprimento: numeroOuNulo,
      bairro: textoOuNulo,
      cidade: textoOuNulo,
      caracteristicas: z.array(z.string()).nullable().optional(),
      titulo: textoOuNulo,
      descricao: textoOuNulo,
    })
    .optional(),
  publico: z
    .object({ quem_compra: textoOuNulo, por_que: textoOuNulo, perguntas: textoOuNulo })
    .nullable()
    .optional(),
  mercado: z
    .object({
      regiao: textoOuNulo,
      n: numeroOuNulo,
      mediana_m2: numeroOuNulo,
      mediana_preco: numeroOuNulo,
    })
    .nullable()
    .optional(),
});

const corte = (texto: string | null | undefined, maximo: number): string | null => {
  const limpo = (texto ?? '').replace(/[ \t]+/g, ' ').trim();
  return limpo === '' ? null : limpo.slice(0, maximo);
};
const positivo = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

/** A entrada do banco virando a do modelo; null quando falta o essencial. */
export function montarEntradaDoRoteiro(
  anuncioId: string,
  e: z.infer<typeof entradaDoBanco>,
): EntradaDoRoteiro | null {
  const a = e.anuncio;
  const preco = positivo(a?.preco_venda);
  const situacao = a?.situacao === 'no_ar' || a?.situacao === 'rascunho' ? a.situacao : null;
  if (!a || preco === null || situacao === null) return null;
  const m = e.mercado;
  const n = positivo(m?.n);
  const quem = corte(e.publico?.quem_compra, 300);
  return {
    leadId: leadIdCurto(anuncioId),
    anuncio: {
      codigo: corte(a.codigo, 60) ?? '(sem código)',
      situacao,
      precoVenda: preco,
      areaTotal: positivo(a.area_total),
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
    publico:
      quem === null
        ? null
        : {
            quemCompra: quem,
            porQue: corte(e.publico?.por_que, 300),
            perguntas: corte(e.publico?.perguntas, 250),
          },
    mercado:
      m && n !== null
        ? {
            regiao: corte(m.regiao, 120) ?? '(região)',
            n: Math.round(n),
            medianaM2: Math.round(positivo(m.mediana_m2) ?? 0),
            medianaPreco: Math.round(positivo(m.mediana_preco) ?? 0),
          }
        : null,
  };
}

/** A mesma limpeza de dado pessoal antes de gastar (título, descrição e público). */
export function entradaSeguraDoRoteiro(entrada: EntradaDoRoteiro): EntradaDoRoteiro | null {
  const contato = { leadId: entrada.leadId, nome: null, empresa: null };
  let segura = entrada;
  for (const minimo of [10, 4]) {
    if (problemasDaChamada(roteiroDoTerrenoV2, segura, contato).length === 0) return segura;
    const troca = (t: string) => semNumerosLongos(t, minimo);
    segura = {
      ...segura,
      titulo: segura.titulo === null ? null : troca(segura.titulo),
      descricao: segura.descricao === null ? null : troca(segura.descricao),
      publico:
        segura.publico === null
          ? null
          : {
              quemCompra: troca(segura.publico.quemCompra),
              porQue: segura.publico.porQue === null ? null : troca(segura.publico.porQue),
              perguntas: segura.publico.perguntas === null ? null : troca(segura.publico.perguntas),
            },
    };
  }
  return problemasDaChamada(roteiroDoTerrenoV2, segura, contato).length === 0 ? segura : null;
}

/** A rede do roteiro, campo a campo. */
export function conferirRoteiro(
  entrada: EntradaDoRoteiro,
  s: { apresentacao: string; oQueContar: string; perguntas: string; seDisserNao: string },
) {
  const conhecidos = numerosDoRoteiro(entrada);
  const seguradas: string[] = [];
  const conferir = (campo: string, texto: string, maximo: number): string | null => {
    const t = corte(texto, maximo);
    if (t === null) return null;
    // Linha a linha: a rede recusa trecho de mais de 300 letras, e a lista tem várias.
    const motivo =
      t
        .split('\n')
        .map((l) => l.replace(/^[-•\s]+/, '').trim())
        .filter((l) => l.length >= 10)
        .map((l) => motivoParaNaoMostrar(l, conhecidos))
        .find((m) => m !== null) ?? null;
    if (motivo !== null) {
      seguradas.push(`${campo}:${motivo}`);
      return null;
    }
    return t;
  };
  return {
    apresentacao: conferir('apresentacao', s.apresentacao, 300),
    oQueContar: conferir('oQueContar', s.oQueContar, 500),
    perguntas: conferir('perguntas', s.perguntas, 300),
    seDisserNao: conferir('seDisserNao', s.seDisserNao, 250),
    seguradas,
  };
}

async function rpc(
  contexto: ContextoDaIa,
  funcao: string,
  argumentos: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await contexto.cliente.rpc(funcao, argumentos);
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
  await rpc(contexto, 'roteiro_gravar', {
    p_anuncio: anuncioId,
    p_chave: chave,
    p_ai_run_id: aiRunId,
    p_prompt_version: `${roteiroDoTerrenoV2.id}@v${roteiroDoTerrenoV2.versao}`,
    p_erro: motivo,
  });
}

export async function montarRoteiro(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<{
  feito: boolean;
  motivo?: string;
  aiRunId?: number;
  custoUsd?: number;
  detalhes?: Record<string, unknown>;
}> {
  const lido = payloadDoRoteiro.safeParse(bruto);
  if (!lido.success) {
    throw new ErroDeterministico(
      `payload do roteiro fora do contrato — ${lido.error.issues[0]?.message ?? '?'}`,
    );
  }
  const payload = lido.data;
  if (contexto.empresa !== 'imova') return { feito: false, motivo: 'so_na_imova' };
  const bruta = entradaDoBanco.safeParse(
    await rpc(contexto, 'roteiro_entrada', { p_anuncio: payload.anuncio_id }),
  );
  if (!bruta.success) {
    throw new ErroDeterministico(
      `roteiro_entrada fora do contrato — ${bruta.error.issues[0]?.message ?? '?'}`,
    );
  }
  const e = bruta.data;
  if (!e.existe) return { feito: false, motivo: 'terreno_nao_serve' };
  if (e.situacao !== 'na_fila') return { feito: false, motivo: 'ja_feito' };
  const chave = corte(e.chave, 64);
  const montada = montarEntradaDoRoteiro(payload.anuncio_id, e);
  if (montada === null) {
    await gravarErro(contexto, payload.anuncio_id, chave, 'sem_dados');
    return { feito: false, motivo: 'sem_dados' };
  }
  const segura = entradaSeguraDoRoteiro(montada);
  if (segura === null) {
    await gravarErro(contexto, payload.anuncio_id, chave, 'dado_pessoal');
    return { feito: false, motivo: 'dado_pessoal' };
  }
  const contato = { leadId: segura.leadId, nome: null, empresa: null };
  let executada;
  try {
    executada = await executar(contexto, roteiroDoTerrenoV2, segura, contato, {});
  } catch (erro) {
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
    throw erro;
  }
  const c = conferirRoteiro(segura, executada.saida);
  if (c.apresentacao === null) {
    await gravarErro(contexto, payload.anuncio_id, chave, 'texto_segurado', executada.aiRunId);
    return {
      feito: false,
      motivo: 'texto_segurado',
      aiRunId: executada.aiRunId,
      custoUsd: executada.custoUsd,
      detalhes: { seguradas: c.seguradas },
    };
  }
  const r = await rpc(contexto, 'roteiro_gravar', {
    p_anuncio: payload.anuncio_id,
    p_chave: chave,
    p_apresentacao: c.apresentacao,
    p_o_que_contar: c.oQueContar,
    p_perguntas: c.perguntas,
    p_se_disser_nao: c.seDisserNao,
    p_ai_run_id: executada.aiRunId,
    p_prompt_version: executada.promptVersion,
  });
  contexto.logger.info('a Prospecção escreveu o roteiro de um terreno', {
    anuncio_id: payload.anuncio_id,
    seguradas: c.seguradas,
    custo_usd: executada.custoUsd,
  });
  return {
    feito: r.ok === true,
    motivo: r.ok === true ? 'pronto' : String(r.motivo ?? 'recusada'),
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { seguradas: c.seguradas },
  };
}
