import { describe, expect, it, vi } from 'vitest';

import type { ParecidosDoImovel } from '@komune/prompts';

import type { ClienteDoBanco } from '../fila/esteira';
import type { Logger } from '../lib/log';
import { type UsoDaConferencia, ferramentaConferirPrecoDoMercado } from './preco-do-mercado';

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
