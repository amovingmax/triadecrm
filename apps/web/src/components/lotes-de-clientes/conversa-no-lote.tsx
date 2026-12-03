'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { MessageCircle, User, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Conversa } from '@/components/conversas/conversa';
import { carregarConversas, CHAVE_CONVERSAS } from '@/components/conversas/dados';
import { montarConversas, type CatalogosConversas } from '@/components/conversas/montagem';
import { CLIENTES_E_PARCEIROS, mapaDosParceiros } from '@/components/conversas/perfil-regra';
import { ProvedorDoPerfil } from '@/components/conversas/perfil-da-conversa';
import { ProvedorDoTextoDigitado } from '@/components/conversas/texto-digitado';

import type { ClienteDoLote } from './regras';

/**
 * A conversa com UMA pessoa do lote, aberta por cima do lote (pedido do dono em
 * 03/12/2026: "mandar mensagem para uma pessoa em específico dentro do lote").
 *
 * É a MESMA conversa de Conversas (`components/conversas/conversa`), com a janela
 * de 24 h, o modelo aprovado, os anexos e a IA que para quando alguém da equipe
 * escreve. Nada de segunda porta de envio: só a moldura muda.
 */
export function ConversaNoLote({
  cliente,
  nomeDoLote,
  outros,
  catalogos,
  dono,
  aoFechar,
}: {
  cliente: ClienteDoLote;
  nomeDoLote: string;
  /** Quantos clientes do lote NÃO recebem esta mensagem. */
  outros: number;
  catalogos: CatalogosConversas;
  dono: string;
  aoFechar: () => void;
}) {
  const consulta = useQuery({ queryKey: CHAVE_CONVERSAS, queryFn: carregarConversas });
  const item = useMemo(() => {
    if (!consulta.data || !cliente.organizacao) return null;
    const parceiros = CLIENTES_E_PARCEIROS ? mapaDosParceiros(consulta.data.parceiros ?? []) : null;
    const todos = montarConversas({
      organizacoes: consulta.data.organizacoes,
      atividades: consulta.data.atividades,
      negocios: consulta.data.negocios,
      fios: consulta.data.fios,
      rascunhos: consulta.data.rascunhosPendentes,
      leituras: consulta.data.leituras,
      etiquetas: consulta.data.etiquetas,
      etiquetasDoParceiro: consulta.data.etiquetasDoParceiro,
      emConsultoria: consulta.data.emConsultoria,
      parceiros,
      catalogos,
    });
    return todos.find((i) => i.id === cliente.organizacao) ?? null;
  }, [consulta.data, catalogos, cliente.organizacao]);

  const primeiro = cliente.nome.split(/\s+/)[0] ?? cliente.nome;

  return (
    <Dialog open onOpenChange={(aberto) => (aberto ? null : aoFechar())}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[min(760px,calc(100dvh-2rem))] sm:w-[min(720px,calc(100vw-2rem))] sm:max-w-none sm:rounded-2xl"
      >
        <DialogTitle className="sr-only">Mensagem para {cliente.nome}</DialogTitle>
        <DialogDescription className="sr-only">
          A conversa só com {cliente.nome}, aberta a partir do lote {nomeDoLote}.
        </DialogDescription>
        <div className="flex shrink-0 items-center gap-2 bg-muted px-4 py-2 text-xs text-muted-foreground">
          <User className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            Só para {primeiro}.{' '}
            {outros > 0
              ? `${outros === 1 ? 'O outro cliente' : `Os outros ${outros} clientes`} do lote “${nomeDoLote}” não ${outros === 1 ? 'recebe' : 'recebem'}.`
              : ''}
          </span>
          {cliente.organizacao ? (
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href={`/conversas?org=${cliente.organizacao}`}>
                <MessageCircle aria-hidden="true" />
                Abrir em Conversas
              </Link>
            </Button>
          ) : null}
          <Button variant="ghost" size="icon-sm" onClick={aoFechar} aria-label="Fechar a conversa">
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {consulta.isPending ? (
            <p className="m-auto text-sm text-muted-foreground">Abrindo a conversa...</p>
          ) : consulta.isError ? (
            <p className="m-auto max-w-sm text-center text-sm text-muted-foreground">
              Não deu para abrir a conversa agora. Tente de novo ou abra em Conversas.
            </p>
          ) : !item ? (
            <p className="m-auto max-w-sm text-center text-sm text-muted-foreground">
              A conversa de {primeiro} não está na lista de Conversas.
            </p>
          ) : (
            <ProvedorDoTextoDigitado dono={dono}>
              <ProvedorDoPerfil>
                <Conversa
                  item={item}
                  catalogos={catalogos}
                  setores={consulta.data?.setores ?? []}
                  meta={consulta.data?.meta ?? null}
                  aoVoltar={aoFechar}
                  escolhaExplicita
                  fichaAberta={false}
                  aoAlternarFicha={() => undefined}
                />
              </ProvedorDoPerfil>
            </ProvedorDoTextoDigitado>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
