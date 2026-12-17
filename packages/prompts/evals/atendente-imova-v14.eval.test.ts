import { describe, expect, it } from 'vitest';

import { VIGENTES } from '../src/catalogo';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { atendenteImovaV13, montarSistemaV13 } from '../src/prompts/atendente-imova/v13';
import {
  DE_NOVO_NA_V14,
  UMA_VEZ_SO_NA_V13,
  atendenteImovaV14,
  montarSistemaV14,
} from '../src/prompts/atendente-imova/v14';

/**
 * As fotos que vão de novo (v14, 14/12/2026).
 *
 * Primeira resposta real depois do tom novo: o cliente pediu de novo "fotos e valores" e a
 * IA respondeu "As fotos você já recebeu no dia 10". O dono pediu que elas vão de novo. O que
 * estes testes provam, sem rede:
 * - a v14 é a v13 com uma troca só (a regra das fotos de novo), com e sem a base;
 * - o pedido das fotos do outro imóvel que usa as mesmas fotos continua com o caderno;
 * - a saída aceita o código e o null como na v13, e os exemplos validam;
 * - a v14 é a vigente.
 */

const PIPA = [
  { codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 },
  { codigo: 'TE0008', fotos_de: 'TE0007', quantas: 9 },
];

const base: BaseDoAtendenteV2 = {
  caderno: [{ id: 1, texto: 'Nota de teste.', origem: 'tela' }],
  imoveis: [
    { codigo: 'TE0007', tipo: 'Terreno', negocio: 'venda', preco_venda: 334500, area_total: 1338 },
    { codigo: 'TE0008', tipo: 'Terreno', negocio: 'venda', preco_venda: 500000, area_total: 2000 },
  ],
};

describe('a v14: as fotos vão de novo quando o cliente pede de novo', () => {
  it('é a v13 com a regra das fotos trocada, e nada mais', () => {
    const v13 = montarSistemaV13(base, PIPA).sistema;
    const v14 = montarSistemaV14(base, PIPA).sistema;
    expect(v13).toContain(UMA_VEZ_SO_NA_V13);
    expect(v14).not.toContain(UMA_VEZ_SO_NA_V13);
    expect(v14).toContain(DE_NOVO_NA_V14);
    expect(v14).toBe(v13.replace(UMA_VEZ_SO_NA_V13, DE_NOVO_NA_V14));
    expect(atendenteImovaV14.sistema).toBe(atendenteImovaV13.sistema.replace(UMA_VEZ_SO_NA_V13, DE_NOVO_NA_V14));
  });

  it('manda de novo sem dizer quando foram, e o outro imóvel com as mesmas fotos segue o caderno', () => {
    expect(DE_NOVO_NA_V14).toContain('mande de novo');
    expect(DE_NOVO_NA_V14).toContain('sem dizer quando elas foram');
    expect(DE_NOVO_NA_V14).toContain('usa as mesmas fotos que já foram, `fotosDoImovel` = null');
    expect(DE_NOVO_NA_V14).toContain('siga o caderno');
  });

  it('a saída e os exemplos', () => {
    for (const e of atendenteImovaV14.exemplos)
      expect(atendenteImovaV14.saida.safeParse(e.saida).success, e.nome).toBe(true);
    const exemplo = atendenteImovaV14.exemplos[0]!.saida;
    expect(atendenteImovaV14.saida.safeParse({ ...exemplo, fotosDoImovel: 'TE0007' }).success).toBe(true);
    expect(atendenteImovaV14.saida.safeParse({ ...exemplo, fotosDoImovel: '' }).success).toBe(false);
    expect(atendenteImovaV14.versao).toBe(14);
    expect(atendenteImovaV14.id).toBe(atendenteImovaV13.id);
    expect(atendenteImovaV14.ferramentas).toEqual(atendenteImovaV13.ferramentas);
  });

  it('foi a vigente até a v15 (e a v15 até a v16)', () => {
    expect(VIGENTES['atendente-imova']).toBe(17);
  });
});
