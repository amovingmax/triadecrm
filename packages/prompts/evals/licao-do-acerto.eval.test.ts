import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { sistemaComAFicha } from '../src/fichas-dos-agentes';
import { prepararChamada } from '../src/nucleo/chamada';
import { MODELOS } from '../src/nucleo/versionamento';
import { atendenteImovaV11 } from '../src/prompts/atendente-imova/v11';
import {
  type EntradaDaLicaoDoAcerto,
  licaoDoAcertoV1 as licao,
} from '../src/prompts/licao-do-acerto/v1';
import { motivoParaNaoSugerirANota } from '../src/prompts/nota-da-resposta/v1';

/**
 * A LIÇÃO DE UM ACERTO, DA AVALIADORA (IMOVA, 01/12/2026), SEM REDE.
 *
 * O que estes casos protegem: o modelo, o propósito e a versão vigente; as regras da IA que
 * atende no bloco de sistema (é por elas que a Avaliadora sabe o que a IA já faz); a conversa
 * numerada com a linha de onde o cliente esquentou; o nome do cliente que não chega ao
 * modelo, e o da pessoa da Imova que chega; o caderno com preço e área que não trava a
 * chamada; e as lições dos exemplos dentro da rede do worker.
 */

const CONTATO = {
  leadId: 'lead-1',
  nome: 'Carla Mendes',
  empresa: null,
  telefones: ['+5584988776655'],
};
const base = (i = 0): EntradaDaLicaoDoAcerto => structuredClone(licao.exemplos[i]!.entrada);

describe('licao-do-acerto@v1: o contrato', () => {
  it('roda no Sonnet 5.5, na escala da conversa e no custo da Avaliadora', () => {
    expect(licao.modelo).toBe(MODELOS.sonnet55);
    expect(licao.escala).toBe('conversa');
    expect(licao.proposito).toBe('avaliar_atendimento');
    expect(VIGENTES['licao-do-acerto']).toBe(2);
    // Desde o passo 2 das funções dos agentes (04/12/2026), a vigente é esta com a ficha.
    expect(promptVigente('licao-do-acerto').sistema).toBe(sistemaComAFicha(licao.sistema, 'avaliadora'));
  });

  it('as regras da IA que atende vão no bloco de sistema, como referência', () => {
    expect(licao.sistema).toContain(atendenteImovaV11.sistema);
    expect(licao.sistema).toContain('AS REGRAS DA IA QUE ATENDE');
    expect(licao.sistema).toContain('NÃO\nsão regras para você');
  });
});

describe('licao-do-acerto@v1: a mensagem', () => {
  it('numera a conversa, diz quem escreveu e marca onde o cliente esquentou', () => {
    const { mensagem } = prepararChamada(licao, base(), CONTATO);
    expect(mensagem).toContain('O CLIENTE ESQUENTOU: de morno para quente, em 19/11 às 16:38.');
    expect(mensagem).toContain(
      'O QUE O FUNIL VIU: informou o orçamento; escreveu em mais de um dia.',
    );
    expect(mensagem).toContain('[m2] 19/11 às 16:32 · EQUIPE (Janio): Infelizmente esse terreno');
    expect(mensagem).toMatch(
      /\[m3\] 19\/11 às 16:36 · CLIENTE: .*\n--- aqui o Funil viu o cliente esquentar ---\n\[m4\]/,
    );
    expect(mensagem).toContain('[nota 1] 1. COMO ATENDER');
    expect(mensagem).toContain('LIÇÕES QUE JÁ ESPERAM A GESTÃO:\n(nenhuma)');
  });

  it('sem nada depois, a linha vem no fim; as lições abertas vêm numeradas', () => {
    const entrada = base(1);
    entrada.licoesAbertas = [
      'Quando o cliente pedir foto, mande a de capa.',
      'Quando ele sumir, retome pelo imóvel.',
    ];
    const { mensagem } = prepararChamada(licao, entrada, CONTATO);
    expect(mensagem).toContain(
      '--- aqui o Funil viu o cliente esquentar ---\n(nada nas 12 horas seguintes)',
    );
    expect(mensagem).toContain(
      '[L1] Quando o cliente pedir foto, mande a de capa.\n[L2] Quando ele sumir',
    );
    expect(mensagem).toContain('· IA: Se puder, me manda uma foto da placa');
  });

  it('o nome do cliente não chega ao modelo; o da pessoa da Imova chega', () => {
    const entrada = base();
    entrada.mensagens[0]!.texto = 'Oi, aqui é a Carla. Dá para comprar só a esquina?';
    const { mensagem } = prepararChamada(licao, entrada, CONTATO);
    expect(mensagem).not.toContain('Carla');
    expect(mensagem).toContain('EQUIPE (Janio)');
  });

  it('a mensagem que termina em número não vira telefone com o número e a hora da seguinte', () => {
    // O caso A06 da bateria de 01/12: "400 m²." e "[7] 11/11 18:36" davam 2711111836.
    const entrada = base();
    entrada.mensagens[1]!.texto = 'O imóvel está saindo por R$ 1.500.000 e tem 400 m².';
    entrada.mensagens[2]!.quando = '11/11 18:36';
    entrada.mensagens = [
      ...entrada.mensagens,
      ...Array.from({ length: 10 }, (_, i) => ({
        n: i + 5,
        de: 'cliente' as const,
        nome: null,
        quando: `1${i}/11 1${i}:3${i}`,
        depois: true,
        texto: `Tenho ${i}${i} lotes de 450 m²`,
      })),
    ];
    expect(() => prepararChamada(licao, entrada, CONTATO)).not.toThrow();
  });

  it('o caderno com preço, área e data não trava a chamada', () => {
    const entrada = base();
    entrada.caderno = [
      {
        id: 47,
        texto:
          '6. NEGOCIAÇÃO: (a) Preço a partir de 8% de desconto só com a decisão (equipe, 27/11).',
      },
      { id: 61, texto: '61. VALOR E DADOS DO ANÚNCIO: o valor é R$ 1.050.000 e a área, 450 m².' },
    ];
    expect(() => prepararChamada(licao, entrada, CONTATO)).not.toThrow();
  });
});

describe('licao-do-acerto@v1: os exemplos', () => {
  it('a lição dos exemplos passa pela rede do worker (sem número nenhum aceito)', () => {
    const licoes = licao.exemplos.map((e) => e.saida.licao).filter((l): l is string => l !== null);
    expect(licoes.length).toBeGreaterThan(0);
    for (const l of licoes) expect(motivoParaNaoSugerirANota(l, [])).toBeNull();
  });

  it('"não" e "já faz" não têm lição', () => {
    for (const exemplo of licao.exemplos) {
      const s = exemplo.saida;
      if (s.ajudou !== 'sim' || s.jaFaz || s.contraria) expect(s.licao).toBeNull();
      if (s.ajudou !== 'sim')
        expect([s.mensagemQueAjudou, s.reacaoDoCliente, s.igualA]).toEqual([null, null, null]);
    }
  });

  it('os exemplos passam no próprio esquema', () => {
    for (const exemplo of licao.exemplos) {
      expect(() => licao.entrada.parse(exemplo.entrada)).not.toThrow();
      expect(() => licao.saida.parse(exemplo.saida)).not.toThrow();
    }
  });
});
