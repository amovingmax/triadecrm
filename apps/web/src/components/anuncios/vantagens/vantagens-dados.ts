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

export type VantagensParaAprovar = { vantagens: number; imoveis: number };

export async function contarVantagensParaAprovar(): Promise<VantagensParaAprovar> {
  const { data, error } = await createClient()
    .from('mercado_argumentos')
    .select('imovel_codigo')
    .eq('status', 'proposto')
    .gte('valido_ate', hojeEmNatal(new Date()))
    .limit(2000);
  if (error) throw new Error(error.message);
  return contar((data ?? []) as { imovel_codigo: string }[]);
}

export function contar(linhas: readonly { imovel_codigo: string }[]): VantagensParaAprovar {
  return { vantagens: linhas.length, imoveis: new Set(linhas.map((l) => l.imovel_codigo)).size };
}

/** "19 vantagens de 15 imóveis esperam a sua aprovação." */
export function fraseDoAtalho({ vantagens, imoveis }: VantagensParaAprovar): string {
  const v = vantagens === 1 ? '1 vantagem' : `${vantagens} vantagens`;
  const i = imoveis === 1 ? '1 imóvel' : `${imoveis} imóveis`;
  return `${v} de ${i} ${vantagens === 1 ? 'espera' : 'esperam'} a sua aprovação.`;
}
