import {
  AGENTES,
  type Agente,
  type CartaoDoAgente,
  type Estado,
  type Painel,
  estadoDoAgente,
  fraseDoEstado,
} from './agentes-dados';

/**
 * A aba Agentes, Etapa 2 (Imova, 03/12/2026): o que o escritório animado recebe.
 *
 * O escritório (`public/escritorio-dos-agentes/`) é só desenho: não lê o banco nem guarda nada.
 * A aba, que já leu o painel com o login de quem abriu, manda para ele o estado de cada agente,
 * calculado pela MESMA regra do cartão (`estadoDoAgente`), para o boneco e o cartão nunca
 * discordarem: trabalhando senta na mesa, parado vai para a copa, com problema fica com o
 * sinal vermelho. Os outros números só enfeitam as paredes (quadro do funil, pinos do mapa,
 * luzes dos servidores, papéis na mesa de vocês).
 */

export const ENDERECO_DO_ESCRITORIO = '/escritorio-dos-agentes/index.html';

/** O que a aba manda e o que o escritório devolve: cada lado confere a etiqueta do outro. */
export const DA_ABA = 'imova-agentes';
export const DO_ESCRITORIO = 'imova-escritorio';

export interface BonecoDoAgente {
  readonly agente: Agente;
  readonly estado: Estado;
  readonly frase: string;
  readonly esperando: number;
}

export interface DadosDoEscritorio {
  readonly agentes: readonly BonecoDoAgente[];
  readonly temperaturas: { quentes: number; mornos: number; frios: number };
  readonly melhores: number;
  readonly licoes: number;
  readonly fontesRuins: number;
}

const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** O número de um item agrupado do "Esperando vocês" (ex.: "17 entre as melhores"). */
function doEsperando(c: CartaoDoAgente | undefined, tipo: string): number {
  const item = c?.esperando.itens.find((i) => i.tipo === tipo);
  return item ? numero(item.detalhe) : 0;
}

export function dadosDoEscritorio(p: Painel, agora: number = Date.now()): DadosDoEscritorio {
  const de = (a: Agente) => p.agentes.find((c) => c.agente === a);
  const funil = de('funil');
  const cientista = de('cientista');
  return {
    agentes: p.agentes.map((c) => ({
      agente: c.agente,
      estado: estadoDoAgente(c, agora),
      frase: fraseDoEstado(c, agora),
      esperando: c.esperando.n,
    })),
    temperaturas: {
      quentes: numero(funil?.entregas.quentes),
      mornos: numero(funil?.entregas.mornos),
      frios: numero(funil?.entregas.frios),
    },
    melhores: doEsperando(de('oportunidades'), 'melhores'),
    licoes: doEsperando(de('avaliadora'), 'licao'),
    // As luzes vermelhas dos servidores só acendem quando o Cientista está "com problema".
    fontesRuins:
      cientista && estadoDoAgente(cientista, agora) === 'com_problema'
        ? Math.max(1, numero(cientista.hoje.erros))
        : 0,
  };
}

export type MensagemDoEscritorio =
  | { readonly tipo: 'pronto' }
  | { readonly tipo: 'altura'; readonly px: number }
  | { readonly tipo: 'agente'; readonly agente: Agente };

/** Lê o que veio do escritório; qualquer outra coisa (outra etiqueta, agente estranho) é nula. */
export function lerDoEscritorio(d: unknown): MensagemDoEscritorio | null {
  if (!d || typeof d !== 'object') return null;
  const m = d as Record<string, unknown>;
  if (m.fonte !== DO_ESCRITORIO) return null;
  if (m.tipo === 'pronto') return { tipo: 'pronto' };
  if (m.tipo === 'altura') {
    const px = numero(m.px);
    return px > 0 ? { tipo: 'altura', px: Math.min(1600, Math.max(160, px)) } : null;
  }
  if (m.tipo === 'agente' && (AGENTES as readonly unknown[]).includes(m.agente)) {
    return { tipo: 'agente', agente: m.agente as Agente };
  }
  return null;
}
