import { EMPRESA } from '@/lib/empresa';

/**
 * O Google Agenda da própria pessoa (30/12/2026, só na Imova), em linguagem de tela.
 *
 * O banco decide e guarda (`public.google_agenda_estado`), a Edge Function `google-agenda`
 * fala com o Google; aqui só se lê o estado e se escolhe a frase.
 */
export const GOOGLE_NA_EMPRESA: boolean = EMPRESA.modulos.googleAgendaPessoal;

export type Alcance = 'todos' | 'meus';

export type EstadoDoGoogle =
  | { ligada: false }
  | {
      ligada: true;
      email: string;
      alcance: Alcance;
      parada: 'acesso_revogado' | 'agenda_apagada' | null;
      comErro: boolean;
      copiados: number;
      pendentes: number;
    };

export function lerEstadoDoGoogle(cru: unknown): EstadoDoGoogle {
  const e = (cru ?? {}) as Record<string, unknown>;
  if (e.ligada !== true) return { ligada: false };
  return {
    ligada: true,
    email: String(e.email ?? ''),
    alcance: e.alcance === 'meus' ? 'meus' : 'todos',
    parada: e.parada === 'acesso_revogado' || e.parada === 'agenda_apagada' ? e.parada : null,
    comErro: e.com_erro === true,
    copiados: Number(e.copiados ?? 0),
    pendentes: Number(e.pendentes ?? 0),
  };
}

export function precisaDeAtencao(e: EstadoDoGoogle | null | undefined): boolean {
  return e?.ligada === true && (e.parada !== null || e.comErro);
}

/** Uma frase só: o que está acontecendo com a cópia. */
export function fraseDoGoogle(e: Extract<EstadoDoGoogle, { ligada: true }>): string {
  if (e.parada === 'acesso_revogado') {
    return `O Google não aceita mais o acesso de ${e.email}. Conecte de novo.`;
  }
  if (e.parada === 'agenda_apagada') {
    return `A agenda ${EMPRESA.nomeNoAviso} foi apagada no seu Google. Conecte de novo para criar outra.`;
  }
  if (e.comErro) return 'O Google está recusando a cópia. O CRM tenta de novo sozinho.';
  if (e.pendentes > 0) return 'Copiando agora. Leva até um minuto.';
  if (e.copiados === 0) return 'Em dia. Nada marcado daqui para frente.';
  return `Em dia: ${e.copiados} ${e.copiados === 1 ? 'compromisso' : 'compromissos'} daqui para frente.`;
}

const RESULTADOS = ['ligada', 'recusada', 'sem_permissao', 'vencida', 'falhou'] as const;
/** Como terminou a ida ao Google (`?resultado=` da volta e `?google=` da Agenda). */
export type ResultadoDoGoogle = (typeof RESULTADOS)[number];

export function lerResultado(valor: unknown): ResultadoDoGoogle | null {
  return RESULTADOS.find((r) => r === valor) ?? null;
}

export const FRASES_DA_VOLTA: Record<ResultadoDoGoogle, string> = {
  ligada: 'Google Agenda conectado. As visitas e reuniões chegam lá em até um minuto.',
  recusada: 'Você cancelou no Google. Nada foi conectado.',
  sem_permissao:
    'Faltou marcar a permissão na tela do Google. Conecte de novo e deixe a caixa marcada.',
  vencida: 'O pedido venceu. Conecte de novo.',
  falhou: 'O Google não completou a conexão. Tente de novo em um minuto.',
};
