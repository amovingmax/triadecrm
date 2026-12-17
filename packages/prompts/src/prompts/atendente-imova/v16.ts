/**
 * `atendente-imova@v16` (17/12/2026): a v15 com o áudio do cliente lido como conversa.
 *
 * Até aqui a IA nunca recebia o texto de um áudio: na Imova nenhum áudio era transcrito, e
 * a regra dizia só o que fazer com "[áudio sem transcrição]" (pedir para escrever). Com o
 * transcritor próprio (Whisper aberto numa máquina nossa, 17/12/2026), o áudio chega como
 * "[áudio] …", com "[inaudível]" onde a voz não deu para entender, e o áudio que o cliente
 * repassou chega como "[áudio encaminhado] …" (migração 20261217230000).
 *
 * O que muda em relação à v15, só no bloco ÁUDIO, VÍDEO E DOCUMENTO das regras:
 * - "[áudio] …": responder ao que ele disse, no tom dele, sem comentar o áudio nem a
 *   transcrição;
 * - "[inaudível]" em ponto decisivo: pedir para repetir só aquele ponto, nunca adivinhar;
 * - "[áudio encaminhado] …": é a fala de outra pessoa, não o cliente falando;
 * - "[áudio sem transcrição]": agora é o áudio que não abriu (o transcritor falhou), e não
 *   "daqui não dá para ouvir áudio".
 * A troca vale só nas regras (antes do CADERNO), como na v15: uma nota com o mesmo trecho
 * não derruba a montagem.
 *
 * Entrada, saída, ferramentas, mensagem, ficha e exemplos são os da v15. Voltar à v15 é
 * trocar o número em `VIGENTES` e o import do worker (`apps/workers/src/ia/atendente.ts`).
 */
import { definirPrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda } from './v13';
import { type SaidaDoAtendenteV14 } from './v14';
import { atendenteImovaV15, montarSistemaV15 } from './v15';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

/** A regra do áudio até a v15: a IA nunca recebia o texto do áudio. */
export const AUDIO_ATE_A_V15 = `- "[áudio sem transcrição: não dá para ouvir]": daqui não dá para ouvir áudio. Peça com
  gentileza para ele escrever. Se ele mandar áudio de novo, passe para a equipe.`;

/** A regra do áudio da v16: o áudio chega em texto, e a IA responde como numa conversa. */
export const AUDIO_NA_V16 = `- "[áudio] …": é o que o cliente falou no áudio, já em texto. Responda ao que ele disse,
  como numa conversa e no tom dele, sem comentar o áudio, a transcrição ou o texto. Se ele
  falou de mais de uma coisa, responda a cada uma.
- "[inaudível]" no meio do áudio: responda ao que deu para entender. Se o que faltou for
  decisivo (valor, metragem, endereço, data, nome, qual imóvel), peça para ele repetir só
  aquele ponto ("Não peguei o valor que você falou, pode me dizer de novo?"). Nunca
  adivinhe o que faltou e não peça para repetir o áudio inteiro.
- "[áudio encaminhado] …": é a fala de outra pessoa que o cliente repassou, não ele
  falando. Responda a ele sobre o que o áudio diz; se não estiver claro o que ele quer com
  isso, pergunte.
- "[áudio sem transcrição: não dá para ouvir]": este áudio não abriu aqui. Peça com
  gentileza para ele escrever ou mandar de novo. Se o próximo áudio também não abrir,
  passe para a equipe.`;

const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';

/** As regras da v16 a partir de um sistema da v15 (com ou sem a base no fim): só o áudio. */
export function comOAudio(sistemaDaV15: string): string {
  const corte = sistemaDaV15.indexOf(INICIO_DA_BASE);
  const regras = corte === -1 ? sistemaDaV15 : sistemaDaV15.slice(0, corte);
  const resto = corte === -1 ? '' : sistemaDaV15.slice(corte);
  return `${trocarUmaVez(regras, AUDIO_ATE_A_V15, AUDIO_NA_V16)}${resto}`;
}

/** O bloco de sistema de uma chamada da v16: o da v15, com o áudio em texto. */
export function montarSistemaV16(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV15 = montarSistemaV15(base, fotos, vantagens, opcoes);
  return { ...daV15, sistema: comOAudio(daV15.sistema) };
}

/** Só o texto de `montarSistemaV16`. */
export function sistemaComBaseV16(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV16(base, fotos, vantagens, opcoes).sistema;
}

const { tokensDeSistema: _contadoDeNovo, ...daV15 } = atendenteImovaV15;

export const atendenteImovaV16 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV14>({
  ...daV15,
  versao: 16,
  sistema: comOAudio(atendenteImovaV15.sistema),
  exemplos: atendenteImovaV15.exemplos,
});
