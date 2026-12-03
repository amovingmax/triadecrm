import { describe, expect, it } from 'vitest';

import type { EnvioDoLote, ItemDoEnvio } from './dados';
import { resumoDoLote, separacaoDoItem, separacaoInicial, separar } from './separar';

const AGORA = new Date('2026-12-03T15:00:00-03:00').getTime();

function item(conversa: string, p: Partial<ItemDoEnvio> = {}): ItemDoEnvio {
  return {
    conversa,
    jeito: 'texto',
    status: 'enviada',
    motivo: null,
    enviada_em: null,
    modelo_em: null,
    respondeu_em: null,
    leu: false,
    respondeu_ao_texto: false,
    ...p,
  };
}

function envio(itens: ItemDoEnvio[], p: Partial<EnvioDoLote> = {}): EnvioDoLote {
  return {
    id: 'e1',
    texto: 'Oi',
    modelo: null,
    depois: 'ia',
    status: 'concluido',
    motivo_parada: null,
    proximo_em: new Date(AGORA).toISOString(),
    criado_em: new Date(AGORA - 2 * 3_600_000).toISOString(),
    criado_por: 'Gil',
    itens,
    ...p,
  };
}

describe('separacaoDoItem', () => {
  it('resposta ao modelo ou ao texto é resposta', () => {
    expect(separacaoDoItem(item('a', { respondeu_ao_texto: true }))).toBe('responderam');
    expect(
      separacaoDoItem(item('a', { status: 'respondeu', respondeu_em: '2026-12-03T12:00:00Z' })),
    ).toBe('responderam');
  });
  it('recebeu e não respondeu, na fila, não recebeu', () => {
    expect(separacaoDoItem(item('a', { leu: true }))).toBe('sem');
    expect(separacaoDoItem(item('a', { status: 'esperando', jeito: 'modelo' }))).toBe('sem');
    expect(separacaoDoItem(item('a', { status: 'pendente' }))).toBe('fila');
    expect(separacaoDoItem(item('a', { status: 'pulada', motivo: 'pediu_para_sair' }))).toBe('nao');
    expect(separacaoDoItem(undefined)).toBe('nao');
  });
});

describe('separar', () => {
  it('sem mensagem, só todos', () => {
    const s = separar(['a', 'b'], null);
    expect(s.todos).toEqual(['a', 'b']);
    expect(s.responderam).toEqual([]);
    expect(separacaoInicial(s)).toBe('todos');
  });
  it('quem entrou depois não recebeu; quem saiu do lote e recebeu continua em todos', () => {
    const e = envio([
      item('a', { respondeu_ao_texto: true }),
      item('b'),
      item('x', { status: 'pendente' }),
    ]);
    const s = separar(['a', 'b', 'c'], e);
    expect(s.todos).toEqual(['a', 'b', 'c', 'x']);
    expect(s.responderam).toEqual(['a']);
    expect(s.sem).toEqual(['b']);
    expect(s.fila).toEqual(['x']);
    expect(s.nao).toEqual(['c']);
    expect(separacaoInicial(s)).toBe('responderam');
  });
});

describe('resumoDoLote', () => {
  it('diz quantos, quando e quantos responderam', () => {
    expect(resumoDoLote(1, null, AGORA)).toBe('1 cliente · nenhuma mensagem ainda');
    expect(resumoDoLote(6, envio([], { status: 'enviando' }), AGORA)).toBe(
      '6 clientes · mensagem saindo',
    );
    expect(resumoDoLote(6, envio([item('a', { respondeu_ao_texto: true })]), AGORA)).toBe(
      '6 clientes · mensagem há 2 h · 1 respondeu',
    );
  });
});
