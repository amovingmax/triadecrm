'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { toast } from 'sonner';

import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';

import { diaEHora } from './decisoes-da-ia';
import { lerGuardadas, type Guardada } from './resposta-guardada-leitura';

/**
 * A resposta guardada, na conversa (28/12/2026, só na Imova).
 *
 * Um admin respondeu a IA com a janela de 24 h fechada: a resposta espera e sai sozinha
 * quando o cliente escrever (`app.ia_decisao_soltar`). Quem abre a conversa precisa saber
 * que ela existe, para não escrever a mesma coisa, e um admin precisa poder tirar.
 */
export const CHAVE_DAS_GUARDADAS = ['conversas', 'resposta-guardada'] as const;

async function carregar(conversaId: string): Promise<Guardada[]> {
  const { data, error } = await createClient().rpc('ia_decisao_guardada', {
    p_conversation_id: conversaId,
  });
  if (error) throw new Error(error.message);
  return lerGuardadas(data);
}

async function cancelar(id: string): Promise<void> {
  const { data, error } = await createClient().rpc('ia_decisao_guardada_cancelar', { p_id: id });
  if (error) throw new Error('Não consegui cancelar agora. Confira a internet e tente de novo.');
  const r = data as { ok?: unknown; motivo?: unknown } | null;
  if (r?.ok === true) return;
  throw new Error(
    r?.motivo === 'ja_saiu'
      ? 'Tarde demais: esta resposta já saiu ou já foi cancelada.'
      : r?.motivo === 'sem_permissao'
        ? 'Só admin cancela a resposta guardada.'
        : 'Não consegui cancelar agora. Tente de novo.',
  );
}

/** As guardadas desta conversa e o "cancelar": o cartão e a gaveta da situação usam os dois. */
export function useRespostasGuardadas(conversaId: string) {
  const clientes = useQueryClient();
  const guardadas = useQuery({
    queryKey: [...CHAVE_DAS_GUARDADAS, conversaId],
    queryFn: () => carregar(conversaId),
    enabled: EMPRESA.modulos.iaQueAtende,
    staleTime: 15_000,
    // Só enquanto há uma esperando: ela some sozinha quando sai.
    refetchInterval: (c) => ((c.state.data?.length ?? 0) > 0 ? 15_000 : false),
  });
  const tirar = useMutation({
    mutationFn: cancelar,
    onSuccess: () => toast.success('Resposta cancelada.', { description: 'Ela não sai mais.' }),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não consegui cancelar agora.'),
    onSettled: () => void clientes.invalidateQueries({ queryKey: CHAVE_DAS_GUARDADAS }),
  });
  return { guardadas, tirar };
}

/** "De Ana, ontem às 15:38. Vale até 04/01." */
export function deQuemEAteQuando(g: Guardada, agora: number): string {
  return `${g.por === null ? 'Guardada' : `De ${g.por},`} ${diaEHora(g.guardadaEm, agora)}. Vale até ${diaEHora(g.valeAte, agora).replace(/^em /, '')}.`;
}

export function RespostaGuardada({ conversaId, nome }: { conversaId: string; nome: string }) {
  const { guardadas, tirar } = useRespostasGuardadas(conversaId);
  const lista = guardadas.data ?? [];
  if (lista.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {lista.map((g) => (
        <li
          key={g.id}
          className="rounded-xl bg-morno-fundo px-3 py-2 text-[13px] leading-snug text-morno-texto"
        >
          <p className="flex items-start gap-1.5 font-semibold">
            <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>Resposta guardada: sai sozinha quando {nome} escrever</span>
          </p>
          <p className="mt-1 break-words whitespace-pre-line text-foreground">“{g.texto}”</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs">
            <span>{deQuemEAteQuando(g, guardadas.dataUpdatedAt)}</span>
            {g.podeCancelar && (
              <button
                type="button"
                disabled={tirar.isPending}
                onClick={() => tirar.mutate(g.id)}
                className="toque inline-flex min-h-8 items-center rounded-md font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
              >
                Cancelar resposta
              </button>
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}
