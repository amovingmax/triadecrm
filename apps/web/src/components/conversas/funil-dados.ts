import { useQuery } from '@tanstack/react-query';

import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';

import {
  clienteDaLinha,
  mudancasDasLinhas,
  type ClienteNoFunil,
  type MudancaNoFunil,
} from './funil-regra';

/**
 * O Funil na conversa (Imova, 30/11/2026), só leitura.
 *
 * SÓ DA IMOVA: onde o módulo não existe (`EMPRESA.modulos.funilDeInteresse`), a
 * tela não faz consulta nenhuma. Quem calcula é o banco (`app.funil_rodar`, a cada
 * minuto), e quem pode ver é a RLS das tabelas (admin, gestor e SDR). Nada disto
 * chama a IA.
 */

export const FUNIL_NA_EMPRESA: boolean = EMPRESA.modulos.funilDeInteresse;

/** As mudanças que a tela mostra; a seguinte só serve para dizer o que mudou na última. */
export const MUDANCAS_NA_TELA = 5;

export type FunilDaConversa = {
  readonly cliente: ClienteNoFunil;
  /** Da mais nova para a mais antiga. */
  readonly mudancas: readonly MudancaNoFunil[];
};

export function chaveDoFunil(conversaId: string) {
  return ['conversas', 'funil', conversaId] as const;
}

export async function carregarFunil(conversaId: string): Promise<FunilDaConversa | null> {
  const supabase = createClient();
  const [cliente, mudancas] = await Promise.all([
    supabase
      .from('funil_clientes')
      .select('temperatura, pontos, motivos, desde')
      .eq('conversation_id', conversaId)
      .maybeSingle(),
    supabase
      .from('funil_mudancas')
      .select('id, de, para, motivos, em')
      .eq('conversation_id', conversaId)
      .order('em', { ascending: false })
      .order('id', { ascending: false })
      .limit(MUDANCAS_NA_TELA + 1),
  ]);
  const erro = cliente.error ?? mudancas.error;
  if (erro) throw new Error(erro.message);
  const lido = clienteDaLinha(cliente.data);
  return lido === null ? null : { cliente: lido, mudancas: mudancasDasLinhas(mudancas.data) };
}

/** Volta a ler a cada minuto: é o ritmo da conta no banco. */
export function useFunil(conversaId: string): FunilDaConversa | null {
  const consulta = useQuery({
    queryKey: chaveDoFunil(conversaId),
    queryFn: () => carregarFunil(conversaId),
    enabled: FUNIL_NA_EMPRESA,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  return consulta.data ?? null;
}
