import { describe, expect, it } from 'vitest';

import { esquemaDeSaida, promptVigente } from '@komune/prompts';

import { bancoFalso, type TabelasFalsas } from './banco-de-teste';
import { RecusaDoModeloError } from './cliente';
import { clienteDuble, fluxoDoEsquema, type OpcoesDoDuble } from './duble';
import type { ContextoDaIa } from './execucao';
import { atributosLigados, porqueDaConta } from './oportunidade';
import { tratarTrabalho } from './tarefas';

import type { LogFields, Logger } from '../lib/log';

/**
 * O AGENTE OPORTUNIDADES (IMOVA, 01/12/2026), A PARTE DO WORKER, SEM REDE.
 *
 * O que estes casos protegem: o que vale vai ao banco com o porquê e o "conferir"; o descarte
 * vai com o motivo e sem "conferir"; o porquê que a rede segura vira a conta; o "conferir"
 * segurado sai; o telefone do título não vai ao modelo; oportunidade já olhada, sem dados ou
 * fora da Imova não chama o modelo; orçamento esgotado e resposta ilegível deixam na fila;
 * recusa vira erro.
 */

const OPORT = '44444444-4444-4444-8444-444444444444';
const PAYLOAD = {
  purpose: 'avaliar_oportunidade',
  oportunidade_id: OPORT,
  chave: 'avaliar_oportunidade:x:1',
};

function entradaNoBanco(extras: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    existe: true,
    situacao: 'na_fila',
    anuncio: {
      fonte: 'Portal de anúncios',
      tipo: 'terreno',
      sub: 'terreno',
      subtipo: 'Terreno / Lote',
      titulo: 'Excelente terreno MURADO próximo à COOPHAB',
      area_util: null,
      area_total: 360,
      area_ref: 360,
      preco: 130000,
      m2: 361,
      bairro: 'Nova Parnamirim',
      cidade: 'Parnamirim',
      localidade: null,
      logradouro: null,
      atributos: { murado: true, esquina: false },
      conferido: false,
      visto_desde: '23/11',
    },
    regiao: { nome: 'Nova Parnamirim, Parnamirim', cidade: 'Parnamirim' },
    parecidos: {
      n: 13,
      mediana: 781,
      q1: 650,
      q3: 900,
      exemplos: [
        {
          area: 360,
          preco: 260000,
          m2: 722,
          bairro: 'Nova Parnamirim',
          cidade: 'Parnamirim',
          perto: 0,
        },
      ],
    },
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
      oportunidade_entrada: () => entrada,
      oportunidade_gravar: (argumentos) => {
        gravadas.push(argumentos);
        return {
          ok: true,
          situacao: argumentos.p_erro ? 'erro' : argumentos.p_vale ? 'aberta' : 'descartada_ia',
        };
      },
    },
  });
  const nada = (_msg: string, _campos?: LogFields): void => {};
  const avisos: { msg: string; campos?: LogFields }[] = [];
  const logger: Logger = {
    debug: nada,
    info: (msg, campos) => avisos.push({ msg, campos }),
    warn: nada,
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

const VALE = {
  vale: true,
  descarte: null,
  porque: 'Pede R$ 361 por m², 54% menos que a mediana dos 13 parecidos, e o terreno é murado.',
  conferir: 'Conferir se tem escritura e se o preço é do terreno inteiro.',
};

describe('o agente Oportunidades: o trabalho avaliar_oportunidade', () => {
  it('o dublê reconhece o prompt pelo esquema', () => {
    expect(fluxoDoEsquema(esquemaDeSaida(promptVigente('oportunidade-de-captacao')))).toBe(
      'oportunidade',
    );
  });

  it('vale: chama o modelo uma vez e manda o porquê e o "conferir"', async () => {
    const { contexto, duble, gravadas, pedidos } = montar(entradaNoBanco(), {
      forcar: { oportunidade: VALE },
    });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ proposito: 'avaliar_oportunidade', feito: true, motivo: 'aberta' });
    expect(duble.chamadas).toEqual(['oportunidade']);
    expect(gravadas[0]).toMatchObject({
      p_id: OPORT,
      p_vale: true,
      p_descarte: null,
      p_porque: VALE.porque,
      p_conferir: VALE.conferir,
      p_prompt_version: 'oportunidade-de-captacao@v1',
    });
    expect(typeof gravadas[0]?.p_ai_run_id).toBe('number');
    // O modelo lê o lugar e o que a fonte marcou como verdadeiro.
    expect(pedidos.join('')).toContain('lugar: Nova Parnamirim · Parnamirim');
    expect(pedidos.join('')).toContain('o que a fonte marca: murado');
  });

  it('o dublê, sem forçar, descarta o terreno de Macaíba', async () => {
    const entrada = entradaNoBanco();
    (entrada.anuncio as Record<string, unknown>).titulo =
      'Terreno residencial, Loteamento Brasil, Macaíba/RN';
    const { contexto, gravadas } = montar(entrada);
    await tratarTrabalho(contexto, PAYLOAD);
    expect(gravadas[0]).toMatchObject({
      p_vale: false,
      p_descarte: 'outro_municipio',
      p_conferir: null,
    });
  });

  it('o porquê com número inventado vira a conta; o "conferir" com telefone sai', async () => {
    const { contexto, gravadas, avisos } = montar(entradaNoBanco(), {
      forcar: {
        oportunidade: {
          ...VALE,
          porque: 'Pede 80% menos que os parecidos.',
          conferir: 'Ligar para o dono no 84 99812 3456.',
        },
      },
    });
    await tratarTrabalho(contexto, PAYLOAD);
    expect(gravadas[0]).toMatchObject({
      p_vale: true,
      p_porque: 'Pede R$ 361 por m², 54% menos que a mediana dos 13 parecidos (R$ 781 por m²).',
      p_conferir: null,
    });
    const aviso = avisos.find((a) => a.msg === 'o agente Oportunidades olhou um terreno');
    expect(aviso?.campos?.seguradas).toEqual([
      'porque:numero_fora_do_contexto',
      'conferir:telefone',
    ]);
  });

  it('descarte: com o motivo e sem "conferir", mesmo que a IA mande um', async () => {
    const { contexto, gravadas } = montar(entradaNoBanco(), {
      forcar: {
        oportunidade: {
          vale: false,
          descarte: 'gleba_ou_rural',
          porque: 'É uma gleba para incorporação.',
          conferir: 'x y z w v',
        },
      },
    });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: true, motivo: 'descartada_ia' });
    expect(gravadas[0]).toMatchObject({
      p_vale: false,
      p_descarte: 'gleba_ou_rural',
      p_conferir: null,
    });
  });

  it('o telefone no título não chega ao modelo', async () => {
    const entrada = entradaNoBanco();
    (entrada.anuncio as Record<string, unknown>).titulo =
      'Terreno murado, falar com o dono no 84 99812 3456';
    const { contexto, pedidos, gravadas } = montar(entrada, { forcar: { oportunidade: VALE } });
    await tratarTrabalho(contexto, PAYLOAD);
    expect(pedidos.join('')).not.toContain('99812');
    expect(gravadas[0]).toMatchObject({ p_vale: true });
  });

  it('já olhada, que não existe, ou fora da Imova: não chama o modelo', async () => {
    for (const extras of [{ situacao: 'aberta' }, { existe: false }]) {
      const { contexto, duble, gravadas } = montar(entradaNoBanco(extras));
      const r = await tratarTrabalho(contexto, PAYLOAD);
      expect(r.feito).toBe(false);
      expect(duble.chamadas).toEqual([]);
      expect(gravadas).toEqual([]);
    }
    const { contexto, duble } = montar();
    const r = await tratarTrabalho({ ...contexto, empresa: 'komune' }, PAYLOAD);
    expect(r.feito).toBe(false);
    expect(duble.chamadas).toEqual([]);
  });

  it('sem os parecidos: fica como erro, sem chamar o modelo', async () => {
    const { contexto, duble, gravadas } = montar(
      entradaNoBanco({ parecidos: { n: 0, mediana: null } }),
    );
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'sem_dados' });
    expect(duble.chamadas).toEqual([]);
    expect(gravadas[0]).toMatchObject({ p_erro: 'sem_dados' });
  });

  it('orçamento esgotado e resposta ilegível: nada vai ao banco (fica na fila)', async () => {
    const semOrcamento = montar(entradaNoBanco(), {}, false);
    expect(await tratarTrabalho(semOrcamento.contexto, PAYLOAD)).toMatchObject({
      feito: false,
      motivo: 'orcamento',
    });
    expect(semOrcamento.gravadas).toEqual([]);
    const ilegivel = montar(entradaNoBanco(), { forcar: { oportunidade: { outra: 'coisa' } } });
    expect(await tratarTrabalho(ilegivel.contexto, PAYLOAD)).toMatchObject({
      feito: false,
      motivo: 'resposta_ilegivel',
    });
    expect(ilegivel.gravadas).toEqual([]);
  });

  it('o modelo recusou: fica como erro', async () => {
    const uso = { entrada: 900, saida: 8, escritaDeCache: 0, leituraDeCache: 0 };
    const { contexto, gravadas } = montar(entradaNoBanco(), {
      falharCom: () => new RecusaDoModeloError('general_harms', uso, 'claude-sonnet-5-5'),
    });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'erro_do_modelo' });
    expect(gravadas[0]).toMatchObject({ p_erro: 'erro_do_modelo' });
  });
});

describe('as peças', () => {
  it('só os atributos verdadeiros, em palavras', () => {
    expect(
      atributosLigados({ frente_mar: true, esquina: false, murado: 'sim', lazer: true }),
    ).toEqual(['frente mar', 'lazer']);
    expect(atributosLigados(null)).toEqual([]);
  });

  it('a conta, quando a rede segura o porquê da IA', () => {
    expect(porqueDaConta(306, 692, 23)).toBe(
      'Pede R$ 306 por m², 56% menos que a mediana dos 23 parecidos (R$ 692 por m²).',
    );
  });
});
