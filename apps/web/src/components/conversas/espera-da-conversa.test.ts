import { describe, expect, it } from 'vitest';

import { chaveDaEsperaDaConversa, rotuloDaEspera } from './espera-da-conversa';

// "Esperando a gente" de verdade (09/12/2026).

describe('rotuloDaEspera', () => {
  it('na Imova, "esperando a gente" só quando o banco diz que o cliente espera', () => {
    expect(rotuloDaEspera('aguardando_nos', '2026-12-01T12:00:19Z', true)).toBe('esperando a gente');
    expect(rotuloDaEspera('aguardando_parceiro', '2026-12-01T12:00:19Z', true)).toBe('esperando a gente');
  });
  it('na Imova, a coluna velha sozinha não diz nada', () => {
    expect(rotuloDaEspera('aguardando_nos', null, true)).toBeNull();
    expect(rotuloDaEspera('aguardando_parceiro', null, true)).toBeNull();
  });
  it('resolvida continua resolvida', () => {
    expect(rotuloDaEspera('resolvida', null, true)).toBe('resolvida');
  });
  it('na KOMUNE, o rótulo da coluna, como antes', () => {
    expect(rotuloDaEspera('aguardando_nos', null, false)).toBe('esperando a gente');
    expect(rotuloDaEspera('aguardando_parceiro', null, false)).toBe('esperando o parceiro');
  });
  it('a chave cai junto com a lista de conversas', () => {
    expect(chaveDaEsperaDaConversa('c1')[0]).toBe('conversas');
  });
});
