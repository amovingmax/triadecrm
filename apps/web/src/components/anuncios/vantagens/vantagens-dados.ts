/**
 * Quantas vantagens esperam aprovação (09/12/2026): o atalho da aba Anúncios para a lista
 * curta `/anuncios/vantagens`, que só admin e gestor veem.
 *
 * Conta como a lista: situação "proposta" é status `proposto` dentro da validade
 * (`situacaoDaVantagem`). A RLS de `mercado_argumentos` abre a leitura para a equipe.
 */
import { createClient } from '@/lib/supabase/client';
import { hojeEmNatal } from '@/components/admin/mercado-vantagens-regras';

export const CHAVE_DAS_VANTAGENS_PARA_APROVAR = ['anuncios', 'vantagens', 'para-aprovar'] as const;

export type VantagensParaAprovar = {
  vantagens: number;
  imoveis: number;
  /** As aprovadas dentro da validade: a IA usa (09/12/2026, a tela mostra as duas). */
  emUso: number;
};

export async function contarVantagensParaAprovar(): Promise<VantagensParaAprovar> {
  const { data, error } = await createClient()
    .from('mercado_argumentos')
    .select('imovel_codigo, status')
    .in('status', ['proposto', 'aprovado'])
    .gte('valido_ate', hojeEmNatal(new Date()))
    .limit(2000);
  if (error) throw new Error(error.message);
  return contar((data ?? []) as { imovel_codigo: string; status?: string }[]);
}

export function contar(
  linhas: readonly { imovel_codigo: string; status?: string }[],
): VantagensParaAprovar {
  const propostas = linhas.filter((l) => (l.status ?? 'proposto') === 'proposto');
  return {
    vantagens: propostas.length,
    imoveis: new Set(propostas.map((l) => l.imovel_codigo)).size,
    emUso: linhas.length - propostas.length,
  };
}

/**
 * "19 vantagens de 15 imóveis esperam a sua aprovação. A IA usa 2." Sem nada esperando:
 * "Nada esperando a sua aprovação. A IA usa 2."
 */
export function fraseDoAtalho({ vantagens, imoveis, emUso }: VantagensParaAprovar): string {
  const v = vantagens === 1 ? '1 vantagem' : `${vantagens} vantagens`;
  const i = imoveis === 1 ? '1 imóvel' : `${imoveis} imóveis`;
  const espera =
    vantagens === 0
      ? 'Nada esperando a sua aprovação.'
      : `${v} de ${i} ${vantagens === 1 ? 'espera' : 'esperam'} a sua aprovação.`;
  return emUso > 0 ? `${espera} A IA usa ${emUso}.` : espera;
}
