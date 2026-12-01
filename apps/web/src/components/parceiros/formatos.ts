import { formatPhoneBr, normalizePhoneBr, paisDoTelefone, TIMEZONE } from '@komune/schema';

import { EMPRESA } from '@/lib/empresa';

/**
 * Formatação da tela de Parceiros. Sem travessão em nenhum texto visível, e todo
 * número sai pronto para o utilitário `numerico` (IBM Plex Mono com tabular-nums).
 *
 * Tudo que envolve data usa o fuso `America/Fortaleza` (CLAUDE.md): o time está em
 * Natal e a "próxima ação de amanhã às 9h" precisa ser amanhã às 9h para todo mundo.
 */

const DATA_CURTA = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: TIMEZONE,
});

/**
 * Data só de dígitos (04/09/2026), e não por extenso: ela sai em IBM Plex Mono, e mono
 * serve para alinhar número, não para vestir uma frase inteira.
 */
const DATA_NUMERICA = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: TIMEZONE,
});

const DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TIMEZONE,
});

const NUMERO = new Intl.NumberFormat('pt-BR');

/** Contagens da interface (total de resultados, páginas). */
export function formatarNumero(n: number): string {
  return NUMERO.format(n);
}

/** Telefone E.164 em formato brasileiro; a máscara do banco passa intacta. */
export function formatarTelefone(valor: string | null | undefined): string {
  if (!valor) return '';
  return formatPhoneBr(valor) ?? valor;
}

/**
 * A dica embaixo do campo de WhatsApp. Enquanto a pessoa digita um número de fora
 * do Brasil (com "+"), a dica diz o país e como o número vai ser salvo, para quem
 * digitou "+84" pensando no DDD de Natal ver "Vietnã" antes de salvar.
 */
export function dicaDoTelefone(digitado: string | null | undefined, padrao: string): string {
  const e164 = normalizePhoneBr(digitado);
  if (!e164 || e164.startsWith('+55')) return padrao;
  const pais = paisDoTelefone(e164);
  // "Fora do Brasil (França)", e não "Número de França": o artigo muda de país para
  // país (da França, de Portugal, dos Estados Unidos).
  return `Fora do Brasil${pais ? ` (${pais})` : ''}: ${formatarTelefone(e164)}.`;
}

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '';
  return DATA_NUMERICA.format(new Date(iso));
}

export function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return '';
  return DATA_HORA.format(new Date(iso));
}

/**
 * Próxima ação lida de relance: "hoje", "amanhã", "em 3 d", "2 d atrás".
 *
 * Devolve a frase em TRÊS PEDAÇOS, e não uma string só, porque só o dígito vai para a
 * IBM Plex Mono. Vestir "em 4 d" inteiro de mono (o que acontecia antes, com `numero:
 * true` aplicado ao span da frase toda) põe a preposição e a unidade numa segunda
 * família no meio de uma linha de Poppins, e gasta 116px em seis caracteres. Mono
 * serve para alinhar número, não para vestir frase, como diz a abertura deste arquivo
 * e como `formatarDiasSemContato` já faz com `{numero, unidade}`.
 *
 * `atrasada` deixa a linha decidir o peso, sem gastar cor (a cor é da temperatura).
 */
export function formatarProximaAcao(iso: string | null | undefined): {
  /** Texto em Poppins antes do dígito ("em ", ""). */
  prefixo: string;
  /** O dígito, e só ele, para receber o utilitário `numerico`. */
  numero: string | null;
  /** Texto em Poppins depois do dígito (" d", " d atrás"). */
  sufixo: string;
  /** A frase inteira, para `title`, leitor de tela e testes. */
  texto: string;
  detalhe: string;
  atrasada: boolean;
} | null {
  if (!iso) return null;

  const alvo = new Date(iso);
  const dias = diasDeDiferenca(new Date(), alvo);
  const detalhe = `${DATA_CURTA.format(alvo)}, ${DATA_HORA.format(alvo).slice(-5)}`;

  const monte = (prefixo: string, numero: string | null, sufixo: string, atrasada: boolean) => ({
    prefixo,
    numero,
    sufixo,
    texto: `${prefixo}${numero ?? ''}${sufixo}`,
    detalhe,
    atrasada,
  });

  if (dias === 0) return monte('hoje', null, '', false);
  if (dias === 1) return monte('amanhã', null, '', false);
  if (dias === -1) return monte('ontem', null, '', true);
  if (dias < 0) return monte('', String(Math.abs(dias)), ' d atrás', true);
  return monte('em ', String(dias), ' d', false);
}

/**
 * Diferença em dias de calendário no fuso de Natal (e não em blocos de 24 horas):
 * às 23h, "amanhã às 9h" tem de aparecer como amanhã, não como "em 0 dias".
 */
export function diasDeDiferenca(de: Date, para: Date): number {
  const dia = (d: Date) => {
    const partes = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: TIMEZONE,
    }).format(d);
    return Date.parse(`${partes}T00:00:00Z`);
  };
  return Math.round((dia(para) - dia(de)) / 86_400_000);
}

/** "Ponta Negra, Natal" — sem repetir nada quando um dos dois falta. */
export function formatarLocal(
  bairro: string | null | undefined,
  cidade: string | null | undefined,
): string {
  return [bairro, cidade].filter(Boolean).join(', ');
}

/**
 * Rótulo do tipo de organização (enum `app.org_kind`). Os três de captação vêm da
 * empresa; o que ela não usa (`null`) mantém o nome de sempre, para um valor que já
 * está no banco continuar aparecendo com nome.
 */
export const ROTULO_TIPO: Record<string, string> = {
  fornecedor: EMPRESA.tipos.fornecedor ?? 'Fornecedor',
  produtor: EMPRESA.tipos.produtor ?? 'Produtor',
  cerimonialista: EMPRESA.tipos.cerimonialista ?? 'Cerimonialista',
  espaco: 'Espaço',
  empresa: 'Empresa',
  outro: 'Outro',
};

/** Link de conversa no WhatsApp a partir do E.164 (só quando o número está revelado). */
export function linkWhatsapp(e164: string | null | undefined): string | null {
  if (!e164 || !/^\+\d{12,13}$/.test(e164)) return null;
  return `https://wa.me/${e164.replace(/\D/g, '')}`;
}
