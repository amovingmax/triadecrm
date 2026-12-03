import { describe, expect, it } from 'vitest';

import { type CartaoDoAgente, quemDaTarefa } from './agentes-dados';
import { SEGURA_MS, comQuem, estadoAoVivo, juntarAviso, lerAviso, proximaMudanca } from './ao-vivo';

/**
 * O caso real de 03/12/2026, 13h32: o dono escreveu para a Imova, o Corretor respondeu em
 * 3,5 s e nunca apareceu trabalhando, porque o painel só era relido 4 s depois do aviso.
 * O que estes casos protegem: o aviso do diário põe o agente na mesa NA HORA, com a frase do que
 * está fazendo, ele fica lá um minuto depois de acabar, e a ficha diz o mesmo que "Agora".
 */

const T0 = Date.parse('2026-12-03T13:32:49-03:00');

const cartao = (o: Partial<CartaoDoAgente> = {}): CartaoDoAgente => ({
  agente: 'corretor',
  agora: 0,
  ultima: { tarefa: 'responder', situacao: 'feito', em: '2026-12-03T12:00:00-03:00' },
  hoje: { feitas: 3, erros: 0 },
  semana: { feitas: 20, erros: 0 },
  ultimoErro: null,
  entregas: {},
  acertos: {},
  esperando: { n: 0, itens: [] },
  ...o,
});

const comeco = {
  id: 901,
  agente: 'corretor',
  tarefa: 'responder',
  situacao: 'fazendo',
  comecou_em: '2026-12-03T16:32:49.100Z',
  terminou_em: null,
  conversation_id: '7c0e1f62-0000-4000-8000-000000000001',
};
const fim = { ...comeco, situacao: 'feito', terminou_em: '2026-12-03T16:32:52.600Z' };

describe('o aviso do diário', () => {
  it('lê a linha do Realtime e recusa o que não é tarefa', () => {
    expect(lerAviso(comeco)).toMatchObject({ id: 901, agente: 'corretor', situacao: 'fazendo' });
    expect(lerAviso({ ...comeco, agente: 'robo' })).toBeNull();
    expect(lerAviso({ ...comeco, comecou_em: 'ontem' })).toBeNull();
    expect(lerAviso({})).toBeNull();
    expect(lerAviso(null)).toBeNull();
  });

  it('o fim da tarefa substitui o começo e guarda o nome', () => {
    let l = juntarAviso([], lerAviso(comeco)!, T0 + 500);
    l = comQuem(l, 901, 'Rafael');
    l = juntarAviso(l, lerAviso(fim)!, T0 + 4_000);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ situacao: 'feito', quem: 'Rafael' });
  });

  it('nada a fazer some da lista', () => {
    const l = juntarAviso(
      [],
      lerAviso({ ...comeco, situacao: 'nada_a_fazer', terminou_em: fim.terminou_em })!,
      T0 + 4_000,
    );
    expect(l).toEqual([]);
  });
});

describe('o estado ao vivo', () => {
  const c = cartao();

  it('tarefa começou: trabalhando, com o que está fazendo', () => {
    const l = comQuem(juntarAviso([], lerAviso(comeco)!, T0 + 500), 901, 'Rafael');
    expect(estadoAoVivo(c, l, T0 + 500)).toEqual({
      estado: 'trabalhando',
      frase: 'Respondendo Rafael',
      fazendo: 'Respondendo Rafael',
    });
    // antes de o nome chegar
    expect(estadoAoVivo(c, juntarAviso([], lerAviso(comeco)!, T0), T0).frase).toBe('Respondendo');
  });

  it('acabou: fica na mesa um minuto e depois volta a ser o que o painel diz', () => {
    const l = comQuem(juntarAviso([], lerAviso(fim)!, T0 + 4_000), 901, 'Rafael');
    expect(estadoAoVivo(c, l, T0 + 30_000)).toMatchObject({
      estado: 'trabalhando',
      frase: 'Respondeu Rafael agora há pouco',
    });
    const fimEm = Date.parse(fim.terminou_em);
    expect(estadoAoVivo(c, l, fimEm + SEGURA_MS + 1).estado).toBe('parado');
    expect(proximaMudanca(l, [c], T0 + 30_000)).toBe(fimEm + SEGURA_MS);
  });

  it('sem aviso (o Realtime caiu): o painel com a tarefa recém-acabada também segura na mesa', () => {
    const recente = cartao({
      ultima: { tarefa: 'responder', situacao: 'feito', em: fim.terminou_em },
    });
    expect(estadoAoVivo(recente, [], Date.parse(fim.terminou_em) + 10_000)).toMatchObject({
      estado: 'trabalhando',
      frase: 'Respondeu agora há pouco',
    });
  });

  it('uma tarefa nova vale sobre o "com problema"; uma que acabou não apaga o problema', () => {
    const doente = cartao({
      agente: 'funil',
      ultimoErro: '2026-12-03T16:30:00Z',
      ultima: { tarefa: 'ler_conversa', situacao: 'erro', em: '2026-12-03T16:30:00Z' },
    });
    const abre = lerAviso({ ...comeco, id: 902, agente: 'funil', tarefa: 'ler_conversa' })!;
    expect(estadoAoVivo(doente, [abre], T0 + 500)).toMatchObject({
      estado: 'trabalhando',
      frase: 'Lendo a conversa',
    });
    const fecha = { ...abre, situacao: 'feito', terminou: T0 + 3_000 };
    expect(estadoAoVivo(doente, [fecha], T0 + 5_000).estado).toBe('com_problema');
  });
});

describe('com quem foi a tarefa', () => {
  const base = {
    id: 'tarefa:1',
    tarefa: 'responder',
    situacao: 'fazendo',
    em: null,
    cliente: 'Rafael',
    comQuem: 'cliente',
    imovel: null,
    link: null,
    numeros: {},
    resultados: [],
  };
  it('o primeiro nome do cliente, ou "a equipe" com colaborador', () => {
    expect(quemDaTarefa(base)).toBe('Rafael');
    expect(quemDaTarefa({ ...base, comQuem: 'colaborador', cliente: 'Ana' })).toBe('a equipe');
    expect(quemDaTarefa(undefined)).toBeNull();
  });
});
