'use client';

import { useEffect, useRef } from 'react';

import { Chip } from '@/components/ui/chip';

import type { NumeroDaFicha } from './numeros-da-ficha';

/**
 * A fileira dos números da ficha (15/12/2026): aparece só quando a ficha tem mais
 * de um número, e diz para qual deles a caixa de resposta escreve. Tocar troca o
 * número em foco (cabeçalho, faixa de concluída e resposta); as mensagens de
 * todos continuam juntas na linha do tempo. Ver `numeros-da-ficha.ts`.
 */
export function FileiraDeNumeros({
  numeros,
  emFoco,
  aoEscolher,
}: {
  numeros: readonly NumeroDaFicha[];
  emFoco: string | null;
  aoEscolher: (id: string) => void;
}) {
  const fileira = useRef<HTMLDivElement>(null);
  // No celular a fileira rola: o número em foco (o do aviso) fica à vista.
  // Só a fileira rola, na horizontal: `scrollIntoView` levaria a tela junto.
  useEffect(() => {
    const caixa = fileira.current;
    const ativo = caixa?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!caixa || !ativo) return;
    const fim = ativo.offsetLeft + ativo.offsetWidth;
    if (fim > caixa.scrollLeft + caixa.clientWidth) caixa.scrollLeft = fim - caixa.clientWidth + 12;
    else if (ativo.offsetLeft < caixa.scrollLeft) caixa.scrollLeft = ativo.offsetLeft - 12;
  }, [emFoco]);
  if (numeros.length < 2) return null;
  return (
    <div
      ref={fileira}
      role="group"
      aria-label="Números desta ficha"
      className="relative flex shrink-0 items-center gap-2 overflow-x-auto border-b px-3 py-2"
    >
      <span className="shrink-0 text-sm text-muted-foreground">Responder para</span>
      {numeros.map((n) => (
        <Chip key={n.id} ativo={n.id === emFoco} onClick={() => aoEscolher(n.id)}>
          {n.rotulo}
          {n.concluida ? <span className="font-normal opacity-70">· concluída</span> : null}
        </Chip>
      ))}
    </div>
  );
}
