/**
 * `atendente-imova@v14` (14/12/2026): a v13 com as fotos que vão de novo quando o cliente
 * pede de novo.
 *
 * Primeira resposta real depois do tom novo (14/12/2026 17h12): um cliente que recebeu as
 * fotos do terreno de Pipa no dia 10 voltou pelo anúncio com "Quero ver fotos e valores", e
 * a IA respondeu "As fotos você já recebeu no dia 10". O dono pediu que a IA mande de novo
 * quando o cliente pedir as fotos de novo, mesmo que já tenham ido antes.
 *
 * O que muda em relação à v13, só no bloco AS FOTOS DO IMÓVEL e na descrição do campo:
 * - Pediu de novo as fotos que já foram: `fotosDoImovel` com o código outra vez, e a frase
 *   curta de que seguem, sem dizer quando foram.
 * - Pediu as de um imóvel que usa as mesmas fotos que já foram (o TE0008 depois do TE0007):
 *   continua `fotosDoImovel` = null e o caderno (são as mesmas, só muda a metragem).
 * O banco deixa de recusar o segundo álbum na conversa (migração 20261214190000); continua
 * um álbum por mensagem do cliente.
 *
 * Entrada, ferramentas, mensagem, ficha e exemplos são os da v13. Voltar à v13 é trocar o
 * número em `VIGENTES` e o import do worker (`apps/workers/src/ia/atendente.ts`).
 */
import { z } from 'zod';

import { definirPrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { saidaDoAtendenteV10 } from './v10';
import { type SistemaDaV11 } from './v11';
import { type FotosQueAIaManda, atendenteImovaV13, montarSistemaV13 } from './v13';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

/** A regra da v13: as fotos de um anúncio iam uma vez só na conversa. */
export const UMA_VEZ_SO_NA_V13 = `As fotos de um anúncio vão uma vez só na conversa: se ele pedir de novo, ou pedir as de um
imóvel que usa as mesmas fotos, \`fotosDoImovel\` = null e siga o caderno.`;

/** A regra da v14: pediu de novo, vão de novo; o outro imóvel com as mesmas fotos, não. */
export const DE_NOVO_NA_V14 = `Se ele pedir de novo as fotos que você já mandou, mande de novo: ponha o código outra vez em
\`fotosDoImovel\` e diga numa frase curta que seguem as fotos, sem dizer quando elas foram.
Se ele pedir as de um imóvel que usa as mesmas fotos que já foram, \`fotosDoImovel\` = null e
siga o caderno.`;

const fotosDoImovel = z
  .string()
  .min(1)
  .nullable()
  .describe(
    'Só quando o cliente pede fotos de um imóvel de AS FOTOS DO IMÓVEL (também quando pede de novo as que já foram): o código dele, exatamente como está na lista. Senão null.',
  );

const saida = saidaDoAtendenteV10.extend({ fotosDoImovel });
export type SaidaDoAtendenteV14 = z.infer<typeof saida>;
/** O schema da saída da v14 (até a v18), para a v19 estender. */
export const saidaDoAtendenteV14 = saida;

/** As regras da v14 a partir das da v13: só a regra das fotos de novo. */
function comAsFotosDeNovo(sistemaDaV13: string): string {
  return trocarUmaVez(sistemaDaV13, UMA_VEZ_SO_NA_V13, DE_NOVO_NA_V14);
}

/** O bloco de sistema de uma chamada da v14: o da v13, com as fotos de novo. */
export function montarSistemaV14(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV13 = montarSistemaV13(base, fotos, vantagens, opcoes);
  return { ...daV13, sistema: comAsFotosDeNovo(daV13.sistema) };
}

/** Só o texto de `montarSistemaV14`. */
export function sistemaComBaseV14(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV14(base, fotos, vantagens, opcoes).sistema;
}

const v13 = atendenteImovaV13;

const { tokensDeSistema: _contadoDeNovo, ...daV13 } = v13;

export const atendenteImovaV14 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV14>({
  ...daV13,
  versao: 14,
  saida,
  sistema: comAsFotosDeNovo(v13.sistema),
  exemplos: v13.exemplos,
});
