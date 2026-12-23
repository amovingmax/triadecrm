import { describe, expect, it } from 'vitest';

import { ehRecusa } from './anuncio';
import {
  coletorChavesNaMao,
  FILTRO_DO_DONO,
  MARCA_DO_DONO,
  montarPlano,
  type ResultadoDoPortal,
} from './coletores/chavesnamao';
import { Anunciantes, contaDoAnunciante, MARCA_DE_REPASSE, MARCA_DO_UNICO } from './dono-provavel';
import { Regioes } from './regioes';
import type { ItemAnuncio } from './tipos';

const regioes = new Regioes([
  {
    id: 'natal-capim-macio',
    cidade: 'Natal',
    chaves: ['capim macio'],
    abrangencia: 'bairro',
    ativa: true,
  },
]);

const anuncio = (
  id: string,
  conta: string | null,
  extra: Partial<ResultadoDoPortal> = {},
): ResultadoDoPortal => ({
  id,
  title: `Terreno ${id}`,
  url: `https://www.chavesnamao.com.br/imovel/terreno-a-venda-rn/id-${id}/`,
  propertyType: 'Terreno / Lote',
  transaction: 'venda',
  priceBRL: 400_000,
  areaM2: 450,
  imageUrl: conta ? `${conta}/${id}/foto.jpg` : undefined,
  location: { state: 'RN', city: 'São Bento do Norte', neighborhood: 'Centro' },
  ...extra,
});

function unicos(...lista: ResultadoDoPortal[]): string[] {
  const a = new Anunciantes<ResultadoDoPortal>();
  for (const x of lista) a.somar(x, 'busca', null);
  return a.unicos().map((x) => String(x.anuncio.id));
}

describe('quem parece ser o dono', () => {
  it('a conta é o número antes do anúncio no caminho da foto', () => {
    expect(contaDoAnunciante('128209/39435777/rn-tibau-do-sul-00.jpg')).toBe('128209');
    expect(contaDoAnunciante('https://img.exemplo.com/128209/39435777/a.jpg')).toBe('128209');
    expect(contaDoAnunciante('sem-conta.jpg')).toBeNull();
    expect(contaDoAnunciante(undefined)).toBeNull();
  });

  it('um anúncio só na conta entra; com outro anúncio, de qualquer tipo, não', () => {
    expect(unicos(anuncio('1', '10'), anuncio('2', '20', { areaM2: 900 }))).toEqual(['1', '2']);
    expect(unicos(anuncio('1', '10'), anuncio('2', '10', { areaM2: 900 }))).toEqual([]);
    expect(
      unicos(
        anuncio('1', '10'),
        anuncio('2', '10', { propertyType: 'Apartamento', transaction: 'aluguel' }),
      ),
    ).toEqual([]);
  });

  it('o mesmo anúncio visto em duas buscas conta uma vez, com a primeira consulta', () => {
    const a = new Anunciantes<ResultadoDoPortal>();
    a.somar(anuncio('1', '10'), 'bairro', 'h1');
    a.somar(anuncio('1', '10'), 'estado', 'h2');
    expect(a.unicos()).toMatchObject([{ consultaId: 'bairro', hash: 'h1' }]);
  });

  it('sem conta, casa e aluguel não entram', () => {
    expect(
      unicos(
        anuncio('1', null),
        anuncio('2', '20', { propertyType: 'Casa / Sobrado' }),
        anuncio('3', '30', { transaction: 'aluguel' }),
      ),
    ).toEqual([]);
  });

  it('o mesmo terreno em outra conta tira os dois; em outra cidade, não', () => {
    const igual = { areaM2: 455, priceBRL: 405_000 };
    expect(unicos(anuncio('1', '10'), anuncio('2', '20', igual))).toEqual([]);
    expect(
      unicos(
        anuncio('1', '10'),
        anuncio('2', '20', { ...igual, location: { state: 'RN', city: 'Natal' } }),
      ),
    ).toEqual(['1', '2']);
  });

  it('título de loteadora ou imobiliária não entra; "loteamento" no nome do lugar, sim', () => {
    const com = (title: string) => unicos(anuncio('1', '10', { title })).length;
    expect(com('Lotes para Venda a Partir R$ 229.500,00 | Pipa/RN')).toBe(0);
    expect(com('Lançamento da segunda etapa do condomínio')).toBe(0);
    expect(com('Terreno com 3 cenários de viabilidade codigo: 365616')).toBe(0);
    expect(com('Terreno na praia CRECI 1234')).toBe(0);
    expect(com('Repasse - lote 10x20 - loteamento Flor do Caribe')).toBe(1);
    expect(com('Terreno pé na areia em Muriú')).toBe(1);
  });
});

/** Uma rodada inteira com um portal de mentira. `estado` é o que a leitura do RN devolve. */
async function rodada(
  estado: ResultadoDoPortal[],
  o: { falhaNoEstado?: boolean; doDono?: ResultadoDoPortal[] } = {},
) {
  const doBairro = [
    anuncio('700', '70', { location: { state: 'RN', city: 'Natal', neighborhood: 'Capim Macio' } }),
  ];
  const enviados: ItemAnuncio[] = [];
  const avisos: string[] = [];
  const responder = (corpo: string) => {
    const { method, params } = JSON.parse(corpo) as {
      method: string;
      params: { arguments?: { filters: Record<string, unknown> } };
    };
    if (method === 'tools/list') return { tools: [{ name: 'search_realty_listings' }] };
    if (method !== 'tools/call') return {};
    const f = params.arguments?.filters ?? {};
    const doEstado = !f.city && !f.amenities && f.propertyType === 'terreno';
    if (doEstado && o.falhaNoEstado) return { isError: true, content: [{ text: 'caiu' }] };
    const results =
      f.propertyType !== 'terreno'
        ? []
        : f.amenities
          ? (o.doDono ?? [])
          : doEstado
            ? estado
            : f.neighborhood === 'Capim Macio'
              ? doBairro
              : [];
    const texto = JSON.stringify({
      results,
      pagination: { totalResults: results.length, totalPages: results.length > 0 ? 1 : 0 },
      appliedFilters: f,
    });
    return { content: [{ type: 'text', text: texto }] };
  };
  const r = await coletorChavesNaMao.coletar({
    regioes,
    dia: '2026-12-23',
    fonte: { url: 'https://www.chavesnamao.com.br/api/mcp/' },
    prazo: Date.now() + 60_000,
    logger: {
      info: () => {},
      warn: (m: string) => avisos.push(m),
      error: () => {},
      debug: () => {},
    },
    navegador: {
      parada: null,
      pedidos: 0,
      pagina: (_url: string, p: { corpo: string }) =>
        Promise.resolve({
          status: 200,
          cabecalhos: {},
          tipo: 'application/json',
          sha256: 'a'.repeat(64),
          erro: null,
          texto: JSON.stringify({ jsonrpc: '2.0', id: 1, result: responder(p.corpo) }),
        }),
    },
    gravador: {
      anuncios: (itens: ItemAnuncio[]) => {
        enviados.push(...itens);
        return Promise.resolve({
          novos: itens.length,
          atualizados: 0,
          ignorados: 0,
          recusados: 0,
          erros: [],
        });
      },
    },
  } as unknown as Parameters<typeof coletorChavesNaMao.coletar>[0]);
  // O banco fica com a última versão de cada anúncio.
  return { r, avisos, noBanco: new Map(enviados.map((x) => [x.id_externo, x])) };
}

describe('a rodada que lê o estado inteiro', () => {
  const imobiliaria = [
    anuncio('901', '90', { areaM2: 1000 }),
    anuncio('902', '90', { areaM2: 1200 }),
  ];

  it('as buscas do estado são as últimas, por faixa de preço sem buraco', () => {
    const plano = montarPlano();
    const doEstado = plano.filter((t) => t.soContar);
    expect(plano.slice(-doEstado.length)).toEqual(doEstado);
    expect(doEstado[0]?.filtros.minPrice).toBeUndefined();
    expect(doEstado.at(-1)?.filtros.maxPrice).toBeUndefined();
    for (let i = 1; i < doEstado.length; i += 1)
      expect(doEstado[i]?.filtros.minPrice).toBe(doEstado[i - 1]?.filtros.maxPrice);
    expect(doEstado.every((t) => t.filtros.amenities === undefined)).toBe(true);
  });

  it('manda só o anunciante único, sem região quando é de fora do estudo', async () => {
    const { r, noBanco } = await rodada([anuncio('1', '10'), ...imobiliaria]);
    expect(noBanco.get('1')).toMatchObject({
      marcas: [MARCA_DO_UNICO],
      regiao_id: null,
      cidade: 'São Bento do Norte',
      consulta_completa: true,
    });
    expect(noBanco.has('901')).toBe(false);
    expect(r.completa).toBe(true);
    expect(r.detalhes).toMatchObject({ estado_lido_inteiro: true, parece_do_dono: 2 });
  });

  it('o terreno do bairro que já foi ao banco volta com a marca, na mesma região', async () => {
    const { noBanco } = await rodada(imobiliaria);
    expect(noBanco.get('700')).toMatchObject({
      marcas: [MARCA_DO_UNICO],
      regiao_id: 'natal-capim-macio',
    });
  });

  it('se a conta tem outro anúncio no estado, o do bairro não é marcado', async () => {
    const { noBanco } = await rodada([...imobiliaria, anuncio('701', '70', { areaM2: 3000 })]);
    expect(noBanco.get('700')?.marcas).not.toContain(MARCA_DO_UNICO);
  });

  it('repasse de fora do estudo entra com a marca; de dentro, segue recusado', async () => {
    const title = 'Repasse R$ 60 mil + parcelas';
    const dentro = { state: 'RN', city: 'Natal', neighborhood: 'Capim Macio' };
    const { noBanco } = await rodada([
      anuncio('1', '10', { title }),
      anuncio('2', '20', { title, areaM2: 800, location: dentro }),
      anuncio('3', '30', { title: 'Cota de terreno, repasse', areaM2: 700 }),
      ...imobiliaria,
    ]);
    expect(noBanco.get('1')?.marcas).toEqual([MARCA_DO_UNICO, MARCA_DE_REPASSE]);
    expect(noBanco.has('2')).toBe(false);
    expect(noBanco.has('3')).toBe(false);
  });

  it('estado lido pela metade: ninguém é marcado, e a rodada do estudo continua valendo', async () => {
    const { r, avisos, noBanco } = await rodada([anuncio('1', '10')], { falhaNoEstado: true });
    expect(noBanco.has('1')).toBe(false);
    expect(noBanco.get('700')?.marcas).toEqual([]);
    expect(r.completa).toBe(true);
    expect(r.erros).toEqual([]);
    expect(r.detalhes).toMatchObject({ estado_lido_inteiro: false, parece_do_dono: 0 });
    expect(avisos.join()).toMatch(/ninguém marcado/);
  });

  it('o confirmado pelo portal entra no RN inteiro e não vira "parece"', async () => {
    const { r, noBanco } = await rodada([anuncio('5', '50'), ...imobiliaria], {
      doDono: [anuncio('5', '50')],
    });
    expect(FILTRO_DO_DONO).toBe('direto com proprietário');
    expect(noBanco.get('5')).toMatchObject({ marcas: [MARCA_DO_DONO], regiao_id: null });
    expect(r.detalhes).toMatchObject({ terrenos_do_dono: 1 });
    expect(ehRecusa(noBanco.get('5')!)).toBe(false);
  });
});
