import { describe, expect, it } from 'vitest';

import { esquemaDeSaida, promptVigente } from '@komune/prompts';

import { bancoFalso, type TabelasFalsas } from './banco-de-teste';
import {
  type BuscarPagina,
  carregarCompradoras,
  filtrarEGrupar,
  telefoneDaReceita,
} from './compradoras';
import { clienteDuble, fluxoDoEsquema } from './duble';
import type { ContextoDaIa } from './execucao';
import { conferirRoteiro, montarEntradaDoRoteiro } from './roteiro';
import { tratarTrabalho } from './tarefas';

import type { LogFields, Logger } from '../lib/log';

/**
 * A PROSPECÇÃO, ETAPA 2 (IMOVA, 02/12/2026), A PARTE DO WORKER, SEM REDE.
 *
 * O que estes casos protegem: da Receita só entram as ativas da Grande Natal com a atividade
 * principal, sem MEI e sem empresário individual; os sócios nunca passam; a mesma raiz de CNPJ
 * e o mesmo telefone juntam o grupo, mas o telefone de muitas raízes (contador) não; a carga
 * grava em partes e fecha; a leitura que falha fecha como erro; o roteiro é gravado, e o número
 * inventado é segurado.
 */

const empresa = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  cnpj: '11111111000101',
  situacao_cadastral: 2,
  cnae_fiscal: 4110700,
  municipio: 'NATAL',
  opcao_pelo_mei: null,
  natureza_juridica: 'Sociedade Empresária Limitada',
  razao_social: 'RESIDENCIAL TESTE SPE LTDA',
  nome_fantasia: 'RESIDENCIAL TESTE',
  bairro: 'CAPIM MACIO',
  porte: 'DEMAIS',
  capital_social: 2000000,
  data_inicio_atividade: '2024-03-01',
  ddd_telefone_1: '8432061822',
  qsa: [{ nome_socio: 'FULANO DE TAL', cnpj_cpf_do_socio: '***123456**' }],
  ...o,
});

describe('o que entra da Receita', () => {
  it('só ativa, da Grande Natal, com a atividade principal, sem MEI nem empresário individual', () => {
    const r = filtrarEGrupar([
      empresa(),
      empresa({ cnpj: '22222222000101', situacao_cadastral: 8 }),
      empresa({ cnpj: '33333333000101', municipio: 'MOSSORO' }),
      empresa({
        cnpj: '44444444000101',
        cnae_fiscal: 4120400,
        municipio: 'São Gonçalo do Amarante',
      }),
      empresa({ cnpj: '55555555000101', cnae_fiscal: 4744099 }),
      empresa({ cnpj: '66666666000101', opcao_pelo_mei: true }),
      empresa({ cnpj: '77777777000101', natureza_juridica: 'Empresário (Individual)' }),
    ]);
    expect(r.map((e) => e.cnpj)).toEqual(['11111111000101', '44444444000101']);
    expect(r[1]!.municipio).toBe('SAO GONCALO DO AMARANTE');
  });

  it('os sócios nunca passam', () => {
    const r = filtrarEGrupar([empresa()]);
    expect(JSON.stringify(r)).not.toContain('FULANO');
    expect(JSON.stringify(r)).not.toContain('qsa');
  });

  it('o telefone vira E.164; o que não é telefone do Brasil, nulo', () => {
    expect(telefoneDaReceita('8432061822')).toBe('+558432061822');
    expect(telefoneDaReceita('84999112233')).toBe('+5584999112233');
    expect(telefoneDaReceita('123')).toBeNull();
    expect(telefoneDaReceita(undefined)).toBeNull();
  });

  it('a mesma raiz e o mesmo telefone juntam o grupo; o telefone de contador, não', () => {
    const contador = '8433330000';
    const r = filtrarEGrupar([
      empresa({ cnpj: '10000000000101', ddd_telefone_1: '8411110000' }),
      empresa({ cnpj: '10000000000202', ddd_telefone_1: '' }),
      empresa({ cnpj: '20000000000101', ddd_telefone_1: '8411110000' }),
      ...Array.from({ length: 9 }, (_, i) =>
        empresa({ cnpj: `3${i}000000000101`, ddd_telefone_1: contador }),
      ),
    ]);
    const grupo = (cnpj: string) => r.find((e) => e.cnpj === cnpj)!.grupo;
    expect(grupo('10000000000101')).toBe('g10000000');
    expect(grupo('10000000000202')).toBe('g10000000');
    expect(grupo('20000000000101')).toBe('g10000000');
    expect(grupo('30000000000101')).not.toBe(grupo('31000000000101'));
  });
});

function montar(buscar: BuscarPagina) {
  const chamadas: { funcao: string; argumentos: Record<string, unknown> }[] = [];
  const tabelas: TabelasFalsas = { ai_runs: [], tasks: [] };
  const banco = bancoFalso(tabelas, {
    rpcs: {
      compradoras_gravar: (argumentos) => {
        chamadas.push({ funcao: 'gravar', argumentos });
        return { ok: true, gravadas: (argumentos.p_lote as unknown[]).length };
      },
      compradoras_fechar: (argumentos) => {
        chamadas.push({ funcao: 'fechar', argumentos });
        return { ok: true, situacao: argumentos.p_ok ? 'ok' : 'erro' };
      },
    },
  });
  const nada = (_m: string, _c?: LogFields): void => {};
  const logger: Logger = { debug: nada, info: nada, warn: nada, error: nada };
  const contexto: ContextoDaIa = {
    cliente: banco.cliente,
    modelo: clienteDuble(),
    logger,
    empresa: 'imova',
  };
  return { contexto, chamadas, buscar };
}

const CARGA = { purpose: 'carregar_compradoras', carga_id: '66666666-6666-4666-8666-666666666666' };

describe('a carga', () => {
  it('lê as páginas das duas atividades, grava em partes de 400 e fecha', async () => {
    const paginas: string[] = [];
    const buscar: BuscarPagina = async (cnae, cursor) => {
      paginas.push(`${cnae}:${cursor ?? '-'}`);
      if (cnae === 4110700 && cursor === null) {
        return {
          data: Array.from({ length: 500 }, (_, i) =>
            empresa({ cnpj: `${String(10000000 + i)}000101` }),
          ),
          cursor: 'c2',
        };
      }
      return { data: [empresa({ cnpj: '99999999000101', cnae_fiscal: 4120400 })], cursor: null };
    };
    const t = montar(buscar);
    const r = await carregarCompradoras(t.contexto, CARGA, { buscar, pausaMs: 0 });
    expect(paginas).toEqual(['4110700:-', '4110700:c2', '4120400:-']);
    expect(
      t.chamadas
        .filter((c) => c.funcao === 'gravar')
        .map((c) => (c.argumentos.p_lote as unknown[]).length),
    ).toEqual([400, 101]);
    expect(t.chamadas.at(-1)).toMatchObject({ funcao: 'fechar', argumentos: { p_ok: true } });
    expect(r).toMatchObject({ feito: true, motivo: 'ok' });
  });

  it('a leitura que falha fecha a carga como erro, sem gravar nada', async () => {
    const buscar: BuscarPagina = async () => {
      throw new Error('Minha Receita respondeu 503');
    };
    const t = montar(buscar);
    const r = await carregarCompradoras(t.contexto, CARGA, { buscar, pausaMs: 0 });
    expect(r).toMatchObject({ feito: false, motivo: 'leitura_falhou' });
    expect(t.chamadas).toEqual([
      {
        funcao: 'fechar',
        argumentos: { p_carga: CARGA.carga_id, p_ok: false, p_erro: 'Minha Receita respondeu 503' },
      },
    ]);
  });

  it('fora da Imova não lê nada', async () => {
    let leu = false;
    const buscar: BuscarPagina = async () => {
      leu = true;
      return { data: [], cursor: null };
    };
    const t = montar(buscar);
    const r = await carregarCompradoras({ ...t.contexto, empresa: 'komune' }, CARGA, { buscar });
    expect(r).toMatchObject({ feito: false, motivo: 'so_na_imova' });
    expect(leu).toBe(false);
  });
});

describe('o roteiro', () => {
  it('o dublê reconhece o prompt do roteiro', () => {
    expect(fluxoDoEsquema(esquemaDeSaida(promptVigente('roteiro-do-terreno')))).toBe('roteiro');
  });

  const ANUNCIO = '77777777-7777-4777-8777-777777777777';
  const ENTRADA = {
    existe: true,
    situacao: 'na_fila',
    chave: 'abc',
    anuncio: {
      codigo: 'TE0901',
      situacao: 'no_ar',
      preco_venda: 5500000,
      area_total: 3000,
      largura: null,
      comprimento: null,
      bairro: 'Capim Macio',
      cidade: 'Natal',
      caracteristicas: [],
      titulo: 'Terreno de 3.000 m²',
      descricao: 'Plano, em frente à praça.',
    },
    publico: { quem_compra: 'Construtora ou incorporadora.', por_que: null, perguntas: null },
    mercado: { regiao: 'Capim Macio, Natal', n: 9, mediana_m2: 1700, mediana_preco: 3400000 },
  };

  it('grava o roteiro pelo banco', async () => {
    const gravadas: Record<string, unknown>[] = [];
    const tabelas: TabelasFalsas = { ai_runs: [], tasks: [] };
    const banco = bancoFalso(tabelas, {
      rpcs: {
        roteiro_entrada: () => ENTRADA,
        roteiro_gravar: (a) => {
          gravadas.push(a);
          return { ok: true, situacao: 'pronto' };
        },
      },
    });
    const nada = (_m: string, _c?: LogFields): void => {};
    const contexto: ContextoDaIa = {
      cliente: banco.cliente,
      modelo: clienteDuble(),
      logger: { debug: nada, info: nada, warn: nada, error: nada },
      empresa: 'imova',
    };
    const r = await tratarTrabalho(contexto, { purpose: 'montar_roteiro', anuncio_id: ANUNCIO });
    expect(r).toMatchObject({ proposito: 'montar_roteiro', feito: true, motivo: 'pronto' });
    expect(gravadas[0]).toMatchObject({ p_anuncio: ANUNCIO, p_chave: 'abc' });
    expect(String(gravadas[0]!.p_apresentacao)).toContain('Imova');
  });

  it('a rede: o preço e o m² valem; número inventado sai, linha a linha', () => {
    const e = montarEntradaDoRoteiro(ANUNCIO, ENTRADA as never)!;
    const c = conferirRoteiro(e, {
      apresentacao: 'Aqui é [seu nome], da Imova Imobiliária, de Natal.',
      oQueContar: '- São 3.000 m² em Capim Macio.\n- O preço é R$ 5,5 milhões, R$ 1.833 por m².',
      perguntas: '- Vocês procuram terreno?\n- Dá para fazer 120 apartamentos?',
      seDisserNao: 'Posso mandar a ficha do terreno por e-mail?',
    });
    expect(c.oQueContar).toContain('5,5 milhões');
    expect(c.perguntas).toBeNull();
    expect(c.seguradas).toEqual(['perguntas:numero_fora_do_contexto']);
  });
});
