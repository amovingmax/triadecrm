import { AlvoImova } from '@/components/logo';
import { cn } from '@/lib/utils';

/** O rosto do Assistente: o alvo laranja do logo sobre o petróleo. */
export function RostoDoAssistente({ className }: { className?: string }) {
  return (
    <span
      data-trilho=""
      aria-hidden="true"
      className={cn('flex shrink-0 items-center justify-center rounded-full bg-sidebar', className)}
    >
      <AlvoImova className="size-[56%]" />
    </span>
  );
}
