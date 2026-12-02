import { describe, expect, it } from 'vitest';

import { esquemaDeSaida, promptVigente } from '@komune/prompts';

import { bancoFalso, type TabelasFalsas } from './banco-de-teste';
import { RecusaDoModeloError } from './cliente';
import { clienteDuble, fluxoDoEsquema, type OpcoesDoDuble } from './duble';
import type { ContextoDaIa } from './execucao';
import { rotuloDoTipo } from './publico';
import { tratarTrabalho } from './tarefas';

import type { LogFields, Logger } from '../lib/log';

/**
 * A PROSPECÇÃO (IMOVA, 02/12/2026), A PARTE DO WORKER, SEM REDE.
 *
 * O que estes casos protegem: o público vai ao banco com quem combina, com o id de conversa de
 * verdade (o modelo só vê `c1`, `c2`...); id que o modelo inventa ou repete não entra; o texto
 * com número fora da entrada é segurado (o "quem compra" segurado vira erro e deixa o público
 * anterior; o "porque" de quem combina segurado tira a pessoa); o telefone de um resumo não vai
 * ao modelo; anúncio já feito, fora do ar ou fora da Imova não chama o modelo; orçamento
 * esgotado deixa na fila; recusa vira erro.
 */

const ANUNCIO = '55555555-5555-4555-8555-555555555555';
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const PAYLOAD = { purpose: 'montar_publico', anuncio_id: ANUNCIO, chave: 'montar_publico:x:1' };

function entradaNoBanco(extras: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    existe: true,
    situacao: 'na_fila',
    chave: 'abc123',
    anuncio: {
      codigo: 'TE0007',
      situacao: 'no_ar',
      tipo: 'terreno',
      negocio: 'venda',
      preco_venda: 334500,
      preco_aluguel: null,
      condominio: null,
      area_util: null,
      area_total: 446,
      quartos: null,
      suites: null,
      vagas: null,
      largura: null,
      comprimento: null,
      bairro: 'Pipa',
      cidade: 'Tibau do Sul',
      caracteristicas: [],
      titulo: 'Lote em Pipa',
      descricao: 'Lote plano, perto do centro.',
    },
    mercado: {
      regiao: 'Pipa, Tibau do Sul',
      n: 30,
      mediana_m2: 784,
      q1: 600,
      q3: 950,
      mediana_preco: 350000,
    },
    procura: { conversas: 0, leads: 0, compra: 0, aluguel: 0, mcmv: 0, perguntas: [], perfis: [] },
    base: [
      { conversation_id: C1, resumo: 'tipo: terreno; perguntou de: terreno em Pipa (placa)' },
      { conversation_id: C2, resumo: 'finalidade: aluguel; tipo: sala comercial' },
    ],
    ...extras,
  };
}

function montar(
  entrada: Record<string, unknown> = entradaNoBanco(),
  opcoesDoDuble: OpcoesDoDuble = {},
  podeGastar = true,
) {
  const gravadas: Record<string, unknown>[] = [];
  const tabelas: TabelasFalsas = { ai_runs: [], tasks: [] };
  const banco = bancoFalso(tabelas, {
    rpcs: {
      ...(podeGastar
        ? {}
        : { ia_pode_gastar: () => ({ pode: false, motivo: 'orcamento_esgotado' }) }),
      publico_entrada: () => entrada,
      publico_gravar: (argumentos) => {
        gravadas.push(argumentos);
        return argumentos.p_erro
          ? { ok: true, situacao: 'erro' }
          : {
              ok: true,
              situacao: 'pronto',
              combina: (argumentos.p_combina as unknown[]).length,
            };
      },
    },
  });
  const nada = (_msg: string, _campos?: LogFields): void => {};
  const avisos: { msg: string; campos?: LogFields }[] = [];
  const logger: Logger = {
    debug: nada,
    info: (msg, campos) => avisos.push({ msg, campos }),
    warn: (msg, campos) => avisos.push({ msg, campos }),
    error: nada,
  };
  const duble = clienteDuble(opcoesDoDuble);
  const pedidos: string[] = [];
  const conversar = duble.conversar.bind(duble);
  const contexto: ContextoDaIa = {
    cliente: banco.cliente,
    modelo: {
      ...duble,
      conversar: async (pedido) => {
        pedidos.push(JSON.stringify(pedido));
        return conversar(pedido);
      },
    },
    logger,
    empresa: 'imova',
  };
  return { contexto, duble, gravadas, avisos, pedidos };
}

const USO = { entrada: 900, saida: 8, escritaDeCache: 0, leituraDeCache: 0 };

const SAIDA = {
  quemCompra: 'Quem quer construir casa de praia em Pipa ou investir num lote.',
  finalidades: ['construir', 'investir'],
  pagamentos: ['a_vista'],
  porQue: 'Pede R$ 334.500, perto dos R$ 350 mil dos 30 parecidos de Pipa.',
  perguntas: 'Escritura e medidas.',
  ondeAchar: 'Portais e anúncio pago para quem se interessa por Pipa.',
  combina: [{ id: 'c1', porque: 'Procurava terreno em Pipa.' }],
};

describe('a Prospecção no worker', () => {
  it('o dublê reconhece o prompt da Prospecção', () => {
    expect(fluxoDoEsquema(esquemaDeSaida(promptVigente('publico-do-anuncio')))).toBe('publico');
  });

  it('grava o público e quem combina com o id da conversa de verdade', async () => {
    const t = montar(entradaNoBanco(), { forcar: { publico: SAIDA } });
    const r = await tratarTrabalho(t.contexto, PAYLOAD);
    expect(r).toMatchObject({ proposito: 'montar_publico', feito: true, motivo: 'pronto' });
    expect(t.gravadas[0]).toMatchObject({
      p_anuncio: ANUNCIO,
      p_chave: 'abc123',
      p_quem_compra: SAIDA.quemCompra,
      p_finalidades: ['construir', 'investir'],
      p_por_que: SAIDA.porQue,
      p_combina: [{ conversation_id: C1, porque: 'Procurava terreno em Pipa.' }],
    });
    // O modelo nunca vê o id da conversa.
    expect(t.pedidos.join('')).not.toContain(C1);
    expect(t.pedidos.join('')).toContain('[c1] tipo: terreno');
  });

  it('id inventado ou repetido não entra', async () => {
    const t = montar(entradaNoBanco(), {
      forcar: {
        publico: {
          ...SAIDA,
          combina: [
            { id: 'c9', porque: 'Procura terreno.' },
            { id: 'c1', porque: 'Procura terreno.' },
            { id: 'c1', porque: 'Procura terreno de novo.' },
          ],
        },
      },
    });
    await tratarTrabalho(t.contexto, PAYLOAD);
    expect(t.gravadas[0]!.p_combina).toEqual([{ conversation_id: C1, porque: 'Procura terreno.' }]);
  });

  it('o porquê de quem combina com número fora do resumo dele tira a pessoa', async () => {
    const t = montar(entradaNoBanco(), {
      forcar: {
        publico: { ...SAIDA, combina: [{ id: 'c1', porque: 'Pode pagar R$ 900 mil à vista.' }] },
      },
    });
    await tratarTrabalho(t.contexto, PAYLOAD);
    expect(t.gravadas[0]!.p_combina).toEqual([]);
  });

  it('texto com número inventado sai; o "quem compra" segurado vira erro e não grava público', async () => {
    const t1 = montar(entradaNoBanco(), {
      forcar: { publico: { ...SAIDA, porQue: 'Vai valer R$ 500 mil em dois anos.' } },
    });
    await tratarTrabalho(t1.contexto, PAYLOAD);
    expect(t1.gravadas[0]).toMatchObject({ p_por_que: null, p_quem_compra: SAIDA.quemCompra });

    const t2 = montar(entradaNoBanco(), {
      forcar: { publico: { ...SAIDA, quemCompra: 'Ligue para 84 99999-1234 e ofereça.' } },
    });
    const r = await tratarTrabalho(t2.contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'texto_segurado' });
    expect(t2.gravadas[0]).toMatchObject({ p_erro: 'texto_segurado' });
    expect(t2.gravadas[0]!.p_quem_compra).toBeUndefined();
  });

  it('o telefone num resumo da base não vai ao modelo', async () => {
    const t = montar(
      entradaNoBanco({
        base: [{ conversation_id: C1, resumo: 'quer terreno; me liga 84 99999-1234' }],
      }),
      { forcar: { publico: { ...SAIDA, combina: [] } } },
    );
    await tratarTrabalho(t.contexto, PAYLOAD);
    expect(t.pedidos.join('')).not.toContain('99999');
    expect(t.gravadas[0]).toMatchObject({ p_quem_compra: SAIDA.quemCompra });
  });

  it('preço e área colados num resumo ("1.700.000, 450") não travam a chamada', async () => {
    const t = montar(
      entradaNoBanco({
        base: [
          { conversation_id: C1, resumo: 'perguntou de: Imóvel anunciado por R$ 1.700.000, 450m2' },
        ],
      }),
      { forcar: { publico: { ...SAIDA, combina: [] } } },
    );
    const r = await tratarTrabalho(t.contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: true, motivo: 'pronto' });
    expect(t.duble.chamadas).toEqual(['publico']);
  });

  it('já feito, fora do ar e fora da Imova não chamam o modelo', async () => {
    const t1 = montar(entradaNoBanco({ situacao: 'pronto' }));
    expect(await tratarTrabalho(t1.contexto, PAYLOAD)).toMatchObject({ motivo: 'ja_feito' });
    expect(t1.duble.chamadas).toHaveLength(0);

    const t2 = montar(
      entradaNoBanco({ anuncio: { ...(entradaNoBanco().anuncio as object), situacao: 'pausado' } }),
    );
    expect(await tratarTrabalho(t2.contexto, PAYLOAD)).toMatchObject({ motivo: 'fora_do_ar' });
    expect(t2.gravadas[0]).toMatchObject({ p_erro: 'fora_do_ar' });
    expect(t2.duble.chamadas).toHaveLength(0);

    const t3 = montar();
    const r = await tratarTrabalho({ ...t3.contexto, empresa: 'komune' }, PAYLOAD);
    expect(r).toMatchObject({ feito: false });
    expect(t3.duble.chamadas).toHaveLength(0);
  });

  it('orçamento esgotado deixa na fila; recusa do modelo vira erro', async () => {
    const t1 = montar(entradaNoBanco(), {}, false);
    expect(await tratarTrabalho(t1.contexto, PAYLOAD)).toMatchObject({ motivo: 'orcamento' });
    expect(t1.gravadas).toHaveLength(0);

    const t2 = montar(entradaNoBanco(), {
      falharCom: () => new RecusaDoModeloError('general_harms', USO, 'claude-sonnet-5-5'),
    });
    expect(await tratarTrabalho(t2.contexto, PAYLOAD)).toMatchObject({ motivo: 'erro_do_modelo' });
    expect(t2.gravadas[0]).toMatchObject({ p_erro: 'erro_do_modelo' });
  });

  it('o tipo do anúncio vai ao modelo como palavra', () => {
    expect(rotuloDoTipo('sala_comercial')).toBe('sala comercial');
    expect(rotuloDoTipo(null)).toBe('imóvel');
  });
});
