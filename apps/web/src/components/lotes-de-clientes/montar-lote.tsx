'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChipTemperatura } from '@/components/temperatura/chip-temperatura';

import { BarraDeTemperatura, ChipsDosCriterios, iniciais, type Nomes } from './partes';
import {
  CAMPOS,
  type Campo,
  type CampoDeFaixa,
  type CampoDeLista,
  type ClienteDoLote,
  type Criterio,
  type ModoDaFaixa,
  ativo,
  criterioNovo,
  ehCampoDeLista,
  nomeSugerido,
  numero,
  precoCurto,
  quando,
  quemEntra,
  rotuloDoCriterio,
  situacao,
  valorDoCliente,
} from './regras';

export type Montagem = {
  /** O lote que está sendo editado; `null` = lote novo. */
  id: string | null;
  passo: 1 | 2 | 3;
  nome: string;
  criterios: Criterio[];
  tirados: string[];
  aberto: Campo | null;
};

export function montagemNova(): Montagem {
  return { id: null, passo: 1, nome: '', criterios: [], tirados: [], aberto: 'temp' };
}

/**
 * Montar lote em 3 passos (proposta C): escolher as características, conferir quem
 * entra (dá para desmarcar alguém) e dar o nome.
 */
export function MontarLote({
  montagem,
  setMontagem,
  clientes,
  nomes,
  salvando,
  aoSalvar,
  aoFechar,
}: {
  montagem: Montagem;
  setMontagem: (m: Montagem) => void;
  clientes: readonly ClienteDoLote[];
  nomes: Nomes;
  salvando: boolean;
  aoSalvar: (m: Montagem) => void;
  aoFechar: () => void;
}) {
  const m = montagem;
  const entram = quemEntra(clientes, m.criterios);
  const dentro = entram.filter((c) => !m.tirados.includes(c.id));
  const mudar = (p: Partial<Montagem>) => setMontagem({ ...m, ...p });

  function mudarCriterio(campo: Campo, f: (k: Criterio) => Criterio | null) {
    const atual = m.criterios.find((k) => k.campo === campo) ?? criterioNovo(campo);
    const novo = f(atual);
    const resto = m.criterios.filter((k) => k.campo !== campo);
    mudar({ criterios: novo ? [...resto, novo] : resto });
  }

  return (
    <Dialog open onOpenChange={(aberto) => (aberto ? null : aoFechar())}>
      <DialogContent className="flex max-h-[min(860px,calc(100dvh-2rem))] w-[min(1040px,calc(100vw-2rem))] max-w-none flex-col gap-0 p-0 sm:max-w-none">
        <DialogHeader className="gap-3 border-b border-border px-5 pt-5 pb-4">
          <DialogTitle className="font-heading text-2xl font-normal">
            {m.id ? 'Editar lote' : 'Montar lote'}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Escolha as características, confira quem entra e dê um nome ao lote.
          </DialogDescription>
          <ol className="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="Passos">
            {['Quem entra', 'Confira', 'Nome'].map((r, i) => {
              const n = (i + 1) as 1 | 2 | 3;
              const feito = m.passo > n;
              return (
                <li
                  key={r}
                  className="flex items-center gap-2"
                  aria-current={m.passo === n ? 'step' : undefined}
                >
                  <span
                    className={cn(
                      'grid size-6 place-items-center rounded-full text-xs font-semibold',
                      m.passo === n
                        ? 'bg-foreground text-background'
                        : feito
                          ? 'bg-menta text-menta-tinta'
                          : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {feito ? <Check className="size-3.5" aria-hidden="true" /> : n}
                  </span>
                  <span className={m.passo === n ? 'font-semibold' : 'text-muted-foreground'}>
                    {r}
                  </span>
                </li>
              );
            })}
          </ol>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {m.passo === 1 ? (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div className="flex min-w-0 flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  Toque nas características. Entra quem tem todas as escolhidas; dentro de cada uma,
                  vale qualquer opção marcada.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                  {CAMPOS.map(({ campo, rotulo }) => {
                    const k = m.criterios.find((x) => x.campo === campo);
                    const usado = k && ativo(k);
                    return (
                      <button
                        key={campo}
                        type="button"
                        aria-expanded={m.aberto === campo}
                        onClick={() => mudar({ aberto: m.aberto === campo ? null : campo })}
                        className={cn(
                          'toque flex min-h-16 flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-colors',
                          m.aberto === campo
                            ? 'border-foreground bg-card'
                            : usado
                              ? 'border-menta bg-menta/20'
                              : 'border-border bg-card hover:border-input',
                        )}
                      >
                        <span className="text-sm font-semibold">{rotulo}</span>
                        <span className="line-clamp-2 text-xs text-muted-foreground">
                          {usado && k ? rotuloDoCriterio(k, nomes) : 'Qualquer'}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {m.aberto ? (
                  <section className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold">
                        {CAMPOS.find((c) => c.campo === m.aberto)?.rotulo}
                      </h3>
                      {m.criterios.some((k) => k.campo === m.aberto && ativo(k)) ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => mudarCriterio(m.aberto as Campo, () => null)}
                        >
                          Limpar
                        </Button>
                      ) : null}
                    </div>
                    <EditorDoCriterio
                      campo={m.aberto}
                      criterio={
                        m.criterios.find((k) => k.campo === m.aberto) ?? criterioNovo(m.aberto)
                      }
                      clientes={clientes}
                      nomes={nomes}
                      aoMudar={(k) => mudarCriterio(m.aberto as Campo, () => k)}
                    />
                  </section>
                ) : null}
              </div>
              <aside className="flex flex-col gap-3 self-start rounded-xl border border-border bg-card p-4 lg:sticky lg:top-0">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Entram agora
                </span>
                <span className="numerico font-heading text-5xl leading-none" aria-live="polite">
                  {entram.length}
                </span>
                <BarraDeTemperatura lista={entram} />
                <ChipsDosCriterios criterios={m.criterios} nomes={nomes} />
              </aside>
            </div>
          ) : m.passo === 2 ? (
            <Conferir
              entram={entram}
              tirados={m.tirados}
              aoMarcar={(id, marcado) =>
                mudar({
                  tirados: marcado ? m.tirados.filter((x) => x !== id) : [...m.tirados, id],
                })
              }
            />
          ) : (
            <div className="flex max-w-xl flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">Nome do lote</span>
                <Input
                  autoFocus
                  value={m.nome}
                  maxLength={80}
                  placeholder={nomeSugerido(m.criterios, nomes)}
                  onChange={(e) => mudar({ nome: e.target.value })}
                />
                <span className="text-xs text-muted-foreground">
                  Em branco, fica &ldquo;{nomeSugerido(m.criterios, nomes)}&rdquo;.
                </span>
              </label>
              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <span className="text-sm">
                  <b className="numerico">{dentro.length}</b>{' '}
                  {dentro.length === 1 ? 'cliente entra' : 'clientes entram'} agora
                  {m.tirados.length ? ` (${m.tirados.length} tirados à mão)` : ''}.
                </span>
                <ChipsDosCriterios criterios={m.criterios} nomes={nomes} />
                <span className="text-xs text-muted-foreground">
                  O lote se atualiza sozinho: cliente novo que combina entra, e quem deixa de
                  combinar sai. Quem você tirou à mão não volta sozinho.
                </span>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 flex-row flex-wrap items-center justify-between gap-2 rounded-none border-t border-border px-5 py-3 sm:justify-between">
          <span className="text-sm text-muted-foreground">
            {m.passo === 1
              ? `${entram.length} ${entram.length === 1 ? 'cliente combina' : 'clientes combinam'}`
              : `${dentro.length} no lote`}
          </span>
          <div className="flex gap-2">
            {m.passo > 1 ? (
              <Button
                variant="ghost"
                size="lg"
                onClick={() => mudar({ passo: (m.passo - 1) as 1 | 2 })}
              >
                Voltar
              </Button>
            ) : (
              <Button variant="ghost" size="lg" onClick={aoFechar}>
                Cancelar
              </Button>
            )}
            {m.passo < 3 ? (
              <Button
                size="lg"
                onClick={() => mudar({ passo: (m.passo + 1) as 2 | 3, aberto: null })}
              >
                Continuar
              </Button>
            ) : (
              <Button size="lg" disabled={salvando} onClick={() => aoSalvar(m)}>
                {salvando ? 'Salvando...' : m.id ? 'Salvar lote' : 'Criar lote'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Conferir({
  entram,
  tirados,
  aoMarcar,
}: {
  entram: readonly ClienteDoLote[];
  tirados: readonly string[];
  aoMarcar: (id: string, marcado: boolean) => void;
}) {
  if (entram.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        Ninguém combina com essas características agora. Volte e tire alguma.
      </p>
    );
  }
  const grupos = [
    {
      titulo: 'Falaram nas últimas 24 h',
      sub: 'Recebem a mensagem na hora, sem custo.',
      lista: entram.filter((c) => situacao(c) === 'gratis'),
    },
    {
      titulo: 'Fora das 24 h',
      sub: 'Recebem antes o modelo aprovado pela Meta (R$ 0,32 cada).',
      lista: entram.filter((c) => situacao(c) === 'modelo'),
    },
    {
      titulo: 'Não recebem mensagem do lote',
      sub: 'Pediram para não receber, ou receberam mensagem nossa nas últimas 72 h e não responderam.',
      lista: entram.filter((c) => situacao(c) === 'saiu' || situacao(c) === 'cortesia'),
    },
  ].filter((g) => g.lista.length);
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Desmarque quem não deve entrar. Quem você desmarcar não volta sozinho.
      </p>
      {grupos.map((g) => (
        <section key={g.titulo} className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">
            {g.titulo} <span className="numerico text-muted-foreground">· {g.lista.length}</span>
          </h3>
          <p className="mb-1 text-xs text-muted-foreground">{g.sub}</p>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {g.lista.map((c) => {
              const marcado = !tirados.includes(c.id);
              return (
                <li key={c.id}>
                  <label className="toque flex cursor-pointer items-center gap-3 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={(e) => aoMarcar(c.id, e.target.checked)}
                      className="size-4 accent-foreground"
                    />
                    <span
                      aria-hidden="true"
                      className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold"
                    >
                      {iniciais(c.nome)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c.nome}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {c.imovel ?? 'Sem imóvel definido'} · falou {quando(c.ultima_do_cliente)}
                        {c.nao_contatar ? ' · pediu para não receber' : ''}
                      </span>
                    </span>
                    <ChipTemperatura temperatura={c.temperatura} />
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// O editor de cada característica
// ---------------------------------------------------------------------------

function EditorDoCriterio({
  campo,
  criterio,
  clientes,
  nomes,
  aoMudar,
}: {
  campo: Campo;
  criterio: Criterio;
  clientes: readonly ClienteDoLote[];
  nomes: Nomes;
  aoMudar: (k: Criterio) => void;
}) {
  if (ehCampoDeLista(campo) && 'valores' in criterio) {
    return (
      <EditorDeLista
        campo={campo}
        criterio={criterio}
        clientes={clientes}
        nomes={nomes}
        aoMudar={aoMudar}
      />
    );
  }
  if ((campo === 'm2' || campo === 'preco') && 'modo' in criterio && criterio.campo === campo) {
    return <EditorDeFaixa campo={campo} criterio={criterio} aoMudar={aoMudar} />;
  }
  if (campo === 'ultima' && criterio.campo === 'ultima') {
    const dias = criterio.dias;
    return (
      <div className="flex flex-col gap-3">
        <Segmentos
          rotulo="Como contar"
          opcoes={[
            ['dentro', 'Conversou nos últimos'],
            ['mais', 'Sem conversa há mais de'],
          ]}
          valor={criterio.modo}
          aoMudar={(v) => aoMudar({ ...criterio, modo: v as 'dentro' | 'mais' })}
        />
        <div className="flex flex-wrap items-center gap-2">
          {[1, 3, 7, 15, 30].map((d) => (
            <OpcaoChip
              key={d}
              ligada={dias === d}
              onClick={() => aoMudar({ ...criterio, dias: dias === d ? null : d })}
            >
              {d === 1 ? '1 dia' : `${d} dias`}
            </OpcaoChip>
          ))}
          <label className="flex items-center gap-1.5 text-sm">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={365}
              className="w-20"
              value={dias ?? ''}
              aria-label="Quantos dias"
              onChange={(e) =>
                aoMudar({ ...criterio, dias: e.target.value ? Number(e.target.value) : null })
              }
            />
            dias
          </label>
        </div>
      </div>
    );
  }
  return null;
}

function EditorDeLista({
  campo,
  criterio,
  clientes,
  nomes,
  aoMudar,
}: {
  campo: CampoDeLista;
  criterio: Extract<Criterio, { valores: string[] }>;
  clientes: readonly ClienteDoLote[];
  nomes: Nomes;
  aoMudar: (k: Criterio) => void;
}) {
  // As opções são o que existe na base hoje, com quantos clientes têm cada uma.
  const opcoes = useMemo(() => {
    const conta = new Map<string, number>();
    for (const c of clientes)
      for (const v of valorDoCliente(c, campo)) conta.set(v, (conta.get(v) ?? 0) + 1);
    const ordem = campo === 'temp' ? ['quente', 'morno', 'frio'] : null;
    for (const v of criterio.valores) if (!conta.has(v)) conta.set(v, 0);
    return [...conta.entries()].sort((a, b) =>
      ordem
        ? ordem.indexOf(a[0]) - ordem.indexOf(b[0])
        : b[1] - a[1] || nomes(campo, a[0]).localeCompare(nomes(campo, b[0])),
    );
  }, [clientes, campo, criterio.valores, nomes]);
  const titulos = useMemo(
    () =>
      new Map(
        clientes.flatMap((c) =>
          c.imovel && c.imovel_titulo ? [[c.imovel, c.imovel_titulo] as const] : [],
        ),
      ),
    [clientes],
  );
  if (opcoes.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Nenhum cliente tem esta informação ainda.</p>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {opcoes.map(([v, n]) => {
        const ligada = criterio.valores.includes(v);
        return (
          <OpcaoChip
            key={v}
            ligada={ligada}
            onClick={() =>
              aoMudar({
                ...criterio,
                valores: ligada
                  ? criterio.valores.filter((x) => x !== v)
                  : [...criterio.valores, v],
              })
            }
          >
            {campo === 'imovel' ? (
              <>
                <b className="font-semibold">{v}</b>
                {titulos.get(v) ? (
                  <span className="max-w-48 truncate">{titulos.get(v)}</span>
                ) : null}
              </>
            ) : (
              nomes(campo, v)
            )}
            <span className="numerico text-xs opacity-70">{n}</span>
          </OpcaoChip>
        );
      })}
    </div>
  );
}

function EditorDeFaixa({
  campo,
  criterio,
  aoMudar,
}: {
  campo: CampoDeFaixa;
  criterio: Extract<Criterio, { campo: CampoDeFaixa }>;
  aoMudar: (k: Criterio) => void;
}) {
  const unidade = campo === 'm2' ? 'm²' : 'R$';
  const rapidos =
    campo === 'm2' ? [500, 1000, 2000, 5000] : [300_000, 500_000, 1_000_000, 2_000_000];
  const fmt = (v: number) => (campo === 'm2' ? `${numero(v)} m²` : precoCurto(v));
  const lerNumero = (s: string) => {
    const d = s.replace(/\D/g, '');
    return d ? Number(d) : null;
  };
  const k = criterio;
  const mudarModo = (modo: ModoDaFaixa) => {
    if (modo === 'max') aoMudar({ ...k, modo, ate: k.ate ?? k.de ?? null, de: null });
    else if (modo === 'entre') aoMudar({ ...k, modo });
    else aoMudar({ ...k, modo, de: k.de ?? k.ate ?? null, ate: null });
  };
  const chave = k.modo === 'max' ? 'ate' : 'de';
  return (
    <div className="flex flex-col gap-3">
      <Segmentos
        rotulo="Como comparar"
        opcoes={[
          ['min', 'A partir de'],
          ['max', 'Até'],
          ['exato', 'Exatamente'],
          ['entre', 'Entre'],
        ]}
        valor={k.modo}
        aoMudar={(v) => mudarModo(v as ModoDaFaixa)}
      />
      <div className="flex flex-wrap items-center gap-2">
        {k.modo === 'entre' ? (
          <>
            <CampoNumero
              unidade={unidade}
              valor={k.de ?? null}
              rotulo="De"
              aoMudar={(v) => aoMudar({ ...k, de: v })}
              lerNumero={lerNumero}
            />
            <span className="text-sm text-muted-foreground">a</span>
            <CampoNumero
              unidade={unidade}
              valor={k.ate ?? null}
              rotulo="Até"
              aoMudar={(v) => aoMudar({ ...k, ate: v })}
              lerNumero={lerNumero}
            />
          </>
        ) : (
          <>
            <CampoNumero
              unidade={unidade}
              valor={k[chave] ?? null}
              rotulo={campo === 'm2' ? 'Metragem' : 'Preço'}
              aoMudar={(v) => aoMudar({ ...k, [chave]: v })}
              lerNumero={lerNumero}
            />
            {rapidos.map((v) => (
              <OpcaoChip
                key={v}
                ligada={k[chave] === v}
                onClick={() => aoMudar({ ...k, [chave]: k[chave] === v ? null : v })}
              >
                {fmt(v)}
              </OpcaoChip>
            ))}
          </>
        )}
      </div>
      {campo === 'm2' ? (
        <p className="text-xs text-muted-foreground">
          Vale a metragem do imóvel que o cliente perguntou.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Vale o valor que o cliente disse que pode pagar; se ele não disse, o preço do imóvel que
          perguntou.
        </p>
      )}
    </div>
  );
}

function CampoNumero({
  unidade,
  valor,
  rotulo,
  aoMudar,
  lerNumero,
}: {
  unidade: string;
  valor: number | null;
  rotulo: string;
  aoMudar: (v: number | null) => void;
  lerNumero: (s: string) => number | null;
}) {
  return (
    <label className="flex items-center gap-1.5 text-sm">
      {unidade === 'R$' ? <span className="text-muted-foreground">R$</span> : null}
      <Input
        inputMode="numeric"
        className="w-32"
        aria-label={rotulo}
        value={valor != null ? numero(valor) : ''}
        onChange={(e) => aoMudar(lerNumero(e.target.value))}
      />
      {unidade === 'm²' ? <span className="text-muted-foreground">m²</span> : null}
    </label>
  );
}

function Segmentos({
  rotulo,
  opcoes,
  valor,
  aoMudar,
}: {
  rotulo: string;
  opcoes: readonly (readonly [string, string])[];
  valor: string;
  aoMudar: (v: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={rotulo}
      className="inline-flex flex-wrap gap-1 self-start rounded-full bg-muted p-1"
    >
      {opcoes.map(([v, r]) => (
        <button
          key={v}
          type="button"
          aria-pressed={valor === v}
          onClick={() => aoMudar(v)}
          className={cn(
            'toque rounded-full px-3 py-1.5 text-sm font-medium',
            valor === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
          )}
        >
          {r}
        </button>
      ))}
    </div>
  );
}

function OpcaoChip({
  ligada,
  onClick,
  children,
}: {
  ligada: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={ligada}
      onClick={onClick}
      className={cn(
        'toque inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm',
        ligada
          ? 'border-foreground bg-foreground text-background'
          : 'border-border bg-card hover:border-input',
      )}
    >
      {ligada ? <Check className="size-3.5" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
