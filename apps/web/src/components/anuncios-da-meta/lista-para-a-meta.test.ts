import { describe, expect, it } from 'vitest';

import {
  avisoDoTamanho,
  csvParaAMeta,
  nomeDoArquivoParaAMeta,
  nomeParaAMeta,
  telefoneParaAMeta,
} from './lista-para-a-meta';

describe('nomeParaAMeta', () => {
  it('nome e sobrenome', () => {
    expect(nomeParaAMeta('Daniel Rocha')).toEqual({ fn: 'Daniel', ln: 'Rocha' });
    expect(nomeParaAMeta('Maria da Conceição Souza')).toEqual({ fn: 'Maria', ln: 'da Conceição Souza' });
  });

  it('tira o que vem depois de "|", emoji e pontuação', () => {
    expect(nomeParaAMeta('Robson Souto | Maps Drones')).toEqual({ fn: 'Robson', ln: 'Souto' });
    expect(nomeParaAMeta('🇨🇱escaber🇧🇷')).toEqual({ fn: 'escaber', ln: '' });
    expect(nomeParaAMeta('Oliveira Jr.')).toEqual({ fn: 'Oliveira', ln: 'Jr' });
  });

  it('sem letra nenhuma fica vazio', () => {
    expect(nomeParaAMeta('.')).toEqual({ fn: '', ln: '' });
    expect(nomeParaAMeta(null)).toEqual({ fn: '', ln: '' });
  });
});

describe('telefoneParaAMeta', () => {
  it('só dígitos, com o código do país', () => {
    expect(telefoneParaAMeta('+5584987199234')).toBe('5584987199234');
  });
});

describe('csvParaAMeta', () => {
  it('cabeçalho da Meta, uma linha por número, sem repetir', () => {
    expect(
      csvParaAMeta([
        { telefone: '+5584987199234', nome: 'Daniel Rocha' },
        { telefone: '+5584987199234', nome: 'Daniel' },
        { telefone: '+5588992771094', nome: '.' },
        { telefone: '+351912345678', nome: 'Ana' },
        { telefone: '', nome: 'Sem número' },
      ]),
    ).toBe('phone,fn,ln,country\n5584987199234,Daniel,Rocha,BR\n5588992771094,,,BR\n351912345678,Ana,,\n');
  });

  it('aspas no nome não quebram o arquivo', () => {
    expect(csvParaAMeta([{ telefone: '+5584900000001', nome: "D'Ávila Neto" }])).toBe(
      "phone,fn,ln,country\n5584900000001,D'Ávila,Neto,BR\n",
    );
  });
});

describe('nomeDoArquivoParaAMeta', () => {
  it('o dia é o de Natal', () => {
    // 18/12 às 01h em UTC ainda é 17/12 em Natal.
    expect(nomeDoArquivoParaAMeta('melhores', new Date('2026-12-18T01:00:00Z'))).toBe(
      'imova-lista-meta-melhores-2026-12-17.csv',
    );
  });
});

describe('avisoDoTamanho', () => {
  it('abaixo de 100: só o público personalizado', () => {
    expect(avisoDoTamanho(17)).toContain('pelo menos 100 pessoas encontradas para criar o público semelhante');
    expect(avisoDoTamanho(1)).toContain('Com 1 pessoa,');
  });
  it('100 ou mais: nada a avisar', () => {
    expect(avisoDoTamanho(100)).toBeNull();
  });
  it('vazia', () => {
    expect(avisoDoTamanho(0)).toBe('Ninguém nesta lista ainda.');
  });
});
