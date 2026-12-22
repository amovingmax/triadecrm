import { describe, expect, it } from 'vitest';

import { VIGENTES, obterPrompt, promptVigente } from '../src/catalogo';
import {
  AGENTES_DA_EQUIPE,
  type AgenteDaEquipe,
  FICHAS_DOS_AGENTES,
  blocoDaFicha,
  sistemaComAFicha,
} from '../src/fichas-dos-agentes';
import { varrerMontagem } from '../src/nucleo/auditoria-pii';
import { type PromptVersionado } from '../src/nucleo/versionamento';
import { casosDaBateria } from '../src/prompts/atendente-imova/bateria';
import { BASE_DO_ENSAIO_V5 } from '../src/prompts/atendente-imova/cenarios-v5';
import { montarBaseV2 } from '../src/prompts/atendente-imova/v2';
import {
  atendenteImovaV11,
  montarSistemaV11,
  sistemaComVantagens,
  sistemaSemVantagens,
} from '../src/prompts/atendente-imova/v11';
import { atendenteImovaV12, montarSistemaV12 } from '../src/prompts/atendente-imova/v12';
import { atendenteImovaV20 } from '../src/prompts/atendente-imova/v20';
import { lerVantagensDoBanco } from '../src/prompts/atendente-imova/vantagens-de-mercado';

/**
 * As fichas dos agentes nas instruções (passo 2 das funções dos agentes, 04/12/2026).
 *
 * O dono aprovou o texto das 6 fichas ("Aprovo as 6") e pediu "cada agente recebe só a
 * própria ficha". O que estes testes provam, sem rede:
 * - a ficha vai às instruções com o texto aprovado, sem os itens "em breve";
 * - cada versão nova é a anterior com a ficha DO SEU agente no fim, e nada mais muda
 *   (entrada, saída, exemplos, modelo, propósito, ferramentas, imagens);
 * - o Corretor recebe a ficha entre as regras fixas e a base do dia, e a palavra
 *   "corretor" não entra (nota 9 d do caderno);
 * - nenhuma ficha acusa dado pessoal na auditoria da chamada.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Qualquer = PromptVersionado<any, any>;

/** id, a versão de antes, a versão com a ficha e de quem é a ficha. */
const VERSOES: readonly (readonly [keyof typeof VIGENTES, number, number, AgenteDaEquipe])[] = [
  ['atendente-imova', 11, 12, 'corretor'],
  ['retomar-conversa', 2, 4, 'corretor'],
  ['retomar-conversa', 3, 5, 'corretor'],
  ['resposta-da-decisao', 1, 2, 'corretor'],
  ['leitura-do-cliente', 2, 3, 'funil'],
  ['conselheiro-do-lead', 1, 2, 'funil'],
  ['canal-de-chegada', 1, 2, 'funil'],
  ['resumo-da-passagem', 1, 2, 'funil'],
  ['avaliacao-do-atendimento', 2, 3, 'avaliadora'],
  ['licao-do-acerto', 1, 2, 'avaliadora'],
  ['nota-da-resposta', 1, 2, 'avaliadora'],
  ['oportunidade-de-captacao', 1, 2, 'oportunidades'],
  ['publico-do-anuncio', 1, 2, 'prospeccao'],
  ['roteiro-do-terreno', 1, 2, 'prospeccao'],
  ['conselheiro-do-imovel', 1, 2, 'prospeccao'],
];

function versao(id: keyof typeof VIGENTES, n: number): Qualquer {
  return obterPrompt(id, n as never) as Qualquer;
}

describe('as fichas dos agentes: o texto', () => {
  it('cada agente tem a ficha inteira', () => {
    for (const a of AGENTES_DA_EQUIPE) {
      const f = FICHAS_DOS_AGENTES[a];
      expect(f.funcao.length).toBeGreaterThan(0);
      expect(f.funcao).not.toMatch(/\.$/);
      expect(f.faco.length).toBeGreaterThan(0);
      expect(f.naoFaco.length).toBeGreaterThan(0);
      expect(f.quemPassa).toMatch(/^o Diretor/);
    }
  });

  it('a ficha das instruções tem o texto aprovado, sem os itens "em breve"', () => {
    for (const a of AGENTES_DA_EQUIPE) {
      const f = FICHAS_DOS_AGENTES[a];
      const bloco = blocoDaFicha(a);
      expect(bloco).toContain(`Função: ${f.funcao}.`);
      for (const item of f.faco) {
        if (item.emBreve === true || item.soNaAba === true) expect(bloco).not.toContain(item.texto);
        else expect(bloco).toContain(`- ${item.texto}`);
      }
      for (const texto of f.naoFaco) expect(bloco).toContain(`- ${texto}`);
      expect(bloco).toContain(`O resultado vai para: ${f.resultado}`);
      expect(bloco).toContain(`Quem me passa o trabalho: ${f.quemPassa}`);
      // As regras de cada tarefa continuam mandando.
      expect(bloco).toMatch(/siga as regras acima/);
    }
  });

  it('não sobra item "em breve": os 7 passos foram ao ar', () => {
    const emBreve = AGENTES_DA_EQUIPE.flatMap((a) =>
      FICHAS_DOS_AGENTES[a].faco.filter((i) => i.emBreve === true).map(() => a),
    );
    // O do Funil (mudar a etapa) foi ao ar com o passo 3, em 07/12; o aviso do Cientista,
    // com o passo 5, em 09/12; o lote da Prospecção, com o passo 6, e a conferência da
    // temperatura pela Avaliadora, com o passo 7, em 09/12.
    expect(emBreve).toEqual([]);
  });

  it('o que uma regra do banco faz (07/12) aparece só na aba: as instruções não mudam', () => {
    const soNaAba = AGENTES_DA_EQUIPE.flatMap((a) =>
      FICHAS_DOS_AGENTES[a].faco.filter((i) => i.soNaAba === true).map((i) => `${a}: ${i.texto}`),
    );
    expect(soNaAba).toEqual([
      'corretor: Concluo a conversa quando o cliente só encerrou e não há nada pendente.',
      'funil: Mudo a etapa do negócio sozinho quando é fato (visita na agenda, visita feita, proposta), anotando "mudado pelo Funil". A equipe pode desfazer.',
      'prospeccao: Deixo pronto, na aba Lotes, o lote com esses clientes.',
      'avaliadora: Confiro se a temperatura do Funil acertou: o cliente quente pediu visita? O frio sumiu mesmo?',
      'cientista: Aviso o dono no celular quando há vantagem nova esperando aprovação.',
    ]);
    expect(blocoDaFicha('corretor')).not.toMatch(/conclu/i);
    expect(blocoDaFicha('funil')).not.toMatch(/Mudo a etapa/);
    expect(blocoDaFicha('prospeccao')).not.toMatch(/Deixo pronto/);
    expect(blocoDaFicha('avaliadora')).not.toMatch(/Confiro se a temperatura/);
  });

  it('a ficha do Corretor não diz "corretor" nem dá nome a ele', () => {
    expect(blocoDaFicha('corretor')).not.toMatch(/corretor/i);
    expect(blocoDaFicha('funil')).toMatch(/você é o Funil/);
    expect(blocoDaFicha('prospeccao')).toMatch(/você é a Prospecção/);
  });

  it('nenhuma ficha acusa dado pessoal na auditoria da chamada', () => {
    for (const a of AGENTES_DA_EQUIPE) expect(varrerMontagem(blocoDaFicha(a))).toEqual([]);
  });
});

describe('as fichas dos agentes: as versões novas', () => {
  it('as vigentes são as com a ficha', () => {
    expect(VIGENTES['atendente-imova']).toBe(20);
    expect(VIGENTES['retomar-conversa']).toBe(4);
    for (const [id, , nova] of VERSOES) {
      // A IA que atende seguiu para a v13 (08/12/2026, as fotos do imóvel), que leva a ficha
      // da v12 (a v13 é a v12 com o bloco das fotos; a v14, a v13 com as fotos de novo; a v15, a v14 com mais independência).
      if (id === 'retomar-conversa' || id === 'atendente-imova') continue;
      expect(VIGENTES[id], id).toBe(nova);
    }
    expect(promptVigente('atendente-imova')).toBe(atendenteImovaV20);
    expect(atendenteImovaV20.sistema).toContain(blocoDaFicha('corretor'));
  });

  it('cada versão nova é a de antes com a ficha do seu agente no fim, e nada mais muda', () => {
    for (const [id, antes, nova, agente] of VERSOES) {
      const a = versao(id, antes);
      const b = versao(id, nova);
      expect(b.id, id).toBe(a.id);
      expect(b.versao, id).toBe(nova);
      expect(b.sistema, `${id}@v${nova}`).toBe(sistemaComAFicha(a.sistema, agente));
      expect(b.modelo, id).toBe(a.modelo);
      expect(b.proposito, id).toBe(a.proposito);
      expect(b.maxTokens, id).toBe(a.maxTokens);
      expect(b.entrada, id).toBe(a.entrada);
      expect(b.saida, id).toBe(a.saida);
      expect(b.montarMensagem, id).toBe(a.montarMensagem);
      expect(b.exemplos, id).toBe(a.exemplos);
      expect(b.camposDeTexto, id).toBe(a.camposDeTexto);
      expect(b.camposDoTriade, id).toBe(a.camposDoTriade);
      expect(b.escala, id).toBe(a.escala);
      expect(b.imagens, id).toEqual(a.imagens);
      expect(b.ferramentas, id).toEqual(a.ferramentas);
      expect(b.tokensDeSistema, id).toBeGreaterThan(a.tokensDeSistema);
    }
  });

  it('cada agente recebe só a própria ficha', () => {
    for (const [id, , nova, agente] of VERSOES) {
      const sistema = versao(id, nova).sistema;
      expect(sistema.match(/A SUA FICHA NA EQUIPE DA IMOVA/g), id).toHaveLength(1);
      for (const outro of AGENTES_DA_EQUIPE) {
        const funcao = `Função: ${FICHAS_DOS_AGENTES[outro].funcao}.`;
        if (outro === agente) expect(sistema, id).toContain(funcao);
        else expect(sistema, `${id} não leva a ficha de ${outro}`).not.toContain(funcao);
      }
    }
  });
});

describe('atendente-imova@v12: onde a ficha do Corretor entra', () => {
  const ficha = blocoDaFicha('corretor');
  const base = montarBaseV2(BASE_DO_ENSAIO_V5);

  it('sem vantagens: as regras fixas, a ficha e a base do dia, nessa ordem', () => {
    const v11 = montarSistemaV11(BASE_DO_ENSAIO_V5).sistema;
    const v12 = montarSistemaV12(BASE_DO_ENSAIO_V5).sistema;
    expect(v11).toBe(`${sistemaSemVantagens}\n\n${base}`);
    expect(v12).toBe(`${sistemaSemVantagens}\n\n${ficha}\n\n${base}`);
  });

  it('com vantagens: o bloco das vantagens continua no fim, depois da base', () => {
    const caso = casosDaBateria(['V01'])[0]!;
    // As vantagens do V01, no código de um imóvel que está na base do ensaio.
    const doV01 = (caso.vantagens as Record<string, unknown>)['TE0001_IMOVA'];
    const vantagens = lerVantagensDoBanco({ IM0003: doV01 });
    const opcoes = { hoje: caso.agora.slice(0, 10) };
    const daV11 = montarSistemaV11(BASE_DO_ENSAIO_V5, vantagens, opcoes);
    const daV12 = montarSistemaV12(BASE_DO_ENSAIO_V5, vantagens, opcoes);
    expect(daV11.bloco.texto).not.toBe('');
    expect(daV12.bloco).toEqual(daV11.bloco);
    expect(daV12.sistema).toBe(
      `${sistemaComVantagens}\n\n${ficha}\n\n${base}\n\n${daV11.bloco.texto}`,
    );
  });

  it('o sistema fixo da v12 é o da v11 com a ficha, e a montagem passa na auditoria', () => {
    expect(atendenteImovaV12.sistema).toBe(`${atendenteImovaV11.sistema}\n\n${ficha}`);
    expect(varrerMontagem(montarSistemaV12(BASE_DO_ENSAIO_V5).sistema)).toEqual([]);
  });
});
