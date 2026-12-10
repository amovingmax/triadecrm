'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, CircleAlert, ShieldCheck } from 'lucide-react';

import { cn } from '@/lib/utils';

import { CHAVE_DO_MERCADO_DA_SEMANA, carregarAmostra, falta, fraseDaSituacao } from './dados';

/**
 * O caminho da tela de Vantagens para "Conferir o mercado da semana" (Imova, 10/12/2026,
 * pedido do dono: "Sim, faça esse"). Antes, a tela de conferir só se achava pelo Meu dia
 * (enquanto faltava conferir) e pelo aviso no celular; depois de conferida, não havia
 * outro caminho. A conferência é o que segura as vantagens aprovadas, por isso o atalho
 * fica no alto da tela delas: em destaque quando falta conferir, discreto quando está em
 * dia. Usa a mesma leitura da tela de conferir (o mesmo cache: responder lá atualiza aqui).
 */
export function AtalhoDoMercadoDaSemana() {
  const consulta = useQuery({
    queryKey: CHAVE_DO_MERCADO_DA_SEMANA,
    queryFn: carregarAmostra,
    staleTime: 30_000,
  });
  const a = consulta.data;
  // Carregando, com erro ou sem permissão: a tela de Vantagens segue sem o atalho.
  if (!a) return null;
  const destaque = falta(a) && a.itens.length > 0;
  return (
    <Link
      href="/anuncios/mercado-da-semana"
      className={cn(
        'flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl px-4 py-3 text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        destaque ? 'border-2 border-menta bg-card hover:bg-muted/40' : 'bg-muted/60 hover:bg-muted',
      )}
    >
      <span className="flex min-w-0 flex-1 basis-64 gap-2">
        {destaque ? (
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        ) : (
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0">
          <span className="font-medium">Conferir o mercado da semana.</span>{' '}
          <span className="text-muted-foreground">{fraseDaSituacao(a)}</span>
        </span>
      </span>
      <span className="inline-flex items-center gap-1 font-medium">
        {destaque ? 'Conferir' : 'Ver'}
        <ChevronRight className="size-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
