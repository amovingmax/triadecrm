/**
 * Parse dos argumentos do CLI dos workers. Sem dependências, para ser testável e rápido.
 */

export const WORKER_COMMANDS = ['wa', 'ai', 'rotas', 'mercado'] as const;
export type WorkerCommand = (typeof WORKER_COMMANDS)[number];

/**
 * Opções aceitas por comando. A lista é fechada de propósito: um `--conetar`
 * digitado errado precisa parar o comando, não abrir uma conexão diferente da
 * que a pessoa pediu e ser descoberto depois no banco.
 */
export const OPCOES_POR_COMANDO: Record<WorkerCommand, readonly string[]> = {
  wa: ['uma-vez', 'conectar', 'sincronizar-modelos'],
  ai: [
    'uma-vez',
    'chamada-de-teste',
    'foto',
    'ensaio',
    'versao',
    'repeticoes',
    'teto',
    'juiza',
    'casos',
    'horas',
  ],
  rotas: ['uma-vez', 'geocodificar'],
  mercado: ['uma-vez', 'fonte', 'ensaio', 'vantagens'],
};

export const USAGE = `Uso: workers <comando> [opções]

Comandos:
  wa       WhatsApp: recebe, registra opt-out e envia pela Cloud API da Meta (D5, RF-CON)
  ai       IA: classificação, rascunhos, resumos e Assistente (D6, ADR-10)
  rotas    Rotas de visita: geocodificação (Nominatim) e ordem das paradas no OSRM (RF-ROT)
  mercado  Inteligência de mercado (só Imova): coleta as fontes PERMITIDAS da lista mercado_fontes
           (fila mercado_coleta, segunda e quinta às 6h), grava e roda a veracidade

Opções de "wa":
  --uma-vez              Esvazia as filas de entrada e de saída uma vez e sai.
  --conectar             Conecta o número de ponta a ponta, uma vez, e sai: lê o número na
                         Meta, registra na Cloud API (se preciso), assina os webhooks, grava
                         o número no CRM e manda os modelos para aprovação.
  --sincronizar-modelos  Só manda os modelos para aprovação e atualiza o status deles, e sai.

Opções de "ai":
  --uma-vez              Esvazia a fila ai_jobs uma vez e sai, em vez de ficar rodando.
  --chamada-de-teste     Faz UMA chamada real ao modelo com uma conversa de exemplo e
                         imprime tokens, cache e custo em dólar. É como se confere, sem
                         mexer em dado de ninguém, quanto custa uma ficha de conversa.
  --chamada-de-teste=canal-de-chegada --foto=/caminho/placa.jpg
                         O mesmo, com o canal de chegada da Imova e UMA foto de teste
                         (uma placa fotografada para isso, nunca foto de cliente).
  --ensaio=atendente-imova
                         Manda os cenários da IA que atende (a visita pelo link) ao modelo
                         de verdade, confere cada resposta e imprime o que errou e o custo.
                         Conversas de mentira: nada sai para cliente nenhum.
  --ensaio=bateria [--versao=12] [--repeticoes=1] [--teto=8] [--juiza=nao] [--casos=I01,A04]
                         Os 40 casos da bateria (conversas reais e regras do caderno) com a
                         base de PRODUÇÃO, pelo caminho da IA que atende; cada resposta passa
                         pela régua e pela IA avaliadora. Para no teto (US$, até 20). Imprime
                         o relatório e o resultado em JSON. Nenhuma mensagem sai.
  --ensaio=retomada [--repeticoes=1] [--teto=0.5] [--horas=21]
                         Dez conversas (com anúncios reais) pelo retomar-conversa@v2 de
                         verdade, cada texto pela rede de segurança do worker. Com
                         --horas=4, as dez e mais doze do cliente quente, pela v3. Imprime o
                         relatório e o JSON. Nenhuma mensagem sai; grava só ai_runs.
  --ensaio=resumo [--repeticoes=1] [--teto=0.5]
                         Cinco passagens (visita, preço, "quero uma pessoa", procura que não
                         temos, FGTS) pelo resumo-da-passagem@v1 de verdade e pela conferência
                         do worker. Imprime o relatório e o JSON. Não grava resumo.
  --ensaio=nota [--repeticoes=1] [--teto=0.5]
                         Doze respostas de admins no aviso de decisão pelo nota-da-resposta@v1
                         de verdade e pela rede do worker: vira nota quando deve, o alcance e
                         o fato. Imprime o relatório e o JSON. Não grava sugestão nem caderno.
  --ensaio=oportunidade [--repeticoes=1] [--teto=1] [--casos=S01,R03]
                         Terrenos com os parecidos pelo oportunidade-de-captacao@v1 de
                         verdade e pela rede do worker: vale ou descarte, e o motivo. Os casos
                         reais do dia entram por OPORTUNIDADE_CASOS_B64 (JSON em base64); sem
                         ela, os inventados. Imprime o relatório e o JSON. Não grava nada.
  --ensaio=roteiro [--repeticoes=1] [--teto=0.5]
                         Terrenos grandes pelo roteiro-do-terreno@v1 de verdade e pela rede do
                         worker: o roteiro da ligação para construtoras. Os casos de produção
                         entram por ROTEIRO_CASOS_B64; sem ela, os inventados. Não grava roteiro.
  --ensaio=compradoras   Lê o Minha Receita como a carga do mês (construtoras e incorporadoras
                         da Grande Natal) e imprime só as contas. Não grava nada.
  --ensaio=publico [--repeticoes=1] [--teto=1] [--casos=P01,R03]
                         Anúncios com o mercado, a procura e uma base de clientes pelo
                         publico-do-anuncio@v1 de verdade e pela rede do worker: o público e
                         quem combina. Os anúncios e a base de produção entram por
                         PUBLICO_CASOS_B64 (JSON em base64); sem ela, os inventados. Imprime o
                         relatório e o JSON. Não grava nada.
  --ensaio=acerto [--repeticoes=1] [--teto=1.5] [--casos=A11,A13]
                         Os doze momentos em que um cliente esquentou (conversas inventadas)
                         e um que soma a uma lição que espera, pelo licao-do-acerto@v1 de
                         verdade, com o caderno de produção. Espera-se uma lição só (A11) e a
                         soma (A13). Imprime o relatório e o JSON. Não grava acerto nem caderno.

Opções de "rotas":
  --geocodificar         Faz UMA passada de geocodificação no Nominatim (1 req/s) e sai.
                         Não entra no laço da fila: as perguntas acabam.
  --uma-vez              Esvazia a fila rotas_jobs uma vez e sai, em vez de ficar rodando.

Opções de "mercado":
  --uma-vez              Esvazia a fila mercado_coleta uma vez, roda o pós-rodada (veracidade e,
                         na segunda, a amostra da semana) e sai.
  --fonte=<id>           Roda UMA fonte da lista agora, fora da fila (as mesmas travas: fonte
                         liberada, chave mercado.ligado, robots.txt), e sai.
  --fonte=<id> --ensaio  Lê a fonte de verdade, mas NÃO grava nada no banco: imprime o que
                         gravaria. Serve para conferir um coletor. Com a chave mercado.ligado
                         desligada, ou com a mesma fonte rodando, não roda (nenhum pedido sai).
                         Num banco que não é o da Imova, o worker sai sem fazer nada.
  --vantagens            Roda só o motor das vantagens sobre a rodada de coleta atual (o mesmo
                         do pós-rodada): entrega a lista de cada imóvel ao banco e sai.
  --vantagens --ensaio   O mesmo, sem gravar nada: imprime o que entregaria a cada imóvel.

Opções gerais:
  -h, --help   Mostra esta ajuda

Cada comando lê as variáveis de ambiente do processo (.env na raiz do repo, em dev,
ou env_file do Docker Compose na máquina dedicada) e as valida antes de iniciar.

Sem comando na linha, vale WORKER_COMANDO (ex.: WORKER_COMANDO=wa): é assim que uma
nuvem roda a imagem só com variáveis de ambiente.
`;

/** Opções já separadas: `--uma-vez` vira `true`, `--opcao=valor` vira `"valor"`. */
export type OpcoesDoComando = Readonly<Record<string, string | true>>;

export type ParsedArgs =
  | { kind: 'run'; command: WorkerCommand; opcoes: OpcoesDoComando }
  | { kind: 'help' }
  | { kind: 'error'; message: string };

export function isWorkerCommand(value: string): value is WorkerCommand {
  return (WORKER_COMMANDS as readonly string[]).includes(value);
}

/** O que o parse lê do ambiente. Só isto: o resto do ambiente é do `env.ts`. */
export interface AmbienteDoCli {
  WORKER_COMANDO?: string | undefined;
}

/**
 * O comando que vem de `WORKER_COMANDO` quando a linha não traz um. Aceita
 * opções junto (`WORKER_COMANDO="wa --uma-vez"`), separadas por espaço.
 */
function comandoDoAmbiente(ambiente: AmbienteDoCli): string[] {
  const bruto = ambiente.WORKER_COMANDO?.trim() ?? '';
  return bruto === '' ? [] : bruto.split(/\s+/);
}

/**
 * Interpreta `argv` já sem `node` e o caminho do script (ou seja, `process.argv.slice(2)`).
 *
 * A ORDEM: comando posicional na linha → `WORKER_COMANDO` → erro. A linha
 * ganha sempre, para que o Compose (`command: ['rotas']`) continue mandando
 * mesmo numa máquina cujo `.env` tenha `WORKER_COMANDO` definido.
 */
export function parseArgs(argv: readonly string[], ambiente: AmbienteDoCli = {}): ParsedArgs {
  // `pnpm run <script> -- <args>` repassa o "--" literalmente; ele é só separador e pode ser ignorado.
  const semSeparador = argv.filter((arg) => arg !== '--');
  const primeiro = semSeparador[0];
  const pediuAjuda = primeiro === '-h' || primeiro === '--help' || primeiro === 'help';

  // Sem comando posicional (linha vazia, ou só opções): o ambiente completa.
  const doAmbiente =
    !pediuAjuda && (primeiro === undefined || primeiro.startsWith('--'))
      ? comandoDoAmbiente(ambiente)
      : [];
  const [first, ...rest] = [...doAmbiente, ...semSeparador];

  if (first === undefined || first === '-h' || first === '--help' || first === 'help') {
    return first === undefined
      ? {
          kind: 'error',
          message: 'Informe um comando (na linha, ou em WORKER_COMANDO).',
        }
      : { kind: 'help' };
  }

  if (!isWorkerCommand(first)) {
    const origem = doAmbiente.length > 0 ? ' em WORKER_COMANDO' : '';
    return {
      kind: 'error',
      message: `Comando desconhecido${origem}: "${first}". Comandos válidos: ${WORKER_COMMANDS.join(', ')}.`,
    };
  }

  if (rest.some((arg) => arg === '-h' || arg === '--help')) {
    return { kind: 'help' };
  }

  const aceitas = OPCOES_POR_COMANDO[first];
  const opcoes: Record<string, string | true> = {};

  for (const argumento of rest) {
    if (!argumento.startsWith('--')) {
      return { kind: 'error', message: `Argumento solto: "${argumento}". Use --opcao=valor.` };
    }
    const corpo = argumento.slice(2);
    const igual = corpo.indexOf('=');
    const nome = igual < 0 ? corpo : corpo.slice(0, igual);
    const valor = igual < 0 ? true : corpo.slice(igual + 1);

    if (!aceitas.includes(nome)) {
      const lista = aceitas.length > 0 ? aceitas.map((o) => `--${o}`).join(', ') : 'nenhuma';
      return {
        kind: 'error',
        message: `Opção não reconhecida em "${first}": --${nome}. Opções aceitas: ${lista}.`,
      };
    }
    opcoes[nome] = valor;
  }

  return { kind: 'run', command: first, opcoes };
}
