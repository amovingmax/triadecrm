/**
 * worker-ai — a IA do Tríade (ADR-05, ADR-09, ADR-10; anexos R08 e R13).
 *
 * O laço lê uma fila, trata as mensagens, bate ponto, repete. Na Imova, até cinco
 * tarefas ao mesmo tempo, uma por conversa; na KOMUNE, uma de cada vez
 * (`ia/escala.ts`). Toda a inteligência de guardrail está uma camada abaixo —
 * em `packages/prompts`, que é o único caminho até a API —, e toda a
 * contabilidade está no Postgres, que recalcula o custo a partir dos tokens
 * (ADR-03). Este arquivo não monta prompt, não decide preço e não envia nada.
 *
 * Uma fila só (`ai_jobs`), ao contrário das três do coletor: os trabalhos têm a
 * mesma ordem de grandeza de tempo (uma chamada ao modelo). O que os separa é o `purpose` dentro da mensagem, e é o
 * `purpose` que também separa o custo em `ai_runs`.
 *
 * ## O que ele NUNCA faz
 *
 * Não envia mensagem de WhatsApp. O rascunho que a IA escreve entra em
 * `message_drafts` como `pendente` e espera uma pessoa aprovar (ADR-05,
 * RF-CON-22). Quem garante isso não é este código: é o gatilho
 * `app.message_drafts_guard`, que exige `auth.uid()` — e um worker com chave de
 * serviço não tem `auth.uid()`. A automação não aprova a si mesma nem em teoria.
 *
 * Encerramento: SIGINT e SIGTERM param depois das mensagens já lidas, nunca no meio.
 * Mensagem interrompida volta sozinha quando o `visibility timeout` expira, mas
 * terminar o que já começou é mais barato que reprocessar — e reprocessar uma
 * chamada ao modelo é gastar de novo.
 */
import { clienteAnthropic } from '../ia/cliente';
import { escalaDaEmpresa, rodarEscala } from '../ia/escala';
import { rodarAssistente } from '../ia/laco-do-assistente';
import { eDeterministico, tratarTrabalho } from '../ia/tarefas';
import {
  FILAS_DA_IA,
  type MensagemDaFila,
  chaveDaMensagem,
  concluirDaIa,
  criarClienteDaIa,
  falharDaIa,
  lerFilaDaIa,
} from '../ia/fila';
import { criarPulso } from '../lib/pulso';

import { ASR_PADRAO, VOCABULARIO_IMOVA, type ConfiguracaoDoAsr } from '../ia/asr';
import {
  PROMPTS_DA_CHAMADA_DE_TESTE,
  chamadaDeTeste,
  ePromptDaChamadaDeTeste,
} from '../ia/chamada-de-teste';
import {
  relatorioDaBateria,
  rodarBateria,
  fotosLiberadasDoAmbiente,
  trocasDoCadernoDoAmbiente,
} from '../ia/bateria-do-atendente';
import { ENSAIOS, eEnsaio, ensaiarAtendente, relatorioDoEnsaio } from '../ia/ensaio-do-atendente';
import { ensaiarRetomada, relatorioDaRetomada } from '../ia/ensaio-da-retomada';
import { ensaiarResumo, relatorioDoResumo } from '../ia/ensaio-do-resumo';
import { ensaiarNota, relatorioDaNota } from '../ia/ensaio-da-nota';
import { ensaiarAcerto, relatorioDoAcerto } from '../ia/ensaio-do-acerto';
import { ensaiarOportunidade, relatorioDaOportunidade } from '../ia/ensaio-da-oportunidade';
import { ensaiarPublico, relatorioDoPublico } from '../ia/ensaio-do-publico';
import { ensaiarCompradoras, ensaiarRoteiro, relatorioDoRoteiro } from '../ia/ensaio-do-roteiro';
import type { ContextoDaIa } from '../ia/execucao';
import { criarBuscaNoMapa, nominatimDaIa } from '../ia/mapa';

/** O balde privado das mídias recebidas (migração 20260905000201). */
const BALDE_DE_MIDIAS = 'mensagens';

/**
 * O provedor de transcrição sai de `app_settings.ia.crm_inteligente.transcricao`,
 * não do código: trocar Groq por faster-whisper no dia em que a máquina dedicada
 * existir é um `update`, não um deploy.
 */
async function lerConfigDaTranscricao(
  cliente: ReturnType<typeof criarClienteDaIa>,
): Promise<ConfiguracaoDoAsr> {
  const { data } = await cliente
    .from('app_settings')
    .select('value')
    .eq('key', 'ia.crm_inteligente')
    .maybeSingle();
  const valor = (data?.value ?? {}) as Record<string, unknown>;
  const t = (valor.transcricao ?? {}) as Record<string, unknown>;
  return {
    provedor: typeof t.provedor === 'string' ? t.provedor : ASR_PADRAO.provedor,
    modelo: typeof t.modelo === 'string' ? t.modelo : ASR_PADRAO.modelo,
    duracaoMaximaSeg:
      typeof t.duracao_maxima_seg === 'number' ? t.duracao_maxima_seg : ASR_PADRAO.duracaoMaximaSeg,
  };
}
import type { WorkerContext } from '../lib/context';

/** Descanso entre voltas quando a fila está vazia. */
const DESCANSO_MS = 5_000;

/**
 * Quantas mensagens por leitura. Três, e não dez: cada uma é uma chamada paga a
 * um modelo, e o `visibility timeout` de `ai_jobs` é de 5 minutos — puxar um
 * lote grande e demorar nele é devolver o fim do lote para a fila.
 */
const POR_LEITURA = 3;

export async function runAi(ctx: WorkerContext<'ai'>): Promise<number> {
  const { env, logger, opcoes } = ctx;
  const umaVez = opcoes['uma-vez'] === true;
  // `--chamada-de-teste` mede a ficha da conversa (o de sempre);
  // `--chamada-de-teste=canal-de-chegada --foto=…` mede o canal com uma foto de teste.
  const pedidoDeMedida = opcoes['chamada-de-teste'];
  const medir = pedidoDeMedida !== undefined;
  if (typeof pedidoDeMedida === 'string' && !ePromptDaChamadaDeTeste(pedidoDeMedida)) {
    logger.error('chamada de teste para um prompt que ela não mede', {
      pedido: pedidoDeMedida,
      aceitos: PROMPTS_DA_CHAMADA_DE_TESTE.join(', '),
    });
    return 2;
  }

  // `--ensaio=atendente-imova` (11/11/2026): os cenários da IA que atende contra o modelo.
  const pedidoDeEnsaio = opcoes.ensaio;
  if (pedidoDeEnsaio !== undefined && !eEnsaio(pedidoDeEnsaio)) {
    logger.error('ensaio que não existe', {
      pedido: String(pedidoDeEnsaio),
      aceitos: ENSAIOS.join(', '),
    });
    return 2;
  }

  const cliente = criarClienteDaIa(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  // O cliente real e o dublê entram pelo mesmo lugar: `ANTHROPIC_BASE_URL`
  // apontada para o dublê local faz este mesmo binário, com este mesmo SDK,
  // rodar o caminho inteiro sem credencial nenhuma.
  const modelo = clienteAnthropic({
    chave: env.ANTHROPIC_API_KEY,
    baseUrl: env.ANTHROPIC_BASE_URL,
  });
  // Quem ouve o áudio não é o Claude (a API dele não transcreve). O transcritor é
  // opcional: sem ele o worker sobe e trabalha todo o resto, e só a tarefa de áudio
  // recusa — com nome, no log (CRM Inteligente, Fase 1). Desde 17/12/2026, com
  // `TRANSCRITOR_URL` quem ouve é o transcritor próprio (Whisper aberto numa máquina
  // nossa) e a voz do cliente não sai para outra empresa; sem ele, a Groq.
  const transcricaoDoBanco = await lerConfigDaTranscricao(cliente);
  const proprio = env.TRANSCRITOR_URL !== undefined;
  if (!proprio && env.GROQ_API_KEY === undefined) {
    logger.warn('sem TRANSCRITOR_URL nem GROQ_API_KEY: áudio recebido não vira transcrição', {
      provedor: transcricaoDoBanco.provedor,
    });
  }
  // De que empresa é o banco: na Imova a leitura da conversa é a do cliente de
  // imobiliária (03/11/2026). Falhar aqui não derruba o worker: sem a resposta, ele
  // segue no caminho de sempre, que é o que já rodava.
  const { data: empresa, error: erroDaEmpresa } = await cliente.rpc('empresa_do_banco');
  if (erroDaEmpresa) {
    logger.warn('não deu para ler de que empresa é o banco', { erro: erroDaEmpresa.message });
  }
  // A busca no mapa da IA que atende (Imova, v7, 23/11/2026): só com o User-Agent que a
  // política do OpenStreetMap pede. Sem ele, a IA responde pela v6, sem ferramenta.
  const mapa =
    empresa === 'imova' && env.NOMINATIM_USER_AGENT !== undefined
      ? criarBuscaNoMapa({
          cliente,
          logger,
          nominatim: nominatimDaIa({
            userAgent: env.NOMINATIM_USER_AGENT,
            ...(env.NOMINATIM_URL === undefined ? {} : { baseUrl: env.NOMINATIM_URL }),
          }),
        })
      : undefined;
  if (empresa === 'imova' && mapa === undefined) {
    logger.warn('sem NOMINATIM_USER_AGENT: a busca no mapa da IA que atende fica desligada (v6)');
  }
  const contexto: ContextoDaIa = {
    cliente,
    modelo,
    logger,
    ...(mapa === undefined ? {} : { mapa }),
    empresa: typeof empresa === 'string' ? empresa : null,
    // A foto que o cliente manda, reconhecida pela IA que atende (Imova, 09/11/2026).
    baldeDeMidias: BALDE_DE_MIDIAS,
    transcritor: {
      balde: BALDE_DE_MIDIAS,
      config: {
        ...(proprio
          ? { ...transcricaoDoBanco, provedor: 'proprio', modelo: 'large-v3-turbo', url: env.TRANSCRITOR_URL }
          : transcricaoDoBanco),
        ...(empresa === 'imova' ? { vocabulario: VOCABULARIO_IMOVA } : {}),
      },
      chave: proprio ? env.TRANSCRITOR_CHAVE : env.GROQ_API_KEY,
    },
  };

  // `BATERIA_CADERNO_B64` (24/11/2026): notas do caderno trocadas SÓ no ensaio, para testar
  // o texto antes de gravar ([{id, texto}] em JSON, em base64). Nada é gravado no caderno.
  // `--ensaio=bateria` (23/11/2026): os 40 casos com a base de produção. Imprime o relatório
  // e, entre as marcas, o resultado inteiro em JSON, para guardar e comparar versões.
  if (pedidoDeEnsaio === 'bateria') {
    const numero = (chave: string, padrao: number): number => {
      const valor = Number(opcoes[chave]);
      return typeof opcoes[chave] === 'string' && Number.isFinite(valor) && valor > 0
        ? valor
        : padrao;
    };
    const pedida = numero('versao', 21);
    const versoes = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21] as const;
    const versao = versoes.find((v) => v === pedida) ?? 21;
    // `BATERIA_FOTOS_B64` (08/12/2026): a lista das fotos liberadas SÓ no ensaio da v13
    // ([{codigo, fotos_de, quantas}] em JSON, em base64), antes de ela existir no banco.
    const fotosDoEnsaio = fotosLiberadasDoAmbiente(process.env.BATERIA_FOTOS_B64);
    const r = await rodarBateria(contexto, {
      versao,
      repeticoes: Math.min(5, Math.trunc(numero('repeticoes', 1))),
      tetoUsd: Math.min(20, numero('teto', 8)),
      juiza: opcoes.juiza !== 'nao',
      casos: typeof opcoes.casos === 'string' ? opcoes.casos.split(',') : [],
      trocasDoCaderno: trocasDoCadernoDoAmbiente(process.env.BATERIA_CADERNO_B64),
      ...(fotosDoEnsaio === null ? {} : { fotosLiberadas: fotosDoEnsaio }),
    });
    logger.info('bateria concluída', {
      prompt: r.promptVersion,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.falhas.length === 0).length,
      custo_usd: r.custoUsd,
      parou_em: r.parouEm,
    });
    process.stdout.write(relatorioDaBateria(r));
    process.stdout.write(
      `\n=====BATERIA-JSON=====\n${JSON.stringify(r)}\n=====FIM-BATERIA-JSON=====\n`,
    );
    return 0;
  }

  // `--ensaio=retomada` (25/11/2026): dez conversas pelo retomar-conversa@v2 de verdade,
  // com a rede de segurança do worker. Nunca manda mensagem; grava só ai_runs.
  // `--ensaio=resumo` (25/11/2026): cinco passagens pelo resumo-da-passagem@v1 de verdade,
  // com a conferência do worker. Não grava resumo nem toca conversa; grava só ai_runs.
  if (pedidoDeEnsaio === 'resumo') {
    const repeticoes = Math.min(5, Math.max(1, Math.trunc(Number(opcoes.repeticoes) || 1)));
    const tetoUsd = Math.min(2, Math.max(0.05, Number(opcoes.teto) || 0.5));
    const r = await ensaiarResumo(contexto, { repeticoes, tetoUsd });
    logger.info('ensaio do resumo concluído', {
      prompt: r.promptVersion,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.certo).length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDoResumo(r));
    process.stdout.write(
      `\n=====RESUMO-JSON=====\n${JSON.stringify(r)}\n=====FIM-RESUMO-JSON=====\n`,
    );
    return 0;
  }

  // `--ensaio=nota` (27/11/2026): doze respostas de admins pelo nota-da-resposta@v1 de
  // verdade, com a rede do worker. Não grava sugestão nem caderno; grava só ai_runs.
  if (pedidoDeEnsaio === 'nota') {
    const repeticoes = Math.min(5, Math.max(1, Math.trunc(Number(opcoes.repeticoes) || 1)));
    const tetoUsd = Math.min(2, Math.max(0.05, Number(opcoes.teto) || 0.5));
    const r = await ensaiarNota(contexto, { repeticoes, tetoUsd });
    logger.info('ensaio da nota concluído', {
      prompt: r.promptVersion,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.certo).length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDaNota(r));
    process.stdout.write(`\n=====NOTA-JSON=====\n${JSON.stringify(r)}\n=====FIM-NOTA-JSON=====\n`);
    return 0;
  }

  // `--ensaio=acerto` (01/12/2026): os doze momentos em que um cliente esquentou, reescritos
  // como conversas inventadas, e um que soma a uma lição que já espera, pelo
  // licao-do-acerto@v1 de verdade e pela rede do worker. Lê o caderno de produção; não grava
  // acerto, sugestão nem caderno; grava só ai_runs.
  if (pedidoDeEnsaio === 'acerto') {
    const repeticoes = Math.min(5, Math.max(1, Math.trunc(Number(opcoes.repeticoes) || 1)));
    const tetoUsd = Math.min(3, Math.max(0.05, Number(opcoes.teto) || 1.5));
    const casos =
      typeof opcoes.casos === 'string' && opcoes.casos.trim() !== ''
        ? opcoes.casos.split(',').map((c) => c.trim().toUpperCase())
        : [];
    const r = await ensaiarAcerto(contexto, { repeticoes, tetoUsd, casos });
    logger.info('ensaio da Avaliadora concluído', {
      prompt: r.promptVersion,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.certo).length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDoAcerto(r));
    process.stdout.write(
      `\n=====ACERTO-JSON=====\n${JSON.stringify(r)}\n=====FIM-ACERTO-JSON=====\n`,
    );
    return 0;
  }

  // `--ensaio=oportunidade` (01/12/2026): terrenos com os parecidos pelo
  // oportunidade-de-captacao@v1 de verdade e pela rede do worker. Os casos reais do dia entram
  // por OPORTUNIDADE_CASOS_B64; sem ela, os inventados. Não grava oportunidade; só ai_runs.
  if (pedidoDeEnsaio === 'oportunidade') {
    const repeticoes = Math.min(5, Math.max(1, Math.trunc(Number(opcoes.repeticoes) || 1)));
    const tetoUsd = Math.min(3, Math.max(0.05, Number(opcoes.teto) || 1));
    const casos =
      typeof opcoes.casos === 'string' && opcoes.casos.trim() !== ''
        ? opcoes.casos.split(',').map((c) => c.trim().toUpperCase())
        : [];
    const r = await ensaiarOportunidade(contexto, { repeticoes, tetoUsd, casos });
    logger.info('ensaio das oportunidades concluído', {
      prompt: r.promptVersion,
      origem: r.origem,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.certo).length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDaOportunidade(r));
    process.stdout.write(
      `\n=====OPORTUNIDADE-JSON=====\n${JSON.stringify(r)}\n=====FIM-OPORTUNIDADE-JSON=====\n`,
    );
    return 0;
  }

  // `--ensaio=publico` (02/12/2026): anúncios com o mercado, a procura e uma base de clientes
  // pelo publico-do-anuncio@v1 de verdade e pela rede do worker. Os anúncios e a base de
  // produção entram por PUBLICO_CASOS_B64; sem ela, os inventados. Não grava público.
  // `--ensaio=roteiro` e `--ensaio=compradoras` (02/12/2026): o roteiro da ligação pelo
  // roteiro-do-terreno@v1 de verdade, e a leitura da Receita como a carga do mês, sem gravar.
  if (pedidoDeEnsaio === 'roteiro') {
    const repeticoes = Math.min(5, Math.max(1, Math.trunc(Number(opcoes.repeticoes) || 1)));
    const tetoUsd = Math.min(2, Math.max(0.05, Number(opcoes.teto) || 0.5));
    const r = await ensaiarRoteiro(contexto, { repeticoes, tetoUsd });
    logger.info('ensaio do roteiro concluído', {
      prompt: r.promptVersion,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.certo).length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDoRoteiro(r));
    return 0;
  }
  if (pedidoDeEnsaio === 'compradoras') {
    process.stdout.write(await ensaiarCompradoras());
    return 0;
  }

  if (pedidoDeEnsaio === 'publico') {
    const repeticoes = Math.min(5, Math.max(1, Math.trunc(Number(opcoes.repeticoes) || 1)));
    const tetoUsd = Math.min(3, Math.max(0.05, Number(opcoes.teto) || 1));
    const casos =
      typeof opcoes.casos === 'string' && opcoes.casos.trim() !== ''
        ? opcoes.casos.split(',').map((c) => c.trim().toUpperCase())
        : [];
    const r = await ensaiarPublico(contexto, { repeticoes, tetoUsd, casos });
    logger.info('ensaio da Prospecção concluído', {
      prompt: r.promptVersion,
      origem: r.origem,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.certo).length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDoPublico(r));
    process.stdout.write(
      `\n=====PUBLICO-JSON=====\n${JSON.stringify(r)}\n=====FIM-PUBLICO-JSON=====\n`,
    );
    return 0;
  }

  if (pedidoDeEnsaio === 'retomada') {
    const repeticoes = Math.min(5, Math.max(1, Math.trunc(Number(opcoes.repeticoes) || 1)));
    const tetoUsd = Math.min(2, Math.max(0.05, Number(opcoes.teto) || 0.5));
    // `--horas=4`: a retomada do cliente quente (30/11/2026), com os casos dela.
    const horas = Math.min(23, Math.max(1, Math.trunc(Number(opcoes.horas) || 21)));
    const r = await ensaiarRetomada(contexto, { repeticoes, tetoUsd, horas });
    logger.info('ensaio da retomada concluído', {
      prompt: r.promptVersion,
      respostas: r.respostas.length,
      certas: r.respostas.filter((x) => x.certo).length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDaRetomada(r));
    process.stdout.write(
      `\n=====RETOMADA-JSON=====\n${JSON.stringify(r)}\n=====FIM-RETOMADA-JSON=====\n`,
    );
    return 0;
  }

  if (pedidoDeEnsaio !== undefined) {
    const r = await ensaiarAtendente(contexto);
    logger.info('ensaio concluído', {
      prompt: r.promptVersion,
      modelo: r.modelo,
      acertos: r.acertos,
      cenarios: r.cenarios.length,
      custo_usd: r.custoUsd,
    });
    process.stdout.write(relatorioDoEnsaio(r));
    return r.acertos === r.cenarios.length ? 0 : 1;
  }

  // A medição do GATE 1: uma chamada real, o preço na tela, e sai. Não entra no
  // laço da fila e não toca conversa de ninguém — o dado é o exemplo do prompt.
  if (medir) {
    const t0 = Date.now();
    const r = await chamadaDeTeste(contexto, {
      ...(typeof pedidoDeMedida === 'string' && ePromptDaChamadaDeTeste(pedidoDeMedida)
        ? { prompt: pedidoDeMedida }
        : {}),
      ...(typeof opcoes.foto === 'string' ? { foto: opcoes.foto } : {}),
    });
    logger.info('chamada de teste concluída', {
      ai_run_id: r.aiRunId,
      prompt: r.promptVersion,
      modelo: r.modelo,
      custo_usd: r.custoUsd,
      latencia_ms: Date.now() - t0,
    });
    process.stdout.write(
      [
        `✓ Chamada real ao modelo: ${r.promptVersion} (${r.modelo})`,
        `  custo desta chamada: US$ ${r.custoUsd.toFixed(6)}`,
        `  ai_runs.id: ${r.aiRunId} — tokens e cache estão na linha`,
        `  o modelo devolveu ${r.resposta}`,
        '',
        '  Rode de novo para ver a leitura de cache: a segunda chamada do mesmo',
        '  prompt custa menos, e é dela que sai a projeção do mês.',
        '',
      ].join('\n'),
    );
    return 0;
  }

  const pulso = criarPulso({ cliente, logger, worker: 'ai' });
  const contagens = { tratados: 0, vazios: 0, bloqueados: 0, falhas: 0, custoUsd: 0 };
  const escala = escalaDaEmpresa(contexto.empresa);

  await pulso.bater('ok', FILAS_DA_IA.trabalhos, {
    modo: umaVez ? 'uma-vez' : 'contínuo',
    base_do_modelo: env.ANTHROPIC_BASE_URL ?? 'api oficial',
    empresa: contexto.empresa ?? 'desconhecida',
    ao_mesmo_tempo: escala.vagas,
  });
  pulso.iniciar();
  logger.info('worker-ai pronto', {
    ao_mesmo_tempo: escala.vagas,
    internas_ao_mesmo_tempo: escala.internas,
  });

  const parada = new AbortController();
  const pedirParada = (sinal: string): void => {
    if (parada.signal.aborted) return;
    logger.info('parada pedida: o worker encerra depois das mensagens já lidas', { sinal });
    parada.abort();
  };
  process.on('SIGINT', () => pedirParada('SIGINT'));
  process.on('SIGTERM', () => pedirParada('SIGTERM'));

  const tratar = async (mensagem: MensagemDaFila): Promise<void> => {
    const chave = chaveDaMensagem(mensagem);
    try {
      const resultado = await tratarTrabalho(contexto, mensagem.mensagem);
      await concluirDaIa(cliente, mensagem.msg_id, chave);
      if (resultado.feito) {
        contagens.tratados += 1;
        contagens.custoUsd += resultado.custoUsd ?? 0;
      } else {
        contagens.vazios += 1;
        logger.info('trabalho sem o que fazer', {
          proposito: resultado.proposito,
          motivo: resultado.motivo,
          msg_id: mensagem.msg_id,
        });
      }
    } catch (erro) {
      const texto = erro instanceof Error ? erro.message : String(erro);
      // Determinístico não gira: repetir gastaria a mesma recusa cinco
      // vezes, e no caso da IA gastar de novo é gastar dinheiro de novo.
      // O registro já está em `ai_runs` (e, no bloqueio, numa tarefa).
      if (eDeterministico(erro)) {
        contagens.bloqueados += 1;
        await concluirDaIa(cliente, mensagem.msg_id, chave);
        logger.warn('trabalho concluído sem resultado: erro determinístico', {
          msg_id: mensagem.msg_id,
          chave,
          erro: texto,
        });
        return;
      }
      contagens.falhas += 1;
      const resultado = await falharDaIa(cliente, mensagem.msg_id, chave, texto);
      logger.error('trabalho falhou', {
        msg_id: mensagem.msg_id,
        chave,
        tentativa: resultado.tentativa,
        acao: resultado.acao,
        erro: texto,
      });
    }
  };

  // O Assistente Imova (30/12/2026): os pedidos dos admins, numa fila só deles e ao lado
  // desta. Nunca rejeita: um erro lá não derruba quem atende o cliente.
  const assistente =
    contexto.empresa === 'imova'
      ? rodarAssistente({ contexto, cliente, logger, umaVez, parada: parada.signal })
      : Promise.resolve({ tratados: 0, custoUsd: 0 });

  try {
    await rodarEscala({
      escala,
      porLeitura: POR_LEITURA,
      descansoMs: DESCANSO_MS,
      umaVez,
      parada: parada.signal,
      ler: (quantidade) => lerFilaDaIa(cliente, quantidade),
      tratar,
      depoisDeLer: async (lidas) => {
        pulso.somar(lidas, 0);
        await pulso.bater(contagens.falhas > 0 ? 'degradado' : 'ok', FILAS_DA_IA.trabalhos, {
          ...contagens,
          custo_usd: Math.round(contagens.custoUsd * 1e5) / 1e5,
          modo: umaVez ? 'uma-vez' : 'contínuo',
          ao_mesmo_tempo: escala.vagas,
        });
      },
      logger,
    });

    const doAssistente = await assistente;
    logger.info('worker-ai encerrado', {
      ...contagens,
      pedidos_do_assistente: doAssistente.tratados,
      custo_usd: Math.round(contagens.custoUsd * 1e5) / 1e5,
    });
    await pulso.bater('parado', FILAS_DA_IA.trabalhos, {
      ...contagens,
      encerrado_em: new Date().toISOString(),
    });
    return contagens.falhas > 0 ? 1 : 0;
  } finally {
    // Se o laço dos clientes caiu, o do assistente para junto, para o processo encerrar.
    parada.abort();
    pulso.parar();
  }
}
