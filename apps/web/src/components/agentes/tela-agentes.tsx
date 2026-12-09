'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  ListChecks,
  LoaderCircle,
  Moon,
  Thermometer,
} from 'lucide-react';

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

import {
  SEGURA_MS,
  type TarefaAoVivo,
  comQuem,
  estadoAoVivo,
  juntarAviso,
  lerAviso,
  proximaMudanca,
  vale,
} from './ao-vivo';
import {
  type TarefaDoFluxo,
  comunicacaoDoAgente,
  juntarComAoVivo,
  lerPassagemAoVivo,
  lerTarefasDoFluxo,
  montarFluxos,
} from './fluxo';
import { FICHAS } from './fichas';
import { Agora, Comunicacao, FichaDoDiretor, FluxoDosAgentes } from './fluxo-tela';
import {
  AGENTES,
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
  fraseDaTarefa,
  fraseDoEsperando,
  haQuanto,
  linhasDaEntrega,
  lerQuemNaTarefa,
  linhasDoAcerto,
  totalEsperando,
} from './agentes-dados';

/** Quanto esperar depois de uma mudança no diário antes de ler o painel de novo. */
const ESPERA_DO_ECO_MS = 4_000;

/** De onde vêm os dados: o banco, ou outra fonte (a prévia local lê um arquivo). */
export interface FontesDosAgentes {
  readonly painel: () => Promise<Painel | null>;
  readonly diario: (agente: Agente) => Promise<TarefaFeita[]>;
  /** As tarefas dos últimos 7 dias de todos os agentes, para o fluxo e a comunicação. */
  readonly semana?: () => Promise<TarefaDoFluxo[]>;
  /** Escuta o diário: cada tarefa que começa ou termina chega aqui na hora. Devolve o "parar". */
  readonly escutar?: (aoMudar: (novo: unknown) => void) => () => void;
  /** O nome de quem está na tarefa (o aviso só traz ids). */
  readonly quemNaTarefa?: (agente: Agente, id: number, comecou: number) => Promise<string | null>;
}
const DO_BANCO: FontesDosAgentes = { painel: carregarPainel, diario: carregarDiario };

/**
 * O diário da semana, um agente por vez (cada um cabe nas 300 linhas da leitura), mais as
 * passagens do Diretor.
 */
async function carregarSemana(): Promise<TarefaDoFluxo[]> {
  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const partes = await Promise.all(
    [...AGENTES, 'diretor' as const].map(async (agente) => {
      const { data, error } = await createClient().rpc('agentes_diario_ver', {
        p_desde: desde,
        p_agente: agente,
        p_limite: 300,
      });
      if (error) throw new Error(error.message);
      return lerTarefasDoFluxo(data);
    }),
  );
  return partes.flat();
}

/**
 * O diário e as passagens do Diretor no Realtime: a linha nova (ou a que mudou) vai direto para
 * quem escuta. As duas tabelas chegam pelo mesmo caminho; quem lê distingue pela forma da linha.
 */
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

/**
 * A aba Agentes (Imova, 03/12/2026). Pedido do dono, depois do escritório animado: "uma aba que
 * mostre de forma intuitiva o que cada agente fez e o que cada agente comunicou com o outro",
 * com uma ficha por agente e um Diretor que diz o que cada um fará.
 *   - Agora: o que cada agente faz neste momento (o aviso do diário chega na hora).
 *   - O fluxo: quem passou o quê para quem, por conversa e por dia do mercado (ver `fluxo.ts`).
 *   - As fichas: o Diretor e cada agente, com ações, contribuições e comunicação.
 * Atualiza sozinho: escuta o diário (`agentes_diario` no Realtime) e, por garantia, lê de novo a
 * cada minuto. Não gasta crédito de IA.
 */
export function TelaAgentes({ fontes = DO_BANCO }: { fontes?: FontesDosAgentes }) {
  const consulta = useQuery({
    queryKey: CHAVE_DO_PAINEL,
    queryFn: fontes.painel,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  const semana = useQuery({
    queryKey: ['agentes-diario', 'semana'],
    queryFn: fontes.semana ?? carregarSemana,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
  const { vivo, passagens } = useAoVivo(fontes, consulta.data ?? null);
  const [aberto, setAberto] = useState<Agente | null>(null);
  const [destaque, setDestaque] = useState<Agente | 'diretor' | null>(null);
  const painel = consulta.data;
  const tarefas = useMemo(
    () => juntarComAoVivo(semana.data ?? [], vivo, passagens),
    [semana.data, vivo, passagens],
  );
  const fluxos = useMemo(() => montarFluxos(tarefas), [tarefas]);

  // Tocar num agente em "Agora" leva à ficha dele, que fica marcada por uns segundos.
  const irAFicha = (agente: Agente | 'diretor') => {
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
    <div className="flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
          Agentes
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          O que cada agente de IA da Imova está fazendo, o que passou para quem e o que entregou. O
          Diretor recebe cada demanda e diz qual agente faz. Abrir esta tela não gasta crédito de
          IA.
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
          <Agora painel={painel} vivo={vivo} passagens={passagens} aoEscolher={irAFicha} />

          <FluxoDosAgentes fluxos={fluxos} carregando={semana.isPending} erro={semana.isError} />

          <section aria-labelledby="fichas-titulo" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="fichas-titulo" className="text-sm font-semibold">
                  As fichas
                </h2>
                <p className="text-xs text-muted-foreground">
                  Os últimos 7 dias de cada um. Conversas de teste e de treino não contam nos
                  números.
                </p>
              </div>
              <p className="text-sm" aria-live="polite">
                {esperando === 0 ? (
                  <span className="text-muted-foreground">Nada esperando vocês agora.</span>
                ) : (
                  <>
                    <span className="numerico font-semibold">{esperando}</span>{' '}
                    {esperando === 1 ? 'coisa esperando vocês' : 'coisas esperando vocês'}, nas
                    fichas.
                  </>
                )}
              </p>
            </div>
            <ul className="grid gap-3 lg:grid-cols-2">
              <FichaDoDiretor
                tarefas={semana.data ?? []}
                carregando={semana.isPending}
                destaque={destaque === 'diretor'}
              />
              {painel.agentes.map((c) => (
                <CartaoAgente
                  key={c.agente}
                  c={c}
                  vivo={vivo}
                  tarefas={semana.data ?? []}
                  carregandoTarefas={semana.isPending}
                  destaque={destaque === c.agente}
                  aoVer={() => setAberto(c.agente)}
                />
              ))}
            </ul>
          </section>
        </>
      )}

      <OQueFez agente={aberto} fontes={fontes} aoFechar={() => setAberto(null)} />
    </div>
  );
}

/**
 * O diário ao vivo. Cada aviso (tarefa começou ou terminou):
 *   - entra na hora na lista ao vivo (o agente aparece trabalhando sem esperar o painel);
 *   - busca o nome de quem está na tarefa, uma vez por tarefa;
 *   - relê o painel 4 s depois, juntando as rajadas (os números do cartão).
 * `tique` muda quando um agente deve deixar de aparecer trabalhando, para a tela se refazer nessa hora.
 */
function useAoVivo(fontes: FontesDosAgentes, painel: Painel | null) {
  const clientes = useQueryClient();
  const [vivo, setVivo] = useState<TarefaAoVivo[]>([]);
  // As passagens do Diretor que chegaram ao vivo: ficam um minuto em "Agora".
  const [passagens, setPassagens] = useState<TarefaDoFluxo[]>([]);
  const [tique, setTique] = useState(0);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const procurados = useRef(new Set<number>());
  const escutar = useRef(fontes.escutar ?? escutarDiario);
  const quemNaTarefa = useRef(fontes.quemNaTarefa ?? lerQuemNaTarefa);

  useEffect(() => {
    const parar = escutar.current((novo) => {
      const passagem = lerPassagemAoVivo(novo);
      if (passagem) {
        setPassagens((l) => (l.some((x) => x.id === passagem.id) ? l : [passagem, ...l]));
        setTimeout(
          () => setPassagens((l) => l.filter((x) => x.id !== passagem.id)),
          Math.max(1_000, passagem.comecou + SEGURA_MS - Date.now()),
        );
      }
      const t = lerAviso(novo);
      if (t) {
        setVivo((l) => juntarAviso(l, t));
        if (t.conversa && !procurados.current.has(t.id)) {
          procurados.current.add(t.id);
          void quemNaTarefa
            .current(t.agente, t.id, t.comecou)
            .then((q) => {
              if (q) setVivo((l) => comQuem(l, t.id, q));
            })
            .catch(() => undefined);
        }
      }
      if (espera.current !== null) return;
      espera.current = setTimeout(() => {
        espera.current = null;
        void clientes.invalidateQueries({ queryKey: CHAVE_DO_PAINEL });
        void clientes.invalidateQueries({ queryKey: ['agentes-diario'] });
      }, ESPERA_DO_ECO_MS);
    });
    return () => {
      if (espera.current !== null) clearTimeout(espera.current);
      parar();
    };
  }, [clientes]);

  // Na hora em que alguém deve deixar de aparecer trabalhando, a tela se refaz (e a lista esquece o que passou).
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

  return { vivo, passagens, tique };
}

function SinalDoEstado({ c, vivo }: { c: CartaoDoAgente; vivo: readonly TarefaAoVivo[] }) {
  const { estado, frase } = estadoAoVivo(c, vivo);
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
      {frase}
    </p>
  );
}

function CartaoAgente({
  c,
  vivo,
  tarefas,
  carregandoTarefas,
  destaque,
  aoVer,
}: {
  c: CartaoDoAgente;
  vivo: readonly TarefaAoVivo[];
  tarefas: readonly TarefaDoFluxo[];
  carregandoTarefas: boolean;
  destaque: boolean;
  aoVer: () => void;
}) {
  const quem = QUEM[c.agente];
  const entregas = linhasDaEntrega(c);
  const acertos = linhasDoAcerto(c);
  const titulo = `agente-${c.agente}`;
  const faltam = c.esperando.n - c.esperando.itens.length;
  const conversa = useMemo(() => comunicacaoDoAgente(c.agente, tarefas), [c.agente, tarefas]);

  return (
    <li
      id={`cartao-${c.agente}`}
      tabIndex={-1}
      aria-labelledby={titulo}
      className={cn(
        'sombra-base flex scroll-mt-20 flex-col gap-4 rounded-xl bg-card p-4 text-sm outline-none transition-shadow',
        destaque && 'ring-2 ring-primary',
      )}
    >
      <div className="flex flex-col gap-1">
        <h2 id={titulo} className="text-base font-semibold">
          Agente {quem.nome}
        </h2>
        <p className="text-xs text-muted-foreground">
          Função: {quem.funcao.charAt(0).toLowerCase() + quem.funcao.slice(1)}.
        </p>
        <SinalDoEstado c={c} vivo={vivo} />
        <FichaDaFuncao agente={c.agente} />
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Ações
        </h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="numerico">
            {c.hoje.feitas} hoje · {c.semana.feitas} na semana
            {c.semana.erros > 0 ? (
              <span className="text-destructive-texto"> · {c.semana.erros} com erro</span>
            ) : null}
          </p>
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
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Contribuições
        </h3>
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
      </div>

      {c.agente === 'avaliadora' ? (
        <Button asChild size="sm" variant="outline" className="toque h-11 self-start md:h-8">
          <Link href="/agentes/temperatura">
            <Thermometer aria-hidden="true" />
            Ver se a temperatura do Funil acertou
          </Link>
        </Button>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Comunicação na semana
        </h3>
        <Comunicacao
          recebeu={conversa.recebeu}
          enviou={conversa.enviou}
          carregando={carregandoTarefas}
        />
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
    </li>
  );
}

/**
 * A ficha da função (aprovada pelo dono em 04/12, `fichas.ts`): fechada, para o cartão continuar
 * curto; aberta, diz o que o agente faz, o que não faz, para quem vai o resultado e quem passa.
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
        className="toque inline-flex min-h-11 items-center gap-1 self-start text-xs font-medium hover:underline md:min-h-6"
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
