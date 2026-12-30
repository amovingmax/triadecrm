import { describe, expect, it } from 'vitest';

import {
  detalheDoRetorno,
  diaDoRetorno,
  fraseDaRecusaDoRetorno,
  fraseDoRetorno,
  lerRetorno,
} from './retorno-combinado-dados';

// Quarta, 30/12/2026, 11h30 em Fortaleza.
const AGORA = new Date('2026-12-30T14:30:00Z');
const DO_BANCO = {
  id: 'r1',
  quando: '2027-01-04T12:00:00+00:00',
  assunto: 'Retornar ao cliente na segunda-feira para acertar dia e horário da visita.',
  marcado_em: '2026-12-30T14:25:00+00:00',
  texto: 'Bom dia!',
  com_modelo: true,
  pode_mudar: true,
};

describe('o retorno combinado', () => {
  it('lê o que o banco devolve, e nada pela metade', () => {
    expect(lerRetorno(DO_BANCO)).toMatchObject({ id: 'r1', comModelo: true, podeMudar: true });
    expect(lerRetorno(null)).toBeNull();
    expect(lerRetorno({ ...DO_BANCO, quando: null })).toBeNull();
    expect(lerRetorno({ ...DO_BANCO, quando: 'segunda' })).toBeNull();
  });

  it('diz o dia como se fala, no relógio de Fortaleza', () => {
    expect(diaDoRetorno('2027-01-04T12:00:00Z', AGORA)).toBe('na segunda, 04/01, às 09:00');
    expect(diaDoRetorno('2027-01-02T13:00:00Z', AGORA)).toBe('no sábado, 02/01, às 10:00');
    expect(diaDoRetorno('2026-12-30T18:00:00Z', AGORA)).toBe('hoje às 15:00');
    // 23h de amanhã em Fortaleza já é depois de amanhã em Londres.
    expect(diaDoRetorno('2027-01-01T02:00:00Z', AGORA)).toBe('amanhã às 23:00');
  });

  it('a frase e o detalhe contam o que vai acontecer', () => {
    const r = lerRetorno(DO_BANCO)!;
    expect(fraseDoRetorno(r, 'Gabriela', AGORA)).toBe(
      'A IA chama Gabriela na segunda, 04/01, às 09:00',
    );
    expect(detalheDoRetorno(r)).toBe(
      'Ela manda “Bom dia!” pelo modelo aprovado e continua o atendimento quando o cliente responder. Combinado: Retornar ao cliente na segunda-feira para acertar dia e horário da visita.',
    );
    expect(detalheDoRetorno({ ...r, comModelo: false })).toContain('“Bom dia!” e continua');
  });

  it('a recusa vira frase, e a de fora do horário diz quando dá', () => {
    expect(
      fraseDaRecusaDoRetorno({ motivo: 'fora_do_horario', abre_em: '2027-01-04T11:00:00Z' }, AGORA),
    ).toBe(
      'Nesse horário a mensagem não pode sair. O próximo horário possível é na segunda, 04/01, às 08:00.',
    );
    expect(fraseDaRecusaDoRetorno({ motivo: 'ja_saiu' }, AGORA)).toContain('Tarde demais');
    expect(fraseDaRecusaDoRetorno({ motivo: 'codigo_novo' }, AGORA)).not.toContain('codigo_novo');
  });
});
