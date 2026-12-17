/**
 * `atendente-imova@v17` (17/12/2026): a v16 sem o código do imóvel para o cliente.
 *
 * Decisão do dono (17/12/2026, já conversada antes e repetida): a IA nunca fala o código
 * do imóvel ao lead (TE0004, AP0012…), porque ele não sabe de qual anúncio é o código.
 * Até a v16 a regra estava só no CADERNO (nota 9 c, marcada como provisória), e o texto
 * de regras ainda dizia "Oferece imóveis da lista… com o código". Agora ela é regra fixa:
 *
 * - O QUE VOCÊ RESOLVE SEM AJUDA: oferecer imóveis pelo tipo, bairro ou referência, nunca
 *   pelo código;
 * - JEITO DE FALAR: nunca escrever o código ao cliente, nem quando ele citar um ou quando
 *   aparecer na conversa; o código fica só nos campos da SAÍDA.
 *
 * A troca vale só nas regras (antes do CADERNO), como na v15 e na v16.
 *
 * Entrada, saída, ferramentas, mensagem, ficha e exemplos são os da v16. Voltar à v16 é
 * trocar o número em `VIGENTES` e o import do worker (`apps/workers/src/ia/atendente.ts`).
 */
import { definirPrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda } from './v13';
import { type SaidaDoAtendenteV14 } from './v14';
import { atendenteImovaV16, montarSistemaV16 } from './v16';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

/** A oferta até a v16: com o código. */
export const OFERTA_ATE_A_V16 =
  '- Oferece imóveis da lista que combinam (no máximo três por mensagem, com o código).';

/** A oferta da v17: pelo tipo, bairro ou referência. */
export const OFERTA_NA_V17 = `- Oferece imóveis da lista que combinam (no máximo três por mensagem), cada um pelo tipo,
  bairro ou referência, nunca pelo código.`;

/** O ponto do JEITO DE FALAR antes do qual entra a regra do código. */
const ANTES_DO_EMOJI = '- No máximo um emoji, quando cair bem.';

/** A regra do código da v17, em JEITO DE FALAR. */
export const SEM_CODIGO_NA_V17 = `- Nunca escreva para o cliente o código do imóvel (como TE0004 ou AP0012), nem quando ele
  citar um ou quando o código aparecer na conversa: ele não sabe de qual anúncio é o
  código. Fale do imóvel pelo tipo, bairro ou referência ("o terreno de frente para o mar
  em Pipa"). O código é só para os campos da SAÍDA.`;

const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';

/** As regras da v17 a partir de um sistema da v16 (com ou sem a base no fim): sem código. */
export function semOCodigo(sistemaDaV16: string): string {
  const corte = sistemaDaV16.indexOf(INICIO_DA_BASE);
  const regras = corte === -1 ? sistemaDaV16 : sistemaDaV16.slice(0, corte);
  const resto = corte === -1 ? '' : sistemaDaV16.slice(corte);
  const comAOferta = trocarUmaVez(regras, OFERTA_ATE_A_V16, OFERTA_NA_V17);
  const comARegra = trocarUmaVez(
    comAOferta,
    ANTES_DO_EMOJI,
    `${SEM_CODIGO_NA_V17}\n${ANTES_DO_EMOJI}`,
  );
  return `${comARegra}${resto}`;
}

/** O bloco de sistema de uma chamada da v17: o da v16, sem o código para o cliente. */
export function montarSistemaV17(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV16 = montarSistemaV16(base, fotos, vantagens, opcoes);
  return { ...daV16, sistema: semOCodigo(daV16.sistema) };
}

/** Só o texto de `montarSistemaV17`. */
export function sistemaComBaseV17(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV17(base, fotos, vantagens, opcoes).sistema;
}

const { tokensDeSistema: _contadoDeNovo, ...daV16 } = atendenteImovaV16;

export const atendenteImovaV17 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV14>({
  ...daV16,
  versao: 17,
  sistema: semOCodigo(atendenteImovaV16.sistema),
  exemplos: atendenteImovaV16.exemplos,
});
