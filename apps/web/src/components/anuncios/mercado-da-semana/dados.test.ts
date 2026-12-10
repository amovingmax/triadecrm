import { describe, expect, it } from 'vitest';

import { fraseDaSituacao, numerosDoItem, prazo, rotuloDaResposta, tituloDoItem } from './dados';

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

  it('o prazo é o domingo antes do vencimento', () => {
    expect(prazo('2026-12-14')).toBe('13/12');
    expect(prazo(null)).toBeNull();
  });

  it('diz o que acontece com as vantagens, no singular e no plural', () => {
    expect(fraseDaSituacao({ conferidos_na_semana: 0, aprovadas: 3, vence_em: '2026-12-14' })).toBe(
      'Confira pelo menos 1 anúncio até 13/12. Sem isso, as 3 vantagens aprovadas voltam para aprovação na próxima coleta.',
    );
    expect(fraseDaSituacao({ conferidos_na_semana: 1, aprovadas: 1, vence_em: '2026-12-14' })).toBe(
      'Conferido nesta semana. A vantagem aprovada continua valendo na próxima coleta.',
    );
    expect(rotuloDaResposta('nao_consegui')).toBe('Não consegui abrir');
  });
});
