import { describe, expect, it } from 'vitest';

import { camposDoTipo, caracteristicasDoTipo, caracteristicasParaSalvar } from './campos-do-tipo';
import { CARACTERISTICAS, TIPOS_DE_IMOVEL } from './tipos';

const valores = (tipo: string) =>
  caracteristicasDoTipo(tipo).flatMap((g) => g.itens.map((i) => i.valor));

describe('camposDoTipo', () => {
  it('terreno não tem quartos, suítes, banheiros, vagas nem área útil; tem as medidas', () => {
    for (const tipo of ['terreno', 'terreno_comercial']) {
      expect(camposDoTipo(tipo)).toEqual({
        areaUtil: false,
        quartos: false,
        suites: false,
        banheiros: false,
        vagas: false,
        medidas: true,
      });
    }
  });

  it('casa tem tudo, inclusive as medidas do lote', () => {
    for (const tipo of ['casa', 'casa_condominio', 'sobrado', 'chacara']) {
      expect(camposDoTipo(tipo)).toEqual({
        areaUtil: true,
        quartos: true,
        suites: true,
        banheiros: true,
        vagas: true,
        medidas: true,
      });
    }
  });

  it('apartamento não tem medidas do terreno; kitnet e studio não têm quartos', () => {
    expect(camposDoTipo('apartamento')).toMatchObject({
      quartos: true,
      vagas: true,
      medidas: false,
    });
    expect(camposDoTipo('kitnet')).toMatchObject({
      quartos: false,
      suites: false,
      banheiros: true,
    });
    expect(camposDoTipo('studio')).toMatchObject({ quartos: false, suites: false });
  });

  it('sala, loja e galpão não têm quartos; galpão tem as medidas, sala não', () => {
    for (const tipo of ['sala_comercial', 'loja', 'galpao', 'andar_corporativo']) {
      expect(camposDoTipo(tipo)).toMatchObject({ quartos: false, suites: false, vagas: true });
    }
    expect(camposDoTipo('galpao').medidas).toBe(true);
    expect(camposDoTipo('sala_comercial').medidas).toBe(false);
    expect(camposDoTipo('garagem').banheiros).toBe(false);
  });

  it('nunca esconde um campo que o portal pede', () => {
    for (const t of TIPOS_DE_IMOVEL) {
      const c = camposDoTipo(t.id);
      if (t.pedeQuartos) expect(c.quartos, t.id).toBe(true);
      if (t.pedeBanheiros) expect(c.banheiros, t.id).toBe(true);
      if (t.area === 'util') expect(c.areaUtil, t.id).toBe(true);
    }
  });
});

describe('caracteristicasDoTipo', () => {
  it('terreno só mostra o que se vê do lote e do loteamento', () => {
    const v = valores('terreno');
    expect(v).toEqual(expect.arrayContaining(['Corner Property', 'Ocean View', 'Fenced Yard']));
    for (const fora of [
      'Closet',
      'Barbecue Balcony',
      'Builtin Wardrobe',
      'Private Pool',
      'Elevator',
    ])
      expect(v).not.toContain(fora);
    expect(caracteristicasDoTipo('terreno').map((g) => g.grupo)).toEqual([
      'No terreno',
      'No loteamento ou condomínio',
    ]);
  });

  it('comercial não mostra lazer de condomínio nem closet', () => {
    const v = valores('sala_comercial');
    expect(v).toEqual(expect.arrayContaining(['Cooling', 'Elevator', 'Concierge 24h']));
    for (const fora of ['Closet', 'Playground', 'Pool', 'Private Pool'])
      expect(v).not.toContain(fora);
  });

  it('apartamento mostra a lista inteira', () => {
    expect(valores('apartamento')).toHaveLength(
      CARACTERISTICAS.reduce((n, g) => n + g.itens.length, 0),
    );
  });

  it('ao salvar, tira o que o tipo não mostra e mantém a ordem', () => {
    expect(
      caracteristicasParaSalvar(['Closet', 'Ocean View', 'Pool', 'Corner Property'], 'terreno'),
    ).toEqual(['Ocean View', 'Pool', 'Corner Property']);
    expect(caracteristicasParaSalvar(['Closet', 'Pool'], 'apartamento')).toEqual([
      'Closet',
      'Pool',
    ]);
  });
});
