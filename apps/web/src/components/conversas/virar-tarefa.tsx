'use client';

import { useState } from 'react';
import { ListTodo } from 'lucide-react';
import { toast } from 'sonner';

import { createClient } from '@/lib/supabase/client';
import { excluirTarefa } from '@/components/exclusao/acoes';

/**
 * "Virar tarefa" (Fase 3): o que a pessoa pediu na mensagem vira tarefa minha,
 * para o próximo dia útil às 9h, com o texto dela no título. Um toque; a data
 * e o texto se ajustam depois, no Meu dia. Um toque também por engano, com o
 * botão embaixo de cada balão: o aviso traz o "Desfazer" (30/12/2026).
 */
export function VirarTarefa({ mensagemId }: { mensagemId: string }) {
  const [feito, setFeito] = useState(false);
  const [indo, setIndo] = useState(false);

  async function virar() {
    setIndo(true);
    const { data, error } = await createClient().rpc('virar_tarefa', { p_message_id: mensagemId });
    setIndo(false);
    const r = data as { ok?: boolean; task_id?: string } | null;
    if (error || !r?.ok) {
      toast.error('Não virou tarefa.');
      return;
    }
    setFeito(true);
    toast.success('Virou tarefa sua, para o próximo dia útil às 9h.', {
      description: 'Ajuste a data no Meu dia, se precisar.',
      duration: 8_000,
      action: r.task_id
        ? { label: 'Desfazer', onClick: () => void desfazer(r.task_id!) }
        : undefined,
    });
  }

  async function desfazer(tarefaId: string) {
    const r = await excluirTarefa(tarefaId, 'Virou tarefa por engano, na conversa');
    if (!r.ok) {
      toast.error('Não deu para desfazer.', { description: 'A tarefa continua no Meu dia.' });
      return;
    }
    setFeito(false);
    toast.success('Desfeito: a tarefa saiu do Meu dia.');
  }

  // A pílula é pequena para não pesar embaixo de cada balão, mas o dedo acerta
  // uma área de ~33 px de altura: o `after` estende o toque 8 px para cima e
  // para baixo sem mudar o desenho nem o espaço entre os balões.
  return (
    <button
      type="button"
      disabled={feito || indo}
      onClick={() => void virar()}
      className="relative ml-auto inline-flex items-center gap-1 rounded px-1 text-[11px] text-muted-foreground after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] hover:text-foreground disabled:opacity-60"
    >
      <ListTodo className="size-3" aria-hidden="true" />
      {feito ? 'Virou tarefa' : 'Virar tarefa'}
    </button>
  );
}
