/**
 * Validação (zod) das variáveis de ambiente dos workers.
 *
 * Todas as variáveis estão documentadas em `.env.example` na raiz. Cada comando exige só o que usa:
 * - base (todos): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY; opcionais SENTRY_DSN, KOMUNE_HMAC_SECRET, LOG_LEVEL, TZ
 *        e RESEND_API_KEY, que liga o aviso por e-mail (mensagens acumuladas no WhatsApp e reuniões)
 * - wa: META_WA_ACCESS_TOKEN, META_WA_PHONE_NUMBER_ID; opcionais META_WA_GRAPH_URL e META_WA_API_VERSION
 *        (apontam o cliente para o dublê local), META_WA_BUSINESS_ACCOUNT_ID (liga a sincronização de
 *        modelos), e as que só `wa --conectar` usa: META_APP_ID, META_WA_APP_SECRET, META_WA_VERIFY_TOKEN,
 *        META_WA_PIN e WA_WEBHOOK_URL — ele confere e diz o que falta, em vez de o zod barrar o laço normal
 * - ai: ANTHROPIC_API_KEY; opcional ANTHROPIC_BASE_URL (dublê local)
 * - rotas: OSRM_URL e NOMINATIM_USER_AGENT (a política do Nominatim EXIGE identificação);
 *          opcional NOMINATIM_URL, para apontar para uma instância própria ou para um dublê
 * - mercado: opcional COLETOR_CONTATO (e-mail genérico no User-Agent do robô de dados públicos)
 */
import { z } from 'zod';

import type { WorkerCommand } from '../cli';
import { contatoValido } from '../mercado/identidade';

/** Ao copiar o `.env.example`, valores ficam como string vazia; tratamos vazio como "não informado". */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.url().optional());
const required = (name: string) => {
  const error = `${name} é obrigatória e não pode ficar vazia`;
  return z.string({ error }).min(1, { error });
};

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;

const baseEnvSchema = z.object({
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'test', 'production']).default('development'),
  ),
  LOG_LEVEL: z.preprocess(emptyToUndefined, z.enum(LOG_LEVELS).default('info')),
  /** Fuso oficial de toda lógica de janelas, cadências e digests (CLAUDE.md). */
  TZ: z.preprocess(emptyToUndefined, z.string().min(1).default('America/Fortaleza')),
  SUPABASE_URL: z.url({
    error: 'SUPABASE_URL deve ser uma URL (ex.: http://127.0.0.1:54321 em dev)',
  }),
  SUPABASE_SERVICE_ROLE_KEY: required('SUPABASE_SERVICE_ROLE_KEY'),
  SENTRY_DSN: optionalUrl,
  KOMUNE_HMAC_SECRET: optionalString,
  /**
   * Resend: liga o aviso por e-mail quando passam de 30 as mensagens sem
   * resposta no WhatsApp (migração 20261112120000) e o de reunião marcada.
   * Vazia = ninguém é avisado, e o worker diz isso no log; o resto do laço não
   * depende dela.
   */
  RESEND_API_KEY: optionalString,
  /**
   * Groq Whisper: quem OUVE o áudio recebido (o Claude não transcreve). Vazia = o
   * áudio não vira transcrição e a tarefa recusa com nome; o resto da IA continua.
   * Trocar de provedor é `app_settings.ia.crm_inteligente.transcricao`.
   */
  GROQ_API_KEY: optionalString,
  /**
   * O transcritor próprio (`apps/transcritor`, 17/12/2026): o Whisper aberto numa máquina
   * nossa, na rede privada do Fly (ex.: http://imova-transcritor.flycast). Com ele, o áudio
   * do cliente não vai para outra empresa, e a Groq nem é chamada. Vazio = Groq, se houver
   * `GROQ_API_KEY`.
   */
  TRANSCRITOR_URL: optionalString,
  /** A chave que o transcritor próprio confere em cada pedido (`Authorization: Bearer`). */
  TRANSCRITOR_CHAVE: optionalString,
});

const waEnvSchema = baseEnvSchema.extend({
  META_WA_ACCESS_TOKEN: required('META_WA_ACCESS_TOKEN'),
  META_WA_PHONE_NUMBER_ID: required('META_WA_PHONE_NUMBER_ID'),
  META_WA_VERIFY_TOKEN: optionalString,
  META_WA_APP_SECRET: optionalString,
  /**
   * Base da Graph API. Vazia = a Meta de verdade. Em desenvolvimento e em teste
   * aponta para o dublê local (`supabase/functions/_dubles/meta-graph-duble.mjs`),
   * que é como o worker-wa é exercitado sem credencial nenhuma no repositório.
   */
  META_WA_GRAPH_URL: optionalUrl,
  /** Versão da Graph API. Vazia = a versão contra a qual o cliente foi escrito. */
  META_WA_API_VERSION: optionalString,
  /**
   * A conta do WhatsApp Business (WABA). Definida, o worker manda os modelos
   * para aprovação e sincroniza o status na subida e a cada 30 min.
   */
  META_WA_BUSINESS_ACCOUNT_ID: optionalString,
  /** O app da Meta: `wa --conectar` assina o webhook com `<app_id>|<app_secret>`. */
  META_APP_ID: optionalString,
  /**
   * PIN de 6 dígitos da verificação em duas etapas, exigido pelo registro do
   * número na Cloud API. Só `wa --conectar` usa, e só se o número não estiver
   * registrado; o formato é conferido lá, com a frase certa.
   */
  META_WA_PIN: optionalString,
  /** Onde a Meta entrega os webhooks. Vazia = `${SUPABASE_URL}/functions/v1/wa-webhook`. */
  WA_WEBHOOK_URL: optionalUrl,
  /**
   * Calendly, só na Imova (docs/operacao/calendly.md): o token pessoal da conta,
   * com `scheduled_events:write`. Com ele o worker cancela no Calendly o
   * agendamento que chegou em horário ocupado e o que a equipe desmarcou pelo
   * CRM. Vazio = nada é cancelado no Calendly.
   */
  CALENDLY_TOKEN: optionalString,
  /**
   * A chave (o JSON, cru ou em base64) da conta de serviço do Google que grava
   * os blocos "Ocupado" no Google Agenda que o Calendly confere. Vazia = o
   * espelho fica parado, e o Calendly não enxerga o que o CRM marca.
   */
  GOOGLE_AGENDA_CREDENCIAL: optionalString,
  /**
   * Plano B do espelho (11/11/2026): o e-mail do usuário do Google Workspace da
   * Imova em nome de quem a conta de serviço grava, com a delegação em todo o
   * domínio ligada no Admin do Google. Vazia = a conta de serviço grava em nome
   * próprio, na agenda compartilhada com ela (o caminho de sempre).
   */
  GOOGLE_AGENDA_SUB: z.preprocess(
    emptyToUndefined,
    z
      .email({
        error: 'GOOGLE_AGENDA_SUB deve ser o e-mail de um usuário do Google Workspace da Imova',
      })
      .optional(),
  ),
});

const aiEnvSchema = baseEnvSchema.extend({
  ANTHROPIC_API_KEY: required('ANTHROPIC_API_KEY'),
  /**
   * Para onde o SDK aponta. Vazio = API oficial da Anthropic. É por aqui que o
   * dublê local entra pelo MESMO lugar que o cliente real, sem `if` no código
   * do worker (apps/workers/src/ia/duble-servidor.ts).
   */
  ANTHROPIC_BASE_URL: optionalUrl,
  /**
   * A busca no mapa da IA que atende da Imova (v7, 23/11/2026): o User-Agent que o
   * OpenStreetMap exige, com contato (política do Nominatim). Vazio = a busca fica
   * desligada e a IA responde pela v6, sem ferramenta; o worker sobe do mesmo jeito.
   */
  NOMINATIM_USER_AGENT: optionalString,
  /** Vazio = o serviço público do OpenStreetMap. */
  NOMINATIM_URL: optionalUrl,
});

/**
 * Rotas (RF-ROT-01 e RF-ROT-03).
 *
 * `NOMINATIM_USER_AGENT` é OBRIGATÓRIA, e é obrigatória de propósito: a política
 * de uso do Nominatim exige um User-Agent que identifique a aplicação e dê um
 * contato. Um valor padrão embutido no código seria uma identificação falsa. Sem
 * a variável, o worker não sobe — que é melhor do que subir escondido.
 */
const rotasEnvSchema = baseEnvSchema.extend({
  /** Onde o OSRM responde. Na máquina dedicada, `http://osrm:5000` (rede do Compose). */
  OSRM_URL: z.preprocess(emptyToUndefined, z.url().default('http://osrm:5000')),
  NOMINATIM_USER_AGENT: required('NOMINATIM_USER_AGENT'),
  /** Vazio = o serviço público do OpenStreetMap. */
  NOMINATIM_URL: optionalUrl,
});

/**
 * Mercado (só Imova). `COLETOR_CONTATO` é opcional: um e-mail GENÉRICO que vai
 * no User-Agent ("coletor-de-dados-publicos/1.0 (+contato: ...)"). Recusado se
 * citar a empresa ou um portal (decisão do dono: nenhum uso do nome da Imova
 * nas requisições). Vazio, o robô se identifica sem contato.
 */
const mercadoEnvSchema = baseEnvSchema.extend({
  COLETOR_CONTATO: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .optional()
      .superRefine((valor, c) => {
        const r = contatoValido(valor);
        if (!r.ok) c.addIssue({ code: 'custom', message: r.motivo });
      }),
  ),
});

export const envSchemas = {
  wa: waEnvSchema,
  ai: aiEnvSchema,
  rotas: rotasEnvSchema,
  mercado: mercadoEnvSchema,
} as const;

export type BaseEnv = z.infer<typeof baseEnvSchema>;
export type WorkerEnv<C extends WorkerCommand> = z.infer<(typeof envSchemas)[C]>;

export type EnvResult<C extends WorkerCommand> =
  { ok: true; env: WorkerEnv<C> } | { ok: false; issues: string[] };

/** Valida `source` (por padrão `process.env`) para o comando informado. Não encerra o processo. */
export function loadEnv<C extends WorkerCommand>(
  command: C,
  source: NodeJS.ProcessEnv = process.env,
): EnvResult<C> {
  const result = envSchemas[command].safeParse(source);
  if (result.success) {
    return { ok: true, env: result.data as WorkerEnv<C> };
  }
  const issues = result.error.issues.map((issue) => {
    const name = issue.path.join('.') || '(raiz)';
    return `${name}: ${issue.message}`;
  });
  return { ok: false, issues };
}

/** Mensagem única, em pt-BR, para o stderr quando o ambiente está incompleto. */
export function formatEnvIssues(command: WorkerCommand, issues: readonly string[]): string {
  return [
    `Ambiente inválido para o worker "${command}". Corrija o .env (modelo em .env.example):`,
    ...issues.map((issue) => `  - ${issue}`),
    '',
  ].join('\n');
}
