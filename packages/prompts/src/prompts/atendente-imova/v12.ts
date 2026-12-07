/**
 * atendente-imova@v12 (04/12/2026): a v11 com a ficha do Corretor.
 *
 * Passo 2 das funções dos agentes. O dono aprovou as 6 fichas ("Aprovo as 6") e pediu o
 * passo 2 ("Faça o passo 2 agora"): cada agente recebe só a própria ficha nas instruções. A do
 * Corretor só põe por escrito limites que ele já segue (não escreve resumo para a equipe,
 * não muda etapa, não confirma visita sozinho, nunca fala ao cliente das outras partes do
 * sistema); a bateria roda antes de valer, para provar que a resposta ao cliente não muda.
 *
 * Onde a ficha entra: logo depois das regras fixas da v11 e antes de IMÓVEIS e do caderno
 * (`montarBaseV2`) e das vantagens de mercado, que continuam no fim. A moldura não diz
 * "corretor" (nota 9 d do caderno).
 *
 * Entrada, saída, ferramentas, mensagem e exemplos são os da v11. Voltar à v11 é trocar o
 * número em `VIGENTES` e o import do worker (`apps/workers/src/ia/atendente.ts`).
 */
import { blocoDaFicha, comAFicha } from '../../fichas-dos-agentes';
import { type BaseDoAtendenteV2 } from './v2';
import {
  type SistemaDaV11,
  atendenteImovaV11,
  montarSistemaV11,
  sistemaComVantagens,
  sistemaSemVantagens,
} from './v11';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

const FICHA_DO_CORRETOR = blocoDaFicha('corretor');

/**
 * O bloco de sistema de uma chamada da v12: o da v11, com a ficha entre as regras fixas e a
 * base do dia.
 */
export function montarSistemaV12(
  base: BaseDoAtendenteV2,
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV11 = montarSistemaV11(base, vantagens, opcoes);
  const fixo = daV11.bloco.texto === '' ? sistemaSemVantagens : sistemaComVantagens;
  if (!daV11.sistema.startsWith(fixo)) {
    // Só acontece se a v11 mudar de forma; melhor parar aqui que mandar a ficha no lugar errado.
    throw new Error('atendente-imova@v12: o sistema da v11 não começa pelo texto fixo dela');
  }
  return {
    ...daV11,
    sistema: `${fixo}\n\n${FICHA_DO_CORRETOR}${daV11.sistema.slice(fixo.length)}`,
  };
}

/** Só o texto de `montarSistemaV12`. */
export function sistemaComBaseV12(
  base: BaseDoAtendenteV2,
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV12(base, vantagens, opcoes).sistema;
}

/** O sistema fixo (com as regras das vantagens) e a ficha no fim, como `montarSistemaV12`. */
export const atendenteImovaV12 = comAFicha(atendenteImovaV11, 12, 'corretor');
