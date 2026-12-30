import { EMPRESA } from '@/lib/empresa';

/**
 * O Google Agenda da própria pessoa (30/12/2026, só na Imova), em linguagem de tela.
 *
 * O banco guarda o pedido (`public.google_agenda_ligar`) e o robô da empresa cria a agenda no
 * Google e a compartilha com o e-mail dela; aqui só se lê o estado e se escolhe a frase.
 */
export const GOOGLE_NA_EMPRESA: boolean = EMPRESA.modulos.googleAgendaPessoal;

export type Alcance = 'todos' | 'meus';

export type EstadoDoGoogle =
  | { ligada: false; sugestao: string }
  | {
      ligada: true;
      email: string;
      alcance: Alcance;
      /** A agenda que o robô criou no Google; nulo enquanto ele não criou. */
      calendario: string | null;
      comErro: boolean;
      copiados: number;
      pendentes: number;
    };

export function lerEstadoDoGoogle(cru: unknown): EstadoDoGoogle {
  const e = (cru ?? {}) as Record<string, unknown>;
  if (e.ligada !== true) return { ligada: false, sugestao: String(e.sugestao ?? '') };
  return {
    ligada: true,
    email: String(e.email ?? ''),
    alcance: e.alcance === 'meus' ? 'meus' : 'todos',
    calendario: typeof e.calendario === 'string' ? e.calendario : null,
    comErro: e.com_erro === true,
    copiados: Number(e.copiados ?? 0),
    pendentes: Number(e.pendentes ?? 0),
  };
}

export function precisaDeAtencao(e: EstadoDoGoogle | null | undefined): boolean {
  return e?.ligada === true && e.comErro;
}

/** Ainda há o que esperar do robô: a tela pergunta de novo sozinha. */
export function emAndamento(e: EstadoDoGoogle | null | undefined): boolean {
  return e?.ligada === true && (e.calendario === null || e.pendentes > 0);
}

/** O botão no topo da Agenda: convida quem não ligou e diz a quem ligou como está. */
export function rotuloDoBotao(e: EstadoDoGoogle): string {
  if (!e.ligada) return 'Conectar meu Google Agenda';
  if (e.comErro) return 'Google Agenda precisa de atenção';
  return e.calendario ? 'Google Agenda conectado' : 'Criando no seu Google';
}

/** Uma frase só: o que está acontecendo com a cópia. */
export function fraseDoGoogle(e: Extract<EstadoDoGoogle, { ligada: true }>): string {
  if (e.comErro) {
    return e.calendario
      ? 'O Google está recusando a cópia. O CRM tenta de novo sozinho.'
      : 'O Google não criou a agenda para este e-mail. Confira se ele está certo; o CRM continua tentando.';
  }
  if (!e.calendario) return 'Criando a sua agenda. Leva até um minuto.';
  if (e.pendentes > 0) return 'Copiando agora. Leva até um minuto.';
  if (e.copiados === 0) return 'Em dia. Nada marcado daqui para frente.';
  return `Em dia: ${e.copiados} ${e.copiados === 1 ? 'compromisso' : 'compromissos'} daqui para frente.`;
}

/**
 * O link que põe a agenda na lista da pessoa, o mesmo do e-mail que o Google manda: `cid` é o id
 * dela em base64. `authuser` abre na conta certa quando o navegador tem mais de uma.
 */
export function linkParaAdicionar(calendario: string, email: string): string {
  const cid = btoa(calendario).replace(/=+$/, '');
  return `https://calendar.google.com/calendar/r?${new URLSearchParams({ cid, authuser: email })}`;
}
