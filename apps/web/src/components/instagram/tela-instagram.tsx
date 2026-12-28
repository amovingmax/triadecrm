'use client';

import { useMemo, useState } from 'react';
import { TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/utils';
import { EMPRESA } from '@/lib/empresa';
import { useAreaVisivel } from '@/components/conversas/area-visivel';
import { EsqueletoLista, ErroDaTela, TelaDeEntrada } from '@/components/conversas/estados';
import { useEhCelular } from '@/components/parceiros/usar-eh-celular';

import { useAgora, useDirect } from './dados';
import { FioDoDirect } from './fio';
import { ListaDoDirect } from './lista';
import { buscarNoDirect, ordenarDirect } from './regras';

/**
 * A aba "Instagram" de Conversas (28/12/2026, só na Imova): o direct da empresa dentro
 * do CRM. Pedido: "quero receber as mensagens do direct direto no crm também". Quem
 * responde é sempre uma pessoa, dentro das 24 horas que o Instagram dá.
 *
 * Mora na grade de `tela-conversas.tsx`, como a aba Grupos: devolve as duas colunas
 * soltas. As tabelas são só dela (`ig_*`); nada aqui passa pelo WhatsApp.
 */
export function TelaInstagram({
  pessoas,
  cabecalho,
  escolhidaId,
  aoEscolher,
}: {
  pessoas: readonly { id: string; nome: string }[];
  /** O alto da lista: as caixas e as pílulas das abas. */
  cabecalho: React.ReactNode;
  /** Mora na tela de cima, porque o aviso do celular abre direto numa conversa. */
  escolhidaId: string | null;
  aoEscolher: (id: string | null) => void;
}) {
  const ehCelular = useEhCelular();
  const agora = useAgora();
  const [busca, setBusca] = useState('');
  const lista = useDirect();
  const todas = useMemo(() => lista.data?.conversas ?? [], [lista.data]);
  const naLista = useMemo(
    () => ordenarDirect(buscarNoDirect(todas, busca), agora),
    [todas, busca, agora],
  );
  const aberta = escolhidaId ? (todas.find((c) => c.id === escolhidaId) ?? null) : null;
  const erroDaConta = lista.data?.conta?.erro ?? null;

  const telaCheia = ehCelular && aberta !== null;
  useAreaVisivel(telaCheia);

  return (
    <>
      {telaCheia ? null : (
        <section
          aria-label="Mensagens do Instagram"
          className="flex min-h-0 min-w-0 flex-col md:border-r md:border-wpp-linha"
        >
          <div className="flex shrink-0 flex-col gap-2.5 px-4 pt-3.5 pb-2 md:px-5">
            <h1 className="font-heading text-2xl font-bold tracking-tight md:max-lg:text-[21px]">
              Conversas
            </h1>
            {cabecalho}
          </div>
          {erroDaConta ? (
            <p
              role="status"
              className="mx-4 mb-2 flex items-start gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-[13px] leading-snug text-destructive-texto md:mx-5"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />O Instagram
              desconectou do CRM. As mensagens novas podem não chegar aqui: confira no aplicativo e
              avise quem cuida dos Ajustes.
            </p>
          ) : null}
          <div className="min-h-0 flex-1 md:overflow-y-auto">
            {lista.isPending ? (
              <EsqueletoLista />
            ) : lista.isError ? (
              <ErroDaTela causa={lista.error.message} aoTentar={() => void lista.refetch()} />
            ) : (
              <ListaDoDirect
                conversas={naLista}
                vazio={todas.length === 0}
                busca={busca}
                aoBuscar={setBusca}
                selecionadaId={aberta?.id ?? null}
                aoEscolher={aoEscolher}
                agora={agora}
              />
            )}
          </div>
        </section>
      )}

      {ehCelular && !aberta ? null : (
        <section
          aria-label="Conversa do Instagram"
          className={cn(
            'min-h-0 min-w-0 md:overflow-hidden',
            telaCheia &&
              'fixed inset-x-0 top-0 z-40 h-dvh rounded-none bg-wpp-painel pt-[env(safe-area-inset-top)] shadow-none',
          )}
          data-area-visivel={telaCheia ? '' : undefined}
        >
          {aberta ? (
            <FioDoDirect
              key={aberta.id}
              conversa={aberta}
              pessoas={pessoas}
              agora={agora}
              aoVoltar={() => aoEscolher(null)}
            />
          ) : (
            <TelaDeEntrada
              texto={
                lista.data && todas.length === 0
                  ? 'As mensagens do direct vão aparecer na lista ao lado.'
                  : 'Escolha uma conversa na lista ao lado.'
              }
              rodape={`Direct do Instagram da ${EMPRESA.nome}`}
            />
          )}
        </section>
      )}
    </>
  );
}
