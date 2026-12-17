'use client';

import { useId } from 'react';
import { Check } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import {
  type Bloco,
  type FichaDoAnuncio,
  marcarOpcao,
  type Pergunta,
  perguntasDoBloco,
  respondida,
} from './perguntas-do-cliente';
import type { Negocio } from './tipos';

/**
 * Os campos da ficha do que o cliente pergunta (17/12/2026), um bloco por vez:
 * o editor põe cada bloco na seção dele (Valores, Endereço) ou numa seção
 * própria (o imóvel, a situação, o aluguel). Escolha vira botão, como em
 * Características; o resto é campo de escrever.
 */
export function CamposDaFicha({
  bloco,
  tipo,
  negocio,
  ficha,
  aoMudar,
}: {
  bloco: Bloco;
  tipo: string;
  negocio: Negocio;
  ficha: FichaDoAnuncio;
  aoMudar: (chave: string, valor: string | string[]) => void;
}) {
  const perguntas = perguntasDoBloco(bloco, tipo, negocio);
  if (perguntas.length === 0) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {perguntas.map((p) => (
        <CampoDaFicha
          key={p.chave}
          pergunta={p}
          valor={ficha[p.chave]}
          aoMudar={(v) => aoMudar(p.chave, v)}
        />
      ))}
    </div>
  );
}

function CampoDaFicha({
  pergunta: p,
  valor,
  aoMudar,
}: {
  pergunta: Pergunta;
  valor: string | string[] | undefined;
  aoMudar: (v: string | string[]) => void;
}) {
  const id = useId();
  const escolha = p.forma === 'uma' || p.forma === 'varias';
  const larga = p.forma === 'varias' || (p.opcoes?.length ?? 0) > 3;
  const dica = p.dica ? (
    <p id={`${id}-dica`} className="text-xs text-muted-foreground">
      {p.dica}
    </p>
  ) : null;

  if (!escolha) {
    return (
      <div id={`pergunta-${p.chave}`} className="flex min-w-0 scroll-mt-4 flex-col gap-1.5">
        <Label htmlFor={id}>{p.rotulo}</Label>
        <Input
          id={id}
          inputMode={p.forma === 'numero' ? 'numeric' : undefined}
          placeholder={p.exemplo}
          value={typeof valor === 'string' ? valor : ''}
          onChange={(e) => aoMudar(e.target.value)}
          aria-describedby={p.dica ? `${id}-dica` : undefined}
          className="h-11 md:h-9"
          maxLength={p.forma === 'numero' ? 30 : 500}
        />
        {dica}
      </div>
    );
  }

  return (
    <div
      id={`pergunta-${p.chave}`}
      className={cn('flex min-w-0 scroll-mt-4 flex-col gap-1.5', larga && 'sm:col-span-2')}
    >
      <p id={`${id}-rotulo`} className="text-sm leading-none font-medium">
        {p.rotulo}
      </p>
      <div
        role="group"
        aria-labelledby={`${id}-rotulo`}
        aria-describedby={p.dica ? `${id}-dica` : undefined}
        className="flex flex-wrap gap-2"
      >
        {(p.opcoes ?? []).map((o) => {
          const marcada = Array.isArray(valor) ? valor.includes(o) : valor === o;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={marcada}
              onClick={() => aoMudar(marcarOpcao(valor, p.forma, o))}
              className={cn(
                'toque h-11 rounded-full border px-3.5 text-sm transition-colors md:h-8',
                'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50',
                marcada
                  ? 'border-transparent bg-foreground text-background'
                  : 'border-hairline text-muted-foreground hover:text-foreground',
              )}
            >
              {o}
            </button>
          );
        })}
      </div>
      {dica}
    </div>
  );
}

/** Uma linha do painel: a pergunta curta, se já tem resposta e como chegar ao campo. */
export type LinhaDoPainel = { curta: string; feita: boolean; ir: () => void };

/** As linhas das perguntas da ficha, para juntar às dos campos de sempre. */
export function linhasDaFicha(perguntas: Pergunta[], ficha: FichaDoAnuncio): LinhaDoPainel[] {
  return perguntas
    .filter((p) => p.curta)
    .map((p) => ({
      curta: p.curta!,
      feita: respondida(ficha[p.chave]),
      ir: () => {
        const el = document.getElementById(`pergunta-${p.chave}`);
        if (!el) return;
        el.scrollIntoView({ block: 'center' });
        el.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
      },
    }));
}

/**
 * O cartão "O que o cliente vai perguntar": quantas já têm resposta e quais
 * faltam. Clicar leva ao campo. Não trava nada: o anúncio vai ao ar sem elas.
 */
export function PainelDoCliente({ linhas }: { linhas: LinhaDoPainel[] }) {
  const feitas = linhas.filter((l) => l.feita).length;
  const parte = linhas.length ? Math.round((feitas / linhas.length) * 100) : 0;
  return (
    <div className="sombra-base flex flex-col gap-3 rounded-xl bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-medium">O que o cliente vai perguntar</h2>
        <p className="text-xs text-muted-foreground numerico">
          {feitas} de {linhas.length} com resposta
        </p>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Perguntas com resposta"
        aria-valuemin={0}
        aria-valuemax={linhas.length}
        aria-valuenow={feitas}
      >
        <div className="h-full rounded-full bg-menta" style={{ width: `${parte}%` }} />
      </div>
      <ul className="flex flex-col">
        {linhas.map((l) => (
          <li key={l.curta}>
            <button
              type="button"
              onClick={l.ir}
              className={cn(
                'toque flex min-h-11 w-full items-center gap-2.5 rounded-lg px-1.5 text-left text-sm hover:bg-muted md:min-h-8',
                'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                l.feita ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-4.5 shrink-0 items-center justify-center rounded-full',
                  l.feita ? 'bg-menta text-menta-tinta' : 'border-[1.5px] border-grafite-450',
                )}
              >
                {l.feita ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              <span>{l.curta}</span>
              <span className="sr-only">{l.feita ? ', com resposta' : ', sem resposta'}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Clique numa pergunta para ir ao campo. O anúncio vai ao ar sem elas; com elas, a equipe
        responde o cliente na hora.
      </p>
    </div>
  );
}
