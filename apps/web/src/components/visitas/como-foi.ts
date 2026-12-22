/**
 * COMO FOI A VISITA (22/12/2026, só na Imova).
 *
 * A única visita de cliente do mês (09/12) nunca teve o resultado perguntado, e o que a
 * Agenda oferecia era a lista de desfechos da captação ("o decisor não estava"), que não
 * serve para quem foi ver um terreno. Aqui são quatro respostas, e cada uma já deixa um
 * próximo passo na lista de quem respondeu. O banco faz tudo junto
 * (`public.visita_resultado`, migração 20261222150000); nada sai ao cliente.
 */
import { createClient } from '@/lib/supabase/client';
import { EMPRESA } from '@/lib/empresa';

export const COMO_FOI_NA_EMPRESA: boolean = EMPRESA.slug === 'imova';

export type ResultadoDaVisita = 'gostou' | 'nao_gostou' | 'nao_foi' | 'remarcou';

/** As quatro respostas, na ordem da janela, com o que o CRM faz em cada uma. */
export const RESPOSTAS: readonly {
  resultado: ResultadoDaVisita;
  rotulo: string;
  explica: string;
}[] = [
  {
    resultado: 'gostou',
    rotulo: 'Foi e gostou',
    explica: 'Deixa uma ligação na sua lista: perguntar se quer fazer proposta.',
  },
  {
    resultado: 'nao_gostou',
    rotulo: 'Foi e não gostou',
    explica: 'Deixa na sua lista: perguntar o que faltou e oferecer outro imóvel.',
  },
  {
    resultado: 'nao_foi',
    rotulo: 'Não foi',
    explica: 'Deixa na sua lista: oferecer duas datas novas.',
  },
  {
    resultado: 'remarcou',
    rotulo: 'Remarcou',
    explica: 'Se o novo dia ainda não está na Agenda, deixa na sua lista: marcar.',
  },
];

export interface RespostaDoBanco {
  readonly ok: boolean;
  readonly motivo: string | null;
  readonly proximoPasso: string | null;
}

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

export function lerResposta(valor: unknown): RespostaDoBanco {
  const v = (valor !== null && typeof valor === 'object' ? valor : {}) as Record<string, unknown>;
  return { ok: v.ok === true, motivo: texto(v.motivo), proximoPasso: texto(v.proximo_passo) };
}

/** Por que não gravou, em palavras de quem usa. */
export function porQueNaoGravou(motivo: string | null): string {
  switch (motivo) {
    case 'sem_permissao':
      return 'Só admin, gestor e SDR dizem como foi a visita.';
    case 'ainda_nao_aconteceu':
      return 'A visita ainda não aconteceu.';
    case 'cancelada':
      return 'Esta visita foi cancelada.';
    case 'nao_existe':
      return 'Esta visita não existe mais.';
    default:
      return 'Tente de novo.';
  }
}

export async function dizerComoFoi(
  taskId: string,
  resultado: ResultadoDaVisita,
  observacao: string,
): Promise<RespostaDoBanco> {
  const obs = observacao.trim();
  const { data, error } = await createClient().rpc('visita_resultado', {
    p_task_id: taskId,
    p_resultado: resultado,
    ...(obs === '' ? {} : { p_observacao: obs }),
  });
  if (error) throw new Error(error.message);
  return lerResposta(data);
}
