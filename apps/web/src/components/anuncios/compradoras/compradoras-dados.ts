/**
 * As empresas que podem comprar os terrenos grandes (Prospecção, Etapa 2, Imova, 02/12/2026).
 *
 * O banco decide tudo (migração 20261202140000): quais terrenos entram (R$ 1 milhão ou mais, no
 * ar ou em rascunho), a lista mensal de construtoras e incorporadoras da Grande Natal (dados
 * abertos da Receita, pelo Minha Receita), a conta que ordena os grupos, o telefone completo só
 * para admin e gestor, "Criar ficha" (`public.compradora_virar_ficha`) e "Não serve"
 * (`public.compradora_nao_serve`). Aqui ficam a leitura, as chamadas e as frases. Quem liga é a
 * equipe, pelo "Ligar" de sempre, depois de criar a ficha.
 */
import { createClient } from '@/lib/supabase/client';

export interface UltimaLigacao {
  readonly em: string | null;
  readonly resultado: string | null;
  readonly acerto: boolean;
}

export interface EmpresaQuePodeComprar {
  readonly grupo: string;
  readonly nome: string;
  readonly empresas: number;
  readonly recentes: number;
  readonly capital: number;
  readonly cidades: readonly string[];
  readonly mesmaCidade: boolean;
  readonly telefone: string | null;
  readonly organizationId: string | null;
  readonly ultimaLigacao: UltimaLigacao | null;
}

export interface RoteiroDaLigacao {
  readonly situacao: 'na_fila' | 'pronto' | 'erro';
  readonly apresentacao: string | null;
  readonly oQueContar: string | null;
  readonly perguntas: string | null;
  readonly seDisserNao: string | null;
}

export interface CompradorasDoTerreno {
  readonly elegivel: boolean;
  readonly cargaEm: string | null;
  readonly roteiro: RoteiroDaLigacao | null;
  readonly empresas: readonly EmpresaQuePodeComprar[];
}

export const chaveDasCompradoras = (anuncioId: string) =>
  ['compradoras-do-terreno', anuncioId] as const;

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : 0;
};

function lerEmpresa(bruto: unknown): EmpresaQuePodeComprar | null {
  const v = (bruto ?? {}) as Record<string, unknown>;
  const grupo = texto(v.grupo);
  const nome = texto(v.nome);
  if (grupo === null || nome === null) return null;
  const l = v.ultima_ligacao as Record<string, unknown> | null | undefined;
  return {
    grupo,
    nome,
    empresas: Math.round(numero(v.empresas)),
    recentes: Math.round(numero(v.recentes)),
    capital: numero(v.capital),
    cidades: Array.isArray(v.cidades)
      ? v.cidades.map(texto).filter((x): x is string => x !== null)
      : [],
    mesmaCidade: v.mesma_cidade === true,
    telefone: texto(v.telefone),
    organizationId: texto(v.organization_id),
    ultimaLigacao:
      l && typeof l === 'object'
        ? { em: texto(l.em), resultado: texto(l.resultado), acerto: l.acerto === true }
        : null,
  };
}

/** O que o banco manda; sem resposta (quem não é da gestão), nada. */
export function lerCompradoras(bruto: unknown): CompradorasDoTerreno | null {
  if (bruto === null || typeof bruto !== 'object') return null;
  const v = bruto as Record<string, unknown>;
  const r = v.roteiro as Record<string, unknown> | null | undefined;
  return {
    elegivel: v.elegivel === true,
    cargaEm: texto(v.carga_em),
    roteiro:
      r && typeof r === 'object'
        ? {
            situacao: r.situacao === 'pronto' || r.situacao === 'erro' ? r.situacao : 'na_fila',
            apresentacao: texto(r.apresentacao),
            oQueContar: texto(r.o_que_contar),
            perguntas: texto(r.perguntas),
            seDisserNao: texto(r.se_disser_nao),
          }
        : null,
    empresas: (Array.isArray(v.empresas) ? v.empresas : [])
      .map(lerEmpresa)
      .filter((x): x is EmpresaQuePodeComprar => x !== null),
  };
}

export async function carregarCompradoras(anuncioId: string): Promise<CompradorasDoTerreno | null> {
  const { data, error } = await createClient().rpc('compradoras_do_terreno', {
    p_anuncio: anuncioId,
  });
  if (error) throw new Error(error.message);
  return lerCompradoras(data);
}

const RECUSAS: Readonly<Record<string, string>> = {
  sem_permissao: 'Só a gestão mexe nesta lista.',
  terreno_invalido: 'Este terreno não está mais na faixa dos grandes. Recarregue a página.',
  grupo_inexistente: 'Essa empresa saiu da lista. Recarregue a página.',
  telefone_suprimido: 'Esse telefone pediu para não ser procurado.',
  telefone_invalido: 'O telefone dessa empresa não é válido.',
};

export const fraseDaRecusa = (motivo: string): string =>
  RECUSAS[motivo] ?? 'Não deu certo. Tente de novo.';

export async function criarFicha(
  anuncioId: string,
  grupo: string,
): Promise<{ ok: true; organizationId: string } | { ok: false; frase: string }> {
  const { data, error } = await createClient().rpc('compradora_virar_ficha', {
    p_anuncio: anuncioId,
    p_grupo: grupo,
  });
  if (error) return { ok: false, frase: 'Não deu certo. Tente de novo.' };
  const r = (data ?? {}) as Record<string, unknown>;
  const org = texto(r.organization_id);
  if (r.ok === true && org !== null) return { ok: true, organizationId: org };
  return { ok: false, frase: fraseDaRecusa(String(r.motivo ?? '')) };
}

export async function marcarNaoServe(anuncioId: string, grupo: string): Promise<string | null> {
  const { data, error } = await createClient().rpc('compradora_nao_serve', {
    p_anuncio: anuncioId,
    p_grupo: grupo,
  });
  if (error) return 'Não deu certo. Tente de novo.';
  const r = (data ?? {}) as Record<string, unknown>;
  return r.ok === true ? null : fraseDaRecusa(String(r.motivo ?? ''));
}

// ---------------------------------------------------------------------------
// As frases
// ---------------------------------------------------------------------------

const MILHAO = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const INTEIRO = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

/** "R$ 12,2 milhões", "R$ 850 mil", "R$ 50.000". */
export function capitalCurto(valor: number): string {
  if (valor >= 1_000_000) {
    const m = valor / 1_000_000;
    return `R$ ${MILHAO.format(m)} ${m >= 2 ? 'milhões' : 'milhão'}`;
  }
  if (valor >= 100_000) return `R$ ${INTEIRO.format(Math.round(valor / 1000))} mil`;
  return `R$ ${INTEIRO.format(valor)}`;
}

const CIDADES: Readonly<Record<string, string>> = {
  NATAL: 'Natal',
  PARNAMIRIM: 'Parnamirim',
  'SAO GONCALO DO AMARANTE': 'São Gonçalo do Amarante',
  MACAIBA: 'Macaíba',
  EXTREMOZ: 'Extremoz',
  'NISIA FLORESTA': 'Nísia Floresta',
  'CEARA-MIRIM': 'Ceará-Mirim',
  'SAO JOSE DE MIPIBU': 'São José de Mipibu',
  'TIBAU DO SUL': 'Tibau do Sul',
};

/** "Natal", "Natal e Parnamirim", "Natal, Parnamirim e Macaíba" (a Receita escreve sem acento). */
export function cidadesDoGrupo(cidades: readonly string[]): string {
  const bonitas = cidades.map((c) => CIDADES[c] ?? c);
  if (bonitas.length <= 1) return bonitas[0] ?? '';
  return `${bonitas.slice(0, -1).join(', ')} e ${bonitas[bonitas.length - 1]}`;
}

/** "3 empresas · 2 abertas nos últimos 3 anos · capital até R$ 12,2 milhões · em Natal e Parnamirim" */
export function porqueDoGrupo(e: EmpresaQuePodeComprar): string {
  return [
    e.empresas === 1 ? '1 empresa' : `${e.empresas} empresas`,
    e.recentes === 0
      ? null
      : `${e.recentes} ${e.recentes === 1 ? 'aberta' : 'abertas'} nos últimos 3 anos`,
    e.capital > 0 ? `capital até ${capitalCurto(e.capital)}` : null,
    e.cidades.length > 0 ? `em ${cidadesDoGrupo(e.cidades)}` : null,
  ]
    .filter((x): x is string => x !== null)
    .join(' · ');
}

/** "+558432061822" → "(84) 3206-1822"; o mascarado fica como veio. */
export function telefoneBonito(t: string | null): string | null {
  if (t === null) return null;
  const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(t);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : t.replace(/^\+55/, '');
}

const DIA_E_MES = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Fortaleza',
});

/** "Ligou em 03/12 · Interessado" ou nulo. */
export function fraseDaLigacao(l: UltimaLigacao | null): string | null {
  if (l === null) return null;
  const t = l.em ? Date.parse(l.em) : Number.NaN;
  const quando = Number.isFinite(t) ? ` em ${DIA_E_MES.format(new Date(t))}` : '';
  return `Ligou${quando}${l.resultado ? ` · ${l.resultado}` : ''}`;
}

/** "Lista de 03/12", ou nulo antes da primeira carga. */
export function fraseDaCarga(cargaEm: string | null): string | null {
  const t = cargaEm ? Date.parse(cargaEm) : Number.NaN;
  return Number.isFinite(t) ? `Lista de ${DIA_E_MES.format(new Date(t))}` : null;
}
