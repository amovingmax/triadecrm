'use client';

import { useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ImageOff } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  rotuloDeAprovar,
  type ImovelComVantagens,
  type VantagemNaTela,
} from '@/components/admin/mercado-vantagens-regras';
import { cn } from '@/lib/utils';

import { urlDaFoto } from '../dados';
import {
  FILTROS_DAS_VANTAGENS,
  anuncioDaFicha,
  contagemDosFiltros,
  noFiltro,
  resumoDasVantagens,
  type AnuncioComVantagens,
  type FiltroDasVantagens,
} from './por-anuncio';

/**
 * A tela das vantagens por anúncio (09/12/2026, proposta B, "lista e ficha"): à esquerda
 * os anúncios com a foto de capa; à direita a ficha do escolhido, com a capa grande e as
 * vantagens em três blocos (esperando, a IA usa, fora). No celular, a lista e, ao tocar,
 * a ficha com "Todos os anúncios" para voltar.
 *
 * Aprovar, reprovar e devolver são os de Ajustes (o `BlocoDasVantagens` passa o item e o
 * aprovar, com as mesmas travas e diálogos).
 */
export function ListaEFicha({
  lista,
  renderItem,
  aoAprovar,
}: {
  lista: readonly AnuncioComVantagens[];
  renderItem: (item: VantagemNaTela) => ReactNode;
  aoAprovar: (im: ImovelComVantagens) => void;
}) {
  const [filtro, setFiltro] = useState<FiltroDasVantagens>('todos');
  const [escolhido, setEscolhido] = useState<string | null>(null);
  // No celular a ficha ocupa a tela; no computador as duas ficam lado a lado.
  const [fichaNoCelular, setFichaNoCelular] = useState(false);

  const visiveis = noFiltro(lista, filtro);
  const ficha = anuncioDaFicha(visiveis, escolhido);
  const contagem = contagemDosFiltros(lista);
  const resumo = resumoDasVantagens(lista);

  return (
    <div className="flex flex-col gap-5">
      <ul className="grid grid-cols-3 gap-2 md:flex md:flex-wrap" aria-label="Resumo">
        <Numero n={resumo.esperando} rotulo="esperando aprovação" className="text-menta-texto" />
        <Numero n={resumo.emUso} rotulo="a IA usa hoje" className="text-primary" />
        <Numero n={resumo.anunciosParaOlhar} rotulo="anúncios para olhar" />
      </ul>

      <div role="group" aria-label="Filtrar os anúncios" className="flex flex-wrap gap-2">
        {FILTROS_DAS_VANTAGENS.map((f) => {
          const ativo = f.id === filtro;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={ativo}
              onClick={() => {
                setFiltro(f.id);
                setFichaNoCelular(false);
              }}
              className={cn(
                'toque inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-9',
                ativo
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card hover:bg-muted/60',
              )}
            >
              {f.rotulo}
              <span className={cn('numerico', ativo ? 'opacity-85' : 'text-muted-foreground')}>
                {contagem[f.id]}
              </span>
            </button>
          );
        })}
      </div>

      {visiveis.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum anúncio neste filtro.</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] md:items-start lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <nav
            aria-label="Anúncios"
            className={cn(
              'sombra-base flex flex-col gap-0.5 rounded-xl bg-card p-2',
              fichaNoCelular && 'hidden md:flex',
            )}
          >
            {visiveis.map((a) => {
              const aberto = ficha?.codigo === a.codigo;
              return (
                <button
                  key={a.codigo}
                  type="button"
                  aria-current={aberto ? 'true' : undefined}
                  onClick={() => {
                    setEscolhido(a.codigo);
                    setFichaNoCelular(true);
                    if (window.matchMedia('(max-width: 767px)').matches)
                      window.scrollTo({ top: 0 });
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    aberto ? 'md:bg-muted' : 'hover:bg-muted/60',
                  )}
                >
                  <span className="relative h-14 w-[4.5rem] shrink-0 overflow-hidden rounded-md bg-muted">
                    <Capa anuncio={a} pequena />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-sm font-medium">{a.titulo}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[a.codigo, a.lugar ?? 'Só no portal'].join(' · ')}
                    </span>
                    <Contagens anuncio={a} />
                  </span>
                </button>
              );
            })}
          </nav>

          {ficha ? (
            <section
              aria-label={`Vantagens de ${ficha.codigo}`}
              className={cn('flex min-w-0 flex-col gap-5', !fichaNoCelular && 'hidden md:flex')}
            >
              <button
                type="button"
                onClick={() => setFichaNoCelular(false)}
                className="toque inline-flex h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground md:hidden"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                Todos os anúncios
              </button>

              <article className="sombra-base overflow-hidden rounded-xl bg-card">
                <div className="relative aspect-[16/9] bg-muted md:aspect-[21/9]">
                  <Capa anuncio={ficha} />
                  {ficha.situacao ? (
                    <span className="absolute top-3 left-3 rounded-full bg-card px-2.5 py-1 text-xs font-medium shadow-sm">
                      {ficha.situacao}
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 p-4 md:px-5">
                  <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
                    <span className="numerico text-xs text-muted-foreground">{ficha.codigo}</span>
                    <h2 className="font-heading text-xl leading-snug font-bold [overflow-wrap:anywhere] md:text-2xl">
                      {ficha.titulo}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {ficha.noCrm
                        ? [ficha.lugar, ficha.preco].filter(Boolean).join(' · ')
                        : 'Este imóvel só está no portal: não há anúncio dele no CRM.'}
                    </p>
                  </div>
                  {ficha.im.propostas.length > 0 ? (
                    <Button
                      className="toque h-11 w-full shrink-0 bg-menta text-menta-tinta hover:bg-menta/90 md:w-auto"
                      onClick={() => aoAprovar(ficha.im)}
                    >
                      <Check aria-hidden="true" />
                      {rotuloDeAprovar(ficha.im)}
                    </Button>
                  ) : null}
                </div>
              </article>

              <Bloco
                titulo="Esperando a sua aprovação"
                ajuda="A IA só usa depois que alguém da gestão aprova. Aprovar vale para todas deste anúncio; reprovar, só para aquela."
                itens={ficha.im.propostas}
                renderItem={renderItem}
              />
              <Bloco
                titulo="A IA usa hoje"
                ajuda="Ela conta ao cliente só quando ele dá o sinal certo, uma por mensagem."
                itens={ficha.im.emUso}
                renderItem={renderItem}
              />
              <Bloco
                titulo="Fora da IA"
                ajuda="Vencidas ou reprovadas. A IA não usa."
                itens={ficha.im.fora}
                renderItem={renderItem}
              />

              {ficha.im.naoDiga.length > 0 ? (
                <section className="sombra-base rounded-xl bg-card px-4 py-3 md:px-5">
                  <h3 className="text-sm font-medium">A IA não diz sobre este imóvel</h3>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
                    {ficha.im.naoDiga.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {ficha.im.propostas.length + ficha.im.emUso.length + ficha.im.fora.length === 0 ? (
                <p className="sombra-base rounded-xl bg-card px-4 py-4 text-sm text-muted-foreground md:px-5">
                  Sem vantagem agora. A próxima coleta (segunda e quinta) pode trazer alguma; com
                  este anúncio, a IA segue a conversa normal.
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Numero({ n, rotulo, className }: { n: number; rotulo: string; className?: string }) {
  return (
    <li className="sombra-base flex min-w-0 flex-col gap-0.5 rounded-xl bg-card px-3 py-2.5 md:min-w-32 md:px-4">
      <span className={cn('numerico font-heading text-2xl leading-none font-bold', className)}>
        {n}
      </span>
      <span className="text-xs leading-snug text-muted-foreground">{rotulo}</span>
    </li>
  );
}

function Contagens({ anuncio }: { anuncio: AnuncioComVantagens }) {
  const esperando = anuncio.im.propostas.length;
  const emUso = anuncio.im.emUso.length;
  return (
    <span className="flex flex-wrap gap-1.5">
      {anuncio.voltou ? (
        <span className="rounded-full bg-menta-fundo px-2 py-0.5 text-[11px] font-medium text-menta-texto">
          Voltou para aprovação
        </span>
      ) : null}
      {esperando > 0 ? (
        <span className="rounded-full bg-menta-fundo px-2 py-0.5 text-[11px] font-medium text-menta-texto">
          {esperando} esperando
        </span>
      ) : null}
      {emUso > 0 ? (
        <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
          {emUso} a IA usa
        </span>
      ) : null}
      {esperando === 0 && emUso === 0 ? (
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          Sem vantagem agora
        </span>
      ) : null}
    </span>
  );
}

function Capa({ anuncio, pequena = false }: { anuncio: AnuncioComVantagens; pequena?: boolean }) {
  if (anuncio.capa) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- foto do balde público, sem otimizador do Next
      <img
        src={urlDaFoto(anuncio.capa)}
        alt={pequena ? '' : `Capa do anúncio ${anuncio.codigo}`}
        loading="lazy"
        className="absolute inset-0 size-full object-cover"
      />
    );
  }
  return (
    <span
      className={cn(
        'absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[repeating-linear-gradient(135deg,var(--muted)_0_10px,transparent_10px_20px)] text-center text-muted-foreground',
        pequena ? 'px-1 text-[10px] leading-tight' : 'px-4 text-sm',
      )}
    >
      <ImageOff className={pequena ? 'size-4' : 'size-6'} aria-hidden="true" />
      {pequena
        ? 'Sem foto'
        : anuncio.noCrm
          ? 'Anúncio sem foto'
          : 'Sem foto: este imóvel só está no portal'}
    </span>
  );
}

function Bloco({
  titulo,
  ajuda,
  itens,
  renderItem,
}: {
  titulo: string;
  ajuda: string;
  itens: readonly VantagemNaTela[];
  renderItem: (item: VantagemNaTela) => ReactNode;
}) {
  if (itens.length === 0) return null;
  return (
    <section className="sombra-base rounded-xl bg-card" aria-label={titulo}>
      <header className="flex flex-col gap-0.5 border-b border-hairline px-4 py-3 md:px-5">
        <h3 className="font-heading text-lg leading-snug font-bold">
          {titulo} <span className="numerico text-muted-foreground">{itens.length}</span>
        </h3>
        <p className="text-sm text-muted-foreground">{ajuda}</p>
      </header>
      <ol className="divide-y divide-hairline">{itens.map((item) => renderItem(item))}</ol>
    </section>
  );
}
