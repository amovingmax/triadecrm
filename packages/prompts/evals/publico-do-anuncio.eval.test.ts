import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { sistemaComAFicha } from '../src/fichas-dos-agentes';
import { prepararChamada } from '../src/nucleo/chamada';
import { MODELOS } from '../src/nucleo/versionamento';
import { motivoParaNaoMostrar } from '../src/prompts/oportunidade-de-captacao/v1';
import {
  type EntradaDoPublico,
  numerosDoPublico,
  publicoDoAnuncioV1 as pub,
} from '../src/prompts/publico-do-anuncio/v1';

/**
 * A PROSPECÇÃO (IMOVA, 02/12/2026), SEM REDE.
 *
 * O que estes casos protegem: o modelo, o propósito e a versão vigente; a mensagem com o
 * anúncio, o mercado, a procura e a base com os ids; nenhum telefone fabricado pela montagem
 * (preço, área, contagens e ids colados); a saída que corta texto e lista longos em vez de
 * recusar; e a rede do texto (número que não está na entrada).
 */

const SEM_PESSOA = { leadId: 'pub-1', nome: null, empresa: null };
const base = (): EntradaDoPublico => structuredClone(pub.exemplos[0]!.entrada);

describe('publico-do-anuncio@v1: o contrato', () => {
  it('roda no Sonnet 5.5, na escala da conversa e no custo de vendas', () => {
    expect(pub.modelo).toBe(MODELOS.sonnet55);
    expect(pub.escala).toBe('conversa');
    expect(pub.proposito).toBe('aconselhar_vendas');
    expect(VIGENTES['publico-do-anuncio']).toBe(2);
    // Desde o passo 2 das funções dos agentes (04/12/2026), a vigente é esta com a ficha.
    expect(promptVigente('publico-do-anuncio').sistema).toBe(sistemaComAFicha(pub.sistema, 'prospeccao'));
  });

  it('a saída corta o texto longo e a lista longa em vez de recusar a resposta', () => {
    const saida = pub.saida.parse({
      ...pub.exemplos[0]!.saida,
      quemCompra: 'a '.repeat(400),
      combina: Array.from({ length: 8 }, (_, i) => ({
        id: `c${i + 1}`,
        porque: 'Procura terreno.',
      })),
    });
    expect(saida.quemCompra.length).toBeLessThanOrEqual(300);
    expect(saida.combina).toHaveLength(5);
  });

  it('finalidade ou pagamento fora da lista é recusado', () => {
    expect(() =>
      pub.saida.parse({ ...pub.exemplos[0]!.saida, finalidades: ['especular'] }),
    ).toThrow();
  });
});

describe('publico-do-anuncio@v1: a mensagem', () => {
  it('traz o anúncio, o mercado, a procura e a base com os ids', () => {
    const { mensagem } = prepararChamada(pub, base(), SEM_PESSOA);
    expect(mensagem).toContain('ANÚNCIO TE0007');
    expect(mensagem).toContain('situação: no ar');
    expect(mensagem).toContain('preço de venda R$ 334.500');
    expect(mensagem).toContain('área total 446 m²');
    expect(mensagem).toContain(
      'MERCADO (Pipa, Tibau do Sul): 30 parecidos · mediana R$ 784 por m²',
    );
    expect(mensagem).toContain('PROCURA deste anúncio: 0 conversas · 0 leads dos portais');
    expect(mensagem).toContain('BASE (clientes que falaram de outros imóveis): 2');
    expect(mensagem).toContain(
      '[c1] tipo: terreno; perguntou de: terreno anunciado em Pipa (placa)',
    );
  });

  it('rascunho, sem mercado e sem ninguém: diz isso', () => {
    const e = base();
    e.anuncio.situacao = 'rascunho';
    e.mercado = null;
    e.base = [];
    const { mensagem } = prepararChamada(pub, e, SEM_PESSOA);
    expect(mensagem).toContain('situação: rascunho (ainda não publicado)');
    expect(mensagem).toContain('MERCADO: sem parecidos coletados para este imóvel.');
    expect(mensagem).toContain('- (ninguém)');
  });

  it('a montagem não fabrica telefone com preço, área, contagens e ids', () => {
    const e = base();
    e.anuncio.precoVenda = 8499000;
    e.anuncio.areaTotal = 3000;
    e.procura = { conversas: 8, leads: 4, compra: 3, aluguel: 1, mcmv: 0 };
    e.base = Array.from({ length: 40 }, (_, i) => ({
      id: `c${i + 1}`,
      resumo: `tipo: terreno; até quanto: R$ ${400 + i} mil; bairros: Capim Macio`,
    }));
    expect(() => prepararChamada(pub, e, SEM_PESSOA)).not.toThrow();
  });

  it('telefone no resumo de um cliente não chega ao modelo', () => {
    const e = base();
    e.base = [{ id: 'c1', resumo: 'me liga no 84 99999-1234, quero terreno' }];
    const { mensagem } = prepararChamada(pub, e, SEM_PESSOA);
    expect(mensagem).not.toContain('99999');
    expect(mensagem).toContain('[c1] me liga no');
  });
});

describe('publico-do-anuncio@v1: a rede do texto', () => {
  it('número da entrada passa; número inventado e contato são segurados', () => {
    const conhecidos = numerosDoPublico(base());
    expect(
      motivoParaNaoMostrar('Pede R$ 334.500, perto dos R$ 350 mil dos 30 parecidos.', conhecidos),
    ).toBeNull();
    expect(
      motivoParaNaoMostrar('Vale R$ 500 mil em dois anos, segundo o mercado.', conhecidos),
    ).toBe('numero_fora_do_contexto');
    expect(
      motivoParaNaoMostrar('Procure no site www.exemplo.com.br da prefeitura.', conhecidos),
    ).toBe('link');
  });
});
