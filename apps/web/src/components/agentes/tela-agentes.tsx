'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, CircleAlert, ListChecks, LoaderCircle, Moon } from 'lucide-react';

import { cn } from '@/lib/utils';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

import { Escritorio } from './escritorio';
import {
  type Agente,
  type CartaoDoAgente,
  type Painel,
  type TarefaFeita,
  CHAVE_DO_PAINEL,
  O_QUE_E_ACERTO,
  QUEM,
  SITUACAO_DA_TAREFA,
  carregarDiario,
  carregarPainel,
  chaveDoDiario,
  estadoDoAgente,
  fraseDaTarefa,
  fraseDoEsperando,
  fraseDoEstado,
  haQuanto,
  linhasDaEntrega,
  linhasDoAcerto,
  totalEsperando,
} from './agentes-dados';

/** Quanto esperar depois de uma mudança no diário antes de ler o painel de novo. */
const ESPERA_DO_ECO_MS = 4_000;

/** De onde vêm os dados: o banco, ou outra fonte (a prévia local lê um arquivo). */
export interface FontesDosAgentes {
  readonly painel: () => Promise<Painel | null>;
  readonly diario: (agente: Agente) => Promise<TarefaFeita[]>;
  /** O endereço do escritório animado; sem ele, o do CRM (que pede login). */
  readonly escritorio?: string;
}
const DO_BANCO: FontesDosAgentes = { painel: carregarPainel, diario: carregarDiario };

/**
 * A aba Agentes (Imova, 03/12/2026). Etapa 1: o painel. Etapa 2: o escritório animado em cima
 * dos cartões, com os bonecos seguindo o mesmo estado do cartão (ver `escritorio.tsx`).
 * Um cartão por agente: o que faz agora, o que fez hoje e na semana, o que entregou, o que deu certo e o que espera a equipe, com o
 * caminho de cada item. "Ver o que fez" abre a lista do diário. Atualiza sozinho: escuta o
 * diário (`agentes_diario` está no Realtime) e, por garantia, lê de novo a cada minuto.
 */
export function TelaAgentes({ fontes = DO_BANCO }: { fontes?: FontesDosAgentes }) {
  const consulta = useQuery({
    queryKey: CHAVE_DO_PAINEL,
    queryFn: fontes.painel,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  useEcoDoDiario();
  const [aberto, setAberto] = useState<Agente | null>(null);
  const [destaque, setDestaque] = useState<Agente | null>(null);
  const painel = consulta.data;

  // Tocar no boneco do escritório leva ao cartão dele, que fica marcado por uns segundos.
  const irAoCartao = (agente: Agente) => {
    const el = document.getElementById(`cartao-${agente}`);
    if (!el) return;
    const semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: semMovimento ? 'auto' : 'smooth' });
    el.focus({ preventScroll: true });
    setDestaque(agente);
  };
  useEffect(() => {
    if (!destaque) return;
    const t = setTimeout(() => setDestaque(null), 2_500);
    return () => clearTimeout(t);
  }, [destaque]);
  const esperando = painel ? totalEsperando(painel) : 0;

  return (
    <div className="flex w-full max-w-6xl flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
          Agentes
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          O que cada agente de IA da Imova fez e entregou nos últimos 7 dias, e o que está esperando
          vocês. No escritório, quem está trabalhando fica na mesa, quem está parado vai para a copa
          e quem está com problema fica com um sinal vermelho; toque no boneco para ver o cartão.
          Conversas de teste e de treino não contam. Abrir esta tela não gasta crédito de IA.
        </p>
      </header>

      {consulta.isPending ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-72 rounded-xl" />
          ))}
        </div>
      ) : consulta.isError ? (
        <p role="alert" className="text-sm text-destructive-texto">
          Não deu para carregar os agentes. Recarregue a página.
        </p>
      ) : !painel ? (
        <p className="text-sm text-muted-foreground">Esta tela é da gestão (admin e gestor).</p>
      ) : (
        <>
          <p className="text-sm" aria-live="polite">
            {esperando === 0 ? (
              <span className="text-muted-foreground">Nada esperando vocês agora.</span>
            ) : (
              <>
                <span className="numerico font-semibold">{esperando}</span>{' '}
                {esperando === 1 ? 'coisa esperando vocês' : 'coisas esperando vocês'}, nos cartões
                abaixo.
              </>
            )}
          </p>
          <Escritorio painel={painel} endereco={fontes.escritorio} aoEscolher={irAoCartao} />
          <ul className="grid gap-3 lg:grid-cols-2">
            {painel.agentes.map((c) => (
              <CartaoAgente
                key={c.agente}
                c={c}
                destaque={destaque === c.agente}
                aoVer={() => setAberto(c.agente)}
              />
            ))}
          </ul>
        </>
      )}

      <OQueFez agente={aberto} fontes={fontes} aoFechar={() => setAberto(null)} />
    </div>
  );
}

/** Uma mudança no diário (tarefa começou ou terminou) relê o painel, juntando as rajadas. */
function useEcoDoDiario() {
  const clientes = useQueryClient();
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const supabase = createClient();
    const canal = supabase.channel(`agentes-${crypto.randomUUID().slice(0, 8)}`);
    canal.on('postgres_changes', { event: '*', schema: 'public', table: 'agentes_diario' }, () => {
      if (espera.current !== null) return;
      espera.current = setTimeout(() => {
        espera.current = null;
        void clientes.invalidateQueries({ queryKey: CHAVE_DO_PAINEL });
        void clientes.invalidateQueries({ queryKey: ['agentes-diario'] });
      }, ESPERA_DO_ECO_MS);
    });
    canal.subscribe();
    return () => {
      if (espera.current !== null) clearTimeout(espera.current);
      void supabase.removeChannel(canal);
    };
  }, [clientes]);
}

function SinalDoEstado({ c }: { c: CartaoDoAgente }) {
  const estado = estadoDoAgente(c);
  const Icone =
    estado === 'trabalhando' ? LoaderCircle : estado === 'com_problema' ? CircleAlert : Moon;
  return (
    <p
      className={cn(
        'inline-flex items-center gap-1.5 text-xs',
        estado === 'trabalhando' && 'font-medium text-foreground',
        estado === 'com_problema' && 'font-medium text-destructive-texto',
        estado === 'parado' && 'text-muted-foreground',
      )}
    >
      <Icone
        className={cn(
          'size-3.5',
          estado === 'trabalhando' && 'animate-spin motion-reduce:animate-none',
        )}
        aria-hidden="true"
      />
      {fraseDoEstado(c)}
    </p>
  );
}

function CartaoAgente({
  c,
  destaque,
  aoVer,
}: {
  c: CartaoDoAgente;
  destaque: boolean;
  aoVer: () => void;
}) {
  const quem = QUEM[c.agente];
  const entregas = linhasDaEntrega(c);
  const acertos = linhasDoAcerto(c);
  const titulo = `agente-${c.agente}`;
  const faltam = c.esperando.n - c.esperando.itens.length;

  return (
    <li
      id={`cartao-${c.agente}`}
      tabIndex={-1}
      aria-labelledby={titulo}
      className={cn(
        'sombra-base flex scroll-mt-20 flex-col gap-3 rounded-xl bg-card p-4 text-sm outline-none transition-shadow',
        destaque && 'ring-2 ring-primary',
      )}
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <h2 id={titulo} className="text-base font-semibold">
            {quem.nome}
          </h2>
          <p className="numerico text-xs text-muted-foreground">
            hoje {c.hoje.feitas} · semana {c.semana.feitas}
            {c.semana.erros > 0 ? ` · ${c.semana.erros} com erro` : ''}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">{quem.funcao}</p>
        <SinalDoEstado c={c} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Entregou na semana</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {entregas.map((l) => (
              <li key={l.texto} className="numerico">
                {l.texto}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Deu certo</p>
          {acertos.length === 0 ? (
            <p className="mt-1 text-muted-foreground">Nada ainda. {O_QUE_E_ACERTO[c.agente]}</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-0.5">
              {acertos.map((l) => (
                <li key={l.texto} className="numerico inline-flex items-center gap-1">
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  {l.texto}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {c.esperando.n > 0 ? (
        <div className="rounded-lg bg-muted/60 p-3">
          <p className="text-xs font-semibold">
            Esperando vocês{' '}
            <span className="numerico text-muted-foreground">· {c.esperando.n}</span>
          </p>
          <ul className="mt-1 flex flex-col">
            {c.esperando.itens.map((i, n) => (
              <li key={`${i.tipo}-${i.link}-${n}`}>
                <Link
                  href={i.link}
                  className="toque group flex min-h-11 items-center justify-between gap-2 rounded-md py-1 hover:underline md:min-h-8"
                >
                  <span>{fraseDoEsperando(i)}</span>
                  <ArrowRight
                    className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
          {faltam > 0 ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              e mais {faltam} {faltam === 1 ? 'item' : 'itens'}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-auto">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="toque h-11 md:h-8"
          onClick={aoVer}
        >
          <ListChecks aria-hidden="true" />
          Ver o que fez
        </Button>
      </div>
    </li>
  );
}

function OQueFez({
  agente,
  fontes,
  aoFechar,
}: {
  agente: Agente | null;
  fontes: FontesDosAgentes;
  aoFechar: () => void;
}) {
  return (
    <Sheet open={agente !== null} onOpenChange={(v) => !v && aoFechar()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        {agente ? <ListaDoQueFez agente={agente} fontes={fontes} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function ListaDoQueFez({ agente, fontes }: { agente: Agente; fontes: FontesDosAgentes }) {
  const consulta = useQuery({
    queryKey: chaveDoDiario(agente),
    queryFn: () => fontes.diario(agente),
    staleTime: 20_000,
  });
  return (
    <>
      <SheetHeader>
        <SheetTitle>{QUEM[agente].nome}: o que fez</SheetTitle>
        <SheetDescription>Os últimos 7 dias, do mais novo para o mais antigo.</SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-6">
        {consulta.isPending ? (
          <Skeleton className="h-60 rounded-xl" />
        ) : consulta.isError ? (
          <p role="alert" className="text-sm text-destructive-texto">
            Não deu para carregar. Tente de novo.
          </p>
        ) : consulta.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada nos últimos 7 dias.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-hairline text-sm">
            {consulta.data.map((t) => {
              const frase = fraseDaTarefa(t);
              const situacao = SITUACAO_DA_TAREFA[t.situacao];
              return (
                <li key={t.id} className="flex flex-col gap-0.5 py-2.5">
                  {t.link ? (
                    <Link href={t.link} className="toque hover:underline">
                      {frase}
                    </Link>
                  ) : (
                    <span>{frase}</span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {haQuanto(t.em) ?? ''}
                    {situacao ? (
                      <span
                        className={cn(
                          ' font-medium',
                          t.situacao !== 'fazendo' && 'text-destructive-texto',
                        )}
                      >
                        {' '}
                        · {situacao}
                      </span>
                    ) : null}
                    {t.resultados.length > 0 ? (
                      <span className="font-medium text-foreground">
                        {' '}
                        · {t.resultados.join(', ')}
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
