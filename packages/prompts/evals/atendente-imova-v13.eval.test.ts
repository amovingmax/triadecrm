import { describe, expect, it } from 'vitest';

import { VIGENTES } from '../src/catalogo';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { atendenteImovaV12, montarSistemaV12 } from '../src/prompts/atendente-imova/v12';
import {
  atendenteImovaV13,
  blocoDasFotos,
  lerFotosQueAIaManda,
  montarSistemaV13,
} from '../src/prompts/atendente-imova/v13';

/**
 * AS FOTOS DO IMÓVEL (v13, 08/12/2026).
 *
 * Pedido do dono: "Quando algum cliente pedir as fotos do terreno da pipa a IA deve mandar as
 * fotos que estão cadastradas no CRM", e o TE0007 e o TE0008 são o mesmo terreno: um conjunto
 * de fotos só. O que estes testes provam, sem rede:
 * - a lista do banco vira o bloco, e quem pede o TE0008 fica sabendo que vão as do TE0007;
 * - a v13 é a v12 com três trocas (a linha da saída, a frase da foto de capa e o bloco), e
 *   nada mais muda;
 * - os exemplos validam, e o novo pede as fotos do TE0007;
 * - a v13 foi a vigente até 14/12/2026 (seguiu para a v14).
 */

const PIPA = [
  { codigo: 'TE0008', fotos_de: 'TE0007', quantas: 9 },
  { codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 },
];

const base: BaseDoAtendenteV2 = {
  caderno: [{ id: 1, texto: 'Nota de teste.', origem: 'tela' }],
  imoveis: [
    { codigo: 'TE0007', tipo: 'Terreno', negocio: 'venda', preco_venda: 334500, area_total: 1338 },
    { codigo: 'TE0008', tipo: 'Terreno', negocio: 'venda', preco_venda: 500000, area_total: 2000 },
  ],
};

describe('a v13: as fotos do imóvel', () => {
  it('lê a lista do banco, ordena e deixa de fora o que está fora da forma', () => {
    expect(
      lerFotosQueAIaManda([
        ...PIPA,
        { codigo: '', fotos_de: 'TE0001', quantas: 3 },
        { codigo: 'TE0002', fotos_de: 'TE0002', quantas: 0 },
        { codigo: 'TE0003', quantas: 2 },
        'TE0004',
        null,
      ]),
    ).toEqual([
      { codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 },
      { codigo: 'TE0008', fotos_de: 'TE0007', quantas: 9 },
    ]);
    expect(lerFotosQueAIaManda(null)).toEqual([]);
    expect(lerFotosQueAIaManda({ TE0007: 'TE0007' })).toEqual([]);
  });

  it('o bloco lista os imóveis e diz de quem são as fotos do TE0008', () => {
    const bloco = blocoDasFotos(lerFotosQueAIaManda(PIPA));
    expect(bloco).toContain('- TE0007\n- TE0008 (vão as fotos do TE0007)');
    expect(bloco).toContain('`fotosDoImovel`');
    expect(bloco).toContain('Seguem as');
    expect(bloco).toContain('uma vez só na conversa');
    expect(bloco).toContain('Nunca diga que vai verificar as fotos');
    expect(blocoDasFotos([])).toContain('- nenhum por enquanto');
  });

  it('é a v12 com a linha da saída, a frase da foto de capa e o bloco, e nada mais', () => {
    const fotos = lerFotosQueAIaManda(PIPA);
    const v12 = montarSistemaV12(base).sistema;
    const v13 = montarSistemaV13(base, fotos).sistema;
    expect(v12).toContain('É a única foto que sai\ndaqui; se ele pedir mais fotos ou vídeo, siga o caderno.');
    expect(v13).not.toContain('É a única foto que sai');
    expect(v13).toContain('Fora ela, só saem\ndaqui as fotos de AS FOTOS DO IMÓVEL');
    expect(v13).toContain(
      '(ver O AVISO DE DECISÃO).\n- `fotosDoImovel`: o código do imóvel ou null (ver AS FOTOS DO IMÓVEL).',
    );
    // Tirando o que entrou, sobra a v12 inteira.
    const devolvida = v13
      .replace('\n- `fotosDoImovel`: o código do imóvel ou null (ver AS FOTOS DO IMÓVEL).', '')
      .replace(
        `Fora ela, só saem\ndaqui as fotos de AS FOTOS DO IMÓVEL; vídeo e fotos de outro imóvel, siga o caderno.\n\n${blocoDasFotos(fotos)}`,
        'É a única foto que sai\ndaqui; se ele pedir mais fotos ou vídeo, siga o caderno.',
      );
    expect(devolvida).toBe(v12);
    // O bloco vem logo depois da foto de capa e antes do caderno.
    expect(v13.indexOf('AS FOTOS DO IMÓVEL (acao = responder)')).toBeGreaterThan(
      v13.indexOf('A FOTO PARA CONFIRMAR O IMÓVEL (acao = responder)'),
    );
    expect(v13.indexOf('AS FOTOS DO IMÓVEL (acao = responder)')).toBeLessThan(
      v13.indexOf('CADERNO DA IMOVA'),
    );
  });

  it('o sistema fixo da versão (sem a base) também tem as trocas, com a lista vazia', () => {
    expect(atendenteImovaV13.sistema).toContain('- nenhum por enquanto');
    expect(atendenteImovaV13.sistema).not.toContain('É a única foto que sai');
    expect(atendenteImovaV13.versao).toBe(13);
    expect(atendenteImovaV13.id).toBe(atendenteImovaV12.id);
    expect(atendenteImovaV13.ferramentas).toEqual(atendenteImovaV12.ferramentas);
  });

  it('a saída aceita o código ou null, e os exemplos validam', () => {
    for (const e of atendenteImovaV13.exemplos)
      expect(atendenteImovaV13.saida.safeParse(e.saida).success, e.nome).toBe(true);
    const comFotos = atendenteImovaV13.exemplos.filter((e) => e.saida.fotosDoImovel !== null);
    expect(comFotos.map((e) => e.saida.fotosDoImovel)).toEqual(['TE0007']);
    expect(atendenteImovaV13.exemplos.length).toBe(atendenteImovaV12.exemplos.length + 1);
    const semCampo = { ...atendenteImovaV13.exemplos[0]!.saida } as Record<string, unknown>;
    delete semCampo.fotosDoImovel;
    expect(atendenteImovaV13.saida.safeParse(semCampo).success).toBe(false);
    expect(
      atendenteImovaV13.saida.safeParse({ ...atendenteImovaV13.exemplos[0]!.saida, fotosDoImovel: '' }).success,
    ).toBe(false);
  });

  it('foi a vigente até 14/12/2026; a v14 a seguiu', () => {
    expect(VIGENTES['atendente-imova']).toBe(17);
  });
});
