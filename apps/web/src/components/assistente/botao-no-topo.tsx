'use client';

import { AlvoImova } from '@/components/logo';
import { cn } from '@/lib/utils';

import { assistente, useAssistente } from './loja';

/**
 * O botão do Assistente no cabeçalho do CRM, em qualquer tela (30/12/2026). No celular é só o
 * alvo; do `lg` para cima leva o nome. Com o painel aberto, o mesmo botão fecha.
 */
export function BotaoDoAssistente({ className }: { className?: string }) {
  const aberto = useAssistente((e) => e.aberto);
  return (
    <button
      type="button"
      data-trilho=""
      aria-expanded={aberto}
      aria-label="Assistente Imova"
      title="Assistente Imova"
      onClick={() => assistente.alternar()}
      className={cn(
        'toque inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-full border border-transparent bg-sidebar text-sm dark:border-sidebar-muted-foreground/40 font-semibold text-sidebar-foreground outline-none hover:brightness-125 focus-visible:ring-3 focus-visible:ring-ring lg:w-auto lg:pr-4 lg:pl-3',
        className,
      )}
    >
      <AlvoImova className="size-5 shrink-0" />
      <span className="hidden lg:inline">Assistente</span>
    </button>
  );
}
