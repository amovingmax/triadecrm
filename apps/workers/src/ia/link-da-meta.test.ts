import { describe, expect, it } from 'vitest';

import { abrirLinkDaMeta, enderecoDoFacebook, idDoVideo, lerLinksDaMeta } from './link-da-meta';
import { bancoFalso } from './banco-de-teste';
import type { Logger } from '../lib/log';

/** Um `fetch` de mentira: cada endereço responde com o redirecionamento dado. */
function buscarFalso(saltos: Record<string, { status: number; location?: string }>) {
  const pedidos: { url: string; redirect: RequestInit['redirect'] }[] = [];
  const buscar = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada);
    pedidos.push({ url, redirect: init?.redirect });
    const r = saltos[url];
    if (!r) throw new Error(`endereço inesperado: ${url}`);
    return new Response(null, {
      status: r.status,
      headers: r.location ? { location: r.location } : {},
    });
  }) as typeof fetch;
  return { buscar, pedidos };
}

const silencioso: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => silencioso,
} as unknown as Logger;

describe('o endereço do Facebook', () => {
  it('só fb.me, fb.watch e facebook.com (com subdomínio), e http vira https', () => {
    expect(enderecoDoFacebook('https://fb.me/a44mvc9lK')?.toString()).toBe('https://fb.me/a44mvc9lK');
    expect(enderecoDoFacebook('http://m.facebook.com/reel/1')?.protocol).toBe('https:');
    expect(enderecoDoFacebook('https://fb.watch/abc')).not.toBeNull();
    expect(enderecoDoFacebook('https://facebook.com.golpe.com/x')).toBeNull();
    expect(enderecoDoFacebook('https://golpefacebook.com/x')).toBeNull();
    expect(enderecoDoFacebook('javascript:alert(1)')).toBeNull();
    expect(enderecoDoFacebook('não é link')).toBeNull();
  });

  it('o id do vídeo, igual ao do banco', () => {
    expect(idDoVideo('https://www.facebook.com/reel/1183513057441082/')).toBe('1183513057441082');
    expect(idDoVideo('https://www.facebook.com/story.php?story_fbid=1183513057441082&id=61594707957197')).toBe(
      '1183513057441082',
    );
    expect(idDoVideo('https://www.facebook.com/imova/videos/1183513057441082/')).toBe('1183513057441082');
    expect(idDoVideo('https://www.facebook.com/watch/?v=1183513057441082')).toBe('1183513057441082');
    expect(idDoVideo('https://fb.me/a44mvc9lK')).toBeNull();
    expect(idDoVideo('https://exemplo.com/reel/1183513057441082')).toBeNull();
  });
});

describe('abrir o link', () => {
  it('o fb.me do Janio: um salto, sem seguir sozinho, até o reel', async () => {
    const { buscar, pedidos } = buscarFalso({
      'https://fb.me/a44mvc9lK': { status: 301, location: 'https://www.facebook.com/reel/1183513057441082/' },
    });
    expect(await abrirLinkDaMeta('https://fb.me/a44mvc9lK', buscar)).toBe(
      'https://www.facebook.com/reel/1183513057441082/',
    );
    expect(pedidos).toEqual([{ url: 'https://fb.me/a44mvc9lK', redirect: 'manual' }]);
  });

  it('link que já diz o vídeo não é aberto', async () => {
    const { buscar, pedidos } = buscarFalso({});
    expect(await abrirLinkDaMeta('https://www.facebook.com/reel/1183513057441082', buscar)).toBe(
      'https://www.facebook.com/reel/1183513057441082',
    );
    expect(pedidos).toHaveLength(0);
  });

  it('redirecionamento para fora do Facebook para ali, sem abrir o outro site', async () => {
    const { buscar, pedidos } = buscarFalso({
      'https://fb.me/fora': { status: 302, location: 'https://site-qualquer.com/pagina' },
    });
    expect(await abrirLinkDaMeta('https://fb.me/fora', buscar)).toBeNull();
    expect(pedidos.map((p) => p.url)).toEqual(['https://fb.me/fora']);
  });

  it('link de outro site nem é aberto', async () => {
    const { buscar, pedidos } = buscarFalso({});
    expect(await abrirLinkDaMeta('https://site-qualquer.com/fb.me', buscar)).toBeNull();
    expect(pedidos).toHaveLength(0);
  });

  it('no máximo três saltos', async () => {
    const { buscar, pedidos } = buscarFalso({
      'https://fb.me/a': { status: 301, location: 'https://fb.me/b' },
      'https://fb.me/b': { status: 301, location: 'https://fb.me/c' },
      'https://fb.me/c': { status: 301, location: 'https://fb.me/d' },
    });
    expect(await abrirLinkDaMeta('https://fb.me/a', buscar)).toBe('https://fb.me/d');
    expect(pedidos).toHaveLength(3);
  });

  it('sem redirecionamento: o próprio link', async () => {
    const { buscar } = buscarFalso({ 'https://www.facebook.com/share/x': { status: 200 } });
    expect(await abrirLinkDaMeta('https://www.facebook.com/share/x', buscar)).toBe('https://www.facebook.com/share/x');
  });
});

describe('ler os links da conversa', () => {
  const conversa = '11111111-1111-4111-8111-111111111111';
  const mensagem = '22222222-2222-4222-8222-222222222222';

  it('abre cada link pendente e grava o destino, também quando não abriu', async () => {
    const banco = bancoFalso({}, {
      rpcs: {
        ia_links_da_meta_pendentes: () => [
          { message_id: mensagem, link: 'https://fb.me/a44mvc9lK' },
          { message_id: '33333333-3333-4333-8333-333333333333', link: 'https://fb.me/quebrado' },
        ],
        ia_link_da_meta_registrar: () => ({ ok: true }),
      },
    });
    const n = await lerLinksDaMeta(banco.cliente, silencioso, conversa, async (link) => {
      if (link.endsWith('quebrado')) throw new Error('tempo esgotado');
      return 'https://www.facebook.com/reel/1183513057441082/';
    });
    expect(n).toBe(2);
    const gravados = banco.chamadasDeRpc.filter((c) => c.nome === 'ia_link_da_meta_registrar').map((c) => c.argumentos);
    expect(gravados).toEqual([
      {
        p_message_id: mensagem,
        p_link: 'https://fb.me/a44mvc9lK',
        p_destino: 'https://www.facebook.com/reel/1183513057441082/',
      },
      { p_message_id: '33333333-3333-4333-8333-333333333333', p_link: 'https://fb.me/quebrado', p_destino: null },
    ]);
  });

  it('banco antigo ou resposta estranha: nada, e não lança', async () => {
    const banco = bancoFalso({}, { rpcs: { ia_links_da_meta_pendentes: () => ({ estranho: true }) } });
    await expect(lerLinksDaMeta(banco.cliente, silencioso, conversa, async () => 'x')).resolves.toBe(0);
    expect(banco.chamadasDeRpc.some((c) => c.nome === 'ia_link_da_meta_registrar')).toBe(false);
  });
});
