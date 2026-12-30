'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Plus, Settings2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { DIAS_DE_VISITA_NA_EMPRESA } from '@/components/visitas/dias-de-visita';

import { useEspelhoComProblema } from '../cartao-do-espelho';
import { BotaoGoogleAgenda } from '../cartao-google-agenda';
import type { ContextoDaAgenda } from '../dados';
import {
  diasDaSemana,
  inicioDaSemana,
  numeroDoDia,
  rotuloDiaPorExtenso,
  rotuloSemanaCurto,
  somarDias,
  type Compromisso,
  type Dia,
  type PedidoDeDesfecho,
  type Visao,
} from '../tipos';

/** O que as quatro abas da Agenda recebem igual da `TelaAgenda`. */
export interface ComumDoFoco {
  usuarioId: string;
  usuarioNome: string;
  ehAdmin: boolean;
  comEquipe: boolean;
  pessoa: string;
  aoTrocarPessoa: (id: string) => void;
  soLeitura: boolean;
  podeMexer: boolean;
  contexto: ContextoDaAgenda;
  comAEquipe: boolean;
  hoje: Dia;
  agoraIso: string;
  dia: Dia;
  aoIrParaDia: (dia: Dia) => void;
  visao: Visao;
  aoTrocarVisao: (visao: Visao) => void;
  /** Abre a aba Dia já num compromisso ou em "Precisam de você"; o voltar traz de volta. */
  aoAbrirNoDia: (dia: Dia, o: { alvo?: string; fila?: boolean }) => void;
  /** Os compromissos da semana aberta. */
  itens: readonly Compromisso[];
  carregando: boolean;
  /** Mostrando a semana anterior enquanto a nova chega. */
  desatualizado: boolean;
  erro: { causa: string; podeTentar: boolean; aoTentar: () => void } | null;
  comEspelho: boolean;
  /** Abre a folha de marcar; nulo para quem não pode. */
  aoMarcar: (() => void) | null;
  aoPedirDesfecho: (pedido: PedidoDeDesfecho) => void;
  aoMudar: () => void;
  /** O que mora atrás da engrenagem: o espelho, o Calendly e o que ainda não está ligado. */
  ajustes: ReactNode;
}

/**
 * A MOLDURA DAS QUATRO ABAS (29/12/2026, só na Imova): o petróleo com as abas, o título e os
 * controles, e o conteúdo em volta dele.
 *
 * Em Dia, Rota e Dias de visita são duas colunas: a lista no petróleo e, à direita, o que
 * está aberto. Na Semana (`larga`) o petróleo é uma faixa no topo, e a semana usa a tela toda.
 */
export function Moldura({
  comum,
  titulo,
  subtitulo,
  marcar,
  comPessoa = true,
  aoIr,
  aoTrocarPessoa,
  faixa,
  larga = false,
  frase,
  filaAberta = false,
  aoAbrirFila,
  painel,
  cobrindo = false,
  embaixo = false,
  aoVoltar,
  children,
}: {
  comum: ComumDoFoco;
  titulo: string;
  subtitulo: ReactNode;
  /** O botão "+": o que ele faz nesta aba; nulo sem botão. */
  marcar: { rotulo: string; aoClicar: () => void } | null;
  /** De quem é a agenda e as setas de semana; os dias de visita não têm. */
  comPessoa?: boolean;
  aoIr?: (dia: Dia) => void;
  aoTrocarPessoa?: (id: string) => void;
  /** Os dias, embaixo do título. */
  faixa?: ReactNode;
  larga?: boolean;
  /** "3 precisam de você, 1 pediu visita". */
  frase: string | null;
  filaAberta?: boolean;
  aoAbrirFila: () => void;
  /** O lado direito. No celular, cobre a tela (`cobrindo`) ou vem embaixo (`embaixo`). */
  painel?: ReactNode;
  cobrindo?: boolean;
  embaixo?: boolean;
  aoVoltar?: () => void;
  children: ReactNode;
}) {
  const { contexto, dia, hoje, pessoa } = comum;
  const [ajustando, setAjustando] = useState(false);
  const pedeAtencao = useEspelhoComProblema(comum.comEspelho);
  const refDoPainel = usePainelNoCelular(cobrindo, aoVoltar);
  const ir = aoIr ?? comum.aoIrParaDia;

  return (
    <div
      data-tela-cheia=""
      // O cartão de pedidos do canto sai: os mesmos estão em "Precisam de você".
      data-visitas-na-tela={comum.ehAdmin ? '' : undefined}
      className={cn(
        'flex min-h-[calc(100dvh-3.5rem-var(--altura-barra-inferior)-var(--area-segura-inferior))] flex-col bg-card md:min-h-[calc(100dvh-72px-0.75rem)] md:overflow-clip md:rounded-2xl',
        !larga && 'lg:grid lg:grid-cols-[minmax(340px,400px)_minmax(0,1fr)]',
      )}
    >
      <h1 className="sr-only">Agenda</h1>
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          !larga && 'lg:bg-[#0f3a37]',
          embaixo && 'max-lg:contents',
        )}
      >
        <div
          className={cn(
            'flex flex-1 flex-col',
            embaixo && 'max-lg:flex-none',
            !larga &&
              'lg:sticky lg:top-[72px] lg:h-[calc(100dvh-72px-4.5rem)] lg:flex-none lg:overflow-y-auto lg:overscroll-contain lg:px-4 lg:pt-3',
          )}
        >
          <div className={cn('bg-[#0f3a37] px-5 text-white', larga && 'lg:px-8 lg:pt-3')}>
            <Abas visao={comum.visao} aoTrocarVisao={comum.aoTrocarVisao} />
            <div className={cn(larga && 'lg:flex lg:items-end lg:gap-2 lg:pt-6 lg:pb-5')}>
              <div className={cn('flex items-start gap-2 pt-3', larga ? 'lg:contents' : 'lg:pt-6')}>
                <div className="min-w-0 flex-1">
                  <h2
                    className={cn(
                      'font-heading font-semibold tracking-[-0.03em]',
                      larga || titulo.length > 9
                        ? 'text-[34px] lg:text-[38px]'
                        : 'text-[42px] lg:text-[50px]',
                      // Depois do tamanho: o tamanho da letra redefine a altura da linha.
                      'leading-none lg:leading-none',
                    )}
                  >
                    {titulo}
                  </h2>
                  <p className="pt-2 text-[15px] leading-normal text-[#d6e7e4] lg:text-base">
                    {subtitulo}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2 lg:order-last">
                  <BotaoEscuro
                    rotulo={
                      pedeAtencao ? 'Ajustes da agenda: precisa de atenção' : 'Ajustes da agenda'
                    }
                    aoClicar={() => setAjustando(true)}
                  >
                    <Settings2 className="size-5" aria-hidden="true" />
                    {pedeAtencao ? (
                      <span className="absolute top-2 right-2 size-2 rounded-full bg-[#f38121]" />
                    ) : null}
                  </BotaoEscuro>
                  {marcar ? (
                    <BotaoEscuro rotulo={marcar.rotulo} aoClicar={marcar.aoClicar} forte>
                      <Plus className="size-5" aria-hidden="true" />
                    </BotaoEscuro>
                  ) : null}
                </div>
              </div>

              <BotaoGoogleAgenda className={cn('pt-3', larga && 'lg:mr-4 lg:pt-0')} />

              {comPessoa ? (
                <div
                  className={cn(
                    'flex min-h-11 items-center justify-between gap-2 pt-2',
                    larga && 'lg:gap-6 lg:pt-0',
                  )}
                >
                  {comum.comEquipe && contexto.pessoas.length > 1 ? (
                    <Select value={pessoa} onValueChange={aoTrocarPessoa ?? comum.aoTrocarPessoa}>
                      <SelectTrigger
                        aria-label="De quem é a agenda"
                        className="-ml-3 h-11 min-w-0 border-0 bg-transparent px-3 text-[15px] text-[#d6e7e4] shadow-none hover:bg-white/8 lg:h-9 dark:bg-transparent dark:hover:bg-white/8 [&_svg]:text-[#a5c3be]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {contexto.pessoas.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.id === comum.usuarioId ? `${p.nome} (você)` : p.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span />
                  )}
                  <div className="-mr-2.5 flex items-center">
                    {dia === hoje ? null : (
                      <button
                        type="button"
                        onClick={() => ir(hoje)}
                        className="toque h-11 rounded-lg px-3 text-[15px] text-[#d6e7e4] outline-none hover:text-white focus-visible:ring-3 focus-visible:ring-white/50 lg:h-9"
                      >
                        Hoje
                      </button>
                    )}
                    <Seta rotulo="Semana anterior" aoClicar={() => ir(somarDias(dia, -7))}>
                      <ChevronLeft className="size-5" aria-hidden="true" />
                    </Seta>
                    <Seta rotulo="Próxima semana" aoClicar={() => ir(somarDias(dia, 7))}>
                      <ChevronRight className="size-5" aria-hidden="true" />
                    </Seta>
                  </div>
                </div>
              ) : (
                <div className="h-4" />
              )}
            </div>
            {faixa}
          </div>
          {children}
        </div>
        {/* Fora da coluna que gruda no topo: assim ele fica sempre à vista, mesmo com a faixa
            de avisos do navegador empurrando a tela para baixo. */}
        {frase ? (
          <div
            className={cn(
              'sticky bottom-[calc(var(--altura-barra-inferior)+var(--area-segura-inferior))] mt-4 bg-card px-5 md:bottom-0',
              larga ? 'z-10 lg:mt-0 lg:px-8' : 'lg:mt-auto lg:bg-[#0f3a37] lg:px-9 lg:pb-2',
              embaixo && 'max-lg:order-last',
            )}
          >
            <button
              type="button"
              onClick={aoAbrirFila}
              aria-pressed={filaAberta}
              className={cn(
                'toque flex min-h-14 w-full items-center justify-between gap-3 border-t text-left text-[15px] font-semibold text-menta-texto outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                !larga && 'lg:border-white/20 lg:text-white',
              )}
            >
              {frase}
              <ArrowRight className="size-[18px] shrink-0" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {larga ? null : (
        <div
          ref={refDoPainel}
          tabIndex={-1}
          className={cn(
            'min-w-0 flex-col bg-card outline-none lg:block',
            embaixo
              ? 'flex'
              : cobrindo
                ? 'flex max-lg:fixed max-lg:inset-0 max-lg:z-[45]'
                : 'hidden',
          )}
        >
          {painel}
        </div>
      )}

      <Sheet open={ajustando} onOpenChange={setAjustando}>
        <SheetContent
          className="overflow-y-auto sm:max-w-lg"
          // O foco vai para a folha, e não para o primeiro campo: no celular ele abriria o teclado.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
        >
          <SheetHeader>
            <SheetTitle>Ajustes da agenda</SheetTitle>
            <SheetDescription>
              {comum.ehAdmin
                ? 'O Calendly da empresa e o que ainda não está ligado.'
                : 'O que ainda não está ligado.'}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-5 px-4 pb-6">{comum.ajustes}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/**
 * No celular a ficha cobre a tela: a página de trás não rola, o foco entra nela e o Esc
 * volta. No computador os dois lados convivem e nada disso vale.
 */
function usePainelNoCelular(aberto: boolean, aoVoltar?: () => void) {
  const painel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto || window.matchMedia('(min-width: 1024px)').matches) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    painel.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = antes;
    };
  }, [aberto]);
  useEffect(() => {
    if (!aberto || !aoVoltar) return;
    const aoTeclar = (e: KeyboardEvent) => {
      // Uma folha ou menu por cima fecha primeiro.
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      aoVoltar();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [aberto, aoVoltar]);
  return painel;
}

const VISOES: readonly { id: Visao; rotulo: string }[] = [
  { id: 'dia', rotulo: 'Dia' },
  { id: 'semana', rotulo: 'Semana' },
  { id: 'rota', rotulo: 'Rota' },
  ...(DIAS_DE_VISITA_NA_EMPRESA ? [{ id: 'visitas' as const, rotulo: 'Dias de visita' }] : []),
];

function Abas({ visao, aoTrocarVisao }: { visao: Visao; aoTrocarVisao: (v: Visao) => void }) {
  return (
    <div role="tablist" aria-label="Como ver a agenda" className="flex gap-[22px] lg:gap-[26px]">
      {VISOES.map((v) => (
        <button
          key={v.id}
          type="button"
          role="tab"
          aria-selected={v.id === visao}
          onClick={() => aoTrocarVisao(v.id)}
          className={cn(
            'dedo toque h-[54px] border-b-2 text-[15px] whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-white/50',
            v.id === visao
              ? 'border-white font-semibold text-white'
              : 'border-transparent text-[#a5c3be] hover:text-white',
          )}
        >
          {v.rotulo}
        </button>
      ))}
    </div>
  );
}

function BotaoEscuro({
  rotulo,
  aoClicar,
  forte = false,
  children,
}: {
  rotulo: string;
  aoClicar: () => void;
  forte?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={aoClicar}
      aria-label={rotulo}
      title={rotulo}
      className={cn(
        'toque relative flex size-[46px] shrink-0 items-center justify-center rounded-xl text-white outline-none hover:bg-white/22 focus-visible:ring-3 focus-visible:ring-white/50',
        forte && 'bg-white/14',
      )}
    >
      {children}
    </button>
  );
}

function Seta({
  rotulo,
  aoClicar,
  children,
}: {
  rotulo: string;
  aoClicar: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={aoClicar}
      aria-label={rotulo}
      className="toque flex size-11 items-center justify-center rounded-lg text-[#a5c3be] outline-none hover:text-white focus-visible:ring-3 focus-visible:ring-white/50 lg:size-9"
    >
      {children}
    </button>
  );
}

/** Os sete dias. O ponto diz que há compromisso; o traço laranja, qual está aberto. */
export function FaixaDaSemana({
  dia,
  ativo,
  hoje,
  contagem,
  aoEscolher,
  className,
}: {
  /** Um dia qualquer da semana mostrada. */
  dia: Dia;
  /** O dia marcado; sem ele, o próprio `dia`. */
  ativo?: Dia;
  hoje: Dia;
  contagem: ReadonlyMap<Dia, number>;
  aoEscolher: (dia: Dia) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Dias da semana" className={cn('grid grid-cols-7', className)}>
      {diasDaSemana(inicioDaSemana(dia)).map((d) => {
        const quantos = contagem.get(d) ?? 0;
        const marcado = d === (ativo ?? dia);
        return (
          <button
            key={d}
            type="button"
            aria-pressed={marcado}
            aria-current={d === hoje ? 'date' : undefined}
            aria-label={`${rotuloDiaPorExtenso(d)}, ${
              quantos === 0
                ? 'sem compromisso'
                : `${quantos} ${quantos === 1 ? 'compromisso' : 'compromissos'}`
            }`}
            onClick={() => aoEscolher(d)}
            className={cn(
              'toque flex min-h-[62px] flex-col items-center border-b-2 pt-1.5 outline-none focus-visible:ring-3 focus-visible:ring-white/50',
              marcado
                ? 'border-[#f38121] text-white'
                : 'border-white/20 text-[#a5c3be] hover:text-white',
            )}
          >
            <span className="text-[13px] leading-tight first-letter:uppercase">
              {rotuloSemanaCurto(d)}
            </span>
            <span className="numerico font-heading text-[19px] leading-tight font-semibold">
              {numeroDoDia(d)}
            </span>
            <span
              aria-hidden="true"
              className={cn('mt-1 size-1 rounded-full bg-current', quantos === 0 && 'invisible')}
            />
          </button>
        );
      })}
    </div>
  );
}

/** "Agenda de Janio Ramalho, só leitura", na agenda que a pessoa só acompanha. */
export function SoLeitura({ comum }: { comum: ComumDoFoco }) {
  if (!comum.soLeitura) return null;
  return (
    <p className="pb-3 text-[15px] text-muted-foreground lg:px-5 lg:text-[#a5c3be]">
      Agenda de {nomeDaPessoa(comum) ?? 'outra pessoa'}, só leitura
    </p>
  );
}

export function nomeDaPessoa(comum: ComumDoFoco): string | null {
  return (
    comum.contexto.pessoas.find((p) => p.id === comum.pessoa)?.nome ??
    (comum.pessoa === comum.usuarioId ? comum.usuarioNome : null)
  );
}

export function Esqueleto() {
  return (
    <div className="flex flex-col gap-6 lg:px-5" aria-label="Carregando a agenda">
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid animate-pulse grid-cols-[62px_1fr] lg:grid-cols-[72px_1fr]">
          <span className="h-4 w-10 rounded bg-muted lg:bg-white/12" />
          <span className="flex flex-col gap-2">
            <span className="h-4 w-2/3 rounded bg-muted lg:bg-white/12" />
            <span className="h-3 w-1/2 rounded bg-muted lg:bg-white/8" />
          </span>
        </div>
      ))}
    </div>
  );
}
