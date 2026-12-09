'use client';

import { CalendarClock, Check, CircleCheck, CirclePause, CircleX, Trophy, UserX } from 'lucide-react';

import { cn } from '@/lib/utils';

import {
  chaveDoCompromisso,
  compararCompromissos,
  diaDoInstante,
  diasDaSemana,
  ehFimDeSemana,
  faixaDeHoras,
  numeroDoDia,
  rotuloDiaPorExtenso,
  rotuloSemanaCurto,
  type Compromisso,
  type Dia,
} from './tipos';

/**
 * A semana inteira de relance: sete colunas no desktop, sete blocos empilhados no
 * celular. Não é uma segunda agenda, é o índice da primeira — cada dia leva para a
 * lista daquele dia, onde estão as ações.
 *
 * Cada linha mostra o essencial para decidir onde tocar: a barra térmica, a hora
 * quando ela é hora combinada, e o nome. O resto (etapa, bairro, botões) mora na
 * visão de dia, porque numa coluna de 180px seria ilegível.
 */
export function VisaoDaSemana({
  inicio,
  itens,
  hoje,
  aoIrParaDia,
}: {
  inicio: Dia;
  itens: readonly Compromisso[];
  hoje: Dia;
  aoIrParaDia: (dia: Dia) => void;
}) {
  const dias = diasDaSemana(inicio);
  const porDia = new Map<Dia, Compromisso[]>();
  for (const item of [...itens].sort(compararCompromissos)) {
    const dia = diaDoInstante(item.quando);
    const atual = porDia.get(dia);
    if (atual) atual.push(item);
    else porDia.set(dia, [item]);
  }

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-7 md:gap-2">
      {dias.map((dia) => {
        const doDia = porDia.get(dia) ?? [];
        // A contagem é de ABERTOS, a mesma da tira de navegação e do cabeçalho: um dia
        // cujo único compromisso já foi registrado não pode aparecer como "1 a fazer".
        const abertos = doDia.filter((c) => !c.concluido).length;
        return (
          <section
            key={dia}
            className={cn(
              'flex min-w-0 flex-col sombra-base rounded-xl bg-card md:min-h-40',
              ehFimDeSemana(dia) && doDia.length === 0 && 'opacity-60',
            )}
          >
            <button
              type="button"
              onClick={() => aoIrParaDia(dia)}
              className="toque flex items-baseline gap-1.5 rounded-t-xl border-b border-hairline px-2.5 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="text-xs text-muted-foreground">{rotuloSemanaCurto(dia)}</span>
              <span
                className={cn('numerico text-sm font-medium', dia === hoje && 'underline')}
                title={dia === hoje ? 'Hoje' : undefined}
              >
                {numeroDoDia(dia)}
              </span>
              <span className="sr-only">Abrir {rotuloDiaPorExtenso(dia)}</span>
              {abertos > 0 ? (
                <span className="numerico ml-auto text-xs text-muted-foreground">{abertos}</span>
              ) : null}
            </button>

            {doDia.length === 0 ? (
              <p className="px-2.5 py-3 text-xs text-muted-foreground">Sem compromisso</p>
            ) : (
              <ul className="flex flex-col">
                {doDia.map((c) => (
                  <li
                    key={chaveDoCompromisso(c)}
                    className={cn(
                      'flex items-center gap-2 border-b border-hairline px-2.5 py-2 last:border-b-0',
                      c.concluido && !c.resultado && 'opacity-60',
                    )}
                  >
                    {c.natureza === 'marcado' ? (
                      <span className="numerico shrink-0 text-xs font-medium">
                        {faixaDeHoras(c)}
                      </span>
                    ) : null}
                    <span className="min-w-0 truncate text-xs" title={c.organizacao}>
                      {c.organizacao}
                    </span>
                    {/* Na agenda do admin, o compromisso de outra pessoa: o primeiro
                        nome, para a coluna estreita. O nome inteiro está no dia. */}
                    {c.daAgendaDe ? (
                      <span
                        className="shrink-0 text-[11px] text-muted-foreground"
                        title={`Agenda de ${c.daAgendaDe}`}
                      >
                        {c.daAgendaDe.split(' ')[0]}
                      </span>
                    ) : null}
                    <SinalDoCompromisso compromisso={c} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** O resultado (ou o reagendamento) de relance: um ícone na cor do cartão do dia. */
function SinalDoCompromisso({ compromisso: c }: { compromisso: Compromisso }) {
  const classe = 'ml-auto size-3.5 shrink-0';
  if (c.concluido && c.resultado) {
    const rotulo = c.resultado.rotulo;
    switch (c.resultado.tom) {
      case 'sucesso':
        return c.resultado.trofeu ? (
          <Trophy className={cn(classe, 'text-cliente')} aria-label={rotulo} />
        ) : (
          <CircleCheck className={cn(classe, 'text-cliente')} aria-label={rotulo} />
        );
      case 'ausente':
        return <UserX className={cn(classe, 'text-destructive')} aria-label={rotulo} />;
      case 'perda':
        return <CircleX className={cn(classe, 'text-destructive')} aria-label={rotulo} />;
      case 'adiado':
        return <CirclePause className={cn(classe, 'text-destructive')} aria-label={rotulo} />;
      case 'reagendado':
        return <CalendarClock className={cn(classe, 'text-morno')} aria-label={rotulo} />;
      default:
        return <Check className={cn(classe, 'text-muted-foreground')} aria-label={rotulo} />;
    }
  }
  if (c.reagendada && !c.concluido) {
    return <CalendarClock className={cn(classe, 'text-morno')} aria-label="Reagendada" />;
  }
  return null;
}
