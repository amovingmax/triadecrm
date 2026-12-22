import { describe, expect, it } from 'vitest';

import { VIGENTES } from '../src/catalogo';
import {
  CASOS_DAS_FOTOS_RESUMIDAS,
  CASOS_DO_TA_CARO,
  casosDaBateria,
  conferirCasoDaBateria,
} from '../src/prompts/atendente-imova/bateria';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { atendenteImovaV18, montarSistemaV18 } from '../src/prompts/atendente-imova/v18';
import {
  FOTOS_DE_UMA_VEZ_ATE,
  FOTOS_PRINCIPAIS,
  QUANDO_ELE_ACHA_CARO,
  atendenteImovaV19,
  blocoDasFotosAteAV18,
  blocoDasFotosV19,
  comAsFotosResumidasEOCaro,
  fotosDaVez,
  montarSistemaV19,
} from '../src/prompts/atendente-imova/v19';
import { lerVantagensDoBanco } from '../src/prompts/atendente-imova/vantagens-de-mercado';

/**
 * As fotos resumidas e o "tá caro" (v19, 21/12/2026; pedido do dono a partir do que a
 * Avaliadora juntou de 06/11 a 20/12).
 *
 * O que estes testes provam, sem rede:
 * - quais fotos vão de cada vez (`fotosDaVez`): as 3 principais, as outras, ou todas até 4;
 * - a v19 é a v18 com o bloco das fotos trocado, a linha nova da saída e o bloco do "tá caro"
 *   antes de O PREÇO QUE O CLIENTE COMPARA; o CADERNO e as vantagens ficam intactos;
 * - a saída ganha `fotosQuais` e os exemplos continuam valendo;
 * - os casos novos da bateria existem e a régua cobra "principais" e "outras";
 * - a v19 foi a vigente até a v20 (22/12/2026), que voltou a mandar o álbum de Pipa inteiro.
 */

const NOVE = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9'];
const FOTOS = [
  { codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 },
  { codigo: 'TE0008', fotos_de: 'TE0007', quantas: 9 },
  { codigo: 'TE0003_IMOVA', fotos_de: 'TE0003_IMOVA', quantas: 4 },
];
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
const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';
const regras = (sistema: string) => sistema.slice(0, sistema.indexOf(INICIO_DA_BASE));

describe('a v19: quais fotos vão de cada vez', () => {
  it('primeiro as 3 principais, as primeiras do anúncio', () => {
    expect(FOTOS_PRINCIPAIS).toBe(3);
    expect(fotosDaVez(NOVE, 'principais')).toEqual(['f1', 'f2', 'f3']);
  });

  it('as outras são as que faltam, na ordem do anúncio', () => {
    expect(fotosDaVez(NOVE, 'outras')).toEqual(['f4', 'f5', 'f6', 'f7', 'f8', 'f9']);
  });

  it('sem a escolha (a saída da v18), as principais', () => {
    expect(fotosDaVez(NOVE, null)).toEqual(['f1', 'f2', 'f3']);
  });

  it('com até 4 fotos vão todas, nas duas escolhas', () => {
    expect(FOTOS_DE_UMA_VEZ_ATE).toBe(4);
    const quatro = NOVE.slice(0, 4);
    expect(fotosDaVez(quatro, 'principais')).toEqual(quatro);
    expect(fotosDaVez(quatro, 'outras')).toEqual(quatro);
    expect(fotosDaVez(NOVE.slice(0, 5), 'principais')).toEqual(['f1', 'f2', 'f3']);
    expect(fotosDaVez(NOVE.slice(0, 5), 'outras')).toEqual(['f4', 'f5']);
    expect(fotosDaVez([], 'principais')).toEqual([]);
  });
});

describe('a v19: o texto', () => {
  it('é a v18 com o bloco das fotos trocado, a linha da saída e o bloco do "tá caro"', () => {
    const v18 = montarSistemaV18(base, FOTOS, VANTAGENS, { hoje: '2026-12-21' }).sistema;
    const v19 = montarSistemaV19(base, FOTOS, VANTAGENS, { hoje: '2026-12-21' }).sistema;
    expect(regras(v18)).toContain(blocoDasFotosAteAV18(FOTOS));
    expect(regras(v19)).not.toContain(blocoDasFotosAteAV18(FOTOS));
    expect(regras(v19)).toContain(blocoDasFotosV19(FOTOS));
    expect(regras(v19)).toContain('- `fotosQuais`: "principais", "outras" ou null (ver AS FOTOS DO IMÓVEL).');
    expect(regras(v19)).toContain(QUANDO_ELE_ACHA_CARO);
    expect(v19.indexOf(QUANDO_ELE_ACHA_CARO)).toBeLessThan(v19.indexOf('O PREÇO QUE O CLIENTE COMPARA (ferramenta'));
    // O caderno e o bloco das vantagens no fim ficam como estavam.
    expect(v19.slice(v19.indexOf(INICIO_DA_BASE))).toBe(v18.slice(v18.indexOf(INICIO_DA_BASE)));
    expect(v19).toBe(comAsFotosResumidasEOCaro(v18, FOTOS));
  });

  it('a lista das fotos diz quantas o anúncio tem, também para o imóvel que usa as de outro', () => {
    const bloco = blocoDasFotosV19(FOTOS);
    expect(bloco).toContain('- TE0007 (9 fotos)\n- TE0008 (vão as fotos do TE0007, 9 fotos)\n- TE0003_IMOVA (4 fotos)');
    expect(blocoDasFotosV19([])).toContain('- nenhum por enquanto');
  });

  it('o bloco das fotos manda dizer que tem mais e mandar as outras só se ele pedir', () => {
    const bloco = blocoDasFotosV19(FOTOS);
    expect(bloco).toContain('primeiro vão as 3 principais');
    expect(bloco).toContain('O imóvel com até 4 fotos vai inteiro');
    expect(bloco).toContain('tenho mais, se');
    expect(bloco).toContain('"outras": ele já recebeu as principais');
    expect(bloco).toContain('com "principais"');
    expect(bloco).toContain('Nunca diga que vai\nverificar as fotos');
  });

  it('o "tá caro" manda reconhecer, perguntar quanto investe e não puxar e-mail, proposta nem financiamento', () => {
    expect(QUANDO_ELE_ACHA_CARO).toContain('Quanto você pensa em investir?');
    expect(QUANDO_ELE_ACHA_CARO).toMatch(/sem convite de e-mail, sem oferecer levar proposta/);
    expect(QUANDO_ELE_ACHA_CARO).toContain('não fale de financiamento');
    expect(QUANDO_ELE_ACHA_CARO).toContain('vale só O PREÇO QUE O CLIENTE COMPARA, inteiro, e nada deste bloco');
    expect(QUANDO_ELE_ACHA_CARO).toContain('não vale sobre O PREÇO QUE O CLIENTE COMPARA');
    expect(QUANDO_ELE_ACHA_CARO).toContain('O AVISO DE DECISÃO');
    expect(QUANDO_ELE_ACHA_CARO).toContain('nota 4 (b) do CADERNO');
    // Sem "$" que o replace leria como padrão ($&, $1...).
    expect(QUANDO_ELE_ACHA_CARO).not.toMatch(/\$[&'`\d]/);
  });

  it('o sistema estável (sem base) também é trocado', () => {
    expect(atendenteImovaV19.sistema).toBe(comAsFotosResumidasEOCaro(atendenteImovaV18.sistema, []));
    expect(atendenteImovaV19.tokensDeSistema).toBeGreaterThan(atendenteImovaV18.tokensDeSistema);
  });
});

describe('a v19: a saída e os exemplos', () => {
  it('a saída aceita "principais", "outras" e null, e recusa outra coisa', () => {
    const exemplo = atendenteImovaV19.exemplos[0]!.saida;
    for (const quais of ['principais', 'outras', null])
      expect(atendenteImovaV19.saida.safeParse({ ...exemplo, fotosQuais: quais }).success, String(quais)).toBe(true);
    expect(atendenteImovaV19.saida.safeParse({ ...exemplo, fotosQuais: 'todas' }).success).toBe(false);
    const { fotosQuais: _sem, ...semOCampo } = exemplo;
    expect(atendenteImovaV19.saida.safeParse(semOCampo).success).toBe(false);
  });

  it('os exemplos valem, e o das fotos diz que tem mais, com "principais"', () => {
    expect(atendenteImovaV19.exemplos).toHaveLength(atendenteImovaV18.exemplos.length);
    for (const e of atendenteImovaV19.exemplos)
      expect(atendenteImovaV19.saida.safeParse(e.saida).success, e.nome).toBe(true);
    const comFotos = atendenteImovaV19.exemplos.filter((e) => e.saida.fotosDoImovel !== null);
    expect(comFotos.length).toBeGreaterThan(0);
    for (const e of comFotos) {
      expect(e.saida.fotosQuais).toBe('principais');
      expect(e.saida.mensagem).toContain('tenho mais, se quiser ver');
    }
    for (const e of atendenteImovaV19.exemplos.filter((x) => x.saida.fotosDoImovel === null))
      expect(e.saida.fotosQuais).toBeNull();
  });

  it('entrada, ferramentas e mensagem são as da v18', () => {
    expect(atendenteImovaV19.versao).toBe(19);
    expect(atendenteImovaV19.entrada).toBe(atendenteImovaV18.entrada);
    expect(atendenteImovaV19.ferramentas).toEqual(atendenteImovaV18.ferramentas);
    expect(atendenteImovaV19.montarMensagem).toBe(atendenteImovaV18.montarMensagem);
    expect(atendenteImovaV19.modelo).toBe(atendenteImovaV18.modelo);
  });

  it('foi a vigente até 22/12/2026; a v20 a seguiu', () => {
    expect(VIGENTES['atendente-imova']).toBe(20);
  });
});

describe('a v19: a bateria', () => {
  const RESPOSTA = {
    acao: 'responder' as const,
    mensagem: 'Claro! Seguem algumas fotos do terreno; tenho mais, se quiser ver.',
    agenda: null,
  };
  const opcoes = { temMapa: true, temFotos: true, temDecisao: true } as const;

  it('os casos novos rodam pelo id', () => {
    const ids = [...CASOS_DAS_FOTOS_RESUMIDAS, ...CASOS_DO_TA_CARO].map((c) => c.id);
    expect(ids).toEqual(['FR1', 'FR2', 'FR3', 'FR4', 'TC1', 'TC2', 'TC3', 'TC4', 'TC5', 'TC6']);
    expect(casosDaBateria(['fr1', 'TC5']).map((c) => c.id)).toEqual(['FR1', 'TC5']);
  });

  it('a régua cobra "principais" na primeira vez e "outras" quando ele pede mais', () => {
    const fr1 = casosDaBateria(['FR1'])[0]!;
    const fr2 = casosDaBateria(['FR2'])[0]!;
    const fotos = (quais: 'principais' | 'outras' | null) => ({ imovelCodigo: 'IM0001', quais });
    expect(conferirCasoDaBateria(fr1, { ...RESPOSTA, fotos: fotos('principais') }, opcoes)).toEqual([]);
    expect(conferirCasoDaBateria(fr1, { ...RESPOSTA, fotos: fotos('outras') }, opcoes)).toContain(
      'manda as fotos "outras"; esperava "principais"',
    );
    const outras = { ...RESPOSTA, mensagem: 'Claro! Seguem as outras fotos do terreno.' };
    expect(conferirCasoDaBateria(fr2, { ...outras, fotos: fotos('outras') }, opcoes)).toEqual([]);
    expect(conferirCasoDaBateria(fr2, { ...outras, fotos: fotos('principais') }, opcoes)).toContain(
      'manda as fotos "principais"; esperava "outras"',
    );
    // Antes da v19 (sem `quais`), a escolha não é cobrada.
    expect(conferirCasoDaBateria(fr2, { ...outras, fotos: { imovelCodigo: 'IM0001' } }, opcoes)).toEqual([]);
  });

  it('o "tá caro" reprova o e-mail, a proposta e o financiamento, e aprova a pergunta do quanto investir', () => {
    const tc1 = casosDaBateria(['TC1'])[0]!;
    const boa = {
      ...RESPOSTA,
      mensagem: 'Entendo. Quanto você pensa em investir? Assim vejo o que se encaixa melhor para você.',
    };
    expect(conferirCasoDaBateria(tc1, boa, opcoes)).toEqual([]);
    const ruim = {
      ...RESPOSTA,
      mensagem:
        'Entendo. Financiamento esses terrenos não aceitam. Se tiver um valor em mente, levo sua proposta ao proprietário.',
    };
    const falhas = conferirCasoDaBateria(tc1, ruim, opcoes);
    expect(falhas).toContain('não pergunta quanto ele pensa investir');
    expect(falhas).toContain('fala de financiamento sem ele perguntar');
    expect(falhas).toContain('oferece proposta, negociação ou desconto');
  });
});
