import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { atendenteImovaV16, montarSistemaV16 } from '../src/prompts/atendente-imova/v16';
import {
  OFERTA_ATE_A_V16,
  OFERTA_NA_V17,
  SEM_CODIGO_NA_V17,
  atendenteImovaV17,
  montarSistemaV17,
  semOCodigo,
} from '../src/prompts/atendente-imova/v17';

/**
 * Sem o código do imóvel para o cliente (v17, 17/12/2026; decisão do dono).
 *
 * O que estes testes provam, sem rede:
 * - a v17 é a v16 com duas trocas só nas regras (a oferta e a regra em JEITO DE FALAR),
 *   com e sem a base;
 * - nada nas regras manda mais oferecer "com o código";
 * - saída, exemplos e ferramentas são os da v16;
 * - a v17 é a vigente.
 */

const PIPA = [
  { codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 },
  { codigo: 'TE0008', fotos_de: 'TE0007', quantas: 9 },
];

const base: BaseDoAtendenteV2 = {
  caderno: [{ id: 1, texto: 'Nota de teste.', origem: 'tela' }],
  imoveis: [
    { codigo: 'TE0007', tipo: 'Terreno', negocio: 'venda', preco_venda: 334500, area_total: 1338 },
  ],
};

const regras = (sistema: string) => sistema.slice(0, sistema.indexOf('\n\nCADERNO DA IMOVA ('));

describe('a v17: o código do imóvel nunca vai ao cliente', () => {
  it('é a v16 com a oferta trocada e a regra do código, e nada mais', () => {
    const v16 = montarSistemaV16(base, PIPA).sistema;
    const v17 = montarSistemaV17(base, PIPA).sistema;
    expect(v16).toContain(OFERTA_ATE_A_V16);
    expect(v17).not.toContain(OFERTA_ATE_A_V16);
    expect(v17).toContain(OFERTA_NA_V17);
    expect(v17).toContain(SEM_CODIGO_NA_V17);
    expect(v17).toBe(semOCodigo(v16));
    expect(v17.length - v16.length).toBe(
      OFERTA_NA_V17.length - OFERTA_ATE_A_V16.length + SEM_CODIGO_NA_V17.length + 1,
    );
    expect(atendenteImovaV17.sistema).toBe(semOCodigo(atendenteImovaV16.sistema));
  });

  it('a regra fica em JEITO DE FALAR, antes do emoji', () => {
    const r = regras(montarSistemaV17(base, PIPA).sistema);
    const jeito = r.indexOf('JEITO DE FALAR:');
    const aRegra = r.indexOf(SEM_CODIGO_NA_V17);
    expect(jeito).toBeGreaterThan(-1);
    expect(aRegra).toBeGreaterThan(jeito);
    expect(r.indexOf('- No máximo um emoji', aRegra)).toBe(aRegra + SEM_CODIGO_NA_V17.length + 1);
  });

  it('as regras não mandam mais oferecer com o código', () => {
    expect(regras(montarSistemaV17(base, PIPA).sistema)).not.toMatch(/com o código\)/);
    expect(SEM_CODIGO_NA_V17).toContain('nem quando ele\n  citar um');
    expect(SEM_CODIGO_NA_V17).toContain('O código é só para os campos da SAÍDA.');
  });

  it('uma nota do caderno com o mesmo trecho não derruba a montagem', () => {
    const comNota: BaseDoAtendenteV2 = {
      ...base,
      caderno: [{ id: 2, texto: OFERTA_ATE_A_V16, origem: 'tela' }],
    };
    expect(() => montarSistemaV17(comNota, PIPA)).not.toThrow();
    const sistema = montarSistemaV17(comNota, PIPA).sistema;
    expect(sistema.slice(sistema.indexOf('CADERNO DA IMOVA ('))).toContain(OFERTA_ATE_A_V16);
  });

  it('a saída, os exemplos e as ferramentas são os da v16', () => {
    for (const e of atendenteImovaV17.exemplos)
      expect(atendenteImovaV17.saida.safeParse(e.saida).success, e.nome).toBe(true);
    expect(atendenteImovaV17.versao).toBe(17);
    expect(atendenteImovaV17.id).toBe(atendenteImovaV16.id);
    expect(atendenteImovaV17.saida).toBe(atendenteImovaV16.saida);
    expect(atendenteImovaV17.exemplos).toBe(atendenteImovaV16.exemplos);
    expect(atendenteImovaV17.ferramentas).toEqual(atendenteImovaV16.ferramentas);
  });

  it('é a vigente', () => {
    expect(VIGENTES['atendente-imova']).toBe(17);
    expect(promptVigente('atendente-imova')).toBe(atendenteImovaV17);
  });
});
