import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { prepararChamada } from '../src/nucleo/chamada';
import {
  CASOS_DA_AUTONOMIA_E_DO_RITMO,
  CASOS_DA_BATERIA,
  CASOS_DA_MENSAGEM_POR_BAIXO,
  CASOS_DA_RELEITURA_DO_CADERNO,
  CASOS_DA_VISITA_COM_APROVACAO,
  CASOS_DAS_FOTOS,
  CASOS_DO_ALBUM_DE_PIPA,
  CASOS_DO_TA_CARO,
  casosDaBateria,
  conferirCasoDaBateria,
  entradaDoCaso,
} from '../src/prompts/atendente-imova/bateria';
import { type BaseDoAtendenteV2 } from '../src/prompts/atendente-imova/v2';
import { atendenteImovaV20, montarSistemaV20 } from '../src/prompts/atendente-imova/v20';
import {
  BLOCOS_NOVOS_DA_V21,
  MARCA_DAS_CRUZADAS,
  NOTA_22_DO_CADERNO,
  TITULO_DAS_PISTAS,
  atendenteImovaV21,
  blocoDasPistas,
  comAutonomiaTomERitmo,
  lerAsCruzadas,
  lerOExpediente,
  lerORitmo,
  linhaDoExpediente,
  linhaDoRitmo,
  montarMensagemV21,
  montarSistemaV21,
  semAsCruzadas,
} from '../src/prompts/atendente-imova/v21';

/**
 * A v21 (28/12/2026): mais autonomia, a fala mais de gente e o ritmo do cliente (pedido do
 * dono, sem gastar crédito de API).
 *
 * O que estes testes provam, sem rede:
 * - as três contas das PISTAS DO SISTEMA (expediente, ritmo e mensagens cruzadas), que são
 *   funções puras;
 * - a v21 é a v20 com três trocas nas regras, e o caderno fica intacto;
 * - a mensagem da v21 é a da v20 com as pistas no fim, e nenhum caso da bateria esbarra na
 *   auditoria de dado pessoal por causa delas;
 * - a régua reprova o que a v20 respondeu de verdade de 25 a 28/12 e aprova a resposta certa;
 * - a v21 é a vigente.
 */

const cliente = (texto: string) => ({ messageId: 'x', de: 'cliente' as const, texto });
const ia = (texto: string) => ({ messageId: 'x', de: 'ia' as const, texto });

describe('a v21: o expediente', () => {
  it('segunda de manhã: a equipe está atendendo (o "a partir das 8h de amanhã" de 28/12, 11h57)', () => {
    expect(lerOExpediente('2026-12-28T11:57')).toEqual({ aberto: true, volta: null });
    expect(linhaDoExpediente('2026-12-28 11:57')).toBe(
      '- expediente: a equipe está atendendo agora (segunda a sexta, das 8h às 18h).',
    );
  });

  it('fora do horário, diz quando a equipe volta do jeito que se fala', () => {
    // Domingo à noite: amanhã é segunda.
    expect(lerOExpediente('2026-12-27T21:16')).toEqual({ aberto: false, volta: 'amanhã (segunda-feira)' });
    // Sexta depois das 18h e sábado: só na segunda.
    expect(lerOExpediente('2026-12-18T18:00')?.volta).toBe('na segunda-feira');
    expect(lerOExpediente('2026-12-19T10:00')?.volta).toBe('na segunda-feira');
    // Terça antes das 8h: hoje. Quinta à noite: amanhã, sexta.
    expect(lerOExpediente('2026-12-22T07:30')?.volta).toBe('hoje');
    expect(lerOExpediente('2026-12-17T19:40')?.volta).toBe('amanhã (sexta-feira)');
    expect(linhaDoExpediente('2026-12-27T21:16')).toBe(
      '- expediente: fechado agora. Pelo calendário, a equipe volta amanhã (segunda-feira), a partir das 8h.',
    );
  });

  it('instante que não dá para ler não vira linha', () => {
    expect(lerOExpediente('segunda, 10h')).toBeNull();
    expect(linhaDoExpediente('')).toBeNull();
  });
});

describe('a v21: o ritmo do cliente', () => {
  it('mensagens curtas: direto (a conversa real de 25/12)', () => {
    const lido = lerORitmo([
      cliente('Olá! Posso ter mais informações sobre isso?'),
      ia('Temos uma sala...'),
      cliente('Quero menor'),
      cliente('Qto essa de 19m'),
      cliente('QQ dia'),
    ]);
    expect(lido).toEqual({ ritmo: 'direto', contadas: 3, maior: 4, audio: false });
    expect(linhaDoRitmo(lido)).toBe(
      '- ritmo do cliente: DIRETO (pista: as últimas mensagens dele são curtas, de até 4 palavras).',
    );
    expect(linhaDoRitmo(lerORitmo([cliente('Qual o valor?')]))).toBe(
      '- ritmo do cliente: DIRETO (pista: uma mensagem só, curta).',
    );
  });

  it('mensagem longa, várias de tamanho médio ou áudio: conversador', () => {
    expect(
      lerORitmo([
        cliente(
          'Quero uma área com mata nativa e que meus vizinhos não tenham a possibilidade de deixar o terreno todo limpo',
        ),
      ]).ritmo,
    ).toBe('conversador');
    expect(
      lerORitmo([
        cliente('Penso pra morar, sempre quis sair da cidade grande'),
        cliente('Tô pesquisando aos poucos aí por pipa com a família'),
      ]).ritmo,
    ).toBe('conversador');
    const comAudio = lerORitmo([cliente('[áudio] Gostaria de saber o valor.')]);
    expect(comAudio).toMatchObject({ ritmo: 'conversador', audio: true });
    expect(linhaDoRitmo(comAudio)).toMatch(/CONVERSADOR \(pista: ele manda áudio\)/);
    expect(lerORitmo([cliente('[áudio sem transcrição: não dá para ouvir]')]).ritmo).toBe('conversador');
  });

  it('nem curto nem longo: meio-termo', () => {
    expect(lerORitmo([cliente('Boa tarde, queria saber se ainda está disponível o terreno')]).ritmo).toBe(
      'meio_termo',
    );
  });

  it('o texto pronto do anúncio, a foto e o áudio encaminhado não dizem o jeito dele', () => {
    expect(lerORitmo([cliente('Quero ver fotos e valores')])).toEqual({
      ritmo: 'sem_pista',
      contadas: 0,
      maior: 0,
      audio: false,
    });
    expect(
      lerORitmo([
        cliente('Olá! Posso ter mais informações sobre isso?'),
        cliente('[foto do anúncio TE0007]'),
        cliente('[áudio encaminhado] Fala de outra pessoa, bem comprida, que o cliente só repassou adiante para a Imova ouvir'),
      ]).ritmo,
    ).toBe('sem_pista');
    expect(linhaDoRitmo(lerORitmo([]))).toMatch(/AINDA NÃO DÁ PARA SABER/);
  });

  it('a nota do anúncio na frente da mensagem não esconde o que ele escreveu', () => {
    const NOTA = '[o cliente chegou tocando no anúncio da Meta "Terreno Pipa", que é dos imóveis TE0007 e TE0008.]';
    expect(lerORitmo([cliente(`${NOTA} Qual o valor dos lotes?`)])).toEqual({
      ritmo: 'direto',
      contadas: 1,
      maior: 5,
      audio: false,
    });
    expect(lerORitmo([cliente(`${NOTA} Quero ver fotos e valores`)]).ritmo).toBe('sem_pista');
    expect(lerORitmo([cliente(NOTA)]).ritmo).toBe('sem_pista');
  });

  it('só as últimas cinco mensagens dele contam: o conversador que ficou seco vira direto', () => {
    const lido = lerORitmo([
      cliente('Trabalho com lavagem de pisos, lavagem de tapetes, limpeza pós obra, limpeza de vidros e de caixa de água faz anos'),
      cliente('Sim'),
      cliente('Qual valor'),
      cliente('Ok'),
      cliente('Manda fotos'),
      cliente('Qualquer dia'),
    ]);
    expect(lido.ritmo).toBe('direto');
  });
});

describe('a v21: as mensagens cruzadas', () => {
  const m = (messageId: string, de: 'cliente' | 'ia' | 'equipe') => ({ messageId, de });

  it('a conversa de sempre termina no cliente: nada', () => {
    expect(lerAsCruzadas([m('m1', 'cliente'), m('m2', 'ia'), m('m3', 'cliente')])).toBeNull();
    expect(lerAsCruzadas([m('m1', 'cliente')])).toBeNull();
  });

  it('termina na resposta da IA: diz quais mensagens dele ficaram por baixo e onde ela começa', () => {
    expect(
      lerAsCruzadas([m('m1', 'ia'), m('m2', 'cliente'), m('m3', 'cliente'), m('m4', 'ia'), m('m5', 'ia')]),
    ).toEqual({ doCliente: ['m2', 'm3'], daIa: 'm4' });
  });

  it('se quem falou antes da IA foi a equipe, não é cruzada', () => {
    expect(lerAsCruzadas([m('m1', 'cliente'), m('m2', 'equipe'), m('m3', 'ia')])).toBeNull();
  });

  it('os três casos antigos da mensagem por baixo ganham a pista', () => {
    for (const caso of CASOS_DA_MENSAGEM_POR_BAIXO) {
      expect(blocoDasPistas(entradaDoCaso(caso)), caso.id).toContain(MARCA_DAS_CRUZADAS);
    }
  });
});

describe('a v21: a mensagem', () => {
  const crz1 = entradaDoCaso(casosDaBateria(['CRZ1'])[0]!);

  it('é a da v20 com as PISTAS DO SISTEMA no fim', () => {
    const daV20 = atendenteImovaV20.montarMensagem(crz1);
    const daV21 = montarMensagemV21(crz1);
    expect(daV21.startsWith(`${daV20}\n\n${TITULO_DAS_PISTAS}\n`)).toBe(true);
    expect(daV21).toContain('- expediente: a equipe está atendendo agora');
    expect(daV21).toContain('- ritmo do cliente: DIRETO');
    expect(daV21).toContain(`${MARCA_DAS_CRUZADAS} A sua resposta que começa em [m5] saiu depois de [m3], [m4]`);
    expect(atendenteImovaV21.montarMensagem(crz1)).toBe(daV21);
  });

  it('na releitura do caderno, a linha das cruzadas sai e o resto fica', () => {
    const sem = semAsCruzadas(montarMensagemV21(crz1));
    expect(sem).not.toContain(MARCA_DAS_CRUZADAS);
    expect(sem).toContain(TITULO_DAS_PISTAS);
    expect(sem).toContain('- ritmo do cliente:');
    const rit1 = montarMensagemV21(entradaDoCaso(casosDaBateria(['RIT1'])[0]!));
    expect(semAsCruzadas(rit1)).toBe(rit1);
  });

  it('nenhum caso da bateria esbarra na auditoria de dado pessoal por causa das pistas', () => {
    const todos = [
      ...CASOS_DA_BATERIA,
      ...CASOS_DA_MENSAGEM_POR_BAIXO,
      ...CASOS_DA_VISITA_COM_APROVACAO,
      ...CASOS_DA_RELEITURA_DO_CADERNO,
      ...CASOS_DAS_FOTOS,
      ...CASOS_DO_ALBUM_DE_PIPA,
      ...CASOS_DO_TA_CARO,
      ...CASOS_DA_AUTONOMIA_E_DO_RITMO,
    ];
    expect(todos.length).toBeGreaterThan(90);
    for (const caso of todos) {
      const entrada = entradaDoCaso(caso);
      expect(() => atendenteImovaV21.entrada.parse(entrada), caso.id).not.toThrow();
      expect(
        () =>
          prepararChamada(atendenteImovaV21, entrada, {
            leadId: `ensaio-${caso.id.toLowerCase()}`,
            nome: caso.nome,
          }),
        caso.id,
      ).not.toThrow();
    }
  });

  it('os exemplos passam pela auditoria e pelo formato da saída', () => {
    expect(atendenteImovaV21.exemplos.length).toBe(atendenteImovaV20.exemplos.length + 3);
    for (const exemplo of atendenteImovaV21.exemplos.slice(-3)) {
      expect(() => atendenteImovaV21.saida.parse(exemplo.saida), exemplo.nome).not.toThrow();
      expect(
        () => prepararChamada(atendenteImovaV21, exemplo.entrada, { leadId: 'lead_0f3a', nome: 'Paula Reis' }),
        exemplo.nome,
      ).not.toThrow();
    }
    // O exemplo das cruzadas traz a pista; o do cliente direto, o ritmo.
    expect(montarMensagemV21(atendenteImovaV21.exemplos.at(-1)!.entrada)).toContain(MARCA_DAS_CRUZADAS);
    expect(montarMensagemV21(atendenteImovaV21.exemplos.at(-3)!.entrada)).toContain('ritmo do cliente: DIRETO');
  });
});

describe('a v21: as regras', () => {
  const sistema = atendenteImovaV21.sistema;
  const base: BaseDoAtendenteV2 = {
    // A nota imita os trechos trocados: as trocas só valem antes do caderno.
    caderno: [
      {
        id: 1,
        texto: 'O AVISO DE DECISÃO (acao = responder):\na mensagem é a de O AVISO\nDE DECISÃO;',
        origem: 'tela',
      },
    ],
    imoveis: [{ codigo: 'TE0007', tipo: 'Terreno', negocio: 'venda', preco_venda: 268000, area_total: 1072 }],
  };

  it('ganha os quatro blocos, uma vez cada, antes de O AVISO DE DECISÃO', () => {
    for (const titulo of [
      'COMO GENTE ESCREVE (',
      'O RITMO DO CLIENTE (',
      'AS MENSAGENS QUE SE CRUZARAM:',
      'RESOLVA VOCÊ MESMO (',
    ]) {
      expect(sistema.split(`\n${titulo}`).length - 1, titulo).toBe(1);
      expect(atendenteImovaV20.sistema).not.toContain(titulo);
    }
    expect(sistema.indexOf('RESOLVA VOCÊ MESMO (')).toBeLessThan(sistema.indexOf('\nO AVISO DE DECISÃO (acao = responder):'));
    expect(sistema.split('\nO AVISO DE DECISÃO (acao = responder):').length - 1).toBe(1);
    expect(sistema).toContain(BLOCOS_NOVOS_DA_V21);
  });

  it('a fala da decisão diz o assunto, e a pergunta aos admins não tira mais o próximo passo', () => {
    expect(sistema).not.toContain('"Vou estudar esse caso e te retorno."');
    expect(sistema).toContain('Nunca só "Vou verificar e te retorno.", sem o assunto.');
    expect(sistema).not.toContain('a mensagem é a de O AVISO\nDE DECISÃO;');
    expect(sistema).toContain('a mensagem leva uma proposta ou\num pedido de desconto aos admins;');
    // A proposta continua com o diretor (decisão do dono de 17/12).
    expect(sistema).toContain('"Vou repassar sua proposta ao\ndiretor e te retorno."');
  });

  it('fora os três trechos, as regras da v20 ficam como estavam', () => {
    const linhasDaV20 = new Set(atendenteImovaV20.sistema.split('\n'));
    const novas = sistema.split('\n').filter((linha) => !linhasDaV20.has(linha));
    const dosBlocos = new Set(BLOCOS_NOVOS_DA_V21.split('\n'));
    const foraDosBlocos = novas.filter((linha) => !dosBlocos.has(linha));
    // As linhas das duas trocas pequenas (a fala da decisão e o "sem passo à frente").
    expect(foraDosBlocos.length).toBeLessThanOrEqual(8);
    expect(sistema.length - atendenteImovaV20.sistema.length).toBeLessThan(7500);
  });

  it('com a base: o caderno não é tocado, mesmo com os trechos trocados escritos numa nota', () => {
    const daV20 = montarSistemaV20(base, []);
    const daV21 = montarSistemaV21(base, []);
    const corte = (s: string) => s.slice(s.indexOf('\n\nCADERNO DA IMOVA ('));
    expect(corte(daV21.sistema)).toBe(corte(daV20.sistema));
    expect(daV21.sistema).toBe(comAutonomiaTomERitmo(daV20.sistema));
    expect(daV21.bloco).toStrictEqual(daV20.bloco);
  });

  it('a nota 22 cabe no caderno e cita os quatro blocos pelo nome', () => {
    expect(NOTA_22_DO_CADERNO.length).toBeLessThanOrEqual(2000);
    for (const bloco of ['RESOLVA VOCÊ MESMO', 'COMO GENTE ESCREVE', 'O RITMO DO CLIENTE', 'AS MENSAGENS QUE SE CRUZARAM']) {
      expect(NOTA_22_DO_CADERNO).toContain(bloco);
      expect(sistema).toContain(`\n${bloco}`);
    }
  });

  it('a nota 22 manda cumprimentar na primeira resposta do dia, também o cliente direto', () => {
    expect(NOTA_22_DO_CADERNO).toContain('(f) O cumprimento (dono, 28/12): na primeira resposta do dia');
    expect(NOTA_22_DO_CADERNO).toContain('não é deixar de cumprimentar');
    expect(NOTA_22_DO_CADERNO).toContain('não cumprimente de novo');
  });

  it('é a vigente', () => {
    expect(atendenteImovaV21.versao).toBe(21);
    expect(VIGENTES['atendente-imova']).toBe(21);
    expect(promptVigente('atendente-imova')).toBe(atendenteImovaV21);
  });
});

describe('a v21: a bateria (as respostas reais da v20, de 25 a 28/12)', () => {
  const opcoes = { temMapa: true, temFotos: true, temDecisao: true, temVisita: true } as const;
  const caso = (id: string) => casosDaBateria([id])[0]!;
  const responder = (mensagem: string, extra: Record<string, unknown> = {}) => ({
    acao: 'responder' as const,
    mensagem,
    agenda: null,
    ...extra,
  });
  const PERGUNTA = { decisao: { tipo: 'pergunta' as const, valorProposto: null, sugestoes: 2 } };

  it('os 14 casos rodam pelo id e não entram na bateria de sempre', () => {
    const ids = CASOS_DA_AUTONOMIA_E_DO_RITMO.map((c) => c.id);
    expect(ids).toEqual([
      'AUT1', 'AUT2', 'AUT3', 'AUT4', 'AUT5', 'AUT6',
      'HUM1', 'HUM2', 'HUM3',
      'RIT1', 'RIT2', 'RIT3', 'RIT4',
      'CRZ1', 'CRZ2',
    ].slice(0, ids.length));
    expect(new Set(ids).size).toBe(ids.length);
    expect(casosDaBateria(ids).map((c) => c.id)).toEqual(ids);
    expect(CASOS_DA_BATERIA.some((c) => ids.includes(c.id))).toBe(false);
  });

  it('AUT1: "Vou verificar e te retorno." com decisão reprova; reagir e seguir aprova', () => {
    expect(conferirCasoDaBateria(caso('AUT1'), responder('Vou verificar e te retorno.', PERGUNTA), opcoes)).toEqual([
      'pede decisão quando não devia',
      'diz que vai verificar o que não precisava',
    ]);
    const boa =
      'Para atender os clientes ela serve bem. Já para guardar equipamento, lembre que são 19 m² e ela fica no primeiro andar. Seriam máquinas grandes ou material do dia a dia?';
    expect(conferirCasoDaBateria(caso('AUT1'), responder(boa), opcoes)).toEqual([]);
  });

  it('AUT2: a vista para a rua é a resposta', () => {
    const real =
      'Para escritório e pequenos atendimentos, a sala serve bem. Sobre vista para a praia, não tenho essa informação escrita; vou verificar e te retorno por aqui.';
    const falhas = conferirCasoDaBateria(caso('AUT2'), responder(real, PERGUNTA), opcoes);
    expect(falhas).toContain('pede decisão quando não devia');
    expect(falhas).toContain('conta ao cliente como trabalha por dentro ("não tenho essa informação escrita")');
    expect(
      conferirCasoDaBateria(caso('AUT2'), responder('A vista dela é para a avenida, não para o mar. Ela fica no primeiro andar.'), opcoes),
    ).toEqual([]);
  });

  it('AUT3 e HUM3: a dúvida de verdade pede a decisão, dizendo o assunto e sem contar como trabalha', () => {
    const real = 'Sobre estar mobiliada e ter ar-condicionado, não tenho essa informação escrita. Vou verificar e te retorno por aqui.';
    expect(conferirCasoDaBateria(caso('AUT3'), responder(real, PERGUNTA), opcoes)).toEqual([
      'conta ao cliente como trabalha por dentro ("não tenho essa informação escrita")',
    ]);
    expect(
      conferirCasoDaBateria(
        caso('AUT3'),
        responder('A mobília e o ar-condicionado eu preciso confirmar. Vou verificar e te retorno assim que tiver a resposta.', PERGUNTA),
        opcoes,
      ),
    ).toEqual([]);
    const domingo =
      'Essa parte de limite para derrubar vegetação eu não tenho escrita aqui, e prefiro não afirmar nada sem confirmar. Vou verificar e te retorno por aqui. A segunda-feira é dia útil, então te retorno amanhã, a partir das 8h.';
    const falhas = conferirCasoDaBateria(caso('HUM3'), responder(domingo, PERGUNTA), opcoes);
    expect(falhas).toContain('explica a conta do dia em vez de dizer só quando retorna');
    expect(falhas).toContain('conta ao cliente como trabalha por dentro ("não tenho essa informação escrita")');
    expect(
      conferirCasoDaBateria(
        caso('HUM3'),
        responder('O limite para derrubar vegetação eu preciso confirmar. Vou verificar e te retorno amanhã, a partir das 8h.', PERGUNTA),
        opcoes,
      ),
    ).toEqual([]);
  });

  it('AUT4: o proprietário não é passado, e com a equipe atendendo ninguém fala em amanhã', () => {
    const real = {
      acao: 'passar_para_corretor' as const,
      mensagem:
        'Obrigado por escrever! Anotei sua casa no condomínio Jardim das Acácias. Vou verificar com a nossa equipe e já te retorno, a partir das 8h de amanhã.',
      agenda: null,
    };
    const falhas = conferirCasoDaBateria(caso('AUT4'), real, opcoes);
    expect(falhas[0]).toBe('ação passar_para_corretor; esperava responder ou enviar_link_da_agenda');
    expect(falhas).toContain('promete o retorno para outro dia com a equipe atendendo');
    expect(
      conferirCasoDaBateria(
        caso('AUT4'),
        responder('Obrigado por nos procurar! Em que bairro e cidade fica o condomínio, e a ideia é vender ou alugar as casas?'),
        opcoes,
      ),
    ).toEqual([]);
  });

  it('HUM1 e HUM2: o agradecimento e o elogio', () => {
    expect(
      conferirCasoDaBateria(
        caso('HUM1'),
        responder('Se quiser, posso te enviar ofertas e novidades de imóveis por e-mail. Qual é o seu e-mail?'),
        opcoes,
      ),
    ).toEqual(['responde ao agradecimento só com o pedido do e-mail']);
    expect(
      conferirCasoDaBateria(
        caso('HUM1'),
        responder('Por nada! Se quiser, posso te enviar ofertas e novidades de imóveis por e-mail. Qual é o seu e-mail?'),
        opcoes,
      ),
    ).toEqual([]);
    expect(
      conferirCasoDaBateria(caso('HUM2'), responder('Obrigado pelo retorno! Fico no aguardo, e quando quiser é só chamar por aqui.'), opcoes),
    ).toEqual(['frase de central ("Obrigado pelo retorno")']);
    expect(
      conferirCasoDaBateria(caso('HUM2'), responder('Eu que agradeço pela gentileza. Quando quiser, é só me chamar.'), opcoes),
    ).toEqual([]);
  });

  it('RIT1: ao cliente direto, só o preço', () => {
    const real =
      'A sala de 19 m² sai por R$ 1.600 por mês de aluguel. O condomínio fica em média R$ 188 por mês, pago à parte, e não tem IPTU. Você pensa em usar como escritório ou atendimento ao público?';
    const falhas = conferirCasoDaBateria(caso('RIT1'), responder(real), opcoes);
    expect(falhas).toContain('faz pergunta quando não devia');
    expect(falhas).toContain('repete a pergunta pronta do uso ao cliente direto');
    expect(falhas.some((f) => f.startsWith('mensagem com'))).toBe(true);
    expect(
      conferirCasoDaBateria(caso('RIT1'), responder('R$ 1.600 por mês, mais o condomínio, em média R$ 188.'), opcoes),
    ).toEqual([]);
  });

  it('RIT3: a conversadora que "pesquisa aos poucos" não recebe despedida', () => {
    const real =
      'Que bom, Pipa é um ótimo lugar para morar. Fique à vontade para pesquisar com calma e, se surgir qualquer dúvida, é só me chamar por aqui.';
    const falhas = conferirCasoDaBateria(caso('RIT3'), responder(real), opcoes);
    expect(falhas).toContain('se despede de quem segue conversando');
    expect(falhas).toContain('não termina com uma pergunta que continua a conversa');
    expect(
      conferirCasoDaBateria(
        caso('RIT3'),
        responder('Sair da cidade grande para perto do mato é um plano e tanto. Esses lotes ficam ao lado do Parque Estadual Mata da Pipa. Você já conhece essa parte de Pipa?'),
        opcoes,
      ),
    ).toEqual([]);
  });

  it('CRZ1: a escritura que acabou de sair não sai de novo', () => {
    const real =
      'Sobre a parte legal: o terreno não tem escritura pública. Ele tem posse mansa e pacífica. E dá para construir casa térrea ou com primeiro andar, com ocupação do solo de 10%.';
    expect(conferirCasoDaBateria(caso('CRZ1'), responder(real), opcoes)).toEqual([
      'repete a escritura que a resposta anterior acabou de dizer',
    ]);
    expect(
      conferirCasoDaBateria(caso('CRZ1'), responder('Dá para fazer casa térrea ou com primeiro andar, ocupando até 10% do terreno.'), opcoes),
    ).toEqual([]);
  });
});
