import { describe, expect, it } from 'vitest';

import { bancoFalso, type LinhaFalsa, type TabelasFalsas } from './banco-de-teste';
import { clienteDuble } from './duble';
import { ErroDoModelo, RespostaIlegivelError } from './cliente';
import { ErroDeterministico, eDeterministico, tratarTrabalho } from './tarefas';

import { AlvoSuprimidoError, OrcamentoEsgotadoError, type ContextoDaIa } from './execucao';
import type { LogFields, Logger } from '../lib/log';

function loggerDeTeste(): {
  logger: Logger;
  linhas: { nivel: string; msg: string; campos: LogFields }[];
} {
  const linhas: { nivel: string; msg: string; campos: LogFields }[] = [];
  const escrever =
    (nivel: string) =>
    (msg: string, campos?: LogFields): void => {
      linhas.push({ nivel, msg, campos: campos ?? {} });
    };
  return {
    linhas,
    logger: {
      debug: escrever('debug'),
      info: escrever('info'),
      warn: escrever('warn'),
      error: escrever('error'),
    },
  };
}

// Ids de verdade: o payload da fila exige uuid, e um fixture que não passasse
// pelo próprio contrato não provaria nada sobre o worker.
const ORG = '11111111-1111-4111-8111-111111111111';
const CONTATO = '22222222-2222-4222-8222-222222222222';
const CONVERSA = '33333333-3333-4333-8333-333333333333';
const MENSAGEM = '44444444-4444-4444-8444-444444444444';
const ATIVIDADE = '55555555-5555-4555-8555-555555555555';
const NEGOCIO = '66666666-6666-4666-8666-666666666666';
const ROTEIRO = '77777777-7777-4777-8777-777777777777';
const TENTATIVA = '88888888-8888-4888-8888-888888888888';
const PERFIL = '99999999-9999-4999-8999-999999999999';

const ARVORE = [
  {
    id: 'abertura',
    texto: 'Bom dia! Aqui é a Heloísa, da Komune. Falo com quem cuida dos eventos?',
    saidas: [
      { rotulo: 'Sou eu, pode falar', destino: 'gancho_fornecedor' },
      { rotulo: 'Não é comigo', destino: 'pedir_decisor' },
    ],
  },
  {
    id: 'gancho_fornecedor',
    texto: 'A Komune é um app de eventos daqui de Natal. Quantos eventos vocês fazem por mês?',
    saidas: [{ rotulo: 'Ele respondeu quantos', destino: 'obj_comissao' }],
  },
  {
    id: 'obj_comissao',
    texto: 'Os 8% só existem sobre o evento que chegou pela Komune e fechou.',
    saidas: [{ rotulo: 'Ficou de pensar', destino: 'fim_retorna' }],
  },
  { id: 'fim_retorna', texto: 'Perfeito, eu ligo terça. Obrigada!', saidas: [] },
];

function tabelas(): TabelasFalsas {
  return {
    ai_runs: [],
    tasks: [],
    message_drafts: [],
    audio_assets: [{ slug: 'aeb-taxa-8-porcento' }],
    organizations: [
      {
        id: ORG,
        owner_id: PERFIL,
        name: 'Buffet Aurora',
        phone_e164: '+5584999880011',
        vip: false,
      },
    ],
    profiles: [{ id: PERFIL, is_active: true, role: 'admin', created_at: '2026-01-01' }],
    contacts: [
      {
        id: CONTATO,
        full_name: 'Joana Medeiros',
        first_name: 'Joana',
        phone_e164: '+5584999880011',
        email: 'joana@buffetaurora.com.br',
        instagram_handle: '@buffetaurora',
      },
    ],
    organization_categories: [
      {
        organization_id: ORG,
        categories: { slug: 'buffet_adulto_corporativo', group: 'alimentos_bebidas' },
      },
    ],
    conversations: [
      {
        id: CONVERSA,
        organization_id: ORG,
        contact_id: CONTATO,
        peer_phone_e164: '+5584999880011',
        ai_summary: null,
        ai_intent: null,
        ai_confidence: null,
        bot_paused: false,
        status: 'aguardando_nos',
        last_message_at: '2026-09-05T10:00:00Z',
      },
    ],
    messages: [
      {
        id: MENSAGEM,
        conversation_id: CONVERSA,
        organization_id: ORG,
        contact_id: CONTATO,
        type: 'audio',
        direction: 'in',
        body: null,
        transcript: null,
      },
    ],
    activities: [
      {
        id: ATIVIDADE,
        body: 'Achou 8% salgado, mas ouviu. Pediu retorno terça de manhã.',
        deal_id: NEGOCIO,
        metadata: { com_quem: 'decisor' },
      },
    ],
    interaction_outcomes: [{ id: 7, slug: 'lig_atendeu_retorna' }],
    call_scripts: [{ id: ROTEIRO, arvore: ARVORE }],
    call_attempts: [
      {
        id: TENTATIVA,
        organization_id: ORG,
        contact_id: CONTATO,
        activity_id: ATIVIDADE,
        variante: 'fornecedor',
        duracao_seg: 214,
        caminho_script: ['abertura', 'gancho_fornecedor', 'obj_comissao', 'fim_retorna'],
        capturas: { eventos_por_mes: '6', retorno_combinado: 'terça de manhã' },
        script_id: ROTEIRO,
        outcome_id: 7,
      },
    ],
  };
}

function montar(dubleOpcoes = {}, extras: TabelasFalsas = {}) {
  const banco = bancoFalso({ ...tabelas(), ...extras });
  const { logger, linhas } = loggerDeTeste();
  const duble = clienteDuble(dubleOpcoes);
  const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger };
  return { banco, contexto, linhas, duble };
}

describe('1. transcrever o áudio recebido (R13, RF-CON-27)', () => {
  it('grava a transcrição reidratada e, no MVP, manda a conversa para uma pessoa', async () => {
    const { banco, contexto, duble } = montar();

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'transcribe_audio',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
      transcricao_bruta:
        'oi é... aqui é a Joana do Buffet Aurora, tipo assim eu tenho interesse sim',
      confianca_asr: 0.92,
      duracao_seg: 22,
      contexto: null,
    });

    expect(resultado.feito).toBe(true);
    expect(duble.chamadas).toEqual(['transcricao']);

    const mensagem = banco.tabelas.messages?.[0] as LinhaFalsa;
    // Reidratada: quem lê `messages.transcript` é gente, e ela precisa do nome.
    expect(String(mensagem.transcript)).toContain('Joana');
    expect(String(mensagem.transcript)).not.toContain('[[NOME_');
    // E a hesitação saiu, então o texto gravado não é o que entrou.
    expect(String(mensagem.transcript)).not.toContain('é...');

    // Mas o que ficou em ai_runs continua pseudonimizado (ADR-09).
    const corrida = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(JSON.stringify(corrida.output)).not.toContain('Joana');
    expect(JSON.stringify(corrida.output)).toContain('[[NOME_');
    expect(corrida.conversation_id).toBe(CONVERSA);

    // RF-CON-27: no MVP, áudio recebido é sempre de gente.
    const conversa = banco.tabelas.conversations?.[0] as LinhaFalsa;
    expect(conversa.bot_paused).toBe(true);
    expect(resultado.detalhes?.destino).toBe('humano');
    expect(resultado.detalhes?.motivos).toContain('mvp_audio_sempre_humano');
    // E nada foi enfileirado para o classificador.
    expect(banco.chamadasDeRpc.filter((c) => c.nome === 'ia_fila_enfileirar')).toHaveLength(0);
  });

  it('na Imova, o áudio transcrito vai para a IA que atende: a conversa não pausa', async () => {
    const { banco, contexto, duble } = montar();
    const daImova: ContextoDaIa = { ...contexto, empresa: 'imova' };

    const resultado = await tratarTrabalho(daImova, {
      purpose: 'transcribe_audio',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
      transcricao_bruta: 'oi é... vi o terreno de Pipa e queria saber o valor do lote',
      confianca_asr: 0.9,
      duracao_seg: 9,
      contexto: null,
    });

    expect(resultado.feito).toBe(true);
    expect(duble.chamadas).toEqual(['transcricao']);
    expect(resultado.detalhes?.destino).toBe('ia_que_atende');
    // A transcrição fica gravada para a IA ler como "[áudio] …".
    const mensagem = banco.tabelas.messages?.[0] as LinhaFalsa;
    expect(String(mensagem.transcript)).not.toBe('null');
    // E o robô não para: bot_paused = IA parada, e cada áudio desligaria a IA.
    const conversa = banco.tabelas.conversations?.[0] as LinhaFalsa;
    expect(conversa.bot_paused).toBe(false);
    // A limpeza é a de imobiliária, não a da KOMUNE.
    const corrida = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(String(corrida.prompt_version)).toBe('transcricao-audio-imova@v2');
  });

  // 28/12/2026: a pessoa descreveu a casa num áudio, as medidas viraram telefone para a
  // conferência, e o CRM ficou sem o texto. O texto já existia: agora ele é gravado.
  const AS_MEDIDAS =
    'O terreno é 1.400 metros quadrados terreno e aqui a casa é, acho que cento e pouco, 120 metros quadrados construídos e lá em cima acho que 40, 50.';

  it('na Imova, áudio que a conferência barraria é gravado como foi ouvido, sem gastar modelo', async () => {
    const { banco, contexto, duble, linhas } = montar();
    const resultado = await tratarTrabalho(
      { ...contexto, empresa: 'imova' },
      {
        purpose: 'transcribe_audio',
        chave: `msg:${MENSAGEM}`,
        message_id: MENSAGEM,
        transcricao_bruta: AS_MEDIDAS,
        confianca_asr: 0.9,
        duracao_seg: 24,
        contexto: null,
      },
    );

    expect(resultado.feito).toBe(true);
    expect(resultado.detalhes).toMatchObject({ destino: 'ia_que_atende', sem_limpeza: true });
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(AS_MEDIDAS);
    // Nada foi ao modelo, nada virou tarefa, e a IA que atende segue na conversa.
    expect(duble.chamadas).toEqual([]);
    expect(banco.tabelas.tasks).toHaveLength(0);
    expect((banco.tabelas.conversations?.[0] as LinhaFalsa).bot_paused).toBe(false);
    // O registro diz o tipo, nunca o trecho.
    const aviso = linhas.find((l) => l.msg.startsWith('áudio gravado como foi ouvido'));
    expect(aviso?.campos.tipos).toEqual(['TELEFONE']);
    expect(JSON.stringify(aviso)).not.toContain('1.400');
  });

  it('e, se o áudio foi mal ouvido, leva o [inaudível] que faz a IA pedir para repetir', async () => {
    const { banco, contexto } = montar();
    await tratarTrabalho(
      { ...contexto, empresa: 'imova' },
      {
        purpose: 'transcribe_audio',
        chave: `msg:${MENSAGEM}`,
        message_id: MENSAGEM,
        transcricao_bruta: AS_MEDIDAS,
        confianca_asr: 0.4,
        duracao_seg: 24,
        contexto: null,
      },
    );
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(`${AS_MEDIDAS} [inaudível]`);
  });

  // 28/12/2026, o segundo áudio: a limpeza saiu, custou, e voltou ilegível. O
  // trabalho do áudio não se repete (entra na fila sem `chave`), então a rede é aqui.
  const PEDIDO_DO_TERRENO = {
    purpose: 'transcribe_audio',
    chave: `msg:${MENSAGEM}`,
    message_id: MENSAGEM,
    transcricao_bruta: ' oi é... vi o terreno de Pipa e queria saber o valor do lote ',
    confianca_asr: 0.9,
    duracao_seg: 9,
    contexto: null,
  };
  const COMO_FOI_OUVIDO = 'oi é... vi o terreno de Pipa e queria saber o valor do lote';

  it.each([
    [
      'veio cortada',
      () =>
        new RespostaIlegivelError('a resposta foi cortada no limite de 8000 tokens', {
          entrada: 900,
          saida: 8000,
          escritaDeCache: 0,
          leituraDeCache: 0,
        }),
      'RespostaIlegivelError',
    ],
    ['caiu na rede', () => new ErroDoModelo('529 sobrecarregado', 529, true), 'ErroDoModelo'],
    ['foi recusada na porta', () => new ErroDoModelo('401 chave inválida', 401, false), 'ErroDoModelo'],
  ])('na Imova, a limpeza que %s não perde o áudio: entra como foi ouvido', async (_caso, falharCom, nome) => {
    const { banco, contexto, linhas } = montar({ falharCom });
    const resultado = await tratarTrabalho({ ...contexto, empresa: 'imova' }, PEDIDO_DO_TERRENO);

    expect(resultado.feito).toBe(true);
    expect(resultado.detalhes).toEqual({
      destino: 'ia_que_atende',
      confianca: 'media',
      sem_limpeza: true,
    });
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(COMO_FOI_OUVIDO);
    // A IA que atende segue na conversa, e a falha fica registrada uma vez só.
    expect((banco.tabelas.conversations?.[0] as LinhaFalsa).bot_paused).toBe(false);
    expect(banco.tabelas.ai_runs).toHaveLength(1);
    expect((banco.tabelas.ai_runs?.[0] as LinhaFalsa).status).toBe('erro');
    // O registro diz qual erro foi, nunca o que o cliente falou.
    const aviso = linhas.find((l) => l.msg === 'áudio gravado como foi ouvido: a limpeza falhou');
    expect(aviso?.campos.erro).toBe(nome);
    expect(JSON.stringify(linhas)).not.toContain('terreno de Pipa');
  });

  it('na Imova, a limpeza que volta fora do combinado também não perde o áudio', async () => {
    const { banco, contexto } = montar({ forcar: { transcricao: { textoLimpo: 42 } } });
    const resultado = await tratarTrabalho({ ...contexto, empresa: 'imova' }, PEDIDO_DO_TERRENO);
    expect(resultado.detalhes?.sem_limpeza).toBe(true);
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(COMO_FOI_OUVIDO);
  });

  it('e o áudio mal ouvido, sem a limpeza, leva o [inaudível]', async () => {
    const { banco, contexto } = montar({ falharCom: () => new RespostaIlegivelError('x') });
    await tratarTrabalho({ ...contexto, empresa: 'imova' }, { ...PEDIDO_DO_TERRENO, confianca_asr: 0.5 });
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(`${COMO_FOI_OUVIDO} [inaudível]`);
  });

  it('mês sem dinheiro: o áudio entra como foi ouvido, sem chamar o modelo', async () => {
    const banco = bancoFalso(tabelas(), {
      rpcs: {
        alvo_suprimido: () => false,
        ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }),
      },
    });
    const duble = clienteDuble();
    const { logger } = loggerDeTeste();
    await tratarTrabalho(
      { cliente: banco.cliente, modelo: duble, logger, empresa: 'imova' },
      PEDIDO_DO_TERRENO,
    );
    expect(duble.chamadas).toEqual([]);
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(COMO_FOI_OUVIDO);
  });

  it('quem pediu para sair continua fora: o áudio dele não é tratado', async () => {
    const banco = bancoFalso(tabelas(), {
      rpcs: { alvo_suprimido: () => true, ia_pode_gastar: () => ({ pode: true, motivo: null }) },
    });
    const { logger } = loggerDeTeste();
    const antes = (banco.tabelas.messages?.[0] as LinhaFalsa).transcript;
    await expect(
      tratarTrabalho(
        { cliente: banco.cliente, modelo: clienteDuble(), logger, empresa: 'imova' },
        PEDIDO_DO_TERRENO,
      ),
    ).rejects.toBeInstanceOf(AlvoSuprimidoError);
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(antes);
  });

  it('na KOMUNE a falha da limpeza continua subindo para a fila', async () => {
    const { banco, contexto } = montar({ falharCom: () => new RespostaIlegivelError('cortada') });
    const antes = (banco.tabelas.messages?.[0] as LinhaFalsa).transcript;
    await expect(tratarTrabalho(contexto, PEDIDO_DO_TERRENO)).rejects.toBeInstanceOf(RespostaIlegivelError);
    expect((banco.tabelas.messages?.[0] as LinhaFalsa).transcript).toBe(antes);
  });

  it('na KOMUNE nada muda: a limpeza é barrada e vira tarefa para gente', async () => {
    const { banco, contexto, duble } = montar();
    await expect(
      tratarTrabalho(contexto, {
        purpose: 'transcribe_audio',
        chave: `msg:${MENSAGEM}`,
        message_id: MENSAGEM,
        transcricao_bruta: AS_MEDIDAS,
        confianca_asr: 0.9,
        duracao_seg: 24,
        contexto: null,
      }),
    ).rejects.toThrow(/guardrail de PII/);
    expect(duble.chamadas).toEqual([]);
    expect(banco.tabelas.tasks).toHaveLength(1);
  });

  it('mensagem que não existe é erro determinístico, não tentativa perdida', async () => {
    const { contexto } = montar();
    await expect(
      tratarTrabalho(contexto, {
        purpose: 'transcribe_audio',
        chave: 'x',
        message_id: '00000000-0000-4000-8000-000000000999',
        transcricao_bruta: 'oi',
        confianca_asr: 0.9,
        duracao_seg: 5,
      }),
    ).rejects.toBeInstanceOf(ErroDeterministico);
  });

  it('payload fora do contrato não vira chamada paga', async () => {
    const { contexto, duble } = montar();
    await expect(
      tratarTrabalho(contexto, {
        purpose: 'transcribe_audio',
        chave: 'x',
        message_id: MENSAGEM,
        confianca_asr: 3,
      }),
    ).rejects.toBeInstanceOf(ErroDeterministico);
    expect(duble.chamadas).toHaveLength(0);
  });
});

describe('2. resumir a ligação (R13 §3.2)', () => {
  it('escreve o resumo onde a linha do tempo lê e enfileira o follow-up', async () => {
    const { banco, contexto, duble } = montar();

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'summarize_call',
      chave: `attempt:${TENTATIVA}`,
      attempt_id: TENTATIVA,
    });

    expect(resultado.feito).toBe(true);
    expect(duble.chamadas).toEqual(['resumo']);

    const atividade = banco.tabelas.activities?.[0] as LinhaFalsa;
    const metadata = atividade.metadata as Record<string, unknown>;
    // O merge preserva o que o gatilho do banco já tinha escrito.
    expect(metadata.com_quem).toBe('decisor');
    const resumo = metadata.resumo_ia as Record<string, unknown>;
    expect(String(resumo.resumo)).toContain('lig_atendeu_retorna');
    expect(resumo.prompt_version).toBe('resumo-ligacao@v1');
    // A regra do R13 §3.2 confere o modelo: os dois acharam o mesmo nó.
    expect(resumo.no_de_virada).toBe('obj_comissao');
    expect(resumo.no_de_virada_por_regra).toBe('obj_comissao');

    // O ciclo continua: liga, resume, ESCREVE. Desde 25/09/2026 o pedido passa
    // por `ia_fila_enfileirar`, e não mais direto pela esteira: a porta larga
    // pulava a lista de propósitos e o freio do orçamento. O `purpose` deixou
    // de ir no payload porque quem o põe agora é `app.ia_enfileirar`.
    const enfileirados = banco.chamadasDeRpc.filter((c) => c.nome === 'ia_fila_enfileirar');
    expect(enfileirados).toHaveLength(1);
    expect(enfileirados[0]?.argumentos.p_purpose).toBe('draft_followup');
    expect(enfileirados[0]?.argumentos.p_key).toBe(`attempt:${TENTATIVA}`);
    expect(enfileirados[0]?.argumentos.p_payload).toMatchObject({
      chave: `attempt:${TENTATIVA}`,
      attempt_id: TENTATIVA,
    });
  });

  it('ninguém atendeu: caminho vazio não vira chamada ao modelo', async () => {
    const semCaminho = tabelas();
    (semCaminho.call_attempts?.[0] as LinhaFalsa).caminho_script = [];
    const banco = bancoFalso(semCaminho);
    const { logger } = loggerDeTeste();
    const duble = clienteDuble();

    const resultado = await tratarTrabalho(
      { cliente: banco.cliente, modelo: duble, logger },
      { purpose: 'summarize_call', chave: 'x', attempt_id: TENTATIVA },
    );

    expect(resultado.feito).toBe(false);
    expect(resultado.motivo).toBe('caminho_vazio');
    expect(duble.chamadas).toHaveLength(0);
    expect(banco.tabelas.ai_runs).toHaveLength(0);
  });
  it('follow-up recusado pelo orçamento vira aviso, e NÃO vira tarefa', async () => {
    const banco = bancoFalso(tabelas(), {
      rpcs: {
        alvo_suprimido: () => false,
        ia_pode_gastar: () => ({ pode: true, motivo: null }),
        ia_fila_enfileirar: () => ({ enfileirado: false, motivo: 'orcamento', adiado: true }),
      },
    });
    const { logger, linhas } = loggerDeTeste();
    const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: clienteDuble(), logger };

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'summarize_call',
      chave: `attempt:${TENTATIVA}`,
      attempt_id: TENTATIVA,
    });

    // O resumo foi gravado: ele já custou, e é o que a linha do tempo lê.
    expect(resultado.feito).toBe(true);
    expect(resultado.detalhes?.followup_enfileirado).toBe(false);
    // Sem tarefa, de propósito: ninguém espera um follow-up em segundos, e ele
    // está anotado em `ia_trabalho_adiado`. Tarefa aqui encheria a fila de
    // gente com o que o cron resolve sozinho.
    expect(banco.tabelas.tasks).toHaveLength(0);
    expect(linhas.some((l) => l.nivel === 'warn' && l.msg.includes('devendo'))).toBe(true);
  });

  it('resumo recusado DEPOIS de já estar na fila vira dívida anotada, não trabalho perdido', async () => {
    // O caso que faltava: o trabalho entrou na fila com o mês barato e só foi
    // lido depois de o mês estourar. Sem a dívida, `eDeterministico` conclui a
    // mensagem, a chave fica gasta em `ingest_dedup` e o resumo daquela
    // ligação não acontece nunca mais.
    const banco = bancoFalso(tabelas(), {
      rpcs: {
        alvo_suprimido: () => false,
        ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }),
      },
    });
    const { logger } = loggerDeTeste();
    const duble = clienteDuble();
    const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger };

    await expect(
      tratarTrabalho(contexto, {
        purpose: 'summarize_call',
        chave: `attempt:${TENTATIVA}`,
        attempt_id: TENTATIVA,
      }),
    ).rejects.toThrow(OrcamentoEsgotadoError);

    // Nenhuma chamada paga, e a dívida foi anotada com a chave do trabalho.
    expect(duble.chamadas).toHaveLength(0);
    const adiados = banco.chamadasDeRpc.filter((c) => c.nome === 'ia_adiar_trabalho');
    expect(adiados).toHaveLength(1);
    expect(adiados[0]?.argumentos).toMatchObject({
      p_purpose: 'summarize_call',
      p_chave: `attempt:${TENTATIVA}`,
      p_motivo: 'orcamento_esgotado',
    });
  });

  it('a dívida que não consegue ser anotada não derruba a conclusão da fila', async () => {
    // Derrubar aqui faria a mesma recusa girar com backoff até a dead-letter:
    // a fila travada é pior que a dívida perdida, e a dívida perdida vira log.
    const banco = bancoFalso(tabelas(), {
      rpcs: {
        alvo_suprimido: () => false,
        ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }),
        ia_adiar_trabalho: () => {
          throw new Error('banco fora do ar');
        },
      },
    });
    const { logger, linhas } = loggerDeTeste();
    const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: clienteDuble(), logger };

    // O erro que sobe continua sendo o do orçamento — o determinístico que a
    // fila sabe concluir —, e não o do banco.
    await expect(
      tratarTrabalho(contexto, {
        purpose: 'summarize_call',
        chave: `attempt:${TENTATIVA}`,
        attempt_id: TENTATIVA,
      }),
    ).rejects.toThrow(OrcamentoEsgotadoError);
    expect(linhas.some((l) => l.nivel === 'error' && l.msg.includes('dívida'))).toBe(true);
  });
});

describe('3. redigir o follow-up (ADR-05, RF-CON-24)', () => {
  async function comResumo() {
    const montado = montar();
    await tratarTrabalho(montado.contexto, {
      purpose: 'summarize_call',
      chave: `attempt:${TENTATIVA}`,
      attempt_id: TENTATIVA,
    });
    return montado;
  }

  it('o rascunho entra PENDENTE na fila de aprovação, nunca enviado', async () => {
    const { banco, contexto } = await comResumo();

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'draft_followup',
      chave: `attempt:${TENTATIVA}`,
      attempt_id: TENTATIVA,
    });

    expect(resultado.feito).toBe(true);
    const rascunho = banco.tabelas.message_drafts?.[0] as LinhaFalsa;
    expect(rascunho.status).toBe('pendente');
    expect(rascunho.kind).toBe('followup_ligacao');
    expect(rascunho.organization_id).toBe(ORG);
    expect(rascunho.conversation_id).toBe(CONVERSA);
    expect(rascunho.deal_id).toBe(NEGOCIO);
    expect(rascunho.prompt_version).toBe('followup-ligacao@v1');
    // Reidratado: é uma pessoa que vai ler e enviar.
    expect(String(rascunho.proposed_body)).toContain('Joana');
    expect(String(rascunho.proposed_body)).not.toContain('[[NOME_');
    // O veredito do validador fica na linha — é a prova de que ele rodou.
    expect((rascunho.validator as Record<string, unknown>).situacao).toBe('aprovado');
    // Nenhuma mensagem foi criada. Nada sai sozinho (ADR-05).
    expect(banco.tabelas.messages?.filter((m) => m.direction === 'out')).toHaveLength(0);
  });

  it('rascunho que promete o que não pode entra assim mesmo, com o bloqueio escrito', async () => {
    const { banco, contexto } = await comResumo();
    const proibido = {
      mensagem:
        'Oi, [[NOME_1]], eu garanto o dobro de eventos e ainda te dou 50% de desconto na taxa.',
      claims: [],
      audioSugerido: null,
      porQue: 'texto de teste',
    };
    const comPromessa = clienteDuble({ forcar: { followup: proibido } });

    await tratarTrabalho(
      { ...contexto, modelo: comPromessa },
      { purpose: 'draft_followup', chave: `attempt:${TENTATIVA}`, attempt_id: TENTATIVA },
    );

    const rascunho = (banco.tabelas.message_drafts ?? []).at(-1) as LinhaFalsa;
    const validador = rascunho.validator as Record<string, unknown>;
    expect(validador.situacao).toBe('bloqueado');
    expect(validador.queda).not.toBeNull();
    expect(Array.isArray(validador.motivos)).toBe(true);
    expect(JSON.stringify(validador.motivos)).toContain('palavra_proibida');
    // Continua PENDENTE: quem decide é gente, e agora ela vê o veredito.
    expect(rascunho.status).toBe('pendente');
  });

  it('áudio que não existe na biblioteca é descartado, não quebra a gravação', async () => {
    const { banco, contexto, linhas } = await comResumo();
    const comAudioInventado = clienteDuble({
      forcar: {
        followup: {
          mensagem: 'Oi, [[NOME_1]], te ligo terça às 9h30. Fica de pé?',
          claims: [],
          audioSugerido: 'audio-que-nunca-existiu',
          porQue: 'teste',
        },
      },
    });

    await tratarTrabalho(
      { ...contexto, modelo: comAudioInventado },
      { purpose: 'draft_followup', chave: `attempt:${TENTATIVA}`, attempt_id: TENTATIVA },
    );

    const rascunho = (banco.tabelas.message_drafts ?? []).at(-1) as LinhaFalsa;
    expect(rascunho.proposed_audio_slug).toBeNull();
    expect(linhas.some((l) => l.nivel === 'warn' && l.msg.includes('áudio'))).toBe(true);
  });

  it('sem resumo não há follow-up: mensagem genérica é mensagem errada', async () => {
    const { contexto, duble } = montar();
    await expect(
      tratarTrabalho(contexto, {
        purpose: 'draft_followup',
        chave: 'x',
        attempt_id: TENTATIVA,
      }),
    ).rejects.toBeInstanceOf(ErroDeterministico);
    expect(duble.chamadas).toHaveLength(0);
  });
});

describe('4. classificar a mensagem recebida (RF-CON-19, RF-CON-20)', () => {
  function comTexto(
    texto: string,
    extras: LinhaFalsa = {},
    opcoes: Parameters<typeof bancoFalso>[1] = {},
  ) {
    const base = tabelas();
    Object.assign(base.messages?.[0] as LinhaFalsa, { type: 'text', body: texto }, extras);
    const banco = bancoFalso(base, opcoes);
    const { logger, linhas } = loggerDeTeste();
    const duble = clienteDuble();
    return { banco, duble, linhas, contexto: { cliente: banco.cliente, modelo: duble, logger } };
  }

  it('opt-out é decidido por regra ANTES da IA — e não gasta uma chamada', async () => {
    const { banco, contexto, duble, linhas } = comTexto('para de mandar mensagem, por favor');

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'classify_inbound',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
    });

    expect(duble.chamadas).toHaveLength(0);
    expect(banco.tabelas.ai_runs).toHaveLength(0);
    expect(resultado.detalhes?.intencao).toBe('OPT_OUT');
    expect(resultado.detalhes?.origem).toBe('regra');

    const conversa = banco.tabelas.conversations?.[0] as LinhaFalsa;
    expect(conversa.ai_intent).toBe('OPT_OUT');
    expect(conversa.bot_paused).toBe(true);
    // E o worker diz, no log, o que ainda não é dele.
    expect(linhas.some((l) => l.nivel === 'warn' && l.msg.includes('opt-out'))).toBe(true);
  });

  it('classifica, grava na conversa e escala quando o assunto é de alto valor', async () => {
    const { banco, contexto, duble } = comTexto('quanto é a taxa? e como fica o contrato?');

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'classify_inbound',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
    });

    expect(duble.chamadas).toEqual(['classificacao']);
    const conversa = banco.tabelas.conversations?.[0] as LinhaFalsa;
    expect(conversa.ai_intent).toBe('PEDIU_TAXA_PRECO');
    expect(Number(conversa.ai_confidence)).toBeGreaterThan(0.7);
    // "contrato" é gatilho do R08 §5.3: vai para gente.
    expect(resultado.detalhes?.escalar).toBe(true);
    expect(resultado.detalhes?.motivos).toContain('termo_de_alto_valor');
    expect(conversa.bot_paused).toBe(true);
  });

  it('orçamento esgotado não deixa a mensagem no silêncio: pausa a conversa e abre tarefa', async () => {
    const { banco, contexto, duble, linhas } = comTexto(
      'quanto custa para entrar?',
      {},
      {
        rpcs: {
          alvo_suprimido: () => false,
          ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }),
        },
      },
    );

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'classify_inbound',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
    });

    // Nenhuma chamada paga, e a linha de ai_runs prova que o freio disparou.
    expect(duble.chamadas).toHaveLength(0);
    expect((banco.tabelas.ai_runs?.[0] as LinhaFalsa).status).toBe('bloqueado');
    expect(resultado).toMatchObject({
      proposito: 'classify_inbound',
      feito: false,
      motivo: 'orcamento',
    });

    // A mensagem já está em `public.messages` desde o webhook e o texto fixo do
    // bot de entrada é gatilho de banco: o que faltava era alguém ENTENDER o
    // que foi dito, e sem orçamento quem entende é gente.
    const conversa = banco.tabelas.conversations?.[0] as LinhaFalsa;
    expect(conversa.bot_paused).toBe(true);
    expect(conversa.status).toBe('aguardando_nos');

    const tarefa = banco.tabelas.tasks?.at(-1) as LinhaFalsa;
    expect(String(tarefa.title)).toContain('Orçamento de IA');
    expect(tarefa.origin).toBe('system');
    // Esta conversa não tem dono, e a tarefa nasce sem dono: cai na fila geral,
    // que é o que `app.wa_bot_de_entrada` já faz. Sem dono é pior que com dono,
    // e é muito melhor que não existir.
    expect(tarefa.assignee_id).toBe(null);
    expect(linhas.some((l) => l.nivel === 'warn' && l.msg.includes('orçamento'))).toBe(true);
  });

  it('e a tarefa vai para quem responde pela conversa, quando há alguém', async () => {
    const { banco, contexto } = comTexto(
      'quanto custa para entrar?',
      {},
      {
        rpcs: {
          alvo_suprimido: () => false,
          ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }),
        },
      },
    );
    (banco.tabelas.conversations?.[0] as LinhaFalsa).assignee_id = PERFIL;

    await tratarTrabalho(contexto, {
      purpose: 'classify_inbound',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
    });

    expect((banco.tabelas.tasks?.at(-1) as LinhaFalsa).assignee_id).toBe(PERFIL);
  });

  it('mensagem sem texto nenhum não vira chamada', async () => {
    const { contexto, duble } = montar();
    const resultado = await tratarTrabalho(contexto, {
      purpose: 'classify_inbound',
      chave: 'x',
      message_id: MENSAGEM,
    });
    expect(resultado.feito).toBe(false);
    expect(resultado.motivo).toBe('mensagem_sem_texto');
    expect(duble.chamadas).toHaveLength(0);
  });
});

describe('o despachante', () => {
  it('propósito que ninguém tratou é determinístico e diz quais existem', async () => {
    const { contexto } = montar();
    const erro = await tratarTrabalho(contexto, { purpose: 'digest', chave: 'x' }).catch(
      (e: unknown) => e,
    );
    expect(erro).toBeInstanceOf(ErroDeterministico);
    expect((erro as Error).message).toContain('transcribe_audio');
  });
});

/**
 * §3.3 do laudo — A IA NÃO CHAMA, NÃO PAGA E NÃO MANDA DADO DE SUPRIMIDO.
 *
 * Antes de 05/09/2026 nenhuma das quatro funções deste arquivo perguntava se
 * o alvo estava suprimido: a única trava era o `insert` em `message_drafts`,
 * que é o ÚLTIMO passo. O resultado medido pela varredura foram três
 * `draft_followup` terminando em dead-letter sem produzir nada — depois de
 * pagar a chamada e depois de o dado do contato ter saído para a Anthropic.
 *
 * A pergunta é a mesma de `public.proximo_da_fila` e de `app.komune_proximos`:
 * uma RPC no topo do consumidor, com motivo nomeado, e a mensagem CONCLUÍDA
 * (não falhada) — repetir não muda o mundo, e girar até a dead-letter só
 * gastaria a mesma recusa cinco vezes.
 */
describe('5. §3.3 — o alvo suprimido não vira chamada paga', () => {
  const suprimido = {
    ia_alvo_suprimido: () => ({
      suprimido: true,
      motivo: 'contato_suprimido',
      organization_id: ORG,
      contact_id: CONTATO,
    }),
  };

  for (const trabalho of [
    {
      purpose: 'transcribe_audio',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
      transcricao_bruta: 'oi, tenho interesse',
      confianca_asr: 0.9,
      duracao_seg: 12,
    },
    { purpose: 'classify_inbound', chave: `msg:${MENSAGEM}`, message_id: MENSAGEM },
    { purpose: 'summarize_call', chave: `attempt:${TENTATIVA}`, attempt_id: TENTATIVA },
    { purpose: 'draft_followup', chave: `attempt:${TENTATIVA}`, attempt_id: TENTATIVA },
  ]) {
    it(`${trabalho.purpose}: pergunta ANTES e não gasta nada`, async () => {
      const banco = bancoFalso(tabelas(), { rpcs: suprimido });
      const { logger } = loggerDeTeste();
      const duble = clienteDuble({});
      const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger };

      const resultado = await tratarTrabalho(contexto, trabalho);

      expect(resultado.feito).toBe(false);
      expect(resultado.motivo).toBe('alvo_suprimido');
      // Nem chamada, nem custo, nem linha em ai_runs: não houve gasto nenhum.
      expect(duble.chamadas).toHaveLength(0);
      expect(banco.tabelas.ai_runs).toHaveLength(0);
      expect(resultado.custoUsd).toBeUndefined();
      // E a pergunta foi a primeira coisa que o worker fez.
      expect(banco.chamadasDeRpc[0]?.nome).toBe('ia_alvo_suprimido');
      expect(banco.chamadasDeRpc[0]?.argumentos.p_purpose).toBe(trabalho.purpose);
    });
  }

  it('alvo NÃO suprimido continua rodando: fechar tudo não é consertar nada', async () => {
    const base = tabelas();
    (base.messages?.[0] as LinhaFalsa).body = 'quanto custa o pacote?';
    const banco = bancoFalso(base, {
      rpcs: { ia_alvo_suprimido: () => ({ suprimido: false, motivo: null }) },
    });
    const { logger } = loggerDeTeste();
    const duble = clienteDuble({});
    const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger };

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'classify_inbound',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
    });
    expect(resultado.feito).toBe(true);
    expect(duble.chamadas).toEqual(['classificacao']);
  });
});

describe('6. o que a fila faz com cada erro', () => {
  it('alvo suprimido é determinístico: conclui, não gira até a dead-letter', () => {
    // Foi assim que a varredura achou o §3.3: três `draft_followup` girando até
    // a dead-letter — três chamadas pagas — para um contato já suprimido.
    expect(eDeterministico(new AlvoSuprimidoError('org', 1))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 7. A ficha da conversa (CRM Inteligente, Fase 2)
// ---------------------------------------------------------------------------

const M1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const M2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';

/** A entrada como o Postgres a devolve — é este contrato que o worker consome. */
function entradaDoBanco(extras: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    existe: true,
    conversation_id: CONVERSA,
    organization_id: ORG,
    contact_id: CONTATO,
    deal_id: null,
    agora: '2026-09-17 10:00',
    etapa: 'Em conversa',
    etapas_validas: ['Contatado', 'Respondeu', 'Em conversa'],
    responsavel: 'Rafael',
    temperatura: 'morno',
    ultima_intencao: 'QUER_SABER_MAIS',
    ficha_anterior: null,
    analisada_em: null,
    compromissos_abertos: [],
    mensagens: [
      { id: M1, de: 'equipe', quando: '17/09 09:00', texto: 'Oi! Aqui é a Komune.' },
      { id: M2, de: 'parceiro', quando: '17/09 09:40', texto: 'Gostei, me manda a proposta?' },
    ],
    ate_message_id: M2,
    campos_vazios: ['bairro'],
    ...extras,
  };
}

function montarFicha(dubleOpcoes = {}, entrada = entradaDoBanco()) {
  const gravacoes: Record<string, unknown>[] = [];
  const banco = bancoFalso(tabelas(), {
    rpcs: {
      ia_entrada_da_ficha: () => entrada,
      ia_gravar_ficha: (argumentos) => {
        gravacoes.push(argumentos);
        return {
          gravada: true,
          compromissos_novos: 0,
          compromissos_cumpridos: 0,
          sugestoes: 0,
          evidencias_descartadas: 0,
        };
      },
    },
  });
  const { logger, linhas } = loggerDeTeste();
  const duble = clienteDuble(dubleOpcoes);
  const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger };
  return { banco, contexto, linhas, duble, gravacoes };
}

describe('7. a ficha da conversa (CRM Inteligente, Fase 2)', () => {
  it('analisa a janela e devolve a evidência apontando para a mensagem do banco', async () => {
    const { contexto, gravacoes, banco } = montarFicha();

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });

    expect(resultado.feito).toBe(true);
    expect(resultado.detalhes?.intencao).toBe('PEDIU_PROPOSTA');
    expect(gravacoes).toHaveLength(1);
    const saida = gravacoes[0]?.p_saida as { sinais: { messageId: string }[] };
    // O modelo citou `m2`; o que chega ao banco é o uuid da segunda mensagem.
    expect(saida.sinais[0]?.messageId).toBe(M2);
    expect(gravacoes[0]?.p_conversation_id).toBe(CONVERSA);
    expect(gravacoes[0]?.p_prompt_version).toBe('ficha-da-conversa@v1');
    // A janela é fechada pela última mensagem LIDA, e não por `now()`: o que
    // chegar enquanto o modelo pensa continua pendente para a janela seguinte.
    expect(gravacoes[0]?.p_ate_message_id).toBe(M2);
    // E a chamada foi contabilizada, como toda chamada paga.
    expect(banco.tabelas.ai_runs).toHaveLength(1);
  });

  it('etiqueta que o modelo inventou não chega ao banco', async () => {
    const { contexto, gravacoes } = montarFicha({
      forcar: {
        ficha: {
          resumo: 'Inventou uma prova.',
          intencao: 'AMBIGUO',
          scoreIntencao: 30,
          motivo: 'teste',
          sentimento: 'neutro',
          // `m9` não existe nesta conversa de duas mensagens.
          sinais: [
            {
              tipo: 'urgencia',
              polaridade: 'positivo',
              forca: 'forte',
              messageId: 'm9',
              trecho: 'x',
            },
            {
              tipo: 'pediu_proposta',
              polaridade: 'positivo',
              forca: 'forte',
              messageId: 'm1',
              trecho: 'y',
            },
          ],
          objecoes: [],
          etapaSugerida: null,
          compromissosNovos: [
            { quem: 'equipe', oQue: 'mandar proposta', prazo: null, messageId: 'm42' },
          ],
          compromissosCumpridos: [],
          proximaAcao: { descricao: 'Responder', prazo: null },
          dadosExtraidos: [],
          alertas: [],
          confianca: 0.5,
          dadosInsuficientes: false,
        },
      },
    });

    await tratarTrabalho(contexto, { purpose: 'analisar_conversa', conversation_id: CONVERSA });

    const saida = gravacoes[0]?.p_saida as {
      sinais: { messageId: string }[];
      compromissosNovos: unknown[];
    };
    // A primeira peneira é aqui; a segunda é o banco, que confere o uuid contra
    // as mensagens da conversa. Sobra só o sinal que aponta para mensagem real.
    expect(saida.sinais.map((s) => s.messageId)).toEqual([M1]);
    expect(saida.compromissosNovos).toEqual([]);
  });

  it('janela sem mensagem nova não vira chamada paga', async () => {
    const { contexto, gravacoes, banco } = montarFicha({}, entradaDoBanco({ mensagens: [] }));

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });

    expect(resultado).toMatchObject({ feito: false, motivo: 'sem_mensagem_nova' });
    expect(gravacoes).toHaveLength(0);
    expect(banco.tabelas.ai_runs).toHaveLength(0);
  });

  it('conversa que não existe é erro determinístico: a fila não gira cinco vezes', async () => {
    const { contexto } = montarFicha({}, { existe: false } as never);
    await expect(
      tratarTrabalho(contexto, { purpose: 'analisar_conversa', conversation_id: CONVERSA }),
    ).rejects.toBeInstanceOf(ErroDeterministico);
  });
});

// ---------------------------------------------------------------------------
// 7b. A leitura do cliente da Imova (03/11/2026)
// ---------------------------------------------------------------------------

/** A entrada como o banco da Imova a devolve (`app.ia_entrada_do_cliente`). */
function entradaDoClienteNoBanco(extras: Record<string, unknown> = {}): Record<string, unknown> {
  return entradaDoBanco({
    etapa: 'Respondeu',
    etapas_validas: ['Contatado', 'Respondeu', 'Visita marcada', 'Visita realizada', 'Proposta'],
    ultima_intencao: null,
    mensagens: [
      {
        id: M1,
        de: 'parceiro',
        quando: '03/11 09:30',
        texto: 'Vi o apartamento de 3 quartos em Ponta Negra.',
      },
      {
        id: M2,
        de: 'parceiro',
        quando: '03/11 09:36',
        texto: 'Meu teto é 600 mil. Dá para ver sábado?',
      },
    ],
    funil: 'cliente',
    historico_etapas: [{ etapa: 'Respondeu', desde: '03/11 09:30' }],
    visitas: [],
    atitude: { etiqueta: 'interessado', objecoes_abertas: ['preco', 'objecao_que_nao_existe'] },
    ritmo: {
      quem_falou_por_ultimo: 'cliente',
      horas_desde_ultima_do_cliente: 0.2,
      horas_desde_ultima_da_equipe: null,
      mensagens_do_cliente: 2,
      mensagens_da_equipe: 0,
      minutos_para_responder: null,
    },
    perfil_anterior: [
      { campo: 'tipo_imovel', valor: 'apartamento' },
      { campo: 'cpf', valor: 'x' },
    ],
    ...extras,
  });
}

const PROMESSA = '66666666-7777-4888-8999-aaaaaaaaaaaa';

/** A resposta do dublê com as promessas que o modelo diz cumpridas. */
function comCumpridas<T>(resposta: T, cumpridas: readonly { id: string; messageId: string }[]): T {
  const r = resposta as { json?: Record<string, unknown> };
  return { ...r, json: { ...r.json, compromissosCumpridos: cumpridas } } as T;
}

function montarLeitura(entrada = entradaDoClienteNoBanco(), empresa: string | null = 'imova') {
  const gravacoes: Record<string, unknown>[] = [];
  const chamadas: string[] = [];
  const banco = bancoFalso(tabelas(), {
    rpcs: {
      ia_entrada_da_ficha: () => {
        chamadas.push('ia_entrada_da_ficha');
        return entradaDoBanco();
      },
      ia_entrada_do_cliente: () => {
        chamadas.push('ia_entrada_do_cliente');
        return entrada;
      },
      ia_gravar_ficha: (argumentos) => {
        gravacoes.push(argumentos);
        return {
          gravada: true,
          compromissos_novos: 0,
          compromissos_cumpridos: 0,
          sugestoes: 0,
          evidencias_descartadas: 0,
        };
      },
    },
  });
  const { logger, linhas } = loggerDeTeste();
  const duble = clienteDuble({});
  const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger, empresa };
  return { banco, contexto, duble, gravacoes, chamadas, linhas };
}

describe('7b. a leitura do cliente da Imova', () => {
  it('no banco da Imova, lê o cliente com o prompt de imobiliária e o Haiku 5.5', async () => {
    const { contexto, gravacoes, banco, duble, chamadas } = montarLeitura();

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });

    expect(resultado.feito).toBe(true);
    expect(chamadas).toEqual(['ia_entrada_do_cliente']);
    expect(duble.chamadas).toEqual(['leitura']);
    expect(resultado.detalhes?.intencao).toBe('PEDIU_VISITA');
    expect(gravacoes[0]?.p_prompt_version).toBe('leitura-do-cliente@v3');
    // A prova citada pelo modelo volta como o uuid da mensagem do banco.
    const saida = gravacoes[0]?.p_saida as {
      sinais: { messageId: string }[];
      dadosExtraidos: { campo: string; valor: string; messageId: string }[];
    };
    expect(saida.sinais[0]?.messageId).toBe(M2);
    expect(saida.dadosExtraidos.map((d) => d.campo)).toEqual(
      expect.arrayContaining(['tipo_imovel', 'bairros', 'quartos', 'valor_maximo']),
    );
    expect(saida.dadosExtraidos.every((d) => d.messageId === M2)).toBe(true);
    const run = banco.tabelas.ai_runs?.[0] as { model?: string; purpose?: string } | undefined;
    expect(run?.model).toBe('claude-haiku-5-5');
    expect(run?.purpose).toBe('summarize_deal');
  });

  it('o comportamento e o que o time marcou chegam ao modelo; o que o catálogo não conhece, não', async () => {
    const pedidos: string[] = [];
    const { contexto } = montarLeitura();
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push(pedido.mensagem);
          return original.conversar(pedido);
        },
      },
    };

    await tratarTrabalho(espiao, { purpose: 'analisar_conversa', conversation_id: CONVERSA });

    expect(pedidos[0]).toContain('quem falou por último: cliente');
    expect(pedidos[0]).toContain('atitude: interessado; objeções marcadas: preco');
    expect(pedidos[0]).not.toContain('objecao_que_nao_existe');
    expect(pedidos[0]).toContain('- tipo_imovel: apartamento');
    expect(pedidos[0]).not.toContain('cpf');
    // O cliente aparece como cliente, não como "parceiro".
    expect(pedidos[0]).toContain('[m2] em 03/11 às 09:36 — cliente:');
  });

  it('o perfil que pareceria telefone fica fora desta leitura, e a leitura acontece (01/12/2026)', async () => {
    // Números sem unidade, colados, bloqueavam toda leitura do cliente. (Preço e área colados
    // passam desde 30/12/2026, sem perder nada: ver blindagem.test.ts.) O item continua na ficha: o banco soma o perfil e mantém o que a leitura não devolve.
    const pedidos: string[] = [];
    const { contexto, gravacoes, linhas } = montarLeitura(
      entradaDoClienteNoBanco({
        perfil_anterior: [
          { campo: 'imovel_de_interesse', valor: 'Casa 1700; 450; 320; 12' },
          { campo: 'tipo_imovel', valor: 'apartamento' },
        ],
      }),
    );
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push(pedido.mensagem);
          return original.conversar(pedido);
        },
      },
    };

    const resultado = await tratarTrabalho(espiao, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });

    expect(resultado.feito).toBe(true);
    expect(gravacoes).toHaveLength(1);
    expect(pedidos[0]).toContain('- tipo_imovel: apartamento');
    expect(pedidos[0]).not.toContain('1700; 450');
    expect(pedidos[0]).not.toContain('[número tirado]');
    const aviso = linhas.find((l) => l.msg.includes('perfil com número'));
    expect(aviso?.campos).toMatchObject({ tirados: 1, tipos: ['TELEFONE'] });
    expect(JSON.stringify(linhas)).not.toContain('1700; 450');
  });

  it.each([
    // Os três resumos que se perderam em 22/12/2026, às 13h01, sem os nomes.
    [
      'Recusou o ponto comercial da casa da Av. Estrela do Mar (R$ 1.700.000, 450 m², com ponto comercial).',
      'Recusou o ponto comercial da casa da Av. Estrela do Mar (R$ 1.700.000, e 450 m², com ponto comercial).',
    ],
    [
      'Achou o valor da casa (R$ 1.500.000, 450 m², 4 quartos, ponto comercial) fora do alcance.',
      'Achou o valor da casa (R$ 1.500.000, e 450 m², 4 quartos, ponto comercial) fora do alcance.',
    ],
    [
      'Recebeu os valores (1.338 m² por R$ 334.500; 2.000 m² por R$ 500.000 cada).',
      'Recebeu os valores (1.338 m² por R$ 334.500; e 2.000 m² por R$ 500.000 cada).',
    ],
  ])(
    'o resumo com preço colado na área vai inteiro para a leitura: %s',
    async (guardado, esperado) => {
      const pedidos: string[] = [];
      const { contexto, gravacoes, linhas } = montarLeitura(
        entradaDoClienteNoBanco({
          ficha_anterior: guardado,
          compromissos_abertos: [{ id: PROMESSA, o_que: 'Mandar a planta', prazo: '23/12 09:00' }],
        }),
      );
      const original = contexto.modelo;
      const espiao: ContextoDaIa = {
        ...contexto,
        modelo: {
          conversar: (pedido) => {
            pedidos.push(pedido.mensagem);
            return original.conversar(pedido);
          },
        },
      };

      const resultado = await tratarTrabalho(espiao, {
        purpose: 'analisar_conversa',
        conversation_id: CONVERSA,
      });

      expect(resultado.feito).toBe(true);
      expect(gravacoes).toHaveLength(1);
      expect(pedidos[0]).toContain(`leitura anterior: ${esperado}`);
      // Nada ficou de fora, nem o prazo da promessa.
      expect(pedidos[0]).toContain('- [c1] Mandar a planta (prazo: 23/12 09:00)');
      expect(linhas.find((l) => l.msg.includes('uma data parecia telefone'))).toBeUndefined();
    },
  );

  it('se o número do resumo ainda parecer telefone, sai o número e fica o texto', async () => {
    const pedidos: string[] = [];
    const { contexto, gravacoes, linhas } = montarLeitura(
      entradaDoClienteNoBanco({
        ficha_anterior: 'Quer o lote da esquina, protocolo 84 3222 1100, e achou caro.',
      }),
    );
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push(pedido.mensagem);
          return original.conversar(pedido);
        },
      },
    };

    const resultado = await tratarTrabalho(espiao, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });

    expect(resultado.feito).toBe(true);
    expect(gravacoes).toHaveLength(1);
    expect(pedidos[0]).not.toContain('3222');
    expect(pedidos[0]).toContain('Quer o lote da esquina');
    expect(pedidos[0]).toContain('achou caro');
    expect(JSON.stringify(linhas)).not.toContain('3222');
  });

  it('a data da visita que parecia telefone não trava mais a ficha (22/12/2026)', async () => {
    // O caso real: a promessa termina em "(17/12)." e o prazo dela começa em "17/12 09:00".
    // Colados, são doze algarismos que começam pelo DDD 17, e a leitura era barrada para sempre.
    const pedidos: string[] = [];
    const { contexto, gravacoes, linhas } = montarLeitura(
      entradaDoClienteNoBanco({
        ficha_anterior: 'Quer visitar o terreno na quinta.',
        compromissos_abertos: [
          { id: '11111111-2222-4333-8444-555555555555', o_que: 'Mandar a planta', prazo: null },
          { id: PROMESSA, o_que: 'Confirmar a visita (17/12).', prazo: '17/12 09:00' },
        ],
      }),
    );
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push(pedido.mensagem);
          return original.conversar(pedido);
        },
      },
    };

    const resultado = await tratarTrabalho(espiao, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });

    expect(resultado.feito).toBe(true);
    expect(gravacoes).toHaveLength(1);
    // Só o prazo ficou de fora: a promessa, o resumo e a conversa foram.
    expect(pedidos[0]).toContain('- [c2] Confirmar a visita (17/12). (prazo: sem prazo)');
    expect(pedidos[0]).toContain('leitura anterior: Quer visitar o terreno na quinta.');
    expect(pedidos[0]).toContain('- tipo_imovel: apartamento');
    const aviso = linhas.find((l) => l.msg.includes('uma data parecia telefone'));
    expect(aviso?.campos).toMatchObject({ ficou_de_fora: ['prazos'] });
  });

  it('datas separadas por palavra não parecem telefone: nada fica de fora', async () => {
    const pedidos: string[] = [];
    const { contexto, linhas } = montarLeitura(
      entradaDoClienteNoBanco({
        ficha_anterior: 'Quer visitar em 17/12 ou 18/12, 10:30.',
        perfil_anterior: [],
      }),
    );
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push(pedido.mensagem);
          return original.conversar(pedido);
        },
      },
    };
    const resultado = await tratarTrabalho(espiao, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });
    expect(resultado.feito).toBe(true);
    expect(pedidos).toHaveLength(1);
    const aviso = linhas.find((l) => l.msg.includes('uma data parecia telefone'));
    // "17/12 ou 18/12" tem letra no meio: não é telefone, e nada precisa sair.
    expect(aviso).toBeUndefined();
    expect(pedidos[0]).toContain('17/12 ou 18/12');
  });

  it('sem nada que pareça telefone, o resumo anterior continua indo', async () => {
    const pedidos: string[] = [];
    const { contexto } = montarLeitura(
      entradaDoClienteNoBanco({ ficha_anterior: 'Quer visitar o terreno na quinta.' }),
    );
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push(pedido.mensagem);
          return original.conversar(pedido);
        },
      },
    };
    await tratarTrabalho(espiao, { purpose: 'analisar_conversa', conversation_id: CONVERSA });
    expect(pedidos[0]).toContain('leitura anterior: Quer visitar o terreno na quinta.');
  });

  it('telefone de verdade na mensagem do cliente continua barrado ou trocado, nunca enviado', async () => {
    const pedidos: string[] = [];
    const { contexto } = montarLeitura(
      entradaDoClienteNoBanco({
        ficha_anterior: 'Quer visitar.',
        mensagens: [
          { id: M1, de: 'parceiro', quando: '03/11 09:30', texto: 'Me liga no 84 99123-4567' },
        ],
      }),
    );
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push(pedido.mensagem);
          return original.conversar(pedido);
        },
      },
    };
    await tratarTrabalho(espiao, { purpose: 'analisar_conversa', conversation_id: CONVERSA }).catch(
      () => null,
    );
    expect(pedidos.join('\n')).not.toContain('99123');
  });

  it('a promessa vai como c1, c2 e volta com o id do banco quando foi cumprida (22/12/2026)', async () => {
    // Com o uuid no pedido, o modelo recebia "[[DOCUMENTO_3]]" e nenhuma promessa fechava.
    const pedidos: string[] = [];
    const { contexto, gravacoes } = montarLeitura(
      entradaDoClienteNoBanco({
        compromissos_abertos: [
          { id: '11111111-2222-4333-8444-555555555555', o_que: 'Mandar as fotos', prazo: null },
          { id: PROMESSA, o_que: 'Mandar a certidão', prazo: null },
        ],
      }),
    );
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: async (pedido) => {
          pedidos.push(pedido.mensagem);
          const resposta = await original.conversar(pedido);
          return comCumpridas(resposta, [
            { id: 'c2', messageId: 'm2' },
            { id: 'c9', messageId: 'm2' },
            { id: '[[DOCUMENTO_3]]', messageId: 'm2' },
          ]);
        },
      },
    };
    await tratarTrabalho(espiao, { purpose: 'analisar_conversa', conversation_id: CONVERSA });
    expect(pedidos[0]).toContain('- [c1] Mandar as fotos');
    expect(pedidos[0]).toContain('- [c2] Mandar a certidão');
    expect(pedidos[0]).not.toContain('DOCUMENTO');
    const saida = gravacoes[0]?.p_saida as { compromissosCumpridos: unknown };
    expect(saida.compromissosCumpridos).toEqual([{ id: PROMESSA, messageId: M2 }]);
  });

  it('o que a ficha mostra volta com os nomes de verdade, não com os marcadores', async () => {
    // O nome da ficha (o banco falso a chama de "Buffet Aurora") é trocado por um
    // marcador na ida ao modelo; o dublê o devolve no resumo, e a gravação o desfaz.
    const { contexto, gravacoes } = montarLeitura(
      entradaDoClienteNoBanco({
        mensagens: [
          { id: M1, de: 'equipe', quando: '03/11 09:30', texto: 'Oi! Aqui é da Imova.' },
          {
            id: M2,
            de: 'parceiro',
            quando: '03/11 09:36',
            texto: 'Aqui é da Buffet Aurora. Dá para visitar a casa sábado?',
          },
        ],
      }),
    );
    await tratarTrabalho(contexto, { purpose: 'analisar_conversa', conversation_id: CONVERSA });
    const saida = gravacoes[0]?.p_saida as { resumo: string; sinais: { trecho: string }[] };
    expect(saida.resumo).toContain('Buffet Aurora');
    expect(saida.resumo).not.toMatch(/\[\[[A-Z]+_\d+\]\]/);
    expect(saida.sinais[0]?.trecho).not.toMatch(/\[\[[A-Z]+_\d+\]\]/);
  });

  it('fora da Imova, o caminho é o de sempre: a ficha da KOMUNE', async () => {
    const { contexto, chamadas, gravacoes } = montarLeitura(entradaDoClienteNoBanco(), 'komune');
    await tratarTrabalho(contexto, { purpose: 'analisar_conversa', conversation_id: CONVERSA });
    expect(chamadas).toEqual(['ia_entrada_da_ficha']);
    expect(gravacoes[0]?.p_prompt_version).toBe('ficha-da-conversa@v1');
  });

  it('sem saber a empresa, também: nada muda para quem já rodava', async () => {
    const { contexto, chamadas } = montarLeitura(entradaDoClienteNoBanco(), null);
    await tratarTrabalho(contexto, { purpose: 'analisar_conversa', conversation_id: CONVERSA });
    expect(chamadas).toEqual(['ia_entrada_da_ficha']);
  });

  it('na Imova, os trabalhos com prompt da KOMUNE saem da fila sem chamar o modelo', async () => {
    const { contexto, duble, banco } = montarLeitura();
    const resultado = await tratarTrabalho(contexto, {
      purpose: 'classify_inbound',
      chave: `msg:${MENSAGEM}`,
      message_id: MENSAGEM,
    });
    expect(resultado).toMatchObject({ feito: false, motivo: 'fora_da_ia_da_empresa' });
    expect(duble.chamadas).toEqual([]);
    expect(banco.tabelas.ai_runs ?? []).toHaveLength(0);
  });

  it('janela sem mensagem nova não vira chamada paga', async () => {
    const { contexto, gravacoes, banco } = montarLeitura(
      entradaDoClienteNoBanco({ mensagens: [] }),
    );
    const resultado = await tratarTrabalho(contexto, {
      purpose: 'analisar_conversa',
      conversation_id: CONVERSA,
    });
    expect(resultado).toMatchObject({ feito: false, motivo: 'sem_mensagem_nova' });
    expect(gravacoes).toHaveLength(0);
    expect(banco.tabelas.ai_runs ?? []).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 8. O Pulso do dia (CRM Inteligente, Fase 2)
// ---------------------------------------------------------------------------

function entradaDoPulsoDoBanco(extras: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    dia: 'quinta-feira, 17 de setembro de 2026',
    diaIso: '2026-09-17',
    escopo: 'equipe',
    paraQuem: null,
    metricas: {
      conversasAtivas: 4,
      mensagensRecebidas: 9,
      mensagensEnviadas: 8,
      semRespostaHa3Dias: 1,
      janelasFechandoEm24h: 2,
      compromissosVencidos: 1,
      reunioesMarcadas: 0,
      novosContatos: 2,
    },
    conversas: [
      {
        leadId: 'lead-a46814',
        conversationId: CONVERSA,
        organizationId: ORG,
        nome: 'Buffet Aurora',
        etapa: 'Em conversa',
        temperatura: 'quente',
        scoreIntencao: 82,
        diasSemContato: 0,
        janelaFechaEmHoras: 6,
        responsavel: 'Rafael',
        resumo: 'Pediu proposta e está esperando desde ontem.',
        alertas: ['pediu_proposta', 'inventado_pelo_banco'],
        compromissoVencido: 'Mandar a proposta',
      },
    ],
    pulsoAnterior: null,
    ...extras,
  };
}

function montarPulso(entrada = entradaDoPulsoDoBanco()) {
  const gravacoes: Record<string, unknown>[] = [];
  const banco = bancoFalso(tabelas(), {
    rpcs: {
      ia_pulso_entrada: () => entrada,
      ia_gravar_pulso: (argumentos) => {
        gravacoes.push(argumentos);
        return '00000000-0000-4000-8000-0000000000p1'.replace('p', 'a');
      },
    },
  });
  const { logger, linhas } = loggerDeTeste();
  const duble = clienteDuble();
  const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger };
  return { banco, contexto, linhas, gravacoes };
}

describe('8. o Pulso do dia (CRM Inteligente, Fase 2)', () => {
  it('escreve o dia e devolve a prioridade apontando para a conversa de verdade', async () => {
    const { contexto, gravacoes, banco } = montarPulso();

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'pulso_do_dia',
      dia: '2026-09-17',
      escopo: 'equipe',
    });

    expect(resultado.feito).toBe(true);
    expect(gravacoes).toHaveLength(1);
    const saida = gravacoes[0]?.p_saida as {
      prioridades: { leadId: string; conversation_id: string; nome: string }[];
      titulo: string;
    };
    // O modelo escreveu `lead-a46814`; o que fica gravado sabe qual conversa é.
    expect(saida.prioridades[0]?.conversation_id).toBe(CONVERSA);
    expect(saida.prioridades[0]?.nome).toBe('Buffet Aurora');
    expect(gravacoes[0]?.p_dia).toBe('2026-09-17');
    // Os números gravados são os do BANCO, não os que o modelo repetiu no texto.
    expect((gravacoes[0]?.p_metricas as Record<string, number>).mensagensRecebidas).toBe(9);
    expect(banco.tabelas.ai_runs).toHaveLength(1);
  });

  it('prioridade que cita lead que não existe não vira linha na tela', async () => {
    const entrada = entradaDoPulsoDoBanco({
      // Sem conversa nenhuma na lista, o dublê não tem lead para citar — e se
      // citasse, não haveria para onde apontar.
      conversas: [],
      metricas: { ...(entradaDoPulsoDoBanco().metricas as object), mensagensRecebidas: 3 },
    });
    const { contexto, gravacoes } = montarPulso(entrada);

    await tratarTrabalho(contexto, { purpose: 'pulso_do_dia', dia: '2026-09-17' });

    const saida = gravacoes[0]?.p_saida as { prioridades: unknown[] };
    expect(saida.prioridades).toEqual([]);
  });

  it('dia sem conversa nenhuma não vira chamada paga', async () => {
    const entrada = entradaDoPulsoDoBanco({
      conversas: [],
      metricas: {
        conversasAtivas: 0,
        mensagensRecebidas: 0,
        mensagensEnviadas: 0,
        semRespostaHa3Dias: 0,
        janelasFechandoEm24h: 0,
        compromissosVencidos: 0,
        reunioesMarcadas: 0,
        novosContatos: 0,
      },
    });
    const { contexto, gravacoes, banco } = montarPulso(entrada);

    const resultado = await tratarTrabalho(contexto, {
      purpose: 'pulso_do_dia',
      dia: '2026-09-17',
    });

    expect(resultado).toMatchObject({ feito: false, motivo: 'dia_sem_conversa' });
    expect(gravacoes).toHaveLength(0);
    expect(banco.tabelas.ai_runs).toHaveLength(0);
  });
});
