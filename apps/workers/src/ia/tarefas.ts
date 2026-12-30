/**
 * Os quatro trabalhos da IA, na ordem do R13.
 *
 *   1. transcribe_audio  — o áudio que o fornecedor mandou vira texto legível.
 *   2. summarize_call    — a ligação vira três linhas na ficha.
 *   3. draft_followup    — o WhatsApp de depois da ligação vira RASCUNHO.
 *   4. classify_inbound  — a mensagem recebida vira intenção e decisão.
 *
 * A ordem não é gosto. Com o primeiro contato virando ligação (R13), o
 * fornecedor responde por áudio mesmo quando a gente escreve: áudio que ninguém
 * ouve é conversa que não anda. Depois vem entender a ligação que já aconteceu,
 * depois escrever o retorno, e só então classificar o que chega — que é o fluxo
 * que só existe de verdade quando o WhatsApp estiver de pé.
 *
 * ## Duas naturezas de erro, tratadas diferente (a mesma regra do coletor)
 *
 *   TRANSITÓRIO   (rede, 429, 5xx): a mensagem falha, ganha backoff e volta.
 *   DETERMINÍSTICO (payload torto, registro que não existe, guardrail de PII):
 *     repetir não muda nada. A mensagem é CONCLUÍDA, o motivo vai para o log e
 *     — no caso do guardrail — para uma tarefa e para `ai_runs`. Deixar isso
 *     girando cinco vezes só atrasaria a dead-letter e gastaria a mesma recusa
 *     cinco vezes. No caso da IA, gastar de novo é gastar dinheiro de novo.
 *
 * ## O que este arquivo NUNCA faz
 *
 * Não envia mensagem. Não aprova rascunho. Não tira ninguém da supressão. O
 * rascunho que a IA escreve entra em `message_drafts` como `pendente` e espera
 * uma pessoa (ADR-05, RF-CON-22) — e não é este código que garante isso, é o
 * gatilho `app.message_drafts_guard`, que exige `auth.uid()` para aprovar. Um
 * worker com chave de serviço não consegue preencher a condição nem em teoria.
 */
import { z } from 'zod';

import {
  CAMPOS_DO_PERFIL,
  INTENCOES,
  INTENCOES_DA_FICHA,
  INTENCOES_DO_CLIENTE,
  ImagemNaoDeclaradaError,
  OBJECOES_DA_IMOVA,
  LIMIAR_DE_CONFIANCA,
  MAXIMO_DE_INAUDIVEIS,
  classificarIntencaoV1,
  decidirIntencao,
  decidirRoteamento,
  detectarOptOut,
  fichaDaConversaV1,
  followupLigacaoV1,
  leituraDoClienteV3,
  pulsoDoDiaV1,
  triagemDoRadarV2,
  reidratar,
  resumoLigacaoV1,
  transcricaoAudioImovaV2,
  transcricaoAudioV1,
  validarPromessas,
  viradaProvavel,
  type Intencao,
  type CampoDoPerfil,
  type IntencaoDaFicha,
  type IntencaoDoCliente,
  type MapaDePseudonimos,
} from '@komune/prompts';

import { ErroDeTranscricao, transcrever as transcreverAudio, type TranscricaoBruta } from './asr';
import { atenderCliente, payloadDoAtendente } from './atendente';
import { leituraSemDatasColadas, perfilSemNumeros, problemasDaChamada } from './blindagem';
import { aconselharVendas, payloadDoConselheiro } from './conselheiro';
import { identificarCanal } from './canal-de-chegada';
import { comDiario } from './diario';
import { payloadDaRetomada, retomarConversa } from './retomar';
import { RecusaDoModeloError } from './cliente';
import {
  buscarContatoDaFicha,
  buscarConversa,
  buscarMensagem,
  buscarTentativa,
  criarRascunho,
  entradaDaFicha,
  entradaDoCliente,
  entradaDaTriagem,
  entradaDoPulso,
  escalarConversa,
  gravarClassificacao,
  gravarFicha,
  gravarPulso,
  gravarResumoDaLigacao,
  gravarTranscricao,
  gravarTriagem,
  RespostaForaDoContratoError,
  type ConversaDoFio,
} from './banco';
import {
  AlvoSuprimidoError,
  ChamadaBloqueadaError,
  OrcamentoEsgotadoError,
  executar,
  leadIdCurto,
  type ContextoDaIa,
} from './execucao';
import { ErroDeterministico } from './erros';
import { adiarTrabalho, enfileirarTrabalho } from './fila';
import { avaliarAtendimento, payloadDaJuiza } from './juiza';
import {
  payloadDoResumoDaPassagem,
  registrarFimSemResumo,
  resumirPassagem,
} from './resumo-da-passagem';
import { payloadDaRespostaDaDecisao, responderDecisao } from './resposta-da-decisao';
import { payloadDaNotaDaResposta, sugerirNota } from './nota-da-resposta';
import { julgarDespedida, payloadDoFimDaConversa } from './fim-da-conversa';
import { aprenderComOAcerto, payloadDoAcerto } from './licao-do-acerto';
import { avaliarOportunidade, payloadDaOportunidade } from './oportunidade';
import { montarPublico, payloadDoPublico } from './publico';
import { carregarCompradoras, payloadDaCarga } from './compradoras';
import { montarRoteiro, payloadDoRoteiro } from './roteiro';

import { ErroDaEsteira, type ClienteDoBanco } from '../fila/esteira';

// A classe mora em `erros.ts` desde a IA juíza (06/11/2026); quem a importava
// daqui continua importando.
export { ErroDeterministico };

export function eDeterministico(erro: unknown): boolean {
  return (
    erro instanceof ErroDeterministico ||
    erro instanceof ChamadaBloqueadaError ||
    // Alvo suprimido é o mais determinístico de todos: repetir não muda o mundo
    // e cada volta é uma chamada paga (laudo §3.3).
    erro instanceof AlvoSuprimidoError ||
    // O mês acabado é da mesma família: repetir não faz o dinheiro voltar, e a
    // fila girando em cima do freio seria a própria fila pagando para bater na
    // parede. O trabalho volta pelo cron `ia_retomar_adiados`, não pelo retry.
    erro instanceof OrcamentoEsgotadoError ||
    // O modelo recusou (`stop_reason = refusal`, 06/11/2026): a mesma pergunta dá a
    // mesma recusa, e cada volta é cobrada. Antes ela girava até a `ai_dlq` como
    // "resposta ilegível".
    erro instanceof RecusaDoModeloError ||
    // O banco devolveu algo fora do contrato, ou o código mandou imagem a um prompt
    // que não a declarou: é código a consertar, não rede a esperar.
    erro instanceof RespostaForaDoContratoError ||
    erro instanceof ImagemNaoDeclaradaError
  );
}

/**
 * RF-CON-27: no MVP, áudio recebido vai SEMPRE para uma pessoa. A transcrição
 * serve para ela ler em 5 segundos em vez de ouvir 40 — não para o robô decidir
 * sozinho. É constante, e não configuração, porque afrouxá-la é decisão de
 * produto (Rafael/Heloísa), não de operação.
 */
const AUDIO_SEMPRE_HUMANO = true;

// ---------------------------------------------------------------------------
// Os payloads da fila
// ---------------------------------------------------------------------------

const uuid = z.string().uuid();

const payloadDaTranscricao = z.object({
  purpose: z.literal('transcribe_audio'),
  message_id: uuid,
  /**
   * O texto do ASR. Continua aceito pronto — é assim que o `faster-whisper` da
   * máquina dedicada entregaria (RF-CON-27) — e passou a ser OPCIONAL: sem ele, o
   * worker busca o áudio no Storage e chama o ASR ele mesmo (CRM Inteligente,
   * Fase 1). Áudio nunca vira token do Claude nos dois caminhos.
   */
  transcricao_bruta: z.string().min(1).max(12000).nullish(),
  confianca_asr: z.number().min(0).max(1).nullish(),
  duracao_seg: z.number().int().min(1).max(600).nullish(),
  /** Onde o `worker-wa` guardou o arquivo, quando foi ele que enfileirou. */
  media_path: z.string().max(400).nullish(),
  media_mime: z.string().max(80).nullish(),
  contexto: z.string().max(400).nullish(),
});

const payloadDoResumo = z.object({
  purpose: z.literal('summarize_call'),
  attempt_id: uuid,
});

const payloadDoFollowUp = z.object({
  purpose: z.literal('draft_followup'),
  attempt_id: uuid,
  /** RF-CON-15: o gancho vem do CRM. Sem gancho, a mensagem só retoma o combinado. */
  gancho: z.string().max(240).nullish(),
});

const payloadDaClassificacao = z.object({
  purpose: z.literal('classify_inbound'),
  message_id: uuid,
});

const payloadDaFicha = z.object({
  purpose: z.literal('analisar_conversa'),
  conversation_id: uuid,
});

const payloadDoPulso = z.object({
  purpose: z.literal('pulso_do_dia'),
  dia: z.string().min(8).max(10),
  escopo: z.enum(['equipe', 'pessoa']).default('equipe'),
  user_id: uuid.nullish(),
});

const payloadDaTriagem = z.object({
  purpose: z.literal('triar_candidato'),
  limite: z.number().int().min(1).max(30).default(30),
});

/**
 * O canal de chegada do lead (só Imova, 06/11/2026). A `chave` é obrigatória: é ela que
 * dá novas tentativas à falha passageira e que anota a dívida quando o freio do
 * orçamento recusa (`<chegada>:<n mensagens>@<última>`, de `app.canal_enfileirar_ia`).
 */
const payloadDoCanal = z.object({
  purpose: z.literal('identificar_canal'),
  chegada_id: uuid,
  conversation_id: uuid,
  chave: z.string().min(1).max(200),
});

const PAYLOADS = {
  transcribe_audio: payloadDaTranscricao,
  summarize_call: payloadDoResumo,
  draft_followup: payloadDoFollowUp,
  classify_inbound: payloadDaClassificacao,
  analisar_conversa: payloadDaFicha,
  pulso_do_dia: payloadDoPulso,
  triar_candidato: payloadDaTriagem,
  // A IA que atende o cliente da Imova sozinha (06/11/2026): `ia/atendente.ts`.
  draft_reply: payloadDoAtendente,
  // A IA juíza da Imova (06/11/2026), que dá nota ao dia de atendimento da de
  // cima: `ia/juiza.ts`.
  avaliar_atendimento: payloadDaJuiza,
  // O conselheiro de vendas da Imova (09/11/2026), o "relatório que vende": por
  // cliente e por imóvel, `ia/conselheiro.ts`.
  aconselhar_vendas: payloadDoConselheiro,
  identificar_canal: payloadDoCanal,
  // A IA que atende retoma o contato com quem parou de responder (11/11/2026): o texto
  // do dia 1, `ia/retomar.ts`.
  retomar_conversa: payloadDaRetomada,
  // O resumo da passagem para o corretor (Imova, 11/11/2026): `ia/resumo-da-passagem.ts`.
  resumir_passagem: payloadDoResumoDaPassagem,
  // "Escrever outra resposta" no aviso de decisão (Imova, 25/11/2026): a IA diz ao cliente
  // o que o admin escreveu, só com o tom ajustado. `ia/resposta-da-decisao.ts`.
  responder_decisao: payloadDaRespostaDaDecisao,
  // A IA aprende com as respostas (Imova, 27/11/2026): a nota que guardaria no caderno a
  // resposta de um admin a uma pergunta, só sugerida. `ia/nota-da-resposta.ts`.
  sugerir_nota: payloadDaNotaDaResposta,
  // O fim da conversa (Imova, 15/12/2026): a mensagem do cliente pede resposta ou só
  // encerra? Só o que a regra do banco não decide. `ia/fim-da-conversa.ts`.
  julgar_despedida: payloadDoFimDaConversa,
  // A Avaliadora devolve ao Corretor o que deu certo (Imova, 01/12/2026): a lição de um
  // cliente que o Funil esquentou depois de uma mensagem nossa, só sugerida.
  // `ia/licao-do-acerto.ts`.
  aprender_acerto: payloadDoAcerto,
  // O agente Oportunidades (Imova, 01/12/2026): um terreno do mercado bem abaixo dos
  // parecidos vale a equipe procurar o dono? `ia/oportunidade.ts`.
  avaliar_oportunidade: payloadDaOportunidade,
  // A Prospecção (Imova, 02/12/2026): o público de cada anúncio e quem da base combina.
  // `ia/publico.ts`.
  montar_publico: payloadDoPublico,
  // A Prospecção, Etapa 2 (02/12/2026): a carga mensal das construtoras e incorporadoras
  // (`ia/compradoras.ts`, sem modelo) e o roteiro da ligação (`ia/roteiro.ts`).
  carregar_compradoras: payloadDaCarga,
  montar_roteiro: payloadDoRoteiro,
} as const;

export type PropositoConhecido = keyof typeof PAYLOADS;

export function ePropositoConhecido(valor: unknown): valor is PropositoConhecido {
  return typeof valor === 'string' && valor in PAYLOADS;
}

export interface ResultadoDoTrabalho {
  readonly proposito: PropositoConhecido;
  readonly feito: boolean;
  readonly motivo?: string;
  readonly aiRunId?: number;
  readonly custoUsd?: number;
  readonly detalhes?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// 1. Transcrever o áudio recebido (R13, RF-CON-27)
// ---------------------------------------------------------------------------

/** Abaixo disto, a limpeza do áudio diz sempre "baixa" (regra 5 de `transcricao-audio-imova`). */
const CONFIANCA_MINIMA_DO_ASR = 0.6;

async function transcrever(contexto: ContextoDaIa, bruto: unknown): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDaTranscricao, bruto);
  const mensagem = await buscarMensagem(contexto.cliente, payload.message_id);
  if (mensagem === null) {
    throw new ErroDeterministico(`mensagem ${payload.message_id} não existe`);
  }
  const conversa = await buscarConversa(contexto.cliente, mensagem.conversationId);
  if (conversa === null) {
    throw new ErroDeterministico(`conversa ${mensagem.conversationId} não existe`);
  }

  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    conversa.organizationId ?? mensagem.organizationId,
    conversa.contactId ?? mensagem.contactId,
    conversa.telefone,
  );

  // Quem ouve não é o Claude. Ou o texto do ASR já veio no payload, ou este worker
  // busca o arquivo e chama o provedor de transcrição antes de gastar modelo.
  const bruta =
    payload.transcricao_bruta != null && payload.duracao_seg != null
      ? {
          texto: payload.transcricao_bruta,
          confianca: payload.confianca_asr ?? 0.8,
          duracaoSeg: payload.duracao_seg,
        }
      : await ouvirOAudio(contexto, payload.media_path ?? null, payload.media_mime ?? null);

  // Na Imova o texto vai para a IA que atende, com a limpeza de imobiliária (17/12/2026);
  // na KOMUNE, a de sempre.
  const imova = contexto.empresa === 'imova';
  const prompt = imova ? transcricaoAudioImovaV2 : transcricaoAudioV1;
  const entrada = {
    leadId: leadIdCurto(ficha.organizationId),
    canal: 'whatsapp' as const,
    duracaoSeg: bruta.duracaoSeg,
    transcricaoBruta: bruta.texto,
    confiancaAsr: bruta.confianca,
    contexto: payload.contexto ?? null,
  };
  const contato = contatoDoPrompt(ficha);

  // Na Imova o áudio nunca se perde (30/12/2026): o texto já existe, porque quem ouviu foi o
  // transcritor daqui, e a limpeza só o deixa mais legível. Quando ela não sai, o texto é
  // gravado como foi ouvido. São os dois áudios de 28/12:
  //   · a limpeza seria barrada: a conferência de dado pessoal lê o áudio sem fronteira de
  //     palavra (é onde se dita telefone), e "1.400 metros quadrados… 120… 40, 50" virou
  //     telefone. NADA do texto vai ao modelo nesta etapa;
  //   · a limpeza falhou: a resposta do modelo veio ilegível. Vale para qualquer falha dela, até
  //     a de rede, porque o trabalho do áudio entra na fila sem a chave que a faria repetir
  //     (ver a migração 20261218103000): a primeira falha era a última.
  // A IA que atende lê o texto depois com a proteção dela, como lê uma mensagem escrita.
  let executada;
  let semLimpeza: { motivo: string; campos: Record<string, unknown> } | null = null;
  try {
    const problemas = imova ? problemasDaChamada(prompt, entrada, contato) : [];
    if (problemas.length > 0) {
      semLimpeza = {
        motivo: 'a limpeza seria barrada',
        campos: { tipos: [...new Set(problemas.map((p) => p.tipo))] },
      };
    } else {
      executada = await executar(contexto, prompt, entrada, contato, {
        organizationId: ficha.organizationId,
        contactId: ficha.contactId,
        conversationId: conversa.id,
      });
    }
  } catch (erro) {
    // Quem pediu para sair continua fora: nada dele é tratado (RF-CON-18).
    if (!imova || erro instanceof AlvoSuprimidoError) throw erro;
    // O motivo inteiro está em `ai_runs`; aqui vai só o nome do erro.
    semLimpeza = {
      motivo: 'a limpeza falhou',
      campos: { erro: erro instanceof Error ? erro.name : 'desconhecido' },
    };
  }

  if (executada === undefined) {
    const malOuvido = bruta.confianca < CONFIANCA_MINIMA_DO_ASR;
    const texto = bruta.texto.trim();
    // Mal ouvido leva [inaudível], que é o sinal para a IA pedir para repetir.
    await gravarTranscricao(contexto.cliente, mensagem.id, malOuvido ? `${texto} [inaudível]` : texto);
    // Nunca o texto nem a mensagem do erro: o trecho pode ser dado pessoal.
    contexto.logger.warn(`áudio gravado como foi ouvido: ${semLimpeza?.motivo ?? ''}`, {
      message_id: mensagem.id,
      confianca_asr: bruta.confianca,
      ...semLimpeza?.campos,
    });
    return {
      proposito: 'transcribe_audio',
      feito: true,
      detalhes: { destino: 'ia_que_atende', confianca: malOuvido ? 'baixa' : 'media', sem_limpeza: true },
    };
  }

  // Reidratar aqui é correto: `messages.transcript` é lido por gente.
  await gravarTranscricao(
    contexto.cliente,
    mensagem.id,
    reidratar(executada.saida.textoLimpo, executada.mapa),
  );

  // Na Imova a IA atende o cliente sozinha (06/11/2026) e lê a transcrição como
  // "[áudio] …": o áudio não para o robô, ou cada áudio desligaria a IA
  // (`bot_paused` = IA parada). Ela decide, como decide com o texto; com pedaço
  // [inaudível], pede para repetir. A regra "áudio vai sempre para gente"
  // (RF-CON-27) continua na KOMUNE.
  if (imova) {
    contexto.logger.info('áudio transcrito', {
      message_id: mensagem.id,
      confianca: executada.saida.confianca,
      inaudiveis: executada.saida.trechosInaudiveis,
      destino: 'ia_que_atende',
    });
    return {
      proposito: 'transcribe_audio',
      feito: true,
      aiRunId: executada.aiRunId,
      custoUsd: executada.custoUsd,
      detalhes: { destino: 'ia_que_atende', confianca: executada.saida.confianca },
    };
  }

  const roteamento = decidirRoteamento(executada.saida, { modoMvp: AUDIO_SEMPRE_HUMANO });
  if (roteamento.destino === 'humano') {
    await escalarConversa(contexto.cliente, conversa.id);
  } else {
    // RAMO DORMENTE, e de propósito. Com `AUDIO_SEMPRE_HUMANO = true` (RF-CON-27)
    // `decidirRoteamento` devolve sempre 'humano', então nada passa por aqui
    // hoje. Ele existe escrito e tratado porque é a Fase 4 que vira a chave, e
    // o dia de virá-la não é o dia de descobrir que a recusa da fila cai no
    // silêncio.
    const fila = await enfileirarTrabalho(
      contexto.cliente,
      'classify_inbound',
      `msg:${mensagem.id}`,
      {
        message_id: mensagem.id,
      },
    );
    if (!fila.enfileirado) {
      // O trabalho está anotado em `ia_trabalho_adiado` e volta pelo cron. O que
      // NÃO pode esperar o cron é a pessoa: alguém mandou um áudio e está
      // esperando resposta. A transcrição fica gravada — ela já custou, e
      // jogá-la fora seria gastar duas vezes pelo mesmo áudio.
      await escalarConversa(contexto.cliente, conversa.id);
      await abrirTarefaDeOrcamento(contexto, conversa, mensagem.id);
      contexto.logger.warn('a classificação ficou devendo: a conversa foi para gente', {
        message_id: mensagem.id,
        motivo: fila.enfileirado ? null : fila.motivo,
      });
    }
  }

  contexto.logger.info('áudio transcrito', {
    message_id: mensagem.id,
    confianca: executada.saida.confianca,
    inaudiveis: executada.saida.trechosInaudiveis,
    maximo_de_inaudiveis: MAXIMO_DE_INAUDIVEIS,
    destino: roteamento.destino,
    motivos: roteamento.motivos,
  });

  return {
    proposito: 'transcribe_audio',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { destino: roteamento.destino, motivos: roteamento.motivos },
  };
}

/**
 * Busca o áudio no Storage e manda para o ASR.
 *
 * Erro aqui é nomeado e classificado: sem caminho, sem provedor ou sem chave é
 * determinístico (repetir paga a mesma recusa); rede e 5xx do provedor voltam pela
 * fila com backoff. É o mesmo critério do resto do worker.
 */
async function ouvirOAudio(
  contexto: ContextoDaIa,
  caminho: string | null,
  mime: string | null,
): Promise<TranscricaoBruta> {
  const transcritor = contexto.transcritor;
  if (transcritor === undefined) {
    throw new ErroDeterministico(
      'este worker subiu sem transcritor de áudio: configure TRANSCRITOR_URL (ou GROQ_API_KEY)',
    );
  }
  if (caminho === null) {
    throw new ErroDeterministico(
      'trabalho de áudio sem transcrição pronta e sem media_path: não há o que ouvir',
    );
  }

  const { data, error } = await contexto.cliente.storage.from(transcritor.balde).download(caminho);
  if (error || !data) {
    throw new ErroDeterministico(
      `áudio ${caminho} não está no balde ${transcritor.balde}: ${error?.message ?? 'sem corpo'}`,
    );
  }

  const bytes = new Uint8Array(await data.arrayBuffer());
  try {
    return await transcreverAudio(
      {
        bytes,
        nome: caminho.split('/').pop() ?? 'audio.ogg',
        mime: mime ?? data.type ?? 'audio/ogg',
      },
      transcritor.config,
      transcritor.chave,
    );
  } catch (erro) {
    if (erro instanceof ErroDeTranscricao && !erro.transitorio) {
      throw new ErroDeterministico(erro.message);
    }
    throw erro;
  }
}

// ---------------------------------------------------------------------------
// 2. Resumir a ligação (R13 §3.2)
// ---------------------------------------------------------------------------

async function resumirLigacao(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDoResumo, bruto);
  const tentativa = await buscarTentativa(contexto.cliente, payload.attempt_id);
  if (tentativa === null) {
    throw new ErroDeterministico(`tentativa de ligação ${payload.attempt_id} não existe`);
  }
  // Ninguém atendeu: não há conversa para resumir, e `lig_nao_atendeu` é
  // tabulação automática, sem texto e sem modelo (é a premissa de custo do
  // CHAMADAS_POR_MES em packages/prompts).
  if (tentativa.caminho.length === 0) {
    return { proposito: 'summarize_call', feito: false, motivo: 'caminho_vazio' };
  }
  if (tentativa.activityId === null) {
    throw new ErroDeterministico(
      `a tentativa ${tentativa.id} não tem atividade: sem ela o resumo não teria onde ser lido`,
    );
  }

  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    tentativa.organizationId,
    tentativa.contactId,
  );

  const executada = await executar(
    contexto,
    resumoLigacaoV1,
    {
      leadId: leadIdCurto(tentativa.organizationId),
      variante: tentativa.variante,
      duracaoSeg: tentativa.duracaoSeg,
      caminho: tentativa.caminho,
      capturas: tentativa.capturas,
      anotacao: tentativa.anotacao,
      desfecho: tentativa.desfecho,
    },
    contatoDoPrompt(ficha),
    {
      organizationId: tentativa.organizationId,
      contactId: tentativa.contactId,
      activityId: tentativa.activityId,
    },
  );

  const saida = executada.saida;
  const porRegra = viradaProvavel(tentativa.caminho);
  if (porRegra !== null && saida.noDeVirada !== porRegra) {
    // A regra do R13 §3.2 não substitui o modelo: confere. Divergência é sinal
    // para o eval, não motivo para recusar o resumo.
    contexto.logger.info('o nó de virada do modelo diverge da regra', {
      attempt_id: tentativa.id,
      do_modelo: saida.noDeVirada,
      por_regra: porRegra,
    });
  }

  await gravarResumoDaLigacao(contexto.cliente, tentativa.activityId, {
    resumo: reidratar(saida.resumo, executada.mapa),
    combinado: saida.combinado === null ? null : reidratar(saida.combinado, executada.mapa),
    objecoes: saida.objecoes.map((o) => reidratar(o, executada.mapa)),
    fatos: saida.fatos.map((f) => reidratar(f, executada.mapa)),
    noDeVirada: saida.noDeVirada,
    noDeViradaPorRegra: porRegra,
    precisaDeRevisao: saida.precisaDeRevisao,
    promptVersion: executada.promptVersion,
    aiRunId: executada.aiRunId,
  });

  // O ciclo do R13: liga, resume, escreve. O follow-up é outro trabalho porque
  // é outro modelo, outro custo e outra chance de falhar sozinho.
  const enfileirado = await enfileirarTrabalho(
    contexto.cliente,
    'draft_followup',
    `attempt:${tentativa.id}`,
    { attempt_id: tentativa.id },
  );
  if (!enfileirado.enfileirado) {
    // Sem tarefa, de propósito: ninguém está esperando um follow-up em
    // segundos, e ele já está anotado em `ia_trabalho_adiado`. Abrir tarefa
    // aqui seria encher a fila de gente com o que o cron resolve sozinho.
    contexto.logger.warn('o follow-up ficou devendo e volta pelo cron', {
      attempt_id: tentativa.id,
      motivo: enfileirado.motivo,
    });
  }

  return {
    proposito: 'summarize_call',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { followup_enfileirado: enfileirado.enfileirado },
  };
}

// ---------------------------------------------------------------------------
// 3. Redigir o follow-up (R13 §1; ADR-05; RF-CON-24)
// ---------------------------------------------------------------------------

async function redigirFollowUp(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDoFollowUp, bruto);
  const tentativa = await buscarTentativa(contexto.cliente, payload.attempt_id);
  if (tentativa === null) {
    throw new ErroDeterministico(`tentativa de ligação ${payload.attempt_id} não existe`);
  }
  if (tentativa.activityId === null) {
    throw new ErroDeterministico(`a tentativa ${tentativa.id} não tem atividade`);
  }

  const resumo = await lerResumoDaFicha(contexto.cliente, tentativa.activityId);
  if (resumo === null) {
    throw new ErroDeterministico(
      `a atividade ${tentativa.activityId} ainda não tem resumo: o follow-up cita a ligação, e sem resumo ele viraria mensagem genérica`,
    );
  }

  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    tentativa.organizationId,
    tentativa.contactId,
  );

  const executada = await executar(
    contexto,
    followupLigacaoV1,
    {
      leadId: leadIdCurto(tentativa.organizationId),
      variante: tentativa.variante,
      segmento: tentativa.segmento,
      resumoDaLigacao: resumo.resumo.slice(0, 600),
      combinado: resumo.combinado === null ? null : resumo.combinado.slice(0, 240),
      objecoes: resumo.objecoes.slice(0, 6).map((o) => o.slice(0, 160)),
      desfecho: tentativa.desfecho,
      gancho: payload.gancho ?? null,
    },
    contatoDoPrompt(ficha),
    {
      organizationId: tentativa.organizationId,
      contactId: tentativa.contactId,
      activityId: tentativa.activityId,
    },
  );

  // RF-CON-24: o validador roda DEPOIS do modelo e ANTES de qualquer pessoa ver.
  const veredito = validarPromessas({
    texto: executada.saida.mensagem,
    claims: executada.saida.claims,
  });

  const corpo = veredito.situacao === 'bloqueado' ? executada.saida.mensagem : veredito.texto;
  const validador: Record<string, unknown> = {
    situacao: veredito.situacao,
    motivos: veredito.situacao === 'aprovado' ? [] : veredito.motivos,
    queda: veredito.situacao === 'bloqueado' ? veredito.queda : null,
    por_que: executada.saida.porQue,
    conferido_em: new Date().toISOString(),
  };

  // O áudio é escolhido, nunca inventado: `proposed_audio_slug` tem FK para
  // `audio_assets`, e um slug que não existe derrubaria o insert inteiro.
  const audio = await audioQueExiste(contexto, executada.saida.audioSugerido);

  const conversationId = await conversaDaFicha(contexto.cliente, tentativa.organizationId);

  const rascunhoId = await criarRascunho(contexto.cliente, {
    organizationId: tentativa.organizationId,
    conversationId,
    contactId: tentativa.contactId,
    dealId: tentativa.dealId,
    tipo: 'followup_ligacao',
    aiRunId: executada.aiRunId,
    promptVersion: executada.promptVersion,
    // Reidratado: é uma pessoa que vai ler e enviar.
    corpo: reidratar(corpo, executada.mapa),
    audio,
    claims: executada.saida.claims,
    validador,
  });

  contexto.logger.info('rascunho de follow-up na fila de aprovação', {
    draft_id: rascunhoId,
    attempt_id: tentativa.id,
    validador: veredito.situacao,
    // ADR-05, dito na saída do worker para não sobrar dúvida:
    aprovacao: 'pendente de pessoa',
  });

  return {
    proposito: 'draft_followup',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { draft_id: rascunhoId, validador: veredito.situacao },
  };
}

// ---------------------------------------------------------------------------
// 4. Classificar a mensagem recebida (RF-CON-19, RF-CON-20)
// ---------------------------------------------------------------------------

async function classificarEntrada(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDaClassificacao, bruto);
  const mensagem = await buscarMensagem(contexto.cliente, payload.message_id);
  if (mensagem === null) {
    throw new ErroDeterministico(`mensagem ${payload.message_id} não existe`);
  }
  const texto = mensagem.corpo ?? mensagem.transcricao;
  if (texto === null) {
    return { proposito: 'classify_inbound', feito: false, motivo: 'mensagem_sem_texto' };
  }
  const conversa = await buscarConversa(contexto.cliente, mensagem.conversationId);
  if (conversa === null) {
    throw new ErroDeterministico(`conversa ${mensagem.conversationId} não existe`);
  }

  // RF-CON-19: a regra de opt-out roda ANTES de qualquer IA, sobre o texto como
  // a pessoa escreveu. Quem pediu para sair não vira chamada paga — e a decisão
  // não pode depender de o modelo concordar.
  const optOut = detectarOptOut(texto);
  if (optOut !== null) {
    const decisao = decidirIntencao({ mensagem: texto, saidaDoModelo: null });
    await gravarClassificacao(contexto.cliente, conversa.id, decisao.intencao, decisao.confianca);
    await escalarConversa(contexto.cliente, conversa.id);
    contexto.logger.warn('opt-out reconhecido por regra, sem chamar o modelo', {
      message_id: mensagem.id,
      regra: optOut.id,
      amplo: optOut.amplo,
      // A supressão em si (do_not_contact + suppression_list) é do worker de
      // WhatsApp, que é quem trata `wa_inbound`. Aqui fica o registro e a
      // conversa parada — nada sai enquanto isso.
      pendente: 'supressao_e_confirmacao_sao_do_worker_wa',
    });
    return {
      proposito: 'classify_inbound',
      feito: true,
      detalhes: { intencao: decisao.intencao, origem: 'regra', regra: optOut.id },
    };
  }

  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    conversa.organizationId ?? mensagem.organizationId,
    conversa.contactId ?? mensagem.contactId,
    conversa.telefone,
  );

  let executada;
  try {
    executada = await executar(
      contexto,
      classificarIntencaoV1,
      {
        leadId: leadIdCurto(ficha.organizationId),
        canal: 'whatsapp',
        mensagem: texto.slice(0, 4000),
        resumoDaConversa: conversa.resumo === null ? null : conversa.resumo.slice(0, 2800),
        ultimaIntencao: intencaoConhecida(conversa.ultimaIntencao),
        jaRecebeuAudio: await jaRecebeuAudio(contexto.cliente, conversa.id),
      },
      contatoDoPrompt(ficha),
      {
        organizationId: ficha.organizationId,
        contactId: ficha.contactId,
        conversationId: conversa.id,
      },
    );
  } catch (erro) {
    if (!(erro instanceof OrcamentoEsgotadoError)) throw erro;
    // A mensagem não some e não fica sem resposta: ela já está em
    // `public.messages` desde o webhook, e o texto fixo do bot de entrada é
    // gatilho de banco, não custa IA. O que falta é alguém entender o que foi
    // dito — e quem entende, sem orçamento, é gente.
    await escalarConversa(contexto.cliente, conversa.id);
    const taskId = await abrirTarefaDeOrcamento(contexto, conversa, mensagem.id);
    contexto.logger.warn('classificação bloqueada pelo orçamento: a conversa foi para gente', {
      message_id: mensagem.id,
      conversation_id: conversa.id,
      ai_run_id: erro.aiRunId,
      task_id: taskId,
      motivo: erro.motivo,
    });
    return {
      proposito: 'classify_inbound',
      feito: false,
      motivo: 'orcamento',
      detalhes: { task_id: taskId, ai_run_id: erro.aiRunId },
    };
  }

  const decisao = decidirIntencao({
    mensagem: texto,
    saidaDoModelo: executada.saida,
    intencaoAnterior: intencaoConhecida(conversa.ultimaIntencao),
    confiancaAnteriorBaixa:
      conversa.confiancaAnterior !== null && conversa.confiancaAnterior < LIMIAR_DE_CONFIANCA,
    vip: conversa.vip,
  });

  await gravarClassificacao(contexto.cliente, conversa.id, decisao.intencao, decisao.confianca);
  if (decisao.escalar || decisao.responde === 'humano') {
    await escalarConversa(contexto.cliente, conversa.id);
  }

  contexto.logger.info('mensagem classificada', {
    message_id: mensagem.id,
    intencao: decisao.intencao,
    origem: decisao.origem,
    confianca: decisao.confianca,
    responde: decisao.responde,
    escalar: decisao.escalar,
    motivos: decisao.motivosDeEscalada,
  });

  return {
    proposito: 'classify_inbound',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: {
      intencao: decisao.intencao,
      escalar: decisao.escalar,
      motivos: decisao.motivosDeEscalada,
    },
  };
}

// ---------------------------------------------------------------------------
// 5. A ficha da conversa (CRM Inteligente, Fase 2)
// ---------------------------------------------------------------------------

/**
 * O dossiê de uma conversa: o que ela é, o quanto indica fechamento, o que a
 * sustenta, o que foi prometido e o que o CRM ainda não sabe.
 *
 * As duas pontas são do Postgres (`app.ia_entrada_da_ficha` e
 * `app.ia_gravar_ficha`): ele monta a entrada numa consulta só e grava a saída
 * numa transação só, conferindo cada evidência contra as mensagens da própria
 * conversa. Esta função é o meio — e só o meio.
 *
 * **Por que o modelo não vê o uuid das mensagens.** Ele recebe `m1`, `m2`, `m3`,
 * na ordem da conversa, e devolve a evidência citando essas etiquetas. Duas razões:
 * uuid é caro em token e, sobretudo, etiqueta que o modelo não conhece ele não
 * consegue inventar — um `m9` numa conversa de quatro mensagens cai aqui, antes
 * de chegar ao banco, e o que sobreviver ainda é conferido lá.
 */
async function analisarConversa(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDaFicha, bruto);
  // Na Imova a conversa é de cliente de imobiliária: outro prompt, outra entrada, a
  // mesma gravação (03/11/2026). A KOMUNE segue exatamente o caminho de antes.
  if (contexto.empresa === 'imova') return lerCliente(contexto, payload.conversation_id);
  const entrada = await entradaDaFicha(contexto.cliente, payload.conversation_id);
  if (entrada === null) {
    throw new ErroDeterministico(`conversa ${payload.conversation_id} não existe`);
  }
  if (entrada.mensagens.length === 0) {
    // A janela fechou sem mensagem nova (a análise anterior já a cobriu). Não é
    // erro e não é chamada paga: é a fila fazendo o que deveria.
    return { proposito: 'analisar_conversa', feito: false, motivo: 'sem_mensagem_nova' };
  }

  // etiqueta → uuid. É por este mapa que a evidência volta a apontar para o banco.
  const porEtiqueta = new Map<string, string>();
  const mensagens = entrada.mensagens.map((m, indice) => {
    const etiqueta = `m${indice + 1}`;
    porEtiqueta.set(etiqueta, m.id);
    return { messageId: etiqueta, de: m.de, quando: m.quando, texto: m.texto };
  });

  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    entrada.organizationId,
    entrada.contactId,
    null,
  );
  // O lead precisa ser o MESMO em toda análise desta conversa: conversa fora da
  // base não tem organização, e sortear um id novo a cada chamada tiraria do
  // modelo a única âncora estável que ele tem.
  const leadId = leadIdCurto(entrada.organizationId ?? entrada.conversationId);

  const executada = await executar(
    contexto,
    fichaDaConversaV1,
    {
      leadId,
      agora: entrada.agora,
      etapa: entrada.etapa,
      etapasValidas: entrada.etapasValidas.slice(0, 20),
      responsavel: entrada.responsavel,
      temperaturaAtual: temperaturaConhecida(entrada.temperatura),
      ultimaIntencao: intencaoDaFicha(entrada.ultimaIntencao),
      fichaAnterior: entrada.fichaAnterior === null ? null : entrada.fichaAnterior.slice(0, 2000),
      compromissosAbertos: entrada.compromissosAbertos
        .slice(0, 20)
        .map((c) => ({ id: c.id, oQue: c.oQue, prazo: c.prazo })),
      mensagens,
      camposVazios: entrada.camposVazios.slice(0, 20),
    },
    { ...contatoDoPrompt({ ...ficha, organizationId: entrada.organizationId }), leadId },
    {
      organizationId: entrada.organizationId,
      contactId: entrada.contactId,
      conversationId: entrada.conversationId,
    },
  );

  const saida = comMessageIdDeVerdade(executada.saida, porEtiqueta);
  const gravada = await gravarFicha(
    contexto.cliente,
    entrada.conversationId,
    saida,
    executada.aiRunId,
    executada.promptVersion,
    entrada.ateMessageId ?? entrada.mensagens[entrada.mensagens.length - 1]?.id ?? null,
  );

  contexto.logger.info('ficha da conversa atualizada', {
    conversation_id: entrada.conversationId,
    intencao: executada.saida.intencao,
    score: executada.saida.scoreIntencao,
    mensagens: mensagens.length,
    primeira_analise: entrada.analisadaEm === null,
    ...gravada,
  });

  return {
    proposito: 'analisar_conversa',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: {
      intencao: executada.saida.intencao,
      score: executada.saida.scoreIntencao,
      alertas: executada.saida.alertas,
      ...gravada,
    },
  };
}

/**
 * A evidência volta a apontar para o banco — e a que aponta para etiqueta que não
 * existe some aqui mesmo. É a primeira das duas peneiras; a segunda é o banco,
 * que confere o uuid contra as mensagens da conversa.
 */
/**
 * A leitura do cliente da Imova (03/11/2026): o mesmo meio de `analisarConversa`,
 * com o prompt de imobiliária (`leitura-do-cliente`, Haiku 5.5) e a entrada que só o
 * banco da Imova monta (`app.ia_entrada_do_cliente`): o caminho pelas etapas, as
 * visitas, a atitude, o ritmo das respostas e o perfil que as leituras anteriores
 * acharam. A gravação é a mesma (`app.ia_gravar_ficha`), com a mesma conferência de
 * cada prova; e a próxima ação que a leitura escreve entra no negócio pelo job da
 * ficha automática, que a põe no lugar da regra até chegar um fato novo.
 */
async function lerCliente(
  contexto: ContextoDaIa,
  conversationId: string,
): Promise<ResultadoDoTrabalho> {
  const entrada = await entradaDoCliente(contexto.cliente, conversationId);
  if (entrada === null) {
    throw new ErroDeterministico(`conversa ${conversationId} não existe`);
  }
  if (entrada.mensagens.length === 0) {
    return { proposito: 'analisar_conversa', feito: false, motivo: 'sem_mensagem_nova' };
  }

  const porEtiqueta = new Map<string, string>();
  const mensagens = entrada.mensagens.map((m, indice) => {
    const etiqueta = `m${indice + 1}`;
    porEtiqueta.set(etiqueta, m.id);
    return {
      messageId: etiqueta,
      de: m.de === 'parceiro' ? ('cliente' as const) : m.de,
      quando: m.quando,
      texto: m.texto,
    };
  });

  const ficha = await buscarContatoDaFicha(
    contexto.cliente,
    entrada.organizationId,
    entrada.contactId,
    null,
  );
  const leadId = leadIdCurto(entrada.organizationId ?? entrada.conversationId);
  // O que o catálogo de hoje não conhece fica de fora, em vez de derrubar a leitura:
  // uma objeção nova no catálogo da Imova não pode parar a fila inteira.
  const objecoes = entrada.atitude.objecoesAbertas.filter((o) =>
    (OBJECOES_DA_IMOVA as readonly string[]).includes(o),
  );
  const perfil = entrada.perfilAnterior
    .filter((p) => (CAMPOS_DO_PERFIL as readonly string[]).includes(p.campo) && p.valor !== '')
    .map((p) => ({ campo: p.campo as CampoDoPerfil, valor: p.valor.slice(0, 200) }));

  const abertos = entrada.compromissosAbertos.slice(0, 20);
  const entradaDaLeitura = {
    leadId,
    agora: entrada.agora,
    funil: entrada.funil,
    etapa: entrada.etapa,
    etapasValidas: entrada.etapasValidas.slice(0, 20),
    historicoDeEtapas: entrada.historicoDeEtapas.slice(-12),
    responsavel: entrada.responsavel,
    temperaturaAtual: temperaturaConhecida(entrada.temperatura),
    ultimaIntencao: intencaoDoCliente(entrada.ultimaIntencao),
    fichaAnterior: entrada.fichaAnterior === null ? null : entrada.fichaAnterior.slice(0, 2000),
    perfilAnterior: perfil.slice(0, 12),
    atitude: { etiqueta: etiquetaConhecida(entrada.atitude.etiqueta), objecoesAbertas: objecoes },
    visitas: entrada.visitas.slice(-6),
    ritmo: entrada.ritmo,
    // A promessa vai com uma etiqueta curta (c1, c2...), como a mensagem (m1, m2...). Com o
    // uuid, a pseudonimização trocava o id por "[[DOCUMENTO_3]]", o modelo devolvia isso, e
    // nenhuma promessa era dada como cumprida: 76 abertas e 0 cumpridas em 22/12/2026.
    compromissosAbertos: abertos.map((c, indice) => ({
      id: `c${indice + 1}`,
      oQue: c.oQue,
      prazo: c.prazo,
    })),
    mensagens,
    camposVazios: entrada.camposVazios.slice(0, 20),
  };
  const contato = {
    ...contatoDoPrompt({ ...ficha, organizationId: entrada.organizationId }),
    leadId,
  };
  // Um item do perfil com número pode parecer telefone (preço e área colados): a leitura desta
  // vez vai sem esses itens, que continuam na ficha (`perfilSemNumeros`, 01/12/2026).
  const protegida = perfilSemNumeros(leituraDoClienteV3, entradaDaLeitura, contato);
  if (protegida.tirados > 0) {
    // Só a conta e o tipo: o trecho pode ser dado pessoal.
    contexto.logger.warn('leitura do cliente: o perfil com número ficou de fora desta leitura', {
      conversation_id: entrada.conversationId,
      tirados: protegida.tirados,
      tipos: protegida.tipos,
    });
  }

  // E a data da promessa que, colada no prazo dela, parecia telefone (22/12/2026).
  const semDatas = leituraSemDatasColadas(leituraDoClienteV3, protegida.entrada, contato);
  if (semDatas.ficouDeFora.length > 0) {
    contexto.logger.warn(
      'leitura do cliente: uma data parecia telefone, e parte da ficha ficou de fora desta leitura',
      {
        conversation_id: entrada.conversationId,
        ficou_de_fora: semDatas.ficouDeFora,
      },
    );
  }

  const executada = await executar(contexto, leituraDoClienteV3, semDatas.entrada, contato, {
    organizationId: entrada.organizationId,
    contactId: entrada.contactId,
    conversationId: entrada.conversationId,
  });

  // O que a ficha mostra é lido por gente: os nomes trocados na ida voltam aqui,
  // como no resumo da ligação. Sem isto o cartão dizia "[[EMPRESA_1]] pediu visita"
  // (achado no ensaio local de 03/11/2026).
  const r = (texto: string): string => reidratar(texto, executada.mapa);
  const lida = executada.saida;
  const reidratada = {
    ...lida,
    resumo: r(lida.resumo),
    motivo: r(lida.motivo),
    proximaAcao: { ...lida.proximaAcao, descricao: r(lida.proximaAcao.descricao) },
    sinais: lida.sinais.map((x) => ({ ...x, trecho: r(x.trecho) })),
    dadosExtraidos: lida.dadosExtraidos.map((x) => ({ ...x, valor: r(x.valor) })),
    compromissosNovos: lida.compromissosNovos.map((x) => ({ ...x, oQue: r(x.oQue) })),
    // De "c2" para o id da promessa no banco; etiqueta que não existe fica de fora.
    compromissosCumpridos: lida.compromissosCumpridos.flatMap((x) => {
      const id = /^c\d+$/.test(x.id) ? abertos[Number(x.id.slice(1)) - 1]?.id : undefined;
      return id === undefined ? [] : [{ ...x, id }];
    }),
  };
  const saida = comMessageIdDeVerdade(reidratada, porEtiqueta);
  const gravada = await gravarFicha(
    contexto.cliente,
    entrada.conversationId,
    saida,
    executada.aiRunId,
    executada.promptVersion,
    entrada.ateMessageId ?? entrada.mensagens[entrada.mensagens.length - 1]?.id ?? null,
  );

  contexto.logger.info('leitura do cliente atualizada', {
    conversation_id: entrada.conversationId,
    intencao: executada.saida.intencao,
    score: executada.saida.scoreIntencao,
    mensagens: mensagens.length,
    primeira_analise: entrada.analisadaEm === null,
    ...gravada,
  });

  return {
    proposito: 'analisar_conversa',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: {
      intencao: executada.saida.intencao,
      score: executada.saida.scoreIntencao,
      alertas: executada.saida.alertas,
      ...gravada,
    },
  };
}

/** As provas que a saída cita, nas duas leituras (a ficha da KOMUNE e a do cliente). */
interface SaidaComProvas {
  readonly sinais: readonly { messageId: string }[];
  readonly compromissosNovos: readonly { messageId: string }[];
  readonly compromissosCumpridos: readonly { messageId: string }[];
  readonly dadosExtraidos: readonly { messageId: string }[];
}

function comMessageIdDeVerdade(
  saida: SaidaComProvas,
  porEtiqueta: ReadonlyMap<string, string>,
): Record<string, unknown> {
  const real = (etiqueta: string): string | null => porEtiqueta.get(etiqueta) ?? null;
  const comId = <T extends { messageId: string }>(itens: readonly T[]): T[] =>
    itens
      .map((item) => ({ ...item, messageId: real(item.messageId) }))
      .filter((item): item is T => item.messageId !== null);

  return {
    ...saida,
    sinais: comId(saida.sinais),
    compromissosNovos: comId(saida.compromissosNovos),
    compromissosCumpridos: comId(saida.compromissosCumpridos),
    dadosExtraidos: comId(saida.dadosExtraidos),
  };
}

function temperaturaConhecida(
  valor: string | null,
): 'frio' | 'morno' | 'quente' | 'cliente' | 'cliente_ativo' | null {
  const conhecidas = ['frio', 'morno', 'quente', 'cliente', 'cliente_ativo'] as const;
  return (conhecidas as readonly string[]).includes(valor ?? '')
    ? (valor as (typeof conhecidas)[number])
    : null;
}

function intencaoDaFicha(valor: string | null): IntencaoDaFicha | null {
  return valor !== null && (INTENCOES_DA_FICHA as readonly string[]).includes(valor)
    ? (valor as IntencaoDaFicha)
    : null;
}

function intencaoDoCliente(valor: string | null): IntencaoDoCliente | null {
  return valor !== null && (INTENCOES_DO_CLIENTE as readonly string[]).includes(valor)
    ? (valor as IntencaoDoCliente)
    : null;
}

const ETIQUETAS_DE_ATITUDE = [
  'muito_interessado',
  'interessado',
  'morno',
  'esfriando',
  'sem_resposta',
  'sem_interesse',
  'nao_contatar',
] as const;

function etiquetaConhecida(valor: string | null): (typeof ETIQUETAS_DE_ATITUDE)[number] | null {
  return valor !== null && (ETIQUETAS_DE_ATITUDE as readonly string[]).includes(valor)
    ? (valor as (typeof ETIQUETAS_DE_ATITUDE)[number])
    : null;
}

// ---------------------------------------------------------------------------
// 6. O Pulso do dia (CRM Inteligente, Fase 2)
// ---------------------------------------------------------------------------

/**
 * O resumo do dia: o que andou nas conversas e o que não pode passar de hoje.
 *
 * **Os números não passam pelo modelo para serem calculados — passam para serem
 * lidos.** `app.ia_pulso_entrada` apura tudo em SQL e a ordem das conversas é a
 * regra do produto (compromisso vencido > janela fechando > pediu proposta >
 * risco > score). O modelo escreve o texto; a conta e a ordem são do banco.
 *
 * Dia sem conversa nenhuma não vira chamada paga: sem conversa, não há Pulso.
 */
async function escreverOPulso(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDoPulso, bruto);
  const entrada = await entradaDoPulso(
    contexto.cliente,
    payload.dia,
    payload.escopo,
    payload.user_id ?? null,
  );

  if (entrada.conversas.length === 0 && (entrada.metricas.mensagensRecebidas ?? 0) === 0) {
    return { proposito: 'pulso_do_dia', feito: false, motivo: 'dia_sem_conversa' };
  }

  // O modelo lê `lead-a46814`, não o nome do parceiro nem o id da conversa. O mapa
  // de volta fica aqui: é ele que transforma a prioridade que o modelo escreveu no
  // link que a tela abre.
  const porLead = new Map(entrada.conversas.map((c) => [c.leadId, c]));

  const executada = await executar(
    contexto,
    pulsoDoDiaV1,
    {
      dia: entrada.dia,
      escopo: entrada.escopo,
      paraQuem: entrada.paraQuem,
      metricas: {
        conversasAtivas: entrada.metricas.conversasAtivas ?? 0,
        mensagensRecebidas: entrada.metricas.mensagensRecebidas ?? 0,
        mensagensEnviadas: entrada.metricas.mensagensEnviadas ?? 0,
        semRespostaHa3Dias: entrada.metricas.semRespostaHa3Dias ?? 0,
        janelasFechandoEm24h: entrada.metricas.janelasFechandoEm24h ?? 0,
        compromissosVencidos: entrada.metricas.compromissosVencidos ?? 0,
        reunioesMarcadas: entrada.metricas.reunioesMarcadas ?? 0,
        novosContatos: entrada.metricas.novosContatos ?? 0,
      },
      conversas: entrada.conversas.slice(0, 40).map((c) => ({
        leadId: c.leadId,
        etapa: c.etapa,
        temperatura: temperaturaConhecida(c.temperatura),
        scoreIntencao: c.scoreIntencao,
        diasSemContato: c.diasSemContato,
        janelaFechaEmHoras: c.janelaFechaEmHoras,
        responsavel: c.responsavel,
        resumo: c.resumo,
        alertas: c.alertas.filter((a) => ALERTAS_DO_PULSO.includes(a)),
        compromissoVencido: c.compromissoVencido,
      })),
      pulsoAnterior: entrada.pulsoAnterior,
    },
    // O Pulso não é de um contato: é do dia. Sem nome e sem empresa para
    // pseudonimizar — o que entra já vem por `lead-xxxxxx`.
    { leadId: `pulso-${entrada.diaIso}`, nome: null, empresa: null },
    {},
  );

  // Prioridade que cita lead que não estava na lista não vira linha na tela.
  const prioridades = executada.saida.prioridades.flatMap((p) => {
    const conversa = porLead.get(p.leadId);
    if (conversa === undefined) return [];
    return [
      {
        ...p,
        conversation_id: conversa.conversationId,
        organization_id: conversa.organizationId,
        nome: conversa.nome,
      },
    ];
  });

  const pulsoId = await gravarPulso({
    cliente: contexto.cliente,
    dia: entrada.diaIso,
    escopo: entrada.escopo,
    userId: payload.user_id ?? null,
    saida: { ...executada.saida, prioridades },
    metricas: entrada.metricas,
    aiRunId: executada.aiRunId,
    promptVersion: executada.promptVersion,
  });

  contexto.logger.info('pulso do dia escrito', {
    pulso_id: pulsoId,
    dia: entrada.diaIso,
    escopo: entrada.escopo,
    conversas: entrada.conversas.length,
    prioridades: prioridades.length,
    descartadas: executada.saida.prioridades.length - prioridades.length,
  });

  return {
    proposito: 'pulso_do_dia',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { pulso_id: pulsoId, prioridades: prioridades.length },
  };
}

/** Os alertas que o prompt conhece. O que não está aqui não entra na entrada dele. */
const ALERTAS_DO_PULSO: readonly string[] = [
  'reclamacao',
  'concorrente_citado',
  'pediu_proposta',
  'pronto_para_fechar',
  'risco_perda',
];

// ---------------------------------------------------------------------------
// O despachante
// ---------------------------------------------------------------------------

/**
 * A IA lê o NOME do candidato — a metade que a conta não alcança.
 *
 * `app.radar_pontuar` soma nota, avaliações, categoria e cidade. "Fotografia
 * Silva — Formaturas" e "Fotografia Silva — Casamentos" recebem dela a MESMA
 * pontuação, e só um dos dois atende a KOMUNE. Quem separa os dois é a leitura.
 *
 * Três decisões que valem estar escritas:
 *
 * 1. **O veredito não muda o score.** Ele vira coluna própria na fila. Misturar
 *    os dois faria a opinião do modelo reordenar o trabalho sem que ninguém
 *    soubesse de onde veio a mudança — e o score é auditável justamente por ser
 *    aritmética.
 * 2. **Id que o modelo inventou é descartado**, como no Pulso e na ficha. O
 *    banco ignora o que não existe, e aqui o número descartado vira log: se o
 *    modelo passar a devolver lixo, alguém vê antes de o lixo virar dado.
 * 3. **Lote de 20, e a chave é da RODADA.** 277 candidatos numa chamada seriam
 *    uma conta grande tomada por um clique. A chave era do DIA, e isso não eram
 *    "8 lotes" para 155 candidatos: eram oito DIAS, porque a segunda chamada do
 *    mesmo dia era recusada por idempotência, em silêncio (consertado em
 *    25/09/2026, migração 20261001150000).
 */
async function triarCandidatos(
  contexto: ContextoDaIa,
  bruto: unknown,
): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDaTriagem, bruto);
  const entrada = await entradaDaTriagem(contexto.cliente, payload.limite);

  if (entrada.candidatos.length === 0) {
    return { proposito: 'triar_candidato', feito: false, motivo: 'nenhum_candidato_novo' };
  }

  // O modelo recebe o NÚMERO da lista, nunca o uuid: o pseudonimizador lê uuid
  // como documento e o troca por `[[DOCUMENTO_1]]` — o que está certo, e faria o
  // veredito voltar sem dono. O mapa de volta fica aqui, como no Pulso.
  const porNumero = new Map<string, string>();
  const pedidos = entrada.candidatos.map((c, i) => {
    const numero = String(i + 1);
    porNumero.set(numero, String(c.id ?? ''));
    return {
      id: numero,
      nome: String(c.nome ?? ''),
      categoriaDaFonte: typeof c.categoriaDaFonte === 'string' ? c.categoriaDaFonte : null,
      categoriaDoCrm: typeof c.categoriaDoCrm === 'string' ? c.categoriaDoCrm : null,
      cidade: typeof c.cidade === 'string' ? c.cidade : null,
      bairro: typeof c.bairro === 'string' ? c.bairro : null,
    };
  });

  const executada = await executar(
    contexto,
    triagemDoRadarV2,
    {
      oQueProcuramos: entrada.oQueProcuramos,
      categorias: entrada.categorias,
      candidatos: pedidos,
    },
    // A triagem não é de um contato: é de um LOTE de nomes públicos que a fonte
    // publicou. Não há pessoa para pseudonimizar — o nome do negócio É a
    // pergunta, e sem ele não existe o que perguntar.
    { leadId: `triagem-${pedidos.length}`, nome: null, empresa: null },
    {},
  );

  // Número que o modelo inventou não vira dado — mesma regra do Pulso e da ficha.
  const vereditos = executada.saida.vereditos.flatMap((v) => {
    const id = porNumero.get(v.id);
    return id === undefined ? [] : [{ ...v, id }];
  });
  // O `aiRunId` vai junto: sem ele a opinião da IA fica na ficha sem de onde
  // ser conferida — qual modelo disse, quando, e por quanto.
  const gravados = await gravarTriagem(contexto.cliente, vereditos, executada.aiRunId);

  contexto.logger.info('candidatos triados pela IA', {
    pedidos: pedidos.length,
    vereditos: executada.saida.vereditos.length,
    descartados: executada.saida.vereditos.length - vereditos.length,
    gravados,
    sim: vereditos.filter((v) => v.veredito === 'sim').length,
    nao: vereditos.filter((v) => v.veredito === 'nao').length,
    incerto: vereditos.filter((v) => v.veredito === 'incerto').length,
  });

  return {
    proposito: 'triar_candidato',
    feito: true,
    aiRunId: executada.aiRunId,
    custoUsd: executada.custoUsd,
    detalhes: { gravados, pedidos: pedidos.length },
  };
}

// ---------------------------------------------------------------------------
// 8. O canal de chegada do lead (só Imova, 06/11/2026)
// ---------------------------------------------------------------------------

/** O meio está em `canal-de-chegada.ts`; aqui só o contrato da fila. */
async function lerOCanal(contexto: ContextoDaIa, bruto: unknown): Promise<ResultadoDoTrabalho> {
  const payload = interpretarPayload(payloadDoCanal, bruto);
  return { proposito: 'identificar_canal', ...(await identificarCanal(contexto, payload)) };
}

const TRABALHOS: Readonly<
  Record<
    PropositoConhecido,
    (contexto: ContextoDaIa, bruto: unknown) => Promise<ResultadoDoTrabalho>
  >
> = {
  transcribe_audio: transcrever,
  summarize_call: resumirLigacao,
  draft_followup: redigirFollowUp,
  classify_inbound: classificarEntrada,
  analisar_conversa: analisarConversa,
  pulso_do_dia: escreverOPulso,
  triar_candidato: triarCandidatos,
  draft_reply: async (contexto, bruto) => ({
    proposito: 'draft_reply',
    ...(await atenderCliente(contexto, bruto)),
  }),
  avaliar_atendimento: async (contexto, bruto) => ({
    proposito: 'avaliar_atendimento',
    ...(await avaliarAtendimento(contexto, bruto)),
  }),
  aconselhar_vendas: async (contexto, bruto) => ({
    proposito: 'aconselhar_vendas',
    ...(await aconselharVendas(contexto, bruto)),
  }),
  identificar_canal: lerOCanal,
  retomar_conversa: async (contexto, bruto) => ({
    proposito: 'retomar_conversa',
    ...(await retomarConversa(contexto, bruto)),
  }),
  resumir_passagem: async (contexto, bruto) => ({
    proposito: 'resumir_passagem',
    ...(await resumirPassagem(contexto, bruto)),
  }),
  responder_decisao: async (contexto, bruto) => ({
    proposito: 'responder_decisao',
    ...(await responderDecisao(contexto, bruto)),
  }),
  sugerir_nota: async (contexto, bruto) => ({
    proposito: 'sugerir_nota',
    ...(await sugerirNota(contexto, bruto)),
  }),
  julgar_despedida: async (contexto, bruto) => ({
    proposito: 'julgar_despedida',
    ...(await julgarDespedida(contexto, bruto)),
  }),
  aprender_acerto: async (contexto, bruto) => ({
    proposito: 'aprender_acerto',
    ...(await aprenderComOAcerto(contexto, bruto)),
  }),
  avaliar_oportunidade: async (contexto, bruto) => ({
    proposito: 'avaliar_oportunidade',
    ...(await avaliarOportunidade(contexto, bruto)),
  }),
  montar_publico: async (contexto, bruto) => ({
    proposito: 'montar_publico',
    ...(await montarPublico(contexto, bruto)),
  }),
  carregar_compradoras: async (contexto, bruto) => ({
    proposito: 'carregar_compradoras',
    ...(await carregarCompradoras(contexto, bruto)),
  }),
  montar_roteiro: async (contexto, bruto) => ({
    proposito: 'montar_roteiro',
    ...(await montarRoteiro(contexto, bruto)),
  }),
};

/**
 * Os trabalhos que têm prompt da Imova. Os outros falam de evento e de fornecedor, e no
 * banco dela saem da fila sem chamar o modelo (ver `tratarTrabalho`).
 */
const TRABALHOS_DA_IMOVA: ReadonlySet<PropositoConhecido> = new Set<PropositoConhecido>([
  // A leitura do cliente (03/11/2026): `analisar_conversa` vira `lerCliente` lá.
  'analisar_conversa',
  // O áudio do cliente, ouvido pelo transcritor próprio e limpo pela
  // `transcricao-audio-imova` (17/12/2026). Antes saía da fila sem transcrição.
  'transcribe_audio',
  // A IA que atende o cliente (06/11/2026).
  'draft_reply',
  // A IA juíza, que dá nota ao atendimento da de cima (06/11/2026).
  'avaliar_atendimento',
  // O conselheiro de vendas, por cliente e por imóvel (09/11/2026).
  'aconselhar_vendas',
  // O canal de chegada do lead: placa, anúncio, rede social ou outros (06 e 09/11/2026).
  'identificar_canal',
  // A IA que atende retoma o contato com quem parou de responder (11/11/2026).
  'retomar_conversa',
  // O resumo da passagem para o corretor (11/11/2026).
  'resumir_passagem',
  // A resposta escrita pelo admin no aviso de decisão (25/11/2026).
  'responder_decisao',
  // A nota sugerida a partir da resposta de um admin (27/11/2026).
  'sugerir_nota',
  // A mensagem do cliente pede resposta ou só encerra (15/12/2026).
  'julgar_despedida',
  // A lição de um acerto, da Avaliadora (01/12/2026).
  'aprender_acerto',
  // O terreno do mercado que pode ser oportunidade de captação (01/12/2026).
  'avaliar_oportunidade',
  // O público de cada anúncio, da Prospecção (02/12/2026).
  'montar_publico',
  // A Prospecção, Etapa 2 (02/12/2026): a carga das construtoras (sem modelo) e o roteiro.
  'carregar_compradoras',
  'montar_roteiro',
]);

/** Os que só existem na Imova. Fora dela, saem da fila sem chamar o modelo. */
const SO_DA_IMOVA: ReadonlySet<PropositoConhecido> = new Set<PropositoConhecido>([
  'identificar_canal',
  'retomar_conversa',
  'resumir_passagem',
  'responder_decisao',
  'sugerir_nota',
  'julgar_despedida',
  'aprender_acerto',
  'avaliar_oportunidade',
  'montar_publico',
  'carregar_compradoras',
  'montar_roteiro',
]);

export async function tratarTrabalho(
  contexto: ContextoDaIa,
  payload: Record<string, unknown>,
): Promise<ResultadoDoTrabalho> {
  const proposito = payload.purpose;
  if (!ePropositoConhecido(proposito)) {
    throw new ErroDeterministico(
      `propósito "${String(proposito)}" não tem tratamento no worker-ai: ` +
        `os que têm são ${Object.keys(TRABALHOS).join(', ')}`,
    );
  }

  // ------------------------------------------------------------------------
  // NA IMOVA, SÓ A LEITURA DO CLIENTE, A IA QUE ATENDE E O CANAL DE CHEGADA (03 e 06/11/2026)
  // ------------------------------------------------------------------------
  // Os outros trabalhos (classificar a mensagem, transcrever áudio, resumir a
  // ligação, redigir follow-up, triar o Radar, o Pulso) têm prompts da KOMUNE:
  // falam de eventos e de fornecedor. No banco da Imova eles se acumularam na fila
  // enquanto não havia worker de IA, e rodá-los agora seria pagar por texto errado.
  // Saem da fila como "sem o que fazer", sem chamar o modelo.
  // A IA que atende o cliente e a IA juíza (06/11/2026) também são da Imova, e só
  // dela, como o conselheiro de vendas e o canal de chegada (09/11/2026): a lista
  // inteira está em `TRABALHOS_DA_IMOVA`.
  //
  // E o inverso (06/11/2026): o canal de chegada é só da Imova. Num banco que não é o
  // dela — ou cuja empresa o worker não conseguiu ler — `identificar_canal` sai da fila
  // do mesmo jeito, sem chamar o modelo.
  const daEmpresa =
    contexto.empresa === 'imova' ? TRABALHOS_DA_IMOVA.has(proposito) : !SO_DA_IMOVA.has(proposito);
  if (!daEmpresa) {
    contexto.logger.info('trabalho fora da IA desta empresa: sai da fila sem chamar o modelo', {
      proposito,
      empresa: contexto.empresa ?? null,
    });
    return { proposito, feito: false, motivo: 'fora_da_ia_da_empresa' };
  }

  // ------------------------------------------------------------------------
  // A PERGUNTA DE SUPRESSÃO, ANTES DE QUALQUER COISA (laudo §3.3, RF-CON-18)
  // ------------------------------------------------------------------------
  // É a primeira instrução do consumidor, e é assim de propósito: as quatro
  // funções abaixo LEEM a ficha (nome, telefone, e-mail) para montar o
  // contexto da pseudonimização, e a chamada ao modelo custa dinheiro. Fazer
  // a pergunta depois seria fazê-la tarde.
  //
  // A forma é a de `public.proximo_da_fila` e a de `app.komune_proximos`: uma
  // pergunta ao banco, motivo NOMEADO na resposta, e o trabalho devolvido como
  // "sem o que fazer" — nunca como falha. Falha giraria com backoff até a
  // dead-letter, e repetir não muda o mundo: quem pediu para sair continuou
  // tendo pedido para sair.
  //
  // A LIMPEZA da fila é do outro lado (`app.consent_apply` chama
  // `app.ia_cancelar_trabalhos` desde a migração 20260905000803). As duas
  // existem porque nenhuma sozinha basta: a limpeza não alcança a mensagem
  // que um worker já leu, e a pergunta não impede a fila de crescer.
  if (await alvoSuprimido(contexto, proposito, payload)) {
    contexto.logger.warn('trabalho descartado: o alvo está suprimido', {
      proposito,
      chave: typeof payload.chave === 'string' ? payload.chave : null,
      // Sem telefone e sem nome no log, como em todo o resto do worker.
      guardrail: 'RF-CON-18',
    });
    // O resumo da passagem que não vai sair fica registrado, para a tela não esperar.
    if (proposito === 'resumir_passagem')
      await registrarFimSemResumo(contexto, payload, 'suprimido');
    return { proposito, feito: false, motivo: 'alvo_suprimido' };
  }

  // ------------------------------------------------------------------------
  // O QUE O FREIO RECUSA NÃO SE PERDE (Fase 3 do pivô)
  // ------------------------------------------------------------------------
  // `app.ia_enfileirar` anota a dívida de quem PEDE um trabalho com o mês
  // estourado. O que ficava descoberto é o trabalho que entrou na fila ANTES
  // de o mês estourar: os workers consomem quando estão ligados (ADR-04), e
  // entre o enfileiramento e a leitura pode passar meio dia. Sem a anotação,
  // `eDeterministico` conclui a mensagem, a chave fica gasta em `ingest_dedup`
  // e o resumo daquela ligação não acontece nunca mais — a perda em silêncio
  // que `public.ia_trabalho_adiado` existe para impedir.
  //
  // `classificarEntrada` não chega aqui com este erro: ela o trata por dentro,
  // escala a conversa e abre tarefa. Quem assume é gente, e gente não é dívida.
  try {
    // O diário dos agentes (30/11/2026) anota o começo e o fim, e nunca segura a tarefa.
    return await comDiario(contexto, proposito, payload, () =>
      TRABALHOS[proposito](contexto, payload),
    );
  } catch (erro) {
    if (erro instanceof OrcamentoEsgotadoError) {
      await anotarDividaDoOrcamento(contexto, proposito, payload, erro.motivo);
    }
    throw erro;
  }
}

/**
 * A dívida do que foi lido e não pôde ser feito.
 *
 * Nada aqui sobe: quem chama está no caminho de concluir uma mensagem da fila,
 * e uma exceção faria a mesma recusa girar com backoff até a dead-letter. O
 * pior caso é a dívida não ser anotada — e ela vira aviso no log, que é onde
 * alguém a encontra.
 */
async function anotarDividaDoOrcamento(
  contexto: ContextoDaIa,
  proposito: PropositoConhecido,
  payload: Record<string, unknown>,
  motivo: string,
): Promise<void> {
  const chave = typeof payload.chave === 'string' ? payload.chave : '';
  if (chave === '') {
    // Sem chave não há dívida possível: a esteira recusa mensagem sem chave, e
    // inventar uma criaria um trabalho que ninguém reconhece como repetido.
    contexto.logger.warn('o freio recusou um trabalho sem chave: não há dívida a anotar', {
      proposito,
      motivo,
    });
    return;
  }
  try {
    const anotada = await adiarTrabalho(contexto.cliente, proposito, chave, payload, motivo);
    contexto.logger.warn('trabalho adiado pelo freio do orçamento', {
      proposito,
      chave,
      motivo,
      anotada,
    });
  } catch (erro) {
    contexto.logger.error('não consegui anotar a dívida do orçamento: o trabalho pode se perder', {
      proposito,
      chave,
      motivo,
      erro: erro instanceof Error ? erro.message : String(erro),
    });
  }
}

/**
 * O alvo deste trabalho está suprimido?
 *
 * Quem responde é o Postgres (`app.ia_trabalho_suprimido`, pela boca
 * `public.ia_alvo_suprimido`), porque é lá que o estado mora e é lá que ele
 * muda — repetir a regra em TypeScript criaria uma segunda verdade que
 * envelhece sozinha (ADR-03).
 *
 * Erro de rede aqui NÃO libera o trabalho: a exceção sobe, a mensagem volta
 * para a fila com backoff e alguém tenta de novo. "Não sei" não pode virar
 * "então vou" — é a mesma decisão que a portaria do Radar toma quando o
 * robots.txt fica inalcançável.
 */
async function alvoSuprimido(
  contexto: ContextoDaIa,
  proposito: PropositoConhecido,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const { data, error } = await contexto.cliente.rpc('ia_alvo_suprimido', {
    p_purpose: proposito,
    p_payload: payload,
  });
  if (error) throw new ErroDaEsteira('ia_alvo_suprimido', error.message);
  const resposta = (data ?? {}) as Record<string, unknown>;
  return resposta.suprimido === true;
}

// ---------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------

function interpretarPayload<T>(schema: z.ZodType<T>, bruto: unknown): T {
  const lido = schema.safeParse(bruto);
  if (!lido.success) {
    const problemas = lido.error.issues
      .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('; ');
    throw new ErroDeterministico(`payload da fila fora do contrato — ${problemas}`);
  }
  return lido.data;
}

function contatoDoPrompt(ficha: {
  organizationId: string | null;
  nome: string | null;
  empresa: string | null;
  telefones: string[];
  emails: string[];
  instagram: string | null;
}): {
  leadId: string;
  nome: string | null;
  empresa: string | null;
  telefones: string[];
  emails: string[];
  instagram: string | null;
} {
  return {
    leadId: leadIdCurto(ficha.organizationId),
    nome: ficha.nome,
    empresa: ficha.empresa,
    telefones: ficha.telefones,
    emails: ficha.emails,
    instagram: ficha.instagram,
  };
}

function intencaoConhecida(valor: string | null): Intencao | null {
  return valor !== null && (INTENCOES as readonly string[]).includes(valor)
    ? (valor as Intencao)
    : null;
}

async function jaRecebeuAudio(cliente: ClienteDoBanco, conversationId: string): Promise<boolean> {
  const { count } = await cliente
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', conversationId)
    .eq('direction', 'in')
    .eq('type', 'audio');
  return (count ?? 0) > 0;
}

interface ResumoLido {
  readonly resumo: string;
  readonly combinado: string | null;
  readonly objecoes: string[];
}

/** O resumo é lido de onde a tela lê. Um lugar só, e é o mesmo dos dois lados. */
async function lerResumoDaFicha(
  cliente: ClienteDoBanco,
  activityId: string,
): Promise<ResumoLido | null> {
  const { data } = await cliente
    .from('activities')
    .select('metadata')
    .eq('id', activityId)
    .maybeSingle();
  const metadata = (data as { metadata?: unknown } | null)?.metadata;
  if (typeof metadata !== 'object' || metadata === null) return null;
  const guardado = (metadata as Record<string, unknown>).resumo_ia;
  if (typeof guardado !== 'object' || guardado === null) return null;
  const linha = guardado as Record<string, unknown>;
  const resumo = typeof linha.resumo === 'string' ? linha.resumo : null;
  if (resumo === null || resumo.trim() === '') return null;
  return {
    resumo,
    combinado: typeof linha.combinado === 'string' ? linha.combinado : null,
    objecoes: Array.isArray(linha.objecoes)
      ? linha.objecoes.filter((o): o is string => typeof o === 'string')
      : [],
  };
}

async function conversaDaFicha(
  cliente: ClienteDoBanco,
  organizationId: string,
): Promise<string | null> {
  const { data } = await cliente
    .from('conversations')
    .select('id')
    .eq('organization_id', organizationId)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

async function audioQueExiste(contexto: ContextoDaIa, slug: string | null): Promise<string | null> {
  if (slug === null || slug.trim() === '') return null;
  const { data } = await contexto.cliente
    .from('audio_assets')
    .select('slug')
    .eq('slug', slug)
    .maybeSingle();
  if (data !== null) return slug;
  contexto.logger.warn('o modelo sugeriu um áudio que não existe na biblioteca', { slug });
  return null;
}

/**
 * "O orçamento acabou" vira trabalho para gente.
 *
 * A tarefa é como o Tríade fala com uma pessoa. Vai para quem responde pela
 * conversa; sem dono, nasce sem dono e cai na fila geral — que é o que
 * `app.wa_bot_de_entrada` já faz, e é melhor que não existir. Se nem isso der
 * certo, a linha de `ai_runs` em `bloqueado` continua lá: perder o registro
 * seria pior que perder o aviso.
 */
async function abrirTarefaDeOrcamento(
  contexto: ContextoDaIa,
  conversa: ConversaDoFio,
  messageId: string,
): Promise<string | null> {
  const { data, error } = await contexto.cliente
    .from('tasks')
    .insert({
      title: 'Orçamento de IA esgotado — responda à mão',
      description:
        `A mensagem ${messageId} chegou e o robô não pôde ler: o orçamento de IA do mês acabou. ` +
        'A conversa está pausada e esperando alguém.',
      kind: 'message',
      due_at: new Date().toISOString(),
      assignee_id: conversa.assigneeId,
      organization_id: conversa.organizationId,
      contact_id: conversa.contactId,
      origin: 'system',
      priority: 1,
    })
    .select('id')
    .single();

  if (error) {
    contexto.logger.warn('não deu para abrir a tarefa do orçamento', { erro: error.message });
    return null;
  }
  return (data as { id: string }).id;
}

export type { MapaDePseudonimos };
