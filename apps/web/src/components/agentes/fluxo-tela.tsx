'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CircleAlert, LoaderCircle, MessageCircle, Moon } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Skeleton } from '@/components/ui/skeleton';

import { type Agente, type Painel, QUEM } from './agentes-dados';
import { type TarefaAoVivo, estadoAoVivo } from './ao-vivo';
import {
  COMO_O_DIRETOR_PASSA,
  type Conversa,
  type Fluxo,
  type Passo,
  type Ponta,
  type TarefaDoFluxo,
  fraseDoPasso,
  nomeDaPonta,
  passadasPeloDiretor,
  ultimasPassagens,
  ARTIGO,
  aoAgente,
} from './fluxo';

const HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza',
  hour: '2-digit',
  minute: '2-digit',
});
const DIA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
});
const diaDe = (t: number) => DIA.format(t);
/** O fluxo acabou hoje? (hoje não precisa de data no cartão) */
const eDeHoje = (t: number) => diaDe(Date.now()) === diaDe(t);
/** "14:32" hoje; "qua., 02/12 14:32" antes. */
const quandoFoi = (t: number) => (eDeHoje(t) ? HORA.format(t) : `${diaDe(t)} ${HORA.format(t)}`);

// ---------------------------------------------------------------------------
// Quem está trabalhando agora
// ---------------------------------------------------------------------------

/** Uma linha por agente, com o Diretor na frente: o que cada um faz neste momento. */
export function Agora({
  painel,
  vivo,
  passagens = [],
  aoEscolher,
}: {
  painel: Painel;
  vivo: readonly TarefaAoVivo[];
  /** As passagens do Diretor que chegaram ao vivo no último minuto. */
  passagens?: readonly TarefaDoFluxo[];
  aoEscolher: (agente: Agente | 'diretor') => void;
}) {
  const estados = painel.agentes.map((c) => ({ c, e: estadoAoVivo(c, vivo) }));
  const trabalhando = estados.filter((x) => x.e.estado === 'trabalhando');
  const passou = vivo.filter((v) => v.situacao === 'fazendo').length;
  const ultima = ultimasPassagens(passagens, 1)[0];
  return (
    <section aria-labelledby="agora-titulo" className="flex flex-col gap-2">
      <h2 id="agora-titulo" className="text-sm font-semibold">
        Agora
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-live="polite">
        <li>
          <button
            type="button"
            onClick={() => aoEscolher('diretor')}
            className="toque flex min-h-14 w-full flex-col items-start gap-0.5 rounded-lg border border-foreground/20 bg-foreground px-3 py-2 text-left text-background"
          >
            <span className="text-sm font-semibold">Diretor</span>
            <span className="text-xs opacity-80">
              {ultima
                ? `Passou ${aoAgente(ultima.para)} · ${ultima.frase}`
                : passou > 0
                  ? `Passando ${passou === 1 ? '1 tarefa' : `${passou} tarefas`} agora`
                  : trabalhando.length > 0
                    ? `${trabalhando.length === 1 ? '1 agente trabalhando' : `${trabalhando.length} agentes trabalhando`}`
                    : 'Esperando a próxima demanda'}
            </span>
          </button>
        </li>
        {estados.map(({ c, e }) => {
          const Icone =
            e.estado === 'trabalhando'
              ? LoaderCircle
              : e.estado === 'com_problema'
                ? CircleAlert
                : Moon;
          return (
            <li key={c.agente}>
              <button
                type="button"
                onClick={() => aoEscolher(c.agente)}
                className={cn(
                  'toque flex min-h-14 w-full flex-col items-start gap-0.5 rounded-lg border bg-card px-3 py-2 text-left hover:border-input',
                  e.estado === 'trabalhando' && 'border-primary bg-primary/5',
                  e.estado === 'com_problema' && 'border-destructive/40',
                )}
              >
                <span className="text-sm font-semibold">{QUEM[c.agente].nome}</span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 text-xs',
                    e.estado === 'trabalhando' && 'font-medium text-foreground',
                    e.estado === 'com_problema' && 'font-medium text-destructive-texto',
                    e.estado === 'parado' && 'text-muted-foreground',
                  )}
                >
                  <Icone
                    className={cn(
                      'size-3.5 shrink-0',
                      e.estado === 'trabalhando' && 'animate-spin motion-reduce:animate-none',
                    )}
                    aria-hidden="true"
                  />
                  {e.frase}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// O fluxo
// ---------------------------------------------------------------------------

type Filtro = 'tudo' | 'conversas' | 'mercado';
const POR_VEZ = 12;

export function FluxoDosAgentes({
  fluxos,
  carregando,
  erro,
}: {
  fluxos: readonly Fluxo[];
  carregando: boolean;
  erro: boolean;
}) {
  const [filtro, setFiltro] = useState<Filtro>('tudo');
  const [quantos, setQuantos] = useState(POR_VEZ);
  const vistos = fluxos.filter((f) =>
    filtro === 'tudo'
      ? true
      : filtro === 'conversas'
        ? f.tipo === 'conversa'
        : f.tipo !== 'conversa',
  );
  const n = (t: Filtro) =>
    t === 'tudo'
      ? fluxos.length
      : fluxos.filter((f) => (t === 'conversas' ? f.tipo === 'conversa' : f.tipo !== 'conversa'))
          .length;

  return (
    <section aria-labelledby="fluxo-titulo" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="fluxo-titulo" className="text-sm font-semibold">
            O fluxo
          </h2>
          <p className="text-xs text-muted-foreground">
            Quem passou o quê para quem, nos últimos 7 dias. O que está acontecendo fica no topo e
            aparece na hora.
          </p>
        </div>
        <div className="flex gap-2 overflow-x-auto">
          {(
            [
              ['tudo', 'Tudo'],
              ['conversas', 'Conversas'],
              ['mercado', 'Mercado e imóveis'],
            ] as const
          ).map(([k, rotulo]) => (
            <Chip
              key={k}
              ativo={filtro === k}
              contagem={carregando ? null : n(k)}
              onClick={() => {
                setFiltro(k);
                setQuantos(POR_VEZ);
              }}
            >
              {rotulo}
            </Chip>
          ))}
        </div>
      </div>

      {carregando ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : erro ? (
        <p role="alert" className="text-sm text-destructive-texto">
          Não deu para carregar o fluxo. Recarregue a página.
        </p>
      ) : vistos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nada nos últimos 7 dias.</p>
      ) : (
        <>
          <ol className="flex flex-col gap-2">
            {vistos.slice(0, quantos).map((f) => (
              <CartaoDoFluxo key={f.chave} f={f} />
            ))}
          </ol>
          {vistos.length > quantos ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="toque h-11 self-start md:h-8"
              onClick={() => setQuantos((q) => q + POR_VEZ)}
            >
              Ver mais ({vistos.length - quantos})
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

function CartaoDoFluxo({ f }: { f: Fluxo }) {
  const [aberto, setAberto] = useState(false);
  // A conversa longa mostra os últimos passos; o mercado (já juntado) aparece inteiro.
  const MAX = 6;
  const passos = aberto || f.tipo !== 'conversa' ? f.passos : f.passos.slice(-MAX);
  const escondidos = f.passos.length - passos.length;
  const hoje = eDeHoje(f.fim);
  return (
    <li
      className={cn(
        'sombra-base flex flex-col gap-2 rounded-xl bg-card p-3 text-sm',
        f.aoVivo && 'ring-2 ring-primary',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {f.tipo === 'conversa' ? (
            <MessageCircle className="size-4 text-muted-foreground" aria-hidden="true" />
          ) : null}
          <span className="font-semibold">{f.titulo}</span>
          {f.teste ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              teste
            </span>
          ) : null}
          {f.aoVivo ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              <LoaderCircle
                className="size-3 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              agora
            </span>
          ) : null}
        </p>
        <p className="numerico text-xs text-muted-foreground">
          {hoje ? '' : `${diaDe(f.fim)} · `}
          {HORA.format(f.comeco)}
          {HORA.format(f.fim) !== HORA.format(f.comeco) ? ` → ${HORA.format(f.fim)}` : ''}
        </p>
      </div>

      {escondidos > 0 ? (
        <button
          type="button"
          onClick={() => setAberto(true)}
          className="toque self-start text-xs text-muted-foreground underline-offset-2 hover:underline"
        >
          Ver os {escondidos} passos de antes
        </button>
      ) : null}

      <ol className="flex flex-col gap-1.5">
        {passos.map((p, i) => (
          <PassoDoFluxo key={`${p.chave}-${p.em}-${i}`} p={p} />
        ))}
      </ol>

      {f.link ? (
        <Link
          href={f.link}
          className="toque inline-flex min-h-11 items-center gap-1 self-start text-xs font-medium hover:underline md:min-h-6"
        >
          Abrir a conversa
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      ) : null}
    </li>
  );
}

function PassoDoFluxo({ p }: { p: Passo }) {
  return (
    <li className="grid grid-cols-[3rem_1fr] items-start gap-2">
      <span className="numerico pt-0.5 text-xs text-muted-foreground">
        {HORA.format(p.em)}
        {HORA.format(p.ate) !== HORA.format(p.em) ? (
          <span className="block">até {HORA.format(p.ate)}</span>
        ) : null}
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-1">
          <PontaDoFluxo p={p.de} />
          <ArrowRight className="size-3.5 text-muted-foreground" aria-label="para" />
          <PontaDoFluxo p={p.para} />
        </span>
        <span
          className={cn(
            'inline-flex items-center gap-1',
            p.situacao === 'erro' && 'font-medium text-destructive-texto',
            p.situacao === 'fazendo' && 'font-medium',
          )}
        >
          {p.situacao === 'fazendo' ? (
            <LoaderCircle
              className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : null}
          {fraseDoPasso(p)}
          {p.situacao === 'fazendo' ? (
            <span className="text-muted-foreground">· trabalhando agora</span>
          ) : null}
          {p.resultados.length > 0 ? (
            <span className="text-muted-foreground">· depois: {p.resultados.join(', ')}</span>
          ) : null}
        </span>
      </span>
    </li>
  );
}

function PontaDoFluxo({ p }: { p: Ponta }) {
  return (
    <span
      className={cn(
        'rounded-md px-1.5 py-0.5 text-xs font-semibold',
        p.tipo === 'diretor' && 'bg-foreground text-background',
        p.tipo === 'agente' && 'bg-primary/10 text-primary',
        (p.tipo === 'cliente' || p.tipo === 'equipe' || p.tipo === 'admins') &&
          'bg-muted text-foreground',
        (p.tipo === 'mercado' || p.tipo === 'receita' || p.tipo === 'diario') &&
          'border border-dashed text-muted-foreground',
      )}
    >
      {p.tipo === 'agente' ? `Agente ${nomeDaPonta(p)}` : nomeDaPonta(p)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// A comunicação, na ficha de cada agente
// ---------------------------------------------------------------------------

export function Comunicacao({
  recebeu,
  enviou,
  carregando,
}: {
  recebeu: readonly Conversa[];
  enviou: readonly Conversa[];
  carregando: boolean;
}) {
  if (carregando) return <Skeleton className="h-16 rounded-lg" />;
  const linhas = (l: readonly Conversa[], vazio: string) =>
    l.length === 0 ? (
      <p className="mt-1 text-muted-foreground">{vazio}</p>
    ) : (
      <ul className="mt-1 flex flex-col gap-0.5">
        {l.map((x) => (
          <li key={x.com} className="numerico flex justify-between gap-2">
            <span>{x.com}</span>
            <span className="text-muted-foreground">{x.n}</span>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <p className="text-xs font-semibold text-muted-foreground">Recebeu de</p>
        {linhas(recebeu, 'Nada na semana.')}
      </div>
      <div>
        <p className="text-xs font-semibold text-muted-foreground">Enviou para</p>
        {linhas(enviou, 'Nada na semana.')}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A ficha do Diretor
// ---------------------------------------------------------------------------

export function FichaDoDiretor({
  tarefas,
  carregando,
  destaque,
}: {
  tarefas: readonly TarefaDoFluxo[];
  carregando: boolean;
  destaque: boolean;
}) {
  const passadas = passadasPeloDiretor(tarefas);
  const ultimas = ultimasPassagens(tarefas);
  const total = passadas.reduce((s, x) => s + x.n, 0);
  return (
    <li
      id="cartao-diretor"
      tabIndex={-1}
      aria-labelledby="agente-diretor"
      className={cn(
        'sombra-base flex scroll-mt-20 flex-col gap-3 rounded-xl bg-card p-4 text-sm outline-none transition-shadow lg:col-span-2',
        destaque && 'ring-2 ring-primary',
      )}
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 id="agente-diretor" className="text-base font-semibold">
            Diretor
          </h2>
          <p className="numerico text-xs text-muted-foreground">
            {carregando ? '…' : `${total} tarefas passadas na semana`}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Olha a cada minuto o que chegou e passa na hora ao agente certo, anotando cada passagem.
          Segue as regras abaixo; não usa IA.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Passou para</p>
          {carregando ? (
            <Skeleton className="mt-1 h-16 rounded-lg" />
          ) : passadas.length === 0 ? (
            <p className="mt-1 text-muted-foreground">Nada na semana.</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-0.5">
              {passadas.map((x) => (
                <li key={x.com} className="numerico flex justify-between gap-2">
                  <span>{x.com}</span>
                  <span className="text-muted-foreground">{x.n}</span>
                </li>
              ))}
            </ul>
          )}
          {!carregando && ultimas.length > 0 ? (
            <>
              <p className="mt-3 text-xs font-semibold text-muted-foreground">Últimas passagens</p>
              <ul className="mt-1 flex flex-col gap-1">
                {ultimas.map((x) => (
                  <li key={x.id} className="flex flex-col text-xs">
                    <span className="numerico text-muted-foreground">
                      {quandoFoi(x.em)} · para {ARTIGO[x.para]} {QUEM[x.para].nome}
                    </span>
                    <span>{x.frase}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Como passa o trabalho</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Só a coleta do Cientista ainda tem horário marcado; o resto começa quando a demanda
            chega.
          </p>
          <ul className="mt-1 flex flex-col gap-1">
            {COMO_O_DIRETOR_PASSA.map((r) => (
              <li key={r.agente} className="flex flex-col">
                <span className="font-medium">{QUEM[r.agente].nome}</span>
                <span
                  className={cn('text-xs', r.naHora ? 'text-foreground' : 'text-muted-foreground')}
                >
                  {r.quando}
                  {r.naHora ? ' · na hora' : ' · em horário marcado'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </li>
  );
}
