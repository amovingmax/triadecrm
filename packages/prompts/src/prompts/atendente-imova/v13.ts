/**
 * `atendente-imova@v13` (08/12/2026): a v12 com AS FOTOS DO IMÓVEL.
 *
 * Pedido do dono, vendo o Ladik pedir "fotos e valores" do terreno de Pipa e a IA passar a
 * conversa para o Rafael: "Quando algum cliente pedir as fotos do terreno da pipa a IA deve
 * mandar as fotos que estão cadastradas no CRM. Pode enviar para todos os clientes que
 * pedirem a partir de agora." E, sobre o TE0007 e o TE0008: "é o mesmo terreno, então a
 * gente pode usar a imagem de um único anúncio desses ao invés de mandar um de cada. Caso a
 * gente mande as imagens de algum desses terrenos e o cliente pedir o do outro terreno (que
 * só muda a metragem), a IA deve falar que as fotos são as mesmas, só muda a metragem do
 * terreno."
 *
 * O que muda em relação à v12:
 * - A saída ganha `fotosDoImovel` (o código do imóvel ou null). O worker manda o texto,
 *   copia as fotos do anúncio e chama `ia_atendente_mandar_fotos` (migração
 *   20261208210000), que põe as fotos na fila, sem legenda, logo depois do texto.
 * - O bloco AS FOTOS DO IMÓVEL, logo depois de A FOTO PARA CONFIRMAR O IMÓVEL, com a lista
 *   de quais imóveis têm as fotos liberadas (`ia_atendente_fotos_que_manda`, que lê
 *   `app_settings` 'ia.fotos_do_imovel'). Quem pede o TE0008 recebe as fotos do TE0007: a
 *   lista diz isso ao modelo. O que dizer quando ele pede as do outro depois de receber
 *   (as fotos são as mesmas, só muda a metragem) é do caderno, pedido do dono.
 * - A FOTO PARA CONFIRMAR deixa de dizer que é a única foto que sai daqui.
 * - A linha da saída ganha o campo novo.
 *
 * Entrada, ferramentas, mensagem e ficha são os da v12; os exemplos são os da v12 com
 * `fotosDoImovel: null`, mais um das fotos. Voltar à v12 é trocar o número em `VIGENTES` e
 * o import do worker (`apps/workers/src/ia/atendente.ts`), que também volta sozinho quando
 * o banco não tem `ia_atendente_fotos_que_manda`.
 */
import { z } from 'zod';

import { definirPrompt } from '../../nucleo/versionamento';
import { type BaseDoAtendenteV2 } from './v2';
import { trocarUmaVez } from './v4';
import type { EntradaDoAtendenteV6 } from './v6';
import { saidaDoAtendenteV10 } from './v10';
import { type SistemaDaV11 } from './v11';
import { atendenteImovaV12, montarSistemaV12 } from './v12';
import { type OpcoesDoBloco, type VantagensDeMercado } from './vantagens-de-mercado';

/** Um imóvel cujas fotos a IA pode mandar, como `ia_atendente_fotos_que_manda` devolve. */
export interface FotosQueAIaManda {
  /** O código que o cliente pede. */
  readonly codigo: string;
  /** O código do anúncio cujas fotos vão (o mesmo, ou o do mesmo terreno). */
  readonly fotos_de: string;
  /** Quantas fotos vão (até 10). */
  readonly quantas: number;
}

/** A lista que o banco devolve, limpa; qualquer coisa fora da forma fica de fora. */
export function lerFotosQueAIaManda(valor: unknown): FotosQueAIaManda[] {
  if (!Array.isArray(valor)) return [];
  const lidas: FotosQueAIaManda[] = [];
  for (const item of valor) {
    if (item === null || typeof item !== 'object') continue;
    const { codigo, fotos_de, quantas } = item as Record<string, unknown>;
    if (typeof codigo !== 'string' || codigo.trim() === '') continue;
    if (typeof fotos_de !== 'string' || fotos_de.trim() === '') continue;
    if (typeof quantas !== 'number' || !Number.isInteger(quantas) || quantas < 1) continue;
    lidas.push({ codigo: codigo.trim(), fotos_de: fotos_de.trim(), quantas });
  }
  return lidas.sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR'));
}

const fotosDoImovel = z
  .string()
  .min(1)
  .nullable()
  .describe(
    'Só quando o cliente pede fotos de um imóvel de AS FOTOS DO IMÓVEL que ainda não foram nesta conversa: o código dele, exatamente como está na lista. Senão null.',
  );

const saida = saidaDoAtendenteV10.extend({ fotosDoImovel });
export type SaidaDoAtendenteV13 = z.infer<typeof saida>;

const DECISAO_NA_SAIDA =
  '- `decisao`: { tipo, imovelCodigo, valorProposto, pergunta, sugestoes } ou null (ver O AVISO DE DECISÃO).';
const DECISAO_E_FOTOS_NA_SAIDA = `${DECISAO_NA_SAIDA}
- \`fotosDoImovel\`: o código do imóvel ou null (ver AS FOTOS DO IMÓVEL).`;

const UNICA_FOTO_NA_V12 = `É a única foto que sai
daqui; se ele pedir mais fotos ou vídeo, siga o caderno.`;
const OUTRAS_FOTOS_NA_V13 = `Fora ela, só saem
daqui as fotos de AS FOTOS DO IMÓVEL; vídeo e fotos de outro imóvel, siga o caderno.`;

/** A linha de cada imóvel liberado. */
function linhaDasFotos(f: FotosQueAIaManda): string {
  return f.fotos_de.toUpperCase() === f.codigo.toUpperCase()
    ? `- ${f.codigo}`
    : `- ${f.codigo} (vão as fotos do ${f.fotos_de})`;
}

/** O bloco AS FOTOS DO IMÓVEL, com a lista do banco. */
export function blocoDasFotos(fotos: readonly FotosQueAIaManda[]): string {
  const lista = fotos.length === 0 ? '- nenhum por enquanto' : fotos.map(linhaDasFotos).join('\n');
  return `AS FOTOS DO IMÓVEL (acao = responder):
Destes imóveis você pode mandar as fotos do anúncio quando o cliente pedir:
${lista}
Ele pediu fotos ou imagens de um deles: ponha o código em \`fotosDoImovel\`, exatamente como
está na lista, e na \`mensagem\` responda o que mais ele perguntou, pelas outras regras e pelo
caderno, e diga numa frase curta que seguem as fotos, sem descrevê-las. Ex.: "Claro! Seguem as
fotos do terreno." O sistema manda as fotos logo depois da sua mensagem, uma por uma, sem
legenda. Nunca diga que vai verificar as fotos de um imóvel da lista.
Cada foto que você mandou aparece na conversa como "[foto do anúncio ... que você mandou]".
As fotos de um anúncio vão uma vez só na conversa: se ele pedir de novo, ou pedir as de um
imóvel que usa as mesmas fotos, \`fotosDoImovel\` = null e siga o caderno.
Imóvel fora da lista, ou vídeo: \`fotosDoImovel\` = null e siga o caderno.`;
}

/** As regras da v13 a partir das da v12 (com ou sem a base): a saída, a foto e o bloco novo. */
function comAsFotos(sistemaDaV12: string, fotos: readonly FotosQueAIaManda[]): string {
  return trocarUmaVez(
    trocarUmaVez(sistemaDaV12, DECISAO_NA_SAIDA, DECISAO_E_FOTOS_NA_SAIDA),
    UNICA_FOTO_NA_V12,
    `${OUTRAS_FOTOS_NA_V13}\n\n${blocoDasFotos(fotos)}`,
  );
}

/** O bloco de sistema de uma chamada da v13: o da v12, com AS FOTOS DO IMÓVEL. */
export function montarSistemaV13(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): SistemaDaV11 {
  const daV12 = montarSistemaV12(base, vantagens, opcoes);
  return { ...daV12, sistema: comAsFotos(daV12.sistema, fotos) };
}

/** Só o texto de `montarSistemaV13`. */
export function sistemaComBaseV13(
  base: BaseDoAtendenteV2,
  fotos: readonly FotosQueAIaManda[],
  vantagens: VantagensDeMercado = {},
  opcoes: OpcoesDoBloco = {},
): string {
  return montarSistemaV13(base, fotos, vantagens, opcoes).sistema;
}

const v12 = atendenteImovaV12;

const exemplos = [
  ...v12.exemplos.map((e) => ({ ...e, saida: { ...e.saida, fotosDoImovel: null } })),
  {
    nome: 'pediu as fotos e o valor do terreno liberado: responde o valor e as fotos vão depois',
    entrada: {
      leadId: 'lead-81',
      agora: '2026-12-08T16:14',
      agoraPorExtenso: 'terça-feira, 8 de dezembro, às 16h14',
      treino: false,
      cliente: {
        nome: null,
        temFicha: false,
        etapa: null,
        perfil: [],
        visitas: [],
        canalDeChegada: 'anuncios' as const,
        email: { naFicha: false, ofertas: null },
      },
      convitesDaAgenda: [],
      respostasNaUltimaHora: 0,
      mensagens: [
        {
          messageId: 'm1',
          de: 'cliente' as const,
          quem: null,
          quando: '08/12 16:14',
          texto: 'Quero ver fotos e valores',
        },
      ],
    },
    saida: {
      acao: 'responder' as const,
      mensagem:
        'Hoje temos um terreno de 1.338 m² por R$ 334.500 e três de 2.000 m² por R$ 500.000 cada, vizinhos ao Parque Estadual Mata da Pipa. Seguem as fotos do terreno.',
      agenda: null,
      motivo: 'Pediu fotos e valores dos terrenos de Pipa: valores da lista e as fotos liberadas.',
      anotacoes: [],
      fotosEnsinadas: [],
      ofertasPorEmail: null,
      fotoParaConfirmar: null,
      visita: null,
      decisao: null,
      fotosDoImovel: 'TE0007',
      confianca: 0.9,
    },
  },
];

const { tokensDeSistema: _contadoDeNovo, ...daV12 } = v12;

export const atendenteImovaV13 = definirPrompt<EntradaDoAtendenteV6, SaidaDoAtendenteV13>({
  ...daV12,
  versao: 13,
  saida,
  sistema: comAsFotos(v12.sistema, []),
  exemplos,
});
