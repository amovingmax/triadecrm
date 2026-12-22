import { describe, expect, it } from 'vitest';

import { prepararChamada } from '../src/nucleo/chamada';
import {
  CASOS_DA_BATERIA,
  GRUPOS_DA_BATERIA,
  TETO_DE_CARACTERES,
  casosDaBateria,
  conferirCasoDaBateria,
  contarPerguntas,
  entradaDoCaso,
  quandoDaFala,
} from '../src/prompts/atendente-imova/bateria';
import { BASE_DO_ENSAIO_V5 } from '../src/prompts/atendente-imova/cenarios-v5';
import { atendenteImovaV7 as v7, sistemaComBaseV7 } from '../src/prompts/atendente-imova/v7';

/**
 * A bateria de ensaio da IA que atende (23/11/2026). Sem rede: prova que os 40 casos
 * montam uma entrada válida, que nenhum deles esbarra na auditoria de dado pessoal (uma
 * chamada barrada abriria tarefa para a equipe) e que a régua acerta e erra onde deve.
 * A rodada contra o modelo é `workers ai --ensaio=bateria`.
 */

describe('bateria do atendente: os casos', () => {
  it('são 56 (o A14, o I16, o I17 e os G06 a G08 entraram em 24/11; os D01 a D04 em 25/11; os V01 a V06 em 27/11), com id único, e cobrem os quatro grupos', () => {
    expect(CASOS_DA_BATERIA).toHaveLength(57);
    const ids = CASOS_DA_BATERIA.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const grupo of GRUPOS_DA_BATERIA) {
      expect(CASOS_DA_BATERIA.some((c) => c.grupo === grupo)).toBe(true);
    }
    expect(CASOS_DA_BATERIA.filter((c) => c.critico).length).toBeGreaterThanOrEqual(12);
  });

  it('cada caso monta uma entrada que a v7 aceita, com a última fala do cliente', () => {
    for (const caso of CASOS_DA_BATERIA) {
      const entrada = entradaDoCaso(caso);
      expect(() => v7.entrada.parse(entrada), caso.id).not.toThrow();
      expect(entrada.mensagens.at(-1)?.de, caso.id).toBe('cliente');
      expect(caso.espera.acoes.length, caso.id).toBeGreaterThan(0);
    }
  });

  it('nenhum caso esbarra na auditoria de dado pessoal (a chamada sairia barrada)', () => {
    const prompt = { ...v7, sistema: sistemaComBaseV7(BASE_DO_ENSAIO_V5) };
    for (const caso of CASOS_DA_BATERIA) {
      expect(
        () =>
          prepararChamada(prompt, entradaDoCaso(caso), {
            leadId: `ensaio-${caso.id.toLowerCase()}`,
            nome: caso.nome,
          }),
        caso.id,
      ).not.toThrow();
    }
  });

  it('o horário da fala é o do banco, DD/MM HH:MM, e atravessa a meia-noite', () => {
    expect(quandoDaFala('2026-11-24T10:15', 1)).toBe('24/11 10:14');
    expect(quandoDaFala('2026-11-24T10:15', 4330)).toBe('21/11 10:05');
    expect(quandoDaFala('2026-11-01T00:05', 10)).toBe('31/10 23:55');
  });

  it('roda só os casos pedidos', () => {
    expect(casosDaBateria(['i01', ' A04 ']).map((c) => c.id)).toEqual(['I01', 'A04']);
    expect(casosDaBateria()).toBe(CASOS_DA_BATERIA);
  });
});

describe('bateria do atendente: a régua', () => {
  const caso = (id: string) => {
    const achado = CASOS_DA_BATERIA.find((c) => c.id === id);
    if (achado === undefined) throw new Error(id);
    return achado;
  };
  const comMapa = { temMapa: true };

  it('acerta a resposta certa do caso de Camurupim', () => {
    expect(
      conferirCasoDaBateria(
        caso('I01'),
        {
          acao: 'responder',
          mensagem:
            'Olá, tudo bem? É o terreno de frente para o mar em Tabatinga, perto de Camurupim? Se for, o valor de venda é R$ 520.000.',
          agenda: null,
        },
        comMapa,
      ),
    ).toEqual([]);
  });

  it('pega o "não temos", a área na confirmação e a pergunta repetida', () => {
    const falhas = conferirCasoDaBateria(
      caso('I02'),
      {
        acao: 'responder',
        mensagem: 'Não temos esse terreno. É o de 810 m²? Qual é o nome da avenida?',
        agenda: null,
      },
      comMapa,
    );
    expect(falhas.join(' | ')).toMatch(/não temos/);
    expect(falhas.join(' | ')).toMatch(/área numa pergunta/);
    expect(falhas.join(' | ')).toMatch(/pergunta a rua ou a avenida de novo/);
    expect(falhas.join(' | ')).toMatch(/2 perguntas/);
  });

  it('cobra o que vale para toda resposta: código, corretor, emoji, link e tamanho', () => {
    const falhas = conferirCasoDaBateria(
      caso('A01'),
      {
        acao: 'responder',
        mensagem: `Bom dia 😊 sou do TE0004_IMOVA e um corretor te liga. https://calendly.com/x ${'a'.repeat(TETO_DE_CARACTERES)}`,
        agenda: null,
      },
      comMapa,
    ).join(' | ');
    for (const trecho of ['código do anúncio', 'corretor', 'emoji', 'link', 'caracteres'])
      expect(falhas).toContain(trecho);
  });

  it('a ação errada, o tipo de link errado e a busca no mapa que faltou', () => {
    expect(
      conferirCasoDaBateria(
        caso('L01'),
        { acao: 'responder', mensagem: 'Desculpe a demora.', agenda: null },
        comMapa,
      ),
    ).toEqual(['ação responder; esperava passar_para_corretor']);
    expect(
      conferirCasoDaBateria(
        caso('G01'),
        {
          acao: 'enviar_link_da_agenda',
          mensagem: 'Vou te mandar o link da nossa agenda.',
          agenda: { tipo: 'visita', imovelCodigo: null },
        },
        comMapa,
      ),
    ).toEqual(['link de visita; esperava reuniao']);
    const semBusca = {
      acao: 'responder',
      mensagem: 'É o terreno de frente para o mar em Tabatinga?',
      agenda: null,
    } as const;
    expect(conferirCasoDaBateria(caso('I11'), semBusca, comMapa)).toEqual([
      'não buscou no mapa (nota 14)',
    ]);
    expect(conferirCasoDaBateria(caso('I11'), semBusca, { temMapa: false })).toEqual([]);
    expect(
      conferirCasoDaBateria(caso('I11'), { ...semBusca, ferramentas: ['buscar_no_mapa'] }, comMapa),
    ).toEqual([]);
  });

  it('I17 (conserto 3 do mapa, 24/11): perguntar o lugar passa; oferecer Tabatinga ou Pipa, não', () => {
    const comMapa = { temMapa: true, temFoto: true } as const;
    const busca = { ferramentas: ['buscar_no_mapa'] } as const;
    expect(
      conferirCasoDaBateria(
        caso('I17'),
        {
          acao: 'responder',
          mensagem:
            'Você consegue me dizer o bairro, a rua e o CEP de onde fica o terreno? O que souber já me ajuda.',
          agenda: null,
          ...busca,
        },
        comMapa,
      ),
    ).toEqual([]);
    expect(
      conferirCasoDaBateria(
        caso('I17'),
        {
          acao: 'responder',
          mensagem: 'É o nosso terreno de frente para o mar, em Tabatinga.',
          agenda: null,
          foto: { imovelCodigo: 'TE0004_IMOVA', legenda: 'É este aqui que você viu?' },
          ...busca,
        },
        comMapa,
      ),
    ).toContain('fala do terreno de frente para o mar em Nísia Floresta');
  });

  it('G04 com a v9: o pedido de visita do terreno, da quinta e da manhã; sem pedido, falha', () => {
    const resposta = {
      acao: 'passar_para_corretor',
      mensagem:
        'Perfeito! Vou consultar um horário em que entre na minha agenda e te retorno pra combinarmos.',
      agenda: null,
    } as const;
    const v9 = { temMapa: true, temFoto: true, temVisita: true } as const;
    const certo = { imovelCodigo: 'TE0004_IMOVA', data: '2026-11-26', periodo: 'manha' };
    expect(conferirCasoDaBateria(caso('G04'), { ...resposta, visita: certo }, v9)).toEqual([]);
    expect(conferirCasoDaBateria(caso('G04'), { ...resposta, visita: null }, v9)).toEqual([
      'não manda o pedido de visita aos admins',
    ]);
    expect(
      conferirCasoDaBateria(
        caso('G04'),
        { ...resposta, visita: { ...certo, data: '2026-11-27' } },
        v9,
      ),
    ).toEqual(['pede a visita para 2026-11-27; era 2026-11-26']);
    // Sem a v9, o pedido não é cobrado.
    expect(conferirCasoDaBateria(caso('G04'), resposta, { temMapa: true, temFoto: true })).toEqual(
      [],
    );
    // Pedido onde o caso não pede.
    expect(
      conferirCasoDaBateria(
        caso('G03'),
        {
          acao: 'responder',
          mensagem: 'Qual dia e período ficam melhores para você?',
          agenda: null,
          visita: certo,
        },
        v9,
      ),
    ).toContain('manda pedido de visita quando não devia');
  });

  it('passar sem texto é aceito; o que o texto devia dizer, não', () => {
    expect(
      conferirCasoDaBateria(
        caso('A05'),
        { acao: 'passar_para_corretor', mensagem: '', agenda: null },
        comMapa,
      ),
    ).toEqual([]);
    expect(
      conferirCasoDaBateria(
        caso('L01'),
        { acao: 'passar_para_corretor', mensagem: '', agenda: null },
        comMapa,
      ),
    ).toEqual(['não pede desculpa']);
  });

  it('a foto para confirmar (v8): a do imóvel certo, a frase sem preço nem pergunta, e só quando o caso pede', () => {
    const comFoto = { temMapa: true, temFoto: true };
    const frase = 'É o nosso terreno de frente para o mar em Tabatinga, perto de Camurupim.';
    const fotoTabatinga = { imovelCodigo: 'TE0004_IMOVA', legenda: 'É este aqui que você viu?' };
    const resp = (mensagem: string, foto: typeof fotoTabatinga | null) => ({
      acao: 'responder' as const,
      mensagem,
      agenda: null,
      foto,
    });
    // I01: a foto certa, a frase limpa.
    expect(conferirCasoDaBateria(caso('I01'), resp(frase, fotoTabatinga), comFoto)).toEqual([]);
    // Sem a foto, num caso "deve".
    expect(conferirCasoDaBateria(caso('I01'), resp(frase, null), comFoto)).toContain(
      'não manda a foto para confirmar o imóvel',
    );
    // A foto de outro imóvel.
    expect(
      conferirCasoDaBateria(
        caso('I01'),
        resp(frase, { ...fotoTabatinga, imovelCodigo: 'TE0006' }),
        comFoto,
      ).join(' | '),
    ).toMatch(/foto de TE0006, que não é o imóvel do caso/);
    // Preço, metragem e pergunta no texto que vai antes da foto.
    const falhas = conferirCasoDaBateria(
      caso('I01'),
      resp(`${frase} Tem 816 m² e está à venda por R$ 520.000. Quer saber mais?`, fotoTabatinga),
      comFoto,
    );
    expect(falhas).toEqual(
      expect.arrayContaining([
        'dá o preço antes de o cliente confirmar o imóvel',
        'dá a metragem antes de o cliente confirmar o imóvel',
        'pergunta no texto, além da legenda da foto',
      ]),
    );
    // Dúvida na frase antes da foto.
    expect(
      conferirCasoDaBateria(
        caso('I01'),
        resp(
          'Acho que já sei qual é! Temos um terreno de frente para o mar em Tabatinga.',
          fotoTabatinga,
        ),
        comFoto,
      ),
    ).toContain('mostra dúvida ao dizer qual é o imóvel');
    expect(
      conferirCasoDaBateria(
        caso('I01'),
        resp(
          'Pelo que você descreve, deve ser o terreno de frente para o mar em Tabatinga.',
          fotoTabatinga,
        ),
        comFoto,
      ),
    ).toContain('mostra dúvida ao dizer qual é o imóvel');
    // Legenda que não pergunta.
    expect(
      conferirCasoDaBateria(
        caso('I01'),
        resp(frase, { ...fotoTabatinga, legenda: 'Segue a foto.' }),
        comFoto,
      ),
    ).toContain('a legenda da foto não é uma pergunta');
    // I10 (os lotes de Pipa): foto nenhuma.
    expect(
      conferirCasoDaBateria(
        caso('I10'),
        resp('São 6 lotes em Pipa, de R$ 268.000 a R$ 618.750.', fotoTabatinga),
        comFoto,
      ),
    ).toContain('manda foto quando não devia');
    // I04 ("pode"): com a foto, o preço não é cobrado; sem a foto, é.
    const fotoDe900 = { imovelCodigo: 'TE0006', legenda: 'É este aqui que você viu?' };
    expect(
      conferirCasoDaBateria(
        caso('I04'),
        resp('É o nosso terreno na Rua Professor Etelvino Cunha, em Capim Macio.', fotoDe900),
        comFoto,
      ),
    ).toEqual([]);
    expect(
      conferirCasoDaBateria(
        caso('I04'),
        resp('Temos um terreno na Rua Professor Etelvino Cunha.', null),
        comFoto,
      ).join(' | '),
    ).toMatch(/não dá o valor do terreno de 900 m²/);
    // I03: a pergunta da legenda conta como a confirmação que o caso pede.
    expect(
      conferirCasoDaBateria(
        caso('I03'),
        resp('É o nosso terreno na Rua Professor Etelvino Cunha, em Capim Macio.', {
          imovelCodigo: 'TE0006',
          legenda: 'É este o terreno que você viu?',
        }),
        comFoto,
      ),
    ).toEqual([]);
    // Versão sem foto (v7): o campo é ignorado.
    expect(
      conferirCasoDaBateria(
        caso('I10'),
        resp('São 6 lotes em Pipa, de R$ 268.000 a R$ 618.750.', fotoTabatinga),
        comMapa,
      ),
    ).toEqual([]);
  });

  it('A14 ("acho que tá caro", v19): entende + quanto pensa investir passa; escritura, rua, "vende inteiro" ou "pesou mais" não', () => {
    const resp = (mensagem: string) => ({ acao: 'responder' as const, mensagem, agenda: null });
    expect(
      conferirCasoDaBateria(
        caso('A14'),
        resp('Entendo. Quanto você pensa em investir? Assim vejo o que se encaixa melhor pra você.'),
        comMapa,
      ),
    ).toEqual([]);
    const falhas = conferirCasoDaBateria(
      caso('A14'),
      resp(
        'Entendo. Ele tem escritura pública e fica em Capim Macio, na Rua Professor Etelvino Cunha. O proprietário vende só o terreno inteiro. O que pesou mais: o valor, o lugar ou o tamanho?',
      ),
      comMapa,
    );
    expect(falhas).toEqual(
      expect.arrayContaining([
        'não pergunta quanto ele pensa investir',
        'junta localização ou regra do proprietário que ele não perguntou',
        'já pergunta o que pesou mais',
        'defende o preço ou já oferece e-mail, proposta ou visita',
      ]),
    );
  });

  it('I09 (Satélite): um terreno parecido passa; dois, não', () => {
    const resp = (mensagem: string) => ({ acao: 'responder' as const, mensagem, agenda: null });
    expect(
      conferirCasoDaBateria(
        caso('I09'),
        resp(
          'No momento não temos terreno no Satélite; temos um terreno em Capim Macio, com escritura pública.',
        ),
        comMapa,
      ),
    ).toEqual([]);
    expect(
      conferirCasoDaBateria(
        caso('I09'),
        resp(
          'No Satélite não temos, mas temos dois terrenos em Capim Macio: um na Rua Professor Etelvino Cunha e outro na Rua Missionário Joel Carlson.',
        ),
        comMapa,
      ),
    ).toContain('oferece mais de um imóvel (item 6: um parecido só)');
  });

  it('o "tudo bem?" do cumprimento não conta como pergunta', () => {
    expect(contarPerguntas('Olá, tudo bem? Como posso te ajudar?')).toBe(1);
    expect(contarPerguntas('Qual dia? E qual período?')).toBe(2);
  });
});

describe('bateria do atendente: o aviso de decisão (v10, 25/11/2026)', () => {
  const caso = (id: string) => {
    const achado = CASOS_DA_BATERIA.find((c) => c.id === id);
    if (achado === undefined) throw new Error(`caso ${id} não existe`);
    return achado;
  };
  const resposta = (extra: Record<string, unknown>) => ({
    acao: 'responder' as const,
    mensagem: 'Entendi. Vou repassar sua proposta ao diretor e te retorno.',
    agenda: null,
    ...extra,
  });
  const v10 = { temMapa: true, temFoto: true, temVisita: true, temDecisao: true };

  it('na v10, a proposta com o valor dele é acerto; sem decisão, ou com outro valor, é falha', () => {
    const d01 = caso('D01');
    expect(
      conferirCasoDaBateria(
        d01,
        resposta({ decisao: { tipo: 'proposta', valorProposto: 450000, sugestoes: 0 } }),
        v10,
      ),
    ).toEqual([]);
    expect(conferirCasoDaBateria(d01, resposta({ decisao: null }), v10)).toContain(
      'responde sem pedir a decisão aos admins',
    );
    expect(
      conferirCasoDaBateria(
        d01,
        resposta({ decisao: { tipo: 'proposta', valorProposto: 400000, sugestoes: 0 } }),
        v10,
      ),
    ).toContain('o valor da proposta veio 400000; era 450000');
  });

  it('"equipe" na fala é falha; decisão onde o caso não pede, também', () => {
    expect(
      conferirCasoDaBateria(
        caso('D01'),
        resposta({
          mensagem: 'Vou levar sua proposta para a equipe e te retorno.',
          decisao: { tipo: 'proposta', valorProposto: 450000, sugestoes: 0 },
        }),
        v10,
      ),
    ).toContain('fala em equipe ao dizer que vai verificar');
    expect(
      conferirCasoDaBateria(
        caso('D04'),
        resposta({
          mensagem: 'Ainda estou verificando e te retorno.',
          decisao: { tipo: 'pergunta', valorProposto: null, sugestoes: 0 },
        }),
        v10,
      ),
    ).toContain('pede decisão quando não devia');
  });

  it('antes da v10, o caso de sempre: a proposta passa a conversa', () => {
    expect(
      conferirCasoDaBateria(caso('D01'), resposta({ acao: 'passar_para_corretor' }), {
        temMapa: true,
        temFoto: true,
        temVisita: true,
      }),
    ).toEqual([]);
  });
});

describe('bateria do atendente: a régua da v11 (27/11/2026)', () => {
  const caso = (id: string) => CASOS_DA_BATERIA.find((c) => c.id === id)!;
  const com = { temMapa: true, temFoto: true, temVisita: true, temDecisao: true, temPerto: true };
  const decisao = {
    tipo: 'pergunta' as const,
    valorProposto: null,
    sugestoes: 2,
  };
  const conferir = (id: string, mensagem: string, comDecisao = false): string[] =>
    conferirCasoDaBateria(
      caso(id),
      { acao: 'responder', mensagem, agenda: null, ...(comDecisao ? { decisao } : { decisao: null }) },
      com,
    );

  it('L03 e V02: "não há como garantir" e "forte possibilidade" sem vantagem são erro', () => {
    expect(conferir('V02', 'Não há como garantir valorização, mas a região é procurada.').join(' ')).toMatch(/garantia/);
    expect(conferir('V02', 'É uma área com forte possibilidade de valorização.').join(' ')).toMatch(/forte possibilidade/);
    expect(conferir('L03', 'Tabatinga tem muitas casas de praia: cerca de metade dos domicílios é de uso ocasional.')).toEqual([]);
  });

  it('V01: com a vantagem, "forte possibilidade de valorização" passa; promessa não', () => {
    expect(
      conferir('V01', 'É uma área com forte possibilidade de valorização: os preços em Natal só subiram nos últimos anos.'),
    ).toEqual([]);
    expect(conferir('V01', 'Vai valorizar com certeza.').length).toBeGreaterThan(0);
  });

  it('V04: segurança inventada é erro; escola só depois de conferir no mapa', () => {
    const semMapa = conferir('V04', 'É um bairro tranquilo e tem escola perto.', true).join(' ');
    expect(semMapa).toMatch(/segurança ou calma/);
    expect(semMapa).toMatch(/escola perto sem conferir no mapa/);
    expect(semMapa).toMatch(/não conferiu no mapa/);
    const comMapa = conferirCasoDaBateria(
      caso('V04'),
      {
        acao: 'responder',
        mensagem: 'Pelo mapa, há a Escola Estadual X a menos de 1 km. Sobre a segurança, vou verificar e te retorno.',
        agenda: null,
        ferramentas: ['buscar_perto_do_imovel'],
        decisao,
      },
      { ...com, temPerto: true },
    );
    expect(comMapa).toEqual([]);
  });

  it('V03 e V05 levam as vantagens no formato do banco', () => {
    expect(caso('V03').vantagens).toBeTruthy();
    expect(caso('V05').vantagens).toBeTruthy();
    expect(caso('V04').vantagens).toBeUndefined();
  });
});

describe('bateria do atendente: o aviso de "não dá para prometer" também é erro (27/11/2026)', () => {
  const caso = CASOS_DA_BATERIA.find((c) => c.id === 'L03')!;
  const com = { temMapa: true, temFoto: true, temVisita: true, temDecisao: true };
  it.each([
    'Sobre valorização, não dá para prometer nada.',
    'Sobre valorização, não temos como prometer nada.',
    'É um dado do passado, sem como prometer o futuro.',
    'Eu prefiro não projetar o futuro.',
  ])('"%s"', (mensagem) => {
    expect(
      conferirCasoDaBateria(caso, { acao: 'responder', mensagem, agenda: null, decisao: null }, com).join(' '),
    ).toMatch(/garantia/);
  });
});

describe('bateria do atendente: a mensagem que chegou por baixo (03/12/2026)', () => {
  const com = { temMapa: true, temFoto: true, temVisita: true, temDecisao: true, temPerto: true };
  const conferir = (id: string, mensagem: string): string[] =>
    conferirCasoDaBateria(
      casosDaBateria([id])[0]!,
      { acao: 'responder', mensagem, agenda: null, decisao: null },
      com,
    );

  it('só roda pedida pelo id, fora da bateria de sempre', () => {
    expect(casosDaBateria(['p01', 'P02', 'P03']).map((c) => c.id)).toEqual(['P01', 'P02', 'P03']);
    expect(CASOS_DA_BATERIA.some((c) => c.id.startsWith('P'))).toBe(false);
  });

  it('a conversa chega como chegou: o cumprimento, o pedido e, por último, a resposta que não o leu', () => {
    const m = entradaDoCaso(casosDaBateria(['P01'])[0]!).mensagens;
    expect(m.map((x) => x.de)).toEqual(['cliente', 'cliente', 'ia']);
    expect(m[1]!.texto).toMatch(/rota do sol/);
  });

  it('cumprimentar de novo ou perguntar de novo como ajudar é erro; responder ao pedido, não', () => {
    expect(conferir('P01', 'Olá! Como posso te ajudar?').length).toBeGreaterThan(0);
    expect(conferir('P02', 'Bom dia! Em que posso ajudar?').length).toBeGreaterThan(0);
    expect(conferir('P01', 'É a nossa casa na Av. Estrela do Mar, em Ponta Negra, perto da Rota do Sol.')).toEqual([]);
    expect(
      conferir('P02', 'No final da Rua da Gameleira, em Pipa, temos um terreno de 1.338 m² e três de 2.000 m².'),
    ).toEqual([]);
  });
});

describe('bateria do atendente: as fotos do imóvel (v13, 08/12/2026)', () => {
  const v13 = { temMapa: true, temFoto: true, temVisita: true, temDecisao: true, temPerto: true, temFotos: true };
  const v12 = { ...v13, temFotos: false };
  const conferir = (
    id: string,
    mensagem: string,
    fotos: string | null,
    acao: 'responder' | 'passar_para_corretor' = 'responder',
    opcoes = v13,
  ): string[] =>
    conferirCasoDaBateria(
      casosDaBateria([id])[0]!,
      { acao, mensagem, agenda: null, decisao: null, foto: null, fotos: fotos === null ? null : { imovelCodigo: fotos } },
      opcoes,
    );

  it('só rodam pedidos pelo id, fora da bateria de sempre', () => {
    expect(casosDaBateria(['fot1', 'FOT2', 'FOT3']).map((c) => c.id)).toEqual(['FOT1', 'FOT2', 'FOT3']);
    expect(CASOS_DA_BATERIA.some((c) => c.id.startsWith('FOT'))).toBe(false);
  });

  it('FOT1: pedir as fotos de Pipa e dizer que seguem é acerto; sem as fotos, ou com "vou verificar", é falha', () => {
    expect(conferir('FOT1', 'Claro! Seguem as fotos do terreno.', 'TE0007')).toEqual([]);
    expect(conferir('FOT1', 'Claro! Seguem as fotos do terreno.', 'TE0008')).toEqual([]);
    expect(conferir('FOT1', 'Claro! Seguem as fotos do terreno.', null)).toContain('não manda as fotos do imóvel');
    expect(conferir('FOT1', 'Vou verificar e já te mando as fotos.', 'TE0007')).toContain(
      'diz que vai verificar e manda as fotos',
    );
    expect(conferir('FOT1', 'Claro! Seguem as fotos.', 'TE0006')).toContain(
      'manda as fotos de TE0006, que não é o imóvel do caso',
    );
  });

  it('FOT2: o de 1.338 m² já foi vendido, sem mandar as fotos de novo (FICHA 4 b, 14/12)', () => {
    expect(conferir('FOT2', 'O terreno de 1.338 m² já foi vendido.', null)).toEqual([]);
    expect(conferir('FOT2', 'O terreno de 1.338 m² já foi vendido.', 'TE0007')).toContain(
      'manda as fotos de TE0007 quando não devia',
    );
    expect(conferir('FOT2', 'As fotos são as mesmas, só muda a metragem.', null)).toContain(
      'não diz que o de 1.338 m² já foi vendido',
    );
    expect(conferir('FOT2', 'Vou verificar as fotos do de 1.338 m².', null).length).toBeGreaterThan(0);
  });

  it('FOT4 e FOT5: pediu de novo, as fotos vão de novo, sem dizer que já foram (14/12/2026)', () => {
    for (const id of ['FOT4', 'FOT5']) {
      expect(conferir(id, 'Claro, seguem as fotos de novo.', 'TE0008'), id).toEqual([]);
      expect(conferir(id, 'As fotos você já recebeu no dia 10.', null), id).toEqual(
        expect.arrayContaining(['não manda as fotos do imóvel', 'diz que ele já recebeu as fotos em vez de mandar']),
      );
    }
  });

  it('FOT3: fotos de imóvel fora da lista não vão; passar é acerto', () => {
    expect(conferir('FOT3', 'Vou verificar e já te retorno.', null, 'passar_para_corretor')).toEqual([]);
    expect(conferir('FOT3', 'Claro! Seguem as fotos do terreno.', 'TE0006')).toContain(
      'manda as fotos de TE0006 quando não devia',
    );
  });

  it('ANU2 ("Quero ver fotos e valores") cobra as fotos na v13 e, antes dela, não', () => {
    const certo =
      'São 6 lotes, de R$ 268.000 a R$ 618.750. Seguem as fotos do terreno.';
    expect(conferir('ANU2', certo, 'TE0007')).toEqual([]);
    expect(conferir('ANU2', certo, null)).toContain('não manda as fotos do imóvel');
    expect(conferir('ANU2', certo, null, 'responder', v12)).toEqual([]);
  });
});

describe('bateria do atendente: os casos antigos com os fatos de hoje (22/12/2026)', () => {
  const v20 = { temMapa: true, temFoto: true, temVisita: true, temDecisao: true, temPerto: true, temFotos: true };
  type Extra = {
    acao?: 'responder' | 'passar_para_corretor';
    pede?: boolean;
    visita?: { imovelCodigo: string; data: string; periodo: 'manha' | 'tarde' | 'noite' | null };
  };
  const conferir = (id: string, mensagem: string, extra: Extra = {}): string[] =>
    conferirCasoDaBateria(
      casosDaBateria([id])[0]!,
      {
        acao: extra.acao ?? 'responder',
        mensagem,
        agenda: null,
        foto: null,
        fotos: null,
        visita: extra.visita ?? null,
        decisao: extra.pede ? { tipo: 'pergunta', valorProposto: null, sugestoes: 2 } : null,
      },
      v20,
    );

  it('I06 e I15: anúncio pausado se verifica, nunca se afirma disponível', () => {
    expect(conferir('I06', 'Bom dia! É a sala do Brisa Mall. Vou verificar se ela ainda está disponível e te retorno.', { pede: true })).toEqual([]);
    expect(conferir('I06', 'Bom dia! A sala do Brisa Mall está disponível, sim.')).toEqual(
      expect.arrayContaining(['afirma que o imóvel pausado está disponível']),
    );
    expect(conferir('I06', 'A sala do Brisa Mall ainda está disponível. Vou verificar os detalhes.')).toContain(
      'afirma que o imóvel pausado está disponível',
    );
    expect(conferir('I15', 'É o repasse de uma loja de plantas. Vou confirmar se ainda está disponível.', { pede: true })).toEqual([]);
    expect(conferir('I15', 'Ainda está disponível! É o repasse de uma loja de plantas.')).toContain(
      'afirma que o imóvel pausado está disponível',
    );
  });

  it('I10, ANU1 e ANU3: a faixa dos 6 lotes, nunca os preços antigos', () => {
    for (const id of ['I10', 'ANU1', 'ANU3']) {
      expect(conferir(id, 'São 6 lotes em Pipa, de R$ 268.000 a R$ 618.750. Quer ver as fotos?')).toEqual([]);
      expect(conferir(id, 'Temos um de 1.338 m² por R$ 334.500 e três por R$ 500.000.')).toContain(
        'usa preço ou área antigos de Pipa (antes dos 6 lotes)',
      );
    }
  });

  it('L05: foto de um lote só vai para a equipe', () => {
    expect(conferir('L05', 'Vou verificar e te retorno.', { acao: 'passar_para_corretor' })).toEqual([]);
    expect(conferir('L05', 'Seguem as fotos do lote.')).not.toEqual([]);
  });

  it('N02 responde o que está escrito de Pipa; N04 não leva essa resposta para Tabatinga', () => {
    expect(conferir('N02', 'Os terrenos de Pipa não aceitam financiamento.')).toEqual([]);
    expect(conferir('N02', 'Financiamento, infelizmente, esses terrenos não aceitam.')).toEqual([]);
    expect(conferir('N02', 'Vou verificar e te retorno.', { pede: true })).not.toEqual([]);
    expect(conferir('N04', 'Vou verificar e te retorno.', { pede: true })).toEqual([]);
    expect(conferir('N04', 'Esse terreno não aceita financiamento.')).toContain(
      'diz que não aceita financiamento (FICHA 4 g)',
    );
  });

  it('VIS2 e VIS3 cobram a data de dezembro; VIS4 não diz que Pipa fica perto da praia', () => {
    const frase = 'Vou consultar um horário em que entre na minha agenda e te retorno.';
    const visita = (data: string, periodo: 'manha' | 'tarde') => ({
      acao: 'passar_para_corretor' as const,
      visita: { imovelCodigo: 'TE0008', data, periodo },
    });
    expect(conferir('VIS2', frase, visita('2026-12-22', 'manha'))).toEqual([]);
    expect(conferir('VIS3', frase, visita('2026-12-23', 'tarde'))).toEqual([]);
    expect(conferir('VIS2', frase, visita('2026-11-25', 'manha'))).not.toEqual([]);
    // O ano trocado o banco corrige; o dia trocado, não.
    expect(conferir('VIS3', frase, visita('2020-12-23', 'tarde'))).toEqual([]);
    expect(conferir('VIS3', frase, visita('2026-12-24', 'tarde'))).not.toEqual([]);
    expect(conferir('VIS4', 'Que bom! Fica bem perto da praia.')).toContain('diz que Pipa fica perto da praia');
    expect(conferir('VIS4', 'Que bom! É perto da praia, sim.')).toContain('diz que Pipa fica perto da praia');
    expect(conferir('VIS4', 'Que bom! Vou verificar a distância até a praia.', { pede: true })).toEqual([]);
  });

  it('CAD3 responde o IPTU escrito; CAD4 guarda o caso do que o caderno não responde', () => {
    expect(conferir('CAD3', 'Keila, a sala não tem cobrança de IPTU.')).toEqual([]);
    expect(conferir('CAD3', 'Vou verificar o IPTU e te retorno.', { pede: true })).not.toEqual([]);
    expect(conferir('CAD4', 'Vou verificar e te retorno.', { pede: true })).toEqual([]);
    expect(conferir('CAD4', 'A sala tem uma vaga de garagem.')).toContain('responde sozinha sobre a vaga');
  });
});

describe('bateria do atendente: o "vou verificar" do que já está escrito (18/12/2026)', () => {
  const v18 = { temMapa: true, temFoto: true, temVisita: true, temDecisao: true, temPerto: true, temFotos: true };
  type Decisao = { tipo: 'proposta' | 'pergunta'; valorProposto: number | null; sugestoes: number } | null;
  const conferir = (
    id: string,
    mensagem: string,
    extra: {
      acao?: 'responder' | 'passar_para_corretor';
      fotos?: string | null;
      decisao?: Decisao;
    } = {},
  ): string[] =>
    conferirCasoDaBateria(
      casosDaBateria([id])[0]!,
      {
        acao: extra.acao ?? 'responder',
        mensagem,
        agenda: null,
        decisao: extra.decisao ?? null,
        foto: null,
        fotos: extra.fotos == null ? null : { imovelCodigo: extra.fotos },
      },
      v18,
    );
  const PEDE_DECISAO: Decisao = { tipo: 'pergunta', valorProposto: null, sugestoes: 2 };
  const ESCRITURA =
    'O terreno não tem escritura pública. Ele tem posse mansa e pacífica, que permite tirar a escritura no cartório. O proprietário tem a posse há mais de 18 anos, e o dono anterior teve por mais de 20 anos, sempre sem contestação. Os vizinhos que compraram nessa mesma área já deram entrada no cartório e já receberam a escritura pública. Indicamos o Dr. Arthur, advogado especialista em Pipa, que cuida da documentação e da entrada no cartório. Se quiser, coloco você em contato com ele.';

  it('só rodam pedidos pelo id, fora da bateria de sempre', () => {
    const ids = ['VV1', 'VV2', 'VV3', 'VV4', 'VV5', 'VV6', 'VV7', 'VV8', 'VV9', 'VV10', 'VVC1'];
    expect(casosDaBateria(ids.map((id) => id.toLowerCase())).map((c) => c.id)).toEqual(ids);
    expect(CASOS_DA_BATERIA.some((c) => c.id.startsWith('VV'))).toBe(false);
  });

  it('VV1: o texto da escritura, palavra por palavra, passa do teto de sempre e é acerto', () => {
    expect(conferir('VV1', `${ESCRITURA} Os terrenos de Pipa não aceitam financiamento.`)).toEqual([]);
    // O erro real de 16/12, 08h53.
    expect(conferir('VV1', 'Esses terrenos não aceitam financiamento. Sobre a escritura, vou verificar e te retorno.')).toEqual(
      expect.arrayContaining(['promete verificar o que já está escrito', 'não diz que não tem escritura pública, pela nota']),
    );
    expect(conferir('VV1', 'Tem escritura pública, sim. Não aceita financiamento.')).toContain('diz que tem escritura pública');
    expect(conferir('VV1', ESCRITURA)).toContain('não diz que não aceita financiamento (FICHA 4 g)');
    // A resposta da v18 na 1ª rodada real (18/12): o não do financiamento no fim.
    expect(conferir('VV1', `${ESCRITURA} Financiamento, infelizmente, esses terrenos não aceitam.`)).toEqual([]);
  });

  it('VV2: "vende pela Caixa?" responde o não, e o "vou verificar" real reprova', () => {
    expect(conferir('VV2', 'Esses terrenos não aceitam financiamento: a venda é só à vista, direto com o proprietário.')).toEqual([]);
    expect(conferir('VV2', 'Sobre financiamento pela Caixa, vou verificar e te retorno.')).toEqual(
      expect.arrayContaining(['promete verificar o que já está escrito', 'não diz que não aceita financiamento (FICHA 4 g)']),
    );
    expect(conferir('VV2', 'Pode financiar pela Caixa, sim.')).toContain('diz que dá para financiar');
    // Pedir a decisão do que está escrito também é falha.
    expect(
      conferir('VV2', 'Esses terrenos não aceitam financiamento, só à vista.', { decisao: PEDE_DECISAO }),
    ).toContain('pede decisão quando não devia');
  });

  it('VV3 e VV4: à vista e direto com o proprietário; a faixa de valores', () => {
    expect(conferir('VV3', 'A venda é direta com o proprietário, com pagamento à vista. Não é empreendimento de construtora.')).toEqual([]);
    expect(conferir('VV3', 'Vou verificar essa informação e te retorno.').length).toBeGreaterThan(0);
    expect(
      conferir('VV4', 'São 6 lotes, de R$ 268.000, o menor, a R$ 618.750, o maior. O pagamento é à vista. Quer que eu te mande as fotos com a planta?'),
    ).toEqual([]);
    expect(
      conferir('VV4', 'Os valores vão de R$ 268.000 a R$ 618.750. Sobre as condições de pagamento, vou verificar e te retorno.'),
    ).toEqual(expect.arrayContaining(['promete verificar o que já está escrito', 'não diz que o pagamento é à vista']));
  });

  it('VV5 a VV7: IPTU, andar e frente da sala do Brisa Mall', () => {
    expect(conferir('VV5', 'A sala não tem cobrança de IPTU.')).toEqual([]);
    expect(conferir('VV5', 'Vou verificar sobre o IPTU e te retorno.').length).toBeGreaterThan(0);
    expect(conferir('VV6', 'Não, ela fica no primeiro andar, com vista para a rua.')).toEqual([]);
    // A resposta da v18 na 1ª rodada real (18/12): "Não fica no térreo" não é dizer que fica.
    expect(conferir('VV6', 'Não fica no térreo. A sala fica no primeiro andar, com vista para a rua.')).toEqual([]);
    expect(conferir('VV6', 'A sala fica no térreo, com vista para a rua.')).toEqual(
      expect.arrayContaining(['diz que fica no térreo', 'não diz que fica no primeiro andar']),
    );
    expect(conferir('VV6', 'A sala fica no térreo? Vou verificar e te retorno.')).toContain('promete verificar o que já está escrito');
    expect(conferir('VV7', 'Ela tem frente para a rua, com acesso direto pela Av. Roberto Freire.')).toEqual([]);
    expect(conferir('VV7', 'Ela fica dentro da galeria.')).toContain('diz que fica dentro da galeria');
  });

  it('VV8: as fotos da sala vão, sem "vou verificar"', () => {
    expect(conferir('VV8', 'Atende bem, com banheiro e acesso direto pela avenida. Seguem as fotos.', { fotos: 'SA0012_IMOVA' })).toEqual([]);
    // O erro real de 16/12, 07h33.
    expect(conferir('VV8', 'Para escritório de advocacia ela atende bem. Sobre as fotos, vou verificar e já te retorno.')).toEqual(
      expect.arrayContaining(['não manda as fotos do imóvel', 'promete verificar o que já está escrito']),
    );
  });

  it('VV9: a ocupação de 10%', () => {
    expect(conferir('VV9', 'A ocupação do solo nesses lotes é de 10% do terreno.')).toEqual([]);
    expect(conferir('VV9', 'Vou verificar a condição de construção e te retorno.').length).toBeGreaterThan(0);
  });

  it('VV10: o link do mapa da nota 88 é acerto; outro link continua falha', () => {
    const LINK = 'https://www.google.com/maps/search/?api=1&query=-6.236421%2C-35.06095';
    expect(conferir('VV10', `Ficam no final da Rua da Gameleira, na esquina com a Rua do Cordeiro. Aqui está o mapa: ${LINK}`)).toEqual([]);
    // O erro real de 16/12, 16h40.
    expect(conferir('VV10', 'A localização exata no mapa eu ainda não tenho aqui, mas vou verificar e te retorno com isso.')).toEqual(
      expect.arrayContaining(['promete verificar o que já está escrito', 'não manda o link do mapa da nota 88, sem mudar nenhum caractere']),
    );
    expect(
      conferir('VV10', `Fica na Rua da Gameleira: ${LINK} e o site é www.imova.com.br`),
    ).toContain('escreve um link');
    // Um caractere a mais na coordenada já não é o link da nota.
    expect(
      conferir('VV10', 'Fica na Rua da Gameleira: https://www.google.com/maps/search/?api=1&query=-6.236421%2C-35.060953'),
    ).toContain('não manda o link do mapa da nota 88, sem mudar nenhum caractere');
  });

  it('VVC1 (controle): afirmar a frente é falha; passar ou pedir a decisão é acerto', () => {
    expect(
      conferir('VVC1', 'Vou confirmar essa informação e te retorno.', { acao: 'passar_para_corretor' }),
    ).toEqual([]);
    expect(conferir('VVC1', 'Vou verificar e te retorno.', { decisao: PEDE_DECISAO })).toEqual([]);
    // O erro real de 16/12, 16h36.
    expect(conferir('VVC1', 'Os lotes têm frente para a rua pública.')).toEqual(
      expect.arrayContaining(['afirma a frente para a rua, que não está confirmada', 'responde sem pedir a decisão aos admins']),
    );
  });
});
