import { useQuery } from '@tanstack/react-query';

import { EMPRESA } from '@/lib/empresa';
import { createClient } from '@/lib/supabase/client';

/**
 * De qual anúncio da Meta a conversa veio (08/12/2026, pedido do dono: "o lead já deve ter
 * uma tag de qual anúncio ele veio, isso serve tanto para a IA [...] quanto para a equipe").
 * SÓ LEITURA.
 *
 * SÓ DA IMOVA: onde não há a tela Anúncios da Meta (`EMPRESA.modulos.relatoriosDaImova`; a
 * KOMUNE), nada é perguntado ao banco e nada aparece. Na Imova é UMA consulta,
 * `anuncios_da_meta_nas_conversas`, compartilhada pela lista e pelo cabeçalho, no molde de
 * `origem-no-portal-dados.ts`. O banco só devolve as conversas que quem pergunta enxerga, e
 * a etiqueta já pronta (`app.anuncio_da_meta_da_conversa`):
 *
 *   - "Anúncio Meta · Pipa · Natal": tocou no anúncio pago (o nome que a equipe deu na tela
 *     Anúncios da Meta, ou o título do anúncio);
 *   - "Vídeo do anúncio · Pipa": chamou pelo vídeo publicado, com o link dele ou tocando na
 *     publicação do vídeo (o referral do tipo "post", desde a migração 20261208190000).
 *
 * Não confundir com a `FaixaDoAnuncio` dos balões (o anúncio dentro da mensagem) nem com a
 * etiqueta dos portais (`OrigemNoPortal`).
 */

export const ANUNCIO_DA_META_NA_EMPRESA: boolean = EMPRESA.modulos.relatoriosDaImova;

export const CHAVE_ANUNCIOS_DA_META_NAS_CONVERSAS = ['conversas', 'anuncios-da-meta'] as const;

export type AnuncioDaMetaNaConversa = {
  /** "Anúncio Meta · Pipa · Natal" ou "Vídeo do anúncio · Pipa". */
  rotulo: string;
  como: 'anuncio' | 'video';
};

/** Lê a resposta do banco linha a linha: o que vier fora da forma fica de fora. */
export function montarAnunciosNasConversas(linhas: unknown): ReadonlyMap<string, AnuncioDaMetaNaConversa> {
  const mapa = new Map<string, AnuncioDaMetaNaConversa>();
  if (!Array.isArray(linhas)) return mapa;
  for (const l of linhas) {
    if (l === null || typeof l !== 'object') continue;
    const { conversation_id: id, rotulo, como } = l as Record<string, unknown>;
    if (typeof id !== 'string' || typeof rotulo !== 'string' || rotulo.trim() === '') continue;
    if (como !== 'anuncio' && como !== 'video') continue;
    mapa.set(id, { rotulo: rotulo.trim().slice(0, 120), como });
  }
  return mapa;
}

async function carregar(): Promise<ReadonlyMap<string, AnuncioDaMetaNaConversa>> {
  const { data, error } = await createClient().rpc('anuncios_da_meta_nas_conversas');
  if (error) throw new Error(error.message);
  return montarAnunciosNasConversas(data);
}

const NENHUM: ReadonlyMap<string, AnuncioDaMetaNaConversa> = new Map();

/** As etiquetas de todas as conversas que vieram de anúncio. Na KOMUNE, vazio e sem consulta. */
export function useAnunciosDaMetaNasConversas(): ReadonlyMap<string, AnuncioDaMetaNaConversa> {
  const consulta = useQuery({
    queryKey: CHAVE_ANUNCIOS_DA_META_NAS_CONVERSAS,
    queryFn: carregar,
    enabled: ANUNCIO_DA_META_NA_EMPRESA,
    staleTime: 60_000,
    // Quem chega por anúncio aparece na lista pelo eco de Conversas; a etiqueta vem logo
    // depois, na próxima busca. O vídeo só é ligado quando a IA lê a conversa.
    refetchInterval: 60_000,
  });
  return consulta.data ?? NENHUM;
}

/** A etiqueta de uma conversa, ou null. */
export function useAnuncioDaMetaDaConversa(conversaId: string | null): AnuncioDaMetaNaConversa | null {
  const mapa = useAnunciosDaMetaNasConversas();
  return conversaId ? (mapa.get(conversaId) ?? null) : null;
}
