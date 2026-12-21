import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { atendenteImovaV15, montarSistemaV15 } from '../src/prompts/atendente-imova/v15';
import {
  AUDIO_ATE_A_V15,
  AUDIO_NA_V16,
  atendenteImovaV16,
  comOAudio,
  montarSistemaV16,
} from '../src/prompts/atendente-imova/v16';

/**
 * O áudio do cliente lido como conversa (v16, 17/12/2026).
 *
 * Com o transcritor próprio, a IA passa a receber "[áudio] …", "[inaudível]" e "[áudio
 * encaminhado] …". O que estes testes provam, sem rede:
 * - a v16 é a v15 com uma troca só (o bloco do áudio), com e sem a base, e só nas regras;
 * - a regra nova cobre os quatro rótulos que o banco escreve (20261217230000);
 * - saída, exemplos e ferramentas são os da v15;
 * - a v16 é a vigente.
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

describe('a v16: o áudio do cliente lido como conversa', () => {
  it('é a v15 com o bloco do áudio trocado, e nada mais', () => {
    const v15 = montarSistemaV15(base, PIPA).sistema;
    const v16 = montarSistemaV16(base, PIPA).sistema;
    expect(v15).toContain(AUDIO_ATE_A_V15);
    expect(v16).not.toContain(AUDIO_ATE_A_V15);
    expect(v16).toBe(v15.replace(AUDIO_ATE_A_V15, AUDIO_NA_V16));
    expect(atendenteImovaV16.sistema).toBe(atendenteImovaV15.sistema.replace(AUDIO_ATE_A_V15, AUDIO_NA_V16));
  });

  it('uma nota do caderno com o mesmo trecho não derruba a montagem', () => {
    const comNota: BaseDoAtendenteV2 = {
      ...base,
      caderno: [{ id: 2, texto: AUDIO_ATE_A_V15, origem: 'tela' }],
    };
    expect(() => montarSistemaV16(comNota, PIPA)).not.toThrow();
    const sistema = montarSistemaV16(comNota, PIPA).sistema;
    expect(sistema).toBe(comOAudio(montarSistemaV15(comNota, PIPA).sistema));
    expect(sistema).toContain(AUDIO_NA_V16);
    // A nota fica como está, no caderno.
    expect(sistema.slice(sistema.indexOf('CADERNO DA IMOVA ('))).toContain('daqui não dá para ouvir áudio');
  });

  it('cobre os rótulos que o banco escreve, sem falar em transcrição para o cliente', () => {
    for (const rotulo of [
      '"[áudio] …"',
      '"[inaudível]"',
      '"[áudio encaminhado] …"',
      '"[áudio sem transcrição: não dá para ouvir]"',
    ])
      expect(AUDIO_NA_V16).toContain(rotulo);
    expect(AUDIO_NA_V16).toContain('sem comentar o áudio, a transcrição ou o texto');
    expect(AUDIO_NA_V16).toContain('Nunca\n  adivinhe o que faltou');
    expect(AUDIO_NA_V16).toContain('não ele\n  falando');
    expect(AUDIO_NA_V16).not.toContain('daqui não dá para ouvir áudio');
  });

  it('a saída, os exemplos e as ferramentas são os da v15', () => {
    for (const e of atendenteImovaV16.exemplos)
      expect(atendenteImovaV16.saida.safeParse(e.saida).success, e.nome).toBe(true);
    expect(atendenteImovaV16.versao).toBe(16);
    expect(atendenteImovaV16.id).toBe(atendenteImovaV15.id);
    expect(atendenteImovaV16.saida).toBe(atendenteImovaV15.saida);
    expect(atendenteImovaV16.exemplos).toBe(atendenteImovaV15.exemplos);
    expect(atendenteImovaV16.ferramentas).toEqual(atendenteImovaV15.ferramentas);
  });

  it('foi a vigente até 17/12/2026; a v17 a seguiu', () => {
    expect(VIGENTES['atendente-imova']).toBe(19);
    expect(promptVigente('atendente-imova')).not.toBe(atendenteImovaV16);
  });
});
