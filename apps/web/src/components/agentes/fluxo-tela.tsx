'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowRight,
  CircleAlert,
  Hand,
  LoaderCircle,
  MessageCircle,
  Moon,
} from 'lucide-react';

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
  type EtapaDoCaminho,
  caminhoDoFluxo,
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
  // O caminho na frente; o passo a passo (o que era a lista inteira) fica guardado embaixo.
  const [passoAPasso, setPassoAPasso] = useState(false);
  const caminho = caminhoDoFluxo(f);
  const hoje = eDeHoje(f.fim);
  return (
    <li
      className={cn(
        'sombra-base flex flex-col gap-3 rounded-xl bg-card p-3 text-sm',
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

      <ol
        className="flex flex-col items-stretch gap-1 md:flex-row md:flex-wrap md:items-stretch"
        aria-label={`O caminho de ${f.titulo}`}
      >
        {caminho.etapas.map((e, i) => (
          <EtapaDaCorrente key={`${e.ponta.tipo}-${i}`} e={e} primeira={i === 0} />
        ))}
        {caminho.paraVoces.length > 0 ? (
          <li className="flex flex-col items-stretch gap-1 md:flex-row md:items-center">
            <Seta />
            <div className="flex min-w-0 flex-col gap-1 rounded-lg border-2 border-menta bg-menta-fundo/40 px-3 py-2 md:max-w-72">
              <span className="inline-flex items-center gap-1 text-xs font-semibold">
                <Hand className="size-3.5" aria-hidden="true" />
                Para vocês
              </span>
              <ul className="flex flex-col gap-0.5 text-xs [overflow-wrap:anywhere]">
                {caminho.paraVoces.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          </li>
        ) : null}
      </ol>

      {caminho.depois.length > 0 ? (
        <p className="text-xs">
          <span className="text-muted-foreground">Depois: </span>
          <span className="font-medium">{caminho.depois.join(', ')}</span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {f.link ? (
          <Link
            href={f.link}
            className="toque inline-flex min-h-11 items-center gap-1 text-xs font-medium hover:underline md:min-h-6"
          >
            Abrir a conversa
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
        <button
          type="button"
          onClick={() => setPassoAPasso((v) => !v)}
          aria-expanded={passoAPasso}
          className="toque min-h-11 text-xs text-muted-foreground underline-offset-2 hover:underline md:min-h-6"
        >
          {passoAPasso ? 'Esconder o passo a passo' : `Ver o passo a passo (${f.passos.length})`}
        </button>
      </div>

      {passoAPasso ? (
        <ol className="flex flex-col gap-1.5 border-t pt-2">
          {f.passos.map((p, i) => (
            <PassoDoFluxo key={`${p.chave}-${p.em}-${i}`} p={p} />
          ))}
        </ol>
      ) : null}
    </li>
  );
}

/** A seta entre duas etapas: para baixo no celular, para o lado no computador. */
function Seta() {
  return (
    <span className="flex justify-center text-muted-foreground md:px-0.5" aria-hidden="true">
      <ArrowDown className="size-4 md:hidden" />
      <ArrowRight className="hidden size-4 md:block" />
    </span>
  );
}

const MAX_LINHAS = 3;

function EtapaDaCorrente({ e, primeira }: { e: EtapaDoCaminho; primeira: boolean }) {
  const [todas, setTodas] = useState(false);
  const linhas = todas ? e.linhas : e.linhas.slice(0, MAX_LINHAS);
  const resto = e.linhas.length - linhas.length;
  return (
    <li className="flex flex-col items-stretch gap-1 md:flex-row md:items-center">
      {primeira ? null : <Seta />}
      <div
        className={cn(
          'flex min-w-0 flex-col gap-1 rounded-lg border bg-background px-3 py-2 md:max-w-64',
          e.situacao === 'fazendo' && 'border-primary bg-primary/5',
          e.situacao === 'erro' && 'border-destructive/40',
        )}
      >
        <span className="flex items-center justify-between gap-2">
          <PontaDoFluxo p={e.ponta} />
          <span className="numerico text-xs text-muted-foreground">{HORA.format(e.em)}</span>
        </span>
        <ul className="flex flex-col gap-0.5 text-xs [overflow-wrap:anywhere]">
          {linhas.map((l) => (
            <li
              key={l}
              className={cn(
                'inline-flex items-start gap-1',
                e.situacao === 'erro' && l.startsWith('Deu erro') && 'text-destructive-texto',
              )}
            >
              {l.startsWith('Trabalhando agora') ? (
                <LoaderCircle
                  className="mt-0.5 size-3 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : null}
              {l}
            </li>
          ))}
        </ul>
        {resto > 0 ? (
          <button
            type="button"
            onClick={() => setTodas(true)}
            className="toque self-start text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            e mais {resto}
          </button>
        ) : null}
      </div>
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
