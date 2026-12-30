import { describe, expect, it } from 'vitest';

import {
  emAndamento,
  fraseDoGoogle,
  lerEstadoDoGoogle,
  linkParaAdicionar,
  precisaDeAtencao,
  rotuloDoBotao,
  type EstadoDoGoogle,
} from './google-agenda';

const ligada = (campos: object = {}) =>
  lerEstadoDoGoogle({
    ligada: true,
    email: 'ana@gmail.com',
    alcance: 'todos',
    calendario: 'cal-1',
    com_erro: false,
    copiados: 3,
    pendentes: 0,
    ...campos,
  }) as Extract<EstadoDoGoogle, { ligada: true }>;

describe('o Google Agenda da própria pessoa', () => {
  it('sem ligação, sugere o e-mail do login; resposta estranha é "não conectado"', () => {
    expect(lerEstadoDoGoogle({ ligada: false, sugestao: 'ana@gmail.com' })).toEqual({
      ligada: false,
      sugestao: 'ana@gmail.com',
    });
    expect(lerEstadoDoGoogle(null)).toEqual({ ligada: false, sugestao: '' });
    expect(precisaDeAtencao(null)).toBe(false);
  });

  it('diz uma frase só, e a que pede ação vem primeiro', () => {
    expect(fraseDoGoogle(ligada())).toBe('Em dia: 3 compromissos daqui para frente.');
    expect(fraseDoGoogle(ligada({ copiados: 1 }))).toContain('1 compromisso daqui');
    expect(fraseDoGoogle(ligada({ copiados: 0 }))).toContain('Nada marcado');
    expect(fraseDoGoogle(ligada({ pendentes: 2 }))).toContain('Copiando');
    expect(fraseDoGoogle(ligada({ calendario: null, pendentes: 2 }))).toContain('Criando');
    expect(fraseDoGoogle(ligada({ pendentes: 2, com_erro: true }))).toContain('recusando');
    expect(fraseDoGoogle(ligada({ calendario: null, com_erro: true }))).toContain('Confira');
  });

  it('continua perguntando enquanto o robô trabalha, e só marca o botão quando há recusa', () => {
    expect(emAndamento(ligada({ calendario: null }))).toBe(true);
    expect(emAndamento(ligada({ pendentes: 5 }))).toBe(true);
    expect(emAndamento(ligada())).toBe(false);
    expect(precisaDeAtencao(ligada({ pendentes: 5 }))).toBe(false);
    expect(precisaDeAtencao(ligada({ com_erro: true }))).toBe(true);
  });

  it('o botão do topo convida quem não ligou e diz como está a quem ligou', () => {
    expect(rotuloDoBotao(lerEstadoDoGoogle({ ligada: false }))).toBe('Conectar meu Google Agenda');
    expect(rotuloDoBotao(ligada({ calendario: null }))).toBe('Criando no seu Google');
    expect(rotuloDoBotao(ligada({ pendentes: 2 }))).toBe('Google Agenda conectado');
    expect(rotuloDoBotao(ligada({ calendario: null, com_erro: true }))).toContain('atenção');
  });

  it('o link leva a agenda certa, na conta certa', () => {
    const u = new URL(linkParaAdicionar('abc123@group.calendar.google.com', 'ana+x@gmail.com'));
    expect(u.origin).toBe('https://calendar.google.com');
    expect(atob(u.searchParams.get('cid')!)).toBe('abc123@group.calendar.google.com');
    expect(u.searchParams.get('authuser')).toBe('ana+x@gmail.com');
  });
});
