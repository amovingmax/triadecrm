'use client';

import { useState } from 'react';
import { Handshake } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import { formatarDia } from './regras-do-cartao';
import type { Negocio } from './tipos';
import { rotuloDoVendido } from './vendido-frases';

/**
 * O imóvel vendido ou alugado (22/12/2026).
 *
 * "Vendido" não é "fora do ar": o dono pode manter no portal o anúncio de um
 * imóvel vendido, para continuar chamando gente para os outros. O que a marca
 * muda é dentro do CRM: ele sai das sugestões, dos lotes prontos e do "Precisa
 * de você". Desfaz no mesmo menu.
 */
export function SeloVendido({ em, negocio }: { em: string | null | undefined; negocio: Negocio }) {
  return (
    <span
      title={em ? `Marcado em ${formatarDia(em)}. Não é mais sugerido a ninguém.` : undefined}
      className="inline-flex h-6 items-center gap-1 rounded-full bg-foreground px-2.5 text-xs font-semibold whitespace-nowrap text-background"
    >
      <Handshake className="size-3.5" aria-hidden="true" />
      {rotuloDoVendido(negocio)}
    </span>
  );
}

export function DialogoVendido({
  aberto,
  aoFechar,
  codigo,
  negocio,
  noAr,
  ocupado,
  aoConfirmar,
}: {
  aberto: boolean;
  aoFechar: () => void;
  codigo: string;
  negocio: Negocio;
  /** Só pergunta do portal quando o anúncio está no ar pelo CRM. */
  noAr: boolean;
  ocupado: boolean;
  aoConfirmar: (tirarDoAr: boolean) => void;
}) {
  const [tirar, setTirar] = useState(true);
  return (
    <Dialog open={aberto} onOpenChange={(v) => (v ? undefined : aoFechar())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {codigo} foi {rotuloDoVendido(negocio).toLowerCase()}?
          </DialogTitle>
          <DialogDescription>
            O CRM para de sugerir este imóvel a clientes e tira os lotes dele. Dá para desfazer.
          </DialogDescription>
        </DialogHeader>
        {noAr ? (
          <fieldset className="flex flex-col gap-1" disabled={ocupado}>
            <legend className="mb-1 text-sm font-medium">E o anúncio no portal?</legend>
            {(
              [
                [true, 'Tirar do ar', 'Libera a vaga no plano do Canal Pro.'],
                [false, 'Manter no ar', 'Continua chamando gente que pode querer outro imóvel.'],
              ] as const
            ).map(([valor, rotulo, dica]) => (
              <label
                key={rotulo}
                className="toque flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
              >
                <input
                  type="radio"
                  name={`vendido-${codigo}`}
                  className="mt-1 size-4 shrink-0 accent-primary"
                  checked={tirar === valor}
                  onChange={() => setTirar(valor)}
                />
                <span className="flex flex-col">
                  <span className="text-sm font-medium">{rotulo}</span>
                  <span className="text-xs text-muted-foreground">{dica}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <p className="text-xs text-muted-foreground">
          A IA que atende também lê o Caderno: se ele ainda oferece este imóvel, atualize lá também.
        </p>
        <DialogFooter>
          <Button
            variant="outline"
            className="toque h-11 md:h-9"
            disabled={ocupado}
            onClick={aoFechar}
          >
            Cancelar
          </Button>
          <Button
            className="toque h-11 md:h-9"
            disabled={ocupado}
            onClick={() => aoConfirmar(noAr && tirar)}
          >
            {ocupado ? 'Marcando...' : 'Marcar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
