'use client';

import { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';

import { cn } from '@/lib/utils';
import { EMPRESA } from '@/lib/empresa';
import {
  CHAVE_DOS_AGUARDANDO,
  CHAVE_DOS_PEDIDOS_DE_VISITA,
  naOrdemDeResponder,
  quandoPedido,
  type PedidoAguardando,
  type PedidoDeVisita,
} from '@/components/visitas/pedidos-de-visita';
import { CartaoAguardando, CartaoDoPedido } from '@/components/visitas/vigia-de-visitas';

import { AvisosRecebidos } from '../avisos-recebidos';
import { FalhasDoCalendly } from '../falhas-do-calendly';
import { diaDoInstante, type Compromisso, type Dia } from '../tipos';
import { dataDoDia, horaNaLista, nomeDoDia, pendenciasDe, primeiroNome } from './regra';

/**
 * "PRECISAM DE VOCÊ" (29/12/2026): tudo o que espera alguém, num lugar só. O que ficou sem
 * resposta em volta de hoje, os pedidos de visita sem data, os compromissos que acabaram de
 * chegar e os cancelamentos que o Calendly não aceitou. Os três últimos são os componentes
 * de sempre: antes empilhavam no topo da Agenda.
 */
export function FilaDoFoco({
  usuarioId,
  usuarioNome,
  fila,
  pedidos,
  esperando,
  comAvisos,
  agora,
  hoje,
  aoAbrir,
  aoIrParaDia,
  aoVoltar,
}: {
  usuarioId: string;
  usuarioNome: string;
  fila: readonly Compromisso[];
  pedidos: readonly PedidoDeVisita[];
  esperando: readonly PedidoAguardando[];
  comAvisos: boolean;
  agora: number;
  hoje: Dia;
  aoAbrir: (c: Compromisso) => void;
  aoIrParaDia: (dia: Dia, alvo?: string | null) => void;
  aoVoltar: () => void;
}) {
  const consultas = useQueryClient();
  const aoDecidir = () => {
    void consultas.invalidateQueries({ queryKey: CHAVE_DOS_PEDIDOS_DE_VISITA });
    void consultas.invalidateQueries({ queryKey: CHAVE_DOS_AGUARDANDO });
    void consultas.invalidateQueries({ queryKey: ['agenda'] });
  };
  const quando = (c: Compromisso) => {
    const dia = diaDoInstante(c.quando);
    return `${dia === hoje ? 'Hoje' : `${nomeDoDia(dia)}, ${dataDoDia(dia)}`}, ${horaNaLista(c).toLowerCase()}`;
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-[calc(env(safe-area-inset-top,0px)+0.875rem)] pb-8 lg:overflow-visible lg:px-10 lg:pt-8">
      <button
        type="button"
        onClick={aoVoltar}
        aria-label="Voltar"
        className="toque -ml-3 flex size-[46px] items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ChevronLeft className="size-5" aria-hidden="true" />
      </button>
      <div className="flex max-w-[640px] flex-col gap-9 pt-2">
        {fila.length > 0 ? (
          <section aria-label="Precisam de você">
            <h2 className="pb-4 font-heading text-[30px] leading-tight font-semibold tracking-[-0.015em]">
              Precisam de você
            </h2>
            <ul>
              {fila.map((c) => (
                <li key={c.taskId}>
                  <button
                    type="button"
                    onClick={() => aoAbrir(c)}
                    className="toque w-full border-t py-3.5 text-left text-[15px] leading-normal outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <strong className="block text-base font-semibold">{c.organizacao}</strong>
                    <span className="text-menta-texto">{pendenciasDe(c, agora).join('. ')}</span>
                    <span className="text-muted-foreground">
                      {' · '}
                      {quando(c)}
                      {c.daAgendaDe ? ` · ${primeiroNome(c.daAgendaDe)}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {pedidos.length > 0 ? (
          <section aria-label="Pediram visita, sem data">
            <h2 className={cn(TITULO, 'pb-4')}>Pediram visita, sem data</h2>
            <ul>
              {naOrdemDeResponder(pedidos, new Date(agora)).map((p) => (
                <Pedido
                  key={p.id}
                  pedido={p}
                  agora={agora}
                  assinatura={primeiroNome(usuarioNome)}
                  aoMudar={aoDecidir}
                />
              ))}
            </ul>
          </section>
        ) : null}

        {esperando.length > 0 ? (
          <section aria-label="Esperando o cliente responder">
            <h2 className={cn(TITULO, 'pb-4')}>Esperando o cliente responder</h2>
            <ul className="flex flex-col gap-3">
              {esperando.map((a) => (
                <CartaoAguardando
                  key={a.id}
                  pedido={a}
                  assinatura={primeiroNome(usuarioNome)}
                  aoMudar={aoDecidir}
                />
              ))}
            </ul>
          </section>
        ) : null}

        {comAvisos ? <AvisosRecebidos usuarioId={usuarioId} aoIrParaDia={aoIrParaDia} /> : null}
        {EMPRESA.modulos.calendly ? <FalhasDoCalendly usuarioId={usuarioId} /> : null}
      </div>
    </div>
  );
}

/** Um pedido numa linha; tocar abre o cartão de sempre, com a mensagem que o cliente recebe. */
function Pedido({
  pedido: p,
  agora,
  assinatura,
  aoMudar,
}: {
  pedido: PedidoDeVisita;
  agora: number;
  assinatura: string;
  aoMudar: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <li className="border-t">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        className="toque flex w-full items-center justify-between gap-4 py-3.5 text-left text-[15px] leading-normal outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="min-w-0">
          <strong className="block text-base font-semibold">{p.cliente}</strong>
          <span className="text-muted-foreground">
            {p.titulo}. {p.comoDisse ? `“${p.comoDisse}”` : quandoPedido(p)}
          </span>
        </span>
        <span className="shrink-0 font-semibold text-primary">
          {aberto ? 'Fechar' : 'Responder'}
        </span>
      </button>
      {aberto ? (
        <ul className="pb-4">
          <CartaoDoPedido pedido={p} agora={agora} assinatura={assinatura} aoMudar={aoMudar} />
        </ul>
      ) : null}
    </li>
  );
}

const TITULO = 'font-heading text-[22px] leading-tight font-semibold tracking-[-0.01em]';
