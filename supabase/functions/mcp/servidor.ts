// =============================================================================
// TRIADE — o MCP do CRM: a porta (16/12/2026)
//
// Um servidor MCP (Streamable HTTP, sem sessão, resposta JSON) por cima da API
// do CRM. O Claude (claude.ai, app, Claude Code) conecta com a MESMA chave da
// API (`Authorization: Bearer trd_<empresa>_…`, criada em Ajustes →
// Integrações), e cada ferramenta vira uma chamada a `public.api_atender`:
// mesma chave, mesmos escopos, mesmo limite por minuto, mesmo "em nome de",
// mesmas travas de envio do WhatsApp. Nada do caminho de envio mudou.
//
// A ordem é a da API (`functions/api/atender.ts`): método → chave (forma) →
// corpo cru com teto → JSON → MCP. O banco recebe só o SHA-256 da chave.
//
// Sem sessão: cada POST monta um servidor novo e responde em JSON (sem fluxo
// SSE). GET e DELETE, que só existem para sessão e fluxo, recebem 405.
//
// No `initialize` (uma vez por conexão) a porta pergunta ao banco quem é a
// chave (`GET /v1`): chave revogada ou sem dono recusa ali mesmo, com a frase
// do banco, e a resposta diz ao Claude em que empresa está e em nome de quem.
//
// O que vai para o log: id da requisição, método MCP, nome da ferramenta, o
// começo da chave, o status e o tempo. Nunca os argumentos, o corpo nem a
// resposta (têm nome, telefone e conversa de cliente).
//
// ENTRAR PELO LOGIN (OAuth, 16/12/2026). Além da chave, a porta aceita o token
// que o servidor OAuth 2.1 do Supabase Auth dá ao Claude depois que a pessoa
// entra no Tríade e permite, na tela `/oauth/consent` do site. Sem nada no
// `Authorization`, a resposta 401 diz ao Claude onde fica o login
// (`WWW-Authenticate: Bearer resource_metadata=…`, RFC 9728), e o endereço
// `…/mcp/.well-known/oauth-protected-resource` aponta o servidor de
// autorização (`<projeto>/auth/v1`). O Supabase confere o token
// (`conferirToken`); o `client_id` dele diz qual aplicativo é, e a porta
// calcula o resumo da conexão (`resumoDaConexao`, o mesmo de
// `app.mcp_resumo_da_conexao`), que a tela gravou em `app.api_chaves`. Daí em
// diante é a API de sempre: escopos, limite, "em nome de" e o Revogar.
// =============================================================================

import { McpServer } from 'npm:@modelcontextprotocol/sdk@1.32.2/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from 'npm:@modelcontextprotocol/sdk@1.32.2/server/webStandardStreamableHttp.js';
import type { CallToolResult } from 'npm:@modelcontextprotocol/sdk@1.32.2/types.js';
import { lerChave, lerCorpoCru, resumoDaChave } from '../api/pedido.ts';
import type { Pedido, RespostaDoBanco } from '../api/atender.ts';
import { type Chamada, ErroDeEntrada, FERRAMENTAS } from './ferramentas.ts';

export const VERSAO = '1.0.0';

/** Corpo de um pedido MCP: uma chamada de ferramenta tem menos de 10 KB. */
export const TAMANHO_MAXIMO = 256 * 1024;

/**
 * Teto do texto que volta ao Claude. Uma tabela inteira passa disso fácil; o
 * corte vem avisado, com o que fazer.
 */
export const TETO_DA_RESPOSTA = 100_000;

/** O que o Supabase disse do token do login. */
export type TokenConferido =
  | { ok: true; usuario: string; cliente: string }
  | { ok: false; motivo: 'invalido' | 'sem_cliente' | 'indisponivel' };

export type Dependencias = {
  atender: (pedido: Pedido) => Promise<RespostaDoBanco>;
  registrar: (nivel: 'info' | 'aviso' | 'erro', dados: Record<string, unknown>) => void;
  /**
   * Endereço público do projeto (`https://<ref>.supabase.co`). Com ele a porta
   * aceita o login (OAuth); sem ele, só a chave.
   */
  enderecoPublico?: string;
  /** Confere o token do login com o Supabase Auth. */
  conferirToken?: (token: string) => Promise<TokenConferido>;
  novoId?: () => string;
  agora?: () => number;
};

/** Um JWT: três pedaços em base64url. A chave `trd_…` nunca tem essa forma. */
const FORMA_DE_JWT = /^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/;

/** O mesmo de `app.mcp_resumo_da_conexao`: SHA-256 de `oauth:<usuário>:<cliente>`. */
export function resumoDaConexao(usuario: string, cliente: string): Promise<string> {
  return resumoDaChave(`oauth:${usuario}:${cliente}`);
}

/** Lê as declarações de um JWT JÁ conferido pelo Supabase (não confere assinatura). */
export function declaracoesDoJwt(token: string): Record<string, unknown> | null {
  try {
    const meio = token.split('.')[1] ?? '';
    const base64 = meio.replace(/-/g, '+').replace(/_/g, '/');
    const cheio = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(cheio), (c) => c.charCodeAt(0));
    const d = JSON.parse(new TextDecoder().decode(bytes));
    return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
  } catch {
    return null;
  }
}

/** Onde mora o MCP e onde fica o login, a partir do endereço público do projeto. */
export function enderecosDoLogin(enderecoPublico: string): {
  recurso: string;
  metadados: string;
  autorizacao: string;
} {
  const base = enderecoPublico.replace(/\/+$/, '');
  return {
    recurso: `${base}/functions/v1/mcp`,
    metadados: `${base}/functions/v1/mcp/.well-known/oauth-protected-resource`,
    autorizacao: `${base}/auth/v1`,
  };
}

/** O Bearer do pedido, se houver (sem conferir a forma). */
function bearerDoPedido(cabecalhos: Headers): string {
  const m = /^Bearer\s+(\S+)\s*$/i.exec((cabecalhos.get('authorization') ?? '').slice(0, 4096));
  return m ? m[1] : '';
}

const CABECALHOS_FIXOS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function recusaHttp(
  status: number,
  codigo: string,
  mensagem: string,
  requisicao: string,
  extras = {},
): Response {
  // Fora do MCP (antes de saber se é JSON-RPC): o mesmo formato de erro da API.
  return new Response(JSON.stringify({ erro: { codigo, mensagem } }), {
    status,
    headers: { ...CABECALHOS_FIXOS, 'X-Requisicao': requisicao, ...extras },
  });
}

function erroJsonRpc(
  status: number,
  codigo: number,
  mensagem: string,
  requisicao: string,
  id: unknown = null,
): Response {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', error: { code: codigo, message: mensagem }, id }),
    {
      status,
      headers: { ...CABECALHOS_FIXOS, 'X-Requisicao': requisicao },
    },
  );
}

/** O id do pedido JSON-RPC, para a recusa do `initialize` responder ao pedido certo. */
function idDoInitialize(corpo: unknown): { e: boolean; id: unknown } {
  const lista = Array.isArray(corpo) ? corpo : [corpo];
  for (const m of lista) {
    if (m && typeof m === 'object' && (m as { method?: unknown }).method === 'initialize') {
      return { e: true, id: (m as { id?: unknown }).id ?? null };
    }
  }
  return { e: false, id: null };
}

/** Os métodos JSON-RPC do pedido, para o log (nunca os parâmetros). */
function metodosDoPedido(corpo: unknown): string {
  const lista = Array.isArray(corpo) ? corpo : [corpo];
  return lista
    .map((m) =>
      m && typeof m === 'object' ? String((m as { method?: unknown }).method ?? 'resposta') : '?',
    )
    .join(',')
    .slice(0, 100);
}

/** A resposta do banco vira o resultado da ferramenta: JSON compacto, erro marcado. */
export function resultadoDaFerramenta(r: RespostaDoBanco): CallToolResult {
  const { status, registros: _registros, ...corpo } = r;
  if (status >= 400) {
    const erro = r.erro ?? { codigo: 'erro', mensagem: 'O CRM recusou o pedido.' };
    const { codigo, mensagem, ...detalhes } = erro;
    const extra = Object.keys(detalhes).length > 0 ? `\nDetalhes: ${JSON.stringify(detalhes)}` : '';
    return {
      isError: true,
      content: [{ type: 'text', text: `Erro ${status} (${codigo}): ${mensagem}${extra}` }],
    };
  }
  let texto = JSON.stringify(corpo);
  if (texto.length > TETO_DA_RESPOSTA) {
    texto =
      texto.slice(0, TETO_DA_RESPOSTA) +
      `\n[RESPOSTA CORTADA em ${TETO_DA_RESPOSTA} de ${texto.length} caracteres. Peça menos: um limite menor, ` +
      'menos colunas, filtros ou a próxima página.]';
  }
  if (status === 202) texto = `Na fila de envio do WhatsApp (sai em segundos). ${texto}`;
  return { content: [{ type: 'text', text: texto }] };
}

/** As instruções que o Claude lê ao conectar. */
export function instrucoes(quem: unknown): string {
  const d = (quem ?? {}) as {
    empresa?: string;
    chave?: { escopos?: string[]; prefixo?: string };
    em_nome_de?: { nome?: string; papel?: string };
  };
  const empresa =
    d.empresa === 'imova'
      ? 'Imova (imobiliária)'
      : d.empresa === 'komune'
        ? 'KOMUNE (eventos)'
        : 'Tríade';
  const pessoa = d.em_nome_de?.nome
    ? `${d.em_nome_de.nome} (${d.em_nome_de.papel ?? 'equipe'})`
    : 'a pessoa dona da chave';
  const escopos = d.chave?.escopos?.length ? d.chave.escopos.join(', ') : 'os escopos da chave';
  // A conexão pelo login é uma linha de app.api_chaves com o prefixo 'login'.
  const quemPode = d.chave?.prefixo === 'login' ? 'Esta conexão' : 'Esta chave';
  return [
    `Você está no CRM Tríade da ${empresa}. Tudo o que fizer aqui fica registrado em nome de ${pessoa}.`,
    `${quemPode} pode: ${escopos}. Ferramenta fora disso responde "sem_escopo".`,
    'Ache as coisas pelo id: busque a ficha (buscar_fichas), depois o negócio ou a conversa. Antes de mover um ' +
      'negócio, leia os slugs em ver_funis. Relatórios e telas: listar_consultas e rodar_consulta.',
    'Mensagens de WhatsApp (enviar_mensagem, enviar_modelo_*) chegam a clientes de verdade e não se desfazem: ' +
      'mostre o texto e peça confirmação antes de cada envio. Nunca mande CPF, dado bancário ou Pix.',
    'Responda em português do Brasil.',
  ].join('\n');
}

export function criarServidorMcp(deps: Dependencias): (req: Request) => Promise<Response> {
  const novoId = deps.novoId ?? (() => crypto.randomUUID());
  const agora = deps.agora ?? (() => Date.now());

  return async (req: Request): Promise<Response> => {
    const requisicao = novoId();
    const inicio = agora();
    const metodo = req.method.toUpperCase();
    let prefixo: string | null = null;
    let rpc = '';

    const fim = (resposta: Response): Response => {
      deps.registrar(resposta.status >= 500 ? 'erro' : 'info', {
        funcao: 'mcp',
        requisicao,
        metodo,
        rpc,
        chave: prefixo,
        status: resposta.status,
        ms: agora() - inicio,
      });
      return resposta;
    };

    const login = deps.enderecoPublico ? enderecosDoLogin(deps.enderecoPublico) : null;
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '');

    // Onde fica o login (RFC 9728). Público: não tem nada além dos endereços.
    if (login && caminho.endsWith('/.well-known/oauth-protected-resource')) {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': '*',
      };
      if (metodo === 'OPTIONS') return fim(new Response(null, { status: 204, headers: cors }));
      if (metodo !== 'GET' && metodo !== 'HEAD') {
        return fim(
          recusaHttp(405, 'metodo_nao_permitido', 'Leia por GET.', requisicao, { Allow: 'GET' }),
        );
      }
      return fim(
        new Response(
          JSON.stringify({
            resource: login.recurso,
            authorization_servers: [login.autorizacao],
            bearer_methods_supported: ['header'],
            resource_name: 'Tríade CRM',
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=300',
              'X-Content-Type-Options': 'nosniff',
              'X-Requisicao': requisicao,
              ...cors,
            },
          },
        ),
      );
    }

    /** O 401 que leva o Claude ao login do Tríade. */
    const pedirLogin = (codigo: string, mensagem: string, tokenRuim: boolean): Response => {
      const extras: Record<string, string> = {};
      if (login) {
        extras['WWW-Authenticate'] =
          `Bearer resource_metadata="${login.metadados}"` +
          (tokenRuim ? `, error="invalid_token", error_description="${codigo}"` : '');
      }
      return recusaHttp(401, codigo, mensagem, requisicao, extras);
    };

    if (metodo !== 'POST') {
      return fim(
        recusaHttp(
          405,
          'metodo_nao_permitido',
          'Este servidor MCP não abre sessão nem fluxo: mande os pedidos por POST.',
          requisicao,
          { Allow: 'POST' },
        ),
      );
    }

    // Quem é: a chave da API (`trd_…`) ou o token do login (um JWT do Supabase).
    let resumo: string;
    let peloLogin = false;
    const bearer = bearerDoPedido(req.headers);
    if (login && deps.conferirToken && FORMA_DE_JWT.test(bearer)) {
      peloLogin = true;
      prefixo = 'login';
      let conferido: TokenConferido;
      try {
        conferido = await deps.conferirToken(bearer);
      } catch {
        conferido = { ok: false, motivo: 'indisponivel' };
      }
      if (!conferido.ok) {
        if (conferido.motivo === 'indisponivel') {
          return fim(
            recusaHttp(
              503,
              'login_indisponivel',
              'O login do CRM não respondeu agora. Tente de novo em instantes.',
              requisicao,
            ),
          );
        }
        return fim(
          pedirLogin(
            'token_invalido',
            conferido.motivo === 'sem_cliente'
              ? 'Este token não é de um aplicativo conectado ao CRM. Conecte o Claude pelo endereço do MCP.'
              : 'O login venceu ou foi desfeito. Entre de novo no Tríade pelo Claude.',
            true,
          ),
        );
      }
      resumo = await resumoDaConexao(conferido.usuario, conferido.cliente);
    } else {
      const lida = lerChave(req.headers);
      if (!lida.ok) {
        // Sem nada: o Claude vai ao login. Com uma chave torta: a frase da API.
        if (lida.codigo === 'chave_ausente') {
          return fim(
            pedirLogin(
              lida.codigo,
              login
                ? 'Entre no Tríade pelo Claude (o botão Conectar) ou mande a chave da API no cabeçalho Authorization: Bearer <chave>.'
                : lida.mensagem,
              false,
            ),
          );
        }
        return fim(recusaHttp(lida.status, lida.codigo, lida.mensagem, requisicao));
      }
      prefixo = lida.prefixo;
      resumo = await resumoDaChave(lida.chave);
    }

    const texto = await lerCorpoCru(req, TAMANHO_MAXIMO);
    if (texto === null)
      return fim(erroJsonRpc(413, -32600, 'O pedido passa de 256 KB.', requisicao));
    let corpo: unknown;
    try {
      corpo = JSON.parse(texto);
    } catch {
      return fim(erroJsonRpc(400, -32700, 'O corpo não é JSON válido.', requisicao));
    }
    rpc = metodosDoPedido(corpo);

    const atender = async (c: Chamada): Promise<RespostaDoBanco> =>
      await deps.atender({
        p_resumo: resumo,
        p_metodo: c.metodo,
        p_caminho: c.caminho,
        p_consulta: c.consulta,
        p_corpo: c.corpo,
        // Sem idempotência: o id JSON-RPC se repete entre conversas e não serve
        // de chave. O lead tem `id_externo`; o resto o Claude não repete sozinho.
        p_idempotencia: null,
      });

    // A conexão começa: confere a chave no banco e conta ao Claude onde ele está.
    let quem: unknown = null;
    const inicial = idDoInitialize(corpo);
    if (inicial.e) {
      let r: RespostaDoBanco;
      try {
        r = await atender({ metodo: 'GET', caminho: 'v1', consulta: {}, corpo: null });
      } catch (e) {
        deps.registrar('erro', {
          funcao: 'mcp',
          requisicao,
          falha: e instanceof Error ? e.message.slice(0, 300) : 'falha',
        });
        return fim(
          erroJsonRpc(
            503,
            -32000,
            'O CRM não respondeu agora. Tente de novo em instantes.',
            requisicao,
            inicial.id,
          ),
        );
      }
      if (r.status >= 400) {
        const codigo = r.erro?.codigo ?? 'chave_recusada';
        // Pelo login, a conexão desligada em Integrações (ou que nunca passou
        // pela tela) leva o Claude ao login de novo: a tela pergunta outra vez.
        if (peloLogin && (codigo === 'chave_revogada' || codigo === 'chave_invalida')) {
          return fim(
            pedirLogin(
              'conexao_desligada',
              'Esta conexão do Claude foi desligada no CRM. Conecte de novo: o Tríade vai pedir para você permitir outra vez.',
              true,
            ),
          );
        }
        const mensagem = r.erro?.mensagem ?? 'A chave não foi aceita.';
        const status =
          r.status === 429 ? 429 : r.status >= 500 ? 503 : r.status === 403 ? 403 : 401;
        return fim(recusaHttp(status, codigo, mensagem, requisicao));
      }
      quem = r.dados;
    }

    const servidor = new McpServer(
      { name: 'triade', title: 'Tríade CRM', version: VERSAO },
      { instructions: instrucoes(quem), capabilities: { tools: {} } },
    );

    for (const f of FERRAMENTAS) {
      servidor.registerTool(
        f.nome,
        {
          title: f.titulo,
          description: `${f.descricao} (Permissão da chave: ${f.escopo}.)`,
          inputSchema: f.entrada,
          annotations: { title: f.titulo, ...f.anotacoes },
        },
        // deno-lint-ignore no-explicit-any
        async (args: any): Promise<CallToolResult> => {
          const comeco = agora();
          let status = 0;
          try {
            const r = await atender(f.montar(args ?? {}));
            status = typeof r?.status === 'number' ? r.status : 500;
            if (status < 200 || status > 599) {
              status = 500;
              return {
                isError: true,
                content: [{ type: 'text', text: 'Erro inesperado no CRM.' }],
              };
            }
            return resultadoDaFerramenta(r);
          } catch (e) {
            if (e instanceof ErroDeEntrada) {
              status = 400;
              return { isError: true, content: [{ type: 'text', text: e.message }] };
            }
            status = 503;
            deps.registrar('erro', {
              funcao: 'mcp',
              requisicao,
              ferramenta: f.nome,
              falha: e instanceof Error ? e.message.slice(0, 300) : 'falha',
            });
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: 'O CRM não respondeu agora. Tente de novo em instantes; nada foi gravado.',
                },
              ],
            };
          } finally {
            deps.registrar(status >= 500 ? 'erro' : 'info', {
              funcao: 'mcp',
              requisicao,
              ferramenta: f.nome,
              chave: prefixo,
              status,
              ms: agora() - comeco,
            });
          }
        },
      );
    }

    const transporte = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await servidor.connect(transporte);
      const resposta = await transporte.handleRequest(req, { parsedBody: corpo });
      const cabecalhos = new Headers(resposta.headers);
      cabecalhos.set('X-Requisicao', requisicao);
      cabecalhos.set('Cache-Control', 'no-store');
      const final = new Response(resposta.body, { status: resposta.status, headers: cabecalhos });
      return fim(final);
    } finally {
      await servidor.close().catch(() => {});
    }
  };
}
