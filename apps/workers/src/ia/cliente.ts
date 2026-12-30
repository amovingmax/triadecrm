/**
 * O cliente do modelo — uma porta só, para o real e para o dublê.
 *
 * Não existe credencial da Anthropic neste repositório, e não é para existir. O
 * que existe é uma interface de duas linhas (`ClienteDoModelo`) e duas
 * implementações que entram pelo MESMO lugar: `clienteAnthropic`, que fala com
 * a API de verdade pelo SDK oficial, e o dublê de `duble.ts`, que devolve
 * fixture. `execucao.ts` não sabe qual dos dois recebeu — e é por isso que o
 * caminho testado é o caminho que roda.
 *
 * A troca é por ambiente, não por código: `ANTHROPIC_BASE_URL` é lido pelo
 * próprio SDK. Apontá-la para `http://127.0.0.1:8787` faz o mesmo binário,
 * com o mesmo cliente, falar com o dublê HTTP (`duble-servidor.ts`).
 *
 * ## O que este arquivo NÃO faz
 *
 * Não monta prompt. Não concatena texto do lead. Não conhece nome de campo de
 * entrada nenhum. Ele recebe `sistema` e `mensagem` já prontos por
 * `prepararChamada` (packages/prompts), que é o único caminho sancionado até a
 * API, e devolve o JSON e a contagem de tokens. Trocar a ordem disso seria
 * contornar a pseudonimização. As imagens (só o canal de chegada da Imova,
 * 06/11/2026) chegam do mesmo jeito: já conferidas por `conferirImagens`.
 *
 * ## Duas decisões de requisição, por modelo (ADR-10)
 *
 * - **`cache_control` no bloco de sistema.** O bloco estável dos quatro prompts
 *   é o mesmo em toda chamada do mesmo fluxo; a leitura de cache custa 0,1× a
 *   entrada, e `ai_runs` tem coluna própria para ela justamente para a economia
 *   aparecer. O bloco volátil (a mensagem) fica depois do ponto de corte.
 * - **`thinking` não é enviado.** Em Haiku 4.5 pensar exige `budget_tokens`, que
 *   não queremos: são saídas estruturadas curtas com validação determinística
 *   atrás. Em Sonnet 5 omitir o campo liga o modo adaptativo, e aí `effort: low`
 *   segura o gasto — que é o ajuste recomendado para rota de alto volume e
 *   tarefa bem especificada. `effort` NÃO existe em Haiku 4.5 (a API recusa), e
 *   é por isso que a tabela abaixo é por modelo em vez de uma constante só.
 * - **Haiku 5.5 (a leitura do cliente da Imova, 03/11/2026)** pensa sempre: omitir
 *   `thinking` liga o modo adaptativo, e o esforço padrão dele é `medium`. Aqui vai
 *   `low`, pelo mesmo motivo do Sonnet: saída estruturada, tarefa bem especificada,
 *   validação determinística atrás. O raciocínio conta em `max_tokens`, e por isso
 *   o prompt dele tem teto maior.
 */
import Anthropic from '@anthropic-ai/sdk';

/**
 * Uma imagem que vai junto do texto (06/11/2026, canal de chegada da Imova; 09/11/2026,
 * a foto do anúncio na IA que atende).
 *
 * Quem chega aqui já passou pela porteira de `packages/prompts` (`conferirImagens`,
 * chamada por `executar`): o prompt a declarou, o tipo é o dos bytes, o tamanho cabe e o
 * rótulo foi auditado. Este arquivo não confere nada disso de novo — ele só monta.
 */
export interface ImagemDoPedido {
  readonly mime: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  readonly base64: string;
  /** "Foto f1, enviada na mensagem m3": o texto que vai logo antes da imagem. */
  readonly rotulo: string;
}

/** Um pedido pronto para a API: o que `prepararChamada` devolveu, mais o esquema. */
export interface PedidoAoModelo {
  readonly modelo: string;
  /** Bloco estável, cacheável. */
  readonly sistema: string;
  /** Bloco volátil, já pseudonimizado. */
  readonly mensagem: string;
  readonly maxTokens: number;
  /** JSON Schema da saída, de `esquemaDeSaida(prompt)`. */
  readonly esquema: Record<string, unknown>;
  /**
   * As imagens, na ordem. Ausente ou vazia: a requisição sai exatamente como saía antes
   * de existir imagem — o conteúdo do usuário continua sendo a string da mensagem, e o
   * cache dos outros prompts não muda.
   */
  readonly imagens?: readonly ImagemDoPedido[];
}

/** Os quatro contadores de `ai_runs`, no vocabulário de `custoDaChamada`. */
export interface UsoDoModelo {
  readonly entrada: number;
  readonly saida: number;
  readonly escritaDeCache: number;
  readonly leituraDeCache: number;
}

export interface RespostaDoModelo {
  /** O JSON devolvido, ainda não validado: quem valida é `interpretar` do prompt. */
  readonly json: unknown;
  readonly uso: UsoDoModelo;
  /** O modelo que de fato respondeu, como a API o nomeia. */
  readonly modelo: string;
  readonly paradaPor: string | null;
}

/** Uma ferramenta como vai à API (a declaração do prompt, `FerramentaDoPrompt`). */
export interface FerramentaDoPedido {
  readonly nome: string;
  readonly descricao: string;
  readonly entrada: Readonly<Record<string, unknown>>;
}

/** Uma chamada de ferramenta que o modelo pediu. */
export interface ChamadaDeFerramenta {
  /** O `tool_use.id`, que volta no `tool_result`. */
  readonly id: string;
  readonly nome: string;
  readonly entrada: unknown;
}

/**
 * Um turno da conversa com ferramentas (a busca no mapa da IA da Imova, v7, 23/11/2026).
 * `assistente.conteudo` são os blocos crus que a API devolveu (pensamento, texto e
 * `tool_use`), devolvidos como vieram: a API exige o pensamento assinado de volta.
 */
export type TurnoComFerramentas =
  | { readonly papel: 'usuario'; readonly texto: string }
  | { readonly papel: 'assistente'; readonly conteudo: readonly unknown[] }
  | {
      readonly papel: 'resultados';
      readonly resultados: readonly { readonly id: string; readonly texto: string; readonly erro: boolean }[];
    };

/** Uma volta do laço: o sistema, as ferramentas e a conversa até aqui. */
export interface PedidoComFerramentas {
  readonly modelo: string;
  readonly sistema: string;
  readonly maxTokens: number;
  /** JSON Schema da resposta FINAL (a que vem quando o modelo não pede mais ferramenta). */
  readonly esquema: Record<string, unknown>;
  readonly ferramentas: readonly FerramentaDoPedido[];
  readonly turnos: readonly TurnoComFerramentas[];
  /**
   * A última volta do laço: as ferramentas continuam declaradas (a conversa as cita, e o
   * prefixo em cache não muda), mas o modelo não pode chamá-las (`tool_choice: none`) e
   * responde o JSON final.
   */
  readonly semFerramentas?: boolean;
}

/** O que uma volta devolve: ou o modelo pediu ferramentas, ou respondeu o JSON final. */
export type VoltaDoModelo =
  | {
      readonly tipo: 'ferramentas';
      readonly chamadas: readonly ChamadaDeFerramenta[];
      readonly conteudo: readonly unknown[];
      readonly uso: UsoDoModelo;
      readonly modelo: string;
      readonly paradaPor: string | null;
    }
  | {
      readonly tipo: 'final';
      readonly json: unknown;
      readonly uso: UsoDoModelo;
      readonly modelo: string;
      readonly paradaPor: string | null;
    };

export interface ClienteDoModelo {
  conversar(pedido: PedidoAoModelo): Promise<RespostaDoModelo>;
  /**
   * Uma volta do laço com ferramentas. Opcional: os dublês antigos não a têm, e quem
   * chama (`executarComFerramentas`) recusa com nome quando ela falta.
   */
  conversarComFerramentas?(pedido: PedidoComFerramentas): Promise<VoltaDoModelo>;
}

/** Erro de conversa com o modelo, com o nome do modelo e o status quando houver. */
export class ErroDoModelo extends Error {
  readonly status: number | null;
  /** Erro de rede, 429 e 5xx voltam depois; 400 e 401 não voltam nunca. */
  readonly transitorio: boolean;

  constructor(mensagem: string, status: number | null, transitorio: boolean) {
    super(mensagem);
    this.name = 'ErroDoModelo';
    this.status = status;
    this.transitorio = transitorio;
  }
}

/**
 * A saída veio, mas não era JSON — ou não era o JSON combinado.
 *
 * O `uso` vai junto quando a resposta chegou da API (30/12/2026): resposta que não se lê é
 * cobrada como as outras, e antes disto ela entrava em `ai_runs` com zero tokens. Fica nulo
 * quando a linha de `ai_runs` já foi escrita com o uso (saída fora do schema, em `executar`).
 */
export class RespostaIlegivelError extends Error {
  readonly uso: UsoDoModelo | null;

  constructor(motivo: string, uso: UsoDoModelo | null = null) {
    super(`A resposta do modelo não deu para ler: ${motivo}`);
    this.name = 'RespostaIlegivelError';
    this.uso = uso;
  }
}

/**
 * O modelo recusou (`stop_reason = 'refusal'`, HTTP 200): um classificador de segurança
 * declinou o pedido. Vale para todos os prompts (06/11/2026).
 *
 * **Determinístico**: repetir o mesmo pedido dá a mesma recusa, e cada volta é paga —
 * a recusa vem com `usage` e é cobrada. Antes disto a recusa caía em "resposta ilegível"
 * (sem bloco de texto, ou texto que não era JSON) e girava na fila até a `ai_dlq`. O
 * Haiku 5.5 não tem fallback do lado do servidor: quem trata é quem chamou.
 *
 * O `uso` vai junto porque a recusa custou; `aiRunId` é preenchido por `executar` quando
 * a linha de `ai_runs` já foi escrita (ver `registrada`).
 */
export class RecusaDoModeloError extends Error {
  readonly categoria: string | null;
  readonly uso: UsoDoModelo;
  readonly modelo: string;
  readonly aiRunId: number | null;

  constructor(categoria: string | null, uso: UsoDoModelo, modelo: string, aiRunId: number | null = null) {
    super(`O modelo recusou o pedido (stop_reason refusal${categoria === null ? '' : `, categoria ${categoria}`})`);
    this.name = 'RecusaDoModeloError';
    this.categoria = categoria;
    this.uso = uso;
    this.modelo = modelo;
    this.aiRunId = aiRunId;
  }

  /** A mesma recusa, agora com a linha de `ai_runs` que a registrou. */
  registrada(aiRunId: number): RecusaDoModeloError {
    return new RecusaDoModeloError(this.categoria, this.uso, this.modelo, aiRunId);
  }
}

/**
 * `effort` por modelo. Ausente = não mandar o campo.
 *
 * Sonnet 5 aceita `low`…`max`; Haiku 4.5 recusa `effort` com 400. A tabela
 * existe para o erro ser impossível, não para ser configurável.
 */
const ESFORCO_POR_MODELO: Readonly<Record<string, 'low' | 'medium' | 'high'>> = {
  'claude-sonnet-5': 'low',
  'claude-haiku-5-5': 'low',
  // A IA que atende o cliente da Imova (06/11/2026): Haiku 5.5 (acima, o mesmo da
  // leitura do cliente), Sonnet 5.5 ou Opus 5.5, à escolha da tela. Pensam sempre (o
  // Opus 5.5 não aceita desligar); `low` é o recomendado para conversa.
  'claude-opus-5-5': 'low',
  'claude-sonnet-5-5': 'low',
};

/**
 * O JSON Schema reduzido ao que a saída estruturada da API aceita.
 *
 * ===========================================================================
 * POR QUE É UMA LISTA DO QUE FICA, E NÃO DO QUE SAI
 * ===========================================================================
 * A saída estruturada aceita um SUBCONJUNTO do JSON Schema, e ela recusa com 400
 * o que está fora — uma palavra-chave por vez, na ordem em que aparecem:
 *
 *   "For 'integer' type, properties maximum, minimum are not supported"
 *   "For 'array' type, property 'maxItems' is not supported"
 *
 * Descobrir esse subconjunto uma recusa por vez custa uma chamada a cada volta e
 * deixa o próximo prompt repetindo o mesmo 400. Então a regra é invertida: fica o
 * que descreve a FORMA (tipo, campos, obrigatórios, itens, enum, união, referência)
 * e sai todo o resto, que é restrição de VALOR.
 *
 * **As restrições continuam valendo** — quem as aplica é o zod, na volta
 * (`interpretar`): score fora de 0–100, lista com mais itens que o teto ou texto
 * mais longo que o máximo derrubam a resposta do mesmo jeito. O que se perde é a
 * dica ao modelo, e essa os prompts já dão por escrito ("o resumo é factual e cabe
 * em 400 caracteres", "no máximo 8 prioridades").
 *
 * `$schema` sai pelo mesmo motivo: é metadado do zod, não do pedido.
 */
const FORMA: ReadonlySet<string> = new Set([
  'type',
  'properties',
  'required',
  'items',
  'prefixItems',
  'enum',
  'const',
  'anyOf',
  'oneOf',
  'allOf',
  'not',
  'additionalProperties',
  'description',
  'title',
  '$ref',
  '$defs',
  'definitions',
]);

function esquemaLimpo(esquema: Record<string, unknown>): Record<string, unknown> {
  return soAForma(esquema) as Record<string, unknown>;
}

function soAForma(no: unknown): unknown {
  if (Array.isArray(no)) return no.map(soAForma);
  if (typeof no !== 'object' || no === null) return no;

  const entrada = no as Record<string, unknown>;
  const saida: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(entrada)) {
    if (!FORMA.has(chave)) continue;
    // `properties` e `$defs` são mapas de NOME para esquema: as chaves deles são
    // nomes de campo, não palavras-chave, e não passam por esta peneira.
    saida[chave] =
      chave === 'properties' || chave === '$defs' || chave === 'definitions'
        ? mapaDeEsquemas(valor)
        : soAForma(valor);
  }
  return saida;
}

function mapaDeEsquemas(valor: unknown): unknown {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return valor;
  const saida: Record<string, unknown> = {};
  for (const [nome, esquema] of Object.entries(valor as Record<string, unknown>)) {
    saida[nome] = soAForma(esquema);
  }
  return saida;
}

/** Exportado só para o teste: é a parte do pedido que a API valida antes de pensar. */
export { esquemaLimpo as esquemaParaAApi };

/**
 * `output_config.format` garante que o primeiro bloco de texto é o JSON pedido.
 * A varredura existe porque um bloco de `thinking` pode vir antes dele.
 */
function primeiroTexto(blocos: readonly { type: string }[]): string | null {
  for (const bloco of blocos) {
    if (bloco.type === 'text' && 'text' in bloco && typeof bloco.text === 'string') {
      return bloco.text;
    }
  }
  return null;
}

export interface OpcoesDoCliente {
  readonly chave: string;
  /** `undefined` deixa o SDK ler `ANTHROPIC_BASE_URL` ou usar a API oficial. */
  readonly baseUrl?: string | undefined;
  /**
   * Tentativas dentro de UMA leitura da fila. O retry longo é da esteira
   * (backoff exponencial em `app.esteira_falhar`), não do cliente: duas
   * políticas de repetição empilhadas viram uma terceira que ninguém previu.
   */
  readonly tentativas?: number;
  readonly tempoLimiteMs?: number;
  /**
   * O `fetch` que o SDK usa. Só os testes passam um: é como se prova, sem rede, o corpo
   * EXATO que sai para a API (`cliente.test.ts`).
   */
  readonly fetch?: NonNullable<ConstructorParameters<typeof Anthropic>[0]>['fetch'];
}

/**
 * O conteúdo do turno do usuário.
 *
 * Sem imagem: a string da mensagem, como sempre foi — é o que mantém a requisição dos
 * outros prompts idêntica byte a byte, e com ela o cache. Com imagem: cada foto
 * anunciada pelo rótulo e logo depois o bloco `image`, e a mensagem montada por último
 * (imagem antes do texto é a ordem que a API recomenda, e o prompt do canal diz isso ao
 * modelo).
 */
function conteudoDoUsuario(pedido: PedidoAoModelo): string | Anthropic.ContentBlockParam[] {
  const imagens = pedido.imagens ?? [];
  if (imagens.length === 0) return pedido.mensagem;
  return [
    ...imagens.flatMap((imagem): Anthropic.ContentBlockParam[] => [
      { type: 'text', text: imagem.rotulo },
      { type: 'image', source: { type: 'base64', media_type: imagem.mime, data: imagem.base64 } },
    ]),
    { type: 'text', text: pedido.mensagem },
  ];
}

/**
 * O corpo do `messages.create`. Separado de `conversar` para o teste poder compará-lo
 * com o de antes das imagens sem passar por rede nenhuma.
 */
export function corpoDaRequisicao(pedido: PedidoAoModelo): Anthropic.MessageCreateParamsNonStreaming {
  const esforco = ESFORCO_POR_MODELO[pedido.modelo];
  return {
    model: pedido.modelo,
    max_tokens: pedido.maxTokens,
    system: [{ type: 'text', text: pedido.sistema, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: conteudoDoUsuario(pedido) }],
    output_config: {
      format: { type: 'json_schema', schema: esquemaLimpo(pedido.esquema) },
      ...(esforco === undefined ? {} : { effort: esforco }),
    },
  };
}

/** As mensagens da API a partir dos turnos do laço. */
function mensagensDosTurnos(turnos: readonly TurnoComFerramentas[]): Anthropic.MessageParam[] {
  return turnos.map((turno): Anthropic.MessageParam => {
    switch (turno.papel) {
      case 'usuario':
        return { role: 'user', content: turno.texto };
      case 'assistente':
        return { role: 'assistant', content: turno.conteudo as Anthropic.ContentBlockParam[] };
      case 'resultados':
        return {
          role: 'user',
          content: turno.resultados.map((r) => ({
            type: 'tool_result' as const,
            tool_use_id: r.id,
            content: r.texto,
            ...(r.erro ? { is_error: true } : {}),
          })),
        };
    }
  });
}

/**
 * O corpo de uma volta com ferramentas. O mesmo de `corpoDaRequisicao` (sistema em
 * cache, saída estruturada, esforço por modelo), mais `tools` e a conversa inteira.
 */
export function corpoComFerramentas(pedido: PedidoComFerramentas): Anthropic.MessageCreateParamsNonStreaming {
  const esforco = ESFORCO_POR_MODELO[pedido.modelo];
  return {
    model: pedido.modelo,
    max_tokens: pedido.maxTokens,
    system: [{ type: 'text', text: pedido.sistema, cache_control: { type: 'ephemeral' } }],
    tools: pedido.ferramentas.map((f) => ({
      name: f.nome,
      description: f.descricao,
      input_schema: f.entrada as Anthropic.Tool.InputSchema,
    })),
    ...(pedido.semFerramentas === true ? { tool_choice: { type: 'none' as const } } : {}),
    messages: mensagensDosTurnos(pedido.turnos),
    output_config: {
      format: { type: 'json_schema', schema: esquemaLimpo(pedido.esquema) },
      ...(esforco === undefined ? {} : { effort: esforco }),
    },
  };
}

function usoDaResposta(usage: Anthropic.Usage): UsoDoModelo {
  return {
    entrada: usage.input_tokens,
    saida: usage.output_tokens,
    escritaDeCache: usage.cache_creation_input_tokens ?? 0,
    leituraDeCache: usage.cache_read_input_tokens ?? 0,
  };
}

/** A categoria da recusa, quando a API a manda (`stop_details`, só em `refusal`). */
function categoriaDaRecusa(resposta: unknown): string | null {
  const detalhes = (resposta as { stop_details?: { category?: unknown } | null }).stop_details;
  return typeof detalhes?.category === 'string' ? detalhes.category : null;
}

/**
 * O JSON da resposta, ou o motivo de não haver um.
 *
 * A resposta cortada no limite (`stop_reason = max_tokens`) tem nome próprio: o conserto dela
 * é o `maxTokens` do prompt, e "não é JSON" mandava procurar defeito no modelo. O texto da
 * resposta nunca vai no erro: pode ser fala do cliente.
 */
function jsonDaResposta(resposta: Anthropic.Message, maxTokens: number, uso: UsoDoModelo, semTexto: string): unknown {
  const cortada = resposta.stop_reason === 'max_tokens';
  const corte = `a resposta foi cortada no limite de ${maxTokens} tokens`;
  const texto = primeiroTexto(resposta.content);
  if (texto === null) {
    throw new RespostaIlegivelError(
      cortada ? corte : `${semTexto} (parada: ${resposta.stop_reason ?? 'desconhecida'})`,
      uso,
    );
  }
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    throw new RespostaIlegivelError(cortada ? corte : 'o bloco de texto não é JSON', uso);
  }
}

export function clienteAnthropic(opcoes: OpcoesDoCliente): ClienteDoModelo {
  const anthropic = new Anthropic({
    apiKey: opcoes.chave,
    ...(opcoes.baseUrl === undefined ? {} : { baseURL: opcoes.baseUrl }),
    ...(opcoes.fetch === undefined ? {} : { fetch: opcoes.fetch }),
    maxRetries: opcoes.tentativas ?? 1,
    timeout: opcoes.tempoLimiteMs ?? 120_000,
  });

  return {
    async conversar(pedido: PedidoAoModelo): Promise<RespostaDoModelo> {
      let resposta;
      try {
        resposta = await anthropic.messages.create(corpoDaRequisicao(pedido));
      } catch (erro) {
        throw traduzirErro(erro);
      }

      const uso = usoDaResposta(resposta.usage);

      // A recusa é lida ANTES do texto: uma recusa pode vir sem bloco de texto, ou com
      // texto que não é o JSON combinado, e as duas coisas virariam "resposta ilegível",
      // que a fila repete.
      if (resposta.stop_reason === 'refusal') {
        throw new RecusaDoModeloError(categoriaDaRecusa(resposta), uso, resposta.model);
      }

      const json = jsonDaResposta(resposta, pedido.maxTokens, uso, 'nenhum bloco de texto');
      return { json, modelo: resposta.model, paradaPor: resposta.stop_reason, uso };
    },

    async conversarComFerramentas(pedido: PedidoComFerramentas): Promise<VoltaDoModelo> {
      let resposta;
      try {
        resposta = await anthropic.messages.create(corpoComFerramentas(pedido));
      } catch (erro) {
        throw traduzirErro(erro);
      }
      const uso = usoDaResposta(resposta.usage);
      if (resposta.stop_reason === 'refusal') {
        throw new RecusaDoModeloError(categoriaDaRecusa(resposta), uso, resposta.model);
      }
      const chamadas = resposta.content
        .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
        .map((b) => ({ id: b.id, nome: b.name, entrada: b.input }));
      if (chamadas.length > 0) {
        return {
          tipo: 'ferramentas',
          chamadas,
          conteudo: resposta.content,
          uso,
          modelo: resposta.model,
          paradaPor: resposta.stop_reason,
        };
      }
      const json = jsonDaResposta(resposta, pedido.maxTokens, uso, 'nenhum bloco de texto nem ferramenta');
      return { tipo: 'final', json, uso, modelo: resposta.model, paradaPor: resposta.stop_reason };
    },
  };
}

/**
 * Dois grupos, e a diferença importa para a fila: o transitório volta com
 * backoff; o determinístico só gastaria a mesma resposta cinco vezes.
 */
function traduzirErro(erro: unknown): Error {
  if (erro instanceof Anthropic.APIError) {
    const status = typeof erro.status === 'number' ? erro.status : null;
    const transitorio = status === null || status === 408 || status === 409 || status === 429 || status >= 500;
    return new ErroDoModelo(erro.message, status, transitorio);
  }
  if (erro instanceof Error) return new ErroDoModelo(erro.message, null, true);
  return new ErroDoModelo(String(erro), null, true);
}
