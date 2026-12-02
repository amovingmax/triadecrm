import { describe, expect, it } from 'vitest';

import {
  capitalCurto,
  cidadesDoGrupo,
  fraseDaCarga,
  fraseDaLigacao,
  fraseDaRecusa,
  lerCompradoras,
  porqueDoGrupo,
  telefoneBonito,
} from './compradoras-dados';

/**
 * As empresas que podem comprar (Prospecção, Etapa 2, 02/12/2026): a tela lê o que o banco
 * manda, diz o porquê de cada grupo em números, mostra o telefone (ou o mascarado do SDR) e a
 * última ligação.
 */
const BRUTO = {
  elegivel: true,
  carga_em: '2026-12-03T13:00:00Z',
  roteiro: {
    situacao: 'pronto',
    apresentacao: 'Aqui é [seu nome], da Imova.',
    o_que_contar: '- 3.000 m²',
  },
  empresas: [
    {
      grupo: 'g10000000',
      nome: 'CONSTRUTORA TESTE',
      empresas: 3,
      recentes: 2,
      capital: 12162941,
      cidades: ['NATAL', 'SAO GONCALO DO AMARANTE'],
      mesma_cidade: true,
      telefone: '+558432061822',
      organization_id: null,
      ultima_ligacao: null,
    },
    { grupo: '', nome: 'SEM GRUPO' },
  ],
};

describe('a leitura', () => {
  it('lê o roteiro e as empresas; item sem grupo não entra', () => {
    const d = lerCompradoras(BRUTO)!;
    expect(d.elegivel).toBe(true);
    expect(d.roteiro).toMatchObject({
      situacao: 'pronto',
      apresentacao: 'Aqui é [seu nome], da Imova.',
    });
    expect(d.empresas).toHaveLength(1);
    expect(d.empresas[0]).toMatchObject({
      nome: 'CONSTRUTORA TESTE',
      empresas: 3,
      mesmaCidade: true,
    });
  });

  it('sem resposta (quem não é da gestão), nada; terreno pequeno, não elegível', () => {
    expect(lerCompradoras(null)).toBeNull();
    expect(lerCompradoras({ elegivel: false })!.elegivel).toBe(false);
  });
});

describe('as frases', () => {
  it('o porquê do grupo em números', () => {
    const e = lerCompradoras(BRUTO)!.empresas[0]!;
    expect(porqueDoGrupo(e)).toBe(
      '3 empresas · 2 abertas nos últimos 3 anos · capital até R$ 12,2 milhões · em Natal e São Gonçalo do Amarante',
    );
    expect(porqueDoGrupo({ ...e, empresas: 1, recentes: 0, capital: 0, cidades: [] })).toBe(
      '1 empresa',
    );
  });

  it('o capital curto', () => {
    expect(capitalCurto(1_000_000)).toBe('R$ 1 milhão');
    expect(capitalCurto(5_980_000)).toBe('R$ 6 milhões');
    expect(capitalCurto(850_000)).toBe('R$ 850 mil');
    expect(capitalCurto(50_000)).toBe('R$ 50.000');
  });

  it('as cidades, o telefone, a ligação e a carga', () => {
    expect(cidadesDoGrupo(['NATAL', 'PARNAMIRIM', 'MACAIBA'])).toBe('Natal, Parnamirim e Macaíba');
    expect(telefoneBonito('+558432061822')).toBe('(84) 3206-1822');
    expect(telefoneBonito('+5584999112233')).toBe('(84) 99911-2233');
    expect(telefoneBonito('+5584•••••22')).toBe('84•••••22');
    expect(
      fraseDaLigacao({ em: '2026-12-03T15:00:00Z', resultado: 'Interessado', acerto: true }),
    ).toBe('Ligou em 03/12 · Interessado');
    expect(fraseDaLigacao(null)).toBeNull();
    expect(fraseDaCarga('2026-12-03T13:00:00Z')).toBe('Lista de 03/12');
    expect(fraseDaCarga(null)).toBeNull();
    expect(fraseDaRecusa('telefone_suprimido')).toBe('Esse telefone pediu para não ser procurado.');
  });
});
