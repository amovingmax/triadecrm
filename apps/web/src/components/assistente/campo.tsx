'use client';

import { ArrowUp, Square } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { useEhCelular } from '@/components/parceiros/usar-eh-celular';

import { assistente, useAssistente } from './loja';
import { TETO_DO_PEDIDO } from './regras';

/** O painel reconhece por aqui que o teclado aberto é o deste campo. */
export const ID_DO_CAMPO = 'pedido-ao-assistente';

/** O campo do pedido. Enter manda no computador; no celular, quem manda é a seta. */
export function CampoDoPedido({
  ocupado,
  foco,
  aoPedir,
  aoParar,
}: {
  ocupado: boolean;
  /** Muda para pedir o foco de volta (sugestão que só começa a frase). */
  foco: number;
  aoPedir: (texto: string) => void;
  /** Interrompe o pedido em curso. Nulo = não há o que parar. */
  aoParar: (() => void) | null;
}) {
  const texto = useAssistente((e) => e.texto);
  const ehCelular = useEhCelular();
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // No celular o teclado subindo sozinho esconderia as sugestões.
    if (foco === 0 && window.matchMedia('(max-width: 767px)').matches) return;
    const c = campo.current;
    c?.focus();
    c?.setSelectionRange(c.value.length, c.value.length);
  }, [foco]);

  const mandar = () => {
    const pedido = texto.trim();
    if (pedido !== '' && !ocupado) aoPedir(pedido);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        mandar();
      }}
      className="flex items-end gap-2 rounded-[30px] bg-muted p-1.5 has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-ring/60"
    >
      <label htmlFor={ID_DO_CAMPO} className="sr-only">
        Pedido ao Assistente
      </label>
      <textarea
        ref={campo}
        id={ID_DO_CAMPO}
        value={texto}
        rows={1}
        maxLength={TETO_DO_PEDIDO}
        placeholder="Escreva o seu pedido"
        enterKeyHint={ehCelular ? 'enter' : 'send'}
        onChange={(e) => assistente.escrever(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || ehCelular || e.nativeEvent.isComposing) return;
          e.preventDefault();
          mandar();
        }}
        // No celular o campo cresce até 30% do que sobra acima do teclado, como o da conversa.
        className="field-sizing-content max-h-40 min-h-12 max-md:max-h-[calc(var(--altura-visivel,100svh)*0.3)] flex-1 resize-none bg-transparent py-3 pr-1 pl-4 text-base leading-6 outline-none placeholder:text-muted-foreground"
      />
      {ocupado ? (
        <button
          type="button"
          aria-label="Parar"
          title="Parar"
          disabled={aoParar === null}
          onClick={() => aoParar?.()}
          className="toque flex size-12 shrink-0 items-center justify-center rounded-full bg-foreground text-background outline-none hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-45"
        >
          <Square className="size-4 fill-current" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="submit"
          aria-label="Mandar o pedido"
          disabled={texto.trim() === ''}
          className="toque flex size-12 shrink-0 items-center justify-center rounded-full bg-menta text-menta-tinta outline-none hover:brightness-95 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-45"
        >
          <ArrowUp className="size-5" aria-hidden="true" />
        </button>
      )}
    </form>
  );
}
