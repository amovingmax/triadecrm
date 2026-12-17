import { describe, expect, it } from 'vitest';

import { VIGENTES } from '../src/catalogo';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { atendenteImovaV14, montarSistemaV14 } from '../src/prompts/atendente-imova/v14';
import {
  BLOCOS_NOVOS_DA_V15,
  PAGAMENTO_NA_V14,
  PAGAMENTO_NA_V15,
  TROCAS_DA_V15,
  atendenteImovaV15,
  comMaisIndependencia,
  montarSistemaV15,
} from '../src/prompts/atendente-imova/v15';

/**
 * Mais independência e o lead mais quente (v15, 17/12/2026).
 *
 * O dono pediu a IA "mais autônoma, cada vez deixando os leads mais quentes", com menos
 * avisos à equipe. Em 10 a 17/12 ela pediu 19 decisões; quase todas eram fatos que a ficha
 * do anúncio agora responde (financiamento, certidão, frente, metragem). O que estes testes
 * provam, sem rede:
 * - a v15 é a v14 com as cinco trocas, e nada mais, com e sem a base;
 * - os Detalhes do anúncio valem como fato escrito, e pagamento escrito não vira decisão;
 * - proposta e desconto continuam decisão (escolha do dono);
 * - o próximo passo e o imóvel parecido estão nas regras, com os limites;
 * - uma nota do caderno com o mesmo trecho não derruba a montagem;
 * - a v15 foi a vigente até 17/12/2026 (seguiu para a v16, o áudio do cliente).
 */

const PIPA = [{ codigo: 'TE0007', fotos_de: 'TE0007', quantas: 9 }];

const base: BaseDoAtendenteV2 = {
  caderno: [{ id: 1, texto: 'Nota de teste.', origem: 'tela' }],
  imoveis: [
    {
      codigo: 'TE0007',
      tipo: 'terreno',
      negocio: 'venda',
      preco_venda: 334500,
      area_total: 1338,
      ficha: { pagamento: ['À vista', 'Financiamento'], documentacao: 'Escritura registrada' },
    },
  ],
};

describe('a v15: mais independência e o lead mais quente', () => {
  it('é a v14 com as cinco trocas nas regras, e nada mais', () => {
    const v14 = montarSistemaV14(base, PIPA).sistema;
    const v15 = montarSistemaV15(base, PIPA).sistema;
    const esperado = TROCAS_DA_V15.reduce((t, [de, para]) => t.replace(de, para), v14);
    expect(v15).toBe(esperado);
    for (const [de, para] of TROCAS_DA_V15) {
      expect(v14.split(de).length - 1, de).toBe(1);
      expect(v15).toContain(para);
    }
    expect(atendenteImovaV15.sistema).toBe(comMaisIndependencia(atendenteImovaV14.sistema));
  });

  it('a base continua no fim, com os Detalhes do anúncio do imóvel', () => {
    const v15 = montarSistemaV15(base, PIPA).sistema;
    expect(v15).toContain('Detalhes do anúncio: Formas de pagamento aceitas: À vista, Financiamento');
    expect(v15.indexOf('OS DETALHES DO ANÚNCIO:')).toBeLessThan(v15.indexOf('CADERNO DA IMOVA ('));
  });

  it('pagamento escrito não vira decisão; proposta e desconto continuam decisão', () => {
    expect(PAGAMENTO_NA_V14).not.toContain('não está escrita');
    expect(PAGAMENTO_NA_V15).toContain('que não está escrita nos Detalhes do anúncio nem no CADERNO');
    expect(PAGAMENTO_NA_V15).toContain('Escrita, responda com ela.');
    const v15 = atendenteImovaV15.sistema;
    expect(v15).toContain('O cliente faz uma proposta de valor');
    expect(v15).toContain('ou pede desconto.');
    expect(v15).toContain('4. Nunca prometa desconto, aceite de proposta, aprovação de crédito');
  });

  it('os Detalhes valem como fato escrito, com os limites', () => {
    expect(BLOCOS_NOVOS_DA_V15).toContain('Vale como fato escrito');
    expect(BLOCOS_NOVOS_DA_V15).toContain('sem pedir decisão');
    expect(BLOCOS_NOVOS_DA_V15).toContain('Não diz taxa, prazo, entrada, número de\n  parcelas nem aprovação de crédito');
    expect(BLOCOS_NOVOS_DA_V15).toContain('"passe a conversa para a equipe"');
    expect(BLOCOS_NOVOS_DA_V15).toContain('não conte\n  ao cliente com quem fica a chave');
  });

  it('o próximo passo: um só, nunca o que ficou sem resposta, e não na despedida nem na decisão', () => {
    expect(BLOCOS_NOVOS_DA_V15).toContain('termine com UM passo à frente');
    expect(BLOCOS_NOVOS_DA_V15).toContain('convide para conhecer o imóvel');
    expect(BLOCOS_NOVOS_DA_V15).toContain('nunca a mesma que ele deixou sem resposta');
    expect(BLOCOS_NOVOS_DA_V15).toContain('ele se despediu, disse que vai pensar');
    expect(BLOCOS_NOVOS_DA_V15).toContain('a mensagem é a de O AVISO\nDE DECISÃO');
    // A regra antiga continua: pergunta sem resposta não volta.
    expect(atendenteImovaV15.sistema).toContain('Uma pergunta sua que o cliente deixou sem resposta não volta');
  });

  it('o imóvel parecido: um, da lista, disponível, sem inventar', () => {
    expect(BLOCOS_NOVOS_DA_V15).toContain('ofereça UM outro de IMÓVEIS');
    expect(BLOCOS_NOVOS_DA_V15).toContain('nunca invente imóvel, valor ou\ndetalhe');
    expect(BLOCOS_NOVOS_DA_V15).toContain('Não ofereça de novo\no que ele já recusou');
  });

  it('uma nota do caderno com o mesmo trecho não derruba a montagem', () => {
    const comNota: BaseDoAtendenteV2 = {
      ...base,
      caderno: [{ id: 2, texto: 'JEITO DE FALAR: curto e simpático.', origem: 'tela' }],
    };
    expect(() => montarSistemaV15(comNota, PIPA)).not.toThrow();
    expect(montarSistemaV15(comNota, PIPA).sistema).toContain('[2] JEITO DE FALAR: curto e simpático.');
  });

  it('a saída, os exemplos e a versão', () => {
    for (const e of atendenteImovaV15.exemplos)
      expect(atendenteImovaV15.saida.safeParse(e.saida).success, e.nome).toBe(true);
    expect(atendenteImovaV15.versao).toBe(15);
    expect(atendenteImovaV15.id).toBe(atendenteImovaV14.id);
    expect(atendenteImovaV15.ferramentas).toEqual(atendenteImovaV14.ferramentas);
    expect(atendenteImovaV15.saida).toBe(atendenteImovaV14.saida);
  });

  it('foi a vigente até 17/12/2026; a v16 a seguiu', () => {
    expect(VIGENTES['atendente-imova']).toBe(16);
  });
});
