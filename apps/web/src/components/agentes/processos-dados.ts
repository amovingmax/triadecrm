/**
 * A leitura da aba Agentes, versão 3 (Imova, 14/12/2026): as quatro funções do banco
 * (migração 20261214160000) e as chaves do cache. As frases saem de `processo.ts`.
 */
import { createClient } from '@/lib/supabase/client';

import {
  type AcaoDoAgente,
  type AgenteDoProcesso,
  type ListaDosProcessos,
  type Processo,
  acoesNoMercado,
  lerAcoesDoAgente,
  lerListaDosProcessos,
  montarProcessoDaConversa,
  montarProcessoDoMercado,
} from './processo';

/** Tudo o que a aba lê começa com esta chave: uma mudança no diário relê tudo de uma vez. */
export const CHAVE_DOS_PROCESSOS = ['agentes-processos'] as const;
export const chaveDaLista = () => [...CHAVE_DOS_PROCESSOS, 'lista'] as const;
export const chaveDoProcesso = (id: string) => [...CHAVE_DOS_PROCESSOS, 'processo', id] as const;
export const chaveDasAcoes = (agente: AgenteDoProcesso) =>
  [...CHAVE_DOS_PROCESSOS, 'agente', agente] as const;

/** Os últimos 7 dias, que é o que a aba mostra. */
const desde = () => new Date(Date.now() - 7 * 86_400_000).toISOString();

export async function carregarLista(): Promise<ListaDosProcessos | null> {
  const { data, error } = await createClient().rpc('agentes_processos', { p_desde: desde() });
  if (error) throw new Error(error.message);
  return lerListaDosProcessos(data);
}

/**
 * Um processo pelo id da lista: "c:<conversa>" é uma conversa, "m:AAAA-MM-DD" um dia do mercado.
 * Id que não tem nenhuma das duas formas devolve nulo sem perguntar ao banco.
 */
export async function carregarProcesso(id: string): Promise<Processo | null> {
  const supabase = createClient();
  const conversa = /^c:([0-9a-f-]{36})$/i.exec(id)?.[1];
  if (conversa) {
    const { data, error } = await supabase.rpc('agentes_processo', {
      p_conversation_id: conversa,
      p_desde: desde(),
    });
    if (error) throw new Error(error.message);
    return montarProcessoDaConversa(data);
  }
  const dia = /^m:(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
  if (dia) {
    const { data, error } = await supabase.rpc('agentes_mercado_do_dia', { p_dia: dia });
    if (error) throw new Error(error.message);
    return montarProcessoDoMercado(data);
  }
  return null;
}

export async function carregarAcoes(agente: AgenteDoProcesso): Promise<AcaoDoAgente[]> {
  // A Cientista: a coleta e os estudos ficam nos dias do mercado (ver `acoesNoMercado`).
  if (agente === 'cientista') {
    const lista = await carregarLista();
    const dias = await Promise.all(
      (lista?.itens ?? []).filter((x) => x.tipo === 'mercado').map((x) => carregarProcesso(x.id)),
    );
    return acoesNoMercado(dias, agente);
  }
  const { data, error } = await createClient().rpc('agentes_do_agente', {
    p_agente: agente,
    p_desde: desde(),
  });
  if (error) throw new Error(error.message);
  return lerAcoesDoAgente(data);
}
