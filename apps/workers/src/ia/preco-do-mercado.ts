/**
 * A ferramenta `conferir_preco_do_mercado` da IA que atende da Imova (`atendente-imova@v18`,
 * 18/12/2026).
 *
 * Pedido do dono: o lead diz "outros terrenos na região custam uns R$ 940 o metro"; a IA
 * confere se o dado é real com o que o Cientista pesquisou e, se não for, responde com a
 * vantagem do terreno. A conta (o veredito) mora em `@komune/prompts`
 * (`conferirPrecoDito`); aqui só a leitura, que não escreve nada:
 *
 * 1. `mercado_argumentos`: a vantagem de preço (P1.m2) mais nova do imóvel, de qualquer
 *    situação menos recusada (o conjunto de parecidos é o do Cientista, aprovado ou não; o
 *    que a IA DIZ continua limitado pelo bloco da v18). Só a de preço: o Cientista só a
 *    propõe quando o nosso m² pede menos que os parecidos. A de tamanho (T1.area) não serve
 *    (18/12/2026): no terreno de Capim Macio e nos dois da BONOR o nosso m² pede o dobro da
 *    mediana, e a IA mostraria ao lead um número contra o imóvel.
 *    Trava a mais: se o nosso m² passar da mediana dos parecidos ainda no ar, sem dados.
 * 2. `mercado_anuncios`: o m² pedido de cada parecido ainda no ar.
 *
 * Qualquer falha devolve "sem dados" ao modelo, que segue a regra de antes (não confirma nem
 * contesta). O número do cliente nunca vai ao banco: a conta é feita aqui.
 */
import {
  MAX_CONFERENCIAS_DE_PRECO,
  type ParecidosDoImovel,
  conferirPrecoDito,
} from '@komune/prompts';

import type { ClienteDoBanco } from '../fila/esteira';
import type { Logger } from '../lib/log';
import type { FerramentaDoLaco } from './execucao';

interface ArgumentoLido {
  readonly chave: string;
  readonly imovel_codigo: string | null;
  readonly localidade: string | null;
  readonly data_dado: string | null;
  readonly coletado_em: string | null;
  readonly prova: unknown;
}

const lista = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

const numero = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

/** Os parecidos de um imóvel, como o Cientista guardou. Null: o imóvel não tem. */
export async function parecidosDoImovel(
  cliente: ClienteDoBanco,
  codigo: string,
): Promise<ParecidosDoImovel | null> {
  const { data, error } = await cliente
    .from('mercado_argumentos')
    .select('chave, imovel_codigo, localidade, data_dado, coletado_em, prova')
    .eq('imovel_codigo', codigo)
    .eq('chave', 'P1.m2')
    .neq('status', 'recusado')
    .order('atualizado_em', { ascending: false })
    .limit(10);
  if (error) throw new Error(`mercado_argumentos: ${error.message}`);
  const lidos = (data ?? []) as ArgumentoLido[];
  const escolhido = lidos[0];
  if (escolhido === undefined) return null;

  const prova = (escolhido.prova ?? {}) as { anuncios?: unknown; comparacao?: { nosso?: unknown } };
  const ids = lista(prova.anuncios).slice(0, 400);
  const m2s: number[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data: anuncios, error: erro } = await cliente
      .from('mercado_anuncios')
      .select('m2')
      .in('id', ids.slice(i, i + 100))
      .eq('estado', 'ok')
      .is('saiu_do_ar_em', null);
    if (erro) throw new Error(`mercado_anuncios: ${erro.message}`);
    for (const a of (anuncios ?? []) as Array<{ m2: unknown }>) {
      const v = numero(a.m2);
      if (v !== null) m2s.push(v);
    }
  }
  const nossoM2 = numero(prova.comparacao?.nosso);
  if (nossoM2 === null || nossoM2 > mediana(m2s)) return null;
  const dia = escolhido.data_dado ?? escolhido.coletado_em;
  return {
    imovelCodigo: escolhido.imovel_codigo ?? codigo,
    onde: escolhido.localidade,
    dadosDe: typeof dia === 'string' ? dia.slice(0, 10) : null,
    nossoM2,
    m2s,
  };
}

export interface UsoDaConferencia {
  conferencias: number;
  readonly pedidos: string[];
}

/** A `conferir_preco_do_mercado` de UMA resposta (o teto vale por resposta). */
export function ferramentaConferirPrecoDoMercado(argumentos: {
  cliente: ClienteDoBanco;
  logger: Logger;
  uso?: UsoDaConferencia;
  /** Só para os testes: os parecidos, sem ir ao banco. */
  parecidos?: (codigo: string) => Promise<ParecidosDoImovel | null>;
}): FerramentaDoLaco {
  const { cliente, logger } = argumentos;
  const uso = argumentos.uso ?? { conferencias: 0, pedidos: [] };
  const ler = argumentos.parecidos ?? ((codigo: string) => parecidosDoImovel(cliente, codigo));
  const semDados = (codigo: string): string =>
    `Conferência do preço de ${codigo}: SEM DADOS. Não há anúncios parecidos guardados para este ` +
    'imóvel. Não confirme nem conteste o número do cliente; siga O PREÇO QUE O CLIENTE COMPARA.';

  return async (entrada) => {
    const pedido = (entrada ?? {}) as { imovelCodigo?: unknown; valorM2?: unknown };
    const codigo = typeof pedido.imovelCodigo === 'string' ? pedido.imovelCodigo.trim() : '';
    const valor = typeof pedido.valorM2 === 'number' ? pedido.valorM2 : Number.NaN;
    if (codigo === '' || !Number.isFinite(valor) || valor <= 0) {
      return {
        texto: 'Pedido recusado: diga o código do imóvel como está na lista e o m² que o cliente disse, em reais.',
        erro: true,
      };
    }
    if (uso.conferencias >= MAX_CONFERENCIAS_DE_PRECO) {
      return { texto: 'Já houve uma conferência nesta resposta: responda com o que já tem.', erro: true };
    }
    uso.conferencias += 1;
    uso.pedidos.push(`${codigo} ${Math.round(valor)}`);
    try {
      const parecidos = await ler(codigo);
      if (parecidos === null) return { texto: semDados(codigo) };
      return { texto: conferirPrecoDito(parecidos, valor).texto };
    } catch (erro) {
      logger.warn('a conferência do preço falhou; a IA segue sem ela', {
        codigo,
        erro: erro instanceof Error ? erro.message.slice(0, 200) : String(erro),
      });
      return { texto: semDados(codigo) };
    }
  };
}

/** A mediana (sem parecidos: infinita, para a trava não deixar passar). */
function mediana(v: readonly number[]): number {
  if (v.length === 0) return Number.POSITIVE_INFINITY;
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 === 1 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
}
