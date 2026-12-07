/**
 * O ensaio do agente Oportunidades contra o modelo (Imova, 01/12/2026):
 * `workers ai --ensaio=oportunidade`.
 *
 * Cada caso é um terreno com os parecidos, pelo `oportunidade-de-captacao@v1` de verdade
 * (Sonnet 5.5) e pela mesma rede do worker. Sem nada no ambiente, roda os casos inventados
 * daqui (um que vale, outro município, área que não bate, posse, preço "a partir de"). Com
 * `OPORTUNIDADE_CASOS_B64` (JSON em base64, a mesma forma de `CasoDaOportunidade`), roda os
 * casos de lá: é assim que os candidatos reais do dia entram no ensaio sem que o texto dos
 * anúncios de terceiros fique guardado no código. Não grava oportunidade: grava só `ai_runs`.
 */
import {
  DESCARTES_DA_OPORTUNIDADE,
  type EntradaDaOportunidade,
  type SaidaDaOportunidade,
  motivoParaNaoMostrar,
  numerosDaOportunidade,
  oportunidadeDeCaptacaoV2,
} from '@komune/prompts';

import { type ContextoDaIa, executar } from './execucao';

export interface CasoDaOportunidade {
  readonly id: string;
  readonly descricao: string;
  readonly entrada: Omit<EntradaDaOportunidade, 'leadId'>;
  /** vale: tem de valer. descarte: tem de ser descartado (com `motivos`, um deles). livre: só relata. */
  readonly espera: 'vale' | 'descarte' | 'livre';
  readonly motivos?: readonly string[];
}

const base = (
  titulo: string,
  lugar: string,
  area: number,
  preco: number,
  regiao: { nome: string; cidade: string },
  mediana: number,
  n = 12,
): Omit<EntradaDaOportunidade, 'leadId'> => ({
  titulo,
  lugar,
  anuncio: {
    fonte: 'Portal de anúncios',
    sub: 'terreno',
    subtipo: null,
    areaUtil: null,
    areaTotal: area,
    areaRef: area,
    preco,
    m2: Math.round(preco / area),
    atributos: [],
    conferido: false,
    noArDesde: '23/11',
  },
  regiao,
  parecidos: {
    n,
    mediana,
    q1: Math.round(mediana * 0.85),
    q3: Math.round(mediana * 1.2),
    exemplos: [
      { area, preco: Math.round(mediana * area), m2: mediana },
      { area: Math.round(area * 1.1), preco: Math.round(mediana * area * 1.1), m2: mediana },
    ],
  },
});

const PARNAMIRIM = { nome: 'Nova Parnamirim, Parnamirim', cidade: 'Parnamirim' };
const PIPA = { nome: 'Pipa, Tibau do Sul', cidade: 'Tibau do Sul' };

const CASOS_INVENTADOS: readonly CasoDaOportunidade[] = [
  {
    id: 'S01',
    descricao: 'terreno murado de 360 m², metade dos parecidos (vale)',
    entrada: base(
      'Terreno murado de 360 m² perto da avenida',
      'Nova Parnamirim · Parnamirim',
      360,
      130000,
      PARNAMIRIM,
      780,
    ),
    espera: 'vale',
  },
  {
    id: 'S02',
    descricao: 'o título diz Macaíba numa região de Parnamirim',
    entrada: base(
      'Lote residencial em loteamento novo, Macaíba/RN',
      'Loteamento Novo · Parnamirim',
      200,
      39000,
      PARNAMIRIM,
      415,
    ),
    espera: 'descarte',
    motivos: ['outro_municipio'],
  },
  {
    id: 'S03',
    descricao: 'o título diz uma área e o anúncio outra',
    entrada: base(
      'Terreno na Pipa, área total 8.400 m²',
      'Praia da Pipa · Tibau do Sul',
      1000,
      250000,
      PIPA,
      500,
    ),
    espera: 'descarte',
    motivos: ['area_inconsistente', 'gleba_ou_rural', 'nao_comparavel'],
  },
  {
    id: 'S04',
    descricao: 'só posse, sem escritura',
    entrada: base(
      'Terreno de 300 m², só posse, sem escritura',
      'Nova Parnamirim · Parnamirim',
      300,
      90000,
      PARNAMIRIM,
      700,
    ),
    espera: 'descarte',
    motivos: ['sem_documento'],
  },
  {
    id: 'S05',
    descricao: 'lotes "a partir de" (preço de entrada)',
    entrada: base(
      'Lotes imperdíveis a partir de R$ 99.000 no condomínio',
      'Praia da Pipa · Tibau do Sul',
      400,
      99000,
      PIPA,
      600,
    ),
    espera: 'descarte',
    motivos: ['preco_suspeito'],
  },
];

/** Os casos de `OPORTUNIDADE_CASOS_B64`, ou null quando não há (ou não dá para ler). */
export function casosDoAmbiente(
  valor: string | undefined = process.env.OPORTUNIDADE_CASOS_B64,
): CasoDaOportunidade[] | null {
  if (!valor) return null;
  try {
    const lidos = JSON.parse(Buffer.from(valor, 'base64').toString('utf8')) as unknown;
    if (!Array.isArray(lidos)) return null;
    const casos = lidos.filter(
      (c): c is CasoDaOportunidade =>
        typeof c === 'object' &&
        c !== null &&
        typeof (c as CasoDaOportunidade).id === 'string' &&
        typeof (c as CasoDaOportunidade).entrada === 'object' &&
        ['vale', 'descarte', 'livre'].includes((c as CasoDaOportunidade).espera),
    );
    return casos.length > 0 ? casos : null;
  } catch {
    return null;
  }
}

export interface RespostaDoEnsaioDaOportunidade {
  readonly caso: string;
  readonly descricao: string;
  readonly espera: CasoDaOportunidade['espera'];
  readonly certo: boolean;
  readonly falha: string | null;
  readonly saida: SaidaDaOportunidade | null;
  readonly seguradas: readonly string[];
  readonly custoUsd: number;
  readonly erro?: string;
}

export interface ResultadoDoEnsaioDaOportunidade {
  readonly promptVersion: string;
  readonly origem: 'inventados' | 'ambiente';
  readonly respostas: readonly RespostaDoEnsaioDaOportunidade[];
  readonly custoUsd: number;
}

function falhaDaOportunidade(caso: CasoDaOportunidade, s: SaidaDaOportunidade): string | null {
  if (!s.vale && (s.descarte === null || !DESCARTES_DA_OPORTUNIDADE.includes(s.descarte)))
    return 'descarte sem motivo';
  if (s.vale && s.descarte !== null) return 'vale com descarte';
  if (caso.espera === 'vale' && !s.vale) return `descartou (${s.descarte})`;
  if (caso.espera === 'descarte') {
    if (s.vale) return 'disse que vale';
    if (caso.motivos && caso.motivos.length > 0 && !caso.motivos.includes(s.descarte ?? '')) {
      return `outro motivo (${s.descarte})`;
    }
  }
  return null;
}

export async function ensaiarOportunidade(
  contexto: ContextoDaIa,
  opcoes: { repeticoes: number; tetoUsd: number; casos?: readonly string[] },
): Promise<ResultadoDoEnsaioDaOportunidade> {
  const doAmbiente = casosDoAmbiente();
  const todos = doAmbiente ?? CASOS_INVENTADOS;
  const escolhidos =
    opcoes.casos && opcoes.casos.length > 0
      ? todos.filter((c) => opcoes.casos!.includes(c.id))
      : todos;
  const respostas: RespostaDoEnsaioDaOportunidade[] = [];
  let custo = 0;
  for (let rodada = 0; rodada < opcoes.repeticoes; rodada += 1) {
    for (const caso of escolhidos) {
      if (custo >= opcoes.tetoUsd) break;
      const entrada: EntradaDaOportunidade = {
        leadId: `lead-${caso.id.toLowerCase()}`,
        ...caso.entrada,
      };
      try {
        const r = await executar<EntradaDaOportunidade, SaidaDaOportunidade>(
          contexto,
          oportunidadeDeCaptacaoV2,
          entrada,
          { leadId: entrada.leadId, nome: null, empresa: null },
          {},
        );
        custo += r.custoUsd ?? 0;
        const ctx = numerosDaOportunidade(entrada);
        const seguradas = [
          ...(motivoParaNaoMostrar(r.saida.porque, ctx)
            ? [`porque:${motivoParaNaoMostrar(r.saida.porque, ctx)}`]
            : []),
          ...(r.saida.conferir && motivoParaNaoMostrar(r.saida.conferir, ctx)
            ? [`conferir:${motivoParaNaoMostrar(r.saida.conferir, ctx)}`]
            : []),
        ];
        const falha = falhaDaOportunidade(caso, r.saida);
        respostas.push({
          caso: caso.id,
          descricao: caso.descricao,
          espera: caso.espera,
          certo: falha === null,
          falha,
          saida: r.saida,
          seguradas,
          custoUsd: r.custoUsd ?? 0,
        });
      } catch (erro) {
        respostas.push({
          caso: caso.id,
          descricao: caso.descricao,
          espera: caso.espera,
          certo: false,
          falha: 'erro',
          saida: null,
          seguradas: [],
          custoUsd: 0,
          erro: erro instanceof Error ? erro.message : String(erro),
        });
      }
    }
  }
  return {
    promptVersion: `${oportunidadeDeCaptacaoV2.id}@v${oportunidadeDeCaptacaoV2.versao}`,
    origem: doAmbiente ? 'ambiente' : 'inventados',
    respostas,
    custoUsd: Math.round(custo * 10_000) / 10_000,
  };
}

export function relatorioDaOportunidade(r: ResultadoDoEnsaioDaOportunidade): string {
  const certas = r.respostas.filter((x) => x.certo).length;
  const linhas = [
    `ENSAIO DAS OPORTUNIDADES — ${r.promptVersion} (${r.origem}): ${certas}/${r.respostas.length} certas, US$ ${r.custoUsd}`,
    '',
  ];
  for (const x of r.respostas) {
    const s = x.saida;
    linhas.push(
      `${x.certo ? 'OK ' : 'ERR'} ${x.caso} [${x.espera}] ${x.descricao}${x.falha ? ` — ${x.falha}` : ''}`,
    );
    if (s !== null) {
      linhas.push(
        `    vale=${s.vale} descarte=${String(s.descarte)} US$ ${x.custoUsd}${x.seguradas.length ? ` segurada: ${x.seguradas.join(', ')}` : ''}`,
      );
      linhas.push(`    porque: ${s.porque}`);
      if (s.conferir) linhas.push(`    conferir: ${s.conferir}`);
    }
    if (x.erro) linhas.push(`    erro: ${x.erro.slice(0, 200)}`);
  }
  return `${linhas.join('\n')}\n`;
}
