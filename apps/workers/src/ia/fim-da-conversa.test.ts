import { describe, expect, it } from 'vitest';

import { esquemaDeSaida, promptVigente } from '@komune/prompts';

import { bancoFalso, type TabelasFalsas } from './banco-de-teste';
import { clienteDuble, fluxoDoEsquema, type OpcoesDoDuble } from './duble';
import type { ContextoDaIa } from './execucao';
import { falasDeAntes } from './fim-da-conversa';
import { tratarTrabalho } from './tarefas';

import type { LogFields, Logger } from '../lib/log';

/**
 * O FIM DA CONVERSA (IMOVA, 15/12/2026), A PARTE DO WORKER, SEM REDE.
 *
 * O que estes casos protegem: a IA julga uma vez a mensagem que a regra não sabe; o
 * julgamento volta ao banco com o modelo e a versão; mensagem já julgada ou já respondida
 * não chama o modelo; modelo que falha não grava nada (a mensagem segue pedindo resposta);
 * e fora da Imova nada roda.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CONTATO = '22222222-2222-4222-8222-222222222222';
const CONVERSA = '33333333-3333-4333-8333-333333333333';
const MENSAGEM = '44444444-4444-4444-8444-444444444444';
const PERFIL = '99999999-9999-4999-8999-999999999999';
const PAYLOAD = { purpose: 'julgar_despedida', mensagem_id: MENSAGEM, chave: 'julgar_despedida:x' };

function tabelas(): TabelasFalsas {
  return {
    ai_runs: [],
    tasks: [],
    organizations: [{ id: ORG, owner_id: PERFIL, name: 'Carla Mendes', phone_e164: '+5584988776655' }],
    contacts: [
      {
        id: CONTATO,
        full_name: 'Carla Mendes',
        first_name: 'Carla',
        phone_e164: '+5584988776655',
        email: null,
        instagram_handle: null,
      },
    ],
    profiles: [{ id: PERFIL, is_active: true, role: 'admin', created_at: '2026-01-01' }],
  };
}

function entradaNoBanco(extras: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    existe: true,
    julgar: true,
    conversation_id: CONVERSA,
    organization_id: ORG,
    contact_id: CONTATO,
    telefone: '+5584988776655',
    nome: 'Carla Mendes',
    mensagem: 'Nada não, já resolvi. Obrigado!',
    antes: [
      { quem: 'cliente', texto: 'Vocês têm sala no Brisa Mall?' },
      { quem: 'imova', texto: 'Temos sim! Quer que eu mande as fotos?' },
    ],
    ...extras,
  };
}

function montar(entrada: Record<string, unknown> = entradaNoBanco(), opcoesDoDuble: OpcoesDoDuble = {}) {
  const gravados: Record<string, unknown>[] = [];
  const banco = bancoFalso(tabelas(), {
    rpcs: {
      espera_julgar_entrada: () => entrada,
      espera_julgar_gravar: (argumentos) => {
        gravados.push(argumentos);
        return { ok: true };
      },
    },
  });
  const nada = (_msg: string, _campos?: LogFields): void => {};
  const logger: Logger = { debug: nada, info: nada, warn: nada, error: nada };
  const duble = clienteDuble(opcoesDoDuble);
  const contexto: ContextoDaIa = { cliente: banco.cliente, modelo: duble, logger, empresa: 'imova' };
  return { contexto, duble, gravados };
}

describe('o fim da conversa: o trabalho julgar_despedida', () => {
  it('o dublê reconhece o prompt pelo esquema', () => {
    expect(fluxoDoEsquema(esquemaDeSaida(promptVigente('fim-da-conversa')))).toBe('fim_conversa');
  });

  it('despedida: chama o modelo uma vez e grava "não pede resposta"', async () => {
    const { contexto, duble, gravados } = montar();
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ proposito: 'julgar_despedida', feito: true });
    expect(duble.chamadas).toEqual(['fim_conversa']);
    expect(gravados).toHaveLength(1);
    expect(gravados[0]).toMatchObject({
      p_mensagem_id: MENSAGEM,
      p_pede_resposta: false,
      p_prompt_version: 'fim-da-conversa@v1',
    });
    expect(typeof gravados[0]?.p_ai_run_id).toBe('number');
  });

  it('pedido: grava "pede resposta"', async () => {
    const { contexto, gravados } = montar(entradaNoBanco({ mensagem: 'Pode me passar o boleto por gentileza' }));
    await tratarTrabalho(contexto, PAYLOAD);
    expect(gravados[0]).toMatchObject({ p_pede_resposta: true });
  });

  it('já julgada, respondida, sumida ou sem texto: não chama o modelo', async () => {
    for (const extras of [{ julgar: false }, { existe: false }, { mensagem: '   ' }]) {
      const { contexto, duble, gravados } = montar(entradaNoBanco(extras));
      const r = await tratarTrabalho(contexto, PAYLOAD);
      expect(r.feito).toBe(false);
      expect(duble.chamadas).toEqual([]);
      expect(gravados).toEqual([]);
    }
  });

  it('o modelo falhou de vez: nada gravado, a mensagem segue pedindo resposta', async () => {
    const { contexto, gravados } = montar(entradaNoBanco(), { forcar: { fim_conversa: { outra: 'coisa' } } });
    const r = await tratarTrabalho(contexto, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'erro_do_modelo' });
    expect(gravados).toEqual([]);
  });

  it('fora da Imova: sai da fila sem chamar o modelo', async () => {
    const { contexto, duble } = montar();
    const r = await tratarTrabalho({ ...contexto, empresa: 'komune' }, PAYLOAD);
    expect(r).toMatchObject({ feito: false, motivo: 'fora_da_ia_da_empresa' });
    expect(duble.chamadas).toEqual([]);
  });
});

describe('as falas de antes', () => {
  it('cortam espaços, tiram as vazias e ficam nas 8 mais novas', () => {
    const muitas = Array.from({ length: 10 }, (_, i) => ({ quem: 'cliente' as const, texto: `fala ${i}` }));
    const falas = falasDeAntes([{ quem: 'imova', texto: '  ' }, ...muitas]);
    expect(falas).toHaveLength(8);
    expect(falas[0]?.texto).toBe('fala 2');
    expect(falasDeAntes(null)).toEqual([]);
  });
});
