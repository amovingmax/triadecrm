'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { doInputLocal, paraInputLocal } from '@/components/registro/formatos';

import {
  diaDoRetorno,
  fraseDaRecusaDoRetorno,
  lerRetorno,
  type RetornoCombinado,
} from './retorno-combinado-dados';

const CHAVE = ['conversas', 'retorno-combinado'] as const;

async function pedir(funcao: string, argumentos: Record<string, unknown>): Promise<void> {
  const { data, error } = await createClient().rpc(funcao, argumentos);
  if (error) throw new Error('Não consegui gravar agora. Confira a internet e tente de novo.');
  if ((data as { ok?: unknown } | null)?.ok !== true) {
    throw new Error(fraseDaRecusaDoRetorno(data, new Date()));
  }
}

/** O retorno marcado desta conversa (ou nenhum), com o mudar e o cancelar. */
export function useRetornoCombinado(conversaId: string) {
  const clientes = useQueryClient();
  const retorno = useQuery({
    queryKey: [...CHAVE, conversaId],
    queryFn: async () => {
      const { data, error } = await createClient().rpc('ia_retorno_da_conversa', {
        p_conversation_id: conversaId,
      });
      if (error) throw new Error(error.message);
      return lerRetorno(data);
    },
    enabled: EMPRESA.modulos.iaQueAtende,
    staleTime: 60_000,
    // Marcado, ele some sozinho quando a mensagem sai.
    refetchInterval: (c) => (c.state.data ? 60_000 : false),
  });
  const depois = () => void clientes.invalidateQueries({ queryKey: ['conversas'] });
  const falhou = (e: Error) => toast.error(e.message);
  const cancelar = useMutation({
    mutationFn: (id: string) => pedir('ia_retorno_cancelar', { p_id: id }),
    onSuccess: () =>
      toast.success('A IA não chama mais nesse dia.', {
        description: 'O retorno combinado ficou com a equipe.',
      }),
    onError: falhou,
    onSettled: depois,
  });
  const mudar = useMutation({
    mutationFn: ({ id, quando }: { id: string; quando: string }) =>
      pedir('ia_retorno_mudar', { p_id: id, p_quando: quando }),
    onSuccess: (_, { quando }) => toast.success(`A IA chama ${diaDoRetorno(quando, new Date())}.`),
    onError: falhou,
    onSettled: depois,
  });
  return { retorno, cancelar, mudar };
}

/** Outro dia ou outra hora para a IA chamar. */
export function MudarRetorno({
  retorno,
  mudar,
  aoFechar,
}: {
  retorno: RetornoCombinado;
  mudar: ReturnType<typeof useRetornoCombinado>['mudar'];
  aoFechar: () => void;
}) {
  const [valor, setValor] = useState(() => paraInputLocal(retorno.quando));
  const quando = doInputLocal(valor);
  return (
    <Dialog open onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="sm:max-w-sm">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            if (quando) mudar.mutate({ id: retorno.id, quando }, { onSuccess: aoFechar });
          }}
        >
          <DialogHeader>
            <DialogTitle>Quando a IA chama</DialogTitle>
            <DialogDescription>
              Ela manda a saudação nesse dia e continua o atendimento quando o cliente responder.
            </DialogDescription>
          </DialogHeader>
          <label className="block space-y-1.5 text-xs font-semibold text-muted-foreground">
            Dia e hora
            <Input
              type="datetime-local"
              value={valor}
              min={paraInputLocal(null)}
              onChange={(e) => setValor(e.target.value)}
              className="numerico h-11 font-normal text-foreground md:h-9"
            />
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={aoFechar}
              className="toque h-11 md:h-9"
            >
              Voltar
            </Button>
            <Button
              type="submit"
              disabled={!quando || mudar.isPending}
              className="toque h-11 md:h-9"
            >
              {mudar.isPending ? 'Gravando...' : 'Mudar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
