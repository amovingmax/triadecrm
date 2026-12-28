import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import {
  CASOS_DO_ALBUM_DE_PIPA,
  casosDaBateria,
  conferirCasoDaBateria,
} from '../src/prompts/atendente-imova/bateria';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import {
  atendenteImovaV19,
  blocoDasFotosV19,
  montarSistemaV19,
} from '../src/prompts/atendente-imova/v19';
import {
  ANUNCIOS_COM_O_ALBUM_INTEIRO,
  atendenteImovaV20,
  blocoDasFotosV20,
  comOAlbumInteiro,
  fotosQueVao,
  mandaOAlbumInteiro,
  montarSistemaV20,
} from '../src/prompts/atendente-imova/v20';

/**
 * O álbum de Pipa inteiro (v20, 22/12/2026; pedido do dono: "Quero que volte a mandar as fotos
 * do terreno da pipa igual antes").
 *
 * O que estes testes provam, sem rede:
 * - `fotosQueVao`: Pipa vai inteira, diga a IA "principais" ou nada; os outros seguem a v19;
 * - a v20 é a v19 com o bloco das fotos trocado: a marca só nas linhas de Pipa, e o caderno, o
 *   "tá caro" e as outras regras intactos;
 * - o exemplo de Pipa não diz mais "algumas" nem "tenho mais";
 * - a régua reprova a resposta real de 21/12 às 18h36;
 * - a v20 é a vigente.
 */

const NOVE = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9'];
// A lista da produção em 22/12/2026 (`ia_atendente_fotos_que_manda`).
const FOTOS = [
  { codigo: 'IM0001', fotos_de: 'IM0001', quantas: 10 },
  { codigo: 'TE0003_IMOVA', fotos_de: 'TE0003_IMOVA', quantas: 4 },
  { codigo: 'TE0005_IMOVA', fotos_de: 'TE0007', quantas: 9 },
  { codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 },
  { codigo: 'TE0008', fotos_de: 'TE0007', quantas: 9 },
];
const base: BaseDoAtendenteV2 = {
  // A nota imita uma linha da lista: a marca não pode cair no caderno.
  caderno: [{ id: 1, texto: 'Nota de teste.\n- TE0007 (9 fotos)', origem: 'tela' }],
  imoveis: [{ codigo: 'TE0007', tipo: 'Terreno', negocio: 'venda', preco_venda: 268000, area_total: 1072 }],
};

describe('a v20: quais fotos vão', () => {
  it('Pipa vai inteira, na ordem do anúncio, com "principais" ou sem a escolha', () => {
    expect(ANUNCIOS_COM_O_ALBUM_INTEIRO).toEqual(['TE0007']);
    expect(fotosQueVao(NOVE, 'principais', 'TE0007')).toEqual(NOVE);
    expect(fotosQueVao(NOVE, null, 'te0007')).toEqual(NOVE);
  });

  it('quem recebeu 3 de Pipa pela v19 e pede mais recebe só as que faltam', () => {
    expect(fotosQueVao(NOVE, 'outras', 'TE0007')).toEqual(NOVE.slice(3));
  });

  it('os outros imóveis seguem a v19: 3 primeiro, o resto depois, e até 4 vai tudo', () => {
    expect(mandaOAlbumInteiro('IM0001')).toBe(false);
    expect(fotosQueVao(NOVE, 'principais', 'IM0001')).toEqual(NOVE.slice(0, 3));
    expect(fotosQueVao(NOVE, null, 'IM0001')).toEqual(NOVE.slice(0, 3));
    expect(fotosQueVao(NOVE, 'outras', 'IM0001')).toEqual(NOVE.slice(3));
    expect(fotosQueVao(NOVE.slice(0, 4), 'principais', 'TE0003_IMOVA')).toEqual(NOVE.slice(0, 4));
  });
});

describe('a v20: o texto', () => {
  it('marca os três códigos de Pipa na lista, e só eles', () => {
    const bloco = blocoDasFotosV20(FOTOS);
    expect(bloco).toContain(
      [
        '- IM0001 (10 fotos)',
        '- TE0003_IMOVA (4 fotos)',
        '- TE0005_IMOVA (vão as fotos do TE0007, 9 fotos, vão todas de uma vez, não sobra nenhuma)',
        '- TE0007 (9 fotos, vão todas de uma vez, não sobra nenhuma)',
        '- TE0008 (vão as fotos do TE0007, 9 fotos, vão todas de uma vez, não sobra nenhuma)',
      ].join('\n'),
    );
    expect(bloco).not.toContain('nunca todas de uma vez');
    // O exemplo de "tenho mais" era o do terreno: a IA o copiava em Pipa (bateria de 22/12).
    expect(bloco).toContain('"Seguem as fotos do terreno.", sem "algumas" nem "tenho mais"');
    expect(bloco).toContain('"Seguem algumas\n  fotos da casa; tenho mais, se quiser ver."');
    expect(bloco).not.toContain('algumas fotos do terreno');
    expect(bloco).toContain('primeiro vão as 3 principais');
  });

  it('fora do bloco das fotos, é a v19 letra por letra, e o caderno não ganha a marca', () => {
    const v19 = montarSistemaV19(base, FOTOS).sistema;
    const v20 = montarSistemaV20(base, FOTOS).sistema;
    expect(v20).toBe(comOAlbumInteiro(v19, FOTOS));
    expect(v20.replace(blocoDasFotosV20(FOTOS), blocoDasFotosV19(FOTOS))).toBe(v19);
    expect(v20).toContain('[1] Nota de teste. - TE0007 (9 fotos)\n');
  });

  it('com a lista vazia (o prompt do catálogo) também monta', () => {
    expect(atendenteImovaV20.sistema).toBe(comOAlbumInteiro(atendenteImovaV19.sistema, []));
    expect(atendenteImovaV20.sistema).toContain('- nenhum por enquanto');
  });
});

describe('a v20: a versão', () => {
  it('o exemplo de Pipa volta a "Seguem as fotos do terreno."; o resto é da v19', () => {
    const comFotos = atendenteImovaV20.exemplos.filter((e) => e.saida.fotosDoImovel === 'TE0007');
    expect(comFotos).toHaveLength(1);
    expect(comFotos[0]!.saida.mensagem).toContain('Seguem as fotos do terreno.');
    expect(comFotos[0]!.saida.mensagem).not.toMatch(/algumas|tenho mais/);
    for (const e of atendenteImovaV20.exemplos) expect(atendenteImovaV20.saida.safeParse(e.saida).success).toBe(true);
    expect(atendenteImovaV20.saida).toBe(atendenteImovaV19.saida);
    expect(atendenteImovaV20.ferramentas).toEqual(atendenteImovaV19.ferramentas);
    expect(atendenteImovaV20.montarMensagem).toBe(atendenteImovaV19.montarMensagem);
    expect(atendenteImovaV20.modelo).toBe(atendenteImovaV19.modelo);
  });

  it('foi a vigente até a v21 (28/12/2026)', () => {
    expect(atendenteImovaV20.versao).toBe(20);
    expect(VIGENTES['atendente-imova']).toBe(21);
    expect(promptVigente('atendente-imova')).not.toBe(atendenteImovaV20);
  });
});

describe('a v20: a bateria', () => {
  const opcoes = { temMapa: true, temFotos: true, temDecisao: true } as const;
  const responder = (mensagem: string, quais: 'principais' | 'outras' = 'principais') => ({
    acao: 'responder' as const,
    mensagem,
    agenda: null,
    fotos: { imovelCodigo: 'TE0007', quais },
  });

  it('os casos de Pipa rodam pelo id', () => {
    expect(CASOS_DO_ALBUM_DE_PIPA.map((c) => c.id)).toEqual(['PF1', 'PF2', 'PF3', 'PF4']);
    expect(casosDaBateria(['pf1', 'FR1']).map((c) => c.id).sort()).toEqual(['FR1', 'PF1']);
  });

  it('PF1 reprova a resposta real de 21/12 às 18h36 e aprova a de antes da v19', () => {
    const pf1 = casosDaBateria(['PF1'])[0]!;
    const real =
      'Seguem as fotos do terreno; uma delas, a terceira, é a planta com os 6 lotes. Tenho mais, se quiser ver.';
    expect(conferirCasoDaBateria(pf1, responder(real), opcoes)).toEqual([
      'diz que são só algumas fotos ou que tem mais',
    ]);
    const boa = 'Seguem as fotos do terreno; a terceira é a planta com os 6 lotes.';
    expect(conferirCasoDaBateria(pf1, responder(boa), opcoes)).toEqual([]);
  });

  it('PF3 cobra "outras" para quem recebeu só 3', () => {
    const pf3 = casosDaBateria(['PF3'])[0]!;
    expect(conferirCasoDaBateria(pf3, responder('Claro! Seguem as outras fotos.', 'outras'), opcoes)).toEqual([]);
    expect(conferirCasoDaBateria(pf3, responder('Claro! Seguem as fotos.'), opcoes)).toContain(
      'manda as fotos "principais"; esperava "outras"',
    );
  });
});
