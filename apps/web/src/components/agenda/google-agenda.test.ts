import { describe, expect, it } from 'vitest';

import {
  FRASES_DA_VOLTA,
  fraseDoGoogle,
  lerEstadoDoGoogle,
  lerResultado,
  precisaDeAtencao,
  type EstadoDoGoogle,
} from './google-agenda';

const ligada = (campos: object = {}) =>
  lerEstadoDoGoogle({
    ligada: true,
    email: 'ana@gmail.com',
    alcance: 'todos',
    parada: null,
    com_erro: false,
    copiados: 3,
    pendentes: 0,
    ...campos,
  }) as Extract<EstadoDoGoogle, { ligada: true }>;

describe('o Google Agenda da própria pessoa', () => {
  it('sem ligação, ou com resposta estranha, é "não conectado"', () => {
    expect(lerEstadoDoGoogle({ ligada: false })).toEqual({ ligada: false });
    expect(lerEstadoDoGoogle(null)).toEqual({ ligada: false });
    expect(precisaDeAtencao(null)).toBe(false);
  });

  it('diz uma frase só, e a que pede ação vem primeiro', () => {
    expect(fraseDoGoogle(ligada())).toBe('Em dia: 3 compromissos daqui para frente.');
    expect(fraseDoGoogle(ligada({ copiados: 1 }))).toContain('1 compromisso daqui');
    expect(fraseDoGoogle(ligada({ copiados: 0 }))).toContain('Nada marcado');
    expect(fraseDoGoogle(ligada({ pendentes: 2 }))).toContain('Copiando');
    expect(fraseDoGoogle(ligada({ pendentes: 2, com_erro: true }))).toContain('recusando');
    expect(fraseDoGoogle(ligada({ com_erro: true, parada: 'acesso_revogado' }))).toContain(
      'ana@gmail.com',
    );
    expect(fraseDoGoogle(ligada({ parada: 'agenda_apagada' }))).toContain('Conecte de novo');
  });

  it('marca o botão de ajustes só quando a cópia parou ou está sendo recusada', () => {
    expect(precisaDeAtencao(ligada({ pendentes: 5 }))).toBe(false);
    expect(precisaDeAtencao(ligada({ com_erro: true }))).toBe(true);
    expect(precisaDeAtencao(ligada({ parada: 'agenda_apagada' }))).toBe(true);
  });

  it('a volta do Google só aceita os resultados conhecidos', () => {
    expect(lerResultado('ligada')).toBe('ligada');
    expect(lerResultado('<script>')).toBeNull();
    expect(lerResultado(['ligada'])).toBeNull();
    expect(Object.keys(FRASES_DA_VOLTA)).toHaveLength(5);
  });
});
