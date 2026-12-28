'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { createClient } from '@/lib/supabase/client';
import { EMPRESA } from '@/lib/empresa';
import { ESPERA_DA_RAJADA_MS } from '@/components/conversas/ritmo-do-eco';

import { esperaResposta } from './regras';
import type { ContaDoDirect, ConversaDoDirect, MensagemDoDirect } from './tipos';

/**
 * As leituras e os pedidos da aba Instagram, sob a RLS de quem entrou. Ler é direto
 * nas tabelas; escrever é só pelas funções `ig_*` e, para responder, pela Edge
 * Function `ig-enviar`, que é quem fala com a Meta.
 */

export const DIRECT_NA_EMPRESA: boolean = EMPRESA.modulos.directDoInstagram;

export const CHAVE_DO_DIRECT = ['instagram', 'lista'] as const;
export const chaveDoFioDoDirect = (id: string) => ['instagram', 'fio', id] as const;

/** Quantas mensagens o fio carrega: as mais recentes. */
export const TETO_DE_MENSAGENS = 300;
/** O eco avisa na hora; isto é a rede de segurança. */
const RITMO_MS = 60_000;

const COLUNAS_DA_CONVERSA =
  'id, username, nome, atendente_id, ultima_em, ultima_recebida_em, resumo, resumo_nosso, nao_lidas, nao_quer_em';
const COLUNAS_DA_MENSAGEM =
  'id, mid, parte, direcao, origem, tipo, situacao, texto, link, media_path, midia_tentativas, responde_a_mid, resposta_a_story, reacao, enviada_por, erro, anuncio, criada_em, editada_em, apagada_em';

function erroDaLeitura(error: { code?: string }): Error {
  return new Error(
    error.code === '42501' || error.code === 'PGRST301'
      ? 'Seu perfil não lê as mensagens do Instagram.'
      : 'Não deu para ler o Instagram. Confira a internet e tente de novo.',
  );
}

type LeituraDoDirect = {
  conta: ContaDoDirect | null;
  conversas: ConversaDoDirect[];
  lidaEm: number;
};

async function carregarDirect(): Promise<LeituraDoDirect> {
  const supabase = createClient();
  const [conta, conversas] = await Promise.all([
    supabase
      .from('ig_conta')
      .select('id, username, erro')
      .order('conectada_em', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('ig_conversas')
      .select(COLUNAS_DA_CONVERSA)
      .not('ultima_em', 'is', null)
      .order('ultima_em', { ascending: false })
      .limit(300),
  ]);
  const erro = conta.error ?? conversas.error;
  if (erro) throw erroDaLeitura(erro);
  return {
    conta: (conta.data as ContaDoDirect | null) ?? null,
    conversas: (conversas.data ?? []) as ConversaDoDirect[],
    lidaEm: Date.now(),
  };
}

function quantasEsperam(d: LeituraDoDirect): number | null {
  if (!d.conta) return null;
  const agora = new Date(d.lidaEm);
  return d.conversas.filter((c) => esperaResposta(c, agora)).length;
}

/** A lista e a conta. Desligado (KOMUNE), nada é perguntado ao banco. */
export function useDirect() {
  return useQuery({
    queryKey: CHAVE_DO_DIRECT,
    queryFn: carregarDirect,
    enabled: DIRECT_NA_EMPRESA,
    refetchInterval: RITMO_MS,
  });
}

/**
 * O número da pílula: quem espera resposta, ou `null` sem conta ligada. Só o número:
 * a tela de Conversas não se redesenha a cada leitura, só quando ele muda.
 */
export function useEsperamNoDirect(): number | null {
  const { data } = useQuery({
    queryKey: CHAVE_DO_DIRECT,
    queryFn: carregarDirect,
    enabled: DIRECT_NA_EMPRESA,
    refetchInterval: RITMO_MS,
    select: quantasEsperam,
  });
  return data ?? null;
}

export function useFioDoDirect(id: string) {
  return useQuery({
    queryKey: chaveDoFioDoDirect(id),
    queryFn: async (): Promise<MensagemDoDirect[]> => {
      const { data, error } = await createClient()
        .from('ig_mensagens')
        .select(COLUNAS_DA_MENSAGEM)
        .eq('conversa_id', id)
        .order('criada_em', { ascending: false })
        .limit(TETO_DE_MENSAGENS);
      if (error) throw erroDaLeitura(error);
      return ((data ?? []) as MensagemDoDirect[]).reverse();
    },
    refetchInterval: RITMO_MS,
  });
}

/**
 * O eco: chegou mensagem, a lista e o fio aberto se atualizam sozinhos. O evento só diz
 * "mudou"; quem busca é a consulta. Rajada vira uma busca só, e aba escondida espera a
 * pessoa voltar (o mesmo desenho de `grupos/eco-dos-grupos.ts`).
 */
export function useEcoDoDirect(ligado: boolean): void {
  const clientes = useQueryClient();
  useEffect(() => {
    if (!ligado) return;
    const supabase = createClient();
    let canal: ReturnType<typeof supabase.channel> | null = null;
    let relogio: number | null = null;
    let pendente = false;
    let desmontou = false;

    const resolver = () => {
      relogio = null;
      if (!pendente || document.hidden) return;
      pendente = false;
      void clientes.invalidateQueries({ queryKey: ['instagram'] });
    };
    const agendar = () => {
      pendente = true;
      if (!document.hidden && relogio === null)
        relogio = window.setTimeout(resolver, ESPERA_DA_RAJADA_MS);
    };
    void supabase.auth.getSession().then(() => {
      if (desmontou) return;
      canal = supabase.channel(`direct-ao-vivo-${crypto.randomUUID().slice(0, 8)}`);
      for (const table of ['ig_conversas', 'ig_mensagens']) {
        canal.on('postgres_changes', { event: '*', schema: 'public', table }, agendar);
      }
      canal.subscribe();
    });
    document.addEventListener('visibilitychange', resolver);
    return () => {
      desmontou = true;
      document.removeEventListener('visibilitychange', resolver);
      if (canal) void supabase.removeChannel(canal);
      if (relogio !== null) window.clearTimeout(relogio);
    };
  }, [ligado, clientes]);
}

/** O relógio da janela de 24 h: a tela se redesenha de minuto em minuto. */
export function useAgora(): Date {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setAgora(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return agora;
}

export async function marcarLidaNoDirect(id: string): Promise<void> {
  await createClient().rpc('ig_marcar_lida', { p_conversa: id });
}

export async function liberarEnvioNoDirect(id: string): Promise<void> {
  const { data, error } = await createClient().rpc('ig_liberar_envio', { p_conversa: id });
  if (error || (data as { ok?: boolean } | null)?.ok !== true) {
    throw new Error('Não deu para liberar agora. Tente de novo.');
  }
}

export class ErroDoDirect extends Error {
  constructor(
    mensagem: string,
    /** Pode ter saído: a linha fica no fio como "não confirmada" e o texto sai da caixa. */
    readonly podeTerSaido: boolean,
    /** O servidor respondeu: a próxima tentativa é um pedido novo. */
    readonly respondeu: boolean,
  ) {
    super(mensagem);
    this.name = 'ErroDoDirect';
  }
}

/** Manda a resposta. `pedidoId` repetido não manda duas vezes. */
export async function responderNoDirect(
  conversaId: string,
  texto: string,
  pedidoId: string,
): Promise<void> {
  const { data, error } = await createClient().functions.invoke('ig-enviar', {
    method: 'POST',
    body: { conversa_id: conversaId, texto, pedido_id: pedidoId },
  });
  if (!error) {
    // O mesmo pedido, repetido depois de uma queda, e a primeira tentativa falhou.
    if ((data as { ok?: boolean } | null)?.ok === false) {
      throw new ErroDoDirect('A mensagem não saiu. Mande de novo.', false, true);
    }
    return;
  }
  const resposta = (error as { context?: unknown }).context;
  if (resposta instanceof Response) {
    const corpo = (await resposta.json().catch(() => ({}))) as {
      mensagem?: string;
      codigo?: string;
    };
    throw new ErroDoDirect(
      corpo.mensagem ?? 'O Instagram não aceitou a mensagem.',
      corpo.codigo === 'sem_confirmacao',
      true,
    );
  }
  throw new ErroDoDirect('Sem conexão. Confira a internet e tente de novo.', false, false);
}

/** O endereço assinado do arquivo de uma mensagem, por 5 minutos. */
export async function urlDoArquivoDoDirect(mensagemId: string): Promise<string> {
  const r = await fetch('/api/instagram/midia-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mensagem_id: mensagemId }),
  });
  const corpo = (await r.json().catch(() => ({}))) as { ok?: boolean; url?: string };
  if (!r.ok || !corpo.ok || !corpo.url) throw new Error('arquivo');
  return corpo.url;
}
