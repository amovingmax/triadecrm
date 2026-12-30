'use client';

import { AlvoImova } from '@/components/logo';
import { Button } from '@/components/ui/button';

import { assistente, useAssistente } from './loja';

/**
 * A entrada do Assistente dentro da conversa, na folha do "⋯". No celular a conversa cobre o
 * cabeçalho do CRM, e o botão de lá não aparece. Para quem não é admin, não desenha nada.
 */
export function PedirAoAssistente({ aoAbrir }: { aoAbrir: () => void }) {
  const disponivel = useAssistente((e) => e.disponivel);
  if (!disponivel) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className="toque h-11 w-full gap-2 text-sm md:hidden"
      onClick={() => {
        aoAbrir();
        assistente.abrir();
      }}
    >
      <AlvoImova className="size-5" />
      Pedir ao Assistente
    </Button>
  );
}
