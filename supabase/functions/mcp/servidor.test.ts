// =============================================================================
// Testes do MCP do CRM (`servidor.ts` e `ferramentas.ts`), com o banco de
// mentira. Rodam sem rede e sem banco:
//   docker run --rm -v "$PWD/supabase/functions":/w -w /w denoland/deno:alpine-2.1.4 \
//     deno test --allow-env --allow-read mcp/
//   (ou, sem Docker: npx -y deno@2.1.4 test --allow-env --allow-read mcp/)
//
// O que estes testes protegem:
//   1. que o banco receba só o SHA-256 da chave, e que sem chave nada chegue a ele;
//   2. que a conexão (`initialize`) confira a chave no banco e recuse a revogada;
//   3. que cada ferramenta vire a rota, a consulta e o corpo certos da API;
//   4. que um id com barra não troque a rota;
//   5. que a recusa do banco (escopo, envio recusado) chegue ao Claude como erro legível;
//   6. que as ferramentas de envio venham marcadas como irreversíveis e para fora;
//   7. que o log não leve a chave inteira, os argumentos nem a resposta.
//   8–11. o login (OAuth): ver a seção do fim.
// =============================================================================

import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import type { Pedido, RespostaDoBanco } from '../api/atender.ts';
import { resumoDaChave } from '../api/pedido.ts';
import { FERRAMENTAS, ORIGEM_PADRAO } from './ferramentas.ts';
import {
  criarServidorMcp,
  declaracoesDoJwt,
  resumoDaConexao,
  TETO_DA_RESPOSTA,
  type TokenConferido,
} from './servidor.ts';

const CHAVE = 'trd_imova_' + 'ab12'.repeat(12);
const URL_MCP = 'https://kkqadgxvmzulcamuakzk.supabase.co/functions/v1/mcp';

const QUEM = {
  status: 200,
  dados: {
    empresa: 'imova',
    versao: 'v1',
    chave: {
      id: 'k1',
      nome: 'Claude',
      prefixo: 'trd_imova_ab12ab',
      escopos: ['fichas:ler', 'mensagens:enviar'],
    },
    em_nome_de: { id: 'p1', nome: 'Rafael Abreu', papel: 'admin' },
  },
};

type Montado = {
  pedir: (corpo: unknown, init?: { chave?: string | null; metodo?: string }) => Promise<Response>;
  pedidos: Pedido[];
  logs: Record<string, unknown>[];
};

function montar(
  responder: (p: Pedido) => RespostaDoBanco | Error = () => ({ status: 200, dados: [] }),
): Montado {
  const pedidos: Pedido[] = [];
  const logs: Record<string, unknown>[] = [];
  const atender = criarServidorMcp({
    atender: (p) => {
      pedidos.push(p);
      const r = p.p_caminho === 'v1' && p.p_metodo === 'GET' ? QUEM : responder(p);
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    },
    registrar: (_nivel, dados) => logs.push(dados),
    novoId: () => 'req-1',
  });
  const pedir = (corpo: unknown, init: { chave?: string | null; metodo?: string } = {}) => {
    const headers = new Headers({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'Mcp-Protocol-Version': '2025-11-25',
    });
    if (init.chave !== null) headers.set('Authorization', `Bearer ${init.chave ?? CHAVE}`);
    const metodo = init.metodo ?? 'POST';
    return atender(
      new Request(URL_MCP, {
        method: metodo,
        headers,
        body:
          metodo === 'POST'
            ? typeof corpo === 'string'
              ? corpo
              : JSON.stringify(corpo)
            : undefined,
      }),
    );
  };
  return { pedir, pedidos, logs };
}

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'teste', version: '1' },
  },
};

const chamar = (nome: string, args: Record<string, unknown>, id = 7) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name: nome, arguments: args },
});

// deno-lint-ignore no-explicit-any
async function resultado(r: Response): Promise<any> {
  assertEquals(r.status, 200, await r.clone().text());
  const corpo = await r.json();
  return corpo.result;
}

function texto(res: { content: { type: string; text: string }[] }): string {
  return res.content.map((c) => c.text).join('\n');
}

// --- a porta --------------------------------------------------------------

Deno.test('sem chave: 401 e o banco não é chamado', async () => {
  const m = montar();
  const r = await m.pedir(INITIALIZE, { chave: null });
  assertEquals(r.status, 401);
  assertEquals((await r.json()).erro.codigo, 'chave_ausente');
  assertEquals(m.pedidos.length, 0);
});

Deno.test('chave sem forma: 401 antes do banco', async () => {
  const m = montar();
  const r = await m.pedir(INITIALIZE, { chave: 'sk-qualquer-coisa' });
  assertEquals(r.status, 401);
  assertEquals(m.pedidos.length, 0);
});

Deno.test('GET e DELETE: 405 (sem sessão e sem fluxo)', async () => {
  const m = montar();
  for (const metodo of ['GET', 'DELETE']) {
    const r = await m.pedir(null, { metodo });
    assertEquals(r.status, 405);
    assertEquals(r.headers.get('Allow'), 'POST');
  }
  assertEquals(m.pedidos.length, 0);
});

Deno.test('corpo que não é JSON: erro de parse do JSON-RPC', async () => {
  const m = montar();
  const r = await m.pedir('{nao é json');
  assertEquals(r.status, 400);
  assertEquals((await r.json()).error.code, -32700);
});

Deno.test('corpo acima de 256 KB: 413', async () => {
  const m = montar();
  const r = await m.pedir(
    chamar('escrever_nota', { ficha_id: 'f1', texto: 'x'.repeat(300 * 1024) }),
  );
  assertEquals(r.status, 413);
  assertEquals(m.pedidos.length, 0);
});

// --- a conexão --------------------------------------------------------------

Deno.test(
  'initialize: confere a chave no banco (pelo SHA-256) e diz empresa e pessoa',
  async () => {
    const m = montar();
    const res = await resultado(await m.pedir(INITIALIZE));
    assertEquals(res.serverInfo.name, 'triade');
    assertStringIncludes(res.instructions, 'Imova');
    assertStringIncludes(res.instructions, 'Rafael Abreu (admin)');
    assertStringIncludes(res.instructions, 'fichas:ler, mensagens:enviar');
    assertEquals(m.pedidos.length, 1);
    assertEquals(m.pedidos[0].p_caminho, 'v1');
    assertEquals(m.pedidos[0].p_resumo, await resumoDaChave(CHAVE));
    assertFalse(JSON.stringify(m.pedidos).includes(CHAVE));
  },
);

Deno.test('initialize com chave revogada: 401 com a frase do banco', async () => {
  const pedidos: Pedido[] = [];
  const atender = criarServidorMcp({
    atender: (p) => {
      pedidos.push(p);
      return Promise.resolve({
        status: 401,
        erro: { codigo: 'chave_revogada', mensagem: 'Esta chave foi revogada.' },
      });
    },
    registrar: () => {},
  });
  const r = await atender(
    new Request(URL_MCP, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CHAVE}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(INITIALIZE),
    }),
  );
  assertEquals(r.status, 401);
  assertEquals((await r.json()).erro.codigo, 'chave_revogada');
});

Deno.test('initialize com o banco fora do ar: 503', async () => {
  const atender = criarServidorMcp({
    atender: () => Promise.reject(new Error('caiu')),
    registrar: () => {},
  });
  const r = await atender(
    new Request(URL_MCP, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CHAVE}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(INITIALIZE),
    }),
  );
  assertEquals(r.status, 503);
});

Deno.test('tools/list: todas as ferramentas, sem ir ao banco, com as marcas certas', async () => {
  const m = montar();
  const res = await resultado(await m.pedir({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
  assertEquals(res.tools.length, FERRAMENTAS.length);
  assertEquals(m.pedidos.length, 0);
  // deno-lint-ignore no-explicit-any
  const porNome = Object.fromEntries(res.tools.map((t: any) => [t.name, t]));
  for (const nome of ['enviar_mensagem', 'enviar_modelo_na_conversa', 'enviar_modelo_para_ficha']) {
    assertEquals(porNome[nome].annotations.readOnlyHint, false, nome);
    assertEquals(porNome[nome].annotations.destructiveHint, true, nome);
    assertEquals(porNome[nome].annotations.openWorldHint, true, nome);
    assertStringIncludes(porNome[nome].description, 'confirmar');
  }
  for (const nome of [
    'buscar_fichas',
    'ler_mensagens',
    'rodar_consulta',
    'ler_tabela',
    'listar_modelos',
  ]) {
    assertEquals(porNome[nome].annotations.readOnlyHint, true, nome);
  }
  assertEquals(porNome.ver_ficha.inputSchema.required, ['ficha_id']);
});

// --- as ferramentas -----------------------------------------------------------

Deno.test('buscar_fichas: GET v1/fichas com a consulta', async () => {
  const m = montar(() => ({ status: 200, dados: [{ id: 'f1', nome: 'Maria' }], proximo: null }));
  const res = await resultado(
    await m.pedir(chamar('buscar_fichas', { telefone: '84 99999-8888', limite: 5 })),
  );
  assertFalse(res.isError ?? false);
  assertEquals(m.pedidos[0].p_metodo, 'GET');
  assertEquals(m.pedidos[0].p_caminho, 'v1/fichas');
  assertEquals(m.pedidos[0].p_consulta, { telefone: '84 99999-8888', limite: '5' });
  assertEquals(JSON.parse(texto(res)), { dados: [{ id: 'f1', nome: 'Maria' }], proximo: null });
});

Deno.test('id com barra não troca a rota: recusado antes do banco', async () => {
  const m = montar();
  const res = await resultado(
    await m.pedir(chamar('ver_conversa', { conversa_id: 'c1/mensagens' })),
  );
  assert(res.isError);
  assertEquals(m.pedidos.length, 0);
});

Deno.test('criar_lead: POST v1/leads, com a origem do Claude quando não vem outra', async () => {
  const m = montar(() => ({ status: 201, dados: { situacao: 'criada' } }));
  await resultado(await m.pedir(chamar('criar_lead', { nome: 'Maria', telefone: '84999998888' })));
  assertEquals(m.pedidos[0].p_metodo, 'POST');
  assertEquals(m.pedidos[0].p_caminho, 'v1/leads');
  assertEquals(m.pedidos[0].p_corpo, {
    nome: 'Maria',
    telefone: '84999998888',
    origem: ORIGEM_PADRAO,
  });
  assertEquals(m.pedidos[0].p_idempotencia, null);
});

Deno.test(
  'atualizar_ficha: PATCH só com o que veio, e null fica (tira o responsável)',
  async () => {
    const m = montar();
    await resultado(
      await m.pedir(
        chamar('atualizar_ficha', { ficha_id: 'f1', bairro: 'Tirol', responsavel: null }),
      ),
    );
    assertEquals(m.pedidos[0].p_metodo, 'PATCH');
    assertEquals(m.pedidos[0].p_caminho, 'v1/fichas/f1');
    assertEquals(m.pedidos[0].p_corpo, { bairro: 'Tirol', responsavel: null });
  },
);

Deno.test('mover_negocio: POST …/mover com etapa, campos e próxima ação', async () => {
  const m = montar();
  const args = {
    negocio_id: '69be',
    etapa: 'reuniao_marcada',
    campos: { meeting_at: '2026-12-20T10:00:00-03:00' },
    proxima_acao: { texto: 'Confirmar', em: '2026-12-19T17:00:00-03:00', tipo: 'call' },
  };
  await resultado(await m.pedir(chamar('mover_negocio', args)));
  assertEquals(m.pedidos[0].p_caminho, 'v1/negocios/69be/mover');
  const { negocio_id: _id, ...corpo } = args;
  assertEquals(m.pedidos[0].p_corpo, corpo);
});

Deno.test('enviar_mensagem: POST na conversa; 202 avisa que está na fila', async () => {
  const m = montar(() => ({ status: 202, dados: { id: 'm1', situacao: 'na_fila' } }));
  const res = await resultado(
    await m.pedir(chamar('enviar_mensagem', { conversa_id: 'c1', texto: 'Oi, Maria!' })),
  );
  assertEquals(m.pedidos[0].p_metodo, 'POST');
  assertEquals(m.pedidos[0].p_caminho, 'v1/conversas/c1/mensagens');
  assertEquals(m.pedidos[0].p_corpo, { texto: 'Oi, Maria!' });
  assertFalse(res.isError ?? false);
  assertStringIncludes(texto(res), 'Na fila de envio');
});

Deno.test('envio recusado pelo banco: erro legível com o motivo', async () => {
  const m = montar(() => ({
    status: 422,
    erro: {
      codigo: 'envio_recusado',
      mensagem: 'A janela de 24 h fechou.',
      motivo: 'sem_janela_e_sem_template',
    },
  }));
  const res = await resultado(
    await m.pedir(chamar('enviar_mensagem', { conversa_id: 'c1', texto: 'Oi' })),
  );
  assert(res.isError);
  assertStringIncludes(texto(res), 'Erro 422 (envio_recusado): A janela de 24 h fechou.');
  assertStringIncludes(texto(res), 'sem_janela_e_sem_template');
});

Deno.test('chave sem o escopo: o 403 do banco chega como erro', async () => {
  const m = montar(() => ({
    status: 403,
    erro: { codigo: 'sem_escopo', mensagem: 'Falta o escopo.', escopo: 'funil:escrever' },
  }));
  const res = await resultado(
    await m.pedir(chamar('mover_negocio', { negocio_id: 'n1', etapa: 'x' })),
  );
  assert(res.isError);
  assertStringIncludes(texto(res), 'sem_escopo');
});

Deno.test('banco fora do ar numa ferramenta: erro que diz que nada foi gravado', async () => {
  const m = montar(() => new Error('timeout'));
  const res = await resultado(
    await m.pedir(chamar('escrever_nota', { ficha_id: 'f1', texto: 'oi' })),
  );
  assert(res.isError);
  assertStringIncludes(texto(res), 'nada foi gravado');
});

Deno.test('enviar_modelo_para_ficha: POST v1/fichas/{id}/modelo', async () => {
  const m = montar(() => ({ status: 202, dados: { conversa_id: 'c9' } }));
  await resultado(
    await m.pedir(
      chamar('enviar_modelo_para_ficha', {
        ficha_id: 'f1',
        modelo: 'GEN-FUP',
        parametros: { nome: 'Maria' },
      }),
    ),
  );
  assertEquals(m.pedidos[0].p_caminho, 'v1/fichas/f1/modelo');
  assertEquals(m.pedidos[0].p_corpo, { modelo: 'GEN-FUP', parametros: { nome: 'Maria' } });
});

Deno.test('rodar_consulta: parâmetros viram a consulta da API (sim/nao, nulo, lista)', async () => {
  const m = montar();
  await resultado(
    await m.pedir(
      chamar('rodar_consulta', {
        nome: 'relatorio_imova_painel_visao',
        parametros: {
          de: '2026-12-01',
          so_ativos: true,
          dono: null,
          codigos: ['a', 'b'],
          dias: 30,
        },
        limite: 50,
      }),
    ),
  );
  assertEquals(m.pedidos[0].p_caminho, 'v1/consultas/relatorio_imova_painel_visao');
  assertEquals(m.pedidos[0].p_consulta, {
    de: '2026-12-01',
    so_ativos: 'sim',
    dono: 'nulo',
    codigos: 'a,b',
    dias: '30',
    limite: '50',
  });
});

Deno.test('rodar_consulta: nome fora da forma é recusado antes do banco', async () => {
  const m = montar();
  const res = await resultado(
    await m.pedir(chamar('rodar_consulta', { nome: 'x/../tabelas/users' })),
  );
  assert(res.isError);
  assertEquals(m.pedidos.length, 0);
});

Deno.test('ler_tabela: filtros com sufixo, colunas e ordem', async () => {
  const m = montar();
  await resultado(
    await m.pedir(
      chamar('ler_tabela', {
        nome: 'anuncios',
        filtros: {
          situacao: 'no_ar',
          'bairro.em': ['Tirol', 'Lagoa Nova'],
          'preco_venda.nulo': false,
        },
        colunas: ['codigo', 'titulo'],
        ordem: '-criado_em',
        limite: 10,
      }),
    ),
  );
  assertEquals(m.pedidos[0].p_caminho, 'v1/tabelas/anuncios');
  assertEquals(m.pedidos[0].p_consulta, {
    situacao: 'no_ar',
    'bairro.em': 'Tirol,Lagoa Nova',
    'preco_venda.nulo': 'nao',
    colunas: 'codigo,titulo',
    ordem: '-criado_em',
    limite: '10',
  });
});

Deno.test('mais de 30 filtros: recusado com frase, sem cortar calado', async () => {
  const m = montar();
  const filtros = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`c${i}`, 'x']));
  const res = await resultado(await m.pedir(chamar('ler_tabela', { nome: 'anuncios', filtros })));
  assert(res.isError);
  assertStringIncludes(texto(res), 'no máximo 30');
  assertEquals(m.pedidos.length, 0);
});

Deno.test('resposta enorme: cortada e avisada', async () => {
  const m = montar(() => ({ status: 200, dados: 'x'.repeat(TETO_DA_RESPOSTA * 2) }));
  const res = await resultado(await m.pedir(chamar('ler_tabela', { nome: 'anuncios' })));
  const t = texto(res);
  assert(t.length < TETO_DA_RESPOSTA + 500);
  assertStringIncludes(t, 'RESPOSTA CORTADA');
});

Deno.test('o banco não devolve status e registros ao Claude', async () => {
  const m = montar(() => ({ status: 200, dados: { ok: 1 }, registros: 3 }));
  const res = await resultado(await m.pedir(chamar('ver_funis', {})));
  assertEquals(JSON.parse(texto(res)), { dados: { ok: 1 } });
});

Deno.test('o log não leva a chave inteira, os argumentos nem a resposta', async () => {
  const m = montar(() => ({
    status: 200,
    dados: [{ nome: 'Maria Souza', telefone: '+5584999998888' }],
  }));
  await m.pedir(INITIALIZE);
  await m.pedir(chamar('buscar_fichas', { telefone: '84999998888', busca: 'Maria' }));
  const log = JSON.stringify(m.logs);
  assertFalse(log.includes(CHAVE));
  assertFalse(log.includes('84999998888'));
  assertFalse(log.includes('Maria'));
  assert(log.includes('trd_imova_ab12ab'));
  assert(log.includes('buscar_fichas'));
});

Deno.test(
  'o catálogo: nomes únicos e em minúsculas, toda ferramenta com escopo e descrição',
  () => {
    const nomes = FERRAMENTAS.map((f) => f.nome);
    assertEquals(new Set(nomes).size, nomes.length);
    for (const f of FERRAMENTAS) {
      assert(/^[a-z_]{3,40}$/.test(f.nome), f.nome);
      assert(f.descricao.length > 20, f.nome);
      assert(f.escopo.length > 0, f.nome);
    }
  },
);

// --- entrar pelo login (OAuth, 16/12/2026) -----------------------------------
//   8. que sem nada no Authorization o 401 aponte o login (RFC 9728);
//   9. que o endereço do login diga o recurso e o servidor de autorização certos;
//  10. que o token conferido vire o resumo da conexão (o mesmo do banco) e o
//      token em si nunca chegue ao banco nem ao log;
//  11. que token recusado, sem aplicativo ou conexão desligada levem ao login de novo.

const PUBLICO = 'https://kkqadgxvmzulcamuakzk.supabase.co';
const USUARIO = '6f1c1b2e-0000-4000-8000-00000000000a';
const CLIENTE = '9b0d7c3a-0000-4000-8000-00000000000b';

function jwtDeMentira(declaracoes: Record<string, unknown>): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64(declaracoes)}.assinatura-de-mentira`;
}
const TOKEN = jwtDeMentira({ sub: USUARIO, client_id: CLIENTE, role: 'authenticated' });

function montarComLogin(
  conferir: (t: string) => TokenConferido | Error,
  responder: (p: Pedido) => RespostaDoBanco = (p) =>
    p.p_caminho === 'v1' ? QUEM : { status: 200, dados: [] },
) {
  const pedidos: Pedido[] = [];
  const conferidos: string[] = [];
  const logs: Record<string, unknown>[] = [];
  const atender = criarServidorMcp({
    atender: (p) => {
      pedidos.push(p);
      return Promise.resolve(responder(p));
    },
    registrar: (_n, d) => logs.push(d),
    enderecoPublico: PUBLICO,
    conferirToken: (t) => {
      conferidos.push(t);
      const r = conferir(t);
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    },
  });
  const pedir = (corpo: unknown, autorizacao: string | null, url = URL_MCP, metodo = 'POST') => {
    const headers = new Headers({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    });
    if (autorizacao) headers.set('Authorization', autorizacao);
    return atender(
      new Request(url, {
        method: metodo,
        headers,
        body: metodo === 'POST' ? JSON.stringify(corpo) : undefined,
      }),
    );
  };
  return { pedir, pedidos, conferidos, logs };
}

const OK: TokenConferido = { ok: true, usuario: USUARIO, cliente: CLIENTE };

Deno.test('login: sem nada no Authorization, o 401 aponta onde fica o login', async () => {
  const m = montarComLogin(() => OK);
  const r = await m.pedir(INITIALIZE, null);
  assertEquals(r.status, 401);
  assertEquals(
    r.headers.get('WWW-Authenticate'),
    `Bearer resource_metadata="${PUBLICO}/functions/v1/mcp/.well-known/oauth-protected-resource"`,
  );
  assertEquals((await r.json()).erro.codigo, 'chave_ausente');
  assertEquals(m.pedidos.length + m.conferidos.length, 0);
});

Deno.test('login: o endereço do login diz o recurso e o servidor de autorização', async () => {
  const m = montarComLogin(() => OK);
  // Pelo gateway chega `/mcp/...`; pela URL pública, `/functions/v1/mcp/...`.
  for (const url of [
    `${PUBLICO}/functions/v1/mcp/.well-known/oauth-protected-resource`,
    'http://kong:8000/mcp/.well-known/oauth-protected-resource',
  ]) {
    const r = await m.pedir(null, null, url, 'GET');
    assertEquals(r.status, 200);
    assertEquals(r.headers.get('Access-Control-Allow-Origin'), '*');
    const d = await r.json();
    assertEquals(d.resource, `${PUBLICO}/functions/v1/mcp`);
    assertEquals(d.authorization_servers, [`${PUBLICO}/auth/v1`]);
  }
  assertEquals(m.pedidos.length, 0);
});

Deno.test('login: sem endereço público, nada de login (só a chave, como antes)', async () => {
  const atender = criarServidorMcp({ atender: () => Promise.resolve(QUEM), registrar: () => {} });
  const r = await atender(
    new Request(`${URL_MCP}/.well-known/oauth-protected-resource`, { method: 'GET' }),
  );
  assertEquals(r.status, 405);
  const s = await atender(
    new Request(URL_MCP, { method: 'POST', body: JSON.stringify(INITIALIZE) }),
  );
  assertEquals(s.status, 401);
  assertEquals(s.headers.get('WWW-Authenticate'), null);
});

Deno.test('login: token conferido vira o resumo da conexão, igual ao do banco', async () => {
  const m = montarComLogin(() => OK);
  const res = await resultado(await m.pedir(INITIALIZE, `Bearer ${TOKEN}`));
  assertStringIncludes(res.instructions, 'Rafael Abreu (admin)');
  assertEquals(m.conferidos, [TOKEN]);
  assertEquals(m.pedidos[0].p_resumo, await resumoDaConexao(USUARIO, CLIENTE));
  // O mesmo exemplo do pgTAP (supabase/tests/265_o_claude_entra_pelo_login.sql).
  assertEquals(
    await resumoDaConexao('00000000-0000-4000-8000-000000000001', 'cliente-de-teste'),
    await resumoDaChave('oauth:00000000-0000-4000-8000-000000000001:cliente-de-teste'),
  );
  assertFalse(JSON.stringify(m.pedidos).includes(TOKEN));
  assertFalse(JSON.stringify(m.logs).includes(TOKEN));
  assert(m.logs.some((l) => l.chave === 'login'));
});

Deno.test('login: a chave trd_ continua entrando, sem passar pelo login', async () => {
  const m = montarComLogin(() => OK);
  await resultado(await m.pedir(INITIALIZE, `Bearer ${CHAVE}`));
  assertEquals(m.conferidos.length, 0);
  assertEquals(m.pedidos[0].p_resumo, await resumoDaChave(CHAVE));
});

Deno.test('login: token recusado ou sem aplicativo pede o login de novo', async () => {
  for (const motivo of ['invalido', 'sem_cliente'] as const) {
    const m = montarComLogin(() => ({ ok: false, motivo }));
    const r = await m.pedir(INITIALIZE, `Bearer ${TOKEN}`);
    assertEquals(r.status, 401);
    assertStringIncludes(r.headers.get('WWW-Authenticate') ?? '', 'error="invalid_token"');
    assertStringIncludes(r.headers.get('WWW-Authenticate') ?? '', 'resource_metadata=');
    assertEquals(m.pedidos.length, 0);
  }
});

Deno.test('login: o Auth fora do ar dá 503, não "entre de novo"', async () => {
  for (const conferir of [
    () => ({ ok: false, motivo: 'indisponivel' }) as TokenConferido,
    () => new Error('rede'),
  ]) {
    const m = montarComLogin(conferir);
    const r = await m.pedir(INITIALIZE, `Bearer ${TOKEN}`);
    assertEquals(r.status, 503);
    assertEquals(r.headers.get('WWW-Authenticate'), null);
  }
});

Deno.test(
  'login: conexão desligada em Integrações leva ao login (a tela pergunta de novo)',
  async () => {
    for (const codigo of ['chave_revogada', 'chave_invalida']) {
      const m = montarComLogin(
        () => OK,
        () => ({ status: 401, erro: { codigo, mensagem: 'x' } }),
      );
      const r = await m.pedir(INITIALIZE, `Bearer ${TOKEN}`);
      assertEquals(r.status, 401);
      assertStringIncludes(r.headers.get('WWW-Authenticate') ?? '', 'error="invalid_token"');
      assertEquals((await r.json()).erro.codigo, 'conexao_desligada');
    }
  },
);

Deno.test(
  'login: dono que perdeu o acesso recebe a frase do banco (403), sem laço de login',
  async () => {
    const m = montarComLogin(
      () => OK,
      () => ({ status: 403, erro: { codigo: 'dono_sem_acesso', mensagem: 'Só admin e gestor.' } }),
    );
    const r = await m.pedir(INITIALIZE, `Bearer ${TOKEN}`);
    assertEquals(r.status, 403);
    assertEquals(r.headers.get('WWW-Authenticate'), null);
  },
);

Deno.test('declaracoesDoJwt: lê o meio do token e não quebra com lixo', () => {
  assertEquals(declaracoesDoJwt(TOKEN)?.client_id, CLIENTE);
  assertEquals(declaracoesDoJwt('a.b.c'), null);
  assertEquals(declaracoesDoJwt('sem-pontos'), null);
});
