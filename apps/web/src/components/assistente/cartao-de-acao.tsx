'use client';

import { useMutation } from '@tanstack/react-query';
import {
  BookOpen,
  CalendarDays,
  Check,
  CircleAlert,
  Columns3,
  Tag,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { cancelarAcao, fazerAcao } from './dados';
import {
  SELO_DA_ACAO,
  fraseDoMotivo,
  oQueFoiFeito,
  type AcaoDoCartao,
  type ItemAcao,
} from './regras';

const ICONE: Record<AcaoDoCartao['acao'], LucideIcon> = {
  visita: CalendarDays,
  etapa: Columns3,
  nota: BookOpen,
  preco: Tag,
  lote: Users,
};

/**
 * O que o Assistente preparou e só a pessoa executa: visita, etapa, Caderno, preço e lote.
 * O cartão é escrito pelo banco com os mesmos dados que ele vai usar; aqui só se mostra e se
 * confirma. Decidido, encolhe numa linha, como o da mensagem.
 */
export function CartaoDeAcao({ item, aoMudar }: { item: ItemAcao; aoMudar: () => void }) {
  const a = item.acao;
  const r = a.resumo;
  const Icone = ICONE[a.acao];
  const aberta = a.situacao === 'proposta';
  const [vendo, setVendo] = useState(false);

  const fazer = useMutation({ mutationFn: () => fazerAcao(a.id), onSettled: aoMudar });
  const cancelar = useMutation({ mutationFn: () => cancelarAcao(a.id), onSettled: aoMudar });
  const ocupado = fazer.isPending || cancelar.isPending;
  const resposta = fazer.data ?? cancelar.data;
  const erro =
    fazer.isError || cancelar.isError
      ? fraseDoMotivo('sem_conexao')
      : resposta && !resposta.ok
        ? (resposta.frase ?? fraseDoMotivo(resposta.motivo))
        : null;

  const depois = oQueFoiFeito(a);
  const feita = a.situacao === 'feita';

  return (
    <>
      <section
        aria-label={r.titulo}
        className="overflow-hidden rounded-[18px] rounded-tl-md bg-card shadow-sm"
      >
        <div className={cn('px-4', aberta ? 'pt-3.5 pb-4' : 'py-3')}>
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-wpp-sel text-primary">
              <Icone className="size-[18px]" aria-hidden="true" />
            </span>
            <h3 className="min-w-0 flex-1 text-base leading-snug font-semibold">{r.titulo}</h3>
            {a.situacao === 'proposta' ? null : (
              <div className="flex shrink-0 items-center gap-3 text-[13px] font-medium">
                <span
                  className={cn(
                    'flex items-center gap-1',
                    feita ? 'text-primary' : 'text-muted-foreground',
                  )}
                >
                  {feita ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : (
                    <X className="size-4" aria-hidden="true" />
                  )}
                  {SELO_DA_ACAO[a.situacao]}
                </span>
                <button
                  type="button"
                  aria-expanded={vendo}
                  onClick={() => setVendo(!vendo)}
                  className="toque -mr-2 min-h-11 min-w-11 px-2 underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {vendo ? 'Fechar' : 'Ver'}
                </button>
              </div>
            )}
          </div>

          {aberta || vendo ? <Detalhes resumo={r} /> : null}

          {aberta && erro ? (
            <p role="alert" className="mt-3 text-[13px] font-medium text-destructive-texto">
              {erro}
            </p>
          ) : null}
        </div>

        {aberta ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-4 py-3">
            <Button
              type="button"
              className="toque h-11 rounded-full! px-5"
              disabled={ocupado}
              onClick={() => fazer.mutate()}
            >
              {fazer.isPending ? 'Um instante…' : r.botao}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="toque h-11 rounded-full! px-4 text-muted-foreground @md:ml-auto"
              disabled={ocupado}
              onClick={() => cancelar.mutate()}
            >
              Cancelar
            </Button>
          </div>
        ) : null}
      </section>
      {depois ? (
        <p
          role="status"
          data-aconteceu=""
          className="w-fit max-w-full rounded-[18px] rounded-tl-md bg-card px-4 py-2.5 text-[15px] leading-relaxed shadow-sm"
        >
          {depois}
        </p>
      ) : null}
    </>
  );
}

function Detalhes({ resumo: r }: { resumo: AcaoDoCartao['resumo'] }) {
  return (
    <>
      {r.linhas.length > 0 ? (
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[15px] leading-snug">
          {r.linhas.map((l) => (
            <div key={l.r} className="contents">
              <dt className="max-w-28 text-muted-foreground">{l.r}</dt>
              <dd className="font-medium [overflow-wrap:anywhere]">{l.v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {r.antes ? (
        <>
          <p className="mt-3 mb-1 text-[13px] text-muted-foreground">Como está hoje</p>
          <p className="max-h-40 overflow-y-auto rounded-[14px] border border-border px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
            {r.antes}
          </p>
          <p className="mt-3 mb-1 text-[13px] text-muted-foreground">Como vai ficar</p>
        </>
      ) : null}
      {r.texto ? (
        <p
          className={cn(
            'px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
            !r.antes && 'mt-3',
            r.balao
              ? 'rounded-[14px] rounded-br-[4px] bg-wpp-sai'
              : 'max-h-72 overflow-y-auto rounded-[14px] border border-border',
          )}
        >
          {r.texto}
        </p>
      ) : null}
      {r.obs ? (
        <p className="mt-3 flex items-start gap-2 text-[13px] leading-snug [overflow-wrap:anywhere]">
          <CircleAlert className="mt-px size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">{r.obs}</span>
        </p>
      ) : null}
    </>
  );
}
