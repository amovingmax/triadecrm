'use client';

import { useMemo, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Layers, Plus, Send } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { useConversasNovas } from '@/components/avisos/provedor-avisos';
import { EsqueletoLista, ErroDaTela } from '@/components/conversas/estados';
import { ListaConversas } from '@/components/conversas/lista-conversas';
import type { FioCru } from '@/components/conversas/mensagens';
import type { ItemConversa } from '@/components/conversas/tipos';

import { useEnviosDoLote } from './andamento';
import {
  CHAVE_DOS_CLIENTES,
  CHAVE_DOS_LOTES,
  type EnvioDoLote,
  carregarClientes,
  carregarEnvios,
  carregarLotes,
  chaveDosEnvios,
} from './dados';
import { MensagemAoLote } from './mensagem-ao-lote';
import {
  type ClienteDoLote,
  type Lote,
  imovelDoLote,
  lotesVisiveis,
  numero,
  quando,
  quemEntra,
} from './regras';
import { SEPARACOES, type Separacao, resumoDoLote, separacaoInicial, separar } from './separar';

type DaLista = Pick<ComponentProps<typeof ListaConversas>, 'preferencias' | 'atitudes' | 'canais'>;

/**
 * Conversas › Lotes (Imova, 03/12/2026, parte 3 da proposta C). No lugar de
 * "Grupos": a lista dos lotes montados em Lotes; o lote aberto mostra a última
 * mensagem ao lote e separa quem respondeu, quem não respondeu e quem não
 * recebeu. Tocar num cliente abre a conversa dele ao lado, a MESMA de Conversas.
 *
 * Mora na grade de `tela-conversas.tsx` como a coluna da esquerda. O lote aberto
 * e a separação ficam lá (`loteId`, `separacao`): no celular esta coluna sai de
 * cena quando a conversa abre, e voltar tem de cair no mesmo lote.
 */
export function LotesNasConversas({
  cabecalho,
  loteId,
  aoAbrirLote,
  separacao,
  aoSeparar,
  itens,
  fios,
  selecionadoId,
  clienteSelecionadoId,
  aoEscolher,
  aoEscolherCliente,
  meuNome,
  ...daLista
}: {
  /** O título de Conversas e as pílulas das abas. */
  cabecalho: React.ReactNode;
  loteId: string | null;
  aoAbrirLote: (id: string | null) => void;
  /** `null` = a que abre sozinha (quem respondeu, se houver). */
  separacao: Separacao | null;
  aoSeparar: (s: Separacao) => void;
  /** Todas as conversas de ficha que a tela carregou. */
  itens: readonly ItemConversa[];
  /** Todos os fios que a tela carregou (para quem ainda não tem ficha). */
  fios: readonly FioCru[];
  selecionadoId: string | null;
  clienteSelecionadoId: string | null;
  aoEscolher: (organizacaoId: string) => void;
  aoEscolherCliente: (conversaId: string) => void;
  /** Primeiro nome de quem está olhando: a assinatura da mensagem ao lote. */
  meuNome: string;
} & DaLista) {
  const clientes = useQuery({
    queryKey: CHAVE_DOS_CLIENTES,
    queryFn: carregarClientes,
    staleTime: 30_000,
  });
  const lotes = useQuery({ queryKey: CHAVE_DOS_LOTES, queryFn: carregarLotes });
  const [mandando, setMandando] = useState(false);

  const todos = useMemo(() => clientes.data ?? [], [clientes.data]);
  const aberto = lotes.data?.find((l) => l.id === loteId) ?? null;

  return (
    <section
      aria-label="Lotes de clientes"
      className="flex min-h-0 min-w-0 flex-col md:border-r md:border-wpp-linha"
    >
      <div className="flex shrink-0 flex-col gap-2.5 px-4 pt-3.5 pb-2 md:px-5">
        <h1 className="font-heading text-2xl font-bold tracking-tight md:max-lg:text-[21px]">
          Conversas
        </h1>
        {cabecalho}
      </div>
      <div className="min-h-0 flex-1 md:overflow-y-auto">
        {clientes.isPending || lotes.isPending ? (
          <EsqueletoLista />
        ) : clientes.isError || lotes.isError ? (
          <ErroDaTela
            causa={(clientes.error ?? lotes.error)?.message ?? 'falhou'}
            aoTentar={() => {
              void clientes.refetch();
              void lotes.refetch();
            }}
          />
        ) : aberto ? (
          <DentroDoLote
            lote={aberto}
            clientes={todos}
            separacao={separacao}
            aoSeparar={aoSeparar}
            aoVoltar={() => aoAbrirLote(null)}
            aoMandar={() => setMandando(true)}
            itens={itens}
            fios={fios}
            selecionadoId={selecionadoId}
            clienteSelecionadoId={clienteSelecionadoId}
            aoEscolher={aoEscolher}
            aoEscolherCliente={aoEscolherCliente}
            {...daLista}
          />
        ) : (
          <ListaDosLotes
            lotes={lotesVisiveis(lotes.data ?? [])}
            clientes={todos}
            aoAbrir={aoAbrirLote}
          />
        )}
      </div>

      {mandando && aberto ? (
        <MensagemAoLote
          loteId={aberto.id}
          nomeDoLote={aberto.nome}
          entram={quemEntra(todos, aberto.criterios, aberto.tirados)}
          imovelDoLote={imovelDoLote(aberto)}
          meuNome={meuNome}
          aoFechar={() => setMandando(false)}
        />
      ) : null}
    </section>
  );
}

function ListaDosLotes({
  lotes,
  clientes,
  aoAbrir,
}: {
  lotes: readonly Lote[];
  clientes: readonly ClienteDoLote[];
  aoAbrir: (id: string) => void;
}) {
  const novas = useConversasNovas();
  // A última mensagem de cada lote, para a segunda linha. A mesma chave do
  // andamento: abrir o lote não pergunta de novo.
  const envios = useQueries({
    queries: lotes.map((l) => ({
      queryKey: chaveDosEnvios(l.id),
      queryFn: () => carregarEnvios(l.id),
      staleTime: 15_000,
    })),
  });

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-3 px-4 py-2 md:px-5">
        <p className="text-[13px] text-wpp-suave">
          Os lotes da aba Lotes: os que vocês montaram e os da Prospecção
        </p>
        <Button asChild size="sm" variant="outline">
          <Link href="/ligar?montar=1">
            <Plus aria-hidden="true" />
            Montar lote
          </Link>
        </Button>
      </div>
      {lotes.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Layers className="size-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-medium">Nenhum lote ainda</p>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            Monte um lote em Lotes, escolhendo as características. Ele aparece aqui para conversar
            com os clientes dele.
          </p>
        </div>
      ) : (
        <ul>
          {lotes.map((l, i) => {
            const m = quemEntra(clientes, l.criterios, l.tirados);
            const esperam = m.filter((c) => novas.has(c.id)).length;
            const envio = envios[i]?.data?.[0] ?? null;
            return (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={() => aoAbrir(l.id)}
                  className="toque flex min-h-[4.25rem] w-full items-center gap-3 px-4 text-left outline-none hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06] md:px-5"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Layers className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-2 self-stretch border-b border-wpp-linha py-3">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span
                        className={cn(
                          'truncate text-[15px]',
                          esperam ? 'font-semibold' : 'font-medium',
                        )}
                      >
                        {l.nome}
                      </span>
                      <span className="truncate text-[13px] text-wpp-suave">
                        {resumoDoLote(m.length, envio)}
                      </span>
                    </span>
                    {esperam ? (
                      <span
                        className="numerico flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-wpp-nova px-1.5 text-[11px] font-medium text-white"
                        title={`${esperam} ${esperam === 1 ? 'espera' : 'esperam'} resposta da equipe`}
                      >
                        {esperam}
                        <span className="sr-only"> esperando resposta</span>
                      </span>
                    ) : (
                      <ChevronRight className="size-4 shrink-0 text-wpp-suave" aria-hidden="true" />
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DentroDoLote({
  lote,
  clientes,
  separacao,
  aoSeparar,
  aoVoltar,
  aoMandar,
  itens,
  fios,
  selecionadoId,
  clienteSelecionadoId,
  aoEscolher,
  aoEscolherCliente,
  ...daLista
}: {
  lote: Lote;
  clientes: readonly ClienteDoLote[];
  separacao: Separacao | null;
  aoSeparar: (s: Separacao) => void;
  aoVoltar: () => void;
  aoMandar: () => void;
  itens: readonly ItemConversa[];
  fios: readonly FioCru[];
  selecionadoId: string | null;
  clienteSelecionadoId: string | null;
  aoEscolher: (organizacaoId: string) => void;
  aoEscolherCliente: (conversaId: string) => void;
} & DaLista) {
  const m = quemEntra(clientes, lote.criterios, lote.tirados);
  const envios = useEnviosDoLote(lote.id);
  const ultimo = envios.data?.[0] ?? null;
  const saindo =
    ultimo?.status === 'enviando' || ultimo?.status === 'pausado' || ultimo?.status === 'parado';

  // `m` é refeito a cada desenho; os ids dele, não.
  const chave = m.map((c) => c.id).join(',');
  const separados = useMemo(() => separar(chave ? chave.split(',') : [], ultimo), [chave, ultimo]);
  const ativa = ultimo ? (separacao ?? separacaoInicial(separados)) : 'todos';
  const ids = separados[ativa];

  // Cada id de conversa vira a linha de Conversas: a de ficha (o normal na Imova)
  // ou a de quem ainda não tem ficha. Quem a tela não carregou fica numa lista à parte.
  const porConversa = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes]);
  const porOrganizacao = useMemo(() => new Map(itens.map((i) => [i.id, i])), [itens]);
  const fiosPorId = useMemo(() => new Map(fios.map((f) => [f.id, f])), [fios]);
  const linhas: ItemConversa[] = [];
  const semFicha: FioCru[] = [];
  const fora: string[] = [];
  for (const id of ids) {
    const c = porConversa.get(id);
    const item = c?.organizacao ? porOrganizacao.get(c.organizacao) : undefined;
    const fio = fiosPorId.get(id);
    if (item) linhas.push(item);
    else if (fio && fio.organization_id === null) semFicha.push(fio);
    else fora.push(c?.nome ?? 'Cliente');
  }

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2 border-b border-wpp-linha px-4 pb-3 md:px-5">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={aoVoltar}>
            <ChevronLeft aria-hidden="true" />
            Lotes
          </Button>
          <span className="flex-1" />
          <Button asChild variant="ghost" size="sm">
            <Link href={`/ligar?lote=${lote.id}`}>Ver em Lotes</Link>
          </Button>
        </div>
        <div className="flex items-baseline gap-2">
          <h2 className="min-w-0 flex-1 text-[17px] font-semibold break-words">{lote.nome}</h2>
          <span className="numerico shrink-0 text-[13px] text-wpp-suave">
            {m.length} {m.length === 1 ? 'cliente' : 'clientes'}
          </span>
        </div>
        <Button
          onClick={aoMandar}
          disabled={m.length === 0 || saindo}
          title={saindo ? 'Este lote já tem uma mensagem saindo.' : undefined}
          className="self-start"
        >
          <Send aria-hidden="true" />
          {ultimo ? 'Nova mensagem ao lote' : 'Mandar mensagem ao lote'}
        </Button>
      </div>

      {ultimo ? (
        <UltimaMensagem envio={ultimo} />
      ) : envios.isPending ? null : (
        <p className="px-4 py-3 text-[13px] text-wpp-suave md:px-5">
          Nenhuma mensagem ao lote ainda. Quando mandar, aqui aparece quem respondeu, quem não
          respondeu e quem não recebeu.
        </p>
      )}

      {ultimo ? (
        <div
          role="group"
          aria-label="Mostrar"
          className="flex flex-wrap gap-1.5 px-4 pt-1 pb-2 md:px-5"
        >
          {SEPARACOES.filter((s) => s.id !== 'fila' || separados.fila.length > 0).map((s) => (
            <Chip
              key={s.id}
              ativo={ativa === s.id}
              contagem={separados[s.id].length || null}
              onClick={() => aoSeparar(s.id)}
            >
              {s.rotulo}
            </Chip>
          ))}
        </div>
      ) : null}

      {m.length === 0 && !ultimo ? (
        <p className="px-4 py-8 text-center text-sm text-wpp-suave md:px-5">
          Ninguém combina agora. Quando um cliente passar a ter essas características, ele entra
          sozinho.
        </p>
      ) : ids.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-wpp-suave md:px-5">Ninguém aqui.</p>
      ) : (
        <ListaConversas
          itens={linhas}
          selecionadoId={selecionadoId}
          aoEscolher={aoEscolher}
          clientes={semFicha}
          clienteSelecionadoId={clienteSelecionadoId}
          aoEscolherCliente={aoEscolherCliente}
          {...daLista}
        />
      )}

      {fora.length ? (
        <p className="px-4 py-3 text-xs text-wpp-suave md:px-5">
          {fora.length === 1 ? `${fora[0]} não está` : `${numero(fora.length)} clientes não estão`}{' '}
          na lista carregada de Conversas. Abra pelo botão &ldquo;Mensagem&rdquo; em{' '}
          <Link href={`/ligar?lote=${lote.id}`} className="underline underline-offset-4">
            Lotes
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}

/** A última mensagem ao lote: o texto e os números, em poucas linhas. */
function UltimaMensagem({ envio }: { envio: EnvioDoLote }) {
  const it = envio.itens;
  const n = (f: (i: (typeof it)[number]) => boolean) => it.filter(f).length;
  const receberam = n((i) => i.status === 'enviada');
  const esperam = n((i) => i.status === 'esperando');
  const leram = n((i) => i.leu);
  const responderam = n((i) => i.respondeu_em != null || i.respondeu_ao_texto);
  const estado =
    envio.status === 'enviando'
      ? 'saindo'
      : envio.status === 'pausado'
        ? 'pausada'
        : envio.status === 'parado'
          ? 'parada'
          : envio.status === 'cancelado'
            ? 'cancelada'
            : null;
  return (
    <div className="flex flex-col gap-1.5 px-4 py-3 md:px-5">
      <span className="text-xs text-wpp-suave">
        Última mensagem ao lote · {quando(envio.criado_em)}
        {estado ? ` · ${estado}` : ''}
      </span>
      <p className="line-clamp-3 rounded-xl bg-wpp-sai px-3 py-2 text-[13.5px] whitespace-pre-wrap">
        {envio.texto}
      </p>
      <p className="numerico flex flex-wrap gap-x-3 text-xs text-wpp-suave">
        <span>{numero(receberam)} receberam o texto</span>
        {esperam ? <span>{numero(esperam)} esperam responder ao modelo</span> : null}
        <span>{numero(leram)} leram</span>
        <span className="font-semibold text-cliente-texto">
          {numero(responderam)} {responderam === 1 ? 'respondeu' : 'responderam'}
        </span>
      </p>
    </div>
  );
}
