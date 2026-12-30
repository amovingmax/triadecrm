'use client';

import { useEffect, useState } from 'react';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { createClient } from '@/lib/supabase/client';
import { esperaDesde } from '@/components/meu-dia/painel/formatos';

import { ESPERA_NA_EMPRESA } from './espera-da-conversa';

/**
 * "Já resolvi" (22/12/2026, só na Imova): quem espera resposta e foi atendido por
 * telefone ou pessoalmente sai da lista de espera (`public.espera_resolver`). Nada
 * é enviado ao cliente. Se ele escrever de novo, volta a esperar.
 */
const MOTIVO_DA_RECUSA: Record<string, string> = {
  sem_permissao: 'Você não tem permissão para marcar esta conversa.',
  nao_espera: 'Este cliente já não está esperando resposta.',
  nada_a_desfazer: 'Não deu para desfazer: a marca já saiu ou é de outra pessoa.',
  conversa_inexistente: 'Não achei esta conversa.',
};

/** A frase para a recusa do banco; a desconhecida não vira código na tela. */
export function fraseDaRecusa(motivo: unknown): string {
  return (
    (typeof motivo === 'string' ? MOTIVO_DA_RECUSA[motivo] : undefined) ??
    'Não consegui marcar agora. Tente de novo.'
  );
}

/** A espera já tem idade para o botão aparecer na conversa? Antes disso, é só responder. */
export function esperaPedeBotao(desde: string | null, agora: number): boolean {
  if (!desde) return false;
  const t = Date.parse(desde);
  return !Number.isNaN(t) && agora - t >= 60 * 60_000;
}

async function resolver(conversaId: string, desfazer: boolean): Promise<void> {
  const { data, error } = await createClient().rpc('espera_resolver', {
    p_conversa: conversaId,
    p_desfazer: desfazer,
  });
  if (error) throw new Error('Não consegui marcar agora. Confira a internet e tente de novo.');
  const r = data as { ok?: unknown; motivo?: unknown } | null;
  if (r?.ok !== true) throw new Error(fraseDaRecusa(r?.motivo));
}

export function useJaResolvi(conversaId: string, nome: string) {
  const clientes = useQueryClient();
  const acao = useMutation({
    mutationFn: (desfazer: boolean) => resolver(conversaId, desfazer),
    onSuccess: (_, desfazer) => {
      if (desfazer) {
        toast.success(`${nome} voltou para a lista de quem espera.`);
        return;
      }
      toast.success(`${nome} saiu da lista de quem espera.`, {
        description: 'Nada foi enviado. Se escrever de novo, volta para a lista.',
        action: { label: 'Desfazer', onClick: () => acao.mutate(true) },
      });
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : 'Não consegui marcar agora. Tente de novo.'),
    // Também no erro: "já não está esperando" quer dizer que a tela está velha.
    onSettled: () => {
      void clientes.invalidateQueries({ queryKey: ['meu-dia'] });
      void clientes.invalidateQueries({ queryKey: ['conversas'] });
    },
  });
  return acao;
}

export function BotaoJaResolvi({
  conversaId,
  nome,
  className,
}: {
  conversaId: string;
  nome: string;
  className?: string;
}) {
  const acao = useJaResolvi(conversaId, nome);
  return (
    <button
      type="button"
      disabled={acao.isPending}
      onClick={() => acao.mutate(false)}
      title="Falei com o cliente por fora do CRM. Tira da lista de quem espera, sem enviar nada."
      className={cn(
        'dedo toque inline-flex min-h-8 items-center gap-1 rounded-md text-[13px] font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60',
        className,
      )}
    >
      <Check className="size-4" aria-hidden="true" />
      Já resolvi<span className="sr-only"> com {nome}</span>
    </button>
  );
}

/**
 * A faixa na conversa, acima da caixa de resposta: o cliente espera há mais de uma
 * hora. Responder tira da espera sozinho; o botão é para quem falou por fora.
 */
export function FaixaDaEspera({
  conversaId,
  nome,
  desde,
}: {
  conversaId: string;
  nome: string;
  desde: string | null;
}) {
  // A hora anda sozinha: quem deixa a conversa aberta vê a faixa aparecer.
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (!ESPERA_NA_EMPRESA || !esperaPedeBotao(desde, agora)) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 px-1 text-[13px] text-wpp-suave">
      <span>{esperaDesde(desde, agora)}</span>
      <BotaoJaResolvi conversaId={conversaId} nome={nome} className="text-foreground" />
    </p>
  );
}
