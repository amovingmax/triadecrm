/**
 * A ponte para o Claude deste computador — SÓ PARA DESENVOLVIMENTO, nunca para produção.
 *
 * `duble-servidor.ts` responde por regra. Aqui quem responde é o Claude de verdade, pelo
 * programa do Claude Code instalado e já conectado nesta máquina (`claude -p`), com o plano de
 * quem está testando. Decisão do dono de 30/12/2026: experimentar o Assistente com o Claude
 * antes de janeiro sem gastar o crédito da API, que está reservado ao atendimento. No ar, quem
 * responde é a API, com a chave do worker.
 *
 * O worker não sabe da diferença: `ANTHROPIC_BASE_URL` aponta para cá, e o pedido chega com a
 * mesma instrução, as mesmas ferramentas e a mesma máscara de dados pessoais.
 *
 * ## Como funciona
 *
 * Cada pedido novo abre UM programa, que vê as ferramentas do CRM por um MCP servido aqui
 * mesmo (`/mcp/<sessão>`). Quando o Claude chama uma ferramenta, a chamada espera: a ponte
 * devolve ao worker um `tool_use`, o worker executa no banco e manda o resultado no próximo
 * `/v1/messages`, e só então a chamada do Claude recebe a resposta. O programa não tem mais
 * nada: nenhuma ferramenta dele (arquivo, comando, internet), nenhuma configuração da pessoa,
 * nenhuma sessão guardada, e nenhuma chave de API no ambiente.
 *
 * Os tokens vêm só no fim, no total do pedido: as voltas do meio aparecem com zero.
 *
 * Só atende o Assistente (pedido com ferramentas). O resto, como a IA que atende o cliente,
 * recebe 400: aqui nada disso deve rodar.
 *
 * Uso:
 *   CLAUDE_BIN=/caminho/do/claude node --import tsx src/ia/ponte-do-claude-local.ts [porta]
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORTA = Number(process.argv[2] ?? 8787);
const CLAUDE = process.env.CLAUDE_BIN ?? 'claude';
const VIDA_MS = 330_000;
/** Chamadas que o Claude faz juntas chegam quase ao mesmo tempo: vão na mesma volta. */
const JUNTAR_MS = 120;
/** Pasta vazia: o programa não acha projeto, CLAUDE.md nem configuração. */
const PASTA = mkdtempSync(join(tmpdir(), 'ponte-claude-'));

interface Bloco {
  readonly type?: string;
  readonly text?: string;
  readonly content?: unknown;
  readonly is_error?: boolean;
  readonly tool_use_id?: string;
}
interface Ferramenta {
  readonly name: string;
  readonly description?: string;
  readonly input_schema?: unknown;
}
interface Corpo {
  readonly model: string;
  readonly system?: string | readonly Bloco[];
  readonly messages: readonly { readonly role: string; readonly content: string | readonly Bloco[] }[];
  readonly tools?: readonly Ferramenta[];
  readonly tool_choice?: { readonly type?: string };
  readonly output_config?: { readonly format?: { readonly schema?: Record<string, unknown> } };
}
interface Chamada {
  readonly id: string;
  readonly nome: string;
  readonly entrada: unknown;
  readonly responder: (texto: string, erro: boolean) => void;
}
type Volta = { readonly status: number; readonly corpo: unknown };

const textoDe = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? (c as Bloco[]).map((b) => b.text ?? '').join('\n') : '';
const recusa = (mensagem: string): Volta => ({
  status: 400,
  corpo: { type: 'error', error: { type: 'invalid_request_error', message: mensagem } },
});

class Sessao {
  readonly id = randomUUID();
  readonly ferramentas: readonly Ferramenta[];
  private readonly programa: ChildProcess;
  private readonly modelo: string;
  private novas: Chamada[] = [];
  private readonly esperando = new Map<string, Chamada>();
  private relogio: NodeJS.Timeout | null = null;
  private entregar: ((v: Volta) => void) | null = null;
  private fim: Volta | null = null;
  private acabaram = false;

  constructor(corpo: Corpo) {
    this.ferramentas = corpo.tools ?? [];
    this.modelo = corpo.model;
    this.programa = spawn(
      CLAUDE,
      [
        '-p',
        '--output-format', 'json',
        '--model', process.env.PONTE_MODELO ?? corpo.model,
        '--effort', process.env.PONTE_ESFORCO ?? 'low',
        '--tools', '',
        '--strict-mcp-config',
        '--mcp-config', JSON.stringify({ mcpServers: { crm: { type: 'http', url: `http://127.0.0.1:${PORTA}/mcp/${this.id}` } } }),
        '--allowedTools', 'mcp__crm',
        '--setting-sources', '',
        '--disable-slash-commands',
        '--no-session-persistence',
        '--system-prompt', textoDe(corpo.system),
        '--json-schema', JSON.stringify(corpo.output_config?.format?.schema ?? { type: 'object' }),
      ],
      {
        cwd: PASTA,
        // Só o que o programa precisa para achar o login. Sem chave de API: não há como cobrar nela.
        env: {
          ...Object.fromEntries(
            ['HOME', 'USER', 'LOGNAME', 'PATH', 'LANG', 'TMPDIR', 'SHELL'].flatMap((k) =>
              process.env[k] === undefined ? [] : [[k, process.env[k]]],
            ),
          ),
          ENABLE_TOOL_SEARCH: 'false',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    let saida = '';
    let erros = '';
    const prazo = setTimeout(() => this.programa.kill(), VIDA_MS);
    this.programa.stdout?.on('data', (d: Buffer) => (saida += d.toString()));
    this.programa.stderr?.on('data', (d: Buffer) => (erros += d.toString()));
    this.programa.on('error', (e) => this.terminar(recusa(e.message)));
    this.programa.on('close', (codigo) => {
      clearTimeout(prazo);
      this.terminar(this.ler(saida, erros, codigo));
      setTimeout(() => sessoes.delete(this.id), 5_000);
    });
    this.programa.stdin?.end(corpo.messages.map((m) => textoDe(m.content)).join('\n\n'));
  }

  private ler(saida: string, erros: string, codigo: number | null): Volta {
    try {
      const r = JSON.parse(saida) as {
        is_error?: boolean;
        result?: string;
        structured_output?: unknown;
        usage?: Record<string, number>;
      };
      if (r.is_error === true || r.structured_output === undefined) {
        return recusa(`sem resposta estruturada: ${(r.result ?? '').slice(0, 300)}`);
      }
      return this.mensagem([{ type: 'text', text: JSON.stringify(r.structured_output) }], 'end_turn', r.usage);
    } catch {
      return recusa(`o programa do Claude saiu com ${codigo ?? 'sinal'}: ${(erros || saida).slice(0, 300)}`);
    }
  }

  private mensagem(content: unknown[], parada: string, uso: Record<string, number> = {}): Volta {
    return {
      status: 200,
      corpo: {
        id: `msg_ponte_${randomUUID().slice(0, 8)}`,
        type: 'message',
        role: 'assistant',
        model: this.modelo,
        content,
        stop_reason: parada,
        stop_sequence: null,
        usage: {
          input_tokens: uso.input_tokens ?? 0,
          output_tokens: uso.output_tokens ?? 0,
          cache_creation_input_tokens: uso.cache_creation_input_tokens ?? 0,
          cache_read_input_tokens: uso.cache_read_input_tokens ?? 0,
        },
      },
    };
  }

  private terminar(v: Volta): void {
    this.fim ??= v;
    this.entregar?.(this.fim);
    this.entregar = null;
  }

  /** O Claude chamou uma ferramenta: junta as que vierem coladas e passa ao worker. */
  chamar(nome: string, entrada: unknown, responder: Chamada['responder']): void {
    if (this.acabaram) {
      responder('As ferramentas deste pedido acabaram. Responda agora com o que você já leu.', true);
      return;
    }
    this.novas.push({ id: `toolu_${randomUUID().replaceAll('-', '').slice(0, 20)}`, nome, entrada, responder });
    if (this.relogio !== null) clearTimeout(this.relogio);
    this.relogio = setTimeout(() => this.passar(), JUNTAR_MS);
  }

  private passar(): void {
    this.relogio = null;
    if (this.entregar === null || this.novas.length === 0) return;
    const lote = this.novas;
    this.novas = [];
    for (const c of lote) this.esperando.set(c.id, c);
    const entregar = this.entregar;
    this.entregar = null;
    entregar(this.mensagem(lote.map((c) => ({ type: 'tool_use', id: c.id, name: c.nome, input: c.entrada })), 'tool_use'));
  }

  espera(id: string): boolean {
    return this.esperando.has(id);
  }

  /** O worker trouxe os resultados (ou o pedido, na primeira vez) e quer a próxima volta. */
  proxima(corpo: Corpo): Promise<Volta> {
    if (corpo.tool_choice?.type === 'none') this.acabaram = true;
    const ultima = corpo.messages.at(-1)?.content;
    for (const b of Array.isArray(ultima) ? (ultima as Bloco[]) : []) {
      if (b.type !== 'tool_result' || b.tool_use_id === undefined) continue;
      this.esperando.get(b.tool_use_id)?.responder(textoDe(b.content), b.is_error === true);
      this.esperando.delete(b.tool_use_id);
    }
    if (this.fim !== null) return Promise.resolve(this.fim);
    return new Promise((resolva) => {
      this.entregar = resolva;
      if (this.novas.length > 0 && this.relogio === null) this.passar();
    });
  }
}

const sessoes = new Map<string, Sessao>();

function lerCorpo(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolva, rejeite) => {
    const pedacos: Buffer[] = [];
    req.on('data', (d: Buffer) => pedacos.push(d));
    req.on('error', rejeite);
    req.on('end', () => {
      try {
        resolva(JSON.parse(Buffer.concat(pedacos).toString('utf8') || '{}'));
      } catch (e) {
        rejeite(e instanceof Error ? e : new Error(String(e)));
      }
    });
  });
}

/** O MCP que o programa enxerga: a lista das ferramentas do pedido, e as chamadas. */
function atenderMcp(sessao: Sessao, m: { id?: unknown; method?: string; params?: Record<string, unknown> }, res: ServerResponse): void {
  const responder = (result: unknown): void => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
  };
  if (m.id === undefined) {
    res.writeHead(202).end();
    return;
  }
  switch (m.method) {
    case 'initialize':
      responder({
        protocolVersion: m.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'crm', version: '1.0.0' },
      });
      return;
    case 'tools/list':
      responder({
        tools: sessao.ferramentas.map((f) => ({
          name: f.name,
          description: f.description ?? '',
          inputSchema: f.input_schema ?? { type: 'object' },
          // Nenhuma muda nada (as `preparar_*` só montam o cartão): podem ir juntas.
          annotations: { readOnlyHint: true },
        })),
      });
      return;
    case 'tools/call':
      sessao.chamar(String(m.params?.name), m.params?.arguments ?? {}, (texto, erro) =>
        responder({ content: [{ type: 'text', text: texto }], isError: erro }),
      );
      return;
    default:
      responder({});
  }
}

createServer((req, res) => {
  void (async () => {
    const mcp = /^\/mcp\/([0-9a-f-]{36})/.exec(req.url ?? '');
    if (mcp !== null) {
      const sessao = sessoes.get(mcp[1] as string);
      if (req.method !== 'POST' || sessao === undefined) {
        res.writeHead(req.method === 'POST' ? 404 : 405).end();
        return;
      }
      atenderMcp(sessao, (await lerCorpo(req)) as Parameters<typeof atenderMcp>[1], res);
      return;
    }
    const responder = (v: Volta): void => {
      res.writeHead(v.status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(v.corpo));
    };
    const corpo = (await lerCorpo(req)) as Corpo;
    if (!Array.isArray(corpo.tools) || corpo.tools.length === 0) {
      responder(recusa('a ponte só atende o Assistente (pedido com ferramentas)'));
      return;
    }
    const ultima = corpo.messages.at(-1)?.content;
    const respondendo = (Array.isArray(ultima) ? (ultima as Bloco[]) : []).find((b) => b.type === 'tool_result')?.tool_use_id;
    let sessao: Sessao | undefined;
    if (respondendo === undefined) {
      sessao = new Sessao(corpo);
      sessoes.set(sessao.id, sessao);
    } else {
      sessao = [...sessoes.values()].find((s) => s.espera(respondendo));
    }
    if (sessao === undefined) {
      responder(recusa('esta conversa com o Claude já terminou'));
      return;
    }
    const comecou = Date.now();
    const v = await sessao.proxima(corpo);
    const usadas = ((v.corpo as { content?: { name?: string }[] }).content ?? []).map((b) => b.name).filter(Boolean);
    // Só o que não identifica ninguém.
    console.log(`${new Date().toISOString()} ${v.status} ${usadas.join(', ') || 'resposta'} em ${Date.now() - comecou} ms`);
    responder(v);
  })().catch((erro: unknown) => {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(recusa(erro instanceof Error ? erro.message : String(erro)).corpo));
  });
}).listen(PORTA, '127.0.0.1', () => {
  console.log(`ponte para o Claude deste computador em http://127.0.0.1:${PORTA} (só desenvolvimento)`);
});
