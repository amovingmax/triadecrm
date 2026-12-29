'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ThumbsDown, ThumbsUp, UserX } from 'lucide-react';
import { toast } from 'sonner';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

import { dizerComoFoi, porQueNaoGravou, RESPOSTAS, type ResultadoDaVisita } from './como-foi';

const ICONE: Record<ResultadoDaVisita, typeof ThumbsUp> = {
  gostou: ThumbsUp,
  nao_gostou: ThumbsDown,
  nao_foi: UserX,
  remarcou: CalendarClock,
};

/**
 * Grava a resposta e avisa quem respondeu. Fora da janela porque a Agenda em "Dia em foco"
 * (29/12/2026) pergunta na própria ficha, com os mesmos quatro botões.
 */
export function useResponderComoFoi(taskId: string, aoGravar?: () => void) {
  const consultas = useQueryClient();
  const [gravando, setGravando] = useState<ResultadoDaVisita | null>(null);

  /** `true` quando ficou guardado. */
  const responder = async (resultado: ResultadoDaVisita, observacao = ''): Promise<boolean> => {
    setGravando(resultado);
    try {
      const r = await dizerComoFoi(taskId, resultado, observacao);
      if (!r.ok) {
        toast.error('Não deu para guardar', { description: porQueNaoGravou(r.motivo) });
        return false;
      }
      toast.success(
        'Resultado da visita guardado',
        r.proximoPasso === null ? {} : { description: `Na sua lista: ${r.proximoPasso}.` },
      );
      void consultas.invalidateQueries({ queryKey: ['meu-dia'] });
      aoGravar?.();
      return true;
    } catch (e) {
      toast.error('Não deu para guardar', {
        description: e instanceof Error ? e.message : 'Tente de novo.',
      });
      return false;
    } finally {
      setGravando(null);
    }
  };

  return { gravando, responder };
}

/**
 * "Como foi a visita?": um toque grava. A observação é opcional e vem antes dos botões
 * para poder ir junto. Aberta do Meu dia ("Para decidir") e da Agenda.
 */
export function JanelaComoFoi({
  taskId,
  cliente,
  detalhe,
  aoFechar,
  aoGravar,
}: {
  taskId: string;
  cliente: string;
  /** "visita de 09/12 às 15h00 · TE0002". */
  detalhe: string | null;
  aoFechar: () => void;
  aoGravar?: () => void;
}) {
  const [observacao, setObservacao] = useState('');
  const { gravando, responder: guardar } = useResponderComoFoi(taskId, aoGravar);

  const responder = async (resultado: ResultadoDaVisita) => {
    if (await guardar(resultado, observacao)) aoFechar();
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && gravando === null && aoFechar()}>
      <DialogContent
        className="sm:max-w-md"
        // Sem foco no campo: no celular o teclado subiria e cobriria as respostas.
        // O foco vai para a janela, para quem usa teclado ou leitor de tela.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Como foi a visita de {cliente}?</DialogTitle>
          <DialogDescription>
            {detalhe ? `${detalhe.charAt(0).toUpperCase()}${detalhe.slice(1)}. ` : ''}
            Nada é enviado ao cliente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="visita-observacao">O que o cliente disse (opcional)</Label>
          <textarea
            id="visita-observacao"
            value={observacao}
            maxLength={500}
            rows={2}
            onChange={(e) => setObservacao(e.target.value)}
            placeholder="Gostou da rua, achou longe da praia, quer parcelar…"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-base md:text-sm"
          />
        </div>

        <div className="flex flex-col gap-2">
          {RESPOSTAS.map(({ resultado, rotulo, explica }) => {
            const Icone = ICONE[resultado];
            return (
              <button
                key={resultado}
                type="button"
                disabled={gravando !== null}
                aria-busy={gravando === resultado}
                onClick={() => void responder(resultado)}
                className="toque flex min-h-11 w-full items-center gap-3 rounded-xl border border-input px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-2 disabled:opacity-60"
              >
                <Icone aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                <span className="flex flex-col">
                  <span className="text-[15px] font-medium">
                    {gravando === resultado ? 'Guardando…' : rotulo}
                  </span>
                  <span className="text-[13px] text-muted-foreground">{explica}</span>
                </span>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
