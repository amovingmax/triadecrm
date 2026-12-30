import { describe, expect, it } from 'vitest';

import {
  ImagemNaoDeclaradaError,
  PRECOS,
  canalDeChegadaV1,
  transcricaoAudioV1,
} from '@komune/prompts';

import { bancoFalso, type LinhaFalsa } from './banco-de-teste';
import { clienteDuble } from './duble';
import {
  AlvoSuprimidoError,
  ChamadaBloqueadaError,
  OrcamentoEsgotadoError,
  executar,
  leadIdCurto,
  type ContextoDaIa,
} from './execucao';
import { RecusaDoModeloError, RespostaIlegivelError } from './cliente';

import type { LogFields, Logger } from '../lib/log';

function loggerDeTeste(): { logger: Logger; linhas: { nivel: string; msg: string; campos: LogFields }[] } {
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

const ENTRADA = {
  leadId: 'lead-a1b2c3',
  canal: 'whatsapp' as const,
  duracaoSeg: 22,
  transcricaoBruta:
    'oi é... bom dia é a Joana né então tipo assim eu tenho interesse sim manda pra mim como funciona',
  confiancaAsr: 0.92,
  contexto: 'Buffet, primeira ligação atendida ontem.',
};

const CONTATO = {
  leadId: 'lead-a1b2c3',
  nome: 'Joana Medeiros',
  empresa: 'Buffet Aurora',
  telefones: ['+5584999880011'],
};

function montar(opcoes: Parameters<typeof bancoFalso>[1] = {}, dubleOpcoes = {}) {
  const banco = bancoFalso(
    {
      ai_runs: [],
      tasks: [],
      organizations: [{ id: 'org-1', owner_id: 'perfil-1' }],
      profiles: [{ id: 'perfil-1', is_active: true, role: 'admin', created_at: '2026-01-01' }],
    },
    opcoes,
  );
  const { logger, linhas } = loggerDeTeste();
  const duble = clienteDuble(dubleOpcoes);
  const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger };
  return { banco, contexto, linhas, duble };
}

describe('leadIdCurto', () => {
  it('não manda o uuid cru ao modelo: seis hexadecimais bastam', () => {
    expect(leadIdCurto('0f21ab34-1234-4321-8888-abcdefabcdef')).toBe('lead-0f21ab');
  });

  it('é curto demais para virar telefone — a janela local pede oito dígitos', () => {
    // 30112026 (oito dígitos, forma de data) é o caso que a auditoria recusa.
    // Com seis, nenhum sorteio alcança a janela.
    expect(leadIdCurto('30112026-0000-4000-8000-000000000000')).toBe('lead-301120');
    expect(leadIdCurto('30112026-0000-4000-8000-000000000000').replace(/\D/g, '')).toHaveLength(6);
  });

  it('sem ficha, inventa um id — a chamada não pode parar por falta de rótulo', () => {
    expect(leadIdCurto(null)).toMatch(/^lead-[0-9a-f]{6}$/);
  });
});

describe('executar', () => {
  it('grava a chamada em ai_runs com os quatro contadores e devolve a saída validada', async () => {
    const { banco, contexto } = montar();

    const primeira = await executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, {
      organizationId: 'org-1',
    });

    expect(primeira.saida.textoLimpo).toContain('interesse');
    const linha = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(linha.purpose).toBe('transcribe_audio');
    expect(linha.model).toBe('claude-haiku-4-5');
    expect(linha.prompt_version).toBe('transcricao-audio@v1');
    expect(linha.status).toBe('ok');
    expect(linha.organization_id).toBe('org-1');
    // Primeira chamada: o bloco de sistema é ESCRITO no cache.
    expect(Number(linha.tokens_cache_write)).toBeGreaterThan(0);
    expect(Number(linha.tokens_cache_read)).toBe(0);
    expect(Number(linha.tokens_in)).toBeGreaterThan(0);
    expect(Number(linha.cost_usd)).toBeGreaterThan(0);

    // Segunda chamada do mesmo prompt: agora o cache é LIDO, e é 12,5 vezes
    // mais barato por token. Sem as duas colunas, esta conta não existiria.
    await executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' });
    const segunda = banco.tabelas.ai_runs?.[1] as LinhaFalsa;
    expect(Number(segunda.tokens_cache_write)).toBe(0);
    expect(Number(segunda.tokens_cache_read)).toBeGreaterThan(0);
    expect(Number(segunda.cost_usd)).toBeLessThan(Number(linha.cost_usd));

    // E a conta bate com a tabela de preços do ADR-10, não com uma constante daqui.
    const preco = PRECOS['claude-haiku-4-5'];
    const esperado =
      (Number(linha.tokens_in) * preco.entrada +
        Number(linha.tokens_out) * preco.saida +
        Number(linha.tokens_cache_write) * preco.escritaDeCache) /
      1_000_000;
    expect(Number(linha.cost_usd)).toBeCloseTo(Math.round(esperado * 1e5) / 1e5, 5);
  });

  it('o telefone do cadastro nunca chega ao modelo: sai como marcador e volta reidratado', async () => {
    const { contexto } = montar();
    const executada = await executar(
      contexto,
      transcricaoAudioV1,
      { ...ENTRADA, transcricaoBruta: 'meu contato é 84 99988-0011, pode chamar' },
      CONTATO,
      { organizationId: 'org-1' },
    );
    // O dublê devolve o que recebeu: se o número tivesse passado, ele apareceria aqui.
    expect(executada.saida.textoLimpo).not.toContain('99988');
    expect(executada.saida.textoLimpo).toContain('[[TELEFONE_1]]');
    expect(executada.mapa.porMarcador.get('[[TELEFONE_1]]')).toBe('84 99988-0011');
  });

  it('PII na montagem para a chamada, registra bloqueado com custo zero e abre tarefa', async () => {
    const { banco, contexto, duble, linhas } = montar();

    // Este é o falso positivo CONHECIDO e medido da auditoria (README de
    // packages/prompts, "o que barra chamada legítima"): data com hora colada
    // soma dez dígitos começando por um par que é DDD válido. A auditoria é
    // burra de propósito e recusa; e recusar é o comportamento certo enquanto
    // ninguém decidir o contrário. O teste existe para o dia em que alguém
    // afrouxar isso sem querer.
    const erro = await executar(
      contexto,
      transcricaoAudioV1,
      { ...ENTRADA, transcricaoBruta: 'a reunião ficou pro dia 21/11/2026 às 14:30, fechado' },
      CONTATO,
      { organizationId: 'org-1' },
    ).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ChamadaBloqueadaError);
    // A chamada NÃO saiu.
    expect(duble.chamadas).toHaveLength(0);

    const linha = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(linha.status).toBe('bloqueado');
    expect(Number(linha.cost_usd)).toBe(0);
    expect(Number(linha.tokens_in)).toBe(0);
    expect(String(linha.error)).toContain('TELEFONE');

    // O erro virou trabalho para gente, com a ficha junto.
    const tarefa = banco.tabelas.tasks?.[0] as LinhaFalsa;
    expect(tarefa.assignee_id).toBe('perfil-1');
    expect(tarefa.origin).toBe('ai');
    expect(String(tarefa.title)).toContain('transcricao-audio');
    expect(linhas.some((l) => l.nivel === 'warn' && l.msg.includes('guardrail'))).toBe(true);
  });

  it('sem dono na ficha, a tarefa vai para o admin mais antigo — e o registro fica de qualquer jeito', async () => {
    const banco = bancoFalso({
      ai_runs: [],
      tasks: [],
      organizations: [{ id: 'org-2', owner_id: null }],
      profiles: [
        { id: 'perfil-novo', is_active: true, role: 'admin', created_at: '2026-05-01' },
        { id: 'perfil-antigo', is_active: true, role: 'admin', created_at: '2026-01-01' },
      ],
    });
    const { logger } = loggerDeTeste();
    const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: clienteDuble(), logger };

    await executar(
      contexto,
      transcricaoAudioV1,
      { ...ENTRADA, transcricaoBruta: 'a reunião ficou pro dia 21/11/2026 às 14:30' },
      { ...CONTATO, leadId: 'lead-000002' },
      { organizationId: 'org-2' },
    ).catch(() => undefined);

    expect((banco.tabelas.tasks?.[0] as LinhaFalsa).assignee_id).toBe('perfil-antigo');
  });

  it('erro do modelo vira ai_runs "erro" e sobe — a fila é quem decide repetir', async () => {
    const { banco, contexto } = montar({}, { falharCom: () => new Error('502 do gateway') });

    await expect(
      executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' }),
    ).rejects.toThrow('502');

    const linha = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(linha.status).toBe('erro');
    expect(String(linha.error)).toContain('502');
    expect(Number(linha.cost_usd)).toBe(0);
  });

  it('a resposta que não deu para ler foi cobrada: a linha leva os tokens e o custo', async () => {
    const uso = { entrada: 900, saida: 1200, escritaDeCache: 0, leituraDeCache: 0 };
    const { banco, contexto } = montar({}, {
      falharCom: () => new RespostaIlegivelError('a resposta foi cortada no limite de 1200 tokens', uso),
    });
    await expect(
      executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' }),
    ).rejects.toBeInstanceOf(RespostaIlegivelError);

    const linha = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(linha.status).toBe('erro');
    expect(Number(linha.tokens_in)).toBe(900);
    expect(Number(linha.tokens_out)).toBe(1200);
    expect(Number(linha.cost_usd)).toBeGreaterThan(0);
    expect(String(linha.error)).toContain('cortada no limite');
  });

  it('saída fora do schema da versão é erro, e a saída torta fica gravada', async () => {
    const { banco, contexto } = montar({}, { forcar: { transcricao: { textoLimpo: 42 } } });

    await expect(
      executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' }),
    ).rejects.toBeInstanceOf(RespostaIlegivelError);

    const linha = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(linha.status).toBe('erro');
    expect(String(linha.error)).toContain('transcricao-audio@v1');
    // A saída torta é o que explica o eval vermelho de amanhã.
    expect(linha.output).toEqual({ textoLimpo: 42 });
    // Tokens contam mesmo quando a saída não serve: o modelo cobrou por eles.
    expect(Number(linha.tokens_out)).toBeGreaterThan(0);
  });

  it('custo do banco diferente do de packages/prompts vira aviso na hora', async () => {
    const { banco, contexto, linhas } = montar({ custoDoBanco: () => 9.99 });

    await executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' });

    const aviso = linhas.find((l) => l.nivel === 'warn' && l.msg.includes('divergiram'));
    expect(aviso).toBeDefined();
    expect(aviso?.campos.custo_do_banco).toBe(9.99);
    expect(banco.tabelas.ai_runs).toHaveLength(1);
  });
});

/**
 * §3.3 do laudo, a metade da ENTREGA.
 *
 * O consumidor da fila já pergunta se o alvo está suprimido (`tarefas.ts`), e
 * o opt-out já esvazia `ai_jobs` (`app.consent_apply`). Falta a terceira, que
 * é a que este projeto já esqueceu quatro vezes: **entre a leitura da fila e o
 * POST ao modelo, o mundo muda.** A mensagem lida às 9h com o `visibility
 * timeout` de cinco minutos pode ser postada às 9h04, e o opt-out pode ter
 * chegado às 9h02 — pela conversa, pela ligação ou pelo botão da tela.
 *
 * Por isso a pergunta é refeita DEPOIS de montar a chamada e ANTES de enviá-la:
 * é o mesmo lugar em que `public.wa_saida_proximos` reconfere a supressão na
 * hora de entregar, e não na hora de enfileirar.
 */
describe('executar: a reconferência da entrega (laudo §3.3)', () => {
  it('supressão que chega DEPOIS da montagem impede o POST — e não custa nada', async () => {
    const { banco, contexto, duble } = montar({
      rpcs: { alvo_suprimido: () => true },
    });

    await expect(
      executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' }),
    ).rejects.toBeInstanceOf(AlvoSuprimidoError);

    expect(duble.chamadas).toHaveLength(0);
    const corrida = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(corrida.status).toBe('bloqueado');
    expect(Number(corrida.cost_usd)).toBe(0);
    expect(String(corrida.error)).toContain('suprimido');
    // E NENHUMA tarefa: o opt-out acabou de cancelar as tarefas dessa ficha,
    // e abrir uma nova seria desfazer o guardrail com a mão de trás.
    expect(banco.tabelas.tasks).toHaveLength(0);
  });

  it('sem supressão, a chamada sai como sempre saiu', async () => {
    const { banco, contexto, duble } = montar({
      rpcs: { alvo_suprimido: () => false },
    });
    const executada = await executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, {
      organizationId: 'org-1',
    });
    expect(duble.chamadas).toEqual(['transcricao']);
    expect(executada.custoUsd).toBeGreaterThan(0);
    expect((banco.tabelas.ai_runs?.[0] as LinhaFalsa).status).toBe('ok');
  });
});

describe('o freio do orçamento na entrega', () => {
  it('com o mês acabado, a chamada NÃO sai e a linha de ai_runs prova que o freio disparou', async () => {
    const { banco, contexto, duble } = montar({
      rpcs: {
        alvo_suprimido: () => false,
        ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }),
      },
    });

    await expect(
      executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' }),
    ).rejects.toBeInstanceOf(OrcamentoEsgotadoError);

    // O que importa nesta asserção: ZERO chamadas ao dublê. Um freio que
    // registra depois de gastar não é freio, é contabilidade.
    expect(duble.chamadas).toHaveLength(0);
    const corrida = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(corrida.status).toBe('bloqueado');
    expect(Number(corrida.cost_usd)).toBe(0);
    expect(String(corrida.error)).toContain('orçamento');
    // Sem tarefa daqui: `executar()` é genérica e o `digest` não tem conversa.
    // Quem abre a tarefa é quem sabe se tem gente esperando resposta.
    expect(banco.tabelas.tasks).toHaveLength(0);
  });

  it('o freio é perguntado DEPOIS da supressão: quem pediu para sair não vira linha de orçamento', async () => {
    const { banco, contexto } = montar({
      rpcs: {
        alvo_suprimido: () => true,
        ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }),
      },
    });

    await expect(
      executar(contexto, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' }),
    ).rejects.toBeInstanceOf(AlvoSuprimidoError);
    expect(String((banco.tabelas.ai_runs?.[0] as LinhaFalsa).error)).toContain('suprimido');
  });
});

// ---------------------------------------------------------------------------
// Imagens e recusa (06/11/2026, canal de chegada da Imova)
// ---------------------------------------------------------------------------

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('executar com imagens', () => {
  const exemploDoCanal = canalDeChegadaV1.exemplos[0]!;
  const contatoDoCanal = { leadId: exemploDoCanal.entrada.leadId, nome: null };

  it('prompt que não declara imagens não leva imagem: bloqueado, custo zero, nada sai', async () => {
    const { banco, contexto, duble } = montar();
    const erro = await executar(
      contexto,
      transcricaoAudioV1,
      ENTRADA,
      CONTATO,
      { organizationId: 'org-1' },
      { imagens: [{ mime: 'image/png', base64: PNG_1X1, rotulo: 'Foto f1, enviada na mensagem m1' }] },
    ).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ImagemNaoDeclaradaError);
    expect(duble.chamadas).toHaveLength(0);
    const linha = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect(linha.status).toBe('bloqueado');
    expect(Number(linha.cost_usd)).toBe(0);
    expect(String(linha.error)).toContain('não declara imagens');
  });

  it('rótulo com telefone é o guardrail de PII: bloqueado e tarefa, como a mensagem', async () => {
    const { banco, contexto, duble } = montar();
    const erro = await executar(
      contexto,
      canalDeChegadaV1,
      exemploDoCanal.entrada,
      contatoDoCanal,
      { organizationId: 'org-1' },
      { imagens: [{ mime: 'image/png', base64: PNG_1X1, rotulo: 'Foto de 84 99988-0011' }] },
    ).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ChamadaBloqueadaError);
    expect(duble.chamadas).toHaveLength(0);
    expect((banco.tabelas.ai_runs?.[0] as LinhaFalsa).status).toBe('bloqueado');
    expect(banco.tabelas.tasks).toHaveLength(1);
  });

  it('a imagem que passa na porteira chega ao modelo, com o tipo dos bytes', async () => {
    const pedidos: { mime: string; rotulo: string }[][] = [];
    const { contexto } = montar();
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          pedidos.push((pedido.imagens ?? []).map((i) => ({ mime: i.mime, rotulo: i.rotulo })));
          return original.conversar(pedido);
        },
      },
    };
    const executada = await executar(
      espiao,
      canalDeChegadaV1,
      exemploDoCanal.entrada,
      contatoDoCanal,
      {},
      // Dito JPEG, é PNG: vai como PNG, senão a API recusaria com 400.
      { imagens: [{ mime: 'image/jpeg', base64: PNG_1X1, rotulo: 'Foto f1, enviada na mensagem m2' }] },
    );
    expect(pedidos).toEqual([[{ mime: 'image/png', rotulo: 'Foto f1, enviada na mensagem m2' }]]);
    expect(executada.saida.canal).toBe('placa');
  });

  it('sem imagem, o pedido nem leva o campo: os outros prompts ficam como eram', async () => {
    const chaves: string[][] = [];
    const { contexto } = montar();
    const original = contexto.modelo;
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        conversar: (pedido) => {
          chaves.push(Object.keys(pedido));
          return original.conversar(pedido);
        },
      },
    };
    await executar(espiao, transcricaoAudioV1, ENTRADA, CONTATO, { organizationId: 'org-1' });
    await executar(espiao, canalDeChegadaV1, exemploDoCanal.entrada, contatoDoCanal, {}, { imagens: [] });
    for (const lista of chaves) expect(lista).not.toContain('imagens');
  });
});

describe('executar quando o modelo recusa', () => {
  it('registra a recusa com os tokens que ela custou e sobe com o ai_run', async () => {
    const uso = { entrada: 3100, saida: 12, escritaDeCache: 0, leituraDeCache: 0 };
    const { banco, contexto } = montar({}, {
      falharCom: () => new RecusaDoModeloError('general_harms', uso, 'claude-haiku-5-5'),
    });
    const erro = await executar(
      contexto,
      canalDeChegadaV1,
      canalDeChegadaV1.exemplos[0]!.entrada,
      { leadId: 'lead-1a2b3c', nome: null },
      { organizationId: 'org-1' },
    ).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(RecusaDoModeloError);
    const linha = banco.tabelas.ai_runs?.[0] as LinhaFalsa;
    expect((erro as RecusaDoModeloError).aiRunId).toBe(linha.id);
    expect(linha.status).toBe('erro');
    expect(linha.purpose).toBe('identificar_canal');
    expect(Number(linha.tokens_in)).toBe(3100);
    expect(Number(linha.cost_usd)).toBeGreaterThan(0);
    expect(String(linha.error)).toContain('refusal');
  });
});
