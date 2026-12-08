/**
 * O link do vídeo de um anúncio da Meta (Imova, 08/12/2026).
 *
 * Quem toca no anúncio pago chega com os dados do anúncio dentro da mensagem. Quem chama
 * pelo vídeo publicado (o reel), não: a mensagem chega só com "Link: https://fb.me/..." e
 * a IA respondia "não consigo abrir o link daqui" (o Janio, 08/12/2026). O `fb.me` leva,
 * num redirecionamento, ao vídeo (`facebook.com/reel/<id>`), e o id do vídeo é o mesmo
 * que a Meta manda no clique do anúncio (`video_url`, `story_fbid=<id>`). O banco liga os
 * dois (`app.anuncio_da_meta_da_conversa`).
 *
 * Este arquivo só ABRE o link e diz ao banco para onde ele levou:
 *
 *   1. `ia_links_da_meta_pendentes` diz quais mensagens do cliente têm link do Facebook
 *      ainda não lido (no máximo três);
 *   2. `abrirLinkDaMeta` pede o endereço SEM seguir o redirecionamento e lê o `Location`,
 *      até três saltos, e só enquanto o endereço for do Facebook (fb.me, fb.watch,
 *      facebook.com). Nada de outro site é aberto, e a página não é lida;
 *   3. `ia_link_da_meta_registrar` grava o destino (ou nulo, quando não abriu, para não
 *      tentar de novo a cada resposta).
 *
 * Nunca derruba a resposta da IA: qualquer falha vira aviso no log e a conversa segue
 * como antes.
 */
import { z } from 'zod';

import type { ClienteDoBanco } from '../fila/esteira';
import type { Logger } from '../lib/log';

/** Os endereços que podem ser abertos: só os do Facebook. */
const DO_FACEBOOK = /^(?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.watch|fb\.me)$/i;

/** O id do vídeo já está no endereço: não precisa abrir. Igual a `app.meta_video_do_link`. */
const ID_DO_VIDEO = [
  /[?&]story_fbid=([0-9]{5,30})/,
  /\/reels?\/([0-9]{5,30})/,
  /\/videos\/(?:[^/?#]+\/)?([0-9]{5,30})/,
  /[?&]v=([0-9]{5,30})/,
];

/** Quanto se espera por um salto. */
export const PRAZO_DO_SALTO_MS = 4_000;
const SALTOS = 3;

/** O endereço, se for do Facebook (http vira https); senão null. */
export function enderecoDoFacebook(link: string): URL | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!DO_FACEBOOK.test(url.hostname)) return null;
  url.protocol = 'https:';
  return url;
}

/** O id do vídeo num endereço do Facebook, ou null. */
export function idDoVideo(link: string): string | null {
  if (enderecoDoFacebook(link) === null) return null;
  for (const regra of ID_DO_VIDEO) {
    const achado = regra.exec(link);
    if (achado?.[1]) return achado[1];
  }
  return null;
}

/**
 * Para onde o link do Facebook leva, sem sair do Facebook. Devolve o último endereço do
 * Facebook alcançado (o próprio link, se ele já diz o vídeo ou não redireciona), ou null
 * quando o link não é do Facebook ou o redirecionamento sai dele.
 */
export async function abrirLinkDaMeta(
  link: string,
  buscar: typeof fetch = fetch,
  prazoMs: number = PRAZO_DO_SALTO_MS,
): Promise<string | null> {
  let atual = enderecoDoFacebook(link);
  if (atual === null) return null;
  for (let salto = 0; salto < SALTOS; salto += 1) {
    if (idDoVideo(atual.toString()) !== null) return atual.toString();
    const resposta = await buscar(atual.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(prazoMs),
    });
    // O corpo não interessa: só o cabeçalho do redirecionamento.
    await resposta.body?.cancel().catch(() => undefined);
    const destino = resposta.headers.get('location');
    if (resposta.status < 300 || resposta.status >= 400 || destino === null) return atual.toString();
    let proximo: URL | null;
    try {
      proximo = enderecoDoFacebook(new URL(destino, atual).toString());
    } catch {
      proximo = null;
    }
    if (proximo === null) return null;
    atual = proximo;
  }
  return atual.toString();
}

const pendentes = z
  .array(z.object({ message_id: z.string().uuid(), link: z.string().min(1).max(500) }))
  .max(10)
  .catch([]);

/**
 * Lê os links do Facebook ainda não lidos da conversa e grava para onde levam. Devolve
 * quantos foram gravados. Nunca lança.
 */
export async function lerLinksDaMeta(
  cliente: ClienteDoBanco,
  logger: Logger,
  conversationId: string,
  abrir: (link: string) => Promise<string | null> = (link) => abrirLinkDaMeta(link),
): Promise<number> {
  let gravados = 0;
  try {
    const lidos = await cliente.rpc('ia_links_da_meta_pendentes', { p_conversation_id: conversationId });
    if (lidos.error) throw new Error(lidos.error.message);
    for (const p of pendentes.parse(lidos.data)) {
      const destino = await abrir(p.link).catch((erro: unknown) => {
        logger.warn('não consegui abrir o link do Facebook', {
          conversation_id: conversationId,
          message_id: p.message_id,
          erro: erro instanceof Error ? erro.message.slice(0, 200) : 'desconhecido',
        });
        return null;
      });
      const gravado = await cliente.rpc('ia_link_da_meta_registrar', {
        p_message_id: p.message_id,
        p_link: p.link,
        p_destino: destino,
      });
      if (gravado.error) throw new Error(gravado.error.message);
      gravados += 1;
      logger.info('link do Facebook lido', {
        conversation_id: conversationId,
        message_id: p.message_id,
        abriu: destino !== null,
        resultado: gravado.data as unknown,
      });
    }
  } catch (erro) {
    logger.warn('os links do Facebook da conversa ficaram sem ler', {
      conversation_id: conversationId,
      erro: erro instanceof Error ? erro.message.slice(0, 200) : 'desconhecido',
    });
  }
  return gravados;
}
