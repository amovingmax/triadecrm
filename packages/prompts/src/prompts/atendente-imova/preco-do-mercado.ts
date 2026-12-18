/**
 * A CONFERÊNCIA DO PREÇO QUE O CLIENTE COMPARA (atendente-imova@v18, 18/12/2026).
 *
 * Pedido do dono (18/12/2026): quando o lead diz "outros terrenos na região custam uns
 * R$ 940 o metro", a IA que atende confere se o dado é real; se não for, entrega uma
 * vantagem do terreno. Quem tem o dado é o Cientista: a cada coleta ele guarda, para cada
 * imóvel nosso, os anúncios parecidos da região (`mercado_argumentos.prova.anuncios`, o
 * mesmo conjunto das vantagens de preço) e o m² pedido de cada um (`mercado_anuncios.m2`).
 *
 * Aqui mora a parte sem rede: a ferramenta que o modelo vê e a conta do veredito, provadas
 * no `pnpm test`. Quem lê o banco é o worker (`apps/workers/src/ia/preco-do-mercado.ts`).
 */
import { type FerramentaDoPrompt } from '../../nucleo/versionamento';

/** Uma conferência por resposta: o cliente cita um preço de cada vez. */
export const MAX_CONFERENCIAS_DE_PRECO = 1;

export const FERRAMENTA_CONFERIR_PRECO_DO_MERCADO: FerramentaDoPrompt = {
  nome: 'conferir_preco_do_mercado',
  descricao:
    'Confere o preço do m² que o cliente disse dos OUTROS imóveis ("outros terrenos na região estão a ' +
    'R$ 940 o m²") contra os anúncios parecidos da mesma região que a Imova acompanha. Diz quantos ' +
    'parecidos pedem esse valor ou menos, quanto a metade deles pede, quanto ESTE imóvel pede pelo m² e ' +
    'o veredito: NÃO CONFERE, CONFERE, O DESTE JÁ PEDE MENOS ou SEM DADOS. Uma vez por resposta.',
  entrada: {
    type: 'object',
    properties: {
      imovelCodigo: {
        type: 'string',
        description: 'O código do imóvel de que falam, exatamente como está na lista.',
      },
      valorM2: {
        type: 'number',
        description:
          'O preço do m² que o CLIENTE disse dos outros imóveis, em reais ("uns 940 o metro" = 940). ' +
          'Se ele disse o preço total e a área, divida.',
      },
    },
    required: ['imovelCodigo', 'valorM2'],
    additionalProperties: false,
  },
};

/** O veredito da conferência. */
export type VereditoDoPreco = 'nao_confere' | 'confere' | 'o_deste_ja_pede_menos' | 'sem_dados';

/** Abaixo disto, a amostra não sustenta nem um sim nem um não. */
export const MINIMO_DE_PARECIDOS = 8;
/** Até esta fração dos parecidos pedindo o valor dito (ou menos), o dado não confere. */
export const FRACAO_QUE_NAO_CONFERE = 0.15;
/** Folga para o arredondamento do cliente ("uns 940"): 5% acima do que ele disse. */
export const FOLGA_DO_DITO = 1.05;

export interface ParecidosDoImovel {
  /** O código do imóvel, como está na lista. */
  readonly imovelCodigo: string;
  /** Onde ficam os parecidos, como o Cientista escreve ("Pipa"). */
  readonly onde: string | null;
  /** O dia dos dados (AAAA-MM-DD), ou null. */
  readonly dadosDe: string | null;
  /** O m² que ESTE imóvel pede, ou null se o Cientista não guardou. */
  readonly nossoM2: number | null;
  /** O m² pedido de cada parecido ainda no ar. */
  readonly m2s: readonly number[];
}

export interface ResultadoDaConferencia {
  readonly veredito: VereditoDoPreco;
  readonly parecidos: number;
  /** Quantos parecidos pedem o valor dito (com a folga) ou menos. */
  readonly ateODito: number;
  /** A mediana do m² pedido pelos parecidos, ou null sem parecidos. */
  readonly mediana: number | null;
  /** O texto que volta ao modelo. */
  readonly texto: string;
}

const reais = (n: number): string => `R$ ${Math.round(n).toLocaleString('pt-BR')}`;

function mediana(valores: readonly number[]): number | null {
  if (valores.length === 0) return null;
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? (v[meio] as number) : ((v[meio - 1] as number) + (v[meio] as number)) / 2;
}

const diaPorExtenso = (dia: string | null): string => {
  const m = dia === null ? null : /^(\d{4})-(\d{2})-(\d{2})/.exec(dia);
  return m === null ? '' : `, dados de ${m[3]}/${m[2]}/${m[1]}`;
};

/**
 * A conta do veredito, sem rede. `dito` é o m² que o cliente disse dos outros imóveis.
 *
 * - SEM DADOS: menos de `MINIMO_DE_PARECIDOS` parecidos no ar, ou valor dito inválido.
 * - O DESTE JÁ PEDE MENOS: este imóvel já pede menos pelo m² que o valor dito.
 * - NÃO CONFERE: até 15% dos parecidos pedem o valor dito (com 5% de folga) ou menos.
 * - CONFERE: mais que isso.
 */
export function conferirPrecoDito(p: ParecidosDoImovel, dito: number): ResultadoDaConferencia {
  const m2s = p.m2s.filter((v) => Number.isFinite(v) && v > 0);
  const n = m2s.length;
  const med = mediana(m2s);
  const onde = p.onde === null || p.onde.trim() === '' ? 'na mesma região' : `em ${p.onde.trim()}`;
  const cabeca =
    `Conferência do preço de ${p.imovelCodigo} (imóveis parecidos à venda ${onde}, pelos anúncios ` +
    `que a Imova acompanha${diaPorExtenso(p.dadosDe)}; são preços pedidos, não de venda)`;
  const nosso = p.nossoM2 !== null && p.nossoM2 > 0 ? p.nossoM2 : null;
  const doNosso = nosso === null ? '' : ` Este imóvel pede ${reais(nosso)} pelo m².`;

  if (!Number.isFinite(dito) || dito <= 0 || n < MINIMO_DE_PARECIDOS) {
    return {
      veredito: 'sem_dados',
      parecidos: n,
      ateODito: 0,
      mediana: med,
      texto:
        `${cabeca}: SEM DADOS. Não há anúncios parecidos suficientes para conferir o valor que o ` +
        'cliente disse. Não confirme nem conteste o número dele; siga O PREÇO QUE O CLIENTE COMPARA.',
    };
  }
  const ateODito = m2s.filter((v) => v <= dito * FOLGA_DO_DITO).length;
  const metade = med === null ? '' : ` A metade dos parecidos pede mais de ${reais(med)} pelo m².`;
  const contagem = `${n} anúncios parecidos. Pedem ${reais(dito)} ou menos pelo m²: ${ateODito} de ${n}.`;

  if (nosso !== null && nosso <= dito) {
    return {
      veredito: 'o_deste_ja_pede_menos',
      parecidos: n,
      ateODito,
      mediana: med,
      texto:
        `${cabeca}: ${contagem}${metade}${doNosso} Veredito: O DESTE JÁ PEDE MENOS. O m² deste imóvel ` +
        'já é menor que o valor que o cliente disse dos outros.',
    };
  }
  if (ateODito / n <= FRACAO_QUE_NAO_CONFERE) {
    return {
      veredito: 'nao_confere',
      parecidos: n,
      ateODito,
      mediana: med,
      texto:
        `${cabeca}: ${contagem}${metade}${doNosso} Veredito: NÃO CONFERE. Quase nenhum parecido pede ` +
        'tão pouco quanto o cliente disse.',
    };
  }
  return {
    veredito: 'confere',
    parecidos: n,
    ateODito,
    mediana: med,
    texto:
      `${cabeca}: ${contagem}${metade}${doNosso} Veredito: CONFERE. Há parecidos pedindo esse valor ` +
      'ou menos.',
  };
}
