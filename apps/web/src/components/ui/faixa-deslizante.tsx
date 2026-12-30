'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

/**
 * Uma linha de chips (ou etapas, ou abas) que rola de lado quando não cabe, em vez
 * de quebrar em duas ou três linhas e empurrar o conteúdo para baixo da dobra
 * (protótipo responsivo da Imova, 24/11/2026). O esmaecido na borda diz que há
 * mais; com `sangria` a linha vai até a borda da página.
 *
 * O item ativo (`aria-pressed`, `aria-selected` ou `aria-current`) fica à vista: ao
 * montar e a cada troca de `ativo`, a faixa rola só o necessário. Não é
 * `scrollIntoView`, que também rolaria a página na vertical.
 *
 * As setas (14/12/2026): com mouse, a faixa só rolava de lado no trackpad do Mac
 * (ou com Shift + roda). Agora, quando há algo escondido de um lado, aparece uma
 * seta nesse lado; um clique leva a faixa adiante quase uma largura inteira. Só
 * em aparelho com mouse (`hover` e ponteiro fino): no celular o dedo já arrasta.
 */
export function FaixaDeslizante({
  rotulo,
  ativo,
  sangria = false,
  className,
  children,
}: {
  /** O nome do grupo para o leitor de tela ("Situação", "Etapa"). */
  rotulo: string;
  /** Muda quando o item ativo muda; serve só para trazê-lo à vista. */
  ativo?: string | number | null;
  /** Vai até a borda da página (anula a margem do conteúdo). */
  sangria?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const faixa = useRef<HTMLDivElement>(null);
  const [lados, setLados] = useState({ antes: false, depois: false });

  /** Depois que a pessoa arrasta a faixa, ela é que manda; até a próxima troca de item. */
  const arrastada = useRef(false);

  const trazerOAtivo = useCallback(() => {
    const trilho = faixa.current;
    if (!trilho || trilho.scrollWidth <= trilho.clientWidth) return;
    const item = trilho.querySelector<HTMLElement>(
      '[aria-pressed="true"], [aria-selected="true"], [aria-current="true"], [aria-current="page"]',
    );
    if (!item) return;
    const t = trilho.getBoundingClientRect();
    const a = item.getBoundingClientRect();
    const folga = 24;
    if (a.left < t.left + folga) trilho.scrollLeft -= t.left - a.left + folga;
    else if (a.right > t.right - folga) trilho.scrollLeft += a.right - t.right + folga;
  }, []);

  useEffect(() => {
    arrastada.current = false;
    trazerOAtivo();
  }, [ativo, trazerOAtivo]);

  // O que está escondido de cada lado: muda ao rolar, ao mudar a largura da tela
  // e quando entram ou saem itens (a contagem que chega depois, o escopo de
  // Conversas que só aparece com a lista carregada).
  const medir = useCallback(() => {
    const trilho = faixa.current;
    if (!trilho) return;
    const antes = trilho.scrollLeft > 1;
    const depois = trilho.scrollLeft + trilho.clientWidth < trilho.scrollWidth - 1;
    setLados((l) => (l.antes === antes && l.depois === depois ? l : { antes, depois }));
  }, []);

  useEffect(() => {
    const trilho = faixa.current;
    if (!trilho) return;
    medir();
    trilho.addEventListener('scroll', medir, { passive: true });
    const tamanho = new ResizeObserver(medir);
    tamanho.observe(trilho);
    // A contagem que chega depois alarga os itens e empurrava o escolhido para fora da vista.
    const itens = new MutationObserver(() => {
      if (!arrastada.current) trazerOAtivo();
      medir();
    });
    const aoArrastar = () => {
      arrastada.current = true;
    };
    trilho.addEventListener('touchmove', aoArrastar, { passive: true });
    trilho.addEventListener('wheel', aoArrastar, { passive: true });
    itens.observe(trilho, { childList: true, subtree: true, characterData: true });
    return () => {
      trilho.removeEventListener('scroll', medir);
      trilho.removeEventListener('touchmove', aoArrastar);
      trilho.removeEventListener('wheel', aoArrastar);
      tamanho.disconnect();
      itens.disconnect();
    };
  }, [medir, trazerOAtivo]);

  const rolar = (sentido: 1 | -1) => {
    const trilho = faixa.current;
    if (!trilho) return;
    arrastada.current = true;
    const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    trilho.scrollBy({
      left: sentido * Math.max(trilho.clientWidth * 0.75, 120),
      behavior: suave ? 'smooth' : 'auto',
    });
  };

  return (
    <div className={cn('relative min-w-0', className)}>
      <div
        ref={faixa}
        role="group"
        aria-label={rotulo}
        data-antes={lados.antes ? 'sim' : 'nao'}
        data-depois={lados.depois ? 'sim' : 'nao'}
        className={cn('faixa-deslizante', sangria && 'faixa-sangria')}
      >
        {children}
      </div>
      {lados.antes ? (
        <SetaDaFaixa lado="antes" sangria={sangria} aoClicar={() => rolar(-1)} />
      ) : null}
      {lados.depois ? (
        <SetaDaFaixa lado="depois" sangria={sangria} aoClicar={() => rolar(1)} />
      ) : null}
    </div>
  );
}

/**
 * A seta de um lado da faixa. Fica fora da ordem do Tab e escondida do leitor de
 * tela: quem navega pelo teclado já anda item por item, e a faixa traz à vista o
 * item com foco.
 */
function SetaDaFaixa({
  lado,
  sangria,
  aoClicar,
}: {
  lado: 'antes' | 'depois';
  sangria: boolean;
  aoClicar: () => void;
}) {
  const Icone = lado === 'antes' ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      title={lado === 'antes' ? 'Ver os anteriores' : 'Ver os próximos'}
      onClick={aoClicar}
      className={cn(
        'absolute top-1/2 z-10 hidden size-9 -translate-y-1/2 place-items-center rounded-full border border-border bg-card text-foreground shadow-md transition-colors hover:bg-muted',
        '[@media(hover:hover)_and_(pointer:fine)]:grid',
        lado === 'antes'
          ? sangria
            ? '-left-2 md:-left-3'
            : 'left-0'
          : sangria
            ? '-right-2 md:-right-3'
            : 'right-0',
      )}
    >
      <Icone className="size-5" strokeWidth={2.25} />
    </button>
  );
}
