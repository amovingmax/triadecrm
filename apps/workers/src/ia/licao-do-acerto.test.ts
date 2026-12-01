import { describe, expect, it } from 'vitest';

import { esquemaDeSaida, promptVigente } from '@komune/prompts';

import { bancoFalso, type TabelasFalsas } from './banco-de-teste';
import { RecusaDoModeloError } from './cliente';
import { clienteDuble, fluxoDoEsquema, type OpcoesDoDuble } from './duble';
import type { ContextoDaIa } from './execucao';
import { tratarTrabalho } from './tarefas';

import type { LogFields, Logger } from '../lib/log';

/**
 * A AVALIADORA APRENDE COM O ACERTO (IMOVA, 01/12/2026), A PARTE DO WORKER, SEM REDE.
 *
 * O que estes casos protegem: o número que o modelo dá vira a mensagem de verdade (e só a
 * nossa, de antes de o cliente esquentar, e a do cliente); "não" e "incerto" não levam lição;
 * a lição com número, "corretor" ou marcador não vai ao banco; a lição que já espera a gestão
 * vira o id dela; o nome do cliente não vai ao modelo; acerto já olhado e fora da Imova não
 * chamam o modelo; orçamento esgotado deixa o acerto na fila; o modelo que falha vira erro.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CONTATO = '22222222-2222-4222-8222-222222222222';
const CONVERSA = '33333333-3333-4333-8333-333333333333';
const ACERTO = '44444444-4444-4444-8444-444444444444';
const PERFIL = '99999999-9999-4999-8999-999999999999';
const ABERTA = '55555555-5555-4555-8555-555555555555';
const M = (n: number): string => `6666666${n}-6666-4666-8666-666666666666`;
const PAYLOAD = {
  purpose: 'aprender_acerto',
  acerto_id: ACERTO,
  conversation_id: CONVERSA,
  chave: 'aprender_acerto:x:1',
};

function tabelas(): TabelasFalsas {
  return {
    ai_runs: [],
    tasks: [],
    organizations: [
      { id: ORG, owner_id: PERFIL, name: 'Carla Mendes', phone_e164: '+5584988776655' },
    ],
    contacts: [
      {
        id: CONTATO,
        full_name: 'Carla Mendes',
        first_name: 'Carla',
        phone_e164: '+5584988776655',
        email: null,
        instagram_handle: null,
      },
    ],
    profiles: [{ id: PERFIL, is_active: true, role: 'admin', created_at: '2026-01-01' }],
  };
}

function entradaNoBanco(extras: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    existe: true,
    situacao: 'na_fila',
    conversation_id: CONVERSA,
    organization_id: ORG,
    contact_id: CONTATO,
    nome: 'Carla Mendes',
    de: 'morno',
    para: 'quente',
    quando: '19/11 16:38',
    motivos: ['informou o orçamento', 'escreveu em mais de um dia'],
    mensagens: [
      {
        id: M(1),
        de: 'cliente',
        nome: null,
        quando: '19/11 16:20',
        depois: false,
        texto: 'Sou a Carla. Dá para comprar só a esquina?',
      },
      {
        id: M(2),
        de: 'equipe',
        nome: 'Janio',
        quando: '19/11 16:32',
        depois: false,
        texto: 'Esse terreno não é vendido separado. O interesse seria só nessa região?',
      },
      {
        id: M(3),
        de: 'cliente',
        nome: null,
        quando: '19/11 16:36',
        depois: false,
        texto: 'Isso, só nessa região.',
      },
      {
        id: M(4),
        de: 'cliente',
        nome: null,
        quando: '19/11 16:42',
        depois: true,
        texto: 'Queria ficar como opção.',
      },
    ],
    caderno: [{ id: 1, texto: '1. COMO ATENDER: responda curto, com o fato do anúncio.' }],
    abertas: [],
    ...extras,
  };
}

function montar(
  entrada: Record<string, unknown> = entradaNoBanco(),
  opcoesDoDuble: OpcoesDoDuble = {},
  podeGastar = true,
) {
  const gravadas: Record<string, unknown>[] = [];
  const banco = bancoFalso(tabelas(), {
    rpcs: {
      ...(podeGastar
        ? {}
        : { ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }) }),
      ia_acerto_entrada: () => entrada,
      ia_acerto_gravar: (argumentos) => {
        gravadas.push(argumentos);
        return {
          ok: true,
          situacao: argumentos.p_licao
            ? 'sugerida'
            : argumentos.p_ajudou === 'sim'
              ? 'segurada'
              : 'nao_ajudou',
        };
      },
    },
  });
  const nada = (_msg: string, _campos?: LogFields): void => {};
  const avisos: { msg: string; campos?: LogFields }[] = [];
  const logger: Logger = {
    debug: nada,
    info: (msg, campos) => avisos.push({ msg, campos }),
    warn: nada,
    error: nada,
  };
  const duble = clienteDuble(opcoesDoDuble);
  const contexto: ContextoDaIa = {
    cliente: banco.cliente,
    modelo: duble,
    logger,
    empresa: 'imova',
  };
  return { contexto, duble, gravadas, avisos };
}

const SIM = {
  ajudou: 'sim',
  porque: 'Explicou e perguntou; o cliente contou o que procura.',
  mensagemQueAjudou: 2,
  reacaoDoCliente: 3,
  jaFaz: false,
  contraria: false,
  licao: 'Quando o imóvel não servir, diga com clareza e pergunte o que o cliente procura.',
  igualA: null,
};

describe('a Avaliadora: o trabalho aprender_acerto', () => {
  it('o dublê reconhece o prompt pelo esquema', () => {
    expect(fluxoDoEsquema(esquemaDeSaida(promptVigente('licao-do-acerto')))).toBe('licao_acerto');
  });

  it('chama o modelo uma vez e manda ao banco a mensagem nossa e a reação do cliente', async () => {
    const { contexto, duble, gravadas } = montar(entradaNoBanco(), {
      forcar: { licao_acerto: SIM },
    });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ proposito: 'aprender_acerto', feito: true, motivo: 'sugerida' });
    expect(duble.chamadas).toEqual(['licao_acerto']);
    expect(gravadas).toHaveLength(1);
    expect(gravadas[0]).toMatchObject({
      p_acerto_id: ACERTO,
      p_ajudou: 'sim',
      p_dito: M(2),
      p_reacao: M(3),
      p_ja_faz: false,
      p_contraria: false,
      p_licao: SIM.licao,
      p_igual_a: null,
      p_prompt_version: 'licao-do-acerto@v1',
    });
    expect(typeof gravadas[0]?.p_ai_run_id).toBe('number');
  });

  it('o dublê, sem forçar, também acha a mensagem nossa e a reação', async () => {
    const { contexto, gravadas } = montar();
    await tratarTrabalho(contexto, PAYLOAD);
    expect(gravadas[0]).toMatchObject({ p_ajudou: 'sim', p_dito: M(2), p_reacao: M(3) });
  });

  it('o número que aponta a mensagem do cliente como nossa, ou a nossa como reação, não vai', async () => {
    const { contexto, gravadas } = montar(entradaNoBanco(), {
      forcar: { licao_acerto: { ...SIM, mensagemQueAjudou: 1, reacaoDoCliente: 2 } },
    });
    await tratarTrabalho(contexto, PAYLOAD);
    expect(gravadas[0]).toMatchObject({ p_dito: null, p_reacao: null });
  });

  it('a mensagem nossa de depois de o cliente esquentar não vale', async () => {
    const entrada = entradaNoBanco();
    const mensagens = [...(entrada.mensagens as Record<string, unknown>[])];
    mensagens.push({
      id: M(5),
      de: 'ia',
      nome: null,
      quando: '19/11 16:45',
      depois: true,
      texto: 'Combinado!',
    });
    const { contexto, gravadas } = montar(
      { ...entrada, mensagens },
      {
        forcar: { licao_acerto: { ...SIM, mensagemQueAjudou: 5, reacaoDoCliente: 4 } },
      },
    );
    await tratarTrabalho(contexto, PAYLOAD);
    expect(gravadas[0]).toMatchObject({ p_dito: null });
  });

  it('"não": sem mensagem, sem reação e sem lição', async () => {
    const { contexto, gravadas } = montar(entradaNoBanco(), {
      forcar: {
        licao_acerto: {
          ...SIM,
          ajudou: 'nao',
          porque: 'Ele já chegou querendo.',
          jaFaz: true,
          igualA: 1,
        },
      },
    });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: true, motivo: 'nao_ajudou' });
    expect(gravadas[0]).toMatchObject({
      p_ajudou: 'nao',
      p_dito: null,
      p_reacao: null,
      p_licao: null,
      p_ja_faz: false,
      p_igual_a: null,
    });
  });

  it('a rede segura a lição com número, "corretor" ou marcador', async () => {
    for (const licao of [
      'Quando o cliente pedir, diga que o terreno tem 900 metros.',
      'Quando o imóvel não servir, passe para o corretor.',
      'Quando [[NOME_1]] perguntar, responda com calma.',
    ]) {
      const { contexto, gravadas, avisos } = montar(entradaNoBanco(), {
        forcar: { licao_acerto: { ...SIM, licao } },
      });
      await tratarTrabalho(contexto, PAYLOAD);
      expect(gravadas[0]).toMatchObject({ p_ajudou: 'sim', p_licao: null });
      const aviso = avisos.find((a) => a.msg === 'a Avaliadora olhou um acerto');
      expect(aviso?.campos?.segurada).not.toBeNull();
      // O log não leva a lição nem o porquê.
      expect(JSON.stringify(aviso)).not.toContain('Quando');
    }
  });

  it('a lição igual a uma que já espera a gestão vira o id dela', async () => {
    const { contexto, gravadas } = montar(
      entradaNoBanco({
        abertas: [{ id: ABERTA, texto: 'Quando o imóvel não servir, pergunte o que ele procura.' }],
      }),
      { forcar: { licao_acerto: { ...SIM, igualA: 1 } } },
    );
    await tratarTrabalho(contexto, PAYLOAD);
    expect(gravadas[0]).toMatchObject({ p_igual_a: ABERTA });
  });

  it('o nome do cliente não chega ao modelo, e o porquê volta com ele', async () => {
    const pedidos: string[] = [];
    const { contexto, gravadas } = montar(entradaNoBanco(), {
      forcar: { licao_acerto: { ...SIM, porque: 'O [[NOME_1]] contou o que procura.' } },
    });
    const conversar = contexto.modelo.conversar.bind(contexto.modelo);
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        ...contexto.modelo,
        conversar: async (pedido) => {
          pedidos.push(JSON.stringify(pedido));
          return conversar(pedido);
        },
      },
    };
    await tratarTrabalho(espiao, PAYLOAD);
    expect(pedidos.join('')).not.toContain('Carla');
    expect(pedidos.join('')).toContain('EQUIPE (Janio)');
    expect(gravadas[0]?.p_porque).toBe('O Carla Mendes contou o que procura.');
  });

  it('telefone de outra pessoa na conversa: sai o número, e a avaliação segue', async () => {
    const entrada = entradaNoBanco();
    const mensagens = (entrada.mensagens as Record<string, unknown>[]).map((m, i) =>
      i === 2 ? { ...m, texto: 'Isso, só nessa região. Fala com meu sócio no 84 99812 3456.' } : m,
    );
    const pedidos: string[] = [];
    const { contexto, duble, gravadas } = montar(
      { ...entrada, mensagens },
      { forcar: { licao_acerto: SIM } },
    );
    const conversar = contexto.modelo.conversar.bind(contexto.modelo);
    const espiao: ContextoDaIa = {
      ...contexto,
      modelo: {
        ...contexto.modelo,
        conversar: async (pedido) => {
          pedidos.push(JSON.stringify(pedido));
          return conversar(pedido);
        },
      },
    };
    const r = await tratarTrabalho(espiao, PAYLOAD);
    expect(r).toMatchObject({ feito: true, motivo: 'sugerida' });
    expect(duble.chamadas).toEqual(['licao_acerto']);
    expect(pedidos.join('')).not.toContain('99812');
    expect(gravadas[0]).toMatchObject({ p_dito: M(2), p_reacao: M(3) });
  });

  it('acerto já olhado ou que não existe: não chama o modelo', async () => {
    for (const extras of [{ situacao: 'sugerida' }, { existe: false }]) {
      const { contexto, duble, gravadas } = montar(entradaNoBanco(extras));
      const r = await tratarTrabalho(contexto, PAYLOAD);
      expect(r.feito).toBe(false);
      expect(duble.chamadas).toEqual([]);
      expect(gravadas).toEqual([]);
    }
  });

  it('sem mensagem nossa na conversa lida: anota "incerto" sem chamar o modelo', async () => {
    const entrada = entradaNoBanco();
    const soDoCliente = (entrada.mensagens as Record<string, unknown>[]).filter(
      (m) => m.de === 'cliente',
    );
    const { contexto, duble, gravadas } = montar({ ...entrada, mensagens: soDoCliente });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'sem_mensagem_nossa' });
    expect(duble.chamadas).toEqual([]);
    expect(gravadas[0]).toMatchObject({ p_ajudou: 'incerto' });
  });

  it('orçamento esgotado: nada vai ao banco, e o acerto fica na fila para o dia seguinte', async () => {
    const { contexto, duble, gravadas } = montar(entradaNoBanco(), {}, false);
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'orcamento' });
    expect(duble.chamadas).toEqual([]);
    expect(gravadas).toEqual([]);
  });

  it('a resposta que não dá para ler: nada vai ao banco, e o acerto fica na fila', async () => {
    const { contexto, gravadas } = montar(entradaNoBanco(), {
      forcar: { licao_acerto: { outra: 'coisa' } },
    });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'resposta_ilegivel' });
    expect(gravadas).toEqual([]);
  });

  it('o modelo recusou: o acerto fica como erro', async () => {
    const uso = { entrada: 2900, saida: 8, escritaDeCache: 0, leituraDeCache: 0 };
    const { contexto, gravadas } = montar(entradaNoBanco(), {
      falharCom: () => new RecusaDoModeloError('general_harms', uso, 'claude-sonnet-5-5'),
    });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'erro_do_modelo' });
    expect(gravadas[0]).toMatchObject({ p_ajudou: 'erro', p_porque: 'erro_do_modelo' });
  });

  it('fora da Imova: sai da fila sem chamar o modelo', async () => {
    const { contexto, duble } = montar();
    const r = await tratarTrabalho({ ...contexto, empresa: 'komune' }, PAYLOAD);
    expect(r.feito).toBe(false);
    expect(duble.chamadas).toEqual([]);
  });
});
