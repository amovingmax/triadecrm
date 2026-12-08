'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';

import type { RealtimeChannel } from '@supabase/supabase-js';

import { createClient } from '@/lib/supabase/client';
import { ESPERA_DA_RAJADA_MS, RITMO_SEM_ECO_MS } from '@/components/conversas/ritmo-do-eco';

/**
 * A tela Anúncios da Meta se atualiza sozinha (07/12/2026, pedido do dono: "quero que
 * atualize sozinha"). Mesmo desenho do eco de Conversas (`conversas/eco-do-banco.ts`):
 *
 * 1. **O socket acorda.** Escuta mensagem NOVA (`messages`, INSERT), mensagem COMPLETADA
 *    (`messages`, UPDATE) e mudança de conversa (`conversations`), que já estão no Realtime.
 *    Busca de novo quando chega mensagem com anúncio (é gente nova, ou alguém tocando de
 *    novo) ou quando mexe numa conversa que está na tela (situação, concluída, quem
 *    atende). O evento não monta nada: quem busca é o TanStack Query, pela mesma função do
 *    banco. A mensagem do WhatsApp entra em duas etapas na mesma transação: o INSERT só com
 *    o corpo e um UPDATE com os extras, onde vem o anúncio (`app.wa_entrada_completar`).
 *    Por isso o INSERT que chega pelo Realtime não traz o anúncio, e é o UPDATE que acorda
 *    a tela (08/12/2026: a 1ª pessoa de Pipa não aparecia). A pessoa já está na lista
 *    quando o evento chega, porque o gatilho que a registra roda nessa mesma transação.
 * 2. **Rajada vira uma busca só**, e aba escondida não busca: guarda e resolve ao voltar.
 * 3. **A sondagem garante.** A temperatura muda pelo Funil, que roda a cada minuto e não
 *    passa pelo Realtime; então a tela confere a cada minuto com o socket de pé, e a cada
 *    20 s sem ele (rede ou proxy que não deixam o socket subir).
 */

export type EstadoAoVivo = 'ligando' | 'ao_vivo' | 'sem_eco';

/** Com o socket de pé, a conferência fica no ritmo do Funil, que muda a temperatura. */
export const RITMO_COM_ECO_MS = 60_000;

export type TabelaAoVivo = 'messages' | 'conversations';

/** Mensagem que chegou tocando num anúncio da Meta (tem `conteudo.anuncio`). */
export function chegouPorAnuncio(registro: unknown): boolean {
  if (registro === null || typeof registro !== 'object') return false;
  const r = registro as { direction?: unknown; conteudo?: unknown };
  return (
    r.direction === 'in' &&
    r.conteudo !== null &&
    typeof r.conteudo === 'object' &&
    !Array.isArray(r.conteudo) &&
    'anuncio' in r.conteudo
  );
}

/** Se o registro que chegou pelo Realtime muda o que a tela mostra. Sem React no meio. */
export function mexeNaTela(
  tabela: TabelaAoVivo,
  registro: unknown,
  conversasNaTela: ReadonlySet<string>,
): boolean {
  if (registro === null || typeof registro !== 'object') return false;
  const r = registro as { id?: unknown; conversation_id?: unknown };
  if (tabela === 'conversations') return typeof r.id === 'string' && conversasNaTela.has(r.id);
  if (chegouPorAnuncio(registro)) return true;
  return typeof r.conversation_id === 'string' && conversasNaTela.has(r.conversation_id);
}

export function useAnunciosAoVivo(chave: QueryKey, conversasNaTela: ReadonlySet<string>): EstadoAoVivo {
  const clientes = useQueryClient();
  const [estado, setEstado] = useState<EstadoAoVivo>('ligando');

  // As conversas da tela mudam a cada busca; o canal não deve ser reassinado por isso.
  const naTela = useRef(conversasNaTela);
  const chaveAgora = useRef(chave);
  useEffect(() => {
    naTela.current = conversasNaTela;
    chaveAgora.current = chave;
  }, [conversasNaTela, chave]);

  const pendente = useRef(false);
  const relogio = useRef<number | null>(null);

  const resolver = useCallback(() => {
    if (relogio.current !== null) {
      window.clearTimeout(relogio.current);
      relogio.current = null;
    }
    if (!pendente.current) return;
    pendente.current = false;
    void clientes.invalidateQueries({ queryKey: chaveAgora.current });
  }, [clientes]);

  const agendar = useCallback(() => {
    pendente.current = true;
    if (document.hidden || relogio.current !== null) return;
    relogio.current = window.setTimeout(resolver, ESPERA_DA_RAJADA_MS);
  }, [resolver]);

  // ---------- 1. o socket ----------
  useEffect(() => {
    const supabase = createClient();
    let canal: RealtimeChannel | null = null;
    let desmontou = false;

    const ligar = async () => {
      // A sessão primeiro: assinar antes conecta só com a chave anônima, e a RLS não
      // entrega evento nenhum (ver `conversas/eco-do-banco.ts`).
      await supabase.auth.getSession();
      if (desmontou) return;

      const novo = supabase.channel(`anuncios-da-meta-${crypto.randomUUID().slice(0, 8)}`);
      novo.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        if (mexeNaTela('messages', payload.new, naTela.current)) agendar();
      });
      // A segunda etapa da mensagem: é aqui que o anúncio aparece. Só o anúncio conta;
      // o resto das mudanças de mensagem (lida, entregue) não muda a tela.
      novo.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (payload) => {
        if (chegouPorAnuncio(payload.new)) agendar();
      });
      novo.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, (payload) => {
        if (mexeNaTela('conversations', payload.new, naTela.current)) agendar();
      });
      novo.subscribe((status) => {
        if (!desmontou) setEstado(status === 'SUBSCRIBED' ? 'ao_vivo' : 'sem_eco');
      });
      canal = novo;
    };

    void ligar();
    return () => {
      desmontou = true;
      if (canal !== null) void supabase.removeChannel(canal);
      if (relogio.current !== null) window.clearTimeout(relogio.current);
      relogio.current = null;
    };
  }, [agendar]);

  // ---------- 2. voltar para a aba resolve o que ficou guardado ----------
  useEffect(() => {
    const aoVoltar = () => {
      if (!document.hidden) resolver();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [resolver]);

  // ---------- 3. a sondagem: a temperatura, e a reserva quando o socket não sobe ----------
  useEffect(() => {
    const id = window.setInterval(
      () => {
        // Escondida, só marca: busca quando a pessoa voltar.
        pendente.current = true;
        if (!document.hidden) resolver();
      },
      estado === 'ao_vivo' ? RITMO_COM_ECO_MS : RITMO_SEM_ECO_MS,
    );
    return () => window.clearInterval(id);
  }, [estado, resolver]);

  return estado;
}
