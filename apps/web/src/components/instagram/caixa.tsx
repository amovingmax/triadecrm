'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { SendHorizontal } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';

import { ErroDoDirect, responderNoDirect } from './dados';
import { bytesDoTexto, TETO_EM_BYTES } from './regras';

/** Até onde a caixa cresce sozinha antes de rolar. */
const ALTURA_MAXIMA = 160;

/**
 * A caixa de escrever do direct: só texto nesta versão. O texto só sai da caixa quando
 * o Instagram respondeu; o mesmo pedido repetido (queda de internet) leva o mesmo
 * número e não vira duas mensagens.
 */
export function CaixaDoDirect({ conversaId, nome }: { conversaId: string; nome: string }) {
  const clientes = useQueryClient();
  const [texto, setTexto] = useState('');
  const caixa = useRef<HTMLTextAreaElement>(null);
  const pedido = useRef<{ texto: string; id: string } | null>(null);

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, ALTURA_MAXIMA)}px`;
  }, [texto]);

  const limpo = texto.trim();
  const bytes = bytesDoTexto(limpo);
  const longo = bytes > TETO_EM_BYTES;

  const enviar = useMutation({
    mutationFn: async (oQue: string) => {
      if (pedido.current?.texto !== oQue) pedido.current = { texto: oQue, id: crypto.randomUUID() };
      await responderNoDirect(conversaId, oQue, pedido.current.id);
    },
    onSuccess: () => {
      pedido.current = null;
      setTexto('');
    },
    onError: (e: Error) => {
      if (e instanceof ErroDoDirect) {
        if (e.respondeu) pedido.current = null;
        if (e.podeTerSaido) setTexto('');
      }
      toast.error(e instanceof ErroDoDirect && e.podeTerSaido ? 'Sem confirmação.' : 'Não saiu.', {
        description: e.message,
      });
    },
    onSettled: () => clientes.invalidateQueries({ queryKey: ['instagram'] }),
  });

  const pode = !enviar.isPending && !longo && limpo !== '';
  const mandar = () => {
    if (pode) enviar.mutate(limpo);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        mandar();
      }}
    >
      <div className="flex items-end gap-2">
        <label htmlFor="resposta" className="sr-only">
          Responder {nome} no Instagram
        </label>
        <textarea
          id="resposta"
          ref={caixa}
          value={texto}
          rows={1}
          // Travada só para escrita: perder o foco fecharia o teclado do celular.
          readOnly={enviar.isPending}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            // No celular o Enter do teclado é quebra de linha.
            if (window.matchMedia?.('(pointer: coarse)').matches) return;
            e.preventDefault();
            mandar();
          }}
          placeholder="Mensagem"
          className="min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-wpp-linha bg-wpp-campo px-4 py-2.5 text-base leading-snug outline-none placeholder:text-wpp-suave focus-visible:ring-3 focus-visible:ring-ring/50 md:text-[15px]"
        />
        <button
          type="submit"
          disabled={!pode}
          className="toque flex size-11 shrink-0 items-center justify-center rounded-full bg-menta text-menta-tinta outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40"
        >
          <SendHorizontal className="size-5" aria-hidden="true" />
          <span className="sr-only">Mandar no Instagram</span>
        </button>
      </div>
      {bytes > TETO_EM_BYTES * 0.8 ? (
        <p className={cn('px-4 pt-1 text-xs text-wpp-suave', longo && 'text-destructive-texto')}>
          {longo
            ? 'Passou do tamanho que o Instagram aceita. Divida em duas.'
            : 'Quase no tamanho máximo do Instagram.'}
        </p>
      ) : null}
    </form>
  );
}
