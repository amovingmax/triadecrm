/**
 * A IA que atende o cliente da Imova sozinha (06/11/2026).
 *
 * O banco põe na fila (`app.ia_atendente_enfileirar`, a cada 10 s) a conversa em que
 * a IA atende e cujo cliente parou de escrever; este trabalho lê a conversa, a base da
 * Imova (caderno e imóveis), chama o modelo e leva a decisão ao banco:
 *
 *   responder              → `public.ia_atendente_responder`
 *   enviar_link_da_agenda  → `public.ia_atendente_enviar_link` (11/11/2026, prompt v3: o
 *                            link da agenda, de visita com o imóvel ou de reunião; o
 *                            cliente escolhe o horário no Calendly. Desde 12/11/2026, a
 *                            v4: o imóvel em rascunho também recebe o link; e, no
 *                            mesmo dia, a v5: o link é só da reunião online, e a
 *                            visita presencial vira a frase da agenda e a passagem)
 *   passar_para_corretor   → `public.ia_atendente_passar` (avisa e entrega a uma pessoa)
 *   nao_responder          → `public.ia_atendente_registrar_silencio`
 *
 * A visita marcada pela própria IA (`marcar_visita`, prompt v2) saiu em 11/11/2026: a
 * versão do prompt é a que este arquivo importa (a configuração `ia.atendente` escolhe
 * só o modelo), e a v3 não tem mais essa ação.
 *
 * Quem decide se AINDA dá para falar é o banco, no instante de gravar: a IA continua
 * atendendo ali, não chegou mensagem nova do cliente, a mensagem não foi respondida, o
 * teto por hora. O worker não repete essas regras (ADR-03).
 *
 * O QUE NÃO PODE ACONTECER É SILÊNCIO. Quando a IA não consegue responder (o guardrail
 * de dado pessoal segurou a chamada, o orçamento acabou, o modelo recusou ou devolveu
 * algo fora do combinado), a conversa vai para uma pessoa com o aviso padrão. Só o
 * erro de rede e o 429/5xx voltam para a fila, porque repetir resolve.
 */
import { z } from 'zod';

import {
  type BaseDoAtendenteV2,
  type ConviteDaAgenda,
  type EntradaDoAtendenteV6,
  type ImovelDaBaseV2,
  type PromptVersionado,
  type SaidaDoAtendenteV6,
  type SaidaDoAtendenteV8,
  type SaidaDoAtendenteV9,
  type SaidaDoAtendenteV10,
  type SaidaDoAtendenteV13,
  type SaidaDoAtendenteV21,
  type FotosQueAIaManda,
  type TipoDaAgenda,
  CANAIS_DE_CHEGADA,
  MODELOS,
  RESPOSTAS_AS_OFERTAS,
  TIPOS_DA_AGENDA,
  FRASE_DA_VISITA,
  MAX_BUSCAS_NO_MAPA,
  MAX_BUSCAS_PERTO,
  MAX_VOLTAS_DO_ATENDENTE_V18,
  atendenteImovaV6,
  atendenteImovaV12,
  atendenteImovaV21,
  lerFotosQueAIaManda,
  lerVantagensDoBanco,
  montarSistemaV12,
  montarSistemaV21,
  reidratar,
  semAsCruzadas,
  sistemaComBaseV6,
  vantagemDoMotivo,
} from '@komune/prompts';

import { ErroDaEsteira } from '../fila/esteira';
import { buscarContatoDaFicha } from './banco';
import { avisarNotasCortadas, blindarBase, blindarChamada, notasCortadas } from './blindagem';
import { ferramentaBuscarNoMapa } from './busca-no-mapa';
import { ferramentaBuscarPertoDoImovel } from './perto-do-imovel';
import { ferramentaConferirPrecoDoMercado } from './preco-do-mercado';
import { ErroDoModelo, RespostaIlegivelError } from './cliente';
import { type FotoPreparada, prepararFotoDoImovel, textoComALegenda } from './foto-do-imovel';
import { type FotosPreparadas, apagarCopias, prepararFotosDoImovel } from './fotos-do-imovel';
import { type DecisaoPreparada, falaDaDecisao, prepararDecisao } from './decisao';
import {
  type EntradaDoCaderno,
  blocoDaReleitura,
  dizAlgoAlemDeVerificar,
  entradaDoCaderno,
  travaDoCaderno,
} from './do-caderno';
import { horaDoQueDisse } from './hora-da-visita';
import { semAFonte } from './sem-a-fonte';
import { lerLinksDaMeta } from './link-da-meta';
import {
  aplicarReconhecimentos,
  ensinarFotos,
  fotosReconhecidasDaConversa,
  reconhecerFotosDaConversa,
} from './fotos-dos-anuncios';
import {
  ChamadaBloqueadaError,
  type ContextoDaIa,
  OrcamentoEsgotadoError,
  TetoDoLacoError,
  executar,
  executarComFerramentas,
  leadIdCurto,
} from './execucao';

const uuid = z.string().uuid();

export const payloadDoAtendente = z.object({
  purpose: z.literal('draft_reply'),
  conversation_id: uuid,
  message_id: uuid,
  // "Já coloquei no caderno" (08/12/2026): o aviso de decisão que o admin fechou dizendo
  // que a resposta já está no caderno. A IA relê e responde a pergunta pendente.
  do_caderno: uuid.optional(),
});

/** O que o banco devolve em `public.ia_entrada_do_atendente`. */
const entradaDoBanco = z.object({
  existe: z.boolean(),
  conversation_id: uuid.optional(),
  organization_id: uuid.nullable().optional(),
  contact_id: uuid.nullable().optional(),
  treino: z.boolean().optional(),
  atende: z.boolean().optional(),
  agora: z.string().optional(),
  agora_por_extenso: z.string().optional(),
  cliente: z
    .object({
      nome: z.string().nullable(),
      tem_ficha: z.boolean(),
      etapa: z.string().nullable(),
      perfil: z.array(z.object({ campo: z.string(), valor: z.string().nullable() })),
      visitas: z.array(z.object({ quando: z.string(), estado: z.string(), local: z.string().nullable() })),
      canal_de_chegada: z.string().nullable(),
    })
    .optional(),
  // Os links da agenda que já saíram (11/11/2026, `agenda_convites`): até cinco, o mais
  // novo primeiro. Lidos um a um em `convitesDaEntrada`; uma forma inesperada aqui vira
  // lista vazia, e não derruba a resposta.
  convites_da_agenda: z.array(z.unknown()).optional().catch(undefined),
  // O e-mail (17/11/2026, `app.ia_email_do_cliente`): se a ficha tem e-mail (nunca o
  // endereço) e a resposta mais nova ao convite de ofertas por e-mail. Banco sem a chave
  // ou com forma inesperada: undefined, e quem decide é a ficha (ver `montarEntrada`).
  email: z
    .object({ na_ficha: z.boolean(), ofertas: z.enum(RESPOSTAS_AS_OFERTAS).nullable() })
    .optional()
    .catch(undefined),
  // As vantagens de mercado aprovadas (27/11/2026, `app.ia_vantagens_de_mercado`), por
  // código de imóvel; o banco só manda onde a porteira está aberta. Lidas na v11, uma a
  // uma: forma inesperada vira nenhuma vantagem, e a resposta segue.
  vantagens_de_mercado: z.unknown().optional(),
  ultima_do_cliente: uuid.nullable().optional(),
  respostas_na_ultima_hora: z.number().optional(),
  mensagens: z
    .array(
      z.object({
        id: uuid,
        de: z.enum(['cliente', 'ia', 'equipe', 'sistema']),
        quem: z.string().nullable(),
        quando: z.string(),
        texto: z.string().nullable(),
      }),
    )
    .optional(),
});

export type EntradaDoBancoDoAtendente = z.infer<typeof entradaDoBanco>;

export const baseDoBanco = z.object({
  caderno: z.array(z.object({ id: z.number(), texto: z.string(), origem: z.string() })),
  imoveis: z.array(z.object({ codigo: z.string() }).passthrough()),
  versao: z.record(z.string(), z.unknown()).optional(),
});

/** Os modelos que a configuração pode escolher; qualquer outro valor fica no padrão. */
// O Haiku 5.5 desde 06/11/2026, a pedido do usuário (economia; migração 20261106180000).
const MODELOS_DO_ATENDENTE = new Set<string>([MODELOS.haiku55, MODELOS.sonnet55, MODELOS.opus55]);

export interface ResultadoDoAtendente {
  readonly feito: boolean;
  readonly motivo?: string;
  readonly aiRunId?: number;
  readonly custoUsd?: number;
  readonly detalhes?: Record<string, unknown>;
}

/**
 * O nome completo do cliente vira só o primeiro nome. O modelo enxerga o nome inteiro
 * como um marcador ([[NOME_1]]) e não tem como chamar "só o Janio": a troca é aqui,
 * depois de reidratar (pedido do treino em 06/11/2026: "chame o cliente só pelo
 * primeiro nome").
 */
export function soOPrimeiroNome(texto: string, nomeCompleto: string | null): string {
  const nome = (nomeCompleto ?? '').trim().replace(/\s+/g, ' ');
  const primeiro = nome.split(' ')[0] ?? '';
  if (nome === '' || primeiro === '' || primeiro === nome) return texto;
  return texto.split(nome).join(primeiro);
}

/** O texto que o CRM vê: marcador que sobrou da pseudonimização sai, espaço sobrando também. */
export function limparTexto(texto: string): string {
  return texto
    .replace(/\[\[[A-Z_]+_\d+\]\]/g, '')
    .replace(/[ \t]+([,.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/,\s*!/g, '!')
    .trim();
}

/** Um link da agenda como o banco devolve em `convites_da_agenda`. */
const conviteDoBanco = z.object({
  tipo: z.enum(TIPOS_DA_AGENDA),
  imovel_codigo: z.string().nullable().optional(),
  enviado_em: z.string(),
  agendado: z.boolean().nullable().optional(),
});

const FORTALEZA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Fortaleza',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * O instante do banco (ISO) como o prompt lê: AAAA-MM-DDTHH:MM, no relógio de Natal.
 * Com o "T": com espaço, todo instante de 2027 tem dez dígitos seguidos começando por
 * DDD, e a auditoria de dado pessoal barraria a chamada (achado de 11/11/2026).
 */
export function instanteDeFortaleza(iso: string): string | null {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return null;
  const partes = Object.fromEntries(FORTALEZA.formatToParts(data).map((p) => [p.type, p.value]));
  return `${partes.year}-${partes.month}-${partes.day}T${partes.hour}:${partes.minute}`;
}

/** Os links da agenda que o modelo lê: só os de forma conhecida, no máximo cinco. */
export function convitesDaEntrada(brutos: readonly unknown[] | undefined): ConviteDaAgenda[] {
  const convites: ConviteDaAgenda[] = [];
  for (const bruto of brutos ?? []) {
    const lido = conviteDoBanco.safeParse(bruto);
    if (!lido.success) continue;
    const enviadoEm = instanteDeFortaleza(lido.data.enviado_em);
    if (enviadoEm === null) continue;
    const codigo = lido.data.imovel_codigo?.trim() ?? '';
    convites.push({
      tipo: lido.data.tipo,
      imovelCodigo: lido.data.tipo === 'visita' && codigo !== '' ? codigo.slice(0, 80) : null,
      enviadoEm,
      agendado: lido.data.agendado === true,
    });
    if (convites.length === 5) break;
  }
  return convites;
}

/**
 * O link do Calendly que a IA (ou a equipe) já mandou volta na conversa como
 * "[link da agenda]". O modelo não precisa dele, e ele leva preenchidos o nome e o
 * telefone do cliente.
 */
export function semOLinkDaAgenda(texto: string): string {
  return texto.replace(/(?:https?:\/\/)?(?:www\.)?calendly\.com\/[^\s)>\]]*/gi, '[link da agenda]');
}

/**
 * O texto que vai ao cliente sem o endereço do Calendly (v5, 12/11/2026): o link só sai
 * pelo banco, na reunião. O modelo não deveria escrevê-lo, mas o caderno da Imova já
 * trouxe o endereço (nota 30); se ele aparecer numa resposta comum, sai aqui.
 */
export function semOCalendlyNoTexto(texto: string): string {
  return limparTexto(
    texto
      .replace(/(?:https?:\/\/)?(?:www\.)?calendly\.com\/[^\s)>\]]*/gi, '')
      .replace(/\[link da agenda\]/gi, '')
      .replace(/[ \t]*:[ \t]*(?=\n|$)/g, '.'),
  ).trim();
}

/**
 * A trava da visita (v5): o link que o modelo pediu é, na verdade, de visita? O tipo
 * "visita", um imóvel na reunião (que não leva imóvel) ou a palavra "visita" no texto.
 */
export function eLinkDeVisita(agenda: { tipo: TipoDaAgenda; imovelCodigo: string | null }, texto: string): boolean {
  return agenda.tipo === 'visita' || (agenda.imovelCodigo ?? '').trim() !== '' || /\bvisit/i.test(texto);
}

/** O agora do banco ("AAAA-MM-DD HH:MM") com o "T" (ver `instanteDeFortaleza`). */
function agoraComT(agora: string | undefined): string {
  return (agora ?? '').slice(0, 40).replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, '$1T$2');
}

/**
 * A entrada do prompt, a partir do que o banco devolveu. As mensagens ganham rótulo
 * curto (m1, m2...): o modelo nunca vê uuid, e o mapa devolve o rótulo ao banco. Os
 * horários de visita não vão mais ao modelo (v3, 11/11/2026); vão os links da agenda
 * que já saíram.
 */
export function montarEntrada(
  e: EntradaDoBancoDoAtendente,
  leadId: string,
  /** A ficha tem e-mail? Só vale quando o banco não disse (banco antes de 17/11/2026). */
  fichaTemEmail = false,
): {
  entrada: EntradaDoAtendenteV6;
  /** m1, m2... → o id da mensagem no banco (para a foto que o treino ensina). */
  rotulos: Map<string, string>;
} {
  const ultimas = (e.mensagens ?? []).slice(-40);
  const rotulos = new Map(ultimas.map((m, indice) => [`m${indice + 1}`, m.id]));
  const mensagens = ultimas.map((m, indice) => ({
    messageId: `m${indice + 1}`,
    de: m.de,
    quem: m.quem === null ? null : m.quem.slice(0, 60),
    quando: m.quando.slice(0, 40),
    texto: semOLinkDaAgenda(m.texto ?? '').slice(0, 2000),
  }));
  const canal = e.cliente?.canal_de_chegada ?? null;
  return {
    rotulos,
    entrada: {
      leadId,
      agora: agoraComT(e.agora),
      agoraPorExtenso: (e.agora_por_extenso ?? e.agora ?? '').slice(0, 80),
      treino: e.treino === true,
      cliente: {
        nome: e.cliente?.nome?.slice(0, 120) ?? null,
        temFicha: e.cliente?.tem_ficha ?? false,
        etapa: e.cliente?.etapa?.slice(0, 80) ?? null,
        perfil: (e.cliente?.perfil ?? [])
          .filter((p) => p.valor !== null && p.valor !== '')
          .slice(0, 12)
          .map((p) => ({ campo: p.campo.slice(0, 40), valor: (p.valor ?? '').slice(0, 200) })),
        visitas: (e.cliente?.visitas ?? []).slice(0, 5).map((v) => ({
          quando: v.quando.slice(0, 80),
          estado: v.estado.slice(0, 40),
          local: v.local === null ? null : v.local.slice(0, 200),
        })),
        canalDeChegada: (CANAIS_DE_CHEGADA as readonly string[]).includes(canal ?? '')
          ? (canal as EntradaDoAtendenteV6['cliente']['canalDeChegada'])
          : null,
        email: {
          naFicha: e.email?.na_ficha ?? fichaTemEmail,
          ofertas: e.email?.ofertas ?? null,
        },
      },
      convitesDaAgenda: convitesDaEntrada(e.convites_da_agenda),
      respostasNaUltimaHora: Math.max(0, Math.trunc(e.respostas_na_ultima_hora ?? 0)),
      mensagens,
    },
  };
}

/** As travas de sempre: o banco não deixou falar, e a próxima rodada lê tudo de novo. */
const TRAVAS_DE_SEMPRE = new Set(['chegou_mensagem_nova', 'ja_respondida', 'ia_nao_atende']);

/** Recusas do link que viram pergunta ao cliente, e não silêncio nem passagem. */
const RECUSAS_QUE_PERGUNTAM_O_IMOVEL = new Set(['visita_sem_imovel', 'imovel_desconhecido']);

/**
 * A pergunta curta quando o banco não achou o imóvel da visita: sem ele não há link,
 * porque toda visita da Imova tem código e endereço. Não pede o código (decisão do
 * treino, 11/11/2026): pergunta onde ele viu.
 */
export function perguntaDoImovel(motivo: string): string {
  return motivo === 'imovel_desconhecido'
    ? 'Não encontrei esse imóvel por aqui. Onde você viu o anúncio? Assim confirmo qual é e te mando o link para escolher o horário da visita.'
    : 'Para eu te mandar o link da visita, qual imóvel você quer ver? Pode me dizer o bairro ou onde viu o anúncio.';
}

/** O começo da mensagem do link quando o modelo não escreveu nada que sirva. */
export function textoDoLink(tipo: TipoDaAgenda): string {
  return tipo === 'visita'
    ? 'Vou te mandar o link da agenda para você escolher o melhor dia e horário da visita.'
    : 'Vou te mandar o link da agenda para você escolher o melhor horário para conversar com um dos nossos corretores.';
}

/**
 * O texto do modelo como vai ao banco no link: sem endereço de site nenhum (o modelo
 * nunca escreve URL; se escrever, sai aqui) e, vazio, o texto padrão do tipo.
 */
export function textoParaOLink(texto: string, tipo: TipoDaAgenda): string {
  const limpo = limparTexto(texto.replace(/(?:https?:\/\/|www\.)\S+|\b[\w.-]+\.(?:com|ly|br)(?:\/\S*)?/gi, ''))
    .replace(/[:\s]+$/u, '')
    .trim();
  if (limpo === '') return textoDoLink(tipo);
  return /[.!?…]$/u.test(limpo) ? limpo : `${limpo}.`;
}

/** O banco ainda não tem a função (a migração do convite não foi publicada). */
function funcaoQueNaoExiste(erro: unknown): boolean {
  return (
    erro instanceof ErroDaEsteira &&
    /could not find the function|does not exist|PGRST202|42883/i.test(erro.message)
  );
}

async function rpc<T = Record<string, unknown>>(
  contexto: ContextoDaIa,
  funcao: string,
  argumentos: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await contexto.cliente.rpc(funcao, argumentos);
  if (error) throw new ErroDaEsteira(funcao, error.message);
  return data as T;
}

/**
 * As fotos que a IA pode mandar (v13, 08/12/2026), da lista do banco. Nulo quando o banco
 * ainda não tem a porta (a migração 20261208210000 não subiu): aí vai a v12. Outro erro vira
 * lista vazia: a v13 segue, e pedido de fotos vai para a equipe, como antes.
 */
export async function fotosQueAIaManda(contexto: ContextoDaIa): Promise<FotosQueAIaManda[] | null> {
  try {
    return lerFotosQueAIaManda(await rpc<unknown>(contexto, 'ia_atendente_fotos_que_manda', {}));
  } catch (erro) {
    if (funcaoQueNaoExiste(erro)) return null;
    contexto.logger.warn('a lista das fotos que a IA manda não veio: segue sem fotos', {
      erro: erro instanceof Error ? erro.message : String(erro),
    });
    return [];
  }
}

/** O modelo que a configuração escolheu (`ia.atendente.modelo`), ou o padrão da versão. */
export async function modeloEscolhido(contexto: ContextoDaIa): Promise<string> {
  const { data } = await contexto.cliente.from('app_settings').select('value').eq('key', 'ia.atendente').maybeSingle();
  const valor = ((data as { value?: unknown } | null)?.value ?? {}) as Record<string, unknown>;
  return typeof valor.modelo === 'string' && MODELOS_DO_ATENDENTE.has(valor.modelo)
    ? valor.modelo
    : atendenteImovaV6.modelo;
}

/**
 * As recusas da resposta com o caderno em que a conversa já seguiu sem a IA (a equipe ou o
 * cliente escreveram, ou o aviso já foi resolvido): o aviso não volta.
 */
const TRAVAS_DO_CADERNO = new Set([
  'time_ja_respondeu',
  'chegou_mensagem_nova',
  'ja_resolvida',
  'nao_e_do_caderno',
  'nao_existe',
]);

/**
 * "Já coloquei no caderno" (08/12/2026): o caderno não tinha a resposta (ou só parte, ou a
 * IA não conseguiu ler). O aviso volta aos admins, com a pergunta que falta e as sugestões
 * da IA quando ela pediu a decisão; o cliente não recebe nada.
 */
async function devolverOAviso(
  contexto: ContextoDaIa,
  decisaoId: string,
  porque: string,
  decisao: DecisaoPreparada | null,
  parte: boolean,
  aiRunId: number | null,
  promptVersion: string | null,
): Promise<ResultadoDoAtendente> {
  const r = await rpc(contexto, 'ia_atendente_pedir_decisao_de_novo', {
    p_decisao_id: decisaoId,
    p_pergunta: decisao?.pergunta ?? null,
    p_imovel_codigo: decisao?.imovelCodigo ?? null,
    p_sugestoes: decisao?.sugestoes ?? [],
    p_parte: parte,
    p_ai_run_id: aiRunId,
    p_prompt_version: promptVersion,
  }).catch((erro: unknown) => ({ ok: false, motivo: erro instanceof Error ? erro.message : String(erro) }));
  contexto.logger.info('o caderno não respondeu tudo: o aviso volta aos admins', {
    decisao: decisaoId,
    porque,
    parte,
    voltou: r.ok === true,
    motivo: r.ok === true ? null : (r.motivo ?? null),
  });
  return {
    feito: r.ok === true,
    motivo: r.ok === true ? 'pediu_decisao' : String(r.motivo ?? 'recusado'),
    ...(aiRunId === null ? {} : { aiRunId }),
    detalhes: { do_caderno: decisaoId, voltou: r.ok === true, porque, parte },
  };
}

/** Entrega a conversa a uma pessoa, com o aviso padrão e o motivo para a equipe. */
async function passarParaGente(
  contexto: ContextoDaIa,
  conversationId: string,
  messageId: string,
  motivo: string,
  aiRunId: number | null,
): Promise<ResultadoDoAtendente> {
  const r = await rpc(contexto, 'ia_atendente_passar', {
    p_conversation_id: conversationId,
    p_em_resposta_a: messageId,
    p_texto: null,
    p_motivo: motivo.slice(0, 300),
    p_ai_run_id: aiRunId,
    p_prompt_version: 'regra',
  });
  contexto.logger.warn('a IA que atende passou a conversa para uma pessoa', {
    conversation_id: conversationId,
    motivo,
    ok: r.ok === true,
    resultado: r.motivo ?? null,
  });
  return { feito: r.ok === true, motivo: `passou_para_pessoa: ${motivo}`, ...(aiRunId === null ? {} : { aiRunId }) };
}

export async function atenderCliente(contexto: ContextoDaIa, bruto: unknown): Promise<ResultadoDoAtendente> {
  const payload = payloadDoAtendente.parse(bruto);
  if (contexto.empresa !== 'imova') {
    return { feito: false, motivo: 'so_na_imova' };
  }

  // "Já coloquei no caderno" (08/12/2026): as travas do aviso vêm antes de tudo. Alguém da
  // equipe ou o cliente já seguiram a conversa: a IA não volta à pergunta.
  const doCaderno = payload.do_caderno ?? null;
  let pendente: EntradaDoCaderno | null = null;
  if (doCaderno !== null) {
    pendente = entradaDoCaderno.parse(await rpc(contexto, 'ia_decisao_do_caderno_entrada', { p_id: doCaderno }));
    const trava = travaDoCaderno(pendente);
    if (trava !== null) return { feito: false, motivo: trava, detalhes: { do_caderno: doCaderno } };
  }

  // O link do vídeo de um anúncio da Meta (08/12/2026): aberto antes de ler a conversa,
  // para a nota do anúncio já vir na mensagem. Falha aqui não derruba a resposta.
  await lerLinksDaMeta(contexto.cliente, contexto.logger, payload.conversation_id);

  const e = entradaDoBanco.parse(
    await rpc(contexto, 'ia_entrada_do_atendente', { p_conversation_id: payload.conversation_id }),
  );
  if (!e.existe) return { feito: false, motivo: 'conversa_nao_existe' };
  if (e.atende !== true) {
    // A IA parou na conversa depois do clique: ninguém respondeu o cliente, o aviso volta.
    if (doCaderno !== null) return devolverOAviso(contexto, doCaderno, 'ia_nao_atende', null, false, null, null);
    return { feito: false, motivo: 'ia_nao_atende' };
  }
  // Chegou mensagem depois: o trabalho dela é que responde (ela tem a própria chave).
  if (e.ultima_do_cliente !== payload.message_id) return { feito: false, motivo: 'chegou_mensagem_nova' };
  if ((e.mensagens ?? []).length === 0) return { feito: false, motivo: 'conversa_vazia' };

  const lida = baseDoBanco.parse(await rpc(contexto, 'ia_atendente_base', {})) as BaseDoAtendenteV2 & {
    versao?: Record<string, unknown>;
  };
  // O endereço do Calendly não vai ao modelo nem pelo caderno (v5, 12/11/2026): uma nota
  // com o link o levava a escrevê-lo na visita. Ele lê "[link da agenda]".
  const baseLida = { ...lida, caderno: lida.caderno.map((k) => ({ ...k, texto: semOLinkDaAgenda(k.texto) })) };
  // A IA nunca para por causa de um número (27/11/2026, "ela sempre deve responder"): o que
  // a conferência de dado pessoal acusaria na base (a nota "1.338,99, 2.021" de 19/11) sai
  // desta leitura, em vez de derrubar todas as conversas; a nota vira tarefa para corrigir.
  const blindada = blindarBase(baseLida);
  const base = blindada.base;
  if (blindada.cortes.length > 0) {
    contexto.logger.warn('a base da IA tinha trecho que parece dado pessoal: tirado desta leitura', {
      conversation_id: payload.conversation_id,
      onde: blindada.cortes.map((c) => c.onde).slice(0, 10),
      tipos: [...new Set(blindada.cortes.flatMap((c) => c.tipos))],
    });
    void avisarNotasCortadas(contexto, notasCortadas(baseLida, blindada.cortes));
  }
  const leadId = leadIdCurto(e.organization_id ?? payload.conversation_id);

  // O nome e o telefone do cliente saem pseudonimizados. Sem ficha, o nome do perfil
  // do WhatsApp é o que existe, e é ele que entra na troca.
  const ficha = await buscarContatoDaFicha(contexto.cliente, e.organization_id ?? null, e.contact_id ?? null, null);
  const contato = {
    leadId,
    nome: ficha.nome ?? e.cliente?.nome ?? null,
    empresa: ficha.empresa,
    telefones: ficha.telefones,
    emails: ficha.emails,
    instagram: ficha.instagram,
  };

  const vinculos = {
    organizationId: e.organization_id ?? null,
    contactId: e.contact_id ?? null,
    conversationId: payload.conversation_id,
  };

  // A foto que o cliente mandou (09/11/2026): reconhecida antes de a IA escrever, e
  // escrita na conversa no lugar de "[foto]". Falha aqui não derruba a resposta.
  await reconhecerFotosDaConversa(
    contexto,
    payload.conversation_id,
    leadId,
    contato,
    vinculos,
    base.imoveis as readonly ImovelDaBaseV2[],
  );
  const reconhecidas = await fotosReconhecidasDaConversa(contexto, payload.conversation_id).catch(
    () => new Map(),
  );
  const { entrada, rotulos } = montarEntrada(
    { ...e, mensagens: aplicarReconhecimentos(e.mensagens ?? [], reconhecidas) },
    leadId,
    ficha.emails.length > 0,
  );
  // A releitura do caderno vai no fim da mensagem, apontando a pergunta pelo rótulo.
  const perguntaPendente = pendente?.em_resposta_a ?? null;
  const releitura =
    pendente === null
      ? null
      : blocoDaReleitura([...rotulos].find(([, id]) => id === perguntaPendente)?.[0] ?? null);

  // A busca no mapa (v7, 23/11/2026): com o mapa no worker (NOMINATIM_USER_AGENT), a IA
  // tem a ferramenta `buscar_no_mapa` e a chamada vira um laço; sem ele, a v6 de sempre.
  // Desde 24/11/2026, com o mapa vai a v8: a v7 com a foto para confirmar o imóvel.
  const mapa = contexto.mapa;
  const comMapa = mapa !== undefined && typeof contexto.modelo.conversarComFerramentas === 'function';
  const modelo = (await modeloEscolhido(contexto)) as typeof atendenteImovaV6.modelo;
  // Desde 24/11/2026 (noite), a v9: a v8 com o pedido de visita que vai aos admins.
  // Desde 25/11/2026, a v10: a v9 com o aviso de decisão (a IA pergunta aos admins).
  // Desde 27/11/2026, a v11: a v10 com o que o cliente busca, a valorização e, onde a
  // porteira está aberta, as vantagens de mercado aprovadas (o bloco no fim do sistema).
  // Desde 04/12/2026, a v12: a v11 com a ficha do Corretor (passo 2 das funções dos agentes).
  // Desde 08/12/2026, a v13: a v12 com AS FOTOS DO IMÓVEL, quando o banco tem a lista.
  // Desde 14/12/2026, a v14: a v13 com as fotos que vão de novo quando o cliente pede de novo.
  // Desde 17/12/2026, a v15: a v14 com mais independência (os Detalhes do anúncio valem como
  // fato escrito) e o lead mais quente (o próximo passo e o imóvel parecido).
  // Desde 17/12/2026 (noite), a v16: a v15 com o áudio do cliente lido como conversa.
  // Desde 17/12/2026, a v17: a v16 sem o código do imóvel para o cliente.
  // Desde 18/12/2026, a v18: a v17 que confere o preço que o cliente compara.
  // Desde 21/12/2026, a v19: a v18 com as fotos resumidas (as 3 principais primeiro, as
  // outras se ele pedir) e o "tá caro" (reconhece e pergunta quanto ele pensa investir).
  // Desde 22/12/2026, a v20: a v19 com o álbum de Pipa inteiro de novo.
  // Desde 28/12/2026, a v21: a v20 com mais autonomia (a conferência antes do "vou
  // verificar"), a fala mais de gente e o ritmo do cliente, com as pistas do sistema no fim
  // da mensagem (expediente, ritmo e mensagens cruzadas).
  const hoje = /^\d{4}-\d{2}-\d{2}/.test(entrada.agora) ? entrada.agora.slice(0, 10) : undefined;
  const fotosLiberadas = comMapa ? await fotosQueAIaManda(contexto) : null;
  type FontesDoSistema = { base: typeof base; vantagens: ReturnType<typeof lerVantagensDoBanco> };
  const montarPrompt = (fontes: FontesDoSistema) => {
    const opcoesDoBloco = hoje === undefined ? {} : { hoje };
    const daV12 = !comMapa
      ? null
      : fotosLiberadas === null
        ? montarSistemaV12(fontes.base, fontes.vantagens, opcoesDoBloco)
        : montarSistemaV21(fontes.base, fotosLiberadas, fontes.vantagens, opcoesDoBloco);
    const prompt: PromptVersionado<
      EntradaDoAtendenteV6,
      | SaidaDoAtendenteV6
      | SaidaDoAtendenteV8
      | SaidaDoAtendenteV9
      | SaidaDoAtendenteV10
      | SaidaDoAtendenteV13
      | SaidaDoAtendenteV21
    > = daV12 === null
      ? { ...atendenteImovaV6, modelo, sistema: sistemaComBaseV6(fontes.base) }
      : fotosLiberadas === null
        ? { ...atendenteImovaV12, modelo, sistema: daV12.sistema }
        : { ...atendenteImovaV21, modelo, sistema: daV12.sistema };
    // "Já coloquei no caderno" (08/12/2026): o mesmo prompt, com a releitura no fim da
    // mensagem. As regras e o caderno são os de sempre. Na releitura a conversa também
    // termina numa fala da IA (o "vou verificar"): a pista das mensagens cruzadas sai, e
    // quem manda é o bloco da releitura.
    const montar = prompt.montarMensagem;
    const comReleitura: typeof prompt =
      releitura === null
        ? prompt
        : { ...prompt, montarMensagem: (d) => `${semAsCruzadas(montar(d))}\n\n${releitura}` };
    return { prompt: comReleitura, mercado: daV12 === null ? null : daV12.bloco };
  };
  // Antes de gastar, a mesma conferência da chamada (sem modelo): se ela ainda acusar algo
  // (nas vantagens, na mensagem do cliente, entre duas mensagens), o trecho sai desta
  // leitura e a IA responde. Só depois de três tentativas a chamada segue como antes.
  const conferida = blindarChamada({
    base: { base, vantagens: lerVantagensDoBanco(e.vantagens_de_mercado) } as FontesDoSistema,
    entrada,
    contato,
    montar: (fontes) => montarPrompt(fontes).prompt,
  });
  if (conferida.tentativas > 0) {
    contexto.logger.warn('a conferência de dado pessoal acusou algo: tirado desta leitura', {
      conversation_id: payload.conversation_id,
      tentativas: conferida.tentativas,
      ainda_acusa: conferida.aindaAcusa,
      tipos: conferida.tipos,
    });
  }
  const { prompt, mercado } = montarPrompt(conferida.base);
  const entradaSegura = conferida.entrada;

  let executada;
  try {
    executada = comMapa
      ? await executarComFerramentas(
          contexto,
          prompt,
          entradaSegura,
          contato,
          vinculos,
          {
            buscar_no_mapa: ferramentaBuscarNoMapa({
              cliente: contexto.cliente,
              busca: mapa,
              logger: contexto.logger,
              maxBuscas: MAX_BUSCAS_NO_MAPA,
              // "Nunca outra cidade" (24/11/2026): só a cidade ou o bairro que o CLIENTE
              // escreveu barra um lugar longe. Fica no worker; não vai ao modelo nem ao mapa.
              falasDoCliente: (e.mensagens ?? []).filter((m) => m.de === 'cliente').map((m) => m.texto ?? ''),
            }),
            // O que fica perto do imóvel (v11, 27/11/2026: "a questão da escola e de outras
            // referências a IA deve verificar via maps"): o mesmo mapa, do lugar do imóvel.
            buscar_perto_do_imovel: ferramentaBuscarPertoDoImovel({
              cliente: contexto.cliente,
              busca: mapa,
              logger: contexto.logger,
              maxBuscas: MAX_BUSCAS_PERTO,
            }),
            // O preço que o cliente compara (v18, 18/12/2026, pedido do dono): confere o m²
            // que ele disse com os parecidos que o Cientista guardou. Só lê o banco.
            conferir_preco_do_mercado: ferramentaConferirPrecoDoMercado({
              cliente: contexto.cliente,
              logger: contexto.logger,
            }),
          },
          { maxVoltas: MAX_VOLTAS_DO_ATENDENTE_V18 },
        )
      : await executar(contexto, prompt, entradaSegura, contato, vinculos);
  } catch (erro) {
    // Na releitura do caderno, o que faria a IA passar a conversa devolve o aviso aos
    // admins (o cliente já ouviu o "Vou verificar"). O erro passageiro tenta de novo.
    if (
      doCaderno !== null &&
      (erro instanceof ChamadaBloqueadaError ||
        erro instanceof OrcamentoEsgotadoError ||
        erro instanceof RespostaIlegivelError ||
        erro instanceof TetoDoLacoError ||
        (erro instanceof ErroDoModelo && !erro.transitorio))
    ) {
      return devolverOAviso(
        contexto,
        doCaderno,
        erro instanceof OrcamentoEsgotadoError ? 'sem_orcamento' : 'a_ia_nao_conseguiu_ler',
        null,
        false,
        erro instanceof ChamadaBloqueadaError ? erro.aiRunId : null,
        null,
      );
    }
    if (erro instanceof ChamadaBloqueadaError) {
      return passarParaGente(
        contexto,
        payload.conversation_id,
        payload.message_id,
        'a conversa tem um dado pessoal (telefone, e-mail ou @) que não pode ir para a IA',
        erro.aiRunId,
      );
    }
    if (erro instanceof OrcamentoEsgotadoError) {
      return passarParaGente(
        contexto,
        payload.conversation_id,
        payload.message_id,
        'o orçamento de IA do mês chegou ao limite',
        null,
      );
    }
    if (
      erro instanceof RespostaIlegivelError ||
      erro instanceof TetoDoLacoError ||
      (erro instanceof ErroDoModelo && !erro.transitorio)
    ) {
      return passarParaGente(
        contexto,
        payload.conversation_id,
        payload.message_id,
        'a IA não conseguiu escrever a resposta',
        null,
      );
    }
    throw erro;
  }

  const saida = executada.saida;
  const escrito = semOCalendlyNoTexto(
    soOPrimeiroNome(limparTexto(reidratar(saida.mensagem, executada.mapa)), contato.nome),
  );
  // "Pelo que está escrito, ..." (29/12/2026): o cliente recebe o fato, não de onde ele veio.
  const texto = semAFonte(escrito);
  if (texto !== escrito) {
    contexto.logger.info('a fala dizia de onde veio o fato: a menção saiu', {
      conversation_id: payload.conversation_id,
      ai_run_id: executada.aiRunId,
    });
  }
  const comum = {
    p_conversation_id: payload.conversation_id,
    p_em_resposta_a: payload.message_id,
    p_ai_run_id: executada.aiRunId,
    p_prompt_version: executada.promptVersion,
  };
  // A vantagem que o modelo disse no motivo ("Vantagem: TE0001 (a)"), pela chave do banco:
  // é o que mais tarde mede o que aquece o cliente. Só quando o bloco foi ao modelo.
  const vantagemUsada =
    mercado === null || mercado.vantagens.length === 0 ? null : vantagemDoMotivo(saida.motivo, mercado.vantagens);
  const detalhes = {
    motivo: limparTexto(reidratar(saida.motivo, executada.mapa)),
    confianca: saida.confianca,
    modelo: prompt.modelo,
    base: base.versao ?? null,
    ...(mercado === null || mercado.vantagens.length === 0
      ? {}
      : {
          mercado: {
            vantagens_no_bloco: mercado.vantagens.length,
            imoveis_no_bloco: new Set(mercado.vantagens.map((v) => v.codigo)).size,
            descartadas: mercado.descartadas.length,
            usada:
              vantagemUsada === null
                ? null
                : { imovel: vantagemUsada.codigo, letra: vantagemUsada.letra, chave: vantagemUsada.id },
          },
        }),
  };

  // "Já coloquei no caderno" (08/12/2026): a resposta vai pela porta do aviso, e só se
  // disser alguma coisa além de "vou verificar". O que o caderno não respondeu volta
  // aos admins, sem mensagem ao cliente.
  if (doCaderno !== null) {
    const pedida = saida.acao === 'responder' && 'decisao' in saida ? saida.decisao : null;
    const decisao =
      pedida === null || pedida === undefined
        ? null
        : prepararDecisao(pedida, {
            limpar: (t) => limparTexto(reidratar(t, executada.mapa)),
            falasDoCliente: (e.mensagens ?? []).filter((m) => m.de === 'cliente').map((m) => m.texto ?? ''),
            contexto: (e.mensagens ?? []).map((m) => m.texto ?? ''),
          });
    const fala = saida.acao === 'responder' ? texto : '';
    const diz = fala !== '' && !falaDaDecisao(fala, 'pergunta').trocada && dizAlgoAlemDeVerificar(fala);
    let respondeu = false;
    let recusa: string | null = null;
    if (diz) {
      const r = await rpc(contexto, 'ia_atendente_responder_do_caderno', {
        p_decisao_id: doCaderno,
        p_texto: fala,
        p_parte: decisao !== null,
        p_detalhes: detalhes,
        p_ai_run_id: executada.aiRunId,
        p_prompt_version: executada.promptVersion,
      });
      respondeu = r.ok === true;
      recusa = respondeu ? null : String(r.motivo ?? 'recusada');
      // A equipe ou o cliente seguiram a conversa enquanto a IA lia: nem resposta, nem aviso.
      if (recusa !== null && TRAVAS_DO_CADERNO.has(recusa)) {
        return {
          feito: false,
          motivo: recusa,
          aiRunId: executada.aiRunId,
          custoUsd: executada.custoUsd,
          detalhes: { acao: saida.acao, do_caderno: doCaderno },
        };
      }
    }
    if (respondeu && decisao === null) {
      contexto.logger.info('a IA respondeu com o caderno', {
        conversation_id: payload.conversation_id,
        do_caderno: doCaderno,
        custo_usd: executada.custoUsd,
      });
      return {
        feito: true,
        motivo: 'respondeu',
        aiRunId: executada.aiRunId,
        custoUsd: executada.custoUsd,
        detalhes: { acao: saida.acao, do_caderno: doCaderno, parte: false },
      };
    }
    const porque = respondeu
      ? 'so_parte_no_caderno'
      : recusa !== null
        ? `nao_saiu:${recusa}`
        : saida.acao === 'responder'
          ? 'sem_resposta_no_caderno'
          : `a_ia_quis:${saida.acao}`;
    const devolvido = await devolverOAviso(
      contexto,
      doCaderno,
      porque,
      decisao,
      respondeu,
      executada.aiRunId,
      executada.promptVersion,
    );
    return { ...devolvido, custoUsd: executada.custoUsd };
  }

  // A resposta ao convite de ofertas por e-mail (v6, 17/11/2026): fica registrada antes
  // da resposta, com a mensagem do cliente como prova. Falha aqui não derruba a resposta:
  // o pior caso é a IA convidar de novo numa próxima conversa.
  if (saida.ofertasPorEmail !== null) {
    await rpc(contexto, 'ia_atendente_ofertas_por_email', {
      p_conversation_id: payload.conversation_id,
      p_message_id: payload.message_id,
      p_aceita: saida.ofertasPorEmail === 'aceitou',
    }).catch((erro: unknown) =>
      contexto.logger.warn('não deu para registrar a resposta às ofertas por e-mail', {
        conversa: payload.conversation_id,
        erro: erro instanceof Error ? erro.message : String(erro),
      }),
    );
  }

  // O treino: o que a equipe ensinou vai para o caderno antes da resposta, para a
  // próxima mensagem já ler.
  let anotadas = 0;
  if (e.treino === true && saida.anotacoes.length > 0) {
    anotadas = await rpc<number>(contexto, 'ia_atendente_anotar', {
      p_conversation_id: payload.conversation_id,
      p_message_id: payload.message_id,
      p_textos: saida.anotacoes.map((a) => limparTexto(reidratar(a, executada.mapa))),
    });
  }

  // O treino também ensina de qual anúncio é uma foto.
  let fotosEnsinadas = 0;
  if (e.treino === true && saida.fotosEnsinadas.length > 0) {
    fotosEnsinadas = await ensinarFotos(
      contexto,
      payload.conversation_id,
      saida.fotosEnsinadas.map((f) => ({ messageId: rotulos.get(f.messageId), codigo: f.imovelCodigo })),
    );
  }

  let resultado: Record<string, unknown>;
  // O que de fato saiu: na recusa do imóvel, a ação do modelo era o link e o que saiu
  // foi a pergunta.
  let feita: string = saida.acao;
  // A foto para confirmar o imóvel (v8): preparada no "responder", e se saiu.
  let foto: FotoPreparada | null = null;
  let fotoSaiu = false;
  // As fotos do imóvel (v13): preparadas no "responder", antes do texto, e se saíram.
  let fotos: FotosPreparadas | null = null;
  let fotosSairam = false;
  // O pedido de visita (v9): gravado depois da passagem, para os admins aprovarem.
  let pedidoDeVisita: { codigo: string; gravado: boolean; motivo: string | null } | null = null;
  // O aviso de decisão (v10): gravado depois da fala "vou verificar", para os admins.
  let pedidoDeDecisao: {
    tipo: string;
    gravado: boolean;
    sugestoes: number;
    ajustes: readonly string[];
    fraseTrocada: boolean;
    motivo: string | null;
  } | null = null;
  switch (saida.acao) {
    case 'nao_responder': {
      await rpc(contexto, 'ia_atendente_registrar_silencio', {
        ...comum,
        p_motivo: detalhes.motivo,
        p_detalhes: detalhes,
      });
      resultado = { ok: true, motivo: 'nao_respondeu' };
      break;
    }
    case 'passar_para_corretor': {
      resultado = await rpc(contexto, 'ia_atendente_passar', {
        ...comum,
        p_texto: texto === '' ? null : texto,
        p_motivo: detalhes.motivo,
      });
      // O pedido de visita (v9, 24/11/2026): o cliente disse o dia da visita presencial.
      // A mensagem já saiu e a conversa já é da equipe; o pedido vai aos admins (aviso no
      // CRM e no celular), e um deles aprova, propõe outro dia ou recusa. Falha aqui não
      // desfaz a passagem: a equipe já tem a conversa e o motivo.
      const visita = 'visita' in saida ? saida.visita : null;
      if (resultado.ok === true && visita !== null) {
        const comoDisse = limparTexto(reidratar(visita.comoDisse, executada.mapa)) || null;
        // A hora exata que o cliente pediu ("sábado às 10h"), das palavras dele (25/11/2026).
        // Só vai quando existe: a porta antiga, sem `p_hora`, continua aceitando a chamada.
        const hora = horaDoQueDisse(comoDisse);
        const r = await rpc(contexto, 'ia_atendente_pedir_visita', {
          p_conversation_id: payload.conversation_id,
          p_em_resposta_a: payload.message_id,
          p_imovel_codigo: visita.imovelCodigo,
          p_data: visita.data,
          p_periodo: visita.periodo,
          p_como_disse: comoDisse,
          p_ai_run_id: executada.aiRunId,
          p_prompt_version: executada.promptVersion,
          ...(hora === null ? {} : { p_hora: hora }),
        }).catch((erro: unknown) => ({ ok: false, motivo: erro instanceof Error ? erro.message : String(erro) }));
        pedidoDeVisita = {
          codigo: visita.imovelCodigo,
          gravado: r.ok === true,
          motivo: r.ok === true ? null : String(r.motivo ?? 'recusado'),
        };
        if (r.ok === true) feita = 'pediu_a_visita';
        else {
          contexto.logger.warn('o pedido de visita não foi gravado (a conversa já passou para a equipe)', {
            conversa: payload.conversation_id,
            codigo: visita.imovelCodigo,
            motivo: pedidoDeVisita.motivo,
          });
        }
      }
      break;
    }
    case 'enviar_link_da_agenda': {
      if (saida.agenda === null) {
        return passarParaGente(
          contexto,
          payload.conversation_id,
          payload.message_id,
          `o cliente quer marcar uma visita ou conversa, e a IA não disse se é visita ou reunião (${detalhes.motivo})`,
          executada.aiRunId,
        );
      }
      const { tipo } = saida.agenda;
      // A trava da visita (v5, 12/11/2026): o link da agenda é só de reunião online. Se o
      // modelo pedir o link de uma visita mesmo assim (o tipo "visita", um imóvel na
      // reunião ou "visita" no texto), não sai link nenhum: o cliente recebe a frase da
      // visita, e a conversa vai para uma pessoa. O motivo é da trava, e não do modelo,
      // que o escreveu achando que o link sairia. Voltar à v4 é tirar este bloco junto
      // com o import.
      if (eLinkDeVisita(saida.agenda, saida.mensagem)) {
        const codigo = saida.agenda.imovelCodigo?.trim() || 'imóvel não informado';
        resultado = await rpc(contexto, 'ia_atendente_passar', {
          ...comum,
          p_texto: FRASE_DA_VISITA,
          p_motivo: `Visita: ${codigo} · combinar o dia e o horário com o cliente`,
        });
        feita = 'passou_a_visita';
        break;
      }
      // Daqui em diante é a reunião, e nela o imóvel não vai: um código que o modelo pôs
      // ali faria o banco recusar por "imóvel desconhecido" uma conversa que não precisa
      // de imóvel.
      const imovelCodigo = null;
      const agenda = { tipo, imovelCodigo };
      try {
        resultado = await rpc(contexto, 'ia_atendente_enviar_link', {
          ...comum,
          p_tipo: tipo,
          p_imovel_codigo: imovelCodigo,
          p_texto: textoParaOLink(texto, tipo),
        });
      } catch (erro) {
        if (!funcaoQueNaoExiste(erro)) throw erro;
        return passarParaGente(
          contexto,
          payload.conversation_id,
          payload.message_id,
          'o cliente quer marcar uma conversa, e o banco ainda não manda o link da agenda (ia_atendente_enviar_link)',
          executada.aiRunId,
        );
      }
      if (resultado.ok === true) break;
      const recusa = String(resultado.motivo ?? 'recusado');
      // Sem o imóvel não há link de visita: a IA pergunta qual, em vez de calar. Era da
      // visita pelo link (v3 e v4); desde a v5 só a reunião chega ao banco do link, e ela
      // não tem essas recusas. O caminho fica para quem voltar à v4.
      if (RECUSAS_QUE_PERGUNTAM_O_IMOVEL.has(recusa)) {
        resultado = await rpc(contexto, 'ia_atendente_responder', {
          ...comum,
          p_texto: perguntaDoImovel(recusa),
          p_detalhes: { ...detalhes, agenda: { ...agenda, recusa } },
        });
        feita = 'perguntou_o_imovel';
        break;
      }
      if (!TRAVAS_DE_SEMPRE.has(recusa)) {
        return passarParaGente(
          contexto,
          payload.conversation_id,
          payload.message_id,
          `o cliente quer marcar uma conversa, e a IA não conseguiu mandar o link da agenda (${recusa})`,
          executada.aiRunId,
        );
      }
      break;
    }
    case 'responder':
    default: {
      // O aviso de decisão (v10, 25/11/2026): a resposta é da Imova. A IA não passa a
      // conversa: diz que vai verificar (nunca "à equipe": a frase segura entra no lugar) e
      // a decisão vai aos admins depois que a fala sair.
      const pedida = 'decisao' in saida ? saida.decisao : null;
      let decisao: DecisaoPreparada | null = null;
      let fala = texto;
      let fraseTrocada = false;
      if (pedida !== null) {
        decisao = prepararDecisao(pedida, {
          limpar: (t) => limparTexto(reidratar(t, executada.mapa)),
          falasDoCliente: (e.mensagens ?? []).filter((m) => m.de === 'cliente').map((m) => m.texto ?? ''),
          contexto: (e.mensagens ?? []).map((m) => m.texto ?? ''),
        });
        const conferida = falaDaDecisao(texto, decisao.tipo);
        fala = conferida.texto;
        fraseTrocada = conferida.trocada;
      }
      if (fala === '') {
        return passarParaGente(
          contexto,
          payload.conversation_id,
          payload.message_id,
          'a IA devolveu uma resposta vazia',
          executada.aiRunId,
        );
      }
      // As fotos do imóvel (v13, 08/12/2026): copiadas antes do texto. O texto diz que
      // seguem as fotos; se elas não podem sair (imóvel fora da lista, o Storage falhou),
      // o texto não sai e a conversa vai para a equipe, como a nota 2 f manda. Se já foram
      // nesta conversa, o texto sai como está (até a v13 a IA não pedia de novo; desde
      // 14/12/2026, 20261214190000, o banco nunca diz que já foram e as fotos vão de novo).
      const pedidoDeFotos = 'fotosDoImovel' in saida ? saida.fotosDoImovel : null;
      // As fotos resumidas (v19, 21/12/2026): as principais primeiro, as outras se ele pedir.
      const quaisFotos = 'fotosQuais' in saida ? saida.fotosQuais : null;
      if (pedidoDeFotos !== null) {
        fotos = await prepararFotosDoImovel(contexto, payload.conversation_id, pedidoDeFotos, quaisFotos);
        if (!fotos.pronta && fotos.motivo !== 'ja_mandadas') {
          return passarParaGente(
            contexto,
            payload.conversation_id,
            payload.message_id,
            `fotos: o cliente pediu as fotos de ${fotos.codigo}, e elas não puderam sair (${fotos.motivo})`,
            executada.aiRunId,
          );
        }
      }
      // A foto para confirmar o imóvel (v8, 24/11/2026): preparada antes, para a
      // legenda ir no texto quando a foto não puder sair; mandada logo depois do texto.
      // Com as fotos do imóvel, a de capa não vai (seria a mesma).
      const pedidoDeFoto =
        pedidoDeFotos === null && 'fotoParaConfirmar' in saida ? saida.fotoParaConfirmar : null;
      if (pedidoDeFoto !== null) {
        foto = await prepararFotoDoImovel(
          contexto,
          payload.conversation_id,
          {
            imovelCodigo: pedidoDeFoto.imovelCodigo,
            legenda: semOCalendlyNoTexto(limparTexto(reidratar(pedidoDeFoto.legenda, executada.mapa))),
          },
          e.mensagens ?? [],
        );
      }
      const textoQueSai = foto !== null && !foto.pronta ? textoComALegenda(fala, foto.legenda) : fala;
      // A chave é `foto_pedida`, nunca `foto`: a porta da foto no banco reconhece o registro da
      // PRÓPRIA foto por `detalhes ? 'foto'`, e com essa chave no texto ela recusava a foto com
      // "sem_texto_antes" (1º teste real, conversa do Janio, 24/11/2026 17h28).
      // As fotos do imóvel: `fotos_pedidas`, pelo mesmo motivo (a porta das fotos reconhece as
      // linhas delas por `detalhes ? 'foto'`).
      const detalhesComFoto = {
        ...detalhes,
        ...(foto === null ? {} : { foto_pedida: { codigo: foto.codigo, pronta: foto.pronta } }),
        ...(fotos === null
          ? {}
          : {
              fotos_pedidas: {
                codigo: fotos.codigo,
                de: fotos.fotosDe,
                pronta: fotos.pronta,
                ...(fotos.pronta
                  ? { quantas: fotos.caminhos.length, quais: fotos.quais, do_anuncio: fotos.doAnuncio }
                  : { motivo: fotos.motivo }),
              },
            }),
      };
      resultado = await rpc(contexto, 'ia_atendente_responder', {
        ...comum,
        p_texto: textoQueSai,
        p_detalhes:
          decisao === null ? detalhesComFoto : { ...detalhesComFoto, decisao_pedida: decisao.tipo },
      });
      if (resultado.ok === true && decisao !== null) {
        const r = await rpc(contexto, 'ia_atendente_pedir_decisao', {
          p_conversation_id: payload.conversation_id,
          p_em_resposta_a: payload.message_id,
          p_tipo: decisao.tipo,
          p_pergunta: decisao.pergunta,
          p_imovel_codigo: decisao.imovelCodigo,
          p_valor_proposto: decisao.valorProposto,
          p_sugestoes: decisao.sugestoes,
          p_resposta_da_ia: textoQueSai,
          p_ai_run_id: executada.aiRunId,
          p_prompt_version: executada.promptVersion,
        }).catch((erro: unknown) => ({ ok: false, motivo: erro instanceof Error ? erro.message : String(erro) }));
        pedidoDeDecisao = {
          tipo: decisao.tipo,
          gravado: r.ok === true,
          sugestoes: decisao.sugestoes.length,
          ajustes: decisao.ajustes,
          fraseTrocada,
          motivo: r.ok === true ? null : String(r.motivo ?? 'recusado'),
        };
        if (r.ok === true) feita = 'pediu_decisao';
        else {
          // A fala já saiu ("vou verificar"): sem a decisão gravada, ninguém responde. A
          // conversa vai para uma pessoa, com o motivo.
          contexto.logger.warn('a decisão não foi gravada: a conversa vai para a equipe', {
            conversa: payload.conversation_id,
            motivo: pedidoDeDecisao.motivo,
          });
          await rpc(contexto, 'ia_atendente_passar', {
            ...comum,
            p_em_resposta_a: null,
            p_texto: null,
            p_motivo: `A IA disse que ia verificar e não conseguiu pedir a decisão aos admins: ${detalhes.motivo}`,
          }).catch(() => undefined);
        }
      }
      if (resultado.ok === true && foto !== null && foto.pronta) {
        const r = await rpc(contexto, 'ia_atendente_mostrar_foto', {
          p_conversation_id: payload.conversation_id,
          p_em_resposta_a: payload.message_id,
          p_imovel_codigo: foto.codigo,
          p_media_path: foto.caminho,
          p_legenda: foto.legenda,
          p_detalhes: { motivo: detalhes.motivo },
          p_ai_run_id: executada.aiRunId,
          p_prompt_version: executada.promptVersion,
        }).catch((erro: unknown) => ({ ok: false, motivo: erro instanceof Error ? erro.message : String(erro) }));
        fotoSaiu = r.ok === true;
        if (fotoSaiu) feita = 'respondeu_com_foto';
        else {
          contexto.logger.warn('a foto do imóvel não saiu depois do texto', {
            conversa: payload.conversation_id,
            codigo: foto.codigo,
            motivo: r.motivo ?? null,
          });
        }
      } else if (foto !== null && !foto.pronta) {
        contexto.logger.info('a foto do imóvel não foi preparada: a pergunta foi no texto', {
          conversa: payload.conversation_id,
          codigo: foto.codigo,
          motivo: foto.motivo,
        });
      }
      if (fotos !== null && fotos.pronta) {
        const preparadas = fotos;
        const r =
          resultado.ok === true
            ? await rpc(contexto, 'ia_atendente_mandar_fotos', {
                p_conversation_id: payload.conversation_id,
                p_em_resposta_a: payload.message_id,
                p_imovel_codigo: preparadas.codigo,
                p_caminhos: preparadas.caminhos,
                p_detalhes: { motivo: detalhes.motivo, quais: preparadas.quais, do_anuncio: preparadas.doAnuncio },
                p_ai_run_id: executada.aiRunId,
                p_prompt_version: executada.promptVersion,
              }).catch((erro: unknown) => ({ ok: false, motivo: erro instanceof Error ? erro.message : String(erro) }))
            : { ok: false, motivo: 'o texto não saiu' };
        fotosSairam = r.ok === true;
        if (fotosSairam) feita = 'respondeu_com_fotos';
        else {
          await apagarCopias(contexto, preparadas.caminhos);
          if (resultado.ok === true)
            contexto.logger.warn('as fotos do imóvel não saíram depois do texto', {
              conversa: payload.conversation_id,
              codigo: preparadas.codigo,
              motivo: r.motivo ?? null,
            });
        }
      } else if (fotos !== null && !fotos.pronta) {
        contexto.logger.info('as fotos do imóvel já tinham ido nesta conversa: só o texto saiu', {
          conversa: payload.conversation_id,
          codigo: fotos.codigo,
          motivo: fotos.motivo,
        });
      }
      break;
    }
  }

  contexto.logger.info('a IA que atende decidiu', {
    conversation_id: payload.conversation_id,
    acao: saida.acao,
    feita,
    ok: resultado.ok === true,
    motivo: resultado.motivo ?? null,
    treino: e.treino === true,
    anotadas,
    fotos_ensinadas: fotosEnsinadas,
    foto: foto === null ? null : { codigo: foto.codigo, saiu: fotoSaiu, motivo: foto.pronta ? null : foto.motivo },
    fotos:
      fotos === null
        ? null
        : { codigo: fotos.codigo, de: fotos.fotosDe, saiu: fotosSairam, motivo: fotos.pronta ? null : fotos.motivo },
    visita: pedidoDeVisita,
    decisao: pedidoDeDecisao,
    confianca: saida.confianca,
    custo_usd: executada.custoUsd,
    vantagens_no_bloco: mercado?.vantagens.length ?? 0,
    vantagem_usada: vantagemUsada?.id ?? null,
  });
  return {
    feito: resultado.ok === true,
    motivo: resultado.ok === true ? feita : String(resultado.motivo ?? 'recusado'),
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: {
      acao: saida.acao,
      anotadas,
      fotosEnsinadas,
      ...(saida.agenda === null ? {} : { agenda: saida.agenda }),
      ...(foto === null ? {} : { foto: { codigo: foto.codigo, saiu: fotoSaiu } }),
      ...(fotos === null ? {} : { fotos: { codigo: fotos.codigo, de: fotos.fotosDe, saiu: fotosSairam } }),
      ...(pedidoDeVisita === null ? {} : { visita: pedidoDeVisita }),
      ...(pedidoDeDecisao === null ? {} : { decisao: pedidoDeDecisao }),
    },
  };
}
