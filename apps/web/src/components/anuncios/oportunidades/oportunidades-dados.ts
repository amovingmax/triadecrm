/**
 * Oportunidades de captação (Imova, 01/12/2026): terrenos de outros anúncios que pedem por m²
 * bem menos que os parecidos da mesma região, já olhados pela IA (o agente Oportunidades).
 *
 * O banco decide tudo (migração 20261201220000): quem vê e quem decide (`app.is_manager()`), o
 * que entra na lista (`public.oportunidades_lista`) e o que cada decisão faz
 * (`public.oportunidade_decidir`: "Vamos atrás" vira tarefa no Meu dia de quem clicou; "Não
 * serve" pede o motivo; "Captado" e "Não deu" fecham a tarefa). Aqui ficam a leitura, as
 * chamadas e as frases.
 */
import { createClient } from '@/lib/supabase/client';

export type SituacaoDaOportunidade = 'aberta' | 'vamos_atras';

export interface Oportunidade {
  readonly id: string;
  readonly situacao: SituacaoDaOportunidade;
  readonly titulo: string | null;
  readonly fonte: string | null;
  /** O link do anúncio, só se for http(s). */
  readonly url: string | null;
  readonly loteEmCondominio: boolean;
  readonly regiao: string | null;
  readonly bairro: string | null;
  readonly cidade: string | null;
  readonly area: number;
  readonly preco: number;
  readonly m2: number;
  readonly mediana: number;
  readonly parecidos: number;
  readonly razao: number;
  readonly porque: string | null;
  readonly conferir: string | null;
  readonly conferido: boolean;
  readonly noArDesde: string | null;
  readonly achadaEm: string;
  readonly decididoPor: string | null;
  readonly decididoEm: string | null;
}

export interface ListaDeOportunidades {
  readonly abertas: readonly Oportunidade[];
  readonly emAndamento: readonly Oportunidade[];
}

export const CHAVE_DAS_OPORTUNIDADES = ['oportunidades-de-captacao'] as const;

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const numero = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

/** Só link de verdade vira botão: nada de `javascript:` nem caminho torto. */
export function urlSegura(valor: unknown): string | null {
  const u = texto(valor);
  if (u === null) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function lerOportunidade(bruto: unknown): Oportunidade | null {
  const v = (bruto ?? {}) as Record<string, unknown>;
  const id = texto(v.id);
  const situacao = v.situacao === 'aberta' || v.situacao === 'vamos_atras' ? v.situacao : null;
  const area = numero(v.area);
  const preco = numero(v.preco);
  const m2 = numero(v.m2);
  const mediana = numero(v.mediana);
  const parecidos = numero(v.parecidos);
  const razao = numero(v.razao);
  if (id === null || situacao === null) return null;
  if (
    area === null ||
    preco === null ||
    m2 === null ||
    mediana === null ||
    parecidos === null ||
    razao === null
  ) {
    return null;
  }
  return {
    id,
    situacao,
    titulo: texto(v.titulo),
    fonte: texto(v.fonte),
    url: urlSegura(v.url),
    loteEmCondominio: v.sub === 'terreno_condominio',
    regiao: texto(v.regiao),
    bairro: texto(v.bairro),
    cidade: texto(v.cidade),
    area,
    preco,
    m2,
    mediana,
    parecidos: Math.round(parecidos),
    razao,
    porque: texto(v.porque),
    conferir: texto(v.conferir),
    conferido: v.conferido === true,
    noArDesde: texto(v.no_ar_desde),
    achadaEm: texto(v.achada_em) ?? new Date(0).toISOString(),
    decididoPor: texto(v.decidido_por),
    decididoEm: texto(v.decidido_em),
  };
}

export function lerLista(bruto: unknown): ListaDeOportunidades {
  const v = (bruto ?? {}) as Record<string, unknown>;
  const ler = (lista: unknown) =>
    (Array.isArray(lista) ? lista : [])
      .map(lerOportunidade)
      .filter((o): o is Oportunidade => o !== null);
  return { abertas: ler(v.abertas), emAndamento: ler(v.em_andamento) };
}

export async function carregarOportunidades(): Promise<ListaDeOportunidades> {
  const { data, error } = await createClient().rpc('oportunidades_lista');
  if (error) throw new Error(error.message);
  return lerLista(data);
}

// ---------------------------------------------------------------------------
// As frases do cartão
// ---------------------------------------------------------------------------

const REAIS = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const AREA = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export const reais = (valor: number): string => `R$ ${REAIS.format(Math.round(valor))}`;
export const metros = (valor: number): string => `${AREA.format(valor)} m²`;

/** "Terreno de 360 m²" ou "Lote em condomínio de 421,5 m²". */
export function tituloDoCartao(o: Oportunidade): string {
  return `${o.loteEmCondominio ? 'Lote em condomínio' : 'Terreno'} de ${metros(o.area)}`;
}

/** "Parque das Nações, Parnamirim": o bairro do anúncio e a cidade; sem eles, a região. */
export function ondeFica(o: Oportunidade): string {
  const partes = [o.bairro, o.cidade].filter((x): x is string => x !== null);
  return partes.length > 0 ? partes.join(', ') : (o.regiao ?? 'Lugar não informado');
}

/** Quanto menos o anúncio pede que a mediana dos parecidos, em porcentagem inteira. */
export function quantoMenos(o: Oportunidade): number {
  return Math.max(0, Math.round((1 - o.razao) * 100));
}

/** A largura da barra do m² deste anúncio, relativa à mediana dos parecidos (0 a 100). */
export function larguraDaBarra(o: Oportunidade): number {
  return Math.min(100, Math.max(4, Math.round(o.razao * 100)));
}

const DIA_E_MES = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Fortaleza',
});

/** "Gil foi atrás em 02/12": quem decidiu, pelo primeiro nome. */
export function quemFoiAtras(o: Oportunidade): string | null {
  if (!o.decididoPor) return null;
  const nome = o.decididoPor.split(' ')[0] ?? o.decididoPor;
  const quando = o.decididoEm ? Date.parse(o.decididoEm) : Number.NaN;
  return Number.isFinite(quando)
    ? `${nome} foi atrás em ${DIA_E_MES.format(new Date(quando))}`
    : `${nome} foi atrás`;
}

// ---------------------------------------------------------------------------
// As decisões
// ---------------------------------------------------------------------------

export type AcaoDaOportunidade = 'vamos_atras' | 'nao_serve' | 'captado' | 'nao_deu';

export const MOTIVOS_DE_NAO_SERVE = [
  { id: 'erro_no_anuncio', rotulo: 'O anúncio tem erro' },
  { id: 'nao_vendemos_isso', rotulo: 'Não é o que a Imova vende' },
  { id: 'ja_conhecemos', rotulo: 'Já conhecemos esse terreno' },
  { id: 'nao_e_barato', rotulo: 'Não é barato de verdade' },
  { id: 'outro', rotulo: 'Outro motivo' },
] as const;

export const MOTIVOS_DE_NAO_DEU = [
  { id: 'dono_nao_quis', rotulo: 'O dono não quis' },
  { id: 'erro_no_anuncio', rotulo: 'O anúncio tinha erro' },
  { id: 'nao_e_barato', rotulo: 'Não era barato de verdade' },
  { id: 'ja_conhecemos', rotulo: 'Já conhecíamos' },
  { id: 'outro', rotulo: 'Outro motivo' },
] as const;

export type ResultadoDaDecisao =
  { ok: true; situacao: string } | { ok: false; motivo: string; por: string | null };

const RECUSAS: Readonly<Record<string, string>> = {
  sem_permissao: 'Só a gestão decide as oportunidades.',
  nao_existe: 'Essa oportunidade não existe mais. Recarregue a página.',
  ja_decidida: 'Alguém já decidiu essa oportunidade.',
  nao_esta_em_andamento: 'Essa oportunidade não está mais em andamento.',
  motivo_invalido: 'Escolha o motivo.',
  acao_invalida: 'Não deu certo. Tente de novo.',
};

export function fraseDaRecusa(motivo: string, por?: string | null): string {
  if (motivo === 'ja_decidida' && por) return `${por} já decidiu essa oportunidade.`;
  return RECUSAS[motivo] ?? 'Não deu certo. Tente de novo.';
}

export async function decidirOportunidade(
  id: string,
  acao: AcaoDaOportunidade,
  motivo: string | null = null,
  nota: string | null = null,
): Promise<ResultadoDaDecisao> {
  const { data, error } = await createClient().rpc('oportunidade_decidir', {
    p_id: id,
    p_acao: acao,
    p_motivo: motivo,
    p_nota: nota && nota.trim() !== '' ? nota.trim().slice(0, 300) : null,
  });
  if (error) return { ok: false, motivo: error.message, por: null };
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok !== true) return { ok: false, motivo: String(r.motivo ?? 'falhou'), por: texto(r.por) };
  return { ok: true, situacao: String(r.situacao ?? acao) };
}
