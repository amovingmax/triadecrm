'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Layers, Pencil, Plus, Send, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { CatalogosConversas } from '@/components/conversas/montagem';

import { AndamentoDoEnvio, situacaoNoEnvio, useEnviosDoLote } from './andamento';
import { ConversaNoLote } from './conversa-no-lote';
import { MensagemAoLote } from './mensagem-ao-lote';
import {
  CHAVE_DOS_CLIENTES,
  CHAVE_DOS_LOTES,
  carregarClientes,
  carregarLotes,
  excluirLote,
  fraseDoMotivo,
  salvarLote,
} from './dados';
import { MontarLote, montagemNova, type Montagem } from './montar-lote';
import { BarraDeTemperatura, CartaoDoCliente, ChipsDosCriterios, fazerNomes } from './partes';
import { type ClienteDoLote, type Lote, ativo, nomeSugerido, quemEntra, sugestoes } from './regras';

/**
 * Lotes (Imova, 03/12/2026, proposta C "Passo a passo", escolhida pelo dono).
 *
 * Um lote é um grupo de clientes com as mesmas características (temperatura,
 * imóvel, metragem, região...). No topo, sugestões prontas; abaixo, os lotes da
 * equipe. Dentro do lote, cada cliente é um cartão com "Mensagem", que abre a
 * conversa só com ele por cima do lote. "Mandar mensagem ao lote" manda a todos
 * (parte 2): texto para quem falou nas 24 h, modelo e depois texto para os outros.
 */
export function TelaLotesDeClientes({
  catalogos,
  dono,
  abrirMontagem = false,
  loteInicial = null,
}: {
  catalogos: CatalogosConversas;
  dono: string;
  /** Veio de `?montar=1`: abre com a montagem aberta. */
  abrirMontagem?: boolean;
  /** Veio de `?lote=<id>`: abre dentro deste lote. */
  loteInicial?: string | null;
}) {
  const qc = useQueryClient();
  const clientes = useQuery({
    queryKey: CHAVE_DOS_CLIENTES,
    queryFn: carregarClientes,
    staleTime: 30_000,
  });
  const lotes = useQuery({ queryKey: CHAVE_DOS_LOTES, queryFn: carregarLotes });
  const [abertoId, setAbertoId] = useState<string | null>(loteInicial);
  const [montagem, setMontagem] = useState<Montagem | null>(() =>
    abrirMontagem ? montagemNova() : null,
  );
  const [conversa, setConversa] = useState<ClienteDoLote | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [mandando, setMandando] = useState(false);
  const meuNome =
    catalogos.pessoas
      .find((p) => p.id === dono)
      ?.nome.trim()
      .split(/\s+/)[0] ?? 'Você';

  const todos = useMemo(() => clientes.data ?? [], [clientes.data]);
  const nomes = useMemo(() => fazerNomes(todos), [todos]);
  const aberto = lotes.data?.find((l) => l.id === abertoId) ?? null;

  const salvar = useMutation({
    mutationFn: (p: {
      id: string | null;
      nome: string;
      criterios: Lote['criterios'];
      tirados: string[];
    }) => salvarLote(p),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: CHAVE_DOS_LOTES });
      if (!r.ok) toast.error(fraseDoMotivo(r.motivo));
    },
    onError: (e) => toast.error(e.message),
  });

  function salvarMontagem(m: Montagem) {
    const criterios = m.criterios.filter(ativo);
    const nome = m.nome.trim() || nomeSugerido(criterios, nomes);
    // Só guarda tirado quem combina com as características de agora.
    const combinam = new Set(quemEntra(todos, criterios).map((c) => c.id));
    const tirados = m.tirados.filter((id) => combinam.has(id));
    salvar.mutate(
      { id: m.id, nome, criterios, tirados },
      {
        onSuccess: (r) => {
          if (!r.ok) return;
          const n = quemEntra(todos, criterios, tirados).length;
          toast.success(
            m.id ? 'Lote salvo.' : `Lote criado com ${n} ${n === 1 ? 'cliente' : 'clientes'}.`,
          );
          setMontagem(null);
          setAbertoId(r.id);
        },
      },
    );
  }

  function tirar(l: Lote, c: ClienteDoLote) {
    salvar.mutate(
      { id: l.id, nome: l.nome, criterios: l.criterios, tirados: [...l.tirados, c.id] },
      {
        onSuccess: (r) => {
          if (r.ok) toast.success(`${c.nome.split(' ')[0]} saiu do lote e não volta sozinho.`);
        },
      },
    );
  }

  function devolver(l: Lote, id: string) {
    salvar.mutate({
      id: l.id,
      nome: l.nome,
      criterios: l.criterios,
      tirados: l.tirados.filter((x) => x !== id),
    });
  }

  async function excluir(l: Lote) {
    const r = await excluirLote(l.id);
    if (!r.ok) {
      toast.error(fraseDoMotivo(r.motivo));
      return;
    }
    toast.success('Lote excluído. Os clientes continuam no CRM.');
    setAbertoId(null);
    setExcluindo(false);
    void qc.invalidateQueries({ queryKey: CHAVE_DOS_LOTES });
  }

  const carregando = clientes.isPending || lotes.isPending;
  const erro = clientes.error ?? lotes.error;

  return (
    <div className="flex w-full max-w-6xl flex-col gap-6">
      {erro ? (
        <p className="rounded-xl border border-border p-4 text-sm">
          Não deu para carregar os lotes: {erro.message}
        </p>
      ) : carregando ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : aberto ? (
        <DentroDoLote
          lote={aberto}
          clientes={todos}
          nomes={nomes}
          excluindo={excluindo}
          aoVoltar={() => {
            setAbertoId(null);
            setExcluindo(false);
          }}
          aoEditar={() =>
            setMontagem({
              id: aberto.id,
              passo: 1,
              nome: aberto.nome,
              criterios: aberto.criterios,
              tirados: aberto.tirados,
              aberto: null,
            })
          }
          aoExcluir={() => setExcluindo(true)}
          aoConfirmarExclusao={() => void excluir(aberto)}
          aoDesistirDeExcluir={() => setExcluindo(false)}
          aoMandar={setConversa}
          aoMandarAoLote={() => setMandando(true)}
          aoTirar={(c) => tirar(aberto, c)}
          aoDevolver={(id) => devolver(aberto, id)}
        />
      ) : (
        <ListaDeLotes
          lotes={lotes.data ?? []}
          clientes={todos}
          nomes={nomes}
          aoAbrir={setAbertoId}
          aoMontar={() => setMontagem(montagemNova())}
          aoSugerir={(s) =>
            setMontagem({
              id: null,
              passo: 2,
              nome: s.nome,
              criterios: s.criterios,
              tirados: [],
              aberto: null,
            })
          }
        />
      )}

      {montagem ? (
        <MontarLote
          montagem={montagem}
          setMontagem={setMontagem}
          clientes={todos}
          nomes={nomes}
          salvando={salvar.isPending}
          aoSalvar={salvarMontagem}
          aoFechar={() => setMontagem(null)}
        />
      ) : null}

      {mandando && aberto ? (
        <MensagemAoLote
          loteId={aberto.id}
          nomeDoLote={aberto.nome}
          entram={quemEntra(todos, aberto.criterios, aberto.tirados)}
          meuNome={meuNome}
          aoFechar={() => setMandando(false)}
        />
      ) : null}

      {conversa && aberto ? (
        <ConversaNoLote
          cliente={conversa}
          nomeDoLote={aberto.nome}
          outros={Math.max(0, quemEntra(todos, aberto.criterios, aberto.tirados).length - 1)}
          catalogos={catalogos}
          dono={dono}
          aoFechar={() => {
            setConversa(null);
            void qc.invalidateQueries({ queryKey: CHAVE_DOS_CLIENTES });
          }}
        />
      ) : null}
    </div>
  );
}

function ListaDeLotes({
  lotes,
  clientes,
  nomes,
  aoAbrir,
  aoMontar,
  aoSugerir,
}: {
  lotes: readonly Lote[];
  clientes: readonly ClienteDoLote[];
  nomes: ReturnType<typeof fazerNomes>;
  aoAbrir: (id: string) => void;
  aoMontar: () => void;
  aoSugerir: (s: ReturnType<typeof sugestoes>[number]) => void;
}) {
  const sug = useMemo(() => sugestoes(clientes), [clientes]);
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
            Lotes
          </h1>
          <p className="text-sm text-muted-foreground">
            Grupos de clientes com as mesmas características. Cada lote se atualiza sozinho.
          </p>
        </div>
        <Button size="lg" onClick={aoMontar}>
          <Plus aria-hidden="true" />
          Montar lote
        </Button>
      </header>

      {sug.length ? (
        <section aria-labelledby="sugestoes" className="flex flex-col gap-3">
          <h2 id="sugestoes" className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="size-4" aria-hidden="true" />
            Sugestões prontas
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {sug.map((s) => {
              const n = quemEntra(clientes, s.criterios).length;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => aoSugerir(s)}
                  className="toque flex flex-col items-start gap-1 rounded-2xl border border-dashed border-input bg-card p-4 text-left transition-colors hover:border-foreground"
                >
                  <span className="font-semibold">{s.nome}</span>
                  <span className="text-xs text-muted-foreground">{s.descricao}</span>
                  <span className="numerico mt-1 text-xs font-semibold">
                    {n} {n === 1 ? 'cliente' : 'clientes'} · usar
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="seus-lotes" className="flex flex-col gap-3">
        <h2 id="seus-lotes" className="text-sm font-semibold">
          Lotes da equipe <span className="numerico text-muted-foreground">· {lotes.length}</span>
        </h2>
        {lotes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-muted">
              <Layers className="size-5" aria-hidden="true" />
            </span>
            <b>Nenhum lote ainda</b>
            <p className="max-w-md text-sm text-muted-foreground">
              Monte o primeiro lote escolhendo as características, ou comece por uma sugestão acima.
            </p>
            <Button size="lg" onClick={aoMontar}>
              <Plus aria-hidden="true" />
              Montar lote
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {lotes.map((l) => {
              const m = quemEntra(clientes, l.criterios, l.tirados);
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => aoAbrir(l.id)}
                  className="toque flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-left transition-colors hover:border-input"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-semibold break-words">{l.nome}</span>
                    <span className="numerico shrink-0 font-heading text-2xl leading-none">
                      {m.length}
                    </span>
                  </span>
                  <ChipsDosCriterios criterios={l.criterios} nomes={nomes} max={3} />
                  <BarraDeTemperatura lista={m} />
                </button>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}

function DentroDoLote({
  lote,
  clientes,
  nomes,
  excluindo,
  aoVoltar,
  aoEditar,
  aoExcluir,
  aoConfirmarExclusao,
  aoDesistirDeExcluir,
  aoMandar,
  aoMandarAoLote,
  aoTirar,
  aoDevolver,
}: {
  lote: Lote;
  clientes: readonly ClienteDoLote[];
  nomes: ReturnType<typeof fazerNomes>;
  excluindo: boolean;
  aoVoltar: () => void;
  aoEditar: () => void;
  aoExcluir: () => void;
  aoConfirmarExclusao: () => void;
  aoDesistirDeExcluir: () => void;
  aoMandar: (c: ClienteDoLote) => void;
  aoMandarAoLote: () => void;
  aoTirar: (c: ClienteDoLote) => void;
  aoDevolver: (id: string) => void;
}) {
  const m = quemEntra(clientes, lote.criterios, lote.tirados);
  const envios = useEnviosDoLote(lote.id);
  const ultimo = envios.data?.[0] ?? null;
  const saindo =
    ultimo?.status === 'enviando' || ultimo?.status === 'pausado' || ultimo?.status === 'parado';
  const noEnvio = new Map((ultimo?.itens ?? []).map((i) => [i.conversa, situacaoNoEnvio(i)]));
  const porId = new Map(clientes.map((c) => [c.id, c]));
  const tirados = lote.tirados.map((id) => porId.get(id)).filter((c): c is ClienteDoLote => !!c);
  return (
    <>
      <div className="flex flex-col gap-3">
        <Button variant="ghost" size="sm" className="self-start" onClick={aoVoltar}>
          <ChevronLeft aria-hidden="true" />
          Lotes
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em] break-words">
              {lote.nome}
            </h1>
            <p className="text-sm text-muted-foreground">
              {m.length} {m.length === 1 ? 'cliente' : 'clientes'} · se atualiza sozinho
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              onClick={aoMandarAoLote}
              disabled={m.length === 0 || saindo}
              title={saindo ? 'Este lote já tem uma mensagem saindo.' : undefined}
            >
              <Send aria-hidden="true" />
              Mandar mensagem ao lote
            </Button>
            <Button variant="outline" size="lg" onClick={aoEditar}>
              <Pencil aria-hidden="true" />
              Editar características
            </Button>
            {excluindo ? (
              <>
                <Button variant="destructive" size="lg" onClick={aoConfirmarExclusao}>
                  <Trash2 aria-hidden="true" />
                  Excluir mesmo
                </Button>
                <Button variant="ghost" size="lg" onClick={aoDesistirDeExcluir}>
                  Não
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="icon-lg"
                onClick={aoExcluir}
                aria-label="Excluir lote"
                title="Excluir lote"
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
        {excluindo ? (
          <p className="text-sm text-muted-foreground">
            O lote some da lista. Os clientes e as conversas continuam no CRM.
          </p>
        ) : null}
        <ChipsDosCriterios criterios={lote.criterios} nomes={nomes} />
      </div>

      <AndamentoDoEnvio lote={lote.id} envio={ultimo} aoMandar={aoMandarAoLote} />

      {m.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-10 text-center">
          <b>Ninguém combina agora.</b>
          <p className="text-sm text-muted-foreground">
            Quando um cliente passar a ter essas características, ele entra sozinho.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {m.map((c) => (
            <CartaoDoCliente
              key={c.id}
              c={c}
              noEnvio={noEnvio.get(c.id)}
              aoMandar={() => aoMandar(c)}
              aoTirar={() => aoTirar(c)}
            />
          ))}
        </div>
      )}

      {tirados.length ? (
        <section className="flex flex-col gap-2 rounded-2xl border border-border p-4">
          <h2 className="text-sm font-semibold">Tirados à mão (não voltam sozinhos)</h2>
          <ul className="flex flex-wrap gap-2">
            {tirados.map((c) => (
              <li
                key={c.id}
                className="flex items-center gap-1 rounded-full bg-muted py-1 pr-1 pl-3 text-sm"
              >
                {c.nome}
                <Button variant="ghost" size="sm" onClick={() => aoDevolver(c.id)}>
                  <Undo2 aria-hidden="true" />
                  Devolver
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
