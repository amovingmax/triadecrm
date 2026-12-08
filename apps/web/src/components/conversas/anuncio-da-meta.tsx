'use client';

import Link from 'next/link';
import { Clapperboard, MousePointerClick } from 'lucide-react';

import { cn } from '@/lib/utils';

import type { AnuncioDaMetaNaConversa } from './anuncio-da-meta-dados';

/**
 * A etiqueta do anúncio da Meta de onde a conversa veio (08/12/2026, só na Imova). Leva à
 * tela Anúncios da Meta, onde estão o nome, o imóvel e as outras pessoas do anúncio.
 * Sem anúncio (ou na KOMUNE), não aparece.
 */
export function AnuncioDaMetaNaConversa({
  anuncio,
  naFolha = false,
}: {
  anuncio: AnuncioDaMetaNaConversa | null;
  /** Na folha do celular e na coluna do computador, o tamanho dos outros selos dela. */
  naFolha?: boolean;
}) {
  if (!anuncio) return null;
  const Icone = anuncio.como === 'video' ? Clapperboard : MousePointerClick;
  return (
    <Link
      href="/anuncios-da-meta"
      title={
        anuncio.como === 'video'
          ? 'Chamou pelo vídeo do anúncio da Meta (o link do vídeo). Abrir os Anúncios da Meta.'
          : 'Chamou tocando no anúncio da Meta. Abrir os Anúncios da Meta.'
      }
      className={cn(
        'toque inline-flex max-w-full shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 leading-none text-primary outline-none hover:bg-primary/15 focus-visible:ring-3 focus-visible:ring-ring/50',
        naFolha ? 'h-9 px-3 text-sm' : 'h-5 px-2 text-[11px]',
      )}
    >
      <Icone className={cn('shrink-0', naFolha ? 'size-4' : 'size-3')} aria-hidden="true" />
      <span className="truncate">{anuncio.rotulo}</span>
    </Link>
  );
}

/** Na linha da lista de Conversas: só o texto, no tamanho da terceira linha. */
export function AnuncioDaMetaNaLista({ anuncio }: { anuncio: AnuncioDaMetaNaConversa | null }) {
  if (!anuncio) return null;
  const Icone = anuncio.como === 'video' ? Clapperboard : MousePointerClick;
  return (
    <span
      title={anuncio.como === 'video' ? 'Chamou pelo vídeo do anúncio da Meta' : 'Chamou tocando no anúncio da Meta'}
      className="inline-flex h-[18px] min-w-0 shrink items-center gap-1 rounded-full bg-primary/10 px-1.5 leading-none text-primary"
    >
      <Icone className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{anuncio.rotulo}</span>
    </span>
  );
}
