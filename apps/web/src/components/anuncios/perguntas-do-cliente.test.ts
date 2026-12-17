import { ROTULOS_DA_FICHA } from '@komune/prompts';
import { describe, expect, it } from 'vitest';

import {
  familiaDoTipo,
  fichaDoBanco,
  fichaParaSalvar,
  marcarOpcao,
  perguntasDaTela,
  perguntasDoBloco,
  respondida,
} from './perguntas-do-cliente';
import { TIPOS_DE_IMOVEL } from './tipos';

const chaves = (tipo: string, negocio: 'venda' | 'aluguel' | 'venda_aluguel') =>
  perguntasDaTela(tipo, negocio).map((p) => p.chave);

describe('a família de cada tipo de imóvel', () => {
  it('separa terreno, casa, apartamento e comercial', () => {
    expect(familiaDoTipo('terreno')).toBe('terreno');
    expect(familiaDoTipo('terreno_comercial')).toBe('terreno');
    expect(familiaDoTipo('apartamento')).toBe('apartamento');
    expect(familiaDoTipo('cobertura')).toBe('apartamento');
    expect(familiaDoTipo('studio')).toBe('apartamento');
    expect(familiaDoTipo('casa')).toBe('casa');
    expect(familiaDoTipo('casa_condominio')).toBe('casa');
    expect(familiaDoTipo('sobrado')).toBe('casa');
    expect(familiaDoTipo('sala_comercial')).toBe('comercial');
    expect(familiaDoTipo('loja')).toBe('comercial');
    expect(familiaDoTipo('galpao')).toBe('comercial');
  });
});

describe('as perguntas da tela', () => {
  it('mudam com o tipo', () => {
    expect(chaves('terreno', 'venda')).toContain('topografia');
    expect(chaves('terreno', 'venda')).not.toContain('sol');
    expect(chaves('apartamento', 'venda')).toContain('sol');
    expect(chaves('apartamento', 'venda')).toContain('temporada');
    expect(chaves('casa', 'venda')).toContain('averbada');
    expect(chaves('loja', 'venda')).toContain('energia');
  });

  it('pagamento só na venda; garantia e prazo só no aluguel', () => {
    expect(chaves('casa', 'venda')).toContain('pagamento');
    expect(chaves('casa', 'venda')).not.toContain('garantia');
    expect(chaves('casa', 'aluguel')).not.toContain('pagamento');
    expect(chaves('casa', 'aluguel')).toEqual(
      expect.arrayContaining(['garantia', 'prazo_contrato']),
    );
    expect(chaves('casa', 'venda_aluguel')).toEqual(
      expect.arrayContaining(['pagamento', 'garantia', 'prazo_contrato']),
    );
    expect(perguntasDoBloco('aluguel', 'casa', 'venda')).toEqual([]);
  });

  it('nenhuma chave repete no mesmo tipo', () => {
    for (const tipo of ['terreno', 'casa', 'apartamento', 'loja']) {
      const todas = chaves(tipo, 'venda_aluguel');
      expect(new Set(todas).size).toBe(todas.length);
    }
  });

  it('as chaves cabem na regra do banco (app.anuncio_ficha_limpa)', () => {
    for (const tipo of ['terreno', 'casa', 'apartamento', 'loja']) {
      for (const c of chaves(tipo, 'venda_aluguel')) expect(c).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    }
  });
});

describe('o que vai ao banco', () => {
  it('só leva as perguntas que a tela mostra, sem resposta vazia', () => {
    const ficha = {
      topografia: 'Plano',
      sol: 'Nascente', // é de apartamento: o terreno não leva
      na_rua: ['Água', 'Energia'],
      murado: '',
      restricao: [],
      pode_construir: '  Casa de dois andares  ',
      garantia: ['Fiador'], // só no aluguel
    };
    expect(fichaParaSalvar(ficha, 'terreno', 'venda')).toEqual({
      topografia: 'Plano',
      na_rua: ['Água', 'Energia'],
      pode_construir: 'Casa de dois andares',
    });
  });

  it('do banco, só texto ou lista de textos', () => {
    expect(fichaDoBanco(null)).toEqual({});
    expect(fichaDoBanco([1, 2])).toEqual({});
    expect(fichaDoBanco({ a: 'x', b: ['y', 3], c: 5, d: { e: 1 } })).toEqual({ a: 'x', b: ['y'] });
  });
});

describe('marcar uma opção', () => {
  it('escolha única troca e desmarca no segundo clique', () => {
    expect(marcarOpcao(undefined, 'uma', 'Plano')).toBe('Plano');
    expect(marcarOpcao('Plano', 'uma', 'Aclive')).toBe('Aclive');
    expect(marcarOpcao('Plano', 'uma', 'Plano')).toBe('');
  });

  it('várias soma e tira', () => {
    expect(marcarOpcao(undefined, 'varias', 'Água')).toEqual(['Água']);
    expect(marcarOpcao(['Água'], 'varias', 'Energia')).toEqual(['Água', 'Energia']);
    expect(marcarOpcao(['Água', 'Energia'], 'varias', 'Água')).toEqual(['Energia']);
  });

  it('resposta vazia não conta', () => {
    expect(respondida('')).toBe(false);
    expect(respondida('  ')).toBe(false);
    expect(respondida([])).toBe(false);
    expect(respondida(undefined)).toBe(false);
    expect(respondida('Sim')).toBe(true);
    expect(respondida(['Água'])).toBe(true);
  });
});

describe('a IA que atende lê toda pergunta da ficha', () => {
  it('toda pergunta da tela, de todo tipo e negócio, tem rótulo para a IA', () => {
    const chaves = new Set(
      TIPOS_DE_IMOVEL.flatMap((t) => perguntasDaTela(t.id, 'venda_aluguel').map((p) => p.chave)),
    );
    const semRotulo = [...chaves].filter((c) => !(c in ROTULOS_DA_FICHA));
    expect(semRotulo).toEqual([]);
  });
});
