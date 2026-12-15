import { describe, expect, it } from 'vitest';

import {
  acoesNoMercado,
  diaCurto,
  doAgente,
  estadoDaConversa,
  lerAcoesDoAgente,
  lerListaDosProcessos,
  limpar,
  montarProcessoDaConversa,
  montarProcessoDoMercado,
  nomeDoDia,
  paraQuem,
  pedidoDoDiretor,
  principalDaAcao,
  quemFezOQue,
  tituloCurto,
} from './processo';

// 14/12/2026 às 15h em Natal (18h UTC).
const AGORA = Date.parse('2026-12-14T18:00:00Z');
const CONVERSA = '11111111-2222-3333-4444-555555555555';

/** Uma conversa inventada com o que o banco manda em `agentes_processo`. */
const CONVERSA_BRUTA = {
  conversation_id: CONVERSA,
  nome: 'Maria',
  com_quem: 'cliente',
  temperatura: 'morno',
  concluida: null,
  titulos: { SA0099_IMOVA: 'Sala comercial 20m² no Centro - ótima localização' },
  mensagens: [
    { em: '2026-12-14T12:00:00-03:00', direcao: 'in', autor: null, tipo: 'text', texto: 'Oi' },
    {
      em: '2026-12-14T12:01:00-03:00',
      direcao: 'in',
      autor: null,
      tipo: 'text',
      texto: 'Tem sala no Centro?',
    },
    {
      em: '2026-12-14T12:02:00-03:00',
      direcao: 'out',
      autor: 'bot_ai',
      tipo: 'text',
      texto: 'Temos uma sala de 20 m² no Centro.',
    },
    {
      em: '2026-12-14T12:30:00-03:00',
      direcao: 'out',
      autor: 'human',
      tipo: 'image',
      quem: 'Rafael',
      texto: null,
    },
    {
      em: '2026-12-14T12:30:05-03:00',
      direcao: 'out',
      autor: 'human',
      tipo: 'image',
      quem: 'Rafael',
      texto: null,
    },
    {
      em: '2026-12-14T12:40:00-03:00',
      direcao: 'out',
      autor: 'human',
      tipo: 'text',
      quem: 'Janio',
      texto: '*Janio:* A sala fica no primeiro andar.',
    },
  ],
  tarefas: [
    {
      id: 1,
      agente: 'corretor',
      tarefa: 'responder',
      situacao: 'feito',
      comecou_em: '2026-12-14T12:02:00-03:00',
      saida: {
        acao: 'responder',
        mensagem: 'Temos uma sala de 20 m² no Centro.',
        motivo: 'Pergunta por sala; FICHA 9 (a) tem o valor.',
      },
    },
    {
      id: 2,
      agente: 'funil',
      tarefa: 'ler_conversa',
      situacao: 'nada_a_fazer',
      motivo: 'sem_mensagem_nova',
      comecou_em: '2026-12-14T12:05:00-03:00',
    },
    {
      id: 3,
      agente: 'funil',
      tarefa: 'sugerir_passo',
      situacao: 'feito',
      comecou_em: '2026-12-14T13:00:00-03:00',
      saida: {
        situacao: 'Lead (lead-ab12cd) quer alugar uma sala no Centro',
        falar: 'Mandar as fotos da sala e perguntar o prazo',
        perfil: { finalidade: 'locacao', tipos: ['comercial'], bairros: ['Centro'] },
        imoveis: [{ codigo: 'SA0099_IMOVA', nivel: 'alto' }],
      },
    },
    {
      id: 4,
      agente: 'avaliadora',
      tarefa: 'avaliar_atendimento',
      situacao: 'erro',
      comecou_em: '2026-12-14T14:00:00-03:00',
    },
  ],
  passagens: [
    {
      id: 9,
      em: '2026-12-14T14:00:00-03:00',
      para: 'avaliadora',
      tarefa: 'avaliar_atendimento',
      porque: null,
      quantos: 1,
    },
  ],
  decisoes: [],
  mudancas: [
    {
      id: 5,
      em: '2026-12-14T13:00:00-03:00',
      de: 'frio',
      para: 'morno',
      pontos: 5,
      motivos: ['perguntou_preco'],
    },
  ],
  etapas: [],
  notas: [],
};

describe('montarProcessoDaConversa', () => {
  const p = montarProcessoDaConversa(CONVERSA_BRUTA, AGORA)!;

  it('monta o cabeçalho a partir do último próximo passo do Funil', () => {
    expect(p.id).toBe(`c:${CONVERSA}`);
    expect(p.nome).toBe('Maria');
    expect(p.assunto).toBe('Sala comercial 20m² no Centro (SA0099), aluguel');
    expect(p.temperatura).toBe('morno');
    expect(p.agora).toContain('Contato quer alugar uma sala no Centro.');
    expect(p.agora).not.toContain('lead-ab12cd');
    expect(p.agora).toContain('Mandar as fotos da sala e perguntar o prazo');
  });

  it('põe os passos em ordem, juntando as falas seguidas do cliente e as fotos da equipe', () => {
    const tipos = p.passos.map((s) => s.tipo);
    expect(tipos[0]).toBe('cliente');
    const cliente = p.passos[0]!;
    expect(cliente.tipo === 'cliente' && cliente.falas).toEqual(['Oi', 'Tem sala no Centro?']);
    const fotos = p.passos.find((s) => s.tipo === 'equipe' && s.fotos > 0);
    expect(fotos).toMatchObject({ quem: 'Rafael', fotos: 2 });
    const texto = p.passos.find((s) => s.tipo === 'equipe' && s.fotos === 0);
    // A assinatura "*Janio:*" sai do texto: o nome já está no passo.
    expect(texto).toMatchObject({ quem: 'Janio', texto: 'A sala fica no primeiro andar.' });
    for (let i = 1; i < p.passos.length; i++) {
      expect(Date.parse(p.passos[i]!.em)).toBeGreaterThanOrEqual(Date.parse(p.passos[i - 1]!.em));
    }
  });

  it('não repete a mensagem do Corretor como mensagem solta', () => {
    expect(p.passos.filter((s) => s.tipo === 'auto')).toHaveLength(0);
    const r = p.passos.find((s) => s.id === 't1');
    expect(r).toMatchObject({ tipo: 'agente', agente: 'corretor', para: 'cliente' });
    expect(r?.tipo === 'agente' && r.blocos[1]?.texto).toBe(
      'Pergunta por sala; o cadastro do imóvel tem o valor.',
    );
  });

  it('marca o que não teve trabalho como leve e o erro como erro', () => {
    expect(p.passos.find((s) => s.id === 't2')).toMatchObject({ leve: true });
    expect(p.passos.find((s) => s.id === 't4')).toMatchObject({ erro: true, grupo: 'Deu erro' });
  });

  it('o Diretor vem antes do agente que ele chamou, no mesmo instante', () => {
    const i = p.passos.findIndex((s) => s.tipo === 'diretor');
    expect(p.passos[i + 1]?.id).toBe('t4');
  });

  it('"Quem fez o quê" conta exatamente o que o filtro mostra', () => {
    const r = quemFezOQue(p.passos);
    expect(r.map((x) => x.agente)).toEqual(['diretor', 'corretor', 'funil', 'avaliadora']);
    for (const x of r) {
      expect(x.total).toBe(p.passos.filter((s) => doAgente(s, x.agente)).length);
      expect(x.itens.reduce((n, i) => n + i.n, 0)).toBe(x.total);
    }
  });

  it('devolve nulo quando o banco não mandou a conversa', () => {
    expect(montarProcessoDaConversa(null, AGORA)).toBeNull();
    expect(montarProcessoDaConversa({}, AGORA)).toBeNull();
  });
});

describe('lerListaDosProcessos', () => {
  it('junta conversas e dias do mercado, do mais novo para o mais antigo', () => {
    const l = lerListaDosProcessos(
      {
        clientes: [
          {
            conversation_id: CONVERSA,
            nome: 'Maria',
            com_quem: 'cliente',
            temperatura: 'quente',
            comeco: '2026-12-13T10:00:00-03:00',
            fim: '2026-12-14T13:00:00-03:00',
            agentes: ['corretor', 'funil', 'qualquer'],
            ultima_entrada: '2026-12-14T12:01:00-03:00',
            ultima_saida: '2026-12-14T12:40:00-03:00',
            funil: { perfil: { finalidade: 'venda', tipos: ['terreno'], bairros: ['Pipa'] } },
          },
        ],
        mercado: [
          {
            dia: '2026-12-14',
            comeco: '2026-12-14T06:00:00-03:00',
            fim: '2026-12-14T14:00:00-03:00',
            coleta: true,
            agentes: ['cientista'],
          },
        ],
        titulos: {},
        diretor: {
          hoje: 3,
          ultima: { em: '2026-12-14T08:00:00-03:00', tarefa: 'avisar_vantagens', quantos: 1 },
        },
      },
      AGORA,
    )!;
    expect(l.itens.map((x) => x.id)).toEqual(['m:2026-12-14', `c:${CONVERSA}`]);
    const c = l.itens[1]!;
    expect(c.agentes).toEqual(['corretor', 'funil']);
    expect(c.assunto).toBe('Terreno · Pipa · compra');
    expect(c.estado).toBe('Esperando resposta desde hoje às 12:40');
    expect(l.itens[0]!.assunto).toBe(
      'Coleta de segunda, terrenos para captar e o público de cada anúncio',
    );
    expect(l.diretor).toEqual({
      hoje: 3,
      ultima: { em: '2026-12-14T08:00:00-03:00', texto: 'Pediu à Cientista o aviso das vantagens' },
    });
  });

  it('é nulo para quem não é admin nem gestor', () => {
    expect(lerListaDosProcessos(null)).toBeNull();
  });
});

describe('montarProcessoDoMercado', () => {
  it('conta a coleta e o que cada agente entregou no dia', () => {
    const p = montarProcessoDoMercado(
      {
        dia: '2026-12-14',
        coletas: [],
        estudos: [{ imovel_codigo: 'TE0001_IMOVA', vantagens: 2 }],
        esperando: { vantagens: 2, imoveis: 1, desde: '2026-12-01' },
        passagens: [],
        tarefas: [],
        titulos: {},
      },
      AGORA,
    )!;
    expect(p.id).toBe('m:2026-12-14');
    expect(p.tipo).toBe('mercado');
    expect(p.conversa).toBeNull();
    expect(p.agora).toContain('2 vantagens esperam a aprovação de um admin');
    expect(p.assunto).toBe('Conselhos de venda e o público de cada anúncio');
  });

  it('dia sem nada pronto', () => {
    const p = montarProcessoDoMercado({ dia: '2026-12-14' }, AGORA)!;
    expect(p.agora).toBe('Nada pronto ainda hoje.');
  });
});

describe('lerAcoesDoAgente', () => {
  it('liga cada ação ao processo dela, sem as linhas leves, do mais novo para o mais antigo', () => {
    const a = lerAcoesDoAgente({
      agente: 'funil',
      tarefas: [
        {
          id: 7,
          agente: 'funil',
          tarefa: 'ler_conversa',
          situacao: 'feito',
          comecou_em: '2026-12-14T10:00:00-03:00',
          conversation_id: CONVERSA,
          nome: 'Maria',
          saida: { intencao: 'QUER_ALUGAR', motivo: 'Quer sala.' },
        },
        {
          id: 8,
          agente: 'funil',
          tarefa: 'ler_conversa',
          situacao: 'nada_a_fazer',
          motivo: 'sem_mensagem_nova',
          comecou_em: '2026-12-14T11:00:00-03:00',
          conversation_id: CONVERSA,
          nome: 'Maria',
        },
      ],
      passagens: [],
      mudancas: [
        {
          id: 5,
          em: '2026-12-14T12:00:00-03:00',
          de: 'frio',
          para: 'morno',
          conversation_id: CONVERSA,
          nome: 'Maria',
        },
      ],
      etapas: [],
    });
    expect(a.map((x) => x.passo.id)).toEqual(['m5', 't7']);
    expect(a[1]).toMatchObject({ processo: `c:${CONVERSA}`, nomeDoProcesso: 'Maria' });
    expect(principalDaAcao(a[1]!.passo)).toBe('Quer sala.');
  });
});

describe('acoesNoMercado', () => {
  it('tira dos dias do mercado o que o agente fez, sem as linhas leves', () => {
    const dia = montarProcessoDoMercado(
      {
        dia: '2026-12-14',
        coletas: [
          {
            fonte: 'olx',
            inicio: '2026-12-14T06:00:00-03:00',
            situacao: 'ok',
            quantos: 10,
            novos: 2,
          },
        ],
        tarefas: [
          {
            id: 3,
            agente: 'cientista',
            tarefa: 'coletar',
            situacao: 'nada_a_fazer',
            comecou_em: '2026-12-14T07:00:00-03:00',
          },
        ],
      },
      AGORA,
    );
    const a = acoesNoMercado([dia, null], 'cientista');
    expect(a.length).toBeGreaterThan(0);
    expect(a.every((x) => x.processo === 'm:2026-12-14')).toBe(true);
    expect(a.some((x) => x.passo.id === 't3')).toBe(false);
  });
});

describe('textos', () => {
  it('limpar tira os bastidores e chama a IA de Corretor', () => {
    expect(limpar('*Rafael:* A IA disse que a FICHA 3 (b) vale (m3)', 'Ana')).toBe(
      'O Corretor disse que o cadastro do imóvel vale',
    );
    expect(limpar('Olá [[NOME_1]], o TE0007_IMOVA (sem messageId)', 'Ana')).toBe(
      'Olá Ana, o TE0007',
    );
    expect(limpar('valor já informado em m3; vendido (FICHA 4 a)', 'Ana')).toBe(
      'valor já informado antes; vendido (o cadastro do imóvel)',
    );
  });

  it('datas no fuso de Natal', () => {
    expect(nomeDoDia('2026-12-14', AGORA)).toBe('Hoje, 14/12');
    expect(nomeDoDia('2026-12-13', AGORA)).toBe('Ontem, 13/12');
    expect(nomeDoDia('2026-12-09', AGORA)).toBe('quarta, 09/12');
    expect(diaCurto('2026-12-10', AGORA)).toBe('10/12');
  });

  it('estado da conversa', () => {
    expect(estadoDaConversa('sem_interesse', null, null, 'Ana', AGORA)).toBe(
      'Concluída · sem interesse',
    );
    expect(estadoDaConversa('sumiu', null, null, 'Ana', AGORA)).toBe(
      'Concluída · parou de responder',
    );
    expect(estadoDaConversa('despediu', null, null, 'Ana', AGORA)).toBe('Concluída · se despediu');
    expect(
      estadoDaConversa(
        null,
        '2026-12-14T14:00:00-03:00',
        '2026-12-14T13:00:00-03:00',
        'Ana',
        AGORA,
      ),
    ).toBe('Ana escreveu hoje às 14:00');
  });

  it('pedido do Diretor é uma frase inteira', () => {
    expect(
      pedidoDoDiretor(
        {
          tarefa: 'avaliar_atendimento',
          porque: null,
          quantos: 1,
          em: '2026-12-14T04:00:00-03:00',
        },
        'Ana',
      ).texto,
    ).toBe('pediu a nota do atendimento de 13/12, porque ninguém escreveu nas últimas horas');
  });

  it('título curto e para quem', () => {
    expect(tituloCurto('Casa no Centro - linda | 3 quartos')).toBe('Casa no Centro');
    expect(paraQuem('ficha', 'Ana')).toBe('a ficha de Ana');
    expect(paraQuem('cliente', 'Ana')).toBe('Ana');
  });
});
