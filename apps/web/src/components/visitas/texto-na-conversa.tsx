'use client';

import { useCallback, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';

import { deixarNaCaixa } from '@/components/conversas/texto-digitado';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import type { TextoPronto } from './dias-de-visita';

/**
 * Leva um texto pronto (o convite, a confirmação) até a conversa do cliente, na caixa de
 * resposta, para a pessoa ler, mudar e enviar. Nada sai sozinho.
 *
 * Dois casos não cabem na caixa, e aí uma janela mostra o texto para copiar ou ler ao
 * telefone: a janela de 24 h fechada (o WhatsApp só aceita modelo) e a conversa que já
 * tem outro texto por enviar, que não se apaga.
 */
type Parado = TextoPronto & { cliente: string; porque: 'janela' | 'ocupada' };

export function useTextoNaConversa(usuarioId: string): {
  levar: (conversaId: string, cliente: string, pronto: TextoPronto) => void;
  janela: ReactNode;
} {
  const router = useRouter();
  const [parado, setParado] = useState<Parado | null>(null);

  const levar = useCallback(
    (conversaId: string, cliente: string, pronto: TextoPronto) => {
      if (!pronto.janelaAberta) {
        setParado({ ...pronto, cliente, porque: 'janela' });
        return;
      }
      if (!deixarNaCaixa(usuarioId, conversaId, pronto.texto)) {
        setParado({ ...pronto, cliente, porque: 'ocupada' });
        return;
      }
      toast('A mensagem está na caixa da conversa', { description: 'Leia, mude e envie.' });
      router.push(pronto.caminho);
    },
    [router, usuarioId],
  );

  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success('Texto copiado');
    } catch {
      toast.error('Não deu para copiar', { description: 'Selecione o texto e copie.' });
    }
  };

  return {
    levar,
    janela: (
      <Dialog open={parado !== null} onOpenChange={(a) => !a && setParado(null)}>
        {parado === null ? null : (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {parado.porque === 'janela'
                  ? `Ligue para ${parado.cliente}`
                  : `${parado.cliente}: já há um texto por enviar`}
              </DialogTitle>
              <DialogDescription>
                {parado.porque === 'janela'
                  ? 'A janela de 24 h fechou, e esta mensagem não chegaria pelo WhatsApp. Diga por telefone, ou mande um modelo pela conversa.'
                  : 'A caixa desta conversa tem um texto seu, e ele não foi apagado. Copie a mensagem e decida qual enviar.'}
              </DialogDescription>
            </DialogHeader>
            <p className="rounded-xl bg-muted px-3 py-2.5 text-sm select-text">{parado.texto}</p>
            <DialogFooter>
              <Button
                variant="outline"
                className="h-11 md:h-9"
                onClick={() => void copiar(parado.texto)}
              >
                <Copy aria-hidden="true" />
                Copiar
              </Button>
              <Link href={parado.caminho} className={buttonVariants({ className: 'h-11 md:h-9' })}>
                Abrir a conversa
              </Link>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    ),
  };
}
