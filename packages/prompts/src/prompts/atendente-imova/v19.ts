/**
 * `atendente-imova@v19` (21/12/2026): a v18 com as fotos resumidas e o "tá caro".
 *
 * Pedido do dono (21/12/2026, "Pode montar a v19 com fotos resumidas e o 'tá caro'"), depois
 * do que a Avaliadora juntou de 06/11 a 20/12 (91 dias de atendimento avaliados, 35 clientes
 * que esquentaram):
 *
 * - AS FOTOS RESUMIDAS. As 9 fotos de Pipa, uma atrás da outra, esfriavam: em 8 das 9
 *   avaliações de "tom" desde 13/12 o cliente sumiu depois do álbum, e depois de 5 fotos ou
 *   mais 62% responderam em 24 horas, contra 77% depois de só texto. Agora vão primeiro as 3
 *   principais (as primeiras do anúncio, na ordem da tela de Anúncios) e, se ele pedir mais,
 *   as outras; o imóvel com até 4 fotos vai inteiro. A saída ganha `fotosQuais`
 *   ("principais" ou "outras"), e quem corta é o worker, com `fotosDaVez`.
 * - QUANDO ELE ACHA CARO. Em 3 dos 7 atendimentos em que o interesse caiu, o cliente disse
 *   que o valor estava alto e a IA pediu e-mail, falou de financiamento ou ofereceu levar
 *   proposta ao proprietário; a Avaliadora pediu, nas três, reconhecer e perguntar quanto
 *   cabe no orçamento. Agora: reconhece numa frase, diz a opção mais em conta que ele ainda
 *   não ouviu e pergunta quanto ele pensa investir. Vale sobre a nota 4 (b) do caderno
 *   ("sem pergunta" e o argumento de valor) e sobre o momento do e-mail da nota 11.
 *
 * Entrada, ferramentas, mensagem e ficha são os da v18; os exemplos ganham `fotosQuais`.
 * Voltar à v18 é trocar o número em `VIGENTES` e o import do worker
 * (`apps/workers/src/ia/atendente.ts`); a v18 manda o álbum inteiro de novo.
 */
import { z } from 'zod';

import { definirPrompt, type ExemploDePrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda, blocoDasFotos } from './v13';
import { DE_NOVO_NA_V14, UMA_VEZ_SO_NA_V13, saidaDoAtendenteV14 } from './v14';
import { atendenteImovaV18, montarSistemaV18 } from './v18';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

/** Quantas fotos vão primeiro: as principais, as primeiras do anúncio. */
export const FOTOS_PRINCIPAIS = 3;
/** O anúncio com até tantas fotos vai inteiro de uma vez (cortar sobraria uma só). */
export const FOTOS_DE_UMA_VEZ_ATE = 4;

export const QUAIS_FOTOS = ['principais', 'outras'] as const;
export type QuaisFotos = (typeof QUAIS_FOTOS)[number];

/**
 * As fotos que vão desta vez, na ordem do anúncio: as principais (as primeiras) ou as
 * outras (as que faltam). Até `FOTOS_DE_UMA_VEZ_ATE`, todas. Sem a escolha, as principais.
 */
export function fotosDaVez<T>(todas: readonly T[], quais: QuaisFotos | null): readonly T[] {
  if (todas.length <= FOTOS_DE_UMA_VEZ_ATE) return todas;
  return quais === 'outras' ? todas.slice(FOTOS_PRINCIPAIS) : todas.slice(0, FOTOS_PRINCIPAIS);
}

const fotosQuais = z
  .enum(QUAIS_FOTOS)
  .nullable()
  .describe(
    'Com `fotosDoImovel`: "principais" na primeira vez das fotos desse imóvel na conversa (ou quando ele pede de novo as que já recebeu); "outras" quando ele já recebeu as principais e quer mais. Sem fotos, null.',
  );

const saida = saidaDoAtendenteV14.extend({ fotosQuais });
export type SaidaDoAtendenteV19 = z.infer<typeof saida>;

/** A linha de cada imóvel liberado, agora com quantas fotos o anúncio tem. */
function linhaDasFotosV19(f: FotosQueAIaManda): string {
  const quantas = `${f.quantas} ${f.quantas === 1 ? 'foto' : 'fotos'}`;
  return f.fotos_de.toUpperCase() === f.codigo.toUpperCase()
    ? `- ${f.codigo} (${quantas})`
    : `- ${f.codigo} (vão as fotos do ${f.fotos_de}, ${quantas})`;
}

/** O bloco AS FOTOS DO IMÓVEL até a v18 (o da v13 com as fotos de novo da v14). */
export function blocoDasFotosAteAV18(fotos: readonly FotosQueAIaManda[]): string {
  return trocarUmaVez(blocoDasFotos(fotos), UMA_VEZ_SO_NA_V13, DE_NOVO_NA_V14);
}

/** O bloco AS FOTOS DO IMÓVEL da v19: as principais primeiro, as outras se ele pedir. */
export function blocoDasFotosV19(fotos: readonly FotosQueAIaManda[]): string {
  const lista = fotos.length === 0 ? '- nenhum por enquanto' : fotos.map(linhaDasFotosV19).join('\n');
  return `AS FOTOS DO IMÓVEL (acao = responder):
Destes imóveis você pode mandar as fotos do anúncio quando o cliente pedir (entre parênteses,
quantas fotos o anúncio tem):
${lista}
Ele pediu fotos ou imagens de um deles: ponha o código em \`fotosDoImovel\`, exatamente como
está na lista, e na \`mensagem\` responda o que mais ele perguntou, pelas outras regras e pelo
caderno. O sistema manda as fotos logo depois da sua mensagem, uma por uma, sem legenda, e
nunca todas de uma vez: primeiro vão as ${FOTOS_PRINCIPAIS} principais (as primeiras do anúncio); as outras,
só se ele pedir. O imóvel com até ${FOTOS_DE_UMA_VEZ_ATE} fotos vai inteiro. Em \`fotosQuais\`:
- "principais": é a primeira vez que vão as fotos dele nesta conversa, ou ele pede de novo
  as que já recebeu. Diga numa frase curta que seguem algumas fotos e que tem mais, se ele
  quiser ver, sem descrevê-las. Ex.: "Claro! Seguem algumas fotos do terreno; tenho mais, se
  quiser ver." Com até ${FOTOS_DE_UMA_VEZ_ATE} fotos, diga só que seguem as fotos.
- "outras": ele já recebeu as principais nesta conversa e quer mais ("tem mais fotos?",
  "manda as outras", ou aceitou a sua oferta de mais). Vão as que faltam: diga numa frase
  curta que seguem as outras fotos.
Ele já recebeu todas as fotos do anúncio e pede mais: diga que essas são as fotos que temos
dele (\`fotosDoImovel\` = null); foto que o anúncio não tem, siga o caderno. Nunca diga que vai
verificar as fotos de um imóvel da lista.
Cada foto que você mandou aparece na conversa como "[foto do anúncio ... que você mandou]".
Se ele pedir de novo as fotos que você já mandou ("não abriram", "manda de novo"), mande de
novo, com "principais", e diga numa frase curta que seguem as fotos, sem dizer quando elas
foram.
Se ele pedir as de um imóvel que usa as mesmas fotos que já foram, \`fotosDoImovel\` = null e
siga o caderno.
Imóvel fora da lista, ou vídeo: \`fotosDoImovel\` = null e siga o caderno. Sem fotos,
\`fotosQuais\` = null.`;
}

/** O bloco novo da v19, logo antes de O PREÇO QUE O CLIENTE COMPARA. */
export const QUANDO_ELE_ACHA_CARO = `QUANDO ELE ACHA CARO (acao = responder):
Vale quando ele reage ao preço já dito sem citar o preço de outro imóvel e sem dizer um valor
para este: "tá caro", "achei caro", "esse valor tá alto", "acima do que posso pagar", "fora do
meu orçamento", "puxado". Citou o m² ou o preço de outro imóvel, mesmo junto do "tá caro":
vale só O PREÇO QUE O CLIENTE COMPARA, inteiro, e nada deste bloco. Disse um valor para este
("pago 250 mil", "faz por 300?"): O AVISO DE DECISÃO.
- Comece reconhecendo, numa frase curta, sem se desculpar ("Entendo."). Não defenda o preço,
  não dê argumento de valor e não fale de financiamento, proposta, desconto ou condição de
  pagamento que ele não perguntou.
- Ele ainda não disse quanto pode investir: termine com UMA pergunta sobre isso, leve e com o
  motivo ("Quanto você pensa em investir? Assim vejo o que se encaixa melhor pra você.").
- Antes dessa pergunta, a opção mais em conta: ele ouviu o preço de um imóvel e o mesmo lugar
  tem um lote ou uma unidade mais barata que ele ainda não ouviu? Diga a mais barata, numa
  frase, com o tamanho e o valor ("Se quiser algo menor no mesmo lugar, o lote de 1.072 m² sai
  por R$ 268.000."). Sem isso no mesmo lugar, O IMÓVEL PARECIDO que serve ao que ele busca, se
  houver. Ele já ouviu a faixa toda ("de R$ 268.000 a R$ 618.750"): só a pergunta.
- Ele já disse quanto pode investir, agora ou antes nesta conversa: não pergunte de novo.
  Ofereça a opção da lista que cabe nesse valor e que ele ainda não ouviu (O IMÓVEL
  PARECIDO); sem nenhuma, diga que no momento não temos nessa faixa e ofereça anotar o que
  ele procura para avisar quando entrar (nota 4 e do CADERNO).
- Nesta mensagem: sem convite de e-mail, sem oferecer levar proposta ao proprietário, sem
  vantagem de mercado e sem convite para visita.
- A resposta dele é um valor: se é o quanto ele pode investir, siga o ponto de cima; se é uma
  oferta por este imóvel ("dou 250 mil nele"), é proposta: O AVISO DE DECISÃO.
- Achou caro de novo depois disso, ou disse que não quer: é um não (nota 4 do CADERNO); não
  insista e não pergunte de novo.
Este bloco vale sobre a nota 4 (b) do CADERNO (o argumento de valor e o "sem pergunta"),
sobre o momento do e-mail da nota 11 e sobre "reação ao preço já dito" de AS VANTAGENS DE
MERCADO; não vale sobre O PREÇO QUE O CLIENTE COMPARA.

`;

const ANTES_DO_PRECO_COMPARADO = 'O PREÇO QUE O CLIENTE COMPARA (ferramenta conferir_preco_do_mercado):';
const FOTOS_NA_SAIDA = '- `fotosDoImovel`: o código do imóvel ou null (ver AS FOTOS DO IMÓVEL).';
const FOTOS_E_QUAIS_NA_SAIDA = `${FOTOS_NA_SAIDA}
- \`fotosQuais\`: "principais", "outras" ou null (ver AS FOTOS DO IMÓVEL).`;
const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';

/** As regras da v19 a partir de um sistema da v18 (com ou sem a base no fim). */
export function comAsFotosResumidasEOCaro(
  sistemaDaV18: string,
  fotos: readonly FotosQueAIaManda[],
): string {
  const corte = sistemaDaV18.indexOf(INICIO_DA_BASE);
  const regras = corte === -1 ? sistemaDaV18 : sistemaDaV18.slice(0, corte);
  const resto = corte === -1 ? '' : sistemaDaV18.slice(corte);
  const comAsFotos = trocarUmaVez(regras, blocoDasFotosAteAV18(fotos), blocoDasFotosV19(fotos));
  const comASaida = trocarUmaVez(comAsFotos, FOTOS_NA_SAIDA, FOTOS_E_QUAIS_NA_SAIDA);
  const comOCaro = trocarUmaVez(
    comASaida,
    ANTES_DO_PRECO_COMPARADO,
    `${QUANDO_ELE_ACHA_CARO}${ANTES_DO_PRECO_COMPARADO}`,
  );
  return `${comOCaro}${resto}`;
}

/** O bloco de sistema de uma chamada da v19: o da v18 com as fotos resumidas e o "tá caro". */
export function montarSistemaV19(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV18 = montarSistemaV18(base, fotos, vantagens, opcoes);
  return { ...daV18, sistema: comAsFotosResumidasEOCaro(daV18.sistema, fotos) };
}

/** Só o texto de `montarSistemaV19`. */
export function sistemaComBaseV19(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV19(base, fotos, vantagens, opcoes).sistema;
}

const FRASE_DAS_FOTOS_ATE_A_V18 = 'Seguem as fotos do terreno.';
const FRASE_DAS_FOTOS_NA_V19 = 'Seguem algumas fotos do terreno; tenho mais, se quiser ver.';

/** Os exemplos da v18 com `fotosQuais`; o das fotos diz que tem mais. */
const exemplos: readonly ExemploDePrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV19>[] =
  atendenteImovaV18.exemplos.map((e) => {
    const comFotos = e.saida.fotosDoImovel !== null;
    return {
      ...e,
      saida: {
        ...e.saida,
        mensagem: comFotos
          ? e.saida.mensagem.replace(FRASE_DAS_FOTOS_ATE_A_V18, FRASE_DAS_FOTOS_NA_V19)
          : e.saida.mensagem,
        fotosQuais: comFotos ? ('principais' as const) : null,
      },
    };
  });

const { tokensDeSistema: _contadoDeNovo, ...daV18 } = atendenteImovaV18;

export const atendenteImovaV19 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV19>({
  ...daV18,
  versao: 19,
  saida,
  sistema: comAsFotosResumidasEOCaro(atendenteImovaV18.sistema, []),
  exemplos,
});
