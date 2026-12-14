'use client';

import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ChevronDown, Thermometer } from 'lucide-react';

import { cn } from '@/lib/utils';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SeletorDeAba } from '@/components/ui/abas';
import { FaixaDeslizante } from '@/components/ui/faixa-deslizante';

import {
  type TarefaAoVivo,
  estadoAoVivo,
  juntarAviso,
  lerAviso,
  proximaMudanca,
  vale,
} from './ao-vivo';
import { FICHAS } from './fichas';
import {
  type Agente,
  type CartaoDoAgente,
  type Painel,
  CHAVE_DO_PAINEL,
  TAREFAS,
  carregarPainel,
  fraseDoEsperando,
} from './agentes-dados';
import {
  AGENTES_DO_PROCESSO,
  type AcaoDoAgente,
  type AgenteDoProcesso,
  type ItemDaLista,
  type ListaDosProcessos,
  type Passo,
  type Processo,
  NOME_DO_AGENTE,
  diaCurto,
  diaDe,
  doAgente,
  horaDe,
  nomeDoDia,
  paraQuem,
  principalDaAcao,
  quemFezOQue,
} from './processo';
import {
  CHAVE_DOS_PROCESSOS,
  carregarAcoes,
  carregarLista,
  carregarProcesso,
  chaveDaLista,
  chaveDasAcoes,
  chaveDoProcesso,
} from './processos-dados';

/** Quanto esperar depois de uma mudança no diário antes de ler tudo de novo (junta as rajadas). */
const ESPERA_DO_ECO_MS = 4_000;

/** De onde vêm os dados: o banco, ou outra fonte (a prévia local lê um arquivo). */
export interface FontesDosAgentes {
  readonly painel: () => Promise<Painel | null>;
  readonly lista: () => Promise<ListaDosProcessos | null>;
  readonly processo: (id: string) => Promise<Processo | null>;
  readonly acoes: (agente: AgenteDoProcesso) => Promise<AcaoDoAgente[]>;
  /** Escuta o diário: cada tarefa que começa ou termina chega aqui na hora. Devolve o "parar". */
  readonly escutar?: (aoMudar: (novo: unknown) => void) => () => void;
}
const DO_BANCO: FontesDosAgentes = {
  painel: carregarPainel,
  lista: carregarLista,
  processo: carregarProcesso,
  acoes: carregarAcoes,
};

/** A função de cada um, curta, como no protótipo aprovado (cabe no crachá). */
const FUNCAO: Readonly<Record<AgenteDoProcesso, string>> = {
  diretor: 'Recebe cada demanda e diz qual agente faz',
  corretor: 'Conversa com os clientes no WhatsApp',
  funil: 'Conhece cada cliente e diz à equipe o próximo passo',
  avaliadora: 'Aprende com o que funciona e dá nota ao atendimento',
  cientista: 'Estuda o mercado',
  oportunidades: 'Acha terrenos bons para a Imova captar',
  prospeccao: 'Vende cada anúncio, achando quem compra',
};

const ehAgenteDoProcesso = (v: unknown): v is AgenteDoProcesso =>
  typeof v === 'string' && (AGENTES_DO_PROCESSO as readonly string[]).includes(v);

const TEMPERATURA: Readonly<Record<string, string>> = {
  frio: 'bg-frio-fundo text-frio-texto',
  morno: 'bg-morno-fundo text-morno-texto',
  quente: 'bg-quente-fundo text-quente-texto',
};

function escutarDiario(aoMudar: (novo: unknown) => void): () => void {
  const supabase = createClient();
  const canal = supabase.channel(`agentes-${crypto.randomUUID().slice(0, 8)}`);
  canal.on('postgres_changes', { event: '*', schema: 'public', table: 'agentes_diario' }, (p) =>
    aoMudar(p.new),
  );
  canal.on(
    'postgres_changes',
    { event: 'INSERT', schema: 'public', table: 'diretor_passagens' },
    (p) => aoMudar(p.new),
  );
  canal.subscribe();
  return () => void supabase.removeChannel(canal);
}

// ---------------------------------------------------------------------------
// O estado da tela mora no endereço: o "voltar" do navegador e do celular volta um passo aqui
// dentro, e o link de um processo pode ser mandado para outra pessoa.
//   aba=agente  → "Por agente" (senão, Processos)
//   p=<id>      → o processo aberto ("c:<conversa>" ou "m:AAAA-MM-DD")
//   f=<agente>  → o filtro do passo a passo
//   ag=<agente> → o agente de "Por agente"
//   passo=<id>  → o passo para onde "Ver no processo" leva
// ---------------------------------------------------------------------------

type Aba = 'processos' | 'agente';
interface Estado {
  readonly aba: Aba;
  readonly p: string | null;
  readonly f: AgenteDoProcesso | null;
  readonly ag: AgenteDoProcesso;
  readonly passo: string | null;
}

function useEstadoDaTela() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const estado: Estado = {
    aba: params.get('aba') === 'agente' ? 'agente' : 'processos',
    p: params.get('p'),
    f: ehAgenteDoProcesso(params.get('f')) ? (params.get('f') as AgenteDoProcesso) : null,
    ag: ehAgenteDoProcesso(params.get('ag')) ? (params.get('ag') as AgenteDoProcesso) : 'corretor',
    passo: params.get('passo'),
  };
  const ir = (muda: Partial<Estado>, empilha: boolean) => {
    const novo = { ...estado, ...muda };
    const q = new URLSearchParams();
    if (novo.aba === 'agente') q.set('aba', 'agente');
    if (novo.p) q.set('p', novo.p);
    if (novo.f) q.set('f', novo.f);
    if (novo.aba === 'agente' || novo.ag !== 'corretor') q.set('ag', novo.ag);
    if (novo.passo) q.set('passo', novo.passo);
    const url = q.size ? `${pathname}?${q.toString()}` : pathname;
    if (empilha) router.push(url, { scroll: false });
    else router.replace(url, { scroll: false });
  };
  return { estado, ir };
}

/**
 * A aba Agentes, versão 3 (Imova, 14/12/2026). Pedido do dono: "quero ver exatamente o que cada
 * agente fez naquele processo, de forma clara e explícita". Protótipo aprovado depois de três
 * conferências (cliques, dados e textos) e "Pode construir".
 *   - A equipe: um crachá por agente, com as tarefas de hoje e a última (ou o que faz agora).
 *   - Processos: cada conversa com cliente ou parceiro dos últimos 7 dias, e cada dia do mercado.
 *     Aberto, diz como está agora, quem fez o quê e o passo a passo, com o conteúdo de cada passo.
 *   - Por agente: tudo o que um agente fez na semana, com a ficha e o que espera a equipe.
 * Atualiza sozinha: escuta o diário no Realtime e, por garantia, lê de novo a cada minuto. Não gasta
 * crédito de IA.
 */
export function TelaAgentes({ fontes = DO_BANCO }: { fontes?: FontesDosAgentes }) {
  const { estado, ir } = useEstadoDaTela();
  const painel = useQuery({
    queryKey: CHAVE_DO_PAINEL,
    queryFn: fontes.painel,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  const lista = useQuery({
    queryKey: chaveDaLista(),
    queryFn: fontes.lista,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  const vivo = useAoVivo(fontes, painel.data ?? null);

  const escolherAgente = (ag: AgenteDoProcesso) =>
    ir({ aba: 'agente', ag, passo: null }, estado.aba !== 'agente');

  return (
    <div className="flex w-full max-w-6xl flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
          Agentes
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Cada processo, passo a passo: quem agiu, o que disse ou concluiu, e para quem entregou o
          resultado. Abrir esta tela não gasta crédito de IA.
        </p>
      </header>

      {painel.isPending || lista.isPending ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : painel.isError || lista.isError ? (
        <p role="alert" className="text-sm text-destructive-texto">
          Não deu para carregar os agentes. Recarregue a página.
        </p>
      ) : !painel.data || !lista.data ? (
        <p className="text-sm text-muted-foreground">Esta tela é da gestão (admin e gestor).</p>
      ) : (
        <>
          <Equipe
            painel={painel.data}
            lista={lista.data}
            vivo={vivo}
            ativo={estado.aba === 'agente' ? estado.ag : null}
            aoEscolher={escolherAgente}
          />
          <SeletorDeAba
            rotulo="O que ver"
            itens={[
              { id: 'processos', rotulo: 'Processos', contagem: lista.data.itens.length },
              { id: 'agente', rotulo: 'Por agente' },
            ]}
            ativo={estado.aba}
            aoTrocar={(aba) => ir({ aba, passo: null }, true)}
          />
          {estado.aba === 'processos' ? (
            <Processos lista={lista.data} estado={estado} ir={ir} fontes={fontes} />
          ) : (
            <PorAgente
              key={estado.ag}
              agente={estado.ag}
              painel={painel.data}
              fontes={fontes}
              aoEscolher={(ag) => ir({ ag }, false)}
              aoVer={(processo, passo) =>
                ir({ aba: 'processos', p: processo, f: estado.ag, passo }, true)
              }
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * O diário ao vivo: cada aviso entra na hora (o crachá diz o que o agente está fazendo) e, 4 s
 * depois, juntando as rajadas, a tela relê o painel e os processos.
 */
function useAoVivo(fontes: FontesDosAgentes, painel: Painel | null): TarefaAoVivo[] {
  const clientes = useQueryClient();
  const [vivo, setVivo] = useState<TarefaAoVivo[]>([]);
  const [tique, setTique] = useState(0);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const escutar = useRef(fontes.escutar ?? escutarDiario);

  useEffect(() => {
    const parar = escutar.current((novo) => {
      const t = lerAviso(novo);
      if (t) setVivo((l) => juntarAviso(l, t));
      if (espera.current !== null) return;
      espera.current = setTimeout(() => {
        espera.current = null;
        void clientes.invalidateQueries({ queryKey: CHAVE_DO_PAINEL });
        void clientes.invalidateQueries({ queryKey: CHAVE_DOS_PROCESSOS });
      }, ESPERA_DO_ECO_MS);
    });
    return () => {
      if (espera.current !== null) clearTimeout(espera.current);
      parar();
    };
  }, [clientes]);

  // Na hora em que alguém deve deixar de aparecer trabalhando, o crachá se refaz.
  useEffect(() => {
    const agora = Date.now();
    const quando = proximaMudanca(vivo, painel?.agentes ?? [], agora);
    if (quando === null) return;
    const t = setTimeout(
      () => {
        setVivo((l) => l.filter((x) => vale(x)));
        setTique((n) => n + 1);
      },
      Math.max(250, quando - agora + 250),
    );
    return () => clearTimeout(t);
  }, [vivo, painel, tique]);

  return vivo;
}

// ---------------------------------------------------------------------------
// Peças pequenas
// ---------------------------------------------------------------------------

function Avatar({ agente, pequeno = false }: { agente: AgenteDoProcesso; pequeno?: boolean }) {
  return (
    <span
      data-agente={agente}
      aria-hidden="true"
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full bg-(--ag) font-semibold text-background',
        pequeno ? 'size-5 text-[11px]' : 'size-8 text-sm',
      )}
    >
      {NOME_DO_AGENTE[agente][0]}
    </span>
  );
}

function ChipDaTemperatura({ t }: { t: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-px text-xs font-semibold',
        TEMPERATURA[t] ?? 'bg-muted',
      )}
    >
      {t}
    </span>
  );
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

// ---------------------------------------------------------------------------
// A equipe (os crachás)
// ---------------------------------------------------------------------------

interface PropsDaEquipe {
  painel: Painel;
  lista: ListaDosProcessos;
  vivo: readonly TarefaAoVivo[];
  ativo: AgenteDoProcesso | null;
  aoEscolher: (a: AgenteDoProcesso) => void;
}

/** No celular, os crachás passam de lado; do `md` para cima, uma grade. */
function Equipe(props: PropsDaEquipe) {
  return (
    <>
      <EquipeEstreita {...props} />
      <EquipeLarga {...props} />
    </>
  );
}

function EquipeEstreita({ painel, lista, vivo, ativo, aoEscolher }: PropsDaEquipe) {
  const cartoes = new Map<Agente, CartaoDoAgente>(painel.agentes.map((c) => [c.agente, c]));
  return (
    <FaixaDeslizante rotulo="A equipe de agentes" ativo={ativo} sangria className="md:hidden">
      {AGENTES_DO_PROCESSO.map((a) => (
        <Cracha
          key={a}
          agente={a}
          cartao={a === 'diretor' ? null : (cartoes.get(a) ?? null)}
          lista={lista}
          vivo={vivo}
          ativo={ativo === a}
          aoEscolher={aoEscolher}
          className="w-[min(46vw,11rem)]"
        />
      ))}
    </FaixaDeslizante>
  );
}

function EquipeLarga(props: PropsDaEquipe) {
  const cartoes = new Map<Agente, CartaoDoAgente>(props.painel.agentes.map((c) => [c.agente, c]));
  return (
    <div
      role="group"
      aria-label="A equipe de agentes"
      className="hidden grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2.5 md:grid"
    >
      {AGENTES_DO_PROCESSO.map((a) => (
        <Cracha
          key={a}
          agente={a}
          cartao={a === 'diretor' ? null : (cartoes.get(a) ?? null)}
          lista={props.lista}
          vivo={props.vivo}
          ativo={props.ativo === a}
          aoEscolher={props.aoEscolher}
          className="row-span-4 grid grid-rows-subgrid"
        />
      ))}
    </div>
  );
}

function Cracha({
  agente,
  cartao,
  lista,
  vivo,
  ativo,
  aoEscolher,
  className,
}: {
  agente: AgenteDoProcesso;
  cartao: CartaoDoAgente | null;
  lista: ListaDosProcessos;
  vivo: readonly TarefaAoVivo[];
  ativo: boolean;
  aoEscolher: (a: AgenteDoProcesso) => void;
  className?: string;
}) {
  const hoje = agente === 'diretor' ? lista.diretor.hoje : (cartao?.hoje.feitas ?? 0);
  const ao = cartao ? estadoAoVivo(cartao, vivo) : null;
  let ultima: string | null = null;
  if (agente === 'diretor') {
    const u = lista.diretor.ultima;
    if (u) ultima = `${quandoCurto(u.em)} · ${minuscula(u.texto)}`;
  } else if (cartao?.ultima?.em) {
    ultima = `${quandoCurto(cartao.ultima.em)} · ${minuscula(TAREFAS[cartao.ultima.tarefa] ?? 'uma tarefa')}`;
  }
  return (
    <button
      type="button"
      data-agente={agente}
      aria-pressed={ativo}
      onClick={() => aoEscolher(agente)}
      className={cn(
        'toque flex flex-col gap-1.5 rounded-xl border border-hairline bg-card p-3 text-left align-top transition-colors hover:border-foreground/30',
        'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        ativo && 'border-(--ag) ring-1 ring-(--ag)',
        className,
      )}
    >
      <span className="flex flex-col items-start gap-1.5 leading-tight font-semibold">
        <Avatar agente={agente} />
        {NOME_DO_AGENTE[agente]}
      </span>
      <span className="text-[13px] leading-snug text-muted-foreground">{FUNCAO[agente]}</span>
      <span className="numerico text-[13px] md:self-end">
        <b className="mr-1 text-xl font-semibold">{hoje}</b>
        {hoje === 1 ? 'tarefa' : 'tarefas'} hoje
      </span>
      <span
        className={cn(
          'text-[13px] leading-snug',
          ao?.estado === 'com_problema'
            ? 'font-medium text-destructive-texto'
            : 'text-muted-foreground',
          ao?.fazendo && 'font-medium text-foreground',
        )}
      >
        {ao?.fazendo ??
          (ao?.estado === 'com_problema'
            ? ao.frase
            : ultima
              ? `Última: ${ultima}`
              : 'Nada nos últimos 7 dias')}
      </span>
    </button>
  );
}

const minuscula = (s: string) => (s ? s[0]!.toLowerCase() + s.slice(1) : s);
/** "14:10" hoje; "ontem 14:10"; "12/12 14:10". */
function quandoCurto(iso: string): string {
  const d = diaCurto(diaDe(iso));
  return d === 'hoje' ? horaDe(iso) : `${d} ${horaDe(iso)}`;
}

// ---------------------------------------------------------------------------
// Processos
// ---------------------------------------------------------------------------

function Processos({
  lista,
  estado,
  ir,
  fontes,
}: {
  lista: ListaDosProcessos;
  estado: Estado;
  ir: (muda: Partial<Estado>, empilha: boolean) => void;
  fontes: FontesDosAgentes;
}) {
  // No computador, sem nada escolhido, o primeiro processo fica aberto ao lado da lista. No
  // celular, sem nada escolhido, aparece só a lista; escolhido, só o processo.
  const escolhido = estado.p;
  const aberto = escolhido ?? lista.itens[0]?.id ?? null;
  const voltarPara = useRef<string | null>(null);
  const trilho = useRef<HTMLElement>(null);

  // A lista rola sozinha (são dezenas de processos): o aberto fica à vista dentro dela, sem
  // rolar a página (o "Ver no processo" chega com a lista em outro ponto).
  useEffect(() => {
    const nav = trilho.current;
    if (!nav || !aberto || nav.scrollHeight <= nav.clientHeight) return;
    const el = nav.querySelector<HTMLElement>(`[data-processo="${CSS.escape(aberto)}"]`);
    if (!el) return;
    const n = nav.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    if (e.top < n.top) nav.scrollTop -= n.top - e.top + 8;
    else if (e.bottom > n.bottom) nav.scrollTop += e.bottom - n.bottom + 8;
  }, [aberto]);

  if (lista.itens.length === 0) {
    return (
      <p className="rounded-xl bg-card p-4 text-sm text-muted-foreground sombra-base">
        Nenhum agente trabalhou num processo nos últimos 7 dias.
      </p>
    );
  }

  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <nav
        aria-label="Processos"
        ref={trilho}
        className={cn(
          'flex flex-col gap-2 md:sticky md:top-3 md:max-h-[calc(100dvh-1.5rem)] md:overflow-y-auto md:p-0.5 md:pr-1.5',
          escolhido && 'max-md:hidden',
        )}
      >
        {lista.itens.map((it) => (
          <ItemDoProcesso
            key={it.id}
            it={it}
            atual={it.id === aberto}
            aoAbrir={() => {
              voltarPara.current = it.id;
              ir({ p: it.id, f: null, passo: null }, true);
              if (window.matchMedia('(max-width: 47.99rem)').matches) window.scrollTo({ top: 0 });
            }}
          />
        ))}
      </nav>
      {aberto ? (
        <div className={cn('flex min-w-0 flex-col gap-4', !escolhido && 'max-md:hidden')}>
          <Button
            type="button"
            variant="outline"
            className="toque h-11 self-start md:hidden"
            onClick={() => {
              ir({ p: null, f: null, passo: null }, false);
              const id = voltarPara.current ?? aberto;
              setTimeout(() => {
                const el = document.querySelector<HTMLElement>(
                  `[data-processo="${CSS.escape(id)}"]`,
                );
                el?.scrollIntoView({ block: 'center' });
                el?.focus({ preventScroll: true });
              }, 50);
            }}
          >
            <ArrowLeft aria-hidden="true" />
            Processos
          </Button>
          <DetalheDoProcesso
            key={aberto}
            id={aberto}
            item={lista.itens.find((x) => x.id === aberto) ?? null}
            filtro={estado.f}
            passo={estado.passo}
            fontes={fontes}
            aoFiltrar={(f) => ir({ f, passo: null }, false)}
            aoChegar={() => ir({ passo: null }, false)}
          />
        </div>
      ) : null}
    </div>
  );
}

function ItemDoProcesso({
  it,
  atual,
  aoAbrir,
}: {
  it: ItemDaLista;
  atual: boolean;
  aoAbrir: () => void;
}) {
  const d0 = diaDe(it.comeco);
  const d1 = diaDe(it.fim);
  const quando =
    d0 === d1
      ? `${maiusc(diaCurto(d1))} ${horaDe(it.comeco)}–${horaDe(it.fim)}`
      : `${maiusc(diaCurto(d0))} a ${diaCurto(d1)}`;
  return (
    <button
      type="button"
      data-processo={it.id}
      aria-current={atual ? 'true' : undefined}
      onClick={aoAbrir}
      className={cn(
        'toque flex w-full flex-col gap-1.5 rounded-xl border border-hairline bg-card px-3.5 py-3 text-left transition-colors hover:border-foreground/30',
        'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        atual && 'md:border-primary md:ring-1 md:ring-primary',
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{it.nome}</span>
        <span className="numerico shrink-0 text-[13px] whitespace-nowrap text-muted-foreground">
          {quando}
        </span>
      </span>
      <span className="text-sm leading-snug text-muted-foreground">{it.assunto}</span>
      <span
        className="flex flex-wrap items-center gap-0.5"
        aria-label={`Agentes: ${it.agentes.map((a) => NOME_DO_AGENTE[a]).join(', ')}`}
      >
        {it.agentes.map((a, i) => (
          <Fragment key={a}>
            {i > 0 ? (
              <span aria-hidden="true" className="text-xs text-muted-foreground">
                ›
              </span>
            ) : null}
            <Avatar agente={a} pequeno />
          </Fragment>
        ))}
      </span>
      <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium">
        {it.temperatura ? <ChipDaTemperatura t={it.temperatura} /> : null}
        {it.estado}
      </span>
    </button>
  );
}

const maiusc = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

function DetalheDoProcesso({
  id,
  item,
  filtro,
  passo,
  fontes,
  aoFiltrar,
  aoChegar,
}: {
  id: string;
  item: ItemDaLista | null;
  filtro: AgenteDoProcesso | null;
  passo: string | null;
  fontes: FontesDosAgentes;
  aoFiltrar: (f: AgenteDoProcesso | null) => void;
  aoChegar: () => void;
}) {
  const consulta = useQuery({
    queryKey: chaveDoProcesso(id),
    queryFn: () => fontes.processo(id),
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  const p = consulta.data;
  const resumo = useMemo(() => (p ? quemFezOQue(p.passos) : []), [p]);

  // "Ver no processo": leva ao passo, que pisca uma vez; depois o endereço esquece o passo.
  useEffect(() => {
    if (!passo || !p) return;
    const el = document.getElementById(`passo-${passo}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
    el.classList.add('passo-brilha');
    const t = setTimeout(() => {
      el.classList.remove('passo-brilha');
      aoChegar();
    }, 2_600);
    return () => clearTimeout(t);
    // aoChegar muda a cada render; só o passo e o processo importam aqui.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passo, p]);

  if (consulta.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (consulta.isError) {
    return (
      <p role="alert" className="text-sm text-destructive-texto">
        Não deu para carregar este processo. Tente de novo.
      </p>
    );
  }
  if (!p) {
    return (
      <p className="rounded-xl bg-card p-4 text-sm text-muted-foreground sombra-base">
        Este processo não está mais nos últimos 7 dias.
      </p>
    );
  }

  const nome = p.nome;
  const filtroValido = filtro && resumo.some((r) => r.agente === filtro) ? filtro : null;
  const dias: { dia: string; passos: Passo[] }[] = [];
  for (const s of p.passos) {
    const d = diaDe(s.em);
    if (dias.at(-1)?.dia !== d) dias.push({ dia: d, passos: [] });
    dias.at(-1)!.passos.push(s);
  }

  return (
    <>
      <section
        aria-labelledby="processo-nome"
        className="rounded-xl bg-card p-4 sombra-base md:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="processo-nome" className="font-heading text-2xl leading-tight md:text-[28px]">
              {nome}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{p.assunto}</p>
          </div>
          {p.conversa ? (
            <Button asChild className="toque h-11 md:h-9">
              <Link href={`/conversas?cliente=${p.conversa}`}>Abrir conversa</Link>
            </Button>
          ) : (
            <Button asChild variant="outline" className="toque h-11 md:h-9">
              <Link href="/inteligencia">Ver o mercado</Link>
            </Button>
          )}
        </div>
        {item?.temperatura ? (
          <p className="mt-2 flex items-center gap-1.5 text-sm">
            <ChipDaTemperatura t={item.temperatura} /> {item.estado}
          </p>
        ) : item ? (
          <p className="mt-2 text-sm text-muted-foreground">{item.estado}</p>
        ) : null}
        <p className="mt-3 rounded-lg bg-morno-fundo px-3.5 py-2.5 text-[15px] leading-relaxed">
          <b className="text-morno-texto">Como está agora:</b> {p.agora}
        </p>
      </section>

      <section aria-labelledby="quem-fez" className="flex flex-col gap-2">
        <div>
          <h3 id="quem-fez" className="text-base font-semibold">
            Quem fez o quê
          </h3>
          <p className="text-sm text-muted-foreground">
            {resumo.length === 1
              ? 'Um agente trabalhou neste processo. Toque nele para ver só os passos dele.'
              : `${resumo.length} agentes trabalharam neste processo. Toque num deles para ver só os passos dele.`}
          </p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]">
          {resumo.map((r) => (
            <button
              key={r.agente}
              type="button"
              data-agente={r.agente}
              aria-pressed={filtroValido === r.agente}
              onClick={() => aoFiltrar(filtroValido === r.agente ? null : r.agente)}
              className={cn(
                'toque flex flex-col gap-1.5 rounded-xl border border-hairline bg-card p-3 text-left transition-colors hover:border-foreground/30',
                'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                filtroValido === r.agente && 'border-(--ag) ring-1 ring-(--ag)',
              )}
            >
              <span className="flex items-center gap-2 font-semibold">
                <Avatar agente={r.agente} />
                {NOME_DO_AGENTE[r.agente]}
                <span className="numerico ml-auto text-[13px] font-normal text-muted-foreground">
                  {plural(r.total, 'passo', 'passos')}
                </span>
              </span>
              <ul className="flex flex-col gap-0.5 text-sm leading-snug">
                {r.itens.map((i) => (
                  <li key={i.texto}>
                    {i.n > 1 ? <b className="numerico text-(--ag)">{i.n}× </b> : null}
                    {i.texto}
                  </li>
                ))}
              </ul>
            </button>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="passo-a-passo"
        className="rounded-xl bg-card p-4 sombra-base md:p-5"
      >
        <h3 id="passo-a-passo" className="text-base font-semibold">
          Passo a passo
        </h3>
        <p className="mb-3 text-sm text-muted-foreground">
          Na ordem em que aconteceu. As falas do cliente e da equipe aparecem entre os passos, para
          você ver o que levou cada agente a agir.
        </p>
        <FaixaDeslizante
          rotulo="Filtrar por agente"
          ativo={filtroValido ?? 'todos'}
          className="mb-2"
        >
          <button
            type="button"
            aria-pressed={!filtroValido}
            onClick={() => aoFiltrar(null)}
            className={estiloDoFiltro(!filtroValido)}
          >
            Todos{' '}
            <span className="numerico font-normal text-muted-foreground">{p.passos.length}</span>
          </button>
          {resumo.map((r) => (
            <button
              key={r.agente}
              type="button"
              aria-pressed={filtroValido === r.agente}
              onClick={() => aoFiltrar(filtroValido === r.agente ? null : r.agente)}
              className={estiloDoFiltro(filtroValido === r.agente)}
            >
              <Avatar agente={r.agente} pequeno />
              {NOME_DO_AGENTE[r.agente]}{' '}
              <span className="numerico font-normal text-muted-foreground">{r.total}</span>
            </button>
          ))}
        </FaixaDeslizante>
        {dias.map((g) => (
          <div key={g.dia}>
            <h4 className="mt-4 mb-2 flex items-center gap-2.5 text-[13px] font-semibold text-muted-foreground after:h-px after:flex-1 after:bg-hairline">
              {nomeDoDia(g.dia)}
            </h4>
            <ol className="relative flex flex-col gap-2 pl-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[7px] before:w-0.5 before:rounded before:bg-hairline">
              <LinhaDoDia passos={g.passos} filtro={filtroValido} nome={nome} />
            </ol>
          </div>
        ))}
      </section>
    </>
  );
}

const estiloDoFiltro = (ativo: boolean) =>
  cn(
    'toque inline-flex h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-medium whitespace-nowrap md:h-9',
    'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
    ativo
      ? 'border-foreground bg-muted ring-1 ring-foreground'
      : 'border-hairline bg-card hover:border-foreground/30',
  );

function LinhaDoDia({
  passos,
  filtro,
  nome,
}: {
  passos: readonly Passo[];
  filtro: AgenteDoProcesso | null;
  nome: string;
}) {
  const out: ReactNode[] = [];
  let escondidos = 0;
  const fecha = (chave: string) => {
    if (!escondidos) return;
    out.push(
      <li key={`oculto-${chave}`} className="py-0.5 text-[13px] text-muted-foreground italic">
        {plural(escondidos, 'passo', 'passos')} de outros agentes, do cliente ou da equipe
      </li>,
    );
    escondidos = 0;
  };
  for (const s of passos) {
    if (!filtro || doAgente(s, filtro)) {
      fecha(s.id);
      out.push(<PassoNaLinha key={s.id} s={s} nome={nome} />);
    } else escondidos++;
  }
  fecha('fim');
  return <>{out}</>;
}

/** O ponto colorido na linha do tempo, na cor de quem fez o passo. */
function Item({
  s,
  agente,
  className,
  ponto = 'before:top-4',
  children,
}: {
  s: Passo;
  agente: AgenteDoProcesso | 'pessoa';
  className?: string;
  /** A altura do ponto, para ficar na linha do texto (a linha pequena é mais baixa que o cartão). */
  ponto?: string;
  children: ReactNode;
}) {
  return (
    <li
      id={`passo-${s.id}`}
      tabIndex={-1}
      data-agente={agente}
      className={cn(
        'relative scroll-mt-24 outline-none before:absolute before:-left-[19px] before:size-2.5 before:rounded-full before:bg-(--ag) before:ring-3 before:ring-card',
        ponto,
        className,
      )}
    >
      {children}
    </li>
  );
}

const Hora = ({ em }: { em: string }) => (
  <span className="numerico shrink-0 text-[13px] whitespace-nowrap text-muted-foreground">
    {horaDe(em)}
  </span>
);

const ESTILO_DO_BLOCO: Readonly<Record<string, string>> = {
  fala: 'inline-block rounded-[12px_12px_12px_4px] bg-primary/12 px-2.5 py-1.5',
  destaque: 'inline-block rounded-lg bg-morno-fundo px-2.5 py-1 font-semibold',
  erro: 'font-semibold text-destructive-texto',
  nota: 'font-semibold',
  temp: 'font-semibold',
  ok: 'font-semibold text-primary',
};

function PassoNaLinha({ s, nome }: { s: Passo; nome: string }) {
  switch (s.tipo) {
    case 'cliente':
      return (
        <Item
          s={s}
          agente="pessoa"
          ponto="before:top-1.5"
          className="flex flex-col items-start gap-1"
        >
          <span className="text-[13px] text-muted-foreground">
            {horaDe(s.em)} · {nome} escreveu
          </span>
          {s.falas.map((f, i) => (
            <span
              key={i}
              className="max-w-[52ch] rounded-[4px_12px_12px_12px] border border-hairline bg-card px-2.5 py-1.5 text-[15px] break-words"
            >
              {f}
            </span>
          ))}
        </Item>
      );
    case 'auto':
      return (
        <Item
          s={s}
          agente="pessoa"
          ponto="before:top-2"
          className="flex items-baseline gap-3 py-0.5 text-sm text-muted-foreground"
        >
          <Hora em={s.em} />
          <span>Mensagem automática de boas-vindas enviada: “{s.texto}”</span>
        </Item>
      );
    case 'equipe':
      return (
        <Item
          s={s}
          agente="pessoa"
          className="flex flex-col gap-1 rounded-xl bg-muted px-3.5 py-2.5 text-[15px]"
        >
          <span className="text-[13px] font-semibold">
            {horaDe(s.em)} · {s.quem}, da equipe,{' '}
            {s.fotos ? `mandou ${plural(s.fotos, 'foto', 'fotos')} para ${nome}` : 'escreveu'}
          </span>
          {s.texto ? <span className="break-words">{s.texto}</span> : null}
        </Item>
      );
    case 'admins':
      return (
        <Item
          s={s}
          agente="pessoa"
          className="flex flex-col gap-1 rounded-xl bg-muted px-3.5 py-2.5 text-[15px]"
        >
          <span className="text-[13px] font-semibold">
            {horaDe(s.em)} · {s.quem}, da equipe, respondeu à pergunta do Corretor: {s.como}
          </span>
          {s.pergunta ? (
            <span>
              <span className="text-[13px] text-muted-foreground">Pergunta:</span> {s.pergunta}
            </span>
          ) : null}
          {s.texto ? (
            <span>
              <b>Resposta:</b> {s.texto}
              {s.enviada ? (
                <span className="text-[13px] text-muted-foreground">
                  {' '}
                  · enviada para {nome} na hora
                </span>
              ) : null}
            </span>
          ) : (
            <span>O Corretor releu o caderno e respondeu sozinho.</span>
          )}
        </Item>
      );
    case 'diretor':
      return (
        <Item s={s} agente="diretor" ponto="before:top-3" className="py-0.5 text-sm leading-7">
          <span className="mr-1.5">
            <Hora em={s.em} />
          </span>
          <span className="mx-1 inline-block align-[-5px]">
            <Avatar agente="diretor" pequeno />
          </span>
          <b>Diretor</b>
          <span aria-hidden="true" className="mx-1 text-muted-foreground">
            →
          </span>
          {s.para ? (
            <>
              <span className="mx-1 inline-block align-[-5px]">
                <Avatar agente={s.para} pequeno />
              </span>
              <b>{NOME_DO_AGENTE[s.para]}</b>
            </>
          ) : null}
          : {s.texto}
        </Item>
      );
    case 'agente':
      if (s.leve) {
        return (
          <Item
            s={s}
            agente={s.agente}
            ponto="before:top-2"
            className="flex items-baseline gap-3 py-0.5 text-sm text-muted-foreground"
          >
            <Hora em={s.em} />
            <span>
              <span className="font-semibold text-(--ag)">{NOME_DO_AGENTE[s.agente]}</span> ·{' '}
              {s.titulo}
              {s.blocos[0] ? `: ${s.blocos[0].texto}` : ''}
            </span>
          </Item>
        );
      }
      return (
        <Item s={s} agente={s.agente}>
          <div className="flex flex-col gap-2 rounded-xl border border-hairline bg-card px-3.5 py-3">
            <div className="flex items-center gap-2">
              <Avatar agente={s.agente} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-(--ag)">
                  {NOME_DO_AGENTE[s.agente]}
                </div>
                <div
                  className={cn('leading-snug font-semibold', s.erro && 'text-destructive-texto')}
                >
                  {s.titulo}
                </div>
              </div>
              <Hora em={s.em} />
            </div>
            {s.blocos.length ? (
              <dl className="grid gap-x-3 gap-y-1 text-[15px] leading-relaxed sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)]">
                {s.blocos.map((b, i) => (
                  <Fragment key={i}>
                    <dt className="pt-1.5 text-[13px] text-muted-foreground sm:pt-0.5">
                      {b.rotulo}
                    </dt>
                    <dd className="m-0 break-words">
                      <span
                        className={cn(
                          b.jeito ? ESTILO_DO_BLOCO[b.jeito] : undefined,
                          b.jeito === 'temp' && TEMPERATURA_DO_TEXTO(b.texto),
                        )}
                      >
                        {b.jeito === 'fala' ? `“${b.texto}”` : b.texto}
                      </span>
                    </dd>
                  </Fragment>
                ))}
              </dl>
            ) : null}
            {s.para ? (
              <p className="text-[13px] text-muted-foreground">
                → Entregou para <b className="text-foreground">{paraQuem(s.para, nome)}</b>
              </p>
            ) : null}
          </div>
        </Item>
      );
  }
}

/** "frio → morno" pinta de morno: a cor é a da temperatura em que ficou. */
function TEMPERATURA_DO_TEXTO(t: string): string | undefined {
  const m = /(frio|morno|quente)\s*(?:\(|$)/.exec(t)?.[1];
  return m
    ? { frio: 'text-frio-texto', morno: 'text-morno-texto', quente: 'text-quente-texto' }[m]
    : undefined;
}

// ---------------------------------------------------------------------------
// Por agente
// ---------------------------------------------------------------------------

/** Quantas ações aparecem de uma vez; "Mostrar mais" abre o resto. */
const POR_VEZ = 60;

function PorAgente({
  agente,
  painel,
  fontes,
  aoEscolher,
  aoVer,
}: {
  agente: AgenteDoProcesso;
  painel: Painel;
  fontes: FontesDosAgentes;
  aoEscolher: (a: AgenteDoProcesso) => void;
  aoVer: (processo: string, passo: string) => void;
}) {
  const consulta = useQuery({
    queryKey: chaveDasAcoes(agente),
    queryFn: () => fontes.acoes(agente),
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  const [quantas, setQuantas] = useState(POR_VEZ);
  const acoes = useMemo(() => consulta.data ?? [], [consulta.data]);
  const grupos = useMemo(() => {
    const m = new Map<string, { nome: string; acoes: AcaoDoAgente[] }>();
    for (const a of acoes.slice(0, quantas)) {
      const g = m.get(a.processo) ?? { nome: a.nomeDoProcesso, acoes: [] };
      g.acoes.push(a);
      m.set(a.processo, g);
    }
    return [...m];
  }, [acoes, quantas]);
  const cartao = agente === 'diretor' ? null : painel.agentes.find((c) => c.agente === agente);

  return (
    <div className="flex flex-col gap-4">
      <FaixaDeslizante rotulo="Escolher o agente" ativo={agente}>
        {AGENTES_DO_PROCESSO.map((a) => (
          <button
            key={a}
            type="button"
            aria-pressed={a === agente}
            onClick={() => aoEscolher(a)}
            className={estiloDoFiltro(a === agente)}
          >
            <Avatar agente={a} pequeno />
            {NOME_DO_AGENTE[a]}
          </button>
        ))}
      </FaixaDeslizante>

      <section
        aria-labelledby="agente-nome"
        className="flex flex-col gap-4 rounded-xl bg-card p-4 sombra-base md:p-5"
      >
        <div className="flex items-center gap-3.5">
          <span className="[&>span]:size-11 [&>span]:text-lg">
            <Avatar agente={agente} />
          </span>
          <div>
            <h2 id="agente-nome" className="font-heading text-2xl leading-tight">
              {NOME_DO_AGENTE[agente]}
            </h2>
            <p className="text-sm text-muted-foreground">
              {FUNCAO[agente]}
              {consulta.data
                ? ` · ${plural(acoes.length, 'ação', 'ações')} nos últimos 7 dias`
                : ''}
            </p>
          </div>
        </div>

        {agente === 'diretor' ? (
          <p className="text-sm text-muted-foreground">
            Olha a cada minuto o que chegou e passa na hora ao agente certo, anotando cada passagem.
            Segue regras fixas; não usa IA.
          </p>
        ) : (
          <FichaDaFuncao agente={agente} />
        )}

        {cartao && cartao.esperando.n > 0 ? <Esperando c={cartao} /> : null}

        {agente === 'avaliadora' ? (
          <Button asChild size="sm" variant="outline" className="toque h-11 self-start md:h-8">
            <Link href="/agentes/temperatura">
              <Thermometer aria-hidden="true" />
              Ver se a temperatura do Funil acertou
            </Link>
          </Button>
        ) : null}

        {consulta.isPending ? (
          <Skeleton className="h-60 rounded-xl" />
        ) : consulta.isError ? (
          <p role="alert" className="text-sm text-destructive-texto">
            Não deu para carregar. Tente de novo.
          </p>
        ) : acoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada nos últimos 7 dias.</p>
        ) : (
          <>
            {grupos.map(([processo, g]) => (
              <div key={processo}>
                <h3 className="mt-2 text-base font-semibold">{g.nome}</h3>
                <ul>
                  {g.acoes.map((a) => (
                    <li
                      key={a.passo.id}
                      data-agente={agente}
                      className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2.5 border-t border-hairline py-2.5"
                    >
                      <span className="numerico text-[13px] leading-snug text-muted-foreground">
                        {maiusc(diaCurto(diaDe(a.passo.em)))}
                        <br />
                        {horaDe(a.passo.em)}
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium">{a.passo.titulo}</div>
                        {principalDaAcao(a.passo) ? (
                          <div className="mt-0.5 text-sm break-words text-muted-foreground">
                            {principalDaAcao(a.passo)}
                          </div>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => aoVer(processo, a.passo.id)}
                          className="toque mt-0.5 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline md:min-h-8"
                        >
                          Ver no processo
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {acoes.length > quantas ? (
              <Button
                type="button"
                variant="outline"
                className="toque h-11 self-start md:h-9"
                onClick={() => setQuantas((n) => n + POR_VEZ)}
              >
                Mostrar mais ({acoes.length - quantas})
              </Button>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

function Esperando({ c }: { c: CartaoDoAgente }) {
  const faltam = c.esperando.n - c.esperando.itens.length;
  return (
    <div className="rounded-lg bg-muted/60 p-3 text-sm">
      <p className="text-xs font-semibold">
        Esperando vocês <span className="numerico text-muted-foreground">· {c.esperando.n}</span>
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
  );
}

/**
 * A ficha da função (aprovada pelo dono em 04/12, `fichas.ts`): fechada, para não empurrar a lista;
 * aberta, diz o que o agente faz, o que não faz, para quem vai o resultado e quem passa.
 */
function FichaDaFuncao({ agente }: { agente: Agente }) {
  const [aberta, setAberta] = useState(false);
  const f = FICHAS[agente];
  const id = `ficha-${agente}`;
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={aberta}
        aria-controls={id}
        onClick={() => setAberta((x) => !x)}
        className="toque inline-flex min-h-11 items-center gap-1 self-start text-sm font-medium hover:underline md:min-h-6"
      >
        {aberta ? 'Fechar a ficha' : 'Ver a ficha'}
        <ChevronDown
          className={cn(
            'size-3.5 transition-transform motion-reduce:transition-none',
            aberta && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      {aberta ? (
        <div id={id} className="flex flex-col gap-3 rounded-lg border p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Faço</p>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-[13px] leading-snug">
                {f.faco.map((i) => (
                  <li key={i.texto}>
                    {i.texto}
                    {i.emBreve ? (
                      <span className="ml-1.5 inline-block rounded-full bg-muted px-1.5 py-px text-[11px] text-muted-foreground">
                        em breve
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Não faço</p>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-[13px] leading-snug">
                {f.naoFaco.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="flex flex-col gap-1 text-[13px] leading-snug">
            <p>
              <span className="font-semibold text-muted-foreground">O resultado vai para: </span>
              {f.resultado}
            </p>
            <p>
              <span className="font-semibold text-muted-foreground">
                Quem me passa o trabalho:{' '}
              </span>
              {f.quemPassa}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
