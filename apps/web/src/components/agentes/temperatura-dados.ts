import { createClient } from '@/lib/supabase/client';

/**
 * A conferência da temperatura do Funil pela Avaliadora (Imova, 09/12/2026, passo 7):
 * a leitura de `public.avaliadora_temperatura`, a decisão da sugestão e as frases da tela.
 */

export const CHAVE_DA_TEMPERATURA = ['agentes', 'temperatura'] as const;

export type Resultado = 'acertou' | 'errou';
export type TemperaturaConferida = 'quente' | 'frio';

export interface CasoConferido {
  readonly id: number;
  readonly conversation_id: string;
  readonly nome: string;
  readonly temperatura: TemperaturaConferida;
  readonly resultado: Resultado;
  readonly o_que_houve: string;
  readonly pontos: number;
  readonly desde: string;
  readonly conferida_em: string;
}

export interface Sugestao {
  readonly id: number;
  readonly de: number;
  readonly para: number;
  readonly quentes: number;
  readonly certos: number;
  readonly criada_em: string;
}

export interface UltimaDecisao {
  readonly situacao: 'aprovada' | 'recusada';
  readonly de: number;
  readonly para: number;
  readonly decidida_em: string | null;
  readonly por: string | null;
}

export interface ConferenciaDaTemperatura {
  readonly regua_quente: number;
  readonly resumo: Partial<Record<TemperaturaConferida, { acertou: number; errou: number }>>;
  readonly casos: readonly CasoConferido[];
  readonly sugestao: Sugestao | null;
  readonly ultima_decisao: UltimaDecisao | null;
}

export async function carregarConferencia(): Promise<ConferenciaDaTemperatura | null> {
  const { data, error } = await createClient().rpc('avaliadora_temperatura');
  if (error) throw new Error(error.message);
  return (data as ConferenciaDaTemperatura | null) ?? null;
}

const MOTIVOS: Readonly<Record<string, string>> = {
  sem_permissao: 'Só admin e gestor decidem o ajuste da temperatura.',
  sugestao_inexistente: 'Esta sugestão já foi decidida. Recarregue a página.',
  regua_mudou: 'A régua mudou desde a sugestão. A Avaliadora refaz a conta amanhã.',
  decisao_invalida: 'Escolha aprovar ou recusar.',
};

export async function decidirSugestao(
  id: number,
  aprovar: boolean,
): Promise<{ ok: true; regua: number } | { ok: false; frase: string }> {
  const { data, error } = await createClient().rpc('avaliadora_regua_decidir', {
    p_id: id,
    p_aprovar: aprovar,
  });
  if (error) return { ok: false, frase: error.message };
  const r = data as { ok: boolean; motivo?: string; regua_quente?: number };
  if (!r?.ok)
    return { ok: false, frase: MOTIVOS[r?.motivo ?? ''] ?? 'Não deu certo. Tente de novo.' };
  return { ok: true, regua: Number(r.regua_quente) };
}

// ---------------------------------------------------------------------------
// Frases
// ---------------------------------------------------------------------------

export const numero = (v: number): string => v.toLocaleString('pt-BR');

/** "01/12", no fuso de Natal. */
export function dia(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Fortaleza',
  });
}

/** O que aconteceu nos 7 dias depois da temperatura, numa frase. */
export function fraseDoCaso(
  c: Pick<CasoConferido, 'temperatura' | 'resultado' | 'o_que_houve' | 'desde'>,
): string {
  const desde = `${c.temperatura === 'quente' ? 'Quente' : 'Frio'} desde ${dia(c.desde)}`;
  const pediu: Record<string, string> = {
    marcou_visita: 'marcou visita',
    fez_proposta: 'fez proposta',
    pediu_visita: 'pediu visita ou proposta',
  };
  if (c.temperatura === 'quente') {
    return c.resultado === 'acertou'
      ? `${desde}: ${pediu[c.o_que_houve] ?? 'pediu visita ou proposta'} em até 7 dias.`
      : `${desde}: não pediu visita nem proposta em 7 dias.`;
  }
  if (c.resultado === 'errou') {
    return `${desde}, mas ${pediu[c.o_que_houve] ?? 'pediu visita ou proposta'} em até 7 dias.`;
  }
  return c.o_que_houve === 'sumiu'
    ? `${desde}: sumiu, como o Funil disse.`
    : `${desde}: escreveu, mas não pediu visita nem proposta.`;
}

/** "3 de 5 acertaram" ou nulo quando não houve nenhum. */
export function fraseDoResumo(r: { acertou: number; errou: number } | undefined): string | null {
  if (!r) return null;
  const total = r.acertou + r.errou;
  if (total === 0) return null;
  return `${numero(r.acertou)} de ${numero(total)} ${r.acertou === 1 ? 'acertou' : 'acertaram'}`;
}

export function fraseDaSugestao(s: Pick<Sugestao, 'de' | 'para' | 'quentes' | 'certos'>): string {
  const certos =
    s.certos === 0
      ? 'nenhum pediu'
      : s.certos === 1
        ? 'só 1 pediu'
        : `só ${numero(s.certos)} pediram`;
  return `Dos ${numero(s.quentes)} clientes que o Funil marcou como quentes pelos pontos, ${certos} visita ou proposta em 7 dias. Sugiro exigir ${numero(s.para)} pontos em vez de ${numero(s.de)} para um cliente ser quente.`;
}

export function consequenciasDaSugestao(s: Pick<Sugestao, 'de' | 'para'>): string[] {
  return [
    `Quem tem ${numero(s.de)} pontos, e não pediu visita nem proposta, passa a morno.`,
    `O aviso de cliente quente no celular fica para quem tem ${numero(s.para)} pontos ou mais, ou já pediu visita.`,
    'O Funil usa a régua nova em até 1 minuto. Quem pediu visita continua quente.',
  ];
}
