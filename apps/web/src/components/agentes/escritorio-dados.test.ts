import { describe, expect, it } from 'vitest';

import { type CartaoDoAgente, type Painel, estadoDoAgente } from './agentes-dados';
import { DO_ESCRITORIO, dadosDoEscritorio, lerDoEscritorio } from './escritorio-dados';

/**
 * A ABA AGENTES, ETAPA 2 (IMOVA, 03/12/2026): O ESCRITÓRIO ANIMADO.
 *
 * O que estes casos protegem: o boneco segue a MESMA regra do cartão (trabalhando, parado,
 * com problema), os enfeites das paredes vêm do painel de verdade, e o que volta do
 * escritório só é aceito com a etiqueta dele e um agente conhecido.
 */

const AGORA = Date.parse('2026-12-03T15:00:00-03:00');

const cartao = (o: Partial<CartaoDoAgente> = {}): CartaoDoAgente => ({
  agente: 'corretor',
  agora: 0,
  ultima: { tarefa: 'responder', situacao: 'feito', em: '2026-12-03T14:30:00-03:00' },
  hoje: { feitas: 3, erros: 0 },
  semana: { feitas: 20, erros: 0 },
  ultimoErro: null,
  entregas: {},
  acertos: {},
  esperando: { n: 0, itens: [] },
  ...o,
});

const painel = (agentes: CartaoDoAgente[]): Painel =>
  ({ geradoEm: null, agentes }) as unknown as Painel;

describe('o que o escritório recebe', () => {
  it('cada boneco com o estado e a frase do cartão', () => {
    const corretor = cartao({ agora: 1 });
    const funil = cartao({
      agente: 'funil',
      ultimoErro: '2026-12-03T12:38:00-03:00',
      ultima: { tarefa: 'ler_conversa', situacao: 'erro', em: '2026-12-03T12:38:00-03:00' },
      esperando: { n: 5, itens: [] },
    });
    const cientista = cartao({ agente: 'cientista' });
    const d = dadosDoEscritorio(painel([corretor, funil, cientista]), AGORA);
    expect(d.agentes.map((a) => [a.agente, a.estado])).toEqual([
      ['corretor', 'trabalhando'],
      ['funil', 'com_problema'],
      ['cientista', 'parado'],
    ]);
    // a mesma regra do cartão, sem cópia
    for (const [i, c] of [corretor, funil, cientista].entries()) {
      expect(d.agentes[i]!.estado).toBe(estadoDoAgente(c, AGORA));
    }
    expect(d.agentes[0]!.frase).toBe('Trabalhando agora');
    expect(d.agentes[1]!.esperando).toBe(5);
  });

  it('as paredes: temperatura do Funil, melhores, lições e servidores', () => {
    const d = dadosDoEscritorio(
      painel([
        cartao({ agente: 'funil', entregas: { quentes: 2, mornos: 3, frios: 29 } }),
        cartao({
          agente: 'oportunidades',
          esperando: {
            n: 94,
            itens: [{ tipo: 'melhores', nome: null, detalhe: '17', link: '/x' }],
          },
        }),
        cartao({
          agente: 'avaliadora',
          esperando: { n: 1, itens: [{ tipo: 'licao', nome: null, detalhe: '1', link: '/x' }] },
        }),
        cartao({ agente: 'cientista', hoje: { feitas: 4, erros: 2 } }),
      ]),
      AGORA,
    );
    expect(d.temperaturas).toEqual({ quentes: 2, mornos: 3, frios: 29 });
    expect(d.melhores).toBe(17);
    expect(d.licoes).toBe(1);
    // erro de hoje, mas o Cientista não está "com problema": luzes apagadas
    expect(d.fontesRuins).toBe(0);
  });

  it('o Cientista com problema acende as luzes vermelhas', () => {
    const d = dadosDoEscritorio(
      painel([
        cartao({
          agente: 'cientista',
          hoje: { feitas: 4, erros: 2 },
          ultimoErro: '2026-12-03T14:00:00-03:00',
          ultima: { tarefa: 'coletar', situacao: 'erro', em: '2026-12-03T14:00:00-03:00' },
        }),
      ]),
      AGORA,
    );
    expect(d.fontesRuins).toBe(2);
  });

  it('sem Funil, Oportunidades ou Avaliadora no painel: tudo zero', () => {
    const d = dadosDoEscritorio(painel([cartao()]), AGORA);
    expect(d.temperaturas).toEqual({ quentes: 0, mornos: 0, frios: 0 });
    expect(d.melhores).toBe(0);
    expect(d.licoes).toBe(0);
    expect(d.fontesRuins).toBe(0);
  });
});

describe('o que volta do escritório', () => {
  it('aceita pronto, altura e agente conhecido', () => {
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'pronto' })).toEqual({ tipo: 'pronto' });
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'altura', px: 512.4 })).toEqual({
      tipo: 'altura',
      px: 512,
    });
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'agente', agente: 'funil' })).toEqual({
      tipo: 'agente',
      agente: 'funil',
    });
  });

  it('a altura fica entre 160 e 1.600', () => {
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'altura', px: 50 })).toEqual({
      tipo: 'altura',
      px: 160,
    });
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'altura', px: 99999 })).toEqual({
      tipo: 'altura',
      px: 1600,
    });
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'altura', px: 'x' })).toBeNull();
  });

  it('recusa outra etiqueta, agente estranho e lixo', () => {
    expect(lerDoEscritorio({ fonte: 'outra', tipo: 'agente', agente: 'funil' })).toBeNull();
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'agente', agente: 'robo' })).toBeNull();
    expect(lerDoEscritorio({ fonte: DO_ESCRITORIO, tipo: 'apagar' })).toBeNull();
    expect(lerDoEscritorio('agente')).toBeNull();
    expect(lerDoEscritorio(null)).toBeNull();
  });
});
