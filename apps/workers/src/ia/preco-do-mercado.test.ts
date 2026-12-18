import { describe, expect, it, vi } from 'vitest';

import type { ParecidosDoImovel } from '@komune/prompts';

import type { ClienteDoBanco } from '../fila/esteira';
import type { Logger } from '../lib/log';
import {
  type UsoDaConferencia,
  ferramentaConferirPrecoDoMercado,
  parecidosDoImovel,
} from './preco-do-mercado';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;
const cliente = {} as ClienteDoBanco;

const PIPA: ParecidosDoImovel = {
  imovelCodigo: 'TE0007',
  onde: 'Pipa',
  dadosDe: '2026-12-17',
  nossoM2: 250,
  m2s: [69, 250, 300, 310, 350, 360, 400, 420, 500, 540, 600, 700],
};

describe('a ferramenta conferir_preco_do_mercado', () => {
  it('confere o m² dito com os parecidos e devolve o texto do veredito', async () => {
    const uso: UsoDaConferencia = { conferencias: 0, pedidos: [] };
    const ferramenta = ferramentaConferirPrecoDoMercado({
      cliente,
      logger,
      uso,
      parecidos: async () => PIPA,
    });
    const r = await ferramenta({ imovelCodigo: 'TE0007', valorM2: 150 });
    expect(r.erro).toBeUndefined();
    expect(r.texto).toContain('NÃO CONFERE');
    expect(r.texto).toContain('1 de 12');
    expect(uso.pedidos).toEqual(['TE0007 150']);
  });

  it('uma conferência por resposta', async () => {
    const ferramenta = ferramentaConferirPrecoDoMercado({ cliente, logger, parecidos: async () => PIPA });
    await ferramenta({ imovelCodigo: 'TE0007', valorM2: 150 });
    const segunda = await ferramenta({ imovelCodigo: 'TE0007', valorM2: 940 });
    expect(segunda.erro).toBe(true);
  });

  it('recusa pedido sem código ou sem valor', async () => {
    const ferramenta = ferramentaConferirPrecoDoMercado({ cliente, logger, parecidos: async () => PIPA });
    expect((await ferramenta({ imovelCodigo: '', valorM2: 150 })).erro).toBe(true);
    expect((await ferramenta({ imovelCodigo: 'TE0007', valorM2: '150' })).erro).toBe(true);
    expect((await ferramenta({ imovelCodigo: 'TE0007', valorM2: 0 })).erro).toBe(true);
  });

  it('imóvel sem parecidos guardados, ou banco com erro: sem dados, sem derrubar a resposta', async () => {
    const semNada = ferramentaConferirPrecoDoMercado({ cliente, logger, parecidos: async () => null });
    expect((await semNada({ imovelCodigo: 'TE0006', valorM2: 940 })).texto).toContain('SEM DADOS');
    const quebrado = ferramentaConferirPrecoDoMercado({
      cliente,
      logger,
      parecidos: async () => {
        throw new Error('fora do ar');
      },
    });
    const r = await quebrado({ imovelCodigo: 'TE0007', valorM2: 150 });
    expect(r.erro).toBeUndefined();
    expect(r.texto).toContain('SEM DADOS');
    expect(logger.warn).toHaveBeenCalled();
  });
});

/** Um banco de mentira: devolve as linhas da tabela pedida, guardando os filtros de chave. */
function bancoCom(argumentos: unknown[], m2s: number[]): { cliente: ClienteDoBanco; chaves: string[] } {
  const chaves: string[] = [];
  const consulta = (linhas: unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const f of ['select', 'in', 'neq', 'order', 'limit', 'is'])
      q[f] = () => q;
    q.eq = (coluna: string, valor: string) => {
      if (coluna === 'chave') chaves.push(valor);
      return q;
    };
    q.then = (ok: (r: unknown) => unknown) => ok({ data: linhas, error: null });
    return q;
  };
  const cliente = {
    from: (tabela: string) =>
      consulta(tabela === 'mercado_argumentos' ? argumentos : m2s.map((m2) => ({ m2 }))),
  } as unknown as ClienteDoBanco;
  return { cliente, chaves };
}

const P1 = (nosso: number) => ({
  chave: 'P1.m2',
  imovel_codigo: 'TE0007',
  localidade: 'Pipa',
  data_dado: '2026-12-17',
  coletado_em: null,
  prova: { anuncios: ['a', 'b', 'c'], comparacao: { nosso } },
});

describe('os parecidos lidos do banco', () => {
  it('só a vantagem de preço (P1), nunca a de tamanho', async () => {
    const { cliente: banco, chaves } = bancoCom([P1(250)], [300, 400, 500]);
    const p = await parecidosDoImovel(banco, 'TE0007');
    expect(chaves).toEqual(['P1.m2']);
    expect(p?.nossoM2).toBe(250);
    expect(p?.m2s).toEqual([300, 400, 500]);
  });

  it('sem P1 (só a de tamanho, como no terreno de Capim Macio): sem dados', async () => {
    const { cliente: banco } = bancoCom([], [900, 1000]);
    expect(await parecidosDoImovel(banco, 'TE0001_IMOVA')).toBeNull();
  });

  it('o nosso m² passou da mediana dos parecidos ainda no ar: sem dados', async () => {
    const { cliente: banco } = bancoCom([P1(450)], [300, 400, 500]);
    expect(await parecidosDoImovel(banco, 'TE0007')).toBeNull();
  });
});
