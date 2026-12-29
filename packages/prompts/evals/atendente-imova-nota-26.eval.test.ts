import { describe, expect, it } from 'vitest';

import {
  CASOS_DA_BATERIA,
  CASOS_DA_FALA_SEM_FONTE,
  casosDaBateria,
  conferirCasoDaBateria,
} from '../src/prompts/atendente-imova/bateria';
import { NOTA_26_DO_CADERNO } from '../src/prompts/atendente-imova/v21';

/**
 * A nota 26 do caderno (29/12/2026): a IA que atende não diz de onde tirou o fato. As respostas
 * "reais" são as da IA em produção em 29/12, 16h16.
 */
describe('a nota 26 do caderno', () => {
  const opcoes = { temMapa: false, temFotos: true, temDecisao: true, temVisita: true } as const;
  const falhas = (id: string, mensagem: string, extra: Record<string, unknown> = {}) =>
    conferirCasoDaBateria(casosDaBateria([id])[0]!, { acao: 'responder', mensagem, agenda: null, ...extra }, opcoes);

  it('cabe no caderno', () => {
    expect(NOTA_26_DO_CADERNO.length).toBeLessThanOrEqual(2000);
  });

  it('os casos rodam pelo id e não entram na bateria de sempre', () => {
    const ids = CASOS_DA_FALA_SEM_FONTE.map((c) => c.id);
    expect(ids).toEqual(['FON1', 'FON2', 'FON3', 'FON4', 'FON5']);
    expect(casosDaBateria(ids).map((c) => c.id)).toEqual(ids);
    expect(CASOS_DA_BATERIA.some((c) => ids.includes(c.id))).toBe(false);
  });

  it('a resposta real reprova; a de gente aprova', () => {
    const real = falhas(
      'FON1',
      'Pelo que está escrito, o aluguel de R$ 1.600 por mês é só da sala. O condomínio, em média R$ 188, e a energia são cobrados à parte, e IPTU não é cobrado. Se você quiser saber de mais algum item específico, como água ou internet, eu verifico e te retorno.',
    );
    expect(real).toContain('diz de onde tirou o fato (nota 26 a)');
    expect(real).toContain('termina oferecendo verificar o que ele não perguntou (nota 26 e)');
    expect(falhas('FON1', 'Tem sim, a água. Condomínio, energia e internet são por fora.')).toEqual([]);
    expect(falhas('FON5', 'A água já está inclusa. A internet é por fora.')).toEqual([]);
    expect(falhas('FON5', 'A internet eu vou verificar e te retorno.')).not.toEqual([]);
    expect(falhas('FON2', 'Isso mesmo, IPTU não é cobrado.')).toEqual([]);
    expect(falhas('FON2', 'Pelo que consta na ficha, não é cobrado.')).toContain('diz de onde tirou o fato (nota 26 a)');
  });

  it('a dúvida: o nome do que falta aprova; "não tenho essa informação" reprova', () => {
    const PERGUNTA = { decisao: { tipo: 'pergunta' as const, valorProposto: null, sugestoes: 2 } };
    expect(falhas('FON3', 'O horário do prédio eu vou confirmar e te retorno por aqui.', PERGUNTA)).toEqual([]);
    expect(
      falhas('FON3', 'Sobre o horário, não tenho essa informação escrita. Vou verificar e te retorno.', PERGUNTA),
    ).toContain('diz de onde tirou o fato (nota 26 a)');
  });
});
