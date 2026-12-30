import { createClient } from '@/lib/supabase/client';

import type { ChatAberto, ChatNaLista, JeitoDeEnviar } from './regras';

/** As leituras e escritas do Assistente Imova. Quem decide e envia é o banco. */

export const CHAVE_DOS_CHATS = ['assistente', 'chats'] as const;
export const chaveDoChat = (id: string) => ['assistente', 'chat', id] as const;

type Falha = { ok: false; motivo: string };

async function chamar<T>(
  funcao: string,
  argumentos: Record<string, unknown> = {},
): Promise<({ ok: true } & T) | Falha> {
  const { data, error } = await createClient().rpc(funcao, argumentos);
  if (error) return { ok: false, motivo: 'sem_conexao' };
  return data as ({ ok: true } & T) | Falha;
}

export async function carregarChats(): Promise<ChatNaLista[]> {
  const r = await chamar<{ conversas: ChatNaLista[] }>('assistente_conversas');
  if (!r.ok) throw new Error(r.motivo);
  return r.conversas;
}

export async function carregarChat(id: string): Promise<ChatAberto> {
  const r = await chamar<ChatAberto>('assistente_abrir', { p_conversa: id });
  if (!r.ok) throw new Error(r.motivo);
  return r;
}

export function pedir(p: { chat: string | null; texto: string; naTela: string | null }) {
  return chamar<{ conversa: string; pedido: number }>('assistente_pedir', {
    p_conversa: p.chat,
    p_texto: p.texto,
    p_aberta: p.naTela,
  });
}

export function enviarMensagem(p: {
  id: string;
  texto: string;
  jeito: JeitoDeEnviar;
  confirmo: boolean;
}) {
  return chamar<{ situacao: string }>('assistente_mensagem_enviar', {
    p_id: p.id,
    p_texto: p.texto,
    p_jeito: p.jeito,
    p_confirmo: p.confirmo,
  });
}

export function cancelarMensagem(id: string) {
  return chamar<Record<string, never>>('assistente_mensagem_cancelar', { p_id: id });
}
