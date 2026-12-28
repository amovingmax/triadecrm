import { describe, expect, it } from 'vitest';

import {
  buscarNoDirect,
  bytesDoTexto,
  esperaResposta,
  janelaFechaEm,
  linkSeguro,
  motivoParaNaoResponder,
  nomeNoDirect,
  ordenarDirect,
  passouDoPrazo,
  resumoDaMensagem,
  voltouAEscrever,
} from './regras';
import type { ConversaDoDirect } from './tipos';

const AGORA = new Date('2026-12-28T15:00:00-03:00');
const ha = (horas: number) => new Date(AGORA.getTime() - horas * 3_600_000).toISOString();

function conversa(p: Partial<ConversaDoDirect> = {}): ConversaDoDirect {
  return {
    id: 'c1',
    username: 'anabeatriz',
    nome: 'Ana Beatriz',
    atendente_id: null,
    ultima_em: ha(1),
    ultima_recebida_em: ha(1),
    resumo: 'Oi',
    resumo_nosso: false,
    nao_lidas: 1,
    nao_quer_em: null,
    ...p,
  };
}

describe('o direct do Instagram', () => {
  it('chama pelo nome, depois pelo @, e nunca fica em branco', () => {
    expect(nomeNoDirect({ nome: 'Ana Beatriz', username: 'ana' })).toBe('Ana Beatriz');
    expect(nomeNoDirect({ nome: '  ', username: 'ana' })).toBe('@ana');
    expect(nomeNoDirect({ nome: null, username: null })).toBe('Pessoa do Instagram');
  });

  it('a janela fecha 24 horas depois da última mensagem da pessoa', () => {
    expect(janelaFechaEm(conversa({ ultima_recebida_em: ha(23) }), AGORA)?.toISOString()).toBe(
      ha(-1),
    );
    expect(janelaFechaEm(conversa({ ultima_recebida_em: ha(24) }), AGORA)).toBeNull();
    expect(janelaFechaEm(conversa({ ultima_recebida_em: null }), AGORA)).toBeNull();
  });

  it('espera resposta só enquanto a última palavra é da pessoa e dá para responder', () => {
    expect(esperaResposta(conversa(), AGORA)).toBe(true);
    // Ler não tira a marca: só a resposta tira.
    expect(esperaResposta(conversa({ nao_lidas: 0 }), AGORA)).toBe(true);
    expect(esperaResposta(conversa({ resumo_nosso: true }), AGORA)).toBe(false);
    expect(esperaResposta(conversa({ nao_quer_em: ha(1) }), AGORA)).toBe(false);
    expect(esperaResposta(conversa({ ultima_recebida_em: ha(30) }), AGORA)).toBe(false);
    expect(passouDoPrazo(conversa({ ultima_recebida_em: ha(30) }), AGORA)).toBe(true);
    expect(passouDoPrazo(conversa({ ultima_recebida_em: ha(30), resumo_nosso: true }), AGORA)).toBe(
      false,
    );
  });

  it('quem espera vem primeiro, e depois a mais recente', () => {
    const lista = [
      conversa({ id: 'respondida', ultima_em: ha(0), resumo_nosso: true }),
      conversa({ id: 'espera-antiga', ultima_em: ha(5) }),
      conversa({ id: 'espera-nova', ultima_em: ha(2) }),
    ];
    expect(ordenarDirect(lista, AGORA).map((c) => c.id)).toEqual([
      'espera-nova',
      'espera-antiga',
      'respondida',
    ]);
  });

  it('acha por nome sem acento e pelo @', () => {
    const lista = [conversa({ id: 'a', nome: 'Júlia', username: 'ju.f' }), conversa({ id: 'b' })];
    expect(buscarNoDirect(lista, 'julia').map((c) => c.id)).toEqual(['a']);
    expect(buscarNoDirect(lista, '@JU.F').map((c) => c.id)).toEqual(['a']);
    expect(buscarNoDirect(lista, ' ')).toHaveLength(2);
  });

  it('diz por que não dá para responder', () => {
    expect(motivoParaNaoResponder(conversa(), AGORA)).toBeNull();
    expect(motivoParaNaoResponder(conversa({ ultima_recebida_em: ha(25) }), AGORA)).toBe(
      'janela_fechada',
    );
    expect(motivoParaNaoResponder(conversa({ nao_quer_em: ha(2) }), AGORA)).toBe(
      'pediu_para_parar',
    );
    expect(voltouAEscrever(conversa({ nao_quer_em: ha(2), ultima_recebida_em: ha(1) }))).toBe(true);
    expect(voltouAEscrever(conversa({ nao_quer_em: ha(1), ultima_recebida_em: ha(1) }))).toBe(
      false,
    );
  });

  it('conta o tamanho em bytes, como o Instagram', () => {
    expect(bytesDoTexto('não')).toBe(4);
  });

  it('resume a citada e só abre link https', () => {
    expect(resumoDaMensagem({ tipo: 'imagem', texto: null, apagada_em: null })).toBe('Foto');
    expect(resumoDaMensagem({ tipo: 'texto', texto: 'oi', apagada_em: ha(1) })).toBe(
      'Mensagem apagada',
    );
    expect(linkSeguro('javascript:alert(1)')).toBeNull();
    expect(linkSeguro('https://instagram.com/p/x')).toBe('https://instagram.com/p/x');
  });
});
