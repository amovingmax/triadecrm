import { describe, expect, it } from 'vitest';

import { escolherFio, numerosDaFicha } from './numeros-da-ficha';

const beatriz = {
  id: 'b7411',
  peer_phone_e164: '+5584999997411',
  peer_nome: 'Beatriz',
  arquivada_em: '2026-12-14T20:30:00Z',
  last_message_at: '2026-12-08T13:42:03Z',
};
const turismar = {
  id: 't7706',
  peer_phone_e164: '+5584999997706',
  peer_nome: 'Turismar Natal',
  arquivada_em: null,
  last_message_at: '2026-12-08T11:05:27Z',
};

describe('escolherFio (o número em foco da ficha)', () => {
  it('sem pedido, é o da mensagem mais recente (como antes)', () => {
    expect(escolherFio([turismar, beatriz], null)?.id).toBe('b7411');
  });

  it('com pedido (o aviso da Turismar), é o pedido, mesmo sendo o mais antigo', () => {
    expect(escolherFio([beatriz, turismar], 't7706')?.id).toBe('t7706');
  });

  it('pedido de outra ficha não vale: volta ao mais recente', () => {
    expect(escolherFio([beatriz, turismar], 'outro')?.id).toBe('b7411');
  });

  it('sem números, nenhum', () => {
    expect(escolherFio([], 't7706')).toBeNull();
  });
});

describe('numerosDaFicha (a fileira de números)', () => {
  it('um número só: nada a escolher', () => {
    expect(numerosDaFicha([beatriz])).toEqual([]);
  });

  it('dois números: nome do WhatsApp e o fim do número, o mais recente primeiro', () => {
    expect(numerosDaFicha([turismar, beatriz])).toEqual([
      { id: 'b7411', rotulo: 'Beatriz · …7411', concluida: true },
      { id: 't7706', rotulo: 'Turismar Natal · …7706', concluida: false },
    ]);
  });

  it('sem nome do WhatsApp, só o fim do número (nunca o número inteiro)', () => {
    const [primeiro] = numerosDaFicha([{ ...beatriz, peer_nome: '  ' }, turismar]);
    expect(primeiro?.rotulo).toBe('…7411');
  });
});
