import { describe, expect, it } from 'vitest';

import {
  fraseDaRecusa,
  larguraDaBarra,
  lerLista,
  lerOportunidade,
  ondeFica,
  quantoMenos,
  quemFoiAtras,
  reais,
  tituloDoCartao,
  urlSegura,
} from './oportunidades-dados';

/**
 * As oportunidades de captação (01/12/2026): a tela lê o que o banco manda, mostra a conta
 * (quanto menos que os parecidos), só abre link de verdade e diz quem já foi atrás.
 */
const BRUTA = {
  id: 'o1',
  situacao: 'aberta',
  titulo: 'Terreno à venda, 360 m² por R$ 110.000,00 - Parque das Nações',
  fonte: 'Chaves na Mão, servidor MCP oficial',
  url: 'https://www.exemplo.com.br/imovel/1',
  sub: 'terreno',
  regiao: 'Parque das Nações, Parnamirim',
  bairro: 'Parque das Nações',
  cidade: 'Parnamirim',
  area: 360,
  preco: 110000,
  m2: 306,
  mediana: 692,
  parecidos: 27,
  razao: 0.44,
  porque: 'Pede menos da metade dos parecidos.',
  conferir: 'Conferir a escritura.',
  conferido: true,
  no_ar_desde: '2026-11-23T09:00:00-03:00',
  achada_em: '2026-12-02T10:00:00-03:00',
  decidido_por: null,
  decidido_em: null,
};

describe('a leitura', () => {
  it('lê a oportunidade com a conta e o que a IA disse', () => {
    const o = lerOportunidade(BRUTA)!;
    expect(o).toMatchObject({
      id: 'o1',
      situacao: 'aberta',
      parecidos: 27,
      conferido: true,
      loteEmCondominio: false,
    });
    expect(tituloDoCartao(o)).toBe('Terreno de 360 m²');
    expect(ondeFica(o)).toBe('Parque das Nações, Parnamirim');
    expect(quantoMenos(o)).toBe(56);
    expect(larguraDaBarra(o)).toBe(44);
    expect(reais(o.preco)).toBe('R$ 110.000');
  });

  it('o lote em condomínio é dito assim; sem bairro e cidade, vale a região', () => {
    const o = lerOportunidade({
      ...BRUTA,
      sub: 'terreno_condominio',
      area: 421.5,
      bairro: null,
      cidade: null,
    })!;
    expect(tituloDoCartao(o)).toBe('Lote em condomínio de 421,5 m²');
    expect(ondeFica(o)).toBe('Parque das Nações, Parnamirim');
  });

  it('sem a conta ou com situação desconhecida, não há cartão', () => {
    expect(lerOportunidade({ ...BRUTA, mediana: null })).toBeNull();
    expect(lerOportunidade({ ...BRUTA, situacao: 'nao_serve' })).toBeNull();
    expect(lerLista({ abertas: [BRUTA, { id: 'x' }], em_andamento: 'nada' })).toMatchObject({
      abertas: [{ id: 'o1' }],
      emAndamento: [],
    });
  });

  it('só link http(s) vira "Ver o anúncio"', () => {
    expect(urlSegura('https://www.exemplo.com.br/a')).toBe('https://www.exemplo.com.br/a');
    expect(urlSegura('javascript:alert(1)')).toBeNull();
    expect(urlSegura('/caminho')).toBeNull();
    expect(lerOportunidade({ ...BRUTA, url: 'javascript:alert(1)' })!.url).toBeNull();
  });
});

describe('quem decidiu', () => {
  it('diz quem foi atrás e quando, pelo primeiro nome', () => {
    const o = lerOportunidade({
      ...BRUTA,
      situacao: 'vamos_atras',
      decidido_por: 'Gil Gestor',
      decidido_em: '2026-12-02T13:30:00Z',
    })!;
    expect(quemFoiAtras(o)).toBe('Gil foi atrás em 02/12');
    expect(quemFoiAtras(lerOportunidade(BRUTA)!)).toBeNull();
  });

  it('as recusas do banco viram frases', () => {
    expect(fraseDaRecusa('ja_decidida', 'Gil Gestor')).toBe(
      'Gil Gestor já decidiu essa oportunidade.',
    );
    expect(fraseDaRecusa('motivo_invalido')).toBe('Escolha o motivo.');
    expect(fraseDaRecusa('qualquer')).toBe('Não deu certo. Tente de novo.');
  });
});
