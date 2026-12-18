/**
 * `atendente-imova@v18` (18/12/2026): a v17 que confere o preço que o cliente compara.
 *
 * Pedido do dono (18/12/2026), sobre "Tá caro. Outros terrenos na região custam uns R$ 940
 * o metro. É negociável?": "preciso que a IA que atenda verifique se realmente esse dado é
 * real, caso não seja, entregue uma vantagem do terreno ao lead [...] o corretor deve buscar
 * os dados pesquisados pelo cientista de dados para aquecer o lead".
 *
 * Até a v17 a regra era "não confirme nem conteste" e o pedido de desconto virava pergunta
 * aos admins ("Vou levar sua dúvida ao diretor"). Na v18:
 * - a ferramenta `conferir_preco_do_mercado` compara o m² que o cliente disse com os
 *   anúncios parecidos que o Cientista guardou para o imóvel (preco-do-mercado.ts);
 * - O PREÇO QUE O CLIENTE COMPARA: não confere ou o deste já pede menos → o dado com tato,
 *   uma vantagem (a aprovada, senão uma qualidade escrita) e o convite à proposta, sem pedir
 *   decisão; confere ou sem dados → como antes.
 *
 * A troca vale só nas regras (antes do CADERNO), como da v15 à v17. Entrada, saída, mensagem,
 * ficha e exemplos são os da v17; as ferramentas ganham a conferência. Voltar à v17 é trocar
 * o número em `VIGENTES` e o import do worker (`apps/workers/src/ia/atendente.ts`).
 */
import { definirPrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { MAX_VOLTAS_DO_ATENDENTE_V11, type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda } from './v13';
import { type SaidaDoAtendenteV14 } from './v14';
import { atendenteImovaV17, montarSistemaV17 } from './v17';
import { FERRAMENTA_CONFERIR_PRECO_DO_MERCADO, MAX_CONFERENCIAS_DE_PRECO } from './preco-do-mercado';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

/** As voltas do laço da v18: as da v11 e a conferência do preço. */
export const MAX_VOLTAS_DO_ATENDENTE_V18 = MAX_VOLTAS_DO_ATENDENTE_V11 + MAX_CONFERENCIAS_DE_PRECO;

/** O ponto de AS VANTAGENS DE MERCADO até a v17 (só existe quando o bloco das vantagens vai). */
export const COMPARACAO_ATE_A_V17 = `Perguntou se o preço está acima ou
  abaixo do mercado, ou citou o m² ou o preço de outro imóvel: não confirme nem conteste;
  responda com a vantagem do sinal, se houver, ou peça a decisão (pergunta).`;

/** O mesmo ponto na v18. */
export const COMPARACAO_NA_V18 = `Perguntou se o preço está acima ou
  abaixo do mercado, ou citou o m² ou o preço de outro imóvel: siga O PREÇO QUE O CLIENTE
  COMPARA.`;

/** O bloco novo da v18, logo antes de O AVISO DE DECISÃO. */
export const PRECO_QUE_O_CLIENTE_COMPARA = `O PREÇO QUE O CLIENTE COMPARA (ferramenta conferir_preco_do_mercado):
Quando o cliente compara o preço com o de outros imóveis dizendo um número ("outros
terrenos na região estão a R$ 940 o m²", "vi parecido por 150 o metro"), confira antes de
responder: chame conferir_preco_do_mercado com o código do imóvel de que falam e o m² que
ELE disse (disse o preço total e a área: divida; sem número, não chame e siga O AVISO DE
DECISÃO). Ela compara com os anúncios parecidos da mesma região que a Imova acompanha.
Depois, conforme o veredito:
- NÃO CONFERE: nunca diga que ele está errado, nem conteste o número dele, nem diga
  "não é verdade". Mostre, com tato e com as suas palavras, o que os anúncios mostram
  ("Pelos anúncios de terrenos parecidos da região que acompanhamos, quase todos pedem bem
  mais que R$ 250 o m², que é o que este pede."). Na frase seguinte, deixe o imóvel mais
  interessante: a vantagem dele em VANTAGENS DE MERCADO para "achou caro" ou "viu mais
  barato", se houver; senão, uma qualidade forte escrita em IMÓVEIS ou no CADERNO, de
  preferência a que serve ao que ele busca. Essa qualidade não é onde ele fica (rua,
  parque, bairro, distância, vizinhança): a localização só entra quando ele pergunta onde
  fica. Nunca repita uma qualidade que a conversa já trouxe. Feche com um passo só: se ele tiver um valor em
  mente, você leva ao proprietário. Aqui você NÃO pede decisão (\`decisao\` = null): o
  desconto sem valor espera ele dizer um valor.
- O DESTE JÁ PEDE MENOS: o m² deste imóvel já é menor que o que ele disse dos outros. Diga
  com naturalidade ("Este sai a R$ 250 o m², menos do que isso."), e siga como no NÃO CONFERE.
- CONFERE: há parecidos nessa faixa. Não confirme nem conteste o preço do outro; conte a
  vantagem ou uma qualidade forte deste imóvel (a mesma regra da localização), se houver, e, se ele pediu desconto, siga O
  AVISO DE DECISÃO.
- SEM DADOS: não confirme nem conteste; a vantagem do sinal, se houver, ou O AVISO DE DECISÃO.
Os números só como a ferramenta deu: o m² deste imóvel, quantos parecidos ("quase todos",
"a maioria", "só 1 de 31") e quanto a metade pede. São preços pedidos ("pedem",
"anunciados", "que acompanhamos"), nunca de venda. Valem as proibições de AS VANTAGENS DE
MERCADO: nunca "vale", "valor de mercado", "preço justo", "abaixo do mercado", "o mais
barato", "nenhum outro". Nunca diga que conferiu, nem "ferramenta", "sistema", "veredito",
nome de portal ou de outra imobiliária. A conferência também não vai na mesma mensagem que
diz o preço pela primeira vez. No \`motivo\`, escreva "Preço conferido:", o código e o
veredito. Este bloco vale sobre o "Nunca ... em proposta, desconto" de AS VANTAGENS DE
MERCADO e sobre O AVISO DE DECISÃO no pedido de desconto sem valor que vem junto com o
preço de outros imóveis. Proposta com valor ("faço 300 mil") continua em O AVISO DE DECISÃO.

`;

const ANTES_DO_AVISO = 'O AVISO DE DECISÃO (acao = responder):';
const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';

/** As regras da v18 a partir de um sistema da v17 (com ou sem a base no fim). */
export function comOPrecoConferido(sistemaDaV17: string): string {
  const corte = sistemaDaV17.indexOf(INICIO_DA_BASE);
  const regras = corte === -1 ? sistemaDaV17 : sistemaDaV17.slice(0, corte);
  const resto = corte === -1 ? '' : sistemaDaV17.slice(corte);
  // O ponto das vantagens só existe quando o bloco das vantagens vai no sistema.
  const comAComparacao = regras.includes(COMPARACAO_ATE_A_V17)
    ? trocarUmaVez(regras, COMPARACAO_ATE_A_V17, COMPARACAO_NA_V18)
    : regras;
  const comOBloco = trocarUmaVez(
    comAComparacao,
    ANTES_DO_AVISO,
    `${PRECO_QUE_O_CLIENTE_COMPARA}${ANTES_DO_AVISO}`,
  );
  return `${comOBloco}${resto}`;
}

/** O bloco de sistema de uma chamada da v18: o da v17 com o preço que o cliente compara. */
export function montarSistemaV18(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV17 = montarSistemaV17(base, fotos, vantagens, opcoes);
  return { ...daV17, sistema: comOPrecoConferido(daV17.sistema) };
}

/** Só o texto de `montarSistemaV18`. */
export function sistemaComBaseV18(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV18(base, fotos, vantagens, opcoes).sistema;
}

const { tokensDeSistema: _contadoDeNovo, ...daV17 } = atendenteImovaV17;

export const atendenteImovaV18 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV14>({
  ...daV17,
  versao: 18,
  sistema: comOPrecoConferido(atendenteImovaV17.sistema),
  ferramentas: [...(atendenteImovaV17.ferramentas ?? []), FERRAMENTA_CONFERIR_PRECO_DO_MERCADO],
  exemplos: atendenteImovaV17.exemplos,
});
