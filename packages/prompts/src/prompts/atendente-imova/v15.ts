/**
 * `atendente-imova@v15` (17/12/2026): a v14 com mais independência e o lead mais quente.
 *
 * Pedido do usuário: "quero deixar a IA ainda mais autônoma e cada vez deixando os leads
 * mais quentes. Hoje a IA está bastante dependente da gente pelos avisos [...]. Quero que a
 * IA a partir de agora responda com mais independência". Escolhas dele no mesmo dia:
 * negociação (proposta e desconto) continua com os admins; a IA passa a puxar o próximo
 * passo, a oferecer imóvel parecido e a chamar de novo quem esfriou (este último é da
 * retomada, não daqui).
 *
 * O que muda em relação à v14, só trocando trechos das regras:
 * - OS DETALHES DO ANÚNCIO (bloco novo): a linha "Detalhes do anúncio" de IMÓVEIS (a ficha
 *   que a equipe preenche no "Novo anúncio", 17/12/2026) vale como fato escrito. Forma de
 *   pagamento, documentação e os outros fatos escritos ali são respondidos sem pedir decisão.
 *   Em 10 a 17/12, 19 decisões pedidas; quase todas eram desses fatos (financiamento,
 *   certidão, frente para a rua, metragem, localização).
 * - O AVISO DE DECISÃO: pagamento só é decisão quando não está escrito. Proposta e desconto
 *   continuam decisão.
 * - O PRÓXIMO PASSO (bloco novo): toda resposta termina com um passo à frente (convite para
 *   conhecer o imóvel ou uma pergunta que ajuda a fechar), menos na despedida, no "vou
 *   verificar" da decisão e na passagem.
 * - O IMÓVEL PARECIDO (bloco novo): o imóvel não serve ou não está disponível, a IA
 *   oferece um da lista que combine com o que ele disse.
 * - O QUE O CLIENTE BUSCA: "não faça perguntas só para descobrir o perfil" vira "sem
 *   interrogatório", porque a pergunta do próximo passo existe.
 *
 * As trocas valem só nas regras (antes do CADERNO): uma nota do caderno com o mesmo trecho
 * não derruba a montagem. Entrada, saída, ferramentas, mensagem, ficha e exemplos são os da
 * v14. Voltar à v14 é trocar o número em `VIGENTES` e o import do worker
 * (`apps/workers/src/ia/atendente.ts`).
 */
import { definirPrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda } from './v13';
import { type SaidaDoAtendenteV14, atendenteImovaV14, montarSistemaV14 } from './v14';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

/** Onde começa a base da Imova: as trocas da v15 só valem antes daqui. */
const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';

export const DE_GENTE_NA_V14 =
  '- Contrato, documentação ou financiamento em detalhe, quando o caderno não responde.';
export const DE_GENTE_NA_V15 =
  '- Contrato, documentação ou financiamento em detalhe, quando nem o caderno nem os Detalhes do\n  anúncio respondem.';

export const PAGAMENTO_NA_V14 =
  '- Pergunta de financiamento, FGTS, entrada, parcelas, permuta ou outra forma de pagamento.';
export const PAGAMENTO_NA_V15 = `- Pergunta de financiamento, FGTS, entrada, parcelas, permuta ou outra forma de pagamento
  que não está escrita nos Detalhes do anúncio nem no CADERNO. Escrita, responda com ela.`;

export const FORA_DA_LISTA_NA_V14 =
  '- Perguntou algo do imóvel que não está na lista nem na descrição: diga que vai verificar';
export const FORA_DA_LISTA_NA_V15 =
  '- Perguntou algo do imóvel que não está na lista, na descrição nem nos Detalhes do anúncio:\n  diga que vai verificar';

export const PERFIL_NA_V14 = 'faça perguntas só para descobrir o perfil dele: use o que ele já disse.';
export const PERFIL_NA_V15 =
  'faça interrogatório: use o que ele já disse; a pergunta de O PRÓXIMO PASSO é uma só.';

export const JEITO_DE_FALAR = 'JEITO DE FALAR:';

/** Os três blocos novos, antes de JEITO DE FALAR. */
export const BLOCOS_NOVOS_DA_V15 = `OS DETALHES DO ANÚNCIO:
- Em IMÓVEIS, a linha "Detalhes do anúncio" é o que a equipe preencheu sobre o imóvel:
  formas de pagamento aceitas, documentação, se é murado, posição do sol, o que tem perto,
  garantia do aluguel e outros. Vale como fato escrito, igual à descrição: responda com
  ela, com as suas palavras, sem pedir decisão.
- "Formas de pagamento aceitas" diz quais formas o proprietário aceita (à vista,
  financiamento, FGTS, permuta, parcelamento direto). Não diz taxa, prazo, entrada, número de
  parcelas nem aprovação de crédito: isso continua não escrito.
- O que estiver marcado "passe a conversa para a equipe": não fale do assunto; diga que vai
  verificar e passe (acao = passar_para_corretor).
- "Visitas" e "Livre para entrar em" servem para combinar a visita e a mudança; não conte
  ao cliente com quem fica a chave.
- O que não está nesta linha nem no resto da lista continua não escrito: siga OS DADOS DO
  IMÓVEL e O AVISO DE DECISÃO.

O PRÓXIMO PASSO (o cliente cada vez mais perto de fechar):
Depois de responder o que ele perguntou, termine com UM passo à frente, numa frase curta:
1. Ele mostrou interesse num imóvel (pediu detalhes, fotos, valor, localização) e ainda não
   tem visita: convide para conhecer o imóvel, do jeito que o caderno manda.
2. Já convidou nesta conversa, ou ainda não cabe convidar: uma pergunta que ajude a fechar e
   que ele ainda não respondeu, como se é para morar ou investir, para quando pretende
   comprar ou se mudar, ou como pretende pagar.
Uma coisa só por mensagem, e nunca a mesma que ele deixou sem resposta (escolha outra ou
só responda). Sem passo à frente quando: ele se despediu, disse que vai pensar ou que
retorna depois (despeça-se com simpatia e deixe a porta aberta); a mensagem é a de O AVISO
DE DECISÃO; você está passando a conversa; ou ele pediu para não ser incomodado.

O IMÓVEL PARECIDO:
Quando o imóvel de que ele fala não serve (ele disse que o valor passa do que pode, que é
grande ou pequeno demais, que quer outro bairro ou outro tipo) ou não está disponível,
ofereça UM outro de IMÓVEIS que combine com o que ele disse (tipo, compra ou aluguel, faixa
de valor, cidade ou bairro) e que esteja disponível, com uma frase do porquê serve a ele, e
pergunte se quer saber mais. Só o que está na lista: nunca invente imóvel, valor ou
detalhe. Sem nenhum que combine, diga que no momento não tem um assim. Não ofereça de novo
o que ele já recusou.

JEITO DE FALAR:`;

/** As trocas da v15, em ordem; cada trecho aparece uma vez nas regras da v14. */
export const TROCAS_DA_V15: readonly (readonly [string, string])[] = [
  [DE_GENTE_NA_V14, DE_GENTE_NA_V15],
  [PAGAMENTO_NA_V14, PAGAMENTO_NA_V15],
  [FORA_DA_LISTA_NA_V14, FORA_DA_LISTA_NA_V15],
  [PERFIL_NA_V14, PERFIL_NA_V15],
  [JEITO_DE_FALAR, BLOCOS_NOVOS_DA_V15],
];

/** As regras da v15 a partir de um sistema da v14 (com ou sem a base no fim). */
export function comMaisIndependencia(sistemaDaV14: string): string {
  const corte = sistemaDaV14.indexOf(INICIO_DA_BASE);
  const regras = corte === -1 ? sistemaDaV14 : sistemaDaV14.slice(0, corte);
  const resto = corte === -1 ? '' : sistemaDaV14.slice(corte);
  const novas = TROCAS_DA_V15.reduce((texto, [de, para]) => trocarUmaVez(texto, de, para), regras);
  return `${novas}${resto}`;
}

/** O bloco de sistema de uma chamada da v15: o da v14, com as regras novas. */
export function montarSistemaV15(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV14 = montarSistemaV14(base, fotos, vantagens, opcoes);
  return { ...daV14, sistema: comMaisIndependencia(daV14.sistema) };
}

/** Só o texto de `montarSistemaV15`. */
export function sistemaComBaseV15(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV15(base, fotos, vantagens, opcoes).sistema;
}

const { tokensDeSistema: _contadoDeNovo, ...daV14 } = atendenteImovaV14;

export const atendenteImovaV15 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV14>({
  ...daV14,
  versao: 15,
  sistema: comMaisIndependencia(atendenteImovaV14.sistema),
  exemplos: atendenteImovaV14.exemplos,
});
