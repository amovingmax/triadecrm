import { describe, expect, it } from 'vitest';

import {
  diaEData,
  fraseDaSituacao,
  fraseDepoisDeResponder,
  lerNumero,
  numerosDoItem,
  prazo,
  rotuloDaResposta,
  tituloDoItem,
} from './dados';

describe('conferir o mercado da semana (10/12/2026)', () => {
  const resumo = {
    sub: 'terreno',
    tipo: 'terreno',
    bairro: 'Pipa',
    cidade: 'Tibau do Sul',
    area: 2660,
    preco: 2600000,
  };

  it('mostra o que o CRM guardou do anúncio', () => {
    expect(tituloDoItem({ tipo: 'anuncio', resumo })).toBe('Terreno em Pipa, Tibau do Sul');
    expect(
      numerosDoItem({ resumo }).map((n) => `${n.rotulo}: ${n.valor}`.replace(/\u00a0/g, ' ')),
    ).toEqual(['Preço: R$ 2.600.000', 'Área: 2.660 m²']);
    expect(tituloDoItem({ tipo: 'obra', resumo: { nome: 'Duplicação da RN-063' } })).toBe(
      'Duplicação da RN-063',
    );
  });

  it('o prazo é o domingo antes do vencimento, com o dia da semana', () => {
    expect(prazo('2026-12-14')).toBe('domingo, 13/12');
    expect(prazo(null)).toBeNull();
    expect(diaEData('2026-12-17')).toBe('quinta, 17/12');
    expect(diaEData('lixo')).toBeNull();
  });

  it('diz o que acontece com as vantagens, pela conta da próxima coleta (consertos de 10/12)', () => {
    const base = {
      conferidos_na_semana: 0,
      vence_em: '2026-12-14',
      prazo: '2026-12-13',
      proxima_coleta: '2026-12-14',
    };
    expect(fraseDaSituacao({ ...base, pendente: true, aprovadas: 3 })).toBe(
      'Confira pelo menos 1 anúncio até domingo, 13/12. Sem isso, as 3 vantagens aprovadas voltam para aprovação na coleta de segunda.',
    );
    // A conferência da semana passada ainda vale: nada de cobrança.
    expect(
      fraseDaSituacao({ ...base, pendente: false, aprovadas: 1, proxima_coleta: '2026-12-17' }),
    ).toBe('Em dia. A vantagem aprovada continua valendo na coleta de quinta, 17/12.');
    expect(fraseDaSituacao({ ...base, pendente: true, aprovadas: 0, itens: [] })).toBe(
      'A amostra desta semana ainda não foi sorteada. Ela sai na segunda, depois da coleta.',
    );
    // Banco de antes dos consertos (sem `pendente`): a conta antiga.
    expect(fraseDaSituacao({ conferidos_na_semana: 0, aprovadas: 2, vence_em: '2026-12-14' })).toBe(
      'Confira pelo menos 1 anúncio até domingo, 13/12. Sem isso, as 2 vantagens aprovadas voltam para aprovação na próxima coleta.',
    );
    expect(rotuloDaResposta('nao_consegui')).toBe('Não consegui abrir');
  });

  it('entende o número como a pessoa digita', () => {
    expect(lerNumero('850 mil')).toBe(850_000);
    expect(lerNumero('1,2 milhão')).toBe(1_200_000);
    expect(lerNumero('2,5 milhões')).toBe(2_500_000);
    expect(lerNumero('1.5 mi')).toBe(1_500_000);
    expect(lerNumero('R$ 2.500.000,00')).toBe(2_500_000);
    expect(lerNumero('2500000.00')).toBe(2_500_000);
    expect(lerNumero('2.500.000')).toBe(2_500_000);
    expect(lerNumero('2.500')).toBe(2_500);
    expect(lerNumero('600 m²')).toBe(600);
    expect(lerNumero('1.250,5')).toBe(1250.5);
    expect(lerNumero('300k')).toBe(300_000);
    expect(lerNumero('')).toBeNull();
    expect(lerNumero('abc')).toBeNull();
    expect(lerNumero('0')).toBeNull();
  });

  it('conta quando a resposta tirou vantagens da IA', () => {
    expect(fraseDepoisDeResponder('confere', 0)).toBe('Conferido. Obrigado!');
    expect(fraseDepoisDeResponder('preco_diferente', 1)).toBe(
      'Conferido. Por causa dessa resposta, 1 vantagem que usava este anúncio saiu da IA e voltou para aprovação.',
    );
    expect(fraseDepoisDeResponder('repetido', 2)).toContain(
      '2 vantagens que usavam este anúncio saíram da IA',
    );
    expect(fraseDepoisDeResponder('nao_consegui', 0)).toContain('não conta como conferido');
  });
});

describe('responder só depois de abrir (10/12/2026)', () => {
  it('guarda a marca por item e não quebra sem armazenamento', async () => {
    const { jaAbriu, marcarAberto } = await import('./dados');
    const m = new Map<string, string>();
    const guarda = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
    expect(jaAbriu('a', guarda)).toBe(false);
    marcarAberto('a', guarda);
    expect(jaAbriu('a', guarda)).toBe(true);
    expect(jaAbriu('b', guarda)).toBe(false);
    expect(jaAbriu('a', null)).toBe(false);
    const quebrada = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
    };
    expect(() => marcarAberto('a', quebrada)).not.toThrow();
    expect(jaAbriu('a', quebrada)).toBe(false);
  });
});
