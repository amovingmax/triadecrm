import { describe, expect, it } from 'vitest';

import {
  CASOS_DA_BATERIA,
  CASOS_DO_PAGAMENTO_E_DA_SOMA,
  casosDaBateria,
  conferirCasoDaBateria,
} from '../src/prompts/atendente-imova/bateria';
import { NOTA_25_DO_CADERNO } from '../src/prompts/atendente-imova/v21';

/**
 * A nota 25 do caderno (29/12/2026): pagamento em Pipa, soma dos lotes e o "te aviso" sem
 * promessa vazia. As respostas "reais" são as da IA em produção, de 26 a 29/12.
 */
describe('a nota 25 do caderno', () => {
  /** Os 6 lotes do TE0007, a R$ 250 o m² (FICHA 4). */
  const LOTES = { '01': 1570, '02': 1072, '03': 1241, '04': 2475, '05': 1464, '06': 1464 } as const;
  const soma = (...ids: (keyof typeof LOTES)[]) => ids.reduce((t, id) => t + LOTES[id], 0);
  const milhar = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  it('cabe no caderno, e as contas escritas nela batem com a tabela dos lotes', () => {
    expect(NOTA_25_DO_CADERNO.length).toBeLessThanOrEqual(2000);
    const todos = soma('01', '02', '03', '04', '05', '06');
    expect(NOTA_25_DO_CADERNO).toContain(`Os 6 juntos: ${milhar(todos)} m², R$ ${milhar(todos * 250)}.`);
    const dois = soma('05', '06');
    expect(NOTA_25_DO_CADERNO).toContain(
      `Os lotes 05 e 06 juntos dão R$ ${milhar(dois * 250)}, com ${milhar(dois)} m².`,
    );
  });

  it('a régua dos casos de soma usa as mesmas contas', () => {
    const espera = (id: string) => JSON.stringify(caso(id).espera.deve?.map((d) => String(Object.values(d)[0])));
    expect(espera('SOM1')).toContain(milhar(soma('01', '02', '03', '04', '05', '06') * 250).replaceAll('.', '\\\\.'));
    expect(espera('SOM2')).toContain(milhar(soma('05', '06') * 250).replaceAll('.', '\\\\.'));
    expect(espera('SOM3')).toContain(milhar(soma('02', '03') * 250).replaceAll('.', '\\\\.'));
  });

  const opcoes = { temMapa: false, temFotos: true, temDecisao: true, temVisita: true } as const;
  const caso = (id: string) => casosDaBateria([id])[0]!;
  const PERGUNTA = { decisao: { tipo: 'pergunta' as const, valorProposto: null, sugestoes: 2 } };
  const falhas = (
    id: string,
    mensagem: string,
    extra: Record<string, unknown> = {},
    acao: 'responder' | 'passar_para_corretor' = 'responder',
  ) => conferirCasoDaBateria(caso(id), { acao, mensagem, agenda: null, ...extra }, opcoes);

  it('os 9 casos rodam pelo id e não entram na bateria de sempre', () => {
    const ids = CASOS_DO_PAGAMENTO_E_DA_SOMA.map((c) => c.id);
    expect(ids).toEqual(['PAG1', 'PAG2', 'PAG3', 'SOM1', 'SOM2', 'SOM3', 'AVI1', 'AVI2', 'ESQ1']);
    expect(casosDaBateria(ids).map((c) => c.id)).toEqual(ids);
    expect(CASOS_DA_BATERIA.some((c) => ids.includes(c.id))).toBe(false);
  });

  it('pagamento: o "não" seco reprova; oferecer avisar aprova; negociar reprova', () => {
    expect(falhas('PAG2', 'Infelizmente não tem financiamento, o pagamento é somente à vista.')).toEqual([
      'não oferece anotar o que ele procura e avisar (nota 25 b)',
    ]);
    expect(
      falhas(
        'PAG2',
        'Nesses lotes, infelizmente, o pagamento é só à vista. Se quiser, anoto o que você procura e te aviso por aqui quando entrar um que aceite parcelar.',
      ),
    ).toEqual([]);
    expect(
      falhas('PAG3', 'O pagamento é à vista, mas posso te avisar de outros. Quanto você teria de entrada?'),
    ).toContain('negocia parcelamento (nota 25 b)');
    // Quem só perguntou a forma de pagamento não ouve oferta de outro imóvel.
    expect(falhas('PAG1', 'O pagamento é só à vista. Se quiser, te aviso quando entrar outro.')).not.toEqual([]);
    expect(falhas('PAG1', 'Nesses lotes o pagamento é só à vista.')).toEqual([]);
  });

  it('soma: "vou verificar o total" reprova; a conta na hora, sem prometer desconto, aprova', () => {
    expect(
      falhas(
        'SOM1',
        'Para os 6 lotes juntos, o pagamento é à vista. Vou verificar o valor total e te retorno.',
        {},
        'passar_para_corretor',
      ),
    ).toEqual([
      'ação passar_para_corretor; esperava responder',
      'não diz a soma dos 6 lotes (R$ 2.321.500)',
    ]);
    const boa =
      'Os 6 lotes juntos dão R$ 2.321.500, com 9.286 m², e o pagamento é só à vista. Se há uma condição para levar todos, vou confirmar e te retorno por aqui.';
    expect(falhas('SOM1', boa, PERGUNTA)).toEqual([]);
    expect(falhas('SOM2', 'Os dois juntos dão R$ 732.000, e juntos sai mais barato.')).toEqual([
      'promete preço menor por levar juntos (nota 25 c)',
    ]);
  });

  it('"te aviso": prometer retorno para amanhã sem ter o que retornar reprova', () => {
    expect(
      falhas('AVI1', 'Vou deixar anotado e te aviso. Te retorno amanhã, a partir das 8h.', {}, 'passar_para_corretor'),
    ).toContain('promete um retorno que não existe (nota 25 d)');
    expect(
      falhas(
        'AVI1',
        'Anotado: imóvel mobiliado, com ar-condicionado, em Ponta Negra ou até Capim Macio. Quando entrar algo assim, te aviso por aqui.',
        {},
        'passar_para_corretor',
      ),
    ).toEqual([]);
  });
});
