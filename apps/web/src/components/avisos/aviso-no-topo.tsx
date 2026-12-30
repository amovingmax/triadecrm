'use client';

import { type LucideIcon, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * O aviso que espera um admin, na barra de cima (29/12/2026): as decisões para a IA e os
 * pedidos de visita. Eram cartões soltos no canto de baixo, por cima da tela, e em Conversas
 * cobriam a caixa de resposta e o botão de enviar. Pedido do dono: "Quero que ele seja
 * reposicionado para outro canto". Na barra ele ocupa lugar próprio e não cobre nada.
 *
 * - Só abre com o toque de quem usa. O que chega de novo faz o número pulsar; o som e a
 *   notificação do sistema continuam com quem vigia (`vigia-de-decisoes`, `vigia-de-visitas`).
 * - Fecha no X, no Esc e ao clicar fora. O painel fica montado enquanto houver aviso: a
 *   resposta que a pessoa estava escrevendo continua lá quando ela abre de novo.
 * - No celular, com uma conversa aberta, a conversa cobre a barra e o botão some junto.
 */
export function AvisoNoTopo({
  icone: Icone,
  rotulo,
  titulo,
  quantos,
  novo,
  calmo = false,
  jaAberto = false,
  aoAbrir,
  className,
  children,
}: {
  icone: LucideIcon;
  /** Uma palavra, ao lado do ícone no computador. */
  rotulo: string;
  /** A frase inteira: o título do painel e o nome do botão para o leitor de tela. */
  titulo: string;
  quantos: number;
  /** Chegou um que esta pessoa ainda não abriu. */
  novo: boolean;
  /** Nada a decidir agora (só esperando o cliente): o número perde a cor. */
  calmo?: boolean;
  /** Nasce aberto: é a continuação do que a pessoa acabou de fazer no painel. */
  jaAberto?: boolean;
  aoAbrir: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(jaAberto);
  const caixa = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const idDoPainel = useId();

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (e.target instanceof Node && !caixa.current?.contains(e.target)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // O Esc é deste painel: a conversa por baixo não fecha junto.
      e.stopPropagation();
      setAberto(false);
      botao.current?.focus();
    };
    document.addEventListener('pointerdown', fora, true);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', fora, true);
      document.removeEventListener('keydown', esc, true);
    };
  }, [aberto]);

  return (
    // No celular o painel vai de ponta a ponta, preso ao cabeçalho; no computador, ao botão.
    <div ref={caixa} data-aviso-no-topo className={cn('md:relative', className)}>
      <Button
        ref={botao}
        type="button"
        variant="outline"
        size="lg"
        // No celular é só o ícone de 44px com o número no ombro: a barra ainda leva a marca, a
        // busca, a troca de empresa e a conta.
        className="toque relative gap-1.5 rounded-full max-md:size-11 max-md:border-transparent max-md:bg-transparent max-md:px-0 md:h-9 md:px-3"
        aria-expanded={aberto}
        aria-controls={idDoPainel}
        aria-label={titulo}
        title={titulo}
        onClick={() => {
          if (!aberto) aoAbrir();
          setAberto(!aberto);
        }}
      >
        <Icone className="size-4" aria-hidden="true" />
        <span className="hidden text-[13px] font-medium lg:inline">{rotulo}</span>
        <span className="max-md:absolute max-md:top-0.5 max-md:right-0 md:relative">
          {novo && !aberto ? (
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-ping rounded-full bg-menta opacity-70 motion-reduce:hidden"
            />
          ) : null}
          <span
            className={cn(
              'numerico relative flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold',
              calmo ? 'bg-muted text-muted-foreground' : 'bg-menta text-menta-tinta',
            )}
          >
            {quantos}
          </span>
        </span>
      </Button>

      <section
        id={idDoPainel}
        // Com o teclado aberto, o painel toma a área que sobrou (`globals.css`).
        data-painel-do-topo=""
        hidden={!aberto}
        aria-label={titulo}
        // Abrir a conversa pelo cartão é sair daqui: o painel fecha para mostrá-la.
        onClick={(e) => {
          const emOutraAba = e.metaKey || e.ctrlKey || e.shiftKey;
          if (!emOutraAba && e.target instanceof Element && e.target.closest('a')) setAberto(false);
        }}
        className="sombra-base-forte absolute inset-x-3 top-[calc(100%+0.5rem)] overflow-hidden rounded-2xl border bg-card text-card-foreground md:inset-x-auto md:right-0 md:w-[25rem]"
      >
        <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-4">
          <Icone className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="min-w-0 flex-1 text-sm font-semibold">{titulo}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="toque size-11 text-muted-foreground md:size-9"
            aria-label="Fechar"
            onClick={() => setAberto(false)}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="max-h-[min(var(--altura-do-painel,70dvh),42rem)] space-y-2 overflow-y-auto overscroll-contain px-3 pb-3 max-md:[&_[data-slot=button][data-size=sm]]:h-auto max-md:[&_[data-slot=button][data-size=sm]]:min-h-11 max-md:[&_[data-slot=button][data-size=sm]]:py-1.5 max-md:[&_[data-slot=button][data-size=sm]]:text-sm max-md:[&_[data-slot=button][data-size=sm]]:leading-tight max-md:[&_[data-slot=button][data-size=sm]]:whitespace-normal">
          {children}
        </div>
      </section>
    </div>
  );
}
