import { useQuery } from '@tanstack/react-query';

import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';

import {
  clienteDaLinha,
  etapaMudadaDaLinha,
  mudancasDasLinhas,
  sugestaoDaLinha,
  type ClienteNoFunil,
  type EtapaMudadaPeloFunil,
  type MudancaNoFunil,
  type SugestaoDeEtapa,
} from './funil-regra';

/**
 * O Funil na conversa (Imova, 30/11/2026). A temperatura é só leitura; a etapa
 * sugerida, a equipe confirma ou recusa por duas funções do banco.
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

// ------------------------------------------------------------- a etapa sugerida

export function chaveDaSugestao(conversaId: string) {
  return ['conversas', 'funil-etapa', conversaId] as const;
}

export async function carregarSugestao(conversaId: string): Promise<SugestaoDeEtapa | null> {
  const { data, error } = await createClient()
    .from('funil_sugestoes')
    .select(
      `id, deal_id, de_etapa, para_etapa, texto,
       de:stages!funil_sugestoes_de_etapa_fkey(name),
       para:stages!funil_sugestoes_para_etapa_fkey(name),
       negocio:deals(stage_id)`,
    )
    .eq('conversation_id', conversaId)
    .eq('situacao', 'aberta')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return sugestaoDaLinha(data);
}

/** Consulta à parte: se ela falhar, a temperatura continua na tela. */
export function useSugestaoDeEtapa(conversaId: string): SugestaoDeEtapa | null {
  const consulta = useQuery({
    queryKey: chaveDaSugestao(conversaId),
    queryFn: () => carregarSugestao(conversaId),
    enabled: FUNIL_NA_EMPRESA,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  return consulta.data ?? null;
}

/** A resposta das duas funções. Recusa esperada não é exceção; falha de rede é. */
export type RespostaDaDecisao = { ok: true } | { ok: false; motivo: string };

async function decidir(funcao: string, id: number): Promise<RespostaDaDecisao> {
  const { data, error } = await createClient().rpc(funcao, { p_id: id });
  if (error) throw new Error(error.message);
  const r = (data ?? {}) as { ok?: unknown; motivo?: unknown };
  return r.ok === true ? { ok: true } : { ok: false, motivo: String(r.motivo ?? '') };
}

export const confirmarSugestao = (id: number) => decidir('funil_sugestao_confirmar', id);
export const recusarSugestao = (id: number) => decidir('funil_sugestao_recusar', id);

// ------------------------------------------------------------- a etapa que o Funil mudou

/** Por quantos dias a conversa mostra a etapa que o Funil mudou, com "Desfazer". */
export const DIAS_DA_ETAPA_MUDADA = 7;

export function chaveDaEtapaMudada(conversaId: string) {
  return ['conversas', 'funil-etapa-mudada', conversaId] as const;
}

export async function carregarEtapaMudada(
  conversaId: string,
  agora: Date = new Date(),
): Promise<EtapaMudadaPeloFunil | null> {
  const desde = new Date(agora.getTime() - DIAS_DA_ETAPA_MUDADA * 24 * 60 * 60 * 1000);
  const { data, error } = await createClient()
    .from('funil_sugestoes')
    .select(
      `id, para_etapa, texto, decidida_em,
       de:stages!funil_sugestoes_de_etapa_fkey(name),
       para:stages!funil_sugestoes_para_etapa_fkey(name),
       negocio:deals(stage_id)`,
    )
    .eq('conversation_id', conversaId)
    .eq('situacao', 'mudada')
    .gte('decidida_em', desde.toISOString())
    .order('decidida_em', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return etapaMudadaDaLinha(data);
}

/** Consulta à parte, no ritmo da sugestão: se falhar, o resto continua na tela. */
export function useEtapaMudada(conversaId: string): EtapaMudadaPeloFunil | null {
  const consulta = useQuery({
    queryKey: chaveDaEtapaMudada(conversaId),
    queryFn: () => carregarEtapaMudada(conversaId),
    enabled: FUNIL_NA_EMPRESA,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  return consulta.data ?? null;
}

export const desfazerEtapaMudada = (id: number) => decidir('funil_mudanca_desfazer', id);
