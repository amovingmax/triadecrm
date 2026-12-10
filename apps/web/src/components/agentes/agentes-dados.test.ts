import { describe, expect, it } from 'vitest';

import {
  type Agente,
  type CartaoDoAgente,
  estadoDoAgente,
  fraseDaTarefa,
  fraseDoEsperando,
  fraseDoEstado,
  haQuanto,
  lerDiario,
  lerPainel,
  linhasDaEntrega,
  linhasDoAcerto,
  linkSeguro,
  totalEsperando,
} from './agentes-dados';

/**
 * A ABA AGENTES, ETAPA 1 (IMOVA, 03/12/2026), A PARTE DA TELA.
 *
 * O que estes casos protegem: a leitura do que o banco manda (ordem da tela, nada de agente
 * desconhecido, só link de dentro do CRM); o estado de agora (trabalhando, com problema,
 * parado); as frases do que entregou, do que deu certo e do que espera a equipe; e o diário.
 */

const AGORA = Date.parse('2026-12-03T15:00:00-03:00');

const cartao = (o: Partial<CartaoDoAgente> = {}): CartaoDoAgente => ({
  agente: 'corretor',
  agora: 0,
  ultima: { tarefa: 'responder', situacao: 'feito', em: '2026-12-03T14:30:00-03:00' },
  hoje: { feitas: 3, erros: 0 },
  semana: { feitas: 20, erros: 0 },
  ultimoErro: null,
  entregas: {},
  acertos: {},
  esperando: { n: 0, itens: [] },
  ...o,
});

describe('a leitura do painel', () => {
  it('põe na ordem da tela e ignora agente desconhecido', () => {
    const p = lerPainel({
      gerado_em: '2026-12-03T15:00:00-03:00',
      agentes: [
        { agente: 'cientista', hoje: { feitas: '2', erros: 1 } },
        { agente: 'robo_novo' },
        { agente: 'corretor', agora: 1, entregas: { respostas: 36 } },
      ],
    })!;
    expect(p.agentes.map((a) => a.agente)).toEqual(['corretor', 'cientista']);
    expect(p.agentes[1]!.hoje).toEqual({ feitas: 2, erros: 1 });
    expect(p.agentes[0]!.entregas.respostas).toBe(36);
  });

  it('quem não é da gestão recebe nulo', () => {
    expect(lerPainel(null)).toBeNull();
  });

  it('só link de dentro do CRM; o item sem link sai', () => {
    expect(linkSeguro('/conversas?cliente=1')).toBe('/conversas?cliente=1');
    expect(linkSeguro('//evil.example')).toBeNull();
    expect(linkSeguro('https://evil.example')).toBeNull();
    const p = lerPainel({
      agentes: [
        {
          agente: 'funil',
          esperando: {
            n: 3,
            itens: [
              { tipo: 'etapa', nome: 'Maria', link: '/conversas?cliente=1' },
              { tipo: 'etapa', nome: 'João', link: 'javascript:alert(1)' },
            ],
          },
        },
      ],
    })!;
    expect(p.agentes[0]!.esperando.itens.map((i) => i.nome)).toEqual(['Maria']);
    expect(p.agentes[0]!.esperando.n).toBe(3);
    expect(totalEsperando(p)).toBe(3);
  });
});

describe('o estado de agora', () => {
  it('com tarefa aberta, trabalhando', () => {
    expect(estadoDoAgente(cartao({ agora: 2 }), AGORA)).toBe('trabalhando');
    expect(fraseDoEstado(cartao({ agora: 2 }), AGORA)).toBe('Trabalhando agora em 2 tarefas');
  });

  it('o erro mais recente que a última tarefa boa: com problema', () => {
    const c = cartao({
      ultimoErro: '2026-12-03T14:50:00-03:00',
      ultima: { tarefa: 'responder', situacao: 'erro', em: '2026-12-03T14:50:00-03:00' },
    });
    expect(estadoDoAgente(c, AGORA)).toBe('com_problema');
    expect(fraseDoEstado(c, AGORA)).toBe('Com problema: a última tarefa deu erro há 10 min');
  });

  it('deu certo depois do erro, ou o erro é velho: parado', () => {
    expect(estadoDoAgente(cartao({ ultimoErro: '2026-12-03T14:00:00-03:00' }), AGORA)).toBe(
      'parado',
    );
    expect(
      estadoDoAgente(
        cartao({
          ultimoErro: '2026-12-01T10:00:00-03:00',
          ultima: { tarefa: 'responder', situacao: 'erro', em: '2026-12-01T10:00:00-03:00' },
        }),
        AGORA,
      ),
    ).toBe('parado');
    expect(fraseDoEstado(cartao(), AGORA)).toBe('Esperando a próxima tarefa · última há 30 min');
    expect(fraseDoEstado(cartao({ ultima: null }), AGORA)).toBe('Sem tarefas nos últimos 7 dias');
  });

  it('há quanto', () => {
    expect(haQuanto('2026-12-03T14:59:30-03:00', AGORA)).toBe('agora há pouco');
    expect(haQuanto('2026-12-03T12:00:00-03:00', AGORA)).toBe('há 3 h');
    expect(haQuanto('2026-12-02T12:00:00-03:00', AGORA)).toBe('ontem');
    expect(haQuanto('2026-11-29T12:00:00-03:00', AGORA)).toBe('há 4 dias');
    expect(haQuanto(null, AGORA)).toBeNull();
  });
});

describe('o que entregou e o que deu certo', () => {
  it('Corretor: só as respostas, que aparecem mesmo zero (desde 04/12 o bastidor é dos outros)', () => {
    expect(linhasDaEntrega(cartao({ entregas: { respostas: 0 } })).map((l) => l.texto)).toEqual([
      '0 respostas a clientes',
    ]);
    expect(
      linhasDaEntrega(cartao({ entregas: { respostas: 1, conselhos: 19, passagens: 2 } })).map(
        (l) => l.texto,
      ),
    ).toEqual(['1 resposta a cliente']);
  });

  it('o bastidor que saiu do Corretor aparece no agente novo', () => {
    const textos = (agente: Agente, entregas: Record<string, number>) =>
      linhasDaEntrega(cartao({ agente, entregas })).map((l) => l.texto);
    expect(textos('funil', { lidas: 1, resumos: 2, origens: 1 })).toEqual([
      '1 conversa lida',
      '0 clientes quentes, 0 mornos e 0 frios agora',
      '2 conversas resumidas para a equipe',
      '1 origem de cliente descoberta',
    ]);
    expect(textos('prospeccao', { publicos: 1, conselhos: 27 })).toEqual([
      '1 anúncio com o público escrito',
      '27 conselhos de venda dos imóveis',
    ]);
    expect(textos('avaliadora', { atendimentos: 1, notas: 1 })).toEqual([
      '1 atendimento avaliado',
      '1 nota sugerida da resposta dos admins',
    ]);
  });

  it('Funil: as temperaturas numa linha', () => {
    const l = linhasDaEntrega(
      cartao({ agente: 'funil', entregas: { lidas: 48, quentes: 2, mornos: 3, frios: 29 } }),
    );
    expect(l.map((x) => x.texto)).toEqual([
      '48 conversas lidas',
      '2 clientes quentes, 3 mornos e 29 frios agora',
    ]);
  });

  it('Prospecção: milhar com ponto', () => {
    expect(
      linhasDaEntrega(
        cartao({ agente: 'prospeccao', entregas: { publicos: 13, construtoras: 2785 } }),
      ).map((l) => l.texto),
    ).toEqual(['13 anúncios com o público escrito', '2.785 construtoras na lista']);
  });

  it('acerto zero não vira linha', () => {
    expect(linhasDoAcerto(cartao({ acertos: { responderam: 0, visitas: 0 } }))).toEqual([]);
    expect(linhasDoAcerto(cartao({ acertos: { responderam: 9 } })).map((l) => l.texto)).toEqual([
      '9 clientes responderam',
    ]);
  });
});

describe('o que espera a equipe', () => {
  it('uma frase por tipo', () => {
    const f = (tipo: string, nome: string | null, detalhe: string | null) =>
      fraseDoEsperando({ tipo, nome, detalhe, link: '/x' });
    expect(f('decisao', 'Danica', 'pergunta')).toBe(
      'Danica: pergunta esperando a resposta dos admins',
    );
    expect(f('decisao', 'Danica', 'proposta')).toBe(
      'Danica: proposta esperando a resposta dos admins',
    );
    expect(f('visita', 'João', null)).toBe('João: pedido de visita para aceitar');
    expect(f('etapa', 'Marcus', null)).toBe('Marcus: sugestão de mudar a etapa');
    expect(f('melhores', null, '17')).toBe('17 entre as melhores para decidir');
    expect(f('abertas', null, '77')).toBe('77 outras abertas para decidir');
    expect(f('licao', null, '1')).toBe('1 lição para guardar no caderno');
    expect(f('combina', 'TE0006', '3')).toBe('TE0006: 3 pessoas da base combinam e ninguém chamou');
    expect(f('construtoras', 'TE0001_IMOVA', null)).toBe(
      'TE0001_IMOVA: construtoras para ligar, nenhuma ficha criada',
    );
  });
});

describe('o que cada um fez', () => {
  it('lê o diário, com o link da conversa e o resultado', () => {
    const [t] = lerDiario([
      {
        id: 'tarefa:1',
        tarefa: 'responder',
        situacao: 'feito',
        comecou_em: '2026-12-03T14:00:00-03:00',
        terminou_em: '2026-12-03T14:00:20-03:00',
        conversation_id: 'c1',
        cliente: 'Maria',
        com_quem: 'cliente',
        resultados: [{ tipo: 'cliente_respondeu' }, { tipo: 'desconhecido' }],
      },
    ]);
    expect(t!.link).toBe('/conversas?cliente=c1');
    expect(t!.resultados).toEqual(['cliente respondeu']);
    expect(fraseDaTarefa(t!)).toBe('Respondeu · Maria');
  });

  it('as frases das tarefas sem conversa', () => {
    const [coleta, estudo, colaborador] = lerDiario([
      { id: 'coleta:1', tarefa: 'coletar', numeros: { fonte: 'olx', novos: 7 } },
      {
        id: 'estudo:1',
        tarefa: 'estudar_imovel',
        imovel_codigo: 'TE0001',
        numeros: { vantagens: 1 },
      },
      { id: 'tarefa:2', tarefa: 'responder', com_quem: 'colaborador', cliente: 'Luyz' },
    ]);
    expect(fraseDaTarefa(coleta!)).toBe('Coletou anúncios do mercado · olx, 7 novos');
    expect(fraseDaTarefa(estudo!)).toBe('Estudou um imóvel nosso · TE0001, 1 vantagem');
    expect(fraseDaTarefa(colaborador!)).toBe('Respondeu (com a equipe)');
  });
});
