import * as z from 'zod';
import type { Json, MsgStatus } from '@komune/schema';
import {
  FICHAS,
  type CodigoDeBloqueio,
  type FichaDaIntencao,
  type Intencao,
  type Responde,
} from '@komune/prompts';

import { EMPRESA } from '@/lib/empresa';

import { lerConteudo } from './conteudo';
import { completarFio } from './fio-completo';

import {
  ROTULO_ENTREGA,
  type EstadoDaJanela,
  type EstadoDoRascunho,
  type FioDaConversa,
  type MensagemDoFio,
  type OrigemDaMensagem,
  type RascunhoDaIa,
  type TipoDeRascunho,
  type VereditoDoValidador,
} from './tipos';

/**
 * A parte do inbox que é conta, e não desenho: a janela de 24 h, o estado de
 * entrega, o veredito do validador e a intenção que a IA devolveu.
 *
 * Fica separada dos componentes porque é o que decide o que a Heloísa PODE fazer
 * — responder livremente ou só por modelo, aprovar ou não —, e isso precisa ser
 * testável sem navegador (`mensagens.test.ts`).
 *
 * ===========================================================================
 * A BIBLIOTECA DE PROMPTS É A FONTE, NÃO UMA CÓPIA
 * ===========================================================================
 * As 25 intenções do R08 e os oito códigos do validador de promessas já existem
 * em `packages/prompts`, versionados e com evals. Esta tela os IMPORTA de lá.
 * Não é preciosismo: `Record<Intencao, string>` e `Record<CodigoDeBloqueio,
 * string>` são checados pelo compilador, então o dia em que alguém acrescentar
 * uma intenção ou um código de bloqueio ao pacote, esta tela fica VERMELHA no
 * `typecheck` até ganhar a frase em português. Uma cópia local ficaria calada e
 * mostraria o código cru (`PEDIU_TAXA_PRECO`) para quem está na rua.
 *
 * O que NÃO vem de lá é o texto em pt-BR: o pacote fala em códigos porque é ele
 * que conversa com o modelo. Quem conversa com gente é esta tela.
 */

// ---------------------------------------------------------------------------
// As linhas cruas, como saem do PostgREST
// ---------------------------------------------------------------------------

export type FioCru = {
  id: string;
  organization_id: string | null;
  contact_id: string | null;
  channel: string;
  peer_phone_e164: string;
  peer_nome: string | null;
  business_number: string;
  arquivada_em: string | null;
  arquivada_por: string | null;
  assignee_id: string;
  setor_id: number | null;
  status: string;
  bot_paused: boolean;
  last_message_at: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  window_expires_at: string | null;
  unread_count: number;
  ai_summary: string | null;
  ai_intent: string | null;
  ai_confidence: number | null;
  /** Bloqueada no CRM (27/10/2026) e o que a Meta respondeu ao pedido. */
  bloqueada_em?: string | null;
  bloqueada_por?: string | null;
  bloqueio_na_meta?: string | null;
  bloqueio_erro?: string | null;
};

export type MensagemCrua = {
  id: string;
  conversation_id: string;
  organization_id: string | null;
  direction: string;
  type: string;
  status: string;
  body: string | null;
  media_path: string | null;
  media_mime: string | null;
  /** O tipo como a Meta o mandou, quando difere de `type` (desde 07/10/2026). */
  tipo_na_meta?: string | null;
  transcript: string | null;
  template_id: number | null;
  draft_id: string | null;
  author_kind: string;
  sent_by: string | null;
  approved_by: string | null;
  is_first_contact: boolean;
  business_initiated: boolean;
  optout_confirmation: boolean;
  origin: string;
  error_code: string | null;
  error_detail: string | null;
  created_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
  // O WhatsApp completo (27/10/2026). Opcionais: a consulta que não os pede
  // (e as linhas dos testes de antes) continua valendo.
  wa_message_id?: string | null;
  responde_a?: string | null;
  responde_a_wamid?: string | null;
  reage_a?: string | null;
  reage_a_wamid?: string | null;
  corrige_a?: string | null;
  encaminhada?: boolean | null;
  encaminhada_de?: string | null;
  conteudo?: Json | null;
  media_nome?: string | null;
  apagada_em?: string | null;
  apagada_por?: string | null;
  apagada_pelo_contato_em?: string | null;
  editada_pelo_contato_em?: string | null;
  ouvida_em?: string | null;
};

export type RascunhoCru = {
  id: string;
  organization_id: string;
  conversation_id: string | null;
  kind: string;
  status: string;
  proposed_body: string;
  proposed_claims: Json;
  validator: Json;
  prompt_version: string | null;
  final_body: string | null;
  foi_editado: boolean | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  discard_reason: string | null;
  created_at: string;
  expires_at: string;
};

// ---------------------------------------------------------------------------
// A janela de 24 h (R04 §2.1) — o relógio que decide o que pode sair
// ---------------------------------------------------------------------------

/**
 * Abaixo disto a janela vira contagem regressiva na tela, com o dígito em mono.
 *
 * Uma hora é o número da Meta lido pelo lado de quem trabalha: dentro dela ainda
 * dá para escrever, ligar, gravar um áudio e mandar. Acima dela o aviso viraria
 * ruído — "faltam 19 horas" não muda o que ninguém faz agora.
 */
export const JANELA_APERTADA_MIN = 60;

/**
 * O estado da janela a partir de `conversations.window_expires_at`, que o banco
 * deriva de `last_inbound_at` e ninguém escreve à mão.
 *
 * `nunca` não é o mesmo que `fechada`, e a diferença é a coisa mais importante
 * deste arquivo: com quem nunca escreveu para a gente não existe janela nenhuma.
 * Escrever "fechada" ali sugeriria que um dia ela esteve aberta, e mandaria a
 * Heloísa procurar no histórico uma resposta que nunca houve.
 */
export function estadoDaJanela(
  janelaExpiraEm: string | null,
  agora: Date = new Date(),
): EstadoDaJanela {
  if (!janelaExpiraEm) return { situacao: 'nunca' };
  const fim = new Date(janelaExpiraEm).getTime();
  const diffMin = Math.floor((fim - agora.getTime()) / 60_000);
  if (diffMin > 0) return { situacao: 'aberta', expiraEm: janelaExpiraEm, restanteMin: diffMin };
  return { situacao: 'fechada', expirouEm: janelaExpiraEm, fechadaHaMin: Math.max(0, -diffMin) };
}

/** Dentro da janela, texto e áudio são livres e gratuitos (R04 §2.1). */
export function podeEscreverLivre(estado: EstadoDaJanela): boolean {
  return estado.situacao === 'aberta';
}

/** "3 h 12 min", "47 min", "2 dias" — dígito separado da palavra, como o resto da casa. */
export function duracaoLonga(minutos: number): { numero: string; unidade: string }[] {
  const min = Math.max(0, minutos);
  if (min < 60) return [{ numero: String(min), unidade: ' min' }];
  if (min < 24 * 60) {
    const horas = Math.floor(min / 60);
    const resto = min % 60;
    const partes = [{ numero: String(horas), unidade: horas === 1 ? ' hora' : ' horas' }];
    if (resto > 0) partes.push({ numero: String(resto), unidade: ' min' });
    return partes;
  }
  const dias = Math.floor(min / (24 * 60));
  return [{ numero: String(dias), unidade: dias === 1 ? ' dia' : ' dias' }];
}

/** A mesma duração em uma unidade só, para caber numa linha de lista de 20rem. */
export function tempoCurto(minutos: number): { numero: string; unidade: string } {
  const min = Math.max(0, minutos);
  if (min < 60) return { numero: String(min), unidade: ' min' };
  if (min < 24 * 60) return { numero: String(Math.floor(min / 60)), unidade: ' h' };
  const dias = Math.floor(min / (24 * 60));
  return { numero: String(dias), unidade: dias === 1 ? ' dia' : ' dias' };
}

// ---------------------------------------------------------------------------
// O estado de entrega
// ---------------------------------------------------------------------------

/**
 * O tom da linha de entrega. Não é cor: a cromia desta interface pertence à
 * escala térmica. É peso de fonte e ícone.
 */
export type TomDaEntrega = 'normal' | 'espera' | 'falha';

export type Entrega = {
  rotulo: string;
  /** A frase honesta embaixo do rótulo; `null` quando o rótulo já basta. */
  detalhe: string | null;
  tom: TomDaEntrega;
};

// A assinatura do texto livre (`*Nome:*` na primeira linha) mora em `conteudo.ts`
// desde 27/10/2026: o resumo da citação também a tira.
export { separarAssinatura } from './conteudo';

/**
 * O QUE A META QUIS DIZER, em português.
 *
 * A recusa chega como um código e uma frase em inglês ("Message undeliverable"),
 * que na tela não explica nada a quem só quer saber se precisa ligar. Aqui ficam
 * os códigos que a gente de fato vê, com a causa provável e o que fazer. O que
 * não estiver na lista continua aparecendo como veio, com o código junto: mentir
 * sobre a causa é pior que mostrar o texto cru.
 *
 * Referência: códigos de erro da Cloud API (Meta). O 131026 é o que mais aparece
 * e é o mais mal explicado: ele NÃO quer dizer "número errado" — quer dizer que
 * aquele número não pode receber mensagem da API, e as causas são várias.
 */
const RECADO_DO_ERRO: Record<string, string> = {
  '131026':
    'o WhatsApp não entregou: este número não recebe mensagem pela API. Pode não ter WhatsApp, ser um número que também é de API (dois números de API não se falam) ou estar com o app muito antigo. Confira o número e, se estiver certo, fale por ligação.',
  '131047':
    'passou de 24 h desde a última mensagem da pessoa: fora da janela só sai modelo aprovado.',
  '131048': 'o WhatsApp segurou o envio para este número (limite de qualidade). Tente mais tarde.',
  '131049': 'o WhatsApp entregou marketing demais para esta pessoa hoje e segurou esta mensagem.',
  '130472': 'a pessoa está fora do experimento de marketing da Meta neste período.',
  '132000': 'o modelo tem um número de variáveis diferente do que a Meta aprovou.',
  '132001': 'este modelo não existe mais na Meta, ou está com outro nome.',
  '132005': 'o texto do modelo passou do tamanho que a Meta aceita.',
  '131031': `a conta do WhatsApp da ${EMPRESA.nome} está bloqueada ou restrita na Meta.`,
  '133010': `o número da ${EMPRESA.nome} não está registrado na Cloud API.`,
};

/** A frase da recusa: a nossa quando o código é conhecido, a da Meta quando não é. */
export function recadoDoErro(codigo: string | null, detalhe: string | null): string | null {
  const conhecido = codigo ? RECADO_DO_ERRO[codigo] : null;
  if (conhecido) return conhecido;
  if (detalhe && codigo) return `${detalhe} (código ${codigo})`;
  return detalhe ?? codigo;
}

/**
 * O que a pessoa precisa saber sobre esta mensagem ter chegado (ou não).
 *
 * O caso que exige texto, e não só um ícone, é `queued`. Com o envio rodando, a
 * fila dura segundos; quando dura mais, o worker escreve o PORQUÊ na linha
 * (`error_detail`: fora do horário, teto do número) e é isso que aparece. Um
 * relógio cinza sem legenda deixaria quem mandou achando que a mensagem saiu. O
 * aviso do topo da tela é que conta se o envio está parado; aqui só é preciso
 * não mentir.
 */
export function entregaDaMensagem(m: MensagemDoFio): Entrega {
  if (m.entrada) {
    return {
      rotulo: m.status === 'read' ? 'lida por você' : 'recebida',
      detalhe: null,
      tom: 'normal',
    };
  }
  switch (m.status) {
    case 'queued':
      return {
        rotulo: ROTULO_ENTREGA.queued,
        detalhe: m.erroDetalhe
          ? `ainda não saiu: ${recadoDoErro(m.erroCodigo, m.erroDetalhe)}`
          : 'ainda não saiu: sai em instantes, quando o envio processar a fila',
        tom: 'espera',
      };
    case 'failed':
      return {
        rotulo: ROTULO_ENTREGA.failed,
        detalhe: recadoDoErro(m.erroCodigo, m.erroDetalhe),
        tom: 'falha',
      };
    case 'sent':
      return { rotulo: ROTULO_ENTREGA.sent, detalhe: null, tom: 'normal' };
    case 'delivered':
      return { rotulo: ROTULO_ENTREGA.delivered, detalhe: null, tom: 'normal' };
    case 'read':
      return { rotulo: ROTULO_ENTREGA.read, detalhe: null, tom: 'normal' };
    default:
      return { rotulo: ROTULO_ENTREGA[m.status], detalhe: null, tom: 'normal' };
  }
}

/** Ordem de progresso da entrega, para o desenho de "quantos passos já andou". */
export const PASSOS_DA_ENTREGA: readonly MsgStatus[] = ['queued', 'sent', 'delivered', 'read'];

// ---------------------------------------------------------------------------
// As 25 intenções do R08, em português
// ---------------------------------------------------------------------------

/**
 * O rótulo humano de cada intenção.
 *
 * `Record<Intencao, string>` de propósito: se `packages/prompts` ganhar uma 26ª
 * intenção, o `typecheck` quebra aqui até alguém escrever a frase. É o oposto de
 * um `switch` com `default: 'Outro'`, que continuaria verde escondendo o código
 * cru na cara de quem está na rua.
 */
export const ROTULO_INTENCAO: Record<Intencao, string> = {
  INTERESSADO: 'demonstrou interesse',
  AUTORIZA_PRE_CADASTRO: 'autorizou o pré-cadastro',
  QUER_SABER_MAIS: 'quer entender melhor',
  PEDIU_TAXA_PRECO: 'perguntou a taxa',
  JA_USO_OUTRO: 'já usa outro canal',
  NAO_TRABALHO_COM_COMISSAO: 'não trabalha com comissão',
  MANDA_MATERIAL: 'pediu material por escrito',
  ME_CHAMA_DEPOIS: 'pediu para falar depois',
  SEM_INTERESSE_SUAVE: 'não tem interesse agora',
  SEM_INTERESSE_FIRME: 'não tem interesse',
  NAO_E_A_PESSOA: 'não é a pessoa certa',
  QUEM_E_VOCE: 'perguntou quem somos',
  E_ROBO: 'perguntou se é robô',
  OPT_OUT: 'pediu para não receber mais',
  HOSTIL: 'reclamou',
  AGENDAMENTO_ACEITO: 'aceitou o horário',
  AGENDAMENTO_CONTRAPROPOSTA: 'propôs outro horário',
  REAGENDAR: 'quer remarcar',
  PEDIU_LIGACAO: 'pediu uma ligação',
  INDICACAO: 'indicou outra pessoa',
  JA_CADASTRADO: 'já se cadastrou',
  PERGUNTA_CONTRATUAL: 'perguntou algo contratual',
  FORA_ESCOPO: 'assunto fora do escopo',
  AMBIGUO: 'mensagem ambígua',
  SILENCIO: 'sem resposta',
};

/** R08 §5.2: quem responde esta intenção. */
export const ROTULO_RESPONDE: Record<Responde, string> = {
  texto_fixo: 'resposta de texto fixo',
  ia: 'rascunho da IA',
  humano: 'uma pessoa responde',
  cadencia: 'o próximo toque da cadência',
};

const POR_INTENCAO = new Map(FICHAS.map((f) => [f.intencao as string, f]));

/**
 * A ficha da intenção que o banco guardou em `conversations.ai_intent`.
 *
 * Devolve `null` quando o texto não é uma das 25 — e é `null` mesmo, não uma
 * ficha inventada: se um dia o classificador gravar um rótulo que este pacote
 * não conhece, a tela precisa dizer "não reconheci", não fingir que entendeu.
 */
export function fichaDaIntencao(bruto: string | null): FichaDaIntencao | null {
  if (!bruto) return null;
  return POR_INTENCAO.get(bruto) ?? null;
}

/**
 * Confiança abaixo disto e a tela avisa: o R08 §5.3 manda escalar para humano
 * com confiança < 0,7 em duas mensagens seguidas. Quem aprova precisa ver o
 * primeiro caso, não o segundo.
 */
export const CONFIANCA_BAIXA = 0.7;

// ---------------------------------------------------------------------------
// O validador de promessas (RF-CON-24)
// ---------------------------------------------------------------------------

/** Cada código do validador, dito para quem vai decidir se manda mesmo assim. */
export const ROTULO_BLOQUEIO: Record<CodigoDeBloqueio, string> = {
  valor_nao_autorizado: 'número, preço ou prazo fora da base',
  palavra_proibida: 'palavra proibida no tom de voz',
  url_fora_da_lista: 'link fora da lista permitida',
  claim_sem_base: 'afirmação sem fato na base de conhecimento',
  financeiro_sem_resposta: 'dúvida de dinheiro fora da FAQ aprovada',
  tamanho: 'passou do tamanho combinado',
  emoji_demais: 'emoji demais',
  caixa_alta: 'caixa alta',
};

const motivoSchema = z.object({
  codigo: z.string(),
  trecho: z.string().default(''),
  explicacao: z.string().default(''),
});

const vereditoSchema = z.union([
  z.object({ situacao: z.literal('aprovado') }),
  z.object({
    situacao: z.literal('substituido'),
    motivos: z.array(motivoSchema).default([]),
  }),
  z.object({
    situacao: z.literal('bloqueado'),
    motivos: z.array(motivoSchema).default([]),
    queda: z.enum(['texto_fixo', 'humano']).nullable().default(null),
  }),
]);

/**
 * Lê `message_drafts.validator` — o veredito como ele saiu de `packages/prompts`.
 *
 * Falha para `sem_registro`, e não para `aprovado`. É a diferença entre "o
 * guardrail rodou e passou" e "ninguém sabe se o guardrail rodou": a segunda
 * merece um aviso na tela, e tratá-la como aprovação seria inventar uma garantia
 * que não existe.
 */
export function lerValidador(valor: Json): VereditoDoValidador {
  const lido = vereditoSchema.safeParse(valor);
  if (!lido.success) return { situacao: 'sem_registro', motivos: [], queda: null };
  const v = lido.data;
  if (v.situacao === 'aprovado') return { situacao: 'aprovado', motivos: [], queda: null };
  if (v.situacao === 'substituido') {
    return { situacao: 'substituido', motivos: v.motivos, queda: null };
  }
  return { situacao: 'bloqueado', motivos: v.motivos, queda: v.queda };
}

/** O validador apitou? É a pergunta que decide se a tela mostra o bloco de aviso. */
export function validadorApitou(v: VereditoDoValidador): boolean {
  return (
    v.situacao === 'bloqueado' || v.situacao === 'substituido' || v.situacao === 'sem_registro'
  );
}

// ---------------------------------------------------------------------------
// Das linhas cruas para o que a tela usa
// ---------------------------------------------------------------------------

const ORIGENS: readonly string[] = ['crm', 'echo', 'import'];
const TIPOS_DE_RASCUNHO: readonly string[] = [
  'followup_ligacao',
  'resposta',
  'objecao',
  'onboarding',
  'reativacao',
  'outro',
];
const ESTADOS_DE_RASCUNHO: readonly string[] = [
  'pendente',
  'aprovado',
  'enviado',
  'descartado',
  'expirado',
];
const ESTADOS_DE_FIO: readonly string[] = [
  'aguardando_nos',
  'aguardando_parceiro',
  'robo',
  'resolvida',
];
const TIPOS_DE_MENSAGEM: readonly string[] = [
  'text',
  'audio',
  'image',
  'video',
  'document',
  'template',
  'interactive',
  'reaction',
  'system',
  'location',
  'contacts',
];
const ESTADOS_DE_ENTREGA: readonly string[] = [
  'queued',
  'sent',
  'delivered',
  'read',
  'failed',
  'received',
];
const AUTORES: readonly string[] = ['human', 'bot_fixed', 'bot_ai', 'system'];
const CANAIS: readonly string[] = [
  'whatsapp',
  'instagram',
  'email',
  'phone',
  'presencial',
  'other',
];

/**
 * As linhas cruas viram o fio da tela, e o fio é COMPLETADO (27/10/2026): a
 * reação vira selo embaixo da mensagem reagida, a resposta citada ganha o
 * trecho de quem ela cita, e a original corrigida sabe da correção. Quem faz
 * essas três contas é `completarFio`, que só olha o próprio fio.
 */
export function montarMensagens(
  cruas: MensagemCrua[],
  nomeDaPessoa: Map<string, string>,
): MensagemDoFio[] {
  const fio = cruas
    .map((m): MensagemDoFio => {
      const entrada = m.direction === 'in';
      return {
        id: m.id,
        fioId: m.conversation_id,
        // A mensagem que saiu vale pela hora em que saiu; a que ainda está na
        // fila só tem a hora em que entrou nela, e é essa que a linha usa.
        em: (entrada ? m.created_at : (m.sent_at ?? m.created_at)) || m.created_at,
        entrada,
        tipo: TIPOS_DE_MENSAGEM.includes(m.type) ? (m.type as MensagemDoFio['tipo']) : 'system',
        status: ESTADOS_DE_ENTREGA.includes(m.status)
          ? (m.status as MensagemDoFio['status'])
          : 'queued',
        texto: m.body?.trim() || null,
        midiaCaminho: m.media_path,
        midiaTipo: m.media_mime,
        tipoNaMeta: m.tipo_na_meta?.trim() || null,
        transcricao: m.transcript?.trim() || null,
        autorTipo: AUTORES.includes(m.author_kind)
          ? (m.author_kind as MensagemDoFio['autorTipo'])
          : 'system',
        autor: m.sent_by ? (nomeDaPessoa.get(m.sent_by) ?? null) : null,
        aprovadoPor: m.approved_by ? (nomeDaPessoa.get(m.approved_by) ?? null) : null,
        origem: (ORIGENS.includes(m.origin) ? m.origin : 'crm') as OrigemDaMensagem,
        iniciadaPelaEmpresa: m.business_initiated,
        primeiroContato: m.is_first_contact,
        confirmacaoDeOptout: m.optout_confirmation,
        porModelo: m.template_id !== null || m.type === 'template',
        erroCodigo: m.error_code,
        erroDetalhe: m.error_detail?.trim() || null,
        enviadaEm: m.sent_at,
        entregueEm: m.delivered_at,
        lidaEm: m.read_at,
        falhouEm: m.failed_at,
        criadaEm: m.created_at,
        waId: m.wa_message_id ?? null,
        respondeA: m.responde_a ?? null,
        respondeAWamid: m.responde_a_wamid ?? null,
        reageA: m.reage_a ?? null,
        reageAWamid: m.reage_a_wamid ?? null,
        corrigeA: m.corrige_a ?? null,
        encaminhada: m.encaminhada === true,
        conteudo: lerConteudo(m.conteudo),
        midiaNome: m.media_nome?.trim() || null,
        apagadaEm: m.apagada_em ?? null,
        apagadaPor: m.apagada_por ? (nomeDaPessoa.get(m.apagada_por) ?? null) : null,
        cancelada: m.error_code === 'cancelada',
        apagadaPeloContatoEm: m.apagada_pelo_contato_em ?? null,
        editadaPeloContatoEm: m.editada_pelo_contato_em ?? null,
        ouvidaEm: m.ouvida_em ?? null,
        reacoes: SEM_REACOES,
        citada: null,
        corrigidaPor: null,
      };
    })
    .sort((a, b) => a.em.localeCompare(b.em) || a.id.localeCompare(b.id));
  return completarFio(fio);
}

const SEM_REACOES: MensagemDoFio['reacoes'] = { nossa: null, deles: null };

export function montarFio(cru: FioCru, nomeDaPessoa: Map<string, string>): FioDaConversa {
  return {
    id: cru.id,
    organizacaoId: cru.organization_id,
    canal: (CANAIS.includes(cru.channel) ? cru.channel : 'whatsapp') as FioDaConversa['canal'],
    telefoneParceiro: cru.peer_phone_e164,
    nomeDoPerfil: cru.peer_nome?.trim() || null,
    arquivadaEm: cru.arquivada_em,
    arquivadaPor: cru.arquivada_por ? (nomeDaPessoa.get(cru.arquivada_por) ?? null) : null,
    concluidaSemPessoa: cru.arquivada_em !== null && cru.arquivada_por === null,
    numeroDaEmpresa: cru.business_number,
    responsavelId: cru.assignee_id,
    responsavel: nomeDaPessoa.get(cru.assignee_id) ?? null,
    setorId: cru.setor_id ?? null,
    estado: (ESTADOS_DE_FIO.includes(cru.status)
      ? cru.status
      : 'aguardando_nos') as FioDaConversa['estado'],
    roboPausado: cru.bot_paused,
    naoLidas: cru.unread_count,
    ultimaEm: cru.last_message_at,
    ultimaEntradaEm: cru.last_inbound_at,
    ultimaSaidaEm: cru.last_outbound_at,
    janelaExpiraEm: cru.window_expires_at,
    bloqueadaEm: cru.bloqueada_em ?? null,
    bloqueadaPor: cru.bloqueada_por ? (nomeDaPessoa.get(cru.bloqueada_por) ?? null) : null,
    bloqueioNaMeta: lerBloqueioNaMeta(cru.bloqueio_na_meta),
    bloqueioErro: cru.bloqueio_erro?.trim() || null,
    intencao: cru.ai_intent,
    confianca: cru.ai_confidence,
    resumo: cru.ai_summary?.trim() || null,
  };
}

/** `conversations.bloqueio_na_meta`: o que a Meta disse do pedido de bloqueio. */
export function lerBloqueioNaMeta(v: string | null | undefined): FioDaConversa['bloqueioNaMeta'] {
  return v === 'pedido' || v === 'feito' || v === 'falhou' ? v : null;
}

const afirmacoesSchema = z.array(z.string()).catch([]);

export function montarRascunho(cru: RascunhoCru): RascunhoDaIa {
  return {
    id: cru.id,
    organizacaoId: cru.organization_id,
    fioId: cru.conversation_id,
    tipo: (TIPOS_DE_RASCUNHO.includes(cru.kind) ? cru.kind : 'outro') as TipoDeRascunho,
    estado: (ESTADOS_DE_RASCUNHO.includes(cru.status)
      ? cru.status
      : 'pendente') as EstadoDoRascunho,
    proposto: cru.proposed_body,
    final: cru.final_body,
    foiEditado: cru.foi_editado ?? false,
    afirmacoes: afirmacoesSchema.parse(cru.proposed_claims),
    validador: lerValidador(cru.validator),
    promptVersao: cru.prompt_version,
    criadoEm: cru.created_at,
    expiraEm: cru.expires_at,
    revisadoPor: cru.reviewed_by,
    revisadoEm: cru.reviewed_at,
    motivoDoDescarte: cru.discard_reason,
  };
}

/**
 * A ordem da fila de aprovação: quem expira primeiro aparece primeiro.
 *
 * Não é a ordem de chegada. Um rascunho vive três dias (`expires_at`), e o que
 * está para vencer hoje à noite é o que some sozinho se ninguém olhar — que é
 * exatamente o modo pelo qual uma fila de aprovação deixa de existir na prática.
 */
export function ordenarFila(rascunhos: RascunhoDaIa[]): RascunhoDaIa[] {
  return [...rascunhos].sort(
    (a, b) => a.expiraEm.localeCompare(b.expiraEm) || a.criadoEm.localeCompare(b.criadoEm),
  );
}

// ---------------------------------------------------------------------------
// As recusas do envio, traduzidas
// ---------------------------------------------------------------------------

/**
 * Por que a recusa do envio chega por EXCEÇÃO, e não por `{ok:false}`.
 *
 * Não existe RPC de envio: a tela insere em `messages` e quem decide é o gatilho
 * `app.messages_guard`, que levanta exceção com o motivo dentro do texto
 * ("Envio recusado: teto_do_numero (RF-CON-10, RF-CON-11, RF-CON-18)"). São os
 * mesmos motivos que `app.pode_enviar` devolve, e é por eles que a frase é
 * escolhida — nunca pelo texto cru do Postgres, que fala de trigger e de RF.
 *
 * A aprovação de rascunho entra pela mesma porta, e não é detalhe: `aprovar_rascunho`
 * é RPC e devolve `{ok:false, motivo}` só para "já não estava pendente". Quando o
 * parceiro pede para sair entre a IA escrever e a pessoa clicar, quem recusa é o
 * `message_drafts_guard`, por exceção — então a frase certa depende desta tabela
 * tanto quanto o envio depende.
 *
 * Esta tabela é um CONTRATO com o banco, e um contrato que ninguém compila:
 * se um motivo for renomeado lá, aqui ninguém quebra, só some a frase e a
 * pessoa vê "não deu para falar com o servidor". Por isso os `mensagens.test.ts`
 * guardam as duas frases exatas que o gatilho levantou de verdade.
 */
export const MOTIVOS_DE_RECUSA_DO_ENVIO: Record<string, string> = {
  contato_suprimido: 'Este parceiro pediu para não receber mais mensagens. Nada sai para ele.',
  numero_suprimido: 'Este número está na lista de supressão. Nada sai para ele.',
  contato_apagado: 'Esta pessoa foi apagada da base. Nada sai para ela.',
  organizacao_apagada: 'Esta ficha foi apagada da base. Nada sai para ela.',
  sem_janela_e_sem_template:
    'A janela de 24 h fechou. Fora dela só sai modelo aprovado pela Meta, não texto livre.',
  teto_do_numero:
    'O teto de aberturas do dia acabou neste número. Toda conversa que a gente começa conta aqui, inclusive recontato — é como a Meta conta. Amanhã abre de novo.',
  teto_iniciadas_dia: 'O número já mandou o máximo de mensagens do dia.',
  teto_iniciadas_hora: 'O número já mandou o máximo da hora. Tente daqui a pouco.',
  janela_fora_de_hora: 'Fora do horário de envio combinado.',
  janela_domingo: 'Domingo não sai mensagem.',
  janela_feriado: 'Feriado não sai mensagem.',
  janela_antes_da_abertura: 'Ainda não abriu o horário de envio de hoje.',
  janela_canal_sem_janela: 'Este canal não tem janela de envio configurada.',
  conversa_inexistente: 'Esta conversa não existe mais. Recarregue a página.',
  // O que a META decidiu sobre a nossa conta (Fase 3 do pivô). Todos são
  // espera, e nenhum é culpa do parceiro do outro lado.
  conta_banida:
    'A Meta desativou a nossa conta do WhatsApp. Nada sai por enquanto — avise quem cuida do Meta Business.',
  meta_restringiu_entrada:
    'A Meta restringiu este número: nem responder quem escreveu está saindo. É temporário e tem prazo.',
  meta_restringiu_saida:
    'A Meta restringiu as conversas que a gente começa neste número. Responder quem escreveu continua indo.',
  qualidade_vermelha:
    'A nota do nosso número na Meta está vermelha: nenhuma conversa nova sai até ela melhorar.',
  // As recusas da confirmação de opt-out (RF-CON-19), estreitada na migração
  // 20260905000300. A tela NÃO alcança nenhuma delas — a policy
  // `messages_insert` proíbe `optout_confirmation` e o gatilho só deriva a
  // coluna para `author_kind = 'system'`, que a tela também não escreve. Estão
  // aqui porque a alternativa é a frase genérica "não deu para falar com o
  // servidor" no dia em que alguém abrir um caminho novo: um motivo sem frase
  // é um defeito silencioso, e este arquivo é o contrato com os nomes do banco.
  confirmacao_nao_e_de_pessoa:
    'A confirmação de opt-out é escrita pelo sistema, com texto fixo. Ninguém a envia à mão.',
  confirmacao_nao_e_eco_nem_importacao:
    'A confirmação de opt-out só sai pelo CRM, nunca como eco do celular ou importação.',
  confirmacao_nao_nasce_de_rascunho:
    'A confirmação de opt-out não vem de rascunho: ela tem um texto só, e não há o que aprovar.',
  confirmacao_e_texto: 'A confirmação de opt-out é texto, não áudio nem mídia.',
  modelo_nao_e_o_gen_sys_optout:
    'A confirmação de opt-out sai pelo modelo GEN-SYS-OPTOUT, não por outro.',
  texto_diferente_do_modelo_fixo:
    'A confirmação de opt-out tem um texto só, escrito pelo banco. Outro texto não sai.',
  sem_pedido_de_optout: 'Ninguém pediu para sair nesta conversa: não há o que confirmar.',
  confirmacao_ja_enviada: 'A confirmação de opt-out já foi enviada nesta conversa. Uma só.',
  sem_modelo_gen_sys_optout:
    'O modelo GEN-SYS-OPTOUT está inativo ou não existe: sem ele não há confirmação para enviar.',
  janela_depois_do_fechamento: 'O horário de envio de hoje já fechou.',
  janela_dia_sem_janela: 'Hoje não tem janela de envio configurada para este canal.',
  // O envio a partir da ficha (`wa_preparar_envio` e `wa_enviar_modelo`,
  // migração 20260914100000).
  whatsapp_nao_configurado: `O número de WhatsApp da ${EMPRESA.nomeDoNumero} ainda não foi conectado ao CRM. Enquanto isso, nada sai por aqui.`,
  ficha_sem_whatsapp:
    'Esta ficha não tem WhatsApp cadastrado. Cadastre o número na ficha primeiro.',
  modelo_inexistente: 'Este modelo foi desativado. Recarregue e escolha outro.',
  modelo_de_sistema: 'Este modelo é do sistema e não é enviado à mão.',
  modelo_sem_parametro: 'Falta preencher um dos campos do modelo.',
  parametro_longo_demais: 'Um dos campos passou de 200 caracteres. Encurte e tente de novo.',
  modelo_nao_aprovado_na_meta:
    'A Meta ainda não aprovou este modelo. Fora da janela de 24 h só sai modelo aprovado.',
  // O WhatsApp completo (migração 20261027110000, `app.messages_forma`).
  conversa_bloqueada: 'Este contato está bloqueado. Desbloqueie para voltar a mandar mensagem.',
};

/**
 * Os quatro prefixos que o Postgres escreve antes do motivo.
 *
 * Três deles têm a palavra "recusa" e um não tem — e essa exceção já custou uma
 * frase errada na tela, então ela está escrita aqui em vez de subentendida:
 *   `Envio recusado: teto_do_numero (RF-CON-10, ...)`       — messages_guard, insert
 *   `Entrega recusada na saída: contato_suprimido — ...`    — messages_guard, update
 *   `Rascunho recusado na origem: numero_suprimido (...)`   — message_drafts_guard, insert
 *   `Não dá para aprovar: contato_suprimido (a pessoa ...)` — message_drafts_guard, update
 *
 * O certo seria o banco escrever um prefixo só, e vale padronizar no dia em que
 * uma migração puder tocar o `message_drafts_guard`. Enquanto ele escreve dois
 * jeitos, é aqui que os dois são reconhecidos — porque a alternativa (varrer o
 * texto atrás de qualquer token conhecido, sem prefixo nenhum) devolveria frase
 * de recusa para exceção que não é recusa: um "Transição de rascunho inválida:
 * pendente → enviado" viraria a frase do motivo errado.
 *
 * O acento é opcional de propósito: nem todo caminho entre o `raise` e este
 * regex devolve o texto do banco byte a byte, e um "a" sem til não pode ser a
 * diferença entre dizer que o parceiro pediu para sair e não dizer nada.
 */
const PREFIXO_DA_RECUSA = /(?:recusad[oa][^:]*|n[ãa]o d[áa] para aprovar):\s*([a-z_]+)/i;

/**
 * O motivo, extraído do texto da exceção — e procurado por igualdade, não por
 * "contém".
 *
 * Uma varredura por substring funcionaria hoje, porque nenhum motivo é pedaço
 * de outro. Mas "funciona porque a tabela ainda não tem duas entradas parecidas"
 * é o tipo de coisa que deixa de ser verdade num commit de outra pessoa, e o
 * defeito seria a frase errada na tela — silencioso. Capturar o token e comparar
 * por igualdade não tem esse jeito de quebrar.
 *
 * O `i` do regex vale para o prefixo, não para o motivo: o token é normalizado
 * para minúsculas antes da busca, porque a chave do mapa é o nome exato que o
 * `app.wa_motivo_de_recusa` devolve — comparar `Contato_Suprimido` com ele daria
 * "motivo desconhecido" e a frase genérica, que é justamente o defeito.
 */
export function fraseDaRecusaDoEnvio(texto: string): string | null {
  const achado = PREFIXO_DA_RECUSA.exec(texto);
  const motivo = achado?.[1]?.toLowerCase();
  if (!motivo) return null;
  return MOTIVOS_DE_RECUSA_DO_ENVIO[motivo] ?? fraseDaForma(texto);
}

/**
 * A recusa que JÁ VEM EM PORTUGUÊS (27/10/2026).
 *
 * `app.messages_forma` não fala em código: ele recusa a forma da mensagem com a
 * frase pronta ("Envio recusado: de 1 a 3 botões, cada um com até 20 letras e
 * sem repetir"), porque a frase depende de limites da Meta que só ele conhece.
 * O que distingue uma frase de um código desconhecido é a primeira palavra: o
 * código tem sublinhado (`teto_do_numero_novo`) e a frase não. Código
 * desconhecido continua sendo `null`, pelo mesmo motivo de sempre.
 */
const FRASE_DA_FORMA = /^\s*envio recusado:\s*([^\s_]+\s[\s\S]*)$/i;

function fraseDaForma(texto: string): string | null {
  const achado = FRASE_DA_FORMA.exec(texto);
  const frase = achado?.[1]?.trim().replace(/\s*\(RF-[^)]*\)\s*$/, '');
  if (!frase) return null;
  const comPonto = /[.!?]$/.test(frase) ? frase : `${frase}.`;
  return comPonto.charAt(0).toUpperCase() + comPonto.slice(1);
}
