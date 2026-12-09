'use client';

import { Building2, Handshake, MessageCircle, Sparkles, UserMinus } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ChipTemperatura } from '@/components/temperatura/chip-temperatura';
import { urlDaFoto } from '@/components/anuncios/dados';
import { TIPOS_DE_IMOVEL } from '@/components/anuncios/tipos';

import {
  type CampoDeLista,
  type ClienteDoLote,
  type Criterio,
  QUEM_ATENDE_IA,
  ROTULO_DA_FINALIDADE,
  ROTULO_DA_TEMPERATURA,
  ativo,
  contar,
  numero,
  quando,
  rotuloDoCriterio,
  situacao,
  type Finalidade,
  type Temperatura,
} from './regras';

/** Traduz o valor guardado no critério para o que a tela mostra. */
export type Nomes = (campo: CampoDeLista, v: string) => string;

export function fazerNomes(clientes: readonly ClienteDoLote[]): Nomes {
  const pessoas = new Map<string, string>();
  for (const c of clientes) {
    if (c.responsavel && c.responsavel_nome) pessoas.set(c.responsavel, c.responsavel_nome);
  }
  return (campo, v) => {
    switch (campo) {
      case 'temp':
        return ROTULO_DA_TEMPERATURA[v as Temperatura] ?? v;
      case 'tipo':
        return TIPOS_DE_IMOVEL.find((t) => t.id === v)?.rotulo ?? v;
      case 'fin':
        return ROTULO_DA_FINALIDADE[v as Finalidade] ?? v;
      case 'resp':
        return v === QUEM_ATENDE_IA ? 'A IA' : (pessoas.get(v) ?? 'Outra pessoa');
      default:
        return v;
    }
  };
}

export function ChipsDosCriterios({
  criterios,
  nomes,
  max,
}: {
  criterios: readonly Criterio[];
  nomes: Nomes;
  max?: number;
}) {
  const valem = criterios.filter(ativo);
  const vistos = max ? valem.slice(0, max) : valem;
  if (valem.length === 0) {
    return <span className="text-xs text-muted-foreground">Todos os clientes</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {vistos.map((k) => (
        <span
          key={k.campo}
          className="inline-flex max-w-full items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground"
        >
          <span className="truncate">{rotuloDoCriterio(k, nomes)}</span>
        </span>
      ))}
      {max && valem.length > max ? (
        <span className="text-xs text-muted-foreground">+{valem.length - max}</span>
      ) : null}
    </div>
  );
}

const COR: Record<Temperatura, string> = {
  quente: 'var(--quente)',
  morno: 'var(--morno)',
  frio: 'var(--frio)',
};

/**
 * A temperatura do cliente; no Parceiro que a Prospecção indicou (sem
 * temperatura, porque o Funil não lê Parceiro), a marca "Parceiro".
 */
export function ChipDoCliente({ c }: { c: Pick<ClienteDoLote, 'temperatura' | 'parceiro'> }) {
  return (
    <span className="flex shrink-0 flex-wrap justify-end gap-1">
      {c.temperatura ? <ChipTemperatura temperatura={c.temperatura} /> : null}
      {c.parceiro || !c.temperatura ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-muted px-2 py-0.5 text-xs font-medium whitespace-nowrap">
          <Handshake className="size-3" aria-hidden="true" />
          Parceiro
        </span>
      ) : null}
    </span>
  );
}

/** A barra de quentes, mornos e frios, com a legenda embaixo. */
export function BarraDeTemperatura({ lista }: { lista: readonly ClienteDoLote[] }) {
  const ct = contar(lista);
  const total = lista.length || 1;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {(['quente', 'morno', 'frio'] as const).map((t) =>
          ct[t] ? (
            <span key={t} style={{ width: `${(ct[t] / total) * 100}%`, background: COR[t] }} />
          ) : null,
        )}
        {ct.parceiro ? (
          <span
            className="bg-muted-foreground/40"
            style={{ width: `${(ct.parceiro / total) * 100}%` }}
          />
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {[
          ...(['quente', 'morno', 'frio'] as const)
            .filter((t) => ct[t])
            .map(
              (t) => `${ct[t]} ${ROTULO_DA_TEMPERATURA[t].toLowerCase()}${ct[t] > 1 ? 's' : ''}`,
            ),
          ...(ct.parceiro ? [`${ct.parceiro} Parceiro${ct.parceiro > 1 ? 's' : ''}`] : []),
        ].join(' · ') || 'Ninguém agora'}
      </p>
    </div>
  );
}

export function iniciais(nome: string): string {
  const p = nome.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? (p[p.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

export function ImovelMini({ c }: { c: ClienteDoLote }) {
  if (!c.imovel) {
    return <span className="text-xs text-muted-foreground">Sem imóvel definido</span>;
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      {c.imovel_capa ? (
        // As fotos do anúncio são públicas (as mesmas do portal).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={urlDaFoto(c.imovel_capa)}
          alt=""
          className="size-9 shrink-0 rounded-md object-cover"
          loading="lazy"
        />
      ) : (
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <Building2 className="size-4" aria-hidden="true" />
        </span>
      )}
      <span className="min-w-0">
        <span className="block text-xs font-semibold">{c.imovel}</span>
        {c.imovel_titulo ? (
          <span className="block truncate text-xs text-muted-foreground">{c.imovel_titulo}</span>
        ) : null}
      </span>
    </span>
  );
}

/** O relógio da janela de 24 h, como em Conversas. */
export function Janela({ c }: { c: ClienteDoLote }) {
  const s = situacao(c);
  const aberta = s === 'gratis';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
        aberta ? 'bg-menta/40 text-foreground' : 'bg-muted text-muted-foreground',
      )}
      title={
        aberta
          ? 'Falou nas últimas 24 h: a mensagem sai na hora, sem custo.'
          : 'Passaram 24 h: primeiro sai o modelo aprovado pela Meta.'
      }
    >
      Falou {quando(c.ultima_do_cliente)}
    </span>
  );
}

export function CartaoDoCliente({
  c,
  noEnvio,
  porque,
  aoMandar,
  aoTirar,
}: {
  c: ClienteDoLote;
  /** O que aconteceu com ele na última mensagem ao lote, se recebeu. */
  noEnvio?: string;
  /** No lote da Prospecção: por que ela indicou esta pessoa para o anúncio. */
  porque?: string;
  aoMandar: () => void;
  aoTirar: () => void;
}) {
  const s = situacao(c);
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold"
        >
          {iniciais(c.nome)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{c.nome}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {c.telefone}
            {c.etapa ? ` · ${c.etapa}` : ''}
          </p>
        </div>
        <ChipDoCliente c={c} />
      </div>
      {porque ? (
        <p className="flex gap-2 rounded-xl bg-muted/60 px-3 py-2 text-xs">
          <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold">Por que a Prospecção indicou: </span>
            {porque}
          </span>
        </p>
      ) : null}
      {/* No lote da Prospecção, "Sem imóvel definido" não diz nada: o porquê já diz. */}
      {porque && !c.imovel ? null : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ImovelMini c={c} />
          {c.metragem != null ? (
            <span className="numerico text-xs text-muted-foreground">{numero(c.metragem)} m²</span>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Janela c={c} />
        {s === 'saiu' ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            Pediu para não receber
          </span>
        ) : s === 'cortesia' ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            Recebeu nossa mensagem e não respondeu
          </span>
        ) : null}
        {noEnvio ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{noEnvio}</span>
        ) : null}
        <span className="text-xs text-muted-foreground">
          {c.ia_atende ? 'A IA atende' : c.responsavel_nome ? `${c.responsavel_nome} atende` : ''}
        </span>
      </div>
      <div className="mt-auto flex items-center gap-2">
        <Button
          variant="outline"
          size="lg"
          className="toque h-11 flex-1 md:h-9"
          onClick={aoMandar}
          disabled={!c.organizacao}
          aria-label={`Mandar mensagem só para ${c.nome}`}
        >
          <MessageCircle aria-hidden="true" />
          Mensagem
        </Button>
        <Button
          variant="ghost"
          size="icon-lg"
          className="toque size-11 md:size-9"
          onClick={aoTirar}
          aria-label={`Tirar ${c.nome} do lote`}
          title="Tirar do lote"
        >
          <UserMinus aria-hidden="true" />
        </Button>
      </div>
    </article>
  );
}
