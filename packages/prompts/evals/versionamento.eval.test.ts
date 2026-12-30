import { z } from 'zod';
import { describe, expect, it } from 'vitest';

import {
  CATALOGO,
  INVENTARIO,
  MODELOS,
  VIGENTES,
  definirPrompt,
  esquemaDeSaida,
  estimarTokens,
  obterPrompt,
  promptVigente,
  selecionar,
  versaoDoPrompt,
  vigentes,
} from '../src/index';

/**
 * A promessa do pacote: **trocar a versão de um prompt não quebra quem chama a anterior.**
 *
 * A prova é feita com um catálogo de mentira de duas versões, porque hoje todos os
 * prompts estão em v1 e uma promessa só vale quando é exercitada. As duas versões têm
 * schemas de saída diferentes de propósito: se `selecionar` perdesse o tipo da versão
 * pedida, este arquivo não compilaria.
 */

const v1 = definirPrompt({
  id: 'exemplo',
  versao: 1,
  modelo: MODELOS.haiku,
  proposito: 'classify_inbound' as const,
  entrada: z.object({ texto: z.string() }),
  saida: z.object({ rotulo: z.string() }),
  sistema: 'v1: devolve um rótulo.',
  camposDeTexto: ['texto'],
  camposDoTriade: [],
  maxTokens: 100,
  montarMensagem: (dados) => dados.texto,
  exemplos: [],
});

const v2 = definirPrompt({
  id: 'exemplo',
  versao: 2,
  modelo: MODELOS.sonnet,
  proposito: 'classify_inbound' as const,
  entrada: z.object({ texto: z.string(), contexto: z.string().nullable() }),
  // A v2 acrescenta um campo obrigatório na saída: é a mudança que quebraria quem
  // continuasse lendo a v1 se o catálogo devolvesse a versão errada.
  saida: z.object({ rotulo: z.string(), confianca: z.number() }),
  sistema: 'v2: devolve um rótulo e a confiança.',
  camposDeTexto: ['texto', 'contexto'],
  camposDoTriade: [],
  maxTokens: 200,
  montarMensagem: (dados) => `${dados.contexto ?? '—'}\n${dados.texto}`,
  exemplos: [],
});

const CATALOGO_DE_TESTE = { exemplo: { 1: v1, 2: v2 } } as const;

describe('versionamento: a v2 não mexe na v1', () => {
  it('cada versão devolve a si mesma, com o próprio modelo e o próprio texto', () => {
    expect(selecionar(CATALOGO_DE_TESTE, 'exemplo', 1).modelo).toBe('claude-haiku-4-5');
    expect(selecionar(CATALOGO_DE_TESTE, 'exemplo', 2).modelo).toBe('claude-sonnet-5');
    expect(selecionar(CATALOGO_DE_TESTE, 'exemplo', 1).sistema).toContain('v1:');
    expect(selecionar(CATALOGO_DE_TESTE, 'exemplo', 2).sistema).toContain('v2:');
  });

  it('cada versão valida com o próprio schema', () => {
    const daV1 = selecionar(CATALOGO_DE_TESTE, 'exemplo', 1);
    const daV2 = selecionar(CATALOGO_DE_TESTE, 'exemplo', 2);
    // O que serve para a v1 continua servindo, mesmo com a v2 publicada.
    expect(daV1.saida.parse({ rotulo: 'ok' })).toEqual({ rotulo: 'ok' });
    // E a v2 exige o que a v1 não exigia.
    expect(() => daV2.saida.parse({ rotulo: 'ok' })).toThrow();
    expect(daV2.saida.parse({ rotulo: 'ok', confianca: 0.9 })).toEqual({
      rotulo: 'ok',
      confianca: 0.9,
    });
  });

  it('o tipo da versão pedida é preservado em tempo de compilação', () => {
    // Se `selecionar` devolvesse um tipo apagado, `rotulo` não existiria aqui.
    const saidaDaV1: { rotulo: string } = selecionar(CATALOGO_DE_TESTE, 'exemplo', 1).saida.parse({
      rotulo: 'ok',
    });
    const saidaDaV2: { rotulo: string; confianca: number } = selecionar(
      CATALOGO_DE_TESTE,
      'exemplo',
      2,
    ).saida.parse({ rotulo: 'ok', confianca: 0.5 });
    expect(saidaDaV1.rotulo).toBe('ok');
    expect(saidaDaV2.confianca).toBe(0.5);
  });

  it('pedir uma versão que não existe falha com o id e a versão na mensagem', () => {
    const catalogo = CATALOGO_DE_TESTE as unknown as Record<
      string,
      Record<number, { readonly versao: number }>
    >;
    expect(() => selecionar(catalogo, 'exemplo', 7)).toThrow(/exemplo@v7/);
    expect(() => selecionar(catalogo, 'inexistente', 1)).toThrow(/inexistente@v1/);
  });

  it('uma versão publicada é imutável', () => {
    expect(Object.isFrozen(v1)).toBe(true);
    expect(() => {
      (v1 as { maxTokens: number }).maxTokens = 999;
    }).toThrow();
  });
});

describe('catálogo do Tríade', () => {
  it('tem os prompts, na ordem de prioridade do R13 e do CRM Inteligente', () => {
    expect(Object.keys(CATALOGO)).toEqual([
      'transcricao-audio',
      'ficha-da-conversa',
      'pulso-do-dia',
      // A metade que LÊ da triagem do Radar (17/09/2026): a conta soma nota e
      // avaliações, e não sabe que "Fotografia Silva — Formaturas" não atende
      // casamento.
      'triagem-do-radar',
      'resumo-ligacao',
      'followup-ligacao',
      'classificar-intencao',
      // A leitura do cliente, só da Imova (03/11/2026): o worker a usa quando o
      // banco é o da Imova; a KOMUNE segue na `ficha-da-conversa`.
      'leitura-do-cliente',
      // A IA que atende o cliente sozinha, só da Imova (06/11/2026).
      'atendente-imova',
      // De qual anúncio é a foto que o cliente mandou, só da Imova (09/11/2026).
      'foto-do-anuncio',
      // A IA juíza, só da Imova (06/11/2026): a nota diária do atendimento da de cima.
      'avaliacao-do-atendimento',
      // O "relatório que vende", só da Imova (09/11/2026): o conselho por cliente e por
      // imóvel, com o mesmo propósito (`aconselhar_vendas`).
      'conselheiro-do-lead',
      'conselheiro-do-imovel',
      // O canal de chegada do lead, só da Imova (06/11/2026): o primeiro prompt que lê
      // foto do começo da conversa (até três).
      'canal-de-chegada',
      // A IA que atende retoma o contato, só da Imova (11/11/2026): o texto do dia 1.
      'retomar-conversa',
      // O cliente resumido para o corretor quando a IA que atende passa a conversa, só da
      // Imova (11/11/2026).
      'resumo-da-passagem',
      // A resposta que um admin escreveu no aviso de decisão, dita ao cliente pela IA, só
      // da Imova (25/11/2026).
      'resposta-da-decisao',
      // A nota que guardaria no caderno a resposta de um admin, só da Imova (27/11/2026).
      'nota-da-resposta',
      // A lição de um acerto com um cliente, só da Imova (01/12/2026): a Avaliadora sugere,
      // a gestão guarda no caderno.
      'licao-do-acerto',
      // O agente Oportunidades, só da Imova (01/12/2026): terreno do mercado bem abaixo dos
      // parecidos, olhado antes de a equipe procurar o dono.
      'oportunidade-de-captacao',
      // A Prospecção, só da Imova (02/12/2026): o público de cada anúncio e quem da base
      // combina com ele.
      'publico-do-anuncio',
      // O roteiro da ligação para construtoras e incorporadoras, só da Imova (02/12/2026).
      'roteiro-do-terreno',
      // A mensagem do cliente pede resposta ou só encerra, só da Imova (15/12/2026): o
      // aviso "cliente esperando resposta" só para quem espera de verdade.
      'fim-da-conversa',
      // A limpeza do áudio do cliente da Imova (17/12/2026), ouvido pelo transcritor próprio.
      'transcricao-audio-imova',
      // O chat de comandos dos admins dentro do CRM, só da Imova (30/12/2026).
      'assistente-imova',
    ]);
  });

  it('a limpeza do áudio da Imova v2 é a v1 com espaço para a resposta inteira', () => {
    const { versao: _v1, maxTokens: antes, ...daV1 } = CATALOGO['transcricao-audio-imova'][1];
    const { versao: _v2, maxTokens: agora, ...daV2 } = CATALOGO['transcricao-audio-imova'][2];
    // Só o limite muda: o texto do prompt é o mesmo, e a bateria da v1 vale para a v2.
    expect(daV2).toEqual(daV1);
    expect(antes).toBe(1200);
    // Cabe devolver o maior áudio que a entrada aceita (12.000 letras) e ainda pensar.
    expect(agora).toBeGreaterThanOrEqual(2 * estimarTokens('a'.repeat(12_000)));
    expect(promptVigente('transcricao-audio-imova').versao).toBe(2);
  });

  it('toda versão vigente existe no catálogo', () => {
    for (const [id, versao] of Object.entries(VIGENTES)) {
      const prompt = selecionar(
        CATALOGO as Record<string, Record<number, { versao: number }>>,
        id,
        versao,
      );
      expect(prompt.versao).toBe(versao);
    }
  });

  it('obterPrompt e promptVigente apontam para o mesmo objeto enquanto a vigente for a v1', () => {
    expect(obterPrompt('resumo-ligacao', 1)).toBe(promptVigente('resumo-ligacao'));
  });

  it('o id da versão que vai para ai_runs é id@vN', () => {
    expect(versaoDoPrompt(obterPrompt('followup-ligacao', 1))).toBe('followup-ligacao@v1');
  });

  it('cada prompt tem um propósito distinto: é por ele que o custo é agrupado', () => {
    const propositos = INVENTARIO.map((prompt) => prompt.proposito);
    expect(new Set(propositos).size).toBe(propositos.length);
  });

  it('o tamanho do bloco estável acompanha o texto, sem número escrito à mão', () => {
    // `vigentes()` e não `promptVigente(id)` num laço: com `id` de tipo união o
    // índice `CATALOGO[Id][VIGENTES[Id]]` devolve `unknown`.
    for (const prompt of vigentes()) {
      // Com ferramentas (a busca no mapa da v7, 23/11/2026), o prefixo cacheável é o sistema
      // mais a declaração delas, e o número conta as duas coisas.
      const ferramentas = (prompt.ferramentas ?? [])
        .map((f) => `${f.nome}\n${f.descricao}\n${JSON.stringify(f.entrada)}`)
        .join('\n');
      const prefixo = ferramentas === '' ? prompt.sistema : `${prompt.sistema}\n${ferramentas}`;
      expect(prompt.tokensDeSistema, prompt.id).toBe(estimarTokens(prefixo));
    }
    for (const metadados of INVENTARIO) {
      expect(metadados.tokensDeSistema, metadados.id).toBeGreaterThan(0);
    }
  });

  it('todo campo declarado como texto existe no schema de entrada', () => {
    for (const prompt of vigentes()) {
      const id = prompt.id;
      const forma = z.toJSONSchema(prompt.entrada) as {
        properties?: Record<string, unknown>;
      };
      for (const campo of prompt.camposDeTexto) {
        expect(Object.keys(forma.properties ?? {}), `${id}.${campo}`).toContain(campo);
      }
    }
  });

  it('todo schema de saída vira JSON Schema para a saída estruturada', () => {
    for (const prompt of vigentes()) {
      expect(esquemaDeSaida(prompt)['type'], prompt.id).toBe('object');
    }
  });
});
