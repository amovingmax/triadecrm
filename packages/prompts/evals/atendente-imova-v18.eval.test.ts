import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { MAX_VOLTAS_DO_ATENDENTE_V11 } from '../src/prompts/atendente-imova/v11';
import { atendenteImovaV17, montarSistemaV17 } from '../src/prompts/atendente-imova/v17';
import {
  COMPARACAO_ATE_A_V17,
  COMPARACAO_NA_V18,
  MAX_VOLTAS_DO_ATENDENTE_V18,
  PRECO_QUE_O_CLIENTE_COMPARA,
  atendenteImovaV18,
  comOPrecoConferido,
  montarSistemaV18,
} from '../src/prompts/atendente-imova/v18';
import {
  FERRAMENTA_CONFERIR_PRECO_DO_MERCADO,
  type ParecidosDoImovel,
  conferirPrecoDito,
} from '../src/prompts/atendente-imova/preco-do-mercado';
import { lerVantagensDoBanco } from '../src/prompts/atendente-imova/vantagens-de-mercado';

/**
 * O preço que o cliente compara (v18, 18/12/2026; pedido do dono).
 *
 * O que estes testes provam, sem rede:
 * - a conta do veredito (não confere, confere, o deste já pede menos, sem dados), com os
 *   31 m² pedidos dos terrenos parecidos de Pipa que o Cientista guardou em 17/12/2026;
 * - a v18 é a v17 com o bloco novo antes de O AVISO DE DECISÃO e, quando as vantagens vão,
 *   o ponto da comparação trocado; o CADERNO fica intacto;
 * - a ferramenta nova entra depois das da v17, e o laço ganha uma volta;
 * - a v18 foi a vigente de 18 a 21/12/2026 (a v19 a seguiu).
 */

/** Os m² pedidos dos 31 parecidos do TE0007 (mercado_argumentos P1.m2, coleta de 17/12/2026). */
const PIPA_M2 = [
  69.32, 250, 300, 304.76, 309.02, 316.67, 317.23, 349.26, 350, 350, 350.04, 362.69, 374.15, 395.37,
  400, 415.02, 433.39, 466.67, 470.16, 500, 533.33, 534.76, 540.77, 600, 640, 665.68, 683.99,
  745.03, 750, 785.7, 925,
];

const PIPA: ParecidosDoImovel = {
  imovelCodigo: 'TE0007',
  onde: 'Pipa',
  dadosDe: '2026-12-17',
  nossoM2: 250,
  m2s: PIPA_M2,
};

describe('a conferência do preço que o cliente diz', () => {
  it('"uns R$ 150 o metro" em Pipa não confere: só 1 dos 31 parecidos pede isso ou menos', () => {
    const r = conferirPrecoDito(PIPA, 150);
    expect(r.veredito).toBe('nao_confere');
    expect(r.parecidos).toBe(31);
    expect(r.ateODito).toBe(1);
    expect(r.texto).toContain('1 de 31');
    expect(r.texto).toContain('R$ 250 pelo m²');
    expect(r.texto).toContain('NÃO CONFERE');
    expect(r.texto).toContain('dados de 17/12/2026');
  });

  it('"uns R$ 940 o metro" (o exemplo do dono): o deste já pede menos', () => {
    const r = conferirPrecoDito(PIPA, 940);
    expect(r.veredito).toBe('o_deste_ja_pede_menos');
    expect(r.texto).toContain('O DESTE JÁ PEDE MENOS');
  });

  it('"R$ 350 o metro" confere: há parecidos nessa faixa', () => {
    const r = conferirPrecoDito({ ...PIPA, nossoM2: 400 }, 350);
    expect(r.veredito).toBe('confere');
    expect(r.ateODito).toBeGreaterThan(5);
  });

  it('a folga de 5% vale para o arredondamento do cliente', () => {
    // 300 * 1,05 = 315: 300, 304,76 e 309,02 entram; 316,67 não.
    expect(conferirPrecoDito({ ...PIPA, nossoM2: 400 }, 300).ateODito).toBe(5);
  });

  it('sem parecidos suficientes, ou valor inválido, é sem dados', () => {
    expect(conferirPrecoDito({ ...PIPA, m2s: PIPA_M2.slice(0, 7) }, 150).veredito).toBe('sem_dados');
    expect(conferirPrecoDito(PIPA, 0).veredito).toBe('sem_dados');
    expect(conferirPrecoDito(PIPA, Number.NaN).veredito).toBe('sem_dados');
  });

  it('sem o m² deste imóvel, não diz quanto ele pede e nunca dá "o deste já pede menos"', () => {
    const r = conferirPrecoDito({ ...PIPA, nossoM2: null }, 940);
    expect(r.veredito).toBe('confere');
    expect(r.texto).not.toContain('Este imóvel pede');
  });

  it('a mediana é a dos parecidos e o texto lembra que é preço pedido', () => {
    const r = conferirPrecoDito(PIPA, 150);
    expect(r.mediana).toBe(415.02);
    expect(r.texto).toContain('mais de R$ 415 pelo m²');
    expect(r.texto).toContain('preços pedidos, não de venda');
  });
});

const FOTOS = [{ codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 }];
const base: BaseDoAtendenteV2 = {
  caderno: [{ id: 1, texto: 'Nota de teste.', origem: 'tela' }],
  imoveis: [
    { codigo: 'TE0007', tipo: 'Terreno', negocio: 'venda', preco_venda: 334500, area_total: 1338 },
  ],
};
const VANTAGENS = lerVantagensDoBanco({
  TE0007: {
    diferenciais: [
      {
        id: 'P1.m2',
        texto: 'Dos 31 terrenos de tamanho parecido à venda que acompanhamos em dezembro, 30 pedem mais pelo m².',
        fonte: 'pelos anúncios da região que acompanhamos',
        valido_ate: '2026-12-24',
        momentos: [],
        objecoes: ['caro', 'mais_barato'],
      },
    ],
    nao_use: [],
    dados_de: '2026-12-17',
  },
});
const regras = (sistema: string) => sistema.slice(0, sistema.indexOf('\n\nCADERNO DA IMOVA ('));

describe('a v18: o preço que o cliente compara', () => {
  it('com as vantagens, é a v17 com o bloco novo e o ponto da comparação trocado', () => {
    const v17 = montarSistemaV17(base, FOTOS, VANTAGENS, { hoje: '2026-12-18' }).sistema;
    const v18 = montarSistemaV18(base, FOTOS, VANTAGENS, { hoje: '2026-12-18' }).sistema;
    expect(regras(v17)).toContain(COMPARACAO_ATE_A_V17);
    expect(regras(v18)).not.toContain(COMPARACAO_ATE_A_V17);
    expect(regras(v18)).toContain(COMPARACAO_NA_V18);
    expect(regras(v18)).toContain(PRECO_QUE_O_CLIENTE_COMPARA);
    expect(v18.indexOf(PRECO_QUE_O_CLIENTE_COMPARA)).toBeLessThan(v18.indexOf('O AVISO DE DECISÃO (acao'));
    // O caderno e o bloco das vantagens no fim ficam como estavam.
    expect(v18.slice(v18.indexOf('\n\nCADERNO DA IMOVA ('))).toBe(
      v17.slice(v17.indexOf('\n\nCADERNO DA IMOVA (')),
    );
    expect(v18).toBe(comOPrecoConferido(v17));
  });

  it('sem as vantagens, entra só o bloco novo', () => {
    const v17 = montarSistemaV17(base, FOTOS).sistema;
    const v18 = montarSistemaV18(base, FOTOS).sistema;
    expect(v18.replace(PRECO_QUE_O_CLIENTE_COMPARA, '')).toBe(v17);
  });

  it('o bloco manda conferir, não contestar, e não pedir decisão quando não confere', () => {
    expect(PRECO_QUE_O_CLIENTE_COMPARA).toContain('conferir_preco_do_mercado');
    expect(PRECO_QUE_O_CLIENTE_COMPARA).toMatch(/nunca diga que ele está errado/i);
    expect(PRECO_QUE_O_CLIENTE_COMPARA).toContain('NÃO pede decisão');
    expect(PRECO_QUE_O_CLIENTE_COMPARA).toContain('Proposta com valor');
    expect(PRECO_QUE_O_CLIENTE_COMPARA).toContain('abaixo do mercado');
  });

  it('a ferramenta nova vem depois das da v17, e o laço ganha uma volta', () => {
    const nomes = (atendenteImovaV18.ferramentas ?? []).map((f) => f.nome);
    expect(nomes).toEqual([
      ...(atendenteImovaV17.ferramentas ?? []).map((f) => f.nome),
      FERRAMENTA_CONFERIR_PRECO_DO_MERCADO.nome,
    ]);
    expect(MAX_VOLTAS_DO_ATENDENTE_V18).toBe(MAX_VOLTAS_DO_ATENDENTE_V11 + 1);
  });

  it('a saída e os exemplos são os da v17', () => {
    expect(atendenteImovaV18.versao).toBe(18);
    expect(atendenteImovaV18.saida).toBe(atendenteImovaV17.saida);
    expect(atendenteImovaV18.exemplos).toBe(atendenteImovaV17.exemplos);
    for (const e of atendenteImovaV18.exemplos)
      expect(atendenteImovaV18.saida.safeParse(e.saida).success, e.nome).toBe(true);
  });

  it('foi a vigente até 21/12/2026; a v19 a seguiu', () => {
    expect(VIGENTES['atendente-imova']).toBe(19);
    expect(promptVigente('atendente-imova')).not.toBe(atendenteImovaV18);
  });
});
