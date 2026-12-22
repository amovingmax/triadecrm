/**
 * `atendente-imova@v20` (22/12/2026): a v19 com o álbum de Pipa inteiro de novo.
 *
 * Pedido do dono (22/12/2026): "Quero que volte a mandar as fotos do terreno da pipa igual
 * antes". Na 1ª resposta real da v19 com fotos (21/12, 18h36), o cliente aceitou a planta de
 * Pipa e recebeu 3 fotos com "Tenho mais, se quiser ver".
 *
 * - O anúncio de `ANUNCIOS_COM_O_ALBUM_INTEIRO` manda todas as fotos de uma vez, como até a
 *   v18, e a IA não diz que são algumas nem que tem mais. Hoje é só o TE0007, de onde saem as
 *   fotos dos três códigos de Pipa (TE0005_IMOVA, TE0007 e TE0008).
 * - Os outros imóveis seguem a v19: as 3 principais primeiro, as outras se ele pedir.
 * - Quem recebeu só 3 de Pipa pela v19 e pede mais recebe as que faltam ("outras").
 *
 * O resto (entrada, saída, ferramentas, o "tá caro") é o da v19. Voltar à v19 é trocar o
 * número em `VIGENTES` e o import do worker (`apps/workers/src/ia/atendente.ts`).
 */
import { definirPrompt, type ExemploDePrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda } from './v13';
import {
  FOTOS_DE_UMA_VEZ_ATE,
  FOTOS_PRINCIPAIS,
  type QuaisFotos,
  type SaidaDoAtendenteV19,
  atendenteImovaV19,
  blocoDasFotosV19,
  fotosDaVez,
  montarSistemaV19,
} from './v19';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

export type SaidaDoAtendenteV20 = SaidaDoAtendenteV19;

/** Os anúncios que mandam o álbum inteiro, pelo código de quem são as fotos. */
export const ANUNCIOS_COM_O_ALBUM_INTEIRO: readonly string[] = ['TE0007'];

export function mandaOAlbumInteiro(fotosDe: string): boolean {
  return ANUNCIOS_COM_O_ALBUM_INTEIRO.includes(fotosDe.trim().toUpperCase());
}

/**
 * As fotos que vão desta vez. O álbum inteiro vai todo, na ordem do anúncio; "outras" ainda
 * manda só as que faltam, para quem recebeu as 3 principais pela v19. Os outros anúncios
 * seguem `fotosDaVez`.
 */
export function fotosQueVao<T>(
  todas: readonly T[],
  quais: QuaisFotos | null,
  fotosDe: string,
): readonly T[] {
  if (mandaOAlbumInteiro(fotosDe) && quais !== 'outras') return todas;
  return fotosDaVez(todas, quais);
}

export const MARCA_DO_ALBUM_INTEIRO = 'vão todas de uma vez, não sobra nenhuma';

const COMO_VAO_NA_V19 = `caderno. O sistema manda as fotos logo depois da sua mensagem, uma por uma, sem legenda, e
nunca todas de uma vez: primeiro vão as ${FOTOS_PRINCIPAIS} principais (as primeiras do anúncio); as outras,
só se ele pedir. O imóvel com até ${FOTOS_DE_UMA_VEZ_ATE} fotos vai inteiro. Em \`fotosQuais\`:`;
const COMO_VAO_NA_V20 = `caderno. O sistema manda as fotos logo depois da sua mensagem, uma por uma, sem legenda. O
imóvel marcado "${MARCA_DO_ALBUM_INTEIRO}", ou com até ${FOTOS_DE_UMA_VEZ_ATE} fotos,
vai inteiro. Dos outros, primeiro vão as ${FOTOS_PRINCIPAIS} principais (as primeiras do anúncio); as outras, só
se ele pedir. Em \`fotosQuais\`:`;

/**
 * A frase que acompanha as fotos. Na 1ª bateria da v20 (22/12/2026) o exemplo da v19 ("Seguem
 * algumas fotos do terreno; tenho mais") ainda valia para Pipa em 3 de 6 respostas: os dois
 * casos ficam separados, e o exemplo de "tenho mais" passa a ser o de uma casa.
 */
const A_FRASE_NA_V19 = `Diga numa frase curta que seguem algumas fotos e que tem mais, se ele
  quiser ver, sem descrevê-las. Ex.: "Claro! Seguem algumas fotos do terreno; tenho mais, se
  quiser ver." Com até ${FOTOS_DE_UMA_VEZ_ATE} fotos, diga só que seguem as fotos.`;
const A_FRASE_NA_V20 = `Diga numa frase curta, sem descrevê-las, conforme o imóvel:
  - o que vai inteiro (todos os terrenos de Pipa): só que seguem as fotos. Ex.: "Claro! Seguem
    as fotos do terreno." Ele recebe todas nesta resposta: nunca diga "algumas fotos", "tenho
    mais" nem "se quiser ver mais".
  - os outros: que seguem algumas fotos e que tem mais, se ele quiser ver. Ex.: "Claro! Seguem
    algumas fotos da casa; tenho mais, se quiser ver."`;

const AS_OUTRAS_NA_V19 = `Vão as que faltam: diga numa frase
  curta que seguem as outras fotos.`;
const AS_OUTRAS_NA_V20 = `${AS_OUTRAS_NA_V19} No imóvel que vai inteiro, só quando ele recebeu
  nesta conversa menos fotos do que o anúncio tem.`;

/** O bloco AS FOTOS DO IMÓVEL da v20: o da v19 com o álbum inteiro marcado na lista. */
export function blocoDasFotosV20(fotos: readonly FotosQueAIaManda[]): string {
  let bloco = trocarUmaVez(blocoDasFotosV19(fotos), COMO_VAO_NA_V19, COMO_VAO_NA_V20);
  bloco = trocarUmaVez(bloco, A_FRASE_NA_V19, A_FRASE_NA_V20);
  bloco = trocarUmaVez(bloco, AS_OUTRAS_NA_V19, AS_OUTRAS_NA_V20);
  const inteiros = new Set(
    fotos.filter((f) => mandaOAlbumInteiro(f.fotos_de)).map((f) => f.codigo),
  );
  // Só as linhas da lista: "- TE0007 (9 fotos)" ganham a marca no fim dos parênteses.
  return bloco
    .split('\n')
    .map((linha) => {
      const codigo = /^- (\S+) \(.*fotos?\)$/.exec(linha)?.[1];
      return codigo !== undefined && inteiros.has(codigo)
        ? `${linha.slice(0, -1)}, ${MARCA_DO_ALBUM_INTEIRO})`
        : linha;
    })
    .join('\n');
}

const INICIO_DA_BASE = '\n\nCADERNO DA IMOVA (';

/** As regras da v20 a partir de um sistema da v19 (com ou sem a base no fim). */
export function comOAlbumInteiro(
  sistemaDaV19: string,
  fotos: readonly FotosQueAIaManda[],
): string {
  const corte = sistemaDaV19.indexOf(INICIO_DA_BASE);
  const regras = corte === -1 ? sistemaDaV19 : sistemaDaV19.slice(0, corte);
  const resto = corte === -1 ? '' : sistemaDaV19.slice(corte);
  return `${trocarUmaVez(regras, blocoDasFotosV19(fotos), blocoDasFotosV20(fotos))}${resto}`;
}

/** O bloco de sistema de uma chamada da v20: o da v19 com o álbum inteiro marcado. */
export function montarSistemaV20(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV19 = montarSistemaV19(base, fotos, vantagens, opcoes);
  return { ...daV19, sistema: comOAlbumInteiro(daV19.sistema, fotos) };
}

/** Só o texto de `montarSistemaV20`. */
export function sistemaComBaseV20(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV20(base, fotos, vantagens, opcoes).sistema;
}

/** O exemplo das fotos é de Pipa: volta a dizer que seguem as fotos, sem "tenho mais". */
const exemplos: readonly ExemploDePrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV20>[] =
  atendenteImovaV19.exemplos.map((e) => ({
    ...e,
    saida: {
      ...e.saida,
      mensagem: e.saida.mensagem.replace(
        'Seguem algumas fotos do terreno; tenho mais, se quiser ver.',
        'Seguem as fotos do terreno.',
      ),
    },
  }));

const { tokensDeSistema: _contadoDeNovo, ...daV19 } = atendenteImovaV19;

export const atendenteImovaV20 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV20>({
  ...daV19,
  versao: 20,
  sistema: comOAlbumInteiro(atendenteImovaV19.sistema, []),
  exemplos,
});
