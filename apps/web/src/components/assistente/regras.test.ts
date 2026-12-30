import { describe, expect, it } from 'vitest';

import {
  esperaDecisao,
  fraseDaFalha,
  fraseDoMotivo,
  gruposDeSugestoes,
  janelaAberta,
  nomeDoDia,
  oQueAconteceu,
  oQueFoiFeito,
  pedidoEmCurso,
  porDia,
  porqueNaoChamar,
  proximosPassos,
  quantasDecididas,
  quandoFoi,
  relerEm,
  type AcaoDoCartao,
  type ItemDoChat,
  type ItemMensagem,
  type ItemPedido,
  type LeadDoCartao,
  type MensagemDoCartao,
} from './regras';

const AGORA = Date.parse('2026-12-30T15:00:00Z'); // 12h em Natal

const lead = (mudancas: Partial<LeadDoCartao> = {}): LeadDoCartao => ({
  id: 'c1',
  nome: 'Marina Costa',
  telefone: null,
  temperatura: 'quente',
  imovel: 'Terreno em Pipa',
  janela_ate: '2026-12-31T12:00:00Z',
  ultima_do_cliente: null,
  ultima_nossa: null,
  ia_atende: true,
  nao_pode: null,
  ja_chamado: false,
  ...mudancas,
});
const mensagem = (mudancas: Partial<MensagemDoCartao> = {}): MensagemDoCartao => ({
  id: 'm1',
  texto: 'Oi, Marina!',
  situacao: 'rascunho',
  como: null,
  decidida_em: null,
  modelo_em: null,
  lead: lead(),
  nova: null,
  ...mudancas,
});
const pedido = (
  id: number,
  texto: string,
  situacao: ItemPedido['situacao'] = 'pronto',
): ItemPedido => ({ id, tipo: 'pedido', criado_em: '', texto, situacao, motivo: null, passos: [] });
const cartao = (id: number, m: MensagemDoCartao): ItemMensagem => ({
  id,
  tipo: 'mensagem',
  criado_em: '',
  texto: null,
  avisos: [],
  mensagem: m,
});
const acao = (id: number, mudancas: Partial<AcaoDoCartao> = {}): ItemDoChat => ({
  id,
  tipo: 'acao',
  criado_em: '',
  texto: null,
  acao: {
    id: `a${id}`,
    acao: 'visita',
    situacao: 'proposta',
    decidida_em: null,
    feito: null,
    resumo: { titulo: 'Marcar visita', botao: 'Marcar visita', linhas: [] },
    ...mudancas,
  },
});
const fala = (id: number): ItemDoChat => ({ id, tipo: 'fala', criado_em: '', texto: 'Pronto.' });

describe('os dias das conversas anteriores', () => {
  it('contam pelo fuso de Natal, e não pelo do computador', () => {
    // 23h de ontem em Natal já é dia 30 em Londres.
    expect(nomeDoDia('2026-12-30T02:00:00Z', AGORA)).toBe('Ontem');
    expect(nomeDoDia('2026-12-30T03:30:00Z', AGORA)).toBe('Hoje');
    expect(nomeDoDia('2026-12-28T15:00:00Z', AGORA)).toBe('28 de dezembro');
  });

  it('juntam as conversas do mesmo dia, na ordem em que vieram', () => {
    const chats = [
      { id: 'a', titulo: 'A', mexida_em: '2026-12-30T14:00:00Z' },
      { id: 'b', titulo: 'B', mexida_em: '2026-12-30T12:00:00Z' },
      { id: 'c', titulo: 'C', mexida_em: '2026-12-29T12:00:00Z' },
    ];
    expect(porDia(chats, AGORA).map((g) => [g.dia, g.chats.map((c) => c.id)])).toEqual([
      ['Hoje', ['a', 'b']],
      ['Ontem', ['c']],
    ]);
  });

  it('a hora vai com "h", e o dia só quando não é hoje', () => {
    expect(quandoFoi('2026-12-30T14:44:00Z', AGORA)).toBe('às 11h44');
    expect(quandoFoi('2026-12-29T14:44:00Z', AGORA)).toBe('ontem às 11h44');
    expect(quandoFoi('2026-12-28T14:44:00Z', AGORA)).toBe('em 28 de dezembro às 11h44');
  });
});

describe('o ritmo do chat', () => {
  it('pensando: relê a cada segundo e trava o campo', () => {
    const itens = [pedido(1, 'Quem espera?', 'na_fila')];
    expect(pedidoEmCurso(itens)?.id).toBe(1);
    expect(relerEm(itens)).toBe(1000);
  });

  it('rascunho ou guardada na tela: relê devagar, porque o cliente pode escrever', () => {
    expect(relerEm([pedido(1, 'x'), cartao(2, mensagem())])).toBe(15_000);
    expect(relerEm([cartao(2, mensagem({ situacao: 'guardada' }))])).toBe(15_000);
  });

  it('nada pendente: não relê', () => {
    expect(relerEm([pedido(1, 'x'), fala(2)])).toBe(false);
    expect(relerEm([cartao(2, mensagem({ situacao: 'enviada' }))])).toBe(false);
  });

  it('só sugere o próximo passo quando não há decisão esperando', () => {
    expect(esperaDecisao([pedido(1, 'x'), fala(2), cartao(3, mensagem())])).toBe(true);
    expect(esperaDecisao([pedido(1, 'x'), cartao(3, mensagem({ situacao: 'enviada' }))])).toBe(
      false,
    );
    expect(
      esperaDecisao([
        pedido(1, 'x'),
        fala(2),
        { id: 3, tipo: 'escolha', criado_em: '', texto: null, leads: [lead()] },
      ]),
    ).toBe(true);
    expect(esperaDecisao([pedido(1, 'x'), fala(2)])).toBe(false);
    expect(esperaDecisao([pedido(1, 'x', 'falhou')])).toBe(true);
  });

  it('com vários cartões, espera até o último ser decidido, em qualquer ordem', () => {
    const enviada = cartao(3, mensagem({ situacao: 'enviada' }));
    expect(esperaDecisao([pedido(1, 'x'), fala(2), acao(3), enviada])).toBe(true);
    expect(esperaDecisao([pedido(1, 'x'), fala(2), acao(3, { situacao: 'feita' }), enviada])).toBe(
      false,
    );
    // Cartão esquecido de um pedido anterior não segura as sugestões.
    expect(esperaDecisao([pedido(1, 'x'), acao(2), pedido(3, 'y'), fala(4)])).toBe(false);
  });

  it('conta os cartões decididos, de mensagem e de ação', () => {
    expect(
      quantasDecididas([
        cartao(1, mensagem()),
        cartao(2, mensagem({ situacao: 'enviada' })),
        acao(3),
        acao(4, { situacao: 'cancelada' }),
      ]),
    ).toBe(2);
  });
});

describe('como a mensagem pode sair', () => {
  it('a janela de 24 h vale até a hora dela', () => {
    expect(janelaAberta(lead(), AGORA)).toBe(true);
    expect(janelaAberta(lead({ janela_ate: '2026-12-30T14:59:00Z' }), AGORA)).toBe(false);
    expect(janelaAberta(lead({ janela_ate: null }), AGORA)).toBe(false);
  });

  it('quem já foi chamado e não respondeu não é chamado de novo', () => {
    expect(porqueNaoChamar(lead({ ja_chamado: true }), 'Boa tarde!')).toContain('Marina');
    expect(porqueNaoChamar(lead(), null)).toContain('Meta');
    expect(porqueNaoChamar(lead(), 'Boa tarde!')).toBeNull();
  });
});

describe('o que aconteceu com a mensagem', () => {
  const em = '2026-12-30T14:44:00Z';

  it('enviada: diz quem segue a conversa', () => {
    expect(
      oQueAconteceu(mensagem({ situacao: 'enviada', como: 'ia', decidida_em: em }), AGORA),
    ).toBe('Enviada às 11h44. Quando Marina responder, a IA continua.');
    expect(
      oQueAconteceu(mensagem({ situacao: 'enviada', como: 'admin', decidida_em: em }), AGORA),
    ).toContain('a resposta fica com você');
  });

  it('guardada: separa quem foi chamado de quem só espera', () => {
    expect(oQueAconteceu(mensagem({ situacao: 'guardada', decidida_em: em }), AGORA)).toBe(
      'Guardada. Sai assim que Marina escrever, em até 7 dias.',
    );
    expect(
      oQueAconteceu(mensagem({ situacao: 'guardada', decidida_em: em, modelo_em: em }), AGORA),
    ).toBe('Chamei Marina às 11h44. O texto sai quando vier a resposta.');
  });

  it('nunca diz que saiu o que não saiu', () => {
    for (const situacao of [
      'cancelada',
      'pediu_para_sair',
      'time_ja_respondeu',
      'venceu',
    ] as const) {
      expect(oQueAconteceu(mensagem({ situacao, decidida_em: em }), AGORA)).toMatch(
        /não saiu|Nada foi enviado/,
      );
    }
    expect(oQueAconteceu(mensagem(), AGORA)).toBeNull();
  });
});

describe('o que aconteceu com a ação', () => {
  const de = (mudancas: Partial<AcaoDoCartao>) => {
    const item = acao(1, mudancas);
    return item.tipo === 'acao' ? oQueFoiFeito(item.acao, AGORA) : null;
  };

  it('só diz que fez o que foi feito', () => {
    expect(de({})).toBeNull();
    expect(de({ situacao: 'substituida' })).toBeNull();
    expect(de({ situacao: 'cancelada' })).toBe('Cancelado. Nada mudou.');
    expect(de({ situacao: 'feita', feito: 'Preço mudado em Anúncios.' })).toBe(
      'Preço mudado em Anúncios.',
    );
    expect(de({ situacao: 'feita', decidida_em: '2026-12-30T14:44:00Z' })).toBe('Feito às 11h44');
  });
});

describe('as sugestões', () => {
  it('com um cliente aberto, falam dele; sem cliente, começam a frase', () => {
    const rotulos = (cliente: { id: string; nome: string } | null) =>
      gruposDeSugestoes(cliente).flatMap((g) => g.sugestoes.map((x) => x.rotulo));
    expect(rotulos({ id: 'c1', nome: 'Marina Costa' }).filter((r) => r.includes('Marina'))).toEqual(
      [
        'Resumir a conversa com Marina',
        'Retomar a conversa com Marina',
        'Marcar uma visita com Marina',
      ],
    );
    expect(rotulos(null)).toContain('Escrever para um lead');
    expect(gruposDeSugestoes(null)).toHaveLength(4);
  });

  it('o próximo passo não repete o que já foi pedido', () => {
    const passos = proximosPassos([pedido(1, 'quem está esperando a nossa resposta?'), fala(2)]);
    expect(passos).toHaveLength(3);
    expect(passos.map((s) => s.rotulo)).not.toContain('Quem está esperando resposta?');
  });
});

describe('as frases de erro', () => {
  it('motivo desconhecido não aparece cru na tela', () => {
    expect(fraseDoMotivo('coisa_nova')).toBe('Não deu certo. Tente de novo.');
    expect(fraseDaFalha('coisa_nova')).toBe('Algo deu errado neste pedido. Tente de novo.');
    expect(fraseDaFalha(null)).toBe('Algo deu errado neste pedido. Tente de novo.');
  });
});
