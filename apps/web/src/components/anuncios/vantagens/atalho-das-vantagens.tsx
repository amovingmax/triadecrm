'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';

import {
  CHAVE_DAS_VANTAGENS_PARA_APROVAR,
  contarVantagensParaAprovar,
  fraseDoAtalho,
} from './vantagens-dados';

/**
 * O atalho da aba Anúncios para as vantagens que esperam aprovação (09/12/2026). Só
 * aparece para quem aprova (admin e gestor: quem chama decide) e só quando há alguma.
 * O aviso no celular é o caminho principal; este é o caminho de volta para quem passou
 * pelo aviso sem tocar.
 */
export function AtalhoDasVantagens() {
  const consulta = useQuery({
    queryKey: CHAVE_DAS_VANTAGENS_PARA_APROVAR,
    queryFn: contarVantagensParaAprovar,
    staleTime: 60_000,
  });
  if (!consulta.data || consulta.data.vantagens === 0) return null;
  return (
    <Link
      href="/anuncios/vantagens"
      className="sombra-base flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-card px-4 py-3 text-sm transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span className="min-w-0">
        <span className="font-medium">Vantagens para aprovar.</span>{' '}
        <span className="text-muted-foreground">{fraseDoAtalho(consulta.data)}</span>
      </span>
      <span className="inline-flex items-center gap-1 font-medium">
        Ver e aprovar
        <ChevronRight className="size-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
