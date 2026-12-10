import { describe, expect, it } from 'vitest';

import { lerAviso } from './ao-vivo';
import {
  type TarefaDoFluxo,
  caminhoDoFluxo,
  comunicacaoDoAgente,
  fraseDoPasso,
  juntarComAoVivo,
  lerPassagemAoVivo,
  lerTarefasDoFluxo,
  montarFluxos,
  nomeDaPonta,
  passadasPeloDiretor,
  passosDaTarefa,
  ultimasPassagens,
} from './fluxo';

/**
 * O fluxo dos agentes (Imova, 03/12/2026). O que estes casos protegem: cada tarefa do diário
 * vira "quem passou → agente" e "agente → para quem entregou", o trabalho que nasce do resultado
 * de outro agente mostra esse agente (Cientista → Oportunidades), as conversas e o mercado viram
 * fluxos, e o que chega ao vivo aparece antes de o diário ser relido.
 */

const t = (o: Partial<TarefaDoFluxo>): TarefaDoFluxo => ({
  id: 'tarefa:1',
  agente: 'corretor',
  tarefa: 'responder',
  situacao: 'feito',
  comecou: Date.parse('2026-12-03T13:32:49-03:00'),
  terminou: Date.parse('2026-12-03T13:32:53-03:00'),
  conversa: 'c1',
  cliente: 'Mariana',
  comQuem: 'cliente',
  imovel: null,
  motivo: 'respondeu',
  numeros: {},
  resultados: [],
  ...o,
});

const seta = (x: TarefaDoFluxo) =>
  passosDaTarefa(x).map((p) => `${nomeDaPonta(p.de)} → ${nomeDaPonta(p.para)}: ${fraseDoPasso(p)}`);

describe('cada tarefa: o pedido e a entrega', () => {
  it('mensagem de cliente: o Diretor passa ao Corretor, que responde ao cliente', () => {
    expect(seta(t({}))).toEqual([
      'Diretor → Corretor: Responder Mariana',
      'Corretor → Mariana: Respondeu',
    ]);
  });

  it('o terreno da coleta: Cientista → Oportunidades → Equipe', () => {
    const x = t({
      agente: 'oportunidades',
      tarefa: 'avaliar_oportunidade',
      conversa: null,
      cliente: null,
      comQuem: null,
      motivo: 'aberta',
    });
    expect(seta(x)).toEqual([
      'Cientista → Oportunidades: Um terreno pedindo bem menos que os parecidos, para analisar',
      'Oportunidades → Equipe: Uma oportunidade boa para captar',
    ]);
    expect(seta({ ...x, motivo: 'descartada_ia' })[1]).toBe(
      'Oportunidades → Diário: Um terreno descartado (parecia erro do anúncio)',
    );
  });

  it('o cliente que esquentou: Funil → Avaliadora', () => {
    const x = t({ agente: 'avaliadora', tarefa: 'aprender_acerto', motivo: 'nao_ajudou' });
    expect(seta(x)).toEqual([
      'Funil → Avaliadora: Mariana esquentou: o que deu certo?',
      'Avaliadora → Diário: Não foi a nossa mensagem: nada para aprender',
    ]);
  });

  it('pedido de decisão vai aos admins; erro aparece como erro', () => {
    expect(seta(t({ motivo: 'pediu_decisao' }))[1]).toBe(
      'Corretor → Admins: Pediu uma decisão sobre Mariana',
    );
    expect(seta(t({ situacao: 'erro', motivo: null }))[1]).toBe('Corretor → Equipe: Deu erro');
  });

  it('o silêncio do Corretor não aparece como resposta: nada foi ao cliente', () => {
    expect(seta(t({ motivo: 'nao_responder' }))[1]).toBe(
      'Corretor → Diário: Não respondeu: Mariana só encerrou',
    );
  });

  it('a conversa que o Corretor concluiu (07/12): o cliente encerrou → Corretor → Equipe', () => {
    const x = t({ tarefa: 'concluir_conversa', motivo: 'cliente_so_encerrou' });
    expect(seta(x)).toEqual([
      'Mariana → Corretor: Mariana só encerrou, e nada ficou pendente',
      'Corretor → Equipe: Concluiu a conversa com Mariana: saiu do Meu dia',
    ]);
  });

  it('a conversa de quem não tem mais interesse (10/12): o cliente → Corretor → Equipe', () => {
    const x = t({ tarefa: 'concluir_conversa', motivo: 'cliente_sem_interesse' });
    expect(seta(x)).toEqual([
      'Mariana → Corretor: Mariana não tem mais interesse, e nada ficou pendente',
      'Corretor → Equipe: Concluiu a conversa com Mariana: saiu do Meu dia',
    ]);
  });

  it('a etapa que o Funil mudou (07/12): Diretor → Funil → Equipe, que pode desfazer', () => {
    const x = t({ agente: 'funil', tarefa: 'mudar_etapa', motivo: 'visita_na_agenda' });
    expect(seta(x)).toEqual([
      'Diretor → Funil: Ver se a etapa de Mariana muda',
      'Funil → Equipe: Etapa de Mariana mudada (a equipe pode desfazer)',
    ]);
  });

  it('tarefa em andamento: só o pedido, marcado como "fazendo"', () => {
    const p = passosDaTarefa(t({ situacao: 'fazendo', terminou: null }));
    expect(p).toHaveLength(1);
    expect(p[0]!.situacao).toBe('fazendo');
  });
});

describe('os fluxos', () => {
  it('a conversa junta Corretor e Funil; o mercado do dia junta coleta e oportunidades', () => {
    const base = Date.parse('2026-12-03T06:00:00-03:00');
    const tarefas = [
      t({ id: 'tarefa:1' }),
      t({
        id: 'tarefa:2',
        agente: 'funil',
        tarefa: 'ler_conversa',
        motivo: null,
        comecou: Date.parse('2026-12-03T13:33:30-03:00'),
        terminou: Date.parse('2026-12-03T13:33:35-03:00'),
      }),
      t({
        id: 'coleta:1',
        agente: 'cientista',
        tarefa: 'coletar',
        conversa: null,
        cliente: null,
        comQuem: null,
        motivo: null,
        numeros: { fonte: 'olx', novos: 7 },
        comecou: base,
        terminou: base + 60_000,
      }),
      ...[1, 2, 3].map((i) =>
        t({
          id: `tarefa:o${i}`,
          agente: 'oportunidades',
          tarefa: 'avaliar_oportunidade',
          conversa: null,
          cliente: null,
          comQuem: null,
          motivo: 'aberta',
          comecou: base + 4 * 3_600_000 + i * 5_000,
          terminou: base + 4 * 3_600_000 + i * 5_000 + 3_000,
        }),
      ),
    ];
    const f = montarFluxos(tarefas);
    const conversa = f.find((x) => x.tipo === 'conversa')!;
    expect(conversa.titulo).toBe('Mariana');
    expect(conversa.agentes).toEqual(['corretor', 'funil']);
    expect(conversa.link).toBe('/conversas?cliente=c1');

    const mercado = f.find((x) => x.tipo === 'mercado')!;
    expect(
      mercado.passos.map(
        (p) => `${nomeDaPonta(p.de)} → ${nomeDaPonta(p.para)}: ${fraseDoPasso(p)}`,
      ),
    ).toEqual([
      'Diretor → Cientista: Coletar o mercado (olx)',
      'Cientista → Oportunidades: 7 anúncios novos do mercado (olx)',
      'Cientista → Oportunidades: 3 terrenos pedindo bem menos que os parecidos, para analisar',
      'Oportunidades → Equipe: 3 oportunidades boas para captar',
    ]);
  });

  it('o que está acontecendo fica no topo', () => {
    const f = montarFluxos([
      t({ id: 'tarefa:1', conversa: 'c1', comecou: 1_000, terminou: 2_000 }),
      t({
        id: 'tarefa:2',
        conversa: 'c2',
        cliente: 'Rafael',
        comecou: 500,
        situacao: 'fazendo',
        terminou: null,
      }),
    ]);
    expect(f[0]!.titulo).toBe('Rafael');
    expect(f[0]!.aoVivo).toBe(true);
  });

  it('a conversa parada por mais de 3 horas vira outro fluxo', () => {
    const f = montarFluxos([
      t({ id: 'tarefa:1', comecou: 0, terminou: 1_000 }),
      t({ id: 'tarefa:2', comecou: 4 * 3_600_000, terminou: 4 * 3_600_000 + 1_000 }),
    ]);
    expect(f.filter((x) => x.tipo === 'conversa')).toHaveLength(2);
  });
});

describe('o que chega ao vivo', () => {
  it('a tarefa nova aparece antes de o diário ser relido, e o fim vale sobre o "fazendo"', () => {
    const aviso = lerAviso({
      id: 77,
      agente: 'corretor',
      tarefa: 'responder',
      situacao: 'fazendo',
      comecou_em: '2026-12-03T16:40:00Z',
      conversation_id: 'c9',
    })!;
    const juntas = juntarComAoVivo([], [{ ...aviso, quem: 'Mariana' }]);
    expect(juntas).toHaveLength(1);
    expect(juntas[0]).toMatchObject({ id: 'tarefa:77', cliente: 'Mariana', situacao: 'fazendo' });

    const doDiario = [t({ id: 'tarefa:77', situacao: 'fazendo', terminou: null })];
    const fechado = { ...aviso, situacao: 'feito', terminou: Date.parse('2026-12-03T16:40:04Z') };
    expect(juntarComAoVivo(doDiario, [fechado])[0]).toMatchObject({ situacao: 'feito' });
  });
});

describe('a ficha', () => {
  it('a comunicação do agente: de quem recebeu e para quem enviou, sem teste', () => {
    const tarefas = [
      t({ id: 'tarefa:1' }),
      t({ id: 'tarefa:2', motivo: 'pediu_decisao' }),
      t({ id: 'tarefa:3', comQuem: 'teste' }),
      t({ id: 'tarefa:4', agente: 'avaliadora', tarefa: 'avaliar_atendimento', motivo: null }),
    ];
    expect(comunicacaoDoAgente('corretor', tarefas)).toEqual({
      recebeu: [{ com: 'Diretor', n: 2 }],
      // O atendimento que a Avaliadora avaliou conta como enviado pelo Corretor a ela.
      enviou: [
        { com: 'Clientes', n: 1 },
        { com: 'Admins', n: 1 },
        { com: 'Avaliadora', n: 1 },
      ],
    });
    expect(comunicacaoDoAgente('avaliadora', tarefas).recebeu).toEqual([{ com: 'Corretor', n: 1 }]);
    expect(passadasPeloDiretor(tarefas)).toEqual([{ com: 'Corretor', n: 2 }]);
  });

  it('lê o que o banco devolve e recusa linha sem agente conhecido', () => {
    const l = lerTarefasDoFluxo([
      {
        id: 'tarefa:5',
        agente: 'funil',
        tarefa: 'ler_conversa',
        situacao: 'feito',
        comecou_em: '2026-12-03T10:00:00-03:00',
        terminou_em: '2026-12-03T10:00:04-03:00',
        conversation_id: 'c1',
        cliente: 'Ana',
        com_quem: 'cliente',
        resultados: [{ tipo: 'cliente_respondeu' }],
      },
      { id: 'x', agente: 'robo', tarefa: 'a', comecou_em: '2026-12-03T10:00:00Z' },
    ]);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({
      agente: 'funil',
      cliente: 'Ana',
      resultados: ['o cliente respondeu'],
    });
  });
});

describe('as passagens do Diretor (Etapa 2)', () => {
  const linha = {
    id: 'passagem:7',
    agente: 'diretor',
    tarefa: 'avaliar_oportunidade',
    situacao: 'feito',
    comecou_em: '2026-12-03T06:56:00-03:00',
    terminou_em: '2026-12-03T06:56:00-03:00',
    conversation_id: null,
    motivo: 'coleta_acabou',
    numeros: { para: 'oportunidades', quantos: 12 },
  };

  it('a linha do diário vira uma passagem para o agente, com o porquê e quantos', () => {
    const [p] = lerTarefasDoFluxo([linha]);
    expect(p).toMatchObject({
      id: 'passagem:7',
      agente: 'oportunidades',
      passagem: { porque: 'coleta_acabou', quantos: 12 },
    });
    expect(seta(p!)).toEqual([
      'Diretor → Oportunidades: A coleta acabou: analisar 12 terrenos novos',
    ]);
    expect(lerTarefasDoFluxo([{ ...linha, numeros: { para: 'robo' } }])).toEqual([]);
  });

  it('o aviso das vantagens para aprovar (09/12) é passado ao Cientista', () => {
    const [p] = lerTarefasDoFluxo([
      {
        ...linha,
        id: 'passagem:8',
        tarefa: 'avisar_vantagens',
        motivo: 'vantagens_para_aprovar',
        numeros: { para: 'cientista', quantos: 19 },
      },
    ]);
    expect(p).toMatchObject({ agente: 'cientista' });
    expect(seta(p!)).toEqual(['Diretor → Cientista: 19 vantagens para aprovar: avisar no celular']);
  });

  it('a passagem que chega ao vivo entra antes de o diário ser relido, e o diário manda depois', () => {
    const vivo = lerPassagemAoVivo({
      id: 9,
      em: '2026-12-04T00:01:00-03:00',
      para: 'avaliadora',
      tarefa: 'avaliar_atendimento',
      porque: 'conversa_esfriou',
      quantos: 1,
      conversation_id: 'c1',
    })!;
    expect(vivo).toMatchObject({ id: 'passagem:9', agente: 'avaliadora', conversa: 'c1' });
    expect(lerPassagemAoVivo({ id: 1, agente: 'corretor', tarefa: 'responder' })).toBeNull();
    expect(juntarComAoVivo([], [], [vivo])).toHaveLength(1);
    const doDiario = [{ ...vivo, cliente: 'Mariana' }];
    expect(juntarComAoVivo(doDiario, [], [vivo])).toEqual(doDiario);
    expect(seta(doDiario[0]!)).toEqual([
      'Diretor → Avaliadora: A conversa com Mariana esfriou: avaliar o atendimento',
    ]);
  });

  it('no fluxo, a passagem anotada tira o pedido deduzido (não aparece duas vezes)', () => {
    const base = Date.parse('2026-12-03T06:56:00-03:00');
    const passagem = lerTarefasDoFluxo([
      { ...linha, tarefa: 'montar_publico', numeros: { para: 'prospeccao', quantos: 2 } },
    ])[0]!;
    const publico = (i: number) =>
      t({
        id: `tarefa:p${i}`,
        agente: 'prospeccao',
        tarefa: 'montar_publico',
        conversa: null,
        cliente: null,
        comQuem: null,
        motivo: null,
        comecou: base + i * 10_000,
        terminou: base + i * 10_000 + 3_000,
      });
    const mercado = montarFluxos([passagem, publico(1), publico(2)]).find(
      (f) => f.tipo === 'mercado',
    )!;
    expect(
      mercado.passos.map(
        (p) => `${nomeDaPonta(p.de)} → ${nomeDaPonta(p.para)}: ${fraseDoPasso(p)}`,
      ),
    ).toEqual([
      'Diretor → Prospecção: A coleta acabou: refazer o público de 2 anúncios',
      'Prospecção → Equipe: O público de 2 anúncios',
    ]);
  });

  it('a ficha do Diretor conta as passagens e, antes delas, o que a regra pediu', () => {
    const passagem = lerTarefasDoFluxo([linha])[0]!;
    const antes = t({ id: 'tarefa:1', comecou: Date.parse('2026-12-03T05:00:00-03:00') });
    const publicoAntigo = t({
      id: 'tarefa:2',
      agente: 'prospeccao',
      tarefa: 'montar_publico',
      conversa: null,
      comQuem: null,
    });
    expect(passadasPeloDiretor([passagem, antes, publicoAntigo])).toEqual([
      { com: 'Oportunidades', n: 12 },
      { com: 'Corretor', n: 1 },
      { com: 'Prospecção', n: 1 },
    ]);
    expect(ultimasPassagens([antes, passagem])).toEqual([
      {
        id: 'passagem:7',
        em: passagem.comecou,
        para: 'oportunidades',
        frase: 'A coleta acabou: analisar 12 terrenos novos',
      },
    ]);
    // A passagem é do Diretor: não entra na comunicação entre os agentes.
    expect(comunicacaoDoAgente('oportunidades', [passagem]).recebeu).toEqual([]);
  });
});

describe('o caminho de cada cliente (10/12/2026)', () => {
  const min = (m: number) => Date.parse('2026-12-10T14:00:00-03:00') + m * 60_000;
  const conversa = [
    t({ id: 'tarefa:1', comecou: min(0), terminou: min(0.1) }),
    t({ id: 'tarefa:2', comecou: min(5), terminou: min(5.1), motivo: 'enviou_link' }),
    t({ id: 'tarefa:3', comecou: min(9), terminou: min(9.1) }),
    t({
      id: 'tarefa:4',
      agente: 'funil',
      tarefa: 'ler_conversa',
      motivo: null,
      comecou: min(1),
      terminou: min(1.2),
    }),
    t({
      id: 'tarefa:5',
      agente: 'funil',
      tarefa: 'mudar_etapa',
      motivo: null,
      comecou: min(10),
      terminou: min(10.1),
      resultados: ['visita marcada'],
    }),
    t({
      id: 'tarefa:6',
      agente: 'corretor',
      tarefa: 'responder',
      motivo: 'pediu_decisao',
      comecou: min(12),
      terminou: min(12.1),
    }),
  ];

  it('quem escreveu, cada agente uma vez, o que foi para vocês e o que veio depois', () => {
    const [f] = montarFluxos(conversa);
    const c = caminhoDoFluxo(f!);
    expect(c.etapas.map((e) => [nomeDaPonta(e.ponta), ...e.linhas])).toEqual([
      ['Mariana', 'Escreveu'],
      ['Corretor', 'Respondeu 2 vezes', 'Mandou o link da agenda'],
      ['Funil', 'Temperatura e perfil de Mariana atualizados'],
    ]);
    expect(c.paraVoces).toEqual([
      'Etapa de Mariana mudada (a equipe pode desfazer)',
      'Pediu uma decisão sobre Mariana',
    ]);
    expect(c.depois).toEqual(['visita marcada']);
  });

  it('sem mensagem nova, não inventa que o cliente escreveu; só a passagem: "Recebeu"', () => {
    const passagem = lerTarefasDoFluxo([
      {
        id: 'passagem:9',
        agente: 'diretor',
        tarefa: 'avaliar_atendimento',
        situacao: 'feito',
        comecou_em: '2026-12-09T12:31:00-03:00',
        terminou_em: '2026-12-09T12:31:00-03:00',
        conversation_id: 'c9',
        cliente: 'Diego',
        motivo: 'conversa_esfriou',
        numeros: { para: 'avaliadora', quantos: 1 },
      },
    ]);
    const c = caminhoDoFluxo(montarFluxos(passagem)[0]!);
    expect(c.etapas.map((e) => [nomeDaPonta(e.ponta), ...e.linhas])).toEqual([
      ['Avaliadora', 'Recebeu: A conversa com Diego esfriou: avaliar o atendimento'],
    ]);
    expect(c.paraVoces).toEqual([]);
  });

  it('a tarefa andando aparece como "Trabalhando agora"; o erro fica na caixa do agente', () => {
    const andando = caminhoDoFluxo(
      montarFluxos([t({ situacao: 'fazendo', terminou: null, motivo: null })])[0]!,
    );
    expect(andando.etapas.at(-1)).toMatchObject({
      situacao: 'fazendo',
      linhas: ['Trabalhando agora: Responder Mariana: mensagem nova'],
    });
    const erro = caminhoDoFluxo(montarFluxos([t({ situacao: 'erro', motivo: null })])[0]!);
    expect(erro.etapas.at(-1)).toMatchObject({ situacao: 'erro', linhas: ['Deu erro'] });
    expect(erro.paraVoces).toEqual([]);
  });
});
