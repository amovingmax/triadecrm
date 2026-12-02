/**
 * A Prospecção, Etapa 2 (Imova, 02/12/2026): a carga mensal das empresas que podem comprar os
 * terrenos grandes.
 *
 * `app.compradoras_rodar` (migração 20261202140000) pede a carga quando a última boa tem mais de
 * 28 dias (trabalho `carregar_compradoras`). Aqui o worker lê no Minha Receita (espelho público e
 * aberto dos dados de CNPJ da Receita Federal; o site da Receita proíbe acesso automático) as
 * empresas do RN com incorporação (4110-7/00) ou construção de edifícios (4120-4/00), uma página
 * de 1.000 por vez com 1 s entre elas, e guarda só as ATIVAS da Grande Natal com a atividade como
 * PRINCIPAL, sem MEI e sem empresário individual. Os sócios (pessoas) nunca são guardados nem
 * passam adiante; o CPF que às vezes vem no nome sai no banco. As empresas da mesma
 * incorporadora (cada prédio costuma ser uma empresa) viram um `grupo`: mesma raiz de CNPJ, ou o
 * mesmo telefone — menos o telefone de muitas raízes, que costuma ser do contador.
 *
 * Não chama modelo nenhum. Falhou a leitura: a carga fecha como erro e o relógio pede de novo.
 */
import { z } from 'zod';

import { ErroDaEsteira } from '../fila/esteira';
import { ErroDeterministico } from './erros';
import type { ContextoDaIa } from './execucao';

export const payloadDaCarga = z.object({
  purpose: z.literal('carregar_compradoras'),
  carga_id: z.string().uuid(),
  chave: z.string().min(1).max(200).optional(),
});

export const CNAES_COMPRADORAS = [4110700, 4120400] as const;

/** As cidades da Grande Natal (como a Receita escreve, sem acento). */
export const GRANDE_NATAL = new Set([
  'NATAL',
  'PARNAMIRIM',
  'SAO GONCALO DO AMARANTE',
  'MACAIBA',
  'EXTREMOZ',
  'NISIA FLORESTA',
  'CEARA-MIRIM',
  'SAO JOSE DE MIPIBU',
  'TIBAU DO SUL',
]);

/** Um telefone que aparece em mais raízes que isto é de contador: não junta grupos. */
const MAX_RAIZES_POR_TELEFONE = 8;

export interface Compradora {
  readonly cnpj: string;
  readonly grupo: string;
  readonly razao_social: string;
  readonly nome_fantasia: string | null;
  readonly cnae: number;
  readonly municipio: string;
  readonly bairro: string | null;
  readonly porte: string | null;
  readonly capital: number | null;
  readonly abertura: string | null;
  readonly telefone: string | null;
}

const semAcento = (t: string): string =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();

const texto = (v: unknown, maximo: number): string | null => {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return t === '' ? null : t.slice(0, maximo);
};

/** "8432061822" → "+558432061822"; o que não for DDD + número do Brasil, null. */
export function telefoneDaReceita(v: unknown): string | null {
  const d = typeof v === 'string' ? v.replace(/\D/g, '') : '';
  if (!/^[1-9][0-9]{9,10}$/.test(d)) return null;
  return `+55${d}`;
}

/**
 * Do que o Minha Receita devolve às compradoras: filtra (ativa, Grande Natal, atividade
 * principal, sem MEI, sem empresário individual), tira os sócios e junta os grupos.
 */
export function filtrarEGrupar(registros: readonly unknown[]): Compradora[] {
  const boas: Omit<Compradora, 'grupo'>[] = [];
  const vistos = new Set<string>();
  for (const bruto of registros) {
    if (typeof bruto !== 'object' || bruto === null) continue;
    const r = bruto as Record<string, unknown>;
    const cnpj = typeof r.cnpj === 'string' ? r.cnpj.replace(/\D/g, '') : '';
    if (!/^[0-9]{14}$/.test(cnpj) || vistos.has(cnpj)) continue;
    if (r.situacao_cadastral !== 2) continue;
    const cnae = typeof r.cnae_fiscal === 'number' ? r.cnae_fiscal : Number(r.cnae_fiscal);
    if (!(CNAES_COMPRADORAS as readonly number[]).includes(cnae)) continue;
    const municipio = semAcento(typeof r.municipio === 'string' ? r.municipio : '');
    if (!GRANDE_NATAL.has(municipio)) continue;
    if (r.opcao_pelo_mei === true) continue;
    const natureza = semAcento(typeof r.natureza_juridica === 'string' ? r.natureza_juridica : '');
    if (natureza.includes('EMPRESARIO') && natureza.includes('INDIVIDUAL')) continue;
    const razao = texto(r.razao_social, 200);
    if (razao === null) continue;
    vistos.add(cnpj);
    const capital = typeof r.capital_social === 'number' ? r.capital_social : null;
    const abertura =
      typeof r.data_inicio_atividade === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.data_inicio_atividade)
        ? r.data_inicio_atividade
        : null;
    boas.push({
      cnpj,
      razao_social: razao,
      nome_fantasia: texto(r.nome_fantasia, 200),
      cnae,
      municipio,
      bairro: texto(r.bairro, 120),
      porte: texto(r.porte, 60),
      capital: capital !== null && Number.isFinite(capital) && capital >= 0 ? capital : null,
      abertura,
      telefone: telefoneDaReceita(r.ddd_telefone_1) ?? telefoneDaReceita(r.ddd_telefone_2),
    });
  }

  // Os grupos: a mesma raiz de CNPJ, ou o mesmo telefone (se não for de muitas raízes).
  const raizesDoTelefone = new Map<string, Set<string>>();
  for (const e of boas) {
    if (!e.telefone) continue;
    const s = raizesDoTelefone.get(e.telefone) ?? new Set<string>();
    s.add(e.cnpj.slice(0, 8));
    raizesDoTelefone.set(e.telefone, s);
  }
  const pai = new Map<string, string>();
  const achar = (x: string): string => {
    let r = x;
    while (pai.get(r) !== undefined && pai.get(r) !== r) r = pai.get(r)!;
    pai.set(x, r);
    return r;
  };
  const unir = (a: string, b: string) => {
    const ra = achar(a);
    const rb = achar(b);
    if (ra !== rb) pai.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  for (const e of boas) {
    const raiz = `r${e.cnpj.slice(0, 8)}`;
    if (!pai.has(raiz)) pai.set(raiz, raiz);
    if (e.telefone && (raizesDoTelefone.get(e.telefone)?.size ?? 0) <= MAX_RAIZES_POR_TELEFONE) {
      const t = `t${e.telefone}`;
      if (!pai.has(t)) pai.set(t, t);
      unir(raiz, t);
    }
  }
  // O nome do grupo: a menor raiz de CNPJ dele (estável de um mês para o outro).
  const menorRaiz = new Map<string, string>();
  for (const e of boas) {
    const g = achar(`r${e.cnpj.slice(0, 8)}`);
    const atual = menorRaiz.get(g);
    const raiz = e.cnpj.slice(0, 8);
    if (atual === undefined || raiz < atual) menorRaiz.set(g, raiz);
  }
  return boas.map((e) => ({ ...e, grupo: `g${menorRaiz.get(achar(`r${e.cnpj.slice(0, 8)}`))}` }));
}

export interface PaginaDaReceita {
  readonly data: readonly unknown[];
  readonly cursor: string | null;
}

export type BuscarPagina = (cnae: number, cursor: string | null) => Promise<PaginaDaReceita>;

/** Uma página do Minha Receita (1.000 por vez), sem nada nosso na consulta além do filtro. */
export const buscarNoMinhaReceita: BuscarPagina = async (cnae, cursor) => {
  const q = new URLSearchParams({ uf: 'RN', cnae: String(cnae), limit: '1000' });
  if (cursor) q.set('cursor', cursor);
  const r = await fetch(`https://minhareceita.org/?${q.toString()}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'TriadeCRM/1.0 (consulta mensal de CNPJ)',
    },
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`Minha Receita respondeu ${r.status}`);
  const d = (await r.json()) as { data?: unknown; cursor?: unknown };
  return {
    data: Array.isArray(d.data) ? d.data : [],
    cursor: typeof d.cursor === 'string' && d.cursor !== '' ? d.cursor : null,
  };
};

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Lê as páginas das duas atividades (no máximo 60 de cada) e devolve as compradoras. */
export async function lerCompradoras(
  buscar: BuscarPagina = buscarNoMinhaReceita,
  pausaMs = 1000,
): Promise<{ empresas: Compradora[]; lidas: number; paginas: number }> {
  const todas: unknown[] = [];
  let paginas = 0;
  for (const cnae of CNAES_COMPRADORAS) {
    let cursor: string | null = null;
    for (let i = 0; i < 60; i += 1) {
      const p: PaginaDaReceita = await buscar(cnae, cursor);
      paginas += 1;
      // Os sócios (pessoas) saem aqui mesmo, antes de qualquer outra coisa.
      for (const e of p.data) {
        if (typeof e === 'object' && e !== null) {
          const { qsa: _qsa, ...semSocios } = e as Record<string, unknown>;
          todas.push(semSocios);
        }
      }
      cursor = p.cursor;
      if (!cursor) break;
      if (pausaMs > 0) await esperar(pausaMs);
    }
  }
  return { empresas: filtrarEGrupar(todas), lidas: todas.length, paginas };
}

export interface ResultadoDaCarga {
  readonly feito: boolean;
  readonly motivo?: string;
  readonly detalhes?: Record<string, unknown>;
}

async function rpc(
  contexto: ContextoDaIa,
  funcao: string,
  argumentos: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await contexto.cliente.rpc(funcao, argumentos);
  if (error) throw new ErroDaEsteira(funcao, error.message);
  return (data ?? {}) as Record<string, unknown>;
}

export async function carregarCompradoras(
  contexto: ContextoDaIa,
  bruto: unknown,
  opcoes: { buscar?: BuscarPagina; pausaMs?: number } = {},
): Promise<ResultadoDaCarga> {
  const lido = payloadDaCarga.safeParse(bruto);
  if (!lido.success) {
    throw new ErroDeterministico(
      `payload da carga fora do contrato — ${lido.error.issues[0]?.message ?? '?'}`,
    );
  }
  if (contexto.empresa !== 'imova') return { feito: false, motivo: 'so_na_imova' };
  const carga = lido.data.carga_id;

  let lidas;
  try {
    lidas = await lerCompradoras(opcoes.buscar, opcoes.pausaMs ?? 1000);
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message.slice(0, 200) : 'falhou';
    await rpc(contexto, 'compradoras_fechar', { p_carga: carga, p_ok: false, p_erro: motivo });
    contexto.logger.warn('a carga das construtoras falhou; o relógio pede de novo', {
      carga,
      motivo,
    });
    return { feito: false, motivo: 'leitura_falhou', detalhes: { erro: motivo } };
  }

  let gravadas = 0;
  for (let i = 0; i < lidas.empresas.length; i += 400) {
    const r = await rpc(contexto, 'compradoras_gravar', {
      p_carga: carga,
      p_lote: lidas.empresas.slice(i, i + 400),
    });
    if (r.ok !== true) return { feito: false, motivo: String(r.motivo ?? 'recusada') };
    gravadas += typeof r.gravadas === 'number' ? r.gravadas : 0;
  }
  const f = await rpc(contexto, 'compradoras_fechar', { p_carga: carga, p_ok: true });
  const grupos = new Set(lidas.empresas.map((e) => e.grupo)).size;
  contexto.logger.info('a Prospecção carregou as construtoras e incorporadoras', {
    carga,
    paginas: lidas.paginas,
    lidas: lidas.lidas,
    empresas: lidas.empresas.length,
    grupos,
    gravadas,
    situacao: f.situacao ?? null,
  });
  return {
    feito: f.situacao === 'ok',
    motivo: String(f.situacao ?? 'erro'),
    detalhes: { empresas: lidas.empresas.length, grupos, paginas: lidas.paginas },
  };
}
