'use client';

import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

/**
 * A explicação do alto da tela, em duas linhas no celular (30/12/2026).
 *
 * Em Leads, Oportunidades, Temperatura e Vantagens a explicação tomava de cinco a sete linhas de
 * 390px, e a lista de trabalho começava depois da primeira tela. Agora mostra o começo e "Ler
 * mais", que só aparece quando há mais o que ler. Do `md` para cima nada muda.
 */
export function TextoQueRecolhe({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const texto = useRef<HTMLParagraphElement>(null);
  const [aberto, setAberto] = useState(false);
  const [corta, setCorta] = useState(false);

  useEffect(() => {
    const p = texto.current;
    if (!p || aberto || typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(() => setCorta(p.scrollHeight > p.clientHeight + 1));
    observador.observe(p);
    return () => observador.disconnect();
  }, [aberto]);

  return (
    <div className="max-w-2xl">
      <p
        ref={texto}
        className={cn('text-sm text-muted-foreground', !aberto && 'max-md:line-clamp-2', className)}
      >
        {children}
      </p>
      {corta || aberto ? (
        <button
          type="button"
          aria-expanded={aberto}
          onClick={() => setAberto((a) => !a)}
          className="dedo toque -mb-1 inline-flex min-h-8 items-center text-[13px] font-semibold text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:hidden"
        >
          {aberto ? 'Ler menos' : 'Ler mais'}
        </button>
      ) : null}
    </div>
  );
}
