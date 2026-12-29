import { describe, expect, it } from 'vitest';

import {
  fraseDoInterruptorDoComoFoi,
  fraseDoModeloDoComoFoi,
  lerPainelDoComoFoi,
  resumoDoComoFoi,
} from './como-foi-da-visita';

/** A pergunta ao cliente depois da visita (29/12/2026, só na Imova). */

const DO_BANCO = {
  ok: true,
  ligado: true,
  horas_depois: 2,
  modelo: {
    codigo: 'IMV-VIS-COMOFOI',
    ativo: false,
    situacao: 'nao_enviado',
    aprovado: false,
    motivo_da_recusa: null,
    corpo: 'Olá, {{nome}}! O que você achou do imóvel?',
    botoes: [{ texto: 'Gostei' }, { texto: 'Não gostei' }, { texto: 'Não pude ir' }],
  },
  respostas: [{ botao: 'Gostei', texto: 'Que bom que você gostou!' }, { botao: 'Não gostei' }],
  ultimos_30_dias: { enviadas: 4, com_modelo: 1, gostaram: 1, nao_gostaram: 1, sem_resposta: 2 },
};

describe('o painel de "Como foi a visita?"', () => {
  it('lê a chave, o modelo, as respostas da casa e os números', () => {
    const p = lerPainelDoComoFoi(DO_BANCO);
    expect(p.ligado).toBe(true);
    expect(p.modelo).toMatchObject({
      situacao: 'nao_enviado',
      botoes: ['Gostei', 'Não gostei', 'Não pude ir'],
    });
    expect(p.respostas).toEqual([{ botao: 'Gostei', texto: 'Que bom que você gostou!' }]);
    expect(p.numeros).toMatchObject({ enviadas: 4, comModelo: 1, naoForam: 0 });
  });

  it('sem nada do banco, abre desligado e sem quebrar', () => {
    const p = lerPainelDoComoFoi(null);
    expect([p.ligado, p.modelo, p.respostas, p.horasDepois]).toEqual([false, null, [], 2]);
    expect(resumoDoComoFoi(p.numeros)).toBe('Nenhuma pergunta nos últimos 30 dias.');
  });

  it('diz só o que aconteceu, no singular e no plural', () => {
    expect(resumoDoComoFoi(lerPainelDoComoFoi(DO_BANCO).numeros)).toBe(
      'Nos últimos 30 dias: 4 perguntas (1 com modelo pago) · 1 gostou · 1 não gostou · 2 sem resposta.',
    );
  });

  it('sem o modelo aprovado, avisa que só quem está nas 24 horas recebe', () => {
    for (const s of ['nao_enviado', 'na_fila', 'esperando', 'recusado'] as const) {
      expect(fraseDoModeloDoComoFoi(s)).toMatch(/só chega a quem escreveu nas últimas 24 horas/);
    }
    expect(fraseDoModeloDoComoFoi('aprovado')).toBe('Modelo aprovado pela Meta.');
    expect(fraseDoModeloDoComoFoi('recusado', 'texto promocional')).toContain('texto promocional');
  });

  it('o interruptor diz quando sai e quando não sai', () => {
    expect(fraseDoInterruptorDoComoFoi(true, 2)).toMatch(/2 horas depois.*nunca em domingo/);
    expect(fraseDoInterruptorDoComoFoi(false, 2)).toMatch(/^Desligado/);
  });
});
