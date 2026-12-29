import { describe, expect, it } from 'vitest';

import {
  alvoDoCaminho,
  avisoDoCaderno,
  avisoDoEncerrar,
  avisoDoIgnorar,
  avisoDoResultado,
  chaveDoAviso,
  decisoesNaoVistas,
  diaEHora,
  diferencaDoAnunciado,
  janelaDaDecisao,
  lerDecisao,
  lerResultado,
  lerResultadoDoCaderno,
  lerResultadoDoEncerrar,
  lerResultadoDoIgnorar,
  lerValorDigitado,
  linhaDaDecisao,
  reais,
  textoDaProposta,
  valorCurto,
} from './decisoes-da-ia';
import { lerGuardadas } from './resposta-guardada-leitura';

/**
 * O AVISO DE DECISÃO (IMOVA, 25/11/2026), A PARTE DO SITE.
 *
 * O que estes casos protegem: o cartão só mostra "Aceitar os R$ 4 milhões" quando há valor;
 * as prévias dizem, palavra por palavra, o que o banco manda (`app.ia_decisao_texto`, os
 * mesmos textos conferidos no pgTAP 207); e o admin entende o que aconteceu depois do toque.
 */

const DO_BANCO = {
  id: 'd1',
  conversa_id: 'c1',
  cliente: 'Paula Freitas',
  primeiro_nome: 'Paula',
  caminho: '/conversas?cliente=c1',
  tipo: 'proposta',
  situacao: 'aberta',
  pergunta: 'Achei caro. O proprietário aceita 4 milhões?',
  resposta_da_ia: 'Entendi. Vou repassar sua proposta ao diretor e te retorno.',
  sugestoes: [],
  imovel_codigo: 'TE0001_IMOVA',
  imovel: 'o terreno em Capim Macio',
  titulo: 'Terreno em Capim Macio',
  area: 3000,
  valor_anunciado: 4500000,
  valor_proposto: 4000000,
  consultando_por: null,
  consultando_em: null,
  criado_em: '2026-11-25T18:26:00Z',
};

describe('a decisão lida do banco', () => {
  it('a proposta, com os valores e o imóvel', () => {
    expect(lerDecisao(DO_BANCO)).toMatchObject({
      id: 'd1',
      tipo: 'proposta',
      primeiroNome: 'Paula',
      valorProposto: 4_000_000,
      valorAnunciado: 4_500_000,
      imovel: 'o terreno em Capim Macio',
      sugestoes: [],
    });
  });

  it('proposta sem valor vira pergunta; sugestão sem rótulo ou resposta sai', () => {
    const d = lerDecisao({
      ...DO_BANCO,
      valor_proposto: null,
      sugestoes: [
        { rotulo: 'Sim', resposta: 'Ajudamos sim.' },
        { rotulo: '', resposta: 'x' },
        { rotulo: 'Não' },
      ],
    });
    expect(d?.tipo).toBe('pergunta');
    expect(d?.sugestoes).toEqual([{ rotulo: 'Sim', resposta: 'Ajudamos sim.' }]);
  });

  it('sem id, conversa, data ou pergunta: não é cartão', () => {
    expect(lerDecisao({ ...DO_BANCO, pergunta: ' ' })).toBeNull();
    expect(lerDecisao(null)).toBeNull();
  });
});

describe('os valores', () => {
  it('reais como o banco escreve, o curto do botão e a diferença', () => {
    expect(reais(4_000_000)).toBe('R$ 4.000.000');
    expect(reais(334_500)).toBe('R$ 334.500');
    expect(valorCurto(4_000_000)).toBe('R$ 4 milhões');
    expect(valorCurto(1_000_000)).toBe('R$ 1 milhão');
    expect(valorCurto(4_300_000)).toBe('R$ 4,3 milhões');
    expect(valorCurto(450_000)).toBe('R$ 450 mil');
    expect(valorCurto(334_500)).toBe('R$ 334.500');
    const d = lerDecisao(DO_BANCO);
    expect(d === null ? null : diferencaDoAnunciado(d)).toBe('11% abaixo do anunciado');
  });

  it('o valor digitado na contraproposta', () => {
    expect(lerValorDigitado('4.300.000')).toBe(4_300_000);
    expect(lerValorDigitado('R$ 4.300.000,00')).toBe(4_300_000);
    expect(lerValorDigitado('4300000')).toBe(4_300_000);
    expect(lerValorDigitado('abc')).toBeNull();
    expect(lerValorDigitado('0')).toBeNull();
  });
});

describe('as prévias dizem o que o banco manda', () => {
  const d = lerDecisao(DO_BANCO);
  if (d === null) throw new Error('decisão do teste não leu');

  it('os quatro botões da proposta', () => {
    expect(textoDaProposta('consultar', d)).toBe(
      'Paula, sua proposta de R$ 4.000.000 já está com o proprietário. Assim que ele responder, te aviso por aqui.',
    );
    expect(textoDaProposta('aceitar', d)).toBe(
      'Boa notícia, Paula: o proprietário aceitou sua proposta de R$ 4.000.000 pelo terreno em Capim Macio. Para seguirmos, é só escolher o melhor dia e horário para conversarmos pelo link abaixo.',
    );
    expect(textoDaProposta('recusar', d)).toBe(
      'Paula, o proprietário não aceitou a proposta de R$ 4.000.000. O terreno em Capim Macio segue por R$ 4.500.000. Se quiser fazer outra proposta, é só me dizer.',
    );
    expect(textoDaProposta('contraproposta', d, 4_300_000)).toBe(
      'Paula, o proprietário não chegou aos R$ 4.000.000, mas aceita R$ 4.300.000 pelo terreno em Capim Macio. Se fizer sentido para você, é só me dizer.',
    );
  });

  it('sem nome, sem imóvel e sem preço anunciado', () => {
    const s = { ...d, primeiroNome: null, imovel: null, valorAnunciado: null };
    expect(textoDaProposta('recusar', s)).toBe(
      'O proprietário não aceitou a proposta de R$ 4.000.000. Se quiser fazer outra proposta, é só me dizer.',
    );
    expect(textoDaProposta('aceitar', s)).toMatch(/^Boa notícia: .* pelo imóvel\./);
  });
});

describe('depois do toque', () => {
  it('a IA respondeu, a consulta, a escrita e o que não saiu', () => {
    expect(
      avisoDoResultado('aceitar', lerResultado({ ok: true, mensagem_saiu: true, como: 'ia' })),
    ).toMatchObject({
      titulo: 'A IA respondeu o cliente',
      tom: 'sucesso',
    });
    expect(
      avisoDoResultado('consultar', lerResultado({ ok: true, mensagem_saiu: true })),
    ).toMatchObject({
      titulo: 'O cliente sabe que a proposta está com o proprietário',
    });
    expect(avisoDoResultado('escrita', lerResultado({ ok: true, ia_escreve: true }))).toMatchObject(
      {
        titulo: 'A IA vai responder o cliente',
      },
    );
    expect(
      avisoDoResultado('recusar', lerResultado({ ok: true, mensagem_saiu: false })),
    ).toMatchObject({
      tom: 'aviso',
    });
    expect(
      avisoDoResultado('recusar', lerResultado({ ok: true, mensagem_saiu: true, como: 'admin' })),
    ).toMatchObject({
      titulo: 'A mensagem saiu em seu nome',
    });
  });

  it('outro admin já respondeu', () => {
    expect(
      avisoDoResultado('aceitar', lerResultado({ ok: false, motivo: 'ja_decidido', por: 'Janio' })),
    ).toEqual({
      titulo: 'Outro admin já respondeu',
      descricao: 'Quem respondeu: Janio.',
      tom: 'aviso',
    });
  });
});

describe('o toque e a notificação', () => {
  it('só o que é novo toca, e a linha diz quem e quanto', () => {
    const d = lerDecisao(DO_BANCO);
    if (d === null) throw new Error('decisão do teste não leu');
    expect(decisoesNaoVistas([d], new Set(['d1']))).toEqual([]);
    expect(decisoesNaoVistas([d], new Set())).toEqual([d]);
    expect(linhaDaDecisao(d)).toBe(
      'Paula Freitas oferece R$ 4.000.000 pelo terreno em Capim Macio',
    );
    expect(linhaDaDecisao({ ...d, tipo: 'pergunta' })).toBe(
      'Paula Freitas perguntou: “Achei caro. O proprietário aceita 4 milhões?”',
    );
  });

  it('cada lembrete toca de novo, uma vez; sem o campo (banco antigo), nada muda', () => {
    const d = lerDecisao(DO_BANCO);
    const lembrada = lerDecisao({ ...DO_BANCO, lembrete: 2 });
    if (d === null || lembrada === null) throw new Error('decisão do teste não leu');
    expect(d.lembrete).toBe(0);
    expect(chaveDoAviso(d)).toBe('d1');
    expect(chaveDoAviso(lembrada)).toBe('d1:2');
    // Já viu o aviso e o primeiro lembrete: o segundo toca.
    expect(decisoesNaoVistas([lembrada], new Set(['d1', 'd1:1']))).toEqual([lembrada]);
    expect(decisoesNaoVistas([lembrada], new Set(['d1', 'd1:1', 'd1:2']))).toEqual([]);
    // A equipe respondeu na conversa: o lembrete volta a zero, e não toca de novo.
    expect(decisoesNaoVistas([d], new Set(['d1', 'd1:1', 'd1:2']))).toEqual([]);
  });
});

describe('"Já coloquei no caderno" (08/12/2026)', () => {
  it('o aviso que voltou do caderno vem marcado, com ou sem a parte já respondida', () => {
    const pergunta = { ...DO_BANCO, tipo: 'pergunta', valor_proposto: null };
    expect(lerDecisao(pergunta)).toMatchObject({ voltouDoCaderno: false, voltouComParte: false });
    expect(lerDecisao({ ...pergunta, voltou_do_caderno: true })).toMatchObject({
      voltouDoCaderno: true,
      voltouComParte: false,
    });
    expect(
      lerDecisao({ ...pergunta, voltou_do_caderno: true, voltou_com_parte: true }),
    ).toMatchObject({ voltouDoCaderno: true, voltouComParte: true });
    // A parte sozinha, sem ter voltado, não diz nada.
    expect(lerDecisao({ ...pergunta, voltou_com_parte: true })).toMatchObject({
      voltouComParte: false,
    });
  });

  it('a IA vai responder: o admin sabe que o aviso pode voltar', () => {
    const r = lerResultadoDoCaderno({
      ok: true,
      escolha: 'caderno',
      ia_responde: true,
      motivo: null,
    });
    expect(avisoDoCaderno(r, 'Keliane')).toEqual({
      titulo: 'A IA vai reler o caderno e responder Keliane',
      descricao: 'Se a resposta não estiver no caderno, o aviso volta para vocês.',
      tom: 'sucesso',
    });
  });

  it('a equipe já respondeu: só fecha, sem mensagem nova', () => {
    const r = lerResultadoDoCaderno({ ok: true, ia_responde: false, motivo: 'time_ja_respondeu' });
    expect(avisoDoCaderno(r, 'Keliane')).toMatchObject({ titulo: 'Aviso fechado', tom: 'sucesso' });
    expect(avisoDoCaderno(r, null).descricao).toContain('já respondeu o cliente');
  });

  it('a IA parada ou sem orçamento: avisa que ninguém respondeu', () => {
    for (const motivo of ['ia_parada', 'sem_orcamento']) {
      const aviso = avisoDoCaderno(lerResultadoDoCaderno({ ok: true, motivo }), 'Keliane');
      expect(aviso.tom).toBe('aviso');
      expect(aviso.descricao).toBe('Ninguém respondeu Keliane ainda. Responda pela conversa.');
    }
  });

  it('outro admin chegou antes', () => {
    const r = lerResultadoDoCaderno({ ok: false, motivo: 'ja_decidido', por: 'Janio Ramalho' });
    expect(avisoDoCaderno(r, 'Keliane')).toEqual({
      titulo: 'Outro admin já respondeu',
      descricao: 'Quem respondeu: Janio Ramalho.',
      tom: 'aviso',
    });
  });
});

describe('"Já respondi", o "Ignorar" de 21/12/2026', () => {
  it('fechou: o admin sabe que nada foi ao cliente', () => {
    expect(avisoDoIgnorar(lerResultadoDoIgnorar({ ok: true }))).toEqual({
      titulo: 'Aviso fechado',
      descricao: 'Nada foi mandado ao cliente.',
      tom: 'sucesso',
    });
  });

  it('outro admin chegou antes, o aviso sumiu ou não é admin', () => {
    expect(
      avisoDoIgnorar(
        lerResultadoDoIgnorar({ ok: false, motivo: 'ja_decidido', por: 'Janio Ramalho' }),
      ),
    ).toEqual({
      titulo: 'Outro admin já respondeu',
      descricao: 'Quem respondeu: Janio Ramalho.',
      tom: 'aviso',
    });
    expect(avisoDoIgnorar(lerResultadoDoIgnorar({ ok: false, motivo: 'nao_existe' })).tom).toBe(
      'aviso',
    );
    expect(avisoDoIgnorar(lerResultadoDoIgnorar({ ok: false, motivo: 'sem_permissao' })).tom).toBe(
      'erro',
    );
    expect(avisoDoIgnorar(lerResultadoDoIgnorar(null))).toMatchObject({
      titulo: 'Não deu para fechar o aviso',
      tom: 'erro',
    });
  });
});

describe('"A IA encerra" (29/12/2026)', () => {
  const aviso = (valor: unknown, nome: string | null = 'Paula') =>
    avisoDoEncerrar(lerResultadoDoEncerrar(valor), nome);

  it('a mensagem saiu: diz quem avisou o cliente e quem segue', () => {
    expect(aviso({ ok: true, mensagem_saiu: true, como: 'ia' })).toEqual({
      titulo: 'A IA avisou Paula',
      descricao: 'Ela segue atendendo a conversa.',
      tom: 'sucesso',
    });
    expect(aviso({ ok: true, mensagem_saiu: true, como: 'admin' }, null)).toMatchObject({
      titulo: 'Mensagem enviada',
      descricao: 'Ela saiu no seu nome, porque a IA está parada nesta conversa.',
    });
  });

  it('a equipe já tinha respondido: fecha sem mandar nada', () => {
    expect(aviso({ ok: true, mensagem_saiu: false, motivo: 'time_ja_respondeu' })).toEqual({
      titulo: 'Aviso fechado',
      descricao: 'A equipe já tinha respondido Paula, então nada foi mandado.',
      tom: 'sucesso',
    });
  });

  it('não saiu: nunca diz que o cliente foi avisado', () => {
    for (const motivo of ['janela_fechada', 'nao_saiu']) {
      const a = aviso({ ok: false, motivo });
      expect(a.tom).not.toBe('sucesso');
      expect(a.descricao).toContain('continua aqui');
    }
  });

  it('outro admin chegou antes, ou o banco não respondeu', () => {
    expect(aviso({ ok: false, motivo: 'ja_decidido', por: 'Janio Ramalho' })).toEqual({
      titulo: 'Outro admin já respondeu',
      descricao: 'Quem respondeu: Janio Ramalho.',
      tom: 'aviso',
    });
    expect(aviso(null).tom).toBe('erro');
  });
});

/**
 * A JANELA DE 24 H (28/12/2026). O caso: a resposta foi escrita três horas depois de a janela
 * fechar, a Meta recusou, e a tela disse "A IA vai responder o cliente".
 */
describe('com a janela de 24 h fechada', () => {
  const agora = Date.parse('2026-12-28T13:33:00-03:00');
  const janela = (ate: unknown) => {
    const d = lerDecisao({ ...DO_BANCO, janela_ate: ate });
    if (d === null) throw new Error('decisão do teste não leu');
    return janelaDaDecisao(d, agora);
  };

  it('diz se dá para responder e até quando', () => {
    expect(janela('2026-12-28T21:17:11-03:00')).toEqual({
      fechada: false,
      frase: 'Dá para responder até hoje às 21:17.',
    });
    expect(janela('2026-12-28T10:30:36-03:00')).toEqual({
      fechada: true,
      frase: 'A janela de 24 h fechou hoje às 10:30.',
    });
    expect(janela('2026-12-26T12:48:43-03:00').frase).toBe(
      'A janela de 24 h fechou em 26/12 às 12:48.',
    );
    expect(janela(null).fechada).toBe(true);
  });

  it('sem a informação do banco, não afirma nada', () => {
    const d = lerDecisao(DO_BANCO);
    if (d === null) throw new Error('decisão do teste não leu');
    expect(janelaDaDecisao(d, agora)).toEqual({ fechada: false, frase: null });
  });

  it('o dia é o de Natal, não o do computador', () => {
    // 01:30 em UTC do dia 29 ainda é 22:30 do dia 28 em Natal.
    expect(diaEHora('2026-12-29T01:30:00Z', agora)).toBe('hoje às 22:30');
    expect(diaEHora('2026-12-29T11:10:00Z', agora)).toBe('amanhã às 08:10');
    expect(diaEHora('2026-12-27T15:26:24Z', agora)).toBe('ontem às 12:26');
  });

  it('nunca diz que a resposta saiu', () => {
    for (const escolha of [
      'sugestao',
      'escrita',
      'aceitar',
      'recusar',
      'contraproposta',
    ] as const) {
      const aviso = avisoDoResultado(
        escolha,
        lerResultado({
          ok: true,
          guardada: true,
          janela_fechada: true,
          ia_escreve: escolha === 'escrita',
          mensagem_saiu: false,
        }),
        'Cleyton',
      );
      expect(aviso).toMatchObject({
        titulo: 'Resposta guardada, ainda não enviada',
        tom: 'aviso',
      });
      expect(aviso.descricao).toContain('quando Cleyton escrever, em até 7 dias');
    }
  });

  it('a consulta vale, mas o cliente não foi avisado', () => {
    expect(
      avisoDoResultado(
        'consultar',
        lerResultado({ ok: true, mensagem_saiu: false, janela_fechada: true }),
      ),
    ).toMatchObject({ titulo: 'Consulta ao proprietário registrada', tom: 'aviso' });
    expect(lerDecisao({ ...DO_BANCO, cliente_avisado: false })?.clienteAvisado).toBe(false);
    expect(lerDecisao(DO_BANCO)?.clienteAvisado).toBe(true);
  });

  it('o caderno recusa e diz o que fazer', () => {
    expect(
      avisoDoCaderno(lerResultadoDoCaderno({ ok: false, motivo: 'janela_fechada' }), 'Cleyton'),
    ).toMatchObject({ titulo: 'A IA não consegue responder agora', tom: 'aviso' });
  });

  it('a faixa da conversa lê as guardadas e pula a incompleta', () => {
    const linha = {
      id: 'g1',
      texto: 'Não é permitido adesivo.',
      por: 'Janio Ramalho',
      guardada_em: '2026-12-28T16:21:43Z',
      vale_ate: '2027-01-04T16:21:43Z',
      pode_cancelar: true,
    };
    expect(lerGuardadas([linha, { id: 'g2' }, null])).toEqual([
      {
        id: 'g1',
        texto: 'Não é permitido adesivo.',
        por: 'Janio Ramalho',
        guardadaEm: '2026-12-28T16:21:43Z',
        valeAte: '2027-01-04T16:21:43Z',
        podeCancelar: true,
      },
    ]);
    expect(lerGuardadas(null)).toEqual([]);
  });
});

describe('"Ver conversa" com a tela de Conversas já aberta (28/12/2026)', () => {
  it('lê do endereço a ficha e o número', () => {
    expect(alvoDoCaminho('/conversas?org=o1&conversa=c1')).toEqual({
      conversaId: 'c1',
      organizacaoId: 'o1',
    });
  });

  it('quem não tem ficha abre pela conversa', () => {
    expect(alvoDoCaminho('/conversas?cliente=c1')).toEqual({
      conversaId: 'c1',
      organizacaoId: null,
    });
  });

  it('sem conversa no endereço, a tela só navega', () => {
    expect(alvoDoCaminho('/conversas')).toBeNull();
    expect(alvoDoCaminho('/conversas?org=o1')).toBeNull();
    expect(alvoDoCaminho('/funis?conversa=c1')).toBeNull();
  });
});
