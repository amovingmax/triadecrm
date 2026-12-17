import { describe, expect, it } from 'vitest';

import type { ConversoesDaMeta, ConversoesDoAnuncio } from '@/components/relatorios/dados-vende';

import { devolvidoDoAnuncio, faixaDoDevolvido } from './devolvido';

const linha = (c: Partial<ConversoesDoAnuncio> = {}): ConversoesDoAnuncio => ({
  anuncio_id: '52601390294491',
  visitas: 0,
  fechados: 0,
  enviados: 0,
  na_fila: 0,
  recusados: 0,
  vencidos: 0,
  ...c,
});
const resumo = (r: Partial<ConversoesDaMeta> = {}): ConversoesDaMeta => ({
  ligado: false,
  pronto: false,
  em_teste: false,
  anuncios: [],
  ultima_recusa: null,
  ...r,
});

describe('faixaDoDevolvido', () => {
  it('desligada e vazia: diz o que falta e que guarda', () => {
    const f = faixaDoDevolvido(resumo());
    expect(f.titulo).toBe('Devolver à Meta: desligado');
    expect(f.tom).toBe('desligado');
    expect(f.texto).toContain('falta ligar a chave da Meta');
    expect(f.texto).toContain('fica guardado para mandar');
    expect(f.alerta).toBeNull();
  });

  it('desligada com avisos esperando: conta quantos', () => {
    const f = faixaDoDevolvido(resumo({ anuncios: [linha({ visitas: 2, na_fila: 2 })] }));
    expect(f.texto).toContain('2 avisos guardados para mandar');
  });

  it('ligada sem o conjunto de dados continua desligada', () => {
    expect(faixaDoDevolvido(resumo({ ligado: true, pronto: false })).titulo).toBe('Devolver à Meta: desligado');
  });

  it('ligada: conta visitas, fechados e aceitos', () => {
    const f = faixaDoDevolvido(
      resumo({
        ligado: true,
        pronto: true,
        anuncios: [linha({ visitas: 2, fechados: 1, enviados: 2, na_fila: 1 }), linha({ anuncio_id: 'x', visitas: 1, enviados: 1 })],
      }),
    );
    expect(f.titulo).toBe('Devolver à Meta: ligado');
    expect(f.tom).toBe('ligado');
    expect(f.texto).toContain('3 visitas marcadas e 1 negócio fechado, 3 aceitos pela Meta.');
    expect(f.texto).toContain('1 aviso saindo agora.');
  });

  it('em teste: avisa que não conta para os anúncios', () => {
    expect(faixaDoDevolvido(resumo({ ligado: true, pronto: true, em_teste: true })).texto).toContain('Testar eventos');
  });

  it('recusa e vencidos viram alerta', () => {
    const f = faixaDoDevolvido(
      resumo({
        ligado: true,
        pronto: true,
        anuncios: [linha({ visitas: 1, fechados: 1, recusados: 1, vencidos: 1 })],
        ultima_recusa: { em: '2026-12-17T15:00:00-03:00', evento: 'Purchase', motivo: 'Invalid parameter' },
      }),
    );
    expect(f.tom).toBe('alerta');
    expect(f.alerta).toBe(
      'A Meta recusou o aviso de negócio fechado em 17/12: “Invalid parameter”. 1 aviso passou de 7 dias sem sair e a Meta não aceita mais.',
    );
  });
});

describe('devolvidoDoAnuncio', () => {
  it('nada para dizer: nulo', () => {
    expect(devolvidoDoAnuncio(undefined)).toBeNull();
    expect(devolvidoDoAnuncio(linha())).toBeNull();
  });

  it('esperando', () => {
    expect(devolvidoDoAnuncio(linha({ visitas: 1, na_fila: 1 }))).toBe('1 visita marcada · 1 esperando');
  });

  it('tudo aceito', () => {
    expect(devolvidoDoAnuncio(linha({ visitas: 2, fechados: 1, enviados: 3 }))).toBe(
      '2 visitas marcadas e 1 negócio fechado · aceitos pela Meta',
    );
  });

  it('recusado e vencido', () => {
    expect(devolvidoDoAnuncio(linha({ visitas: 1, fechados: 1, recusados: 1, vencidos: 1 }))).toBe(
      '1 visita marcada e 1 negócio fechado · 1 recusado · 1 vencido',
    );
  });
});
