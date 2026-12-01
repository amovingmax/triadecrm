import { describe, expect, it, vi } from 'vitest';

import { bancoFalso } from './banco-de-teste';
import { comDiario, type FimDaTarefa } from './diario';
import { clienteDuble } from './duble';
import type { ContextoDaIa } from './execucao';
import { tratarTrabalho } from './tarefas';
import type { LogFields } from '../lib/log';

type Resposta = { data: unknown; error: { message: string } | null };
type Chamada = { nome: string; argumentos: Record<string, unknown> };

const CONVERSA = '11111111-1111-4111-8111-111111111111';
const PAYLOAD = {
  purpose: 'draft_reply',
  conversation_id: CONVERSA,
  message_id: '22222222-2222-4222-8222-222222222222',
  chave: 'atender:1',
  texto_do_cliente: 'meu telefone é 84 98820-9001',
};

function montar(
  rpc: (nome: string, argumentos: Record<string, unknown>) => Promise<Resposta>,
  empresa: string | null = 'imova',
) {
  const chamadas: Chamada[] = [];
  const avisos: { msg: string; campos?: LogFields }[] = [];
  const contexto = {
    empresa,
    cliente: {
      rpc: (nome: string, argumentos: Record<string, unknown>) => {
        chamadas.push({ nome, argumentos });
        return rpc(nome, argumentos);
      },
    },
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: (msg: string, campos?: LogFields) => avisos.push({ msg, campos }),
      error: () => undefined,
    },
  } as unknown as Pick<ContextoDaIa, 'cliente' | 'logger' | 'empresa'>;
  return { contexto, chamadas, avisos };
}

const bancoBom = async (nome: string): Promise<Resposta> =>
  nome === 'diario_comecar' ? { data: 7, error: null } : { data: true, error: null };
const feita: FimDaTarefa = { feito: true, motivo: 'responder', aiRunId: 42 };

describe('o diário dos agentes', () => {
  it('anota o começo e o fim, só com ids e códigos', async () => {
    const { contexto, chamadas } = montar(bancoBom);
    const resultado = await comDiario(contexto, 'draft_reply', PAYLOAD, async () => feita);
    expect(resultado).toBe(feita);
    expect(chamadas).toEqual([
      {
        nome: 'diario_comecar',
        argumentos: {
          p_purpose: 'draft_reply',
          p_payload: { conversation_id: CONVERSA, chave: 'atender:1' },
        },
      },
      {
        nome: 'diario_terminar',
        argumentos: { p_id: 7, p_situacao: 'feito', p_motivo: 'responder', p_ai_run_id: 42 },
      },
    ]);
    expect(JSON.stringify(chamadas)).not.toContain('98820');
  });

  it('o conselho de imóvel vai com o código e sem conversa: é assim que o banco o separa do próximo passo', async () => {
    // O `alvo` não vai ao diário. O banco deduz pelo que chega
    // (migração 20261201110000_o_conselho_de_imovel_no_diario, pgTAP 217).
    const { contexto, chamadas } = montar(bancoBom);
    await comDiario(
      contexto,
      'aconselhar_vendas',
      { purpose: 'aconselhar_vendas', alvo: 'imovel', codigo: 'TE0007', chave: 'conselho:imovel:TE0007' },
      async () => feita,
    );
    await comDiario(
      contexto,
      'aconselhar_vendas',
      { purpose: 'aconselhar_vendas', alvo: 'lead', conversation_id: CONVERSA, chave: 'conselho:lead:1' },
      async () => feita,
    );
    expect(chamadas.filter((c) => c.nome === 'diario_comecar').map((c) => c.argumentos.p_payload)).toEqual([
      { codigo: 'TE0007', chave: 'conselho:imovel:TE0007' },
      { conversation_id: CONVERSA, chave: 'conselho:lead:1' },
    ]);
  });

  it('não espera o banco para começar a tarefa', async () => {
    let soltar: (r: Resposta) => void = () => undefined;
    const presa = new Promise<Resposta>((r) => {
      soltar = r;
    });
    const { contexto, chamadas } = montar((nome) =>
      nome === 'diario_comecar' ? presa : Promise.resolve({ data: true, error: null }),
    );
    const tarefa = vi.fn(async () => feita);
    const tudo = comDiario(contexto, 'draft_reply', PAYLOAD, tarefa);
    expect(tarefa).toHaveBeenCalledTimes(1);
    soltar({ data: 9, error: null });
    await tudo;
    expect(chamadas[1]?.argumentos.p_id).toBe(9);
  });

  it('com o banco travado, a tarefa termina assim mesmo, depois da espera máxima', async () => {
    const { contexto } = montar(() => new Promise<Resposta>(() => undefined));
    const t0 = Date.now();
    expect(await comDiario(contexto, 'draft_reply', PAYLOAD, async () => feita, 30)).toBe(feita);
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it('com o banco travado só no fim, a tarefa também termina', async () => {
    const { contexto } = montar((nome) =>
      nome === 'diario_comecar'
        ? Promise.resolve({ data: 7, error: null })
        : new Promise<Resposta>(() => undefined),
    );
    expect(await comDiario(contexto, 'draft_reply', PAYLOAD, async () => feita, 30)).toBe(feita);
  });

  it.each([
    ['o banco recusa (worker novo, banco velho)', async () => ({ data: null, error: { message: 'PGRST202' } })],
    [
      'a rede cai',
      async () => {
        throw new Error('fetch failed');
      },
    ],
  ])('quando %s no começo, avisa no log e não tenta o fim', async (_nome, rpc) => {
    const { contexto, chamadas, avisos } = montar(rpc as () => Promise<Resposta>);
    expect(await comDiario(contexto, 'draft_reply', PAYLOAD, async () => feita)).toBe(feita);
    expect(chamadas.map((c) => c.nome)).toEqual(['diario_comecar']);
    expect(avisos).toHaveLength(1);
  });

  it('quando o fim falha, avisa no log e devolve o resultado da tarefa', async () => {
    const { contexto, avisos } = montar(async (nome) => {
      if (nome === 'diario_comecar') return { data: 7, error: null };
      throw new Error('fetch failed');
    });
    expect(await comDiario(contexto, 'draft_reply', PAYLOAD, async () => feita)).toBe(feita);
    expect(avisos).toHaveLength(1);
  });

  it('o erro da tarefa sobe o mesmo, e no diário vai só o nome da classe', async () => {
    const { contexto, chamadas } = montar(bancoBom);
    const erro = new TypeError('o cliente João disse 84 98820-9001');
    await expect(
      comDiario(contexto, 'draft_reply', PAYLOAD, async () => {
        throw erro;
      }),
    ).rejects.toBe(erro);
    expect(chamadas[1]?.argumentos).toEqual({
      p_id: 7,
      p_situacao: 'erro',
      p_motivo: 'TypeError',
      p_ai_run_id: null,
    });
  });

  it('o erro da tarefa sobe mesmo com o diário travado', async () => {
    const { contexto } = montar(() => new Promise<Resposta>(() => undefined));
    const erro = new Error('modelo fora do ar');
    await expect(
      comDiario(contexto, 'draft_reply', PAYLOAD, () => Promise.reject(erro), 30),
    ).rejects.toBe(erro);
  });

  it('sem o que fazer vira nada_a_fazer, e o texto depois dos dois-pontos não sai', async () => {
    const { contexto, chamadas } = montar(bancoBom);
    await comDiario(contexto, 'draft_reply', PAYLOAD, async () => ({ feito: false, motivo: 'ia_nao_atende' }));
    await comDiario(contexto, 'draft_reply', PAYLOAD, async () => ({
      feito: true,
      motivo: 'passou_para_pessoa: o cliente João quer falar com alguém',
    }));
    expect(chamadas[1]?.argumentos).toMatchObject({ p_situacao: 'nada_a_fazer', p_motivo: 'ia_nao_atende' });
    expect(chamadas[3]?.argumentos).toMatchObject({ p_situacao: 'feito', p_motivo: 'passou_para_pessoa' });
    expect(JSON.stringify(chamadas)).not.toContain('João');
  });

  it('a tarefa que não entra no diário (id nulo) não tem fim', async () => {
    const { contexto, chamadas, avisos } = montar(async () => ({ data: null, error: null }));
    await comDiario(contexto, 'outra_tarefa', PAYLOAD, async () => feita);
    expect(chamadas.map((c) => c.nome)).toEqual(['diario_comecar']);
    expect(avisos).toHaveLength(0);
  });

  it.each([['komune'], [null]])('na empresa %s, não anota nada', async (empresa) => {
    const { contexto, chamadas } = montar(bancoBom, empresa);
    expect(await comDiario(contexto, 'draft_reply', PAYLOAD, async () => feita)).toBe(feita);
    expect(chamadas).toHaveLength(0);
  });
});

describe('a tarefa da fila passa pelo diário', () => {
  const tarefa = {
    purpose: 'identificar_canal',
    chegada_id: '33333333-3333-4333-8333-333333333333',
    conversation_id: CONVERSA,
    chave: '33333333-3333-4333-8333-333333333333:1@2',
  };

  function naFila(empresa: string, suprimido = false) {
    const nomes: string[] = [];
    const anotar =
      (nome: string, resposta: unknown) =>
      (): unknown => {
        nomes.push(nome);
        return resposta;
      };
    const banco = bancoFalso(
      { ai_runs: [], tasks: [] },
      {
        rpcs: {
          ia_alvo_suprimido: anotar('ia_alvo_suprimido', { suprimido }),
          canal_entrada_da_ia: anotar('canal_entrada_da_ia', { existe: false, motivo: 'nao_achada' }),
          diario_comecar: anotar('diario_comecar', 5),
          diario_terminar: anotar('diario_terminar', true),
        },
      },
    );
    const { contexto } = montar(bancoBom, empresa);
    return {
      nomes,
      contexto: { ...contexto, cliente: banco.cliente, modelo: clienteDuble() } as ContextoDaIa,
    };
  }

  it('começa antes da tarefa e termina depois dela', async () => {
    const { nomes, contexto } = naFila('imova');
    await tratarTrabalho(contexto, tarefa).catch(() => undefined);
    expect(nomes).toEqual([
      'ia_alvo_suprimido',
      'diario_comecar',
      'canal_entrada_da_ia',
      'diario_terminar',
    ]);
  });

  it('quem pediu para sair não entra no diário, e a tarefa de outra empresa também não', async () => {
    const suprimido = naFila('imova', true);
    await tratarTrabalho(suprimido.contexto, tarefa);
    expect(suprimido.nomes).toEqual(['ia_alvo_suprimido']);

    const komune = naFila('komune');
    await tratarTrabalho(komune.contexto, tarefa);
    expect(komune.nomes).toEqual([]);
  });
});
