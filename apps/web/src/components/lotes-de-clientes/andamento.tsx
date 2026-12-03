'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, Send, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';

import {
  type EnvioDoLote,
  type ItemDoEnvio,
  carregarEnvios,
  chaveDosEnvios,
  fraseDoMotivo,
  mudarEnvio,
} from './dados';
import { numero, quando } from './regras';

/**
 * O andamento da última mensagem ao lote (Imova, 03/12/2026, parte 2): quantas
 * saíram, quantas esperam a resposta ao modelo, quantas foram lidas, quem
 * respondeu e quem não recebeu, com pausar, retomar e cancelar.
 */

const MOTIVOS_DO_ITEM: Record<string, string> = {
  pediu_para_sair: 'pediu para não receber',
  contato_suprimido: 'pediu para não receber',
  mensagem_recente_sem_resposta: 'recebeu mensagem nossa sem responder nas últimas 72 h',
  janela_24h_fechou: 'as 24 h fecharam antes de sair',
  sem_janela_e_sem_template: 'as 24 h fecharam antes de sair',
  conversa_seguiu: 'a conversa já tinha seguido quando respondeu',
  nao_respondeu: 'não respondeu ao modelo em 7 dias',
  cancelado: 'a mensagem foi cancelada',
};

export function motivoDoItem(m: string | null): string {
  return (m && MOTIVOS_DO_ITEM[m]) ?? 'não pôde receber';
}

/** Uma frase curta do que aconteceu com UM cliente, para o cartão dele. */
export function situacaoNoEnvio(it: ItemDoEnvio): string {
  if (it.status === 'pendente') return 'Na fila da mensagem ao lote';
  if (it.status === 'esperando') return 'Recebeu o modelo; o texto sai quando responder';
  if (it.status === 'respondeu') return 'Respondeu; o texto sai já';
  if (it.status === 'enviada')
    return it.respondeu_ao_texto
      ? 'Respondeu à mensagem do lote'
      : it.leu
        ? 'Leu a mensagem do lote'
        : 'Recebeu a mensagem do lote';
  return `Não recebeu: ${motivoDoItem(it.motivo)}`;
}

const ROTULO: Record<EnvioDoLote['status'], string> = {
  enviando: 'Saindo',
  pausado: 'Pausada',
  parado: 'Parada',
  concluido: 'Toda na rua',
  cancelado: 'Cancelada',
};

export function useEnviosDoLote(lote: string) {
  return useQuery({
    queryKey: chaveDosEnvios(lote),
    queryFn: () => carregarEnvios(lote),
    refetchInterval: (q) =>
      q.state.data?.some(
        (e) =>
          e.status === 'enviando' ||
          e.itens.some((i) => i.status === 'esperando' || i.status === 'respondeu'),
      )
        ? 15_000
        : false,
  });
}

export function AndamentoDoEnvio({
  lote,
  envio,
  aoMandar,
}: {
  lote: string;
  envio: EnvioDoLote | null;
  aoMandar: () => void;
}) {
  const qc = useQueryClient();
  const mudar = useMutation({
    mutationFn: (p: { id: string; acao: 'pausar' | 'retomar' | 'cancelar' }) =>
      mudarEnvio(p.id, p.acao),
    onSuccess: (r, p) => {
      if (!r.ok) {
        toast.error(fraseDoMotivo(r.motivo));
        return;
      }
      toast.success(
        p.acao === 'pausar'
          ? 'Mensagem pausada.'
          : p.acao === 'retomar'
            ? 'Mensagem retomada.'
            : 'Mensagem cancelada. Quem ainda não recebeu não recebe mais.',
      );
      void qc.invalidateQueries({ queryKey: chaveDosEnvios(lote) });
    },
    onError: (e) => toast.error(e.message),
  });

  if (!envio) return null;
  const it = envio.itens;
  const n = (f: (i: ItemDoEnvio) => boolean) => it.filter(f).length;
  const saiu = n((i) => i.status === 'enviada');
  const esperando = n((i) => i.status === 'esperando' || i.status === 'respondeu');
  const fila = n((i) => i.status === 'pendente');
  const leram = n((i) => i.leu);
  const responderam = n((i) => i.respondeu_em != null || i.respondeu_ao_texto);
  const naoReceberam = it.filter((i) => i.status === 'pulada' || i.status === 'cancelada');
  const ativa =
    envio.status === 'enviando' || envio.status === 'pausado' || envio.status === 'parado';
  const podeCancelar = ativa || (envio.status === 'concluido' && esperando > 0);

  return (
    <section
      aria-labelledby="andamento"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="andamento" className="text-sm font-semibold">
            Última mensagem ao lote · {ROTULO[envio.status]}
          </h2>
          <p className="text-xs text-muted-foreground">
            {envio.criado_por ? `${envio.criado_por} · ` : ''}
            {quando(envio.criado_em)}
            {' · '}
            {envio.depois === 'ia' ? 'a IA continua' : 'a equipe responde'}
            {envio.modelo ? ` · modelo: ${envio.modelo}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {envio.status === 'enviando' ? (
            <Button
              variant="outline"
              onClick={() => mudar.mutate({ id: envio.id, acao: 'pausar' })}
              disabled={mudar.isPending}
            >
              <Pause aria-hidden="true" />
              Pausar
            </Button>
          ) : null}
          {envio.status === 'pausado' || envio.status === 'parado' ? (
            <Button
              variant="outline"
              onClick={() => mudar.mutate({ id: envio.id, acao: 'retomar' })}
              disabled={mudar.isPending}
            >
              <Play aria-hidden="true" />
              Retomar
            </Button>
          ) : null}
          {podeCancelar ? (
            <Button
              variant="ghost"
              onClick={() => mudar.mutate({ id: envio.id, acao: 'cancelar' })}
              disabled={mudar.isPending}
            >
              <X aria-hidden="true" />
              Cancelar
            </Button>
          ) : null}
          {!ativa ? (
            <Button onClick={aoMandar}>
              <Send aria-hidden="true" />
              Nova mensagem ao lote
            </Button>
          ) : null}
        </div>
      </div>

      {envio.motivo_parada ? (
        <p role="alert" className="rounded-xl bg-muted p-3 text-sm">
          {envio.motivo_parada}
        </p>
      ) : null}

      <blockquote className="rounded-xl bg-muted px-3 py-2 text-sm whitespace-pre-wrap text-muted-foreground">
        {envio.texto}
      </blockquote>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Numero rotulo="receberam o texto" n={saiu} />
        <Numero rotulo="esperam responder ao modelo" n={esperando} />
        <Numero rotulo="na fila" n={fila} />
        <Numero rotulo="leram" n={leram} />
        <Numero rotulo="responderam" n={responderam} />
        <Numero rotulo="não receberam" n={naoReceberam.length} />
      </dl>

      {naoReceberam.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            Por que{' '}
            {naoReceberam.length === 1 ? 'um não recebeu' : `${naoReceberam.length} não receberam`}
          </summary>
          <ul className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
            {Object.entries(
              naoReceberam.reduce<Record<string, number>>((acc, i) => {
                const m = motivoDoItem(i.motivo);
                acc[m] = (acc[m] ?? 0) + 1;
                return acc;
              }, {}),
            ).map(([m, q]) => (
              <li key={m}>
                {numero(q)} · {m}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function Numero({ rotulo, n }: { rotulo: string; n: number }) {
  return (
    <div className="flex flex-col rounded-xl border border-border px-3 py-2">
      <dd className="numerico font-heading text-2xl leading-none">{numero(n)}</dd>
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
    </div>
  );
}
