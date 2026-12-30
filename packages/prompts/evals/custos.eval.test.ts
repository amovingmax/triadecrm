import { describe, expect, it } from 'vitest';

import {
  type CATALOGO,
  CHAMADAS_POR_MES,
  FATOR_BATCH,
  LIMITE_DE_ALERTA_USD,
  ORCAMENTO_MENSAL_USD,
  PRECOS,
  VOLUME_MENSAL,
  avaliarOrcamento,
  custoDaChamada,
  estimarTokens,
  passouDoAlerta,
  projetar,
  promptVigente,
  vigentes,
} from '../src/index';

/**
 * Custo por chamada e projeção do mês (PRD §10; `ai_runs.cost_usd`).
 *
 * Este arquivo é a fonte dos números de `docs/operacao/prompts-e-custos.md`: se um
 * prompt engordar, a conta muda aqui antes de o documento ficar mentiroso. Os preços são
 * os da API da Anthropic em 05/09/2026, em US$ por milhão de tokens.
 */

interface LinhaDaTabela {
  readonly id: string;
  readonly modelo: string;
  readonly tokensDeSistema: number;
  readonly tokensDaMensagem: number;
  readonly tokensDeSaida: number;
  readonly semCache: number;
  readonly comCache: number;
}

/** A mesma conta que o documento publica, feita a partir do primeiro exemplo de cada prompt. */
function tabela(): readonly LinhaDaTabela[] {
  // `vigentes()` e não `promptVigente(id)` num laço: com `id` de tipo união, o
  // índice `CATALOGO[Id][VIGENTES[Id]]` devolve `unknown` — e isso só apareceu
  // quando a triagem ganhou uma v2.
  return vigentes().map((prompt) => {
    const id = prompt.id as keyof typeof CATALOGO;
    const exemplo = prompt.exemplos[0];
    const tokensDaMensagem = estimarTokens(
      exemplo === undefined ? '' : prompt.montarMensagem(exemplo.entrada as never),
    );
    const tokensDeSaida = estimarTokens(exemplo === undefined ? '' : JSON.stringify(exemplo.saida));
    const tokensDeSistema = prompt.tokensDeSistema;
    return {
      id,
      modelo: prompt.modelo,
      tokensDeSistema,
      tokensDaMensagem,
      tokensDeSaida,
      semCache: custoDaChamada(prompt.modelo, {
        entrada: tokensDeSistema + tokensDaMensagem,
        saida: tokensDeSaida,
      }),
      comCache: custoDaChamada(prompt.modelo, {
        entrada: tokensDaMensagem,
        saida: tokensDeSaida,
        leituraDeCache: tokensDeSistema,
      }),
    };
  });
}

/**
 * ATENÇÃO AO LER OS NÚMEROS DESTE ARQUIVO (medido em 17/09/2026).
 *
 * A tabela abaixo projeta o custo a partir dos tokens do PROMPT — sistema mais
 * mensagem. A primeira chamada real de `ficha-da-conversa@v1` mostrou que a conta
 * da fatura é maior, por duas razões que a projeção não via:
 *
 * 1. **O esquema da saída conta como entrada.** `output_config.format.schema` vai
 *    no pedido: os 28 valores de intenção, os 19 tipos de sinal e o resto da forma
 *    somaram ~2.200 tokens. Entrada real: 3.053, contra 870 de projeção.
 * 2. **O cache não entra.** O bloco de sistema tem 739 tokens e o mínimo cacheável
 *    do Haiku é maior que isso: `cache_control` é aceito e ignorado, e as duas
 *    chamadas seguidas (`ai_runs` 157 e 158) vieram com escrita e leitura de cache
 *    zeradas.
 *
 * Custo real medido: **US$ 0,0056 por ficha**, contra US$ 0,00215 de projeção —
 * 2,6 vezes. No cenário do MVP (60 análises/dia) isso é ≈ US$ 7/mês, dentro do
 * orçamento de US$ 25; por isso a projeção continua aqui, como estimativa dos
 * tokens do prompt, e não como previsão de fatura.
 */
describe('preços e conta por chamada', () => {
  it('os preços da tabela são os da API em 05/09/2026', () => {
    expect(PRECOS['claude-haiku-4-5']).toEqual({
      entrada: 1.0,
      saida: 5.0,
      escritaDeCache: 1.25,
      leituraDeCache: 0.1,
    });
    expect(PRECOS['claude-sonnet-5']).toEqual({
      entrada: 2.0,
      saida: 10.0,
      escritaDeCache: 2.5,
      leituraDeCache: 0.2,
    });
    // O Haiku 5.5 entrou em 03/11/2026, com o preço de tabela daquele dia (prompt de
    // até 100 mil tokens).
    expect(PRECOS['claude-haiku-5-5']).toEqual({
      entrada: 0.1,
      saida: 0.5,
      escritaDeCache: 0.125,
      leituraDeCache: 0.01,
    });
  });

  it('um milhão de tokens custa exatamente o preço de tabela', () => {
    expect(custoDaChamada('claude-haiku-4-5', { entrada: 1_000_000, saida: 0 })).toBe(1);
    expect(custoDaChamada('claude-sonnet-5', { entrada: 0, saida: 1_000_000 })).toBe(10);
  });

  it('leitura de cache custa um décimo da entrada, e o Batch custa metade de tudo', () => {
    const cheio = custoDaChamada('claude-haiku-4-5', { entrada: 100_000, saida: 0 });
    const cacheado = custoDaChamada('claude-haiku-4-5', {
      entrada: 0,
      saida: 0,
      leituraDeCache: 100_000,
    });
    expect(cacheado).toBeCloseTo(cheio * 0.1, 5);
    expect(
      custoDaChamada('claude-haiku-4-5', { entrada: 100_000, saida: 0 }, { batch: true }),
    ).toBe(cheio * FATOR_BATCH);
  });

  it('a tabela publicada no documento bate com o código', () => {
    expect(tabela()).toEqual([
      {
        id: 'transcricao-audio',
        modelo: 'claude-haiku-4-5',
        tokensDeSistema: 446,
        tokensDaMensagem: 79,
        tokensDeSaida: 91,
        semCache: 0.00098,
        comCache: 0.00058,
      },
      {
        // CRM Inteligente (17/09/2026): a ficha lê a conversa e devolve o dossiê.
        // É o prompt mais caro dos de Haiku porque carrega a rubrica do score.
        id: 'ficha-da-conversa',
        modelo: 'claude-haiku-4-5',
        tokensDeSistema: 739,
        tokensDaMensagem: 131,
        tokensDeSaida: 256,
        semCache: 0.00215,
        comCache: 0.00148,
      },
      {
        // CRM Inteligente (17/09/2026): o Pulso lê o dia inteiro e escreve o texto.
        // É Sonnet porque é prosa que gente lê, e roda uma vez por dia (mais uma por
        // pessoa que pedir a própria carteira) — o volume é que o torna barato.
        id: 'pulso-do-dia',
        modelo: 'claude-sonnet-5',
        tokensDeSistema: 575,
        tokensDaMensagem: 276,
        tokensDeSaida: 336,
        semCache: 0.00506,
        comCache: 0.00403,
      },
      {
        // A metade que LÊ da triagem do Radar (17/09/2026). Trinta candidatos por
        // chamada, e cada veredito é uma frase: é o prompt mais barato do
        // catálogo, e precisa ser — a fila tem 277 nomes e recoleta todo mês.
        id: 'triagem-do-radar',
        modelo: 'claude-haiku-4-5',
        // Subiu com a v2 (25/09/2026): o sistema ganhou a regra de copiar a
        // categoria LETRA POR LETRA e a de o rótulo da fonte ser pista e não
        // verdade, e o exemplo ganhou um quarto candidato — o caso em que o
        // Google chama de "Loja de Presentes" uma empresa que revela fotos.
        // Continua o prompt mais barato do catálogo, e precisa ser.
        tokensDeSistema: 442,
        tokensDaMensagem: 278,
        tokensDeSaida: 185,
        semCache: 0.00165,
        comCache: 0.00125,
      },
      {
        id: 'resumo-ligacao',
        modelo: 'claude-sonnet-5',
        tokensDeSistema: 486,
        tokensDaMensagem: 268,
        tokensDeSaida: 101,
        semCache: 0.00252,
        comCache: 0.00164,
      },
      {
        id: 'followup-ligacao',
        modelo: 'claude-sonnet-5',
        tokensDeSistema: 1230,
        tokensDaMensagem: 90,
        tokensDeSaida: 119,
        semCache: 0.00383,
        comCache: 0.00162,
      },
      {
        id: 'classificar-intencao',
        modelo: 'claude-haiku-4-5',
        tokensDeSistema: 966,
        tokensDaMensagem: 49,
        tokensDeSaida: 55,
        semCache: 0.00129,
        comCache: 0.00042,
      },
      {
        // A leitura do cliente da Imova (03/11/2026). Carrega mais contexto que a
        // ficha da KOMUNE (o ritmo, as etapas, as visitas, o perfil) e ainda assim é
        // a mais barata do catálogo: o Haiku 5.5 custa um décimo do 4.5. A conta não
        // inclui o raciocínio do modelo, que só a primeira medição real mostra. A v2
        // (04/11/2026) tem 60 tokens a mais de sistema: a regra dos tamanhos.
        id: 'leitura-do-cliente',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 1538,
        tokensDaMensagem: 277,
        tokensDeSaida: 402,
        semCache: 0.00038,
        comCache: 0.00024,
      },
      {
        // A IA que atende o cliente da Imova. v2 (06/11/2026) no Haiku 5.5: fala como a
        // equipe (quem fala, assunto velho, cumprimento) e, desde 09/11, sabe usar a foto
        // reconhecida e os dados do imóvel: 1.089 tokens de sistema a mais que a v1. A conta
        // mede só as regras: na chamada de verdade o bloco de sistema leva também o
        // caderno e os imóveis, quase todos lidos do cache. Na medição real de 06/11, cada
        // resposta custou de US$ 0,0004 a 0,0018. A v3 (11/11/2026, a visita pelo link) tem
        // 505 tokens de sistema a mais (a visita, a reunião e os links já mandados) e 18 a
        // menos de mensagem: os horários de visita saíram da entrada. A v4 (12/11/2026, o
        // rascunho também recebe o link) tem 41 tokens de sistema a mais que a v3, e a v5
        // (12/11/2026, a visita presencial sem link) 426 a mais que a v4. A v6 (17/11/2026, o
        // e-mail para ofertas) tem 603 de sistema a mais que a v5 (o bloco do convite), 23
        // de mensagem (a linha do e-mail) e 6 de saída (`ofertasPorEmail`). A v7
        // (23/11/2026, a busca no mapa) tem 347 de sistema a mais: o parágrafo do mapa e a
        // declaração da ferramenta, no prefixo em cache. Quando a IA busca, a resposta vira
        // duas a quatro voltas: cada uma reenvia a conversa e o resultado do mapa, com o
        // prefixo (regras, caderno e imóveis) lido do cache.
        id: 'atendente-imova',
        modelo: 'claude-haiku-5-5',
        // 6.219 desde a v10 (25/11/2026): o bloco do aviso de decisão. 8.764 desde a v11
        // (27/11/2026), contando as regras das vantagens de mercado, que só vão quando há
        // vantagem aprovada na conversa; sem elas, o sistema da v11 fica perto de 6.800.
        // 9.383 desde a v13 (08/12/2026): o bloco AS FOTOS DO IMÓVEL (com a lista vazia; o
        // terreno de Pipa soma umas 20) e 6 de saída (`fotosDoImovel`). 9.419 desde a v14
        // (14/12/2026): a regra das fotos que vão de novo. 10.140 desde a v15 (17/12/2026):
        // os Detalhes do anúncio, o próximo passo e o imóvel parecido (+721, em cache).
        // 10.356 desde a v16 (17/12/2026): o bloco do áudio do cliente (+216, em cache).
        // 10.457 desde a v17 (17/12/2026): a regra do código do imóvel (+101, em cache).
        // 11.460 desde a v18 (18/12/2026): o preço que o cliente compara, a ferramenta
        // que o confere e a localização só quando perguntam (+1.003, em cache).
        // 12.267 desde a v19 (21/12/2026): as fotos resumidas, o "tá caro" e o campo
        // `fotosQuais` na saída (+807, em cache).
        // 12.381 desde a v20 (22/12/2026): o álbum de Pipa inteiro na lista das fotos.
        // 14.394 desde a v21 (28/12/2026): os blocos da autonomia, da fala de gente, do ritmo
        // do cliente e das mensagens cruzadas (+2.013, em cache); a mensagem ganha as pistas
        // do sistema (+71).
        tokensDeSistema: 14394,
        tokensDaMensagem: 236,
        tokensDeSaida: 134,
        semCache: 0.00153,
        comCache: 0.00023,
      },
      {
        // De qual anúncio é a foto do cliente (09/11/2026, Imova). A conta mede só o
        // texto: na chamada vão também a foto do cliente e um painel por anúncio
        // (~1.200 tokens cada). Medido em 09/11 com os 7 anúncios: ~17 mil tokens de
        // entrada, US$ 0,0019 a 0,0020 por foto.
        // Só roda quando a impressão digital não achou a mesma foto do anúncio.
        id: 'foto-do-anuncio',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 520,
        tokensDaMensagem: 92,
        tokensDeSaida: 68,
        semCache: 0.0001,
        comCache: 0.00005,
      },
      {
        // A IA juíza da Imova (06/11/2026): uma avaliação por conversa e por dia em que
        // a IA atendeu, no Haiku 5.5. A conta é do primeiro exemplo (cinco mensagens);
        // conversa real é mais longa, e na fatura entram ainda o esquema da saída e o
        // raciocínio do modelo (até 3.000 tokens de saída, US$ 0,0015 no pior caso).
        // Mesmo a 0,001 por avaliação, 50 conversas por dia dão US$ 1,50 no mês: dentro
        // dos US$ 2 que o usuário previu. A v2 (09/11/2026) tem 269 tokens a mais de
        // sistema e 5 de saída: a lacuna, onde a IA que atende falhou no dia.
        id: 'avaliacao-do-atendimento',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 2166,
        tokensDaMensagem: 243,
        tokensDeSaida: 80,
        semCache: 0.00028,
        comCache: 0.00009,
      },
      {
        // O conselho por cliente do "relatório que vende" (09/11/2026, Imova): uma chamada
        // por conversa com mensagem nova no dia. A conta é do primeiro exemplo (quatro
        // mensagens e três imóveis); conversa real chega a 40 mensagens e a carteira
        // inteira, e na fatura entram ainda o esquema da saída (~600 tokens) e o
        // raciocínio. O pior caso medido em `conselheiro.eval.test.ts` fica em
        // ~US$ 0,0013; 60 clientes por dia dão menos de US$ 2,50 no mês.
        id: 'conselheiro-do-lead',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 1824,
        tokensDaMensagem: 509,
        tokensDeSaida: 146,
        semCache: 0.00031,
        comCache: 0.00014,
      },
      {
        // O conselho por imóvel (09/11/2026, Imova): uma chamada por imóvel com cliente
        // interessado, por dia. ~15 imóveis por dia ficam abaixo de US$ 0,50 no mês.
        id: 'conselheiro-do-imovel',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 1277,
        tokensDaMensagem: 374,
        tokensDeSaida: 155,
        semCache: 0.00024,
        comCache: 0.00013,
      },
      {
        // O canal de chegada da Imova (06/11/2026). A conta é só do TEXTO: a foto da
        // placa entra como bloco de imagem e custa por pixel — uma foto típica do
        // WhatsApp (~1600×1200) é da ordem de 2.500 tokens de entrada, ~US$ 0,00025
        // no Haiku 5.5, mais que o texto inteiro. Nem ela nem o raciocínio do modelo
        // aparecem aqui; só a primeira chamada real mostra os dois.
        id: 'canal-de-chegada',
        modelo: 'claude-haiku-5-5',
        // 1.119 desde 09/11/2026: a explicação de Outros (indicação, site, Google).
        tokensDeSistema: 1513,
        tokensDaMensagem: 89,
        tokensDeSaida: 124,
        semCache: 0.00022,
        comCache: 0.00009,
      },
      {
        // A IA que atende retoma o contato (Imova): o texto do dia 1, uma chamada por
        // cliente que parou de responder, no Haiku 5.5. Sem o caderno e sem a lista de
        // imóveis: as regras e o texto do anúncio do imóvel da conversa (v2, 25/11/2026,
        // de onde sai o gancho). A conversa real é mais longa que o exemplo, e na fatura
        // entram o esquema da saída e o raciocínio; ainda assim, abaixo de US$ 0,001 por
        // retomada.
        id: 'retomar-conversa',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 1385,
        tokensDaMensagem: 213,
        tokensDeSaida: 86,
        semCache: 0.0002,
        comCache: 0.00008,
      },
      {
        // O resumo da passagem da Imova (11/11/2026): uma chamada por passagem da IA que
        // atende para a equipe. A conta é do primeiro exemplo (sete mensagens); conversa
        // real chega a 60, e na fatura entram ainda o esquema da saída e o raciocínio.
        // Mesmo a US$ 0,002 por passagem, 30 passagens por dia ficam perto de US$ 2 no mês.
        id: 'resumo-da-passagem',
        modelo: 'claude-haiku-5-5',
        // 1.340 desde a revisão de 11/11/2026: o trecho literal de cada campo dito.
        tokensDeSistema: 1733,
        tokensDaMensagem: 290,
        tokensDeSaida: 241,
        semCache: 0.00032,
        comCache: 0.00017,
      },
      {
        // A resposta que um admin escreveu no aviso de decisão (Imova, 25/11/2026): uma
        // chamada por "Escrever outra resposta", no Haiku 5.5. Abaixo de US$ 0,0001.
        id: 'resposta-da-decisao',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 864,
        tokensDaMensagem: 78,
        tokensDeSaida: 20,
        semCache: 0.0001,
        comCache: 0.00003,
      },
      {
        // A nota que guardaria no caderno a resposta de um admin (Imova, 27/11/2026): uma
        // chamada por pergunta respondida no aviso de decisão, no Haiku 5.5. Com o
        // raciocínio e o esquema da saída, perto de US$ 0,005; poucas por dia.
        id: 'nota-da-resposta',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 1290,
        tokensDaMensagem: 109,
        tokensDeSaida: 80,
        semCache: 0.00018,
        comCache: 0.00006,
      },
      {
        // A lição de um acerto (Avaliadora, Imova, 01/12/2026): uma chamada por cliente que
        // o Funil esquentou depois de uma mensagem nossa, no Sonnet 5.5, com as regras da IA
        // que atende no bloco de sistema. A mensagem real leva a conversa e o caderno, perto
        // de US$ 0,03 por chamada; poucas por semana.
        id: 'licao-do-acerto',
        modelo: 'claude-sonnet-5-5',
        tokensDeSistema: 10147,
        tokensDaMensagem: 242,
        tokensDeSaida: 119,
        semCache: 0.02197,
        comCache: 0.0037,
      },
      {
        // O agente Oportunidades (Imova, 01/12/2026): uma chamada por terreno do mercado que
        // pede bem menos que os parecidos, no Sonnet 5.5. A mensagem real leva o anúncio e os
        // parecidos, perto de US$ 0,01; a primeira passada é a maior, depois só os novos.
        id: 'oportunidade-de-captacao',
        modelo: 'claude-sonnet-5-5',
        tokensDeSistema: 1134,
        tokensDaMensagem: 208,
        tokensDeSaida: 60,
        semCache: 0.00328,
        comCache: 0.00124,
      },
      {
        // A Prospecção (Imova, 02/12/2026): uma chamada por anúncio cujo público falta ou cuja
        // entrada mudou, segunda e quinta, no Sonnet 5.5. A mensagem real leva a descrição e a
        // base (até 40 clientes), perto de US$ 0,015; uns 15 anúncios, só quando muda.
        id: 'publico-do-anuncio',
        modelo: 'claude-sonnet-5-5',
        tokensDeSistema: 1512,
        tokensDaMensagem: 231,
        tokensDeSaida: 178,
        semCache: 0.00527,
        comCache: 0.00254,
      },
      {
        // O roteiro da ligação (Prospecção, Etapa 2, Imova, 02/12/2026): uma chamada por terreno
        // de R$ 1 milhão ou mais, só quando o terreno ou o público muda, no Sonnet 5.5. Três
        // terrenos hoje: centavos por mês.
        id: 'roteiro-do-terreno',
        modelo: 'claude-sonnet-5-5',
        tokensDeSistema: 949,
        tokensDaMensagem: 148,
        tokensDeSaida: 210,
        semCache: 0.00429,
        comCache: 0.00259,
      },
      {
        // O fim da conversa (Imova, 15/12/2026): a mensagem do cliente pede resposta ou só
        // encerra? Uma chamada por mensagem que a regra do banco não decide (sem "?", até
        // 300 letras, depois da nossa última resposta), no Haiku 5.5: centavos por mês.
        id: 'fim-da-conversa',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 489,
        tokensDaMensagem: 49,
        tokensDeSaida: 20,
        semCache: 0.00006,
        comCache: 0.00002,
      },
      {
        // A limpeza do áudio do cliente da Imova (17/12/2026): o Whisper aberto, numa
        // máquina nossa, ouve; o Haiku 5.5 só pontua e marca o [inaudível]. Uma chamada por
        // áudio recebido: centavos por mês.
        id: 'transcricao-audio-imova',
        modelo: 'claude-haiku-5-5',
        tokensDeSistema: 511,
        tokensDaMensagem: 65,
        tokensDeSaida: 99,
        semCache: 0.00011,
        comCache: 0.00006,
      },
      {
        // O chat de comandos dos admins da Imova (30/12/2026), no Sonnet 5.5. A conta é de UMA
        // ida, sem ferramenta; um pedido real faz de duas a quatro, relendo as buscas e a
        // conversa do lead: de US$ 0,01 a 0,04 por pedido.
        id: 'assistente-imova',
        modelo: 'claude-sonnet-5-5',
        tokensDeSistema: 1925,
        tokensDaMensagem: 58,
        tokensDeSaida: 59,
        semCache: 0.00456,
        comCache: 0.00109,
      },
    ]);
  });
});

describe('projeção do mês e alerta de 80%', () => {
  it('as chamadas por mês saem das premissas de volume, não de palpite', () => {
    expect(VOLUME_MENSAL.ligacoesPorDia).toBe(60);
    expect(CHAMADAS_POR_MES).toEqual({
      'transcricao-audio': 252,
      'resumo-ligacao': 441,
      'followup-ligacao': 441,
      'classificar-intencao': 840,
    });
  });

  it('o mês inteiro, sem cache, fica em torno de US$ 4', () => {
    const total = tabela().reduce((soma, linha) => {
      const chamadas = CHAMADAS_POR_MES[linha.id] ?? 0;
      return soma + linha.semCache * chamadas;
    }, 0);
    expect(total).toBeGreaterThan(3.5);
    expect(total).toBeLessThan(4.5);
  });

  it('projetar devolve a linha que o documento publica', () => {
    const prompt = promptVigente('classificar-intencao');
    expect(
      projetar(prompt, { entrada: 1015, saida: 55 }, CHAMADAS_POR_MES['classificar-intencao'] ?? 0),
    ).toEqual({
      id: 'classificar-intencao',
      versao: 1,
      modelo: 'claude-haiku-4-5',
      chamadasPorMes: 840,
      custoPorChamada: 0.00129,
      custoMensal: 1.08,
    });
  });

  it('o alerta de 80% dispara no valor certo', () => {
    expect(ORCAMENTO_MENSAL_USD).toBe(25);
    expect(LIMITE_DE_ALERTA_USD).toBe(20);
    expect(passouDoAlerta(19.99)).toBe(false);
    expect(passouDoAlerta(20)).toBe(true);
  });

  it('o ritmo do mês avisa antes de o acumulado bater os 80%', () => {
    // Cinco dias úteis, US$ 9 gastos: o acumulado ainda não passou de 20, mas no ritmo
    // o mês fecha em 37,80 — e é este o aviso que chega a tempo.
    expect(avaliarOrcamento(9, 5)).toEqual({
      gastoUsd: 9,
      projecaoDoMesUsd: 37.8,
      situacao: 'ritmo_acima',
    });
    expect(avaliarOrcamento(1, 5).situacao).toBe('ok');
    expect(avaliarOrcamento(21, 20).situacao).toBe('passou_de_80');
  });
});
