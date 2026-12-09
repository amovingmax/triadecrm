/**
 * O público de cada anúncio (Prospecção, Imova, 02/12/2026): quem compra, por quê, o que
 * pergunta e onde achar, e quem da base combina.
 *
 * O banco decide tudo (migração 20261202100000): quem vê (`app.is_manager()`), o que a IA
 * escreveu e quem entra na lista (`public.publico_do_anuncio`), e o "Não combina"
 * (`public.publico_nao_combina`). O acerto é do banco também: a equipe chamou depois da
 * sugestão e a pessoa respondeu em até 7 dias. Aqui ficam a leitura, as chamadas e as frases.
 * Ninguém é chamado daqui: "Abrir a conversa" leva à conversa, e quem escreve é a equipe.
 */
import { createClient } from '@/lib/supabase/client';

export type SituacaoDoPublico = 'ainda_nao' | 'na_fila' | 'pronto' | 'erro';

export interface QuemCombina {
  readonly id: string;
  readonly conversaId: string;
  readonly nome: string;
  readonly temperatura: string | null;
  readonly codigos: readonly string[];
  readonly porque: string;
  readonly contatoEm: string | null;
  readonly respondeuEm: string | null;
}

export interface PublicoDoAnuncio {
  readonly situacao: SituacaoDoPublico;
  readonly feitoEm: string | null;
  readonly quemCompra: string | null;
  readonly finalidades: readonly string[];
  readonly pagamentos: readonly string[];
  readonly porQue: string | null;
  readonly perguntas: string | null;
  readonly ondeAchar: string | null;
  readonly combina: readonly QuemCombina[];
}

export const chaveDoPublico = (anuncioId: string) => ['publico-do-anuncio', anuncioId] as const;

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const textos = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(texto).filter((x): x is string => x !== null) : [];

function lerQuemCombina(bruto: unknown): QuemCombina | null {
  const v = (bruto ?? {}) as Record<string, unknown>;
  const id = texto(v.id);
  const conversaId = texto(v.conversation_id);
  const porque = texto(v.porque);
  if (id === null || conversaId === null || porque === null) return null;
  return {
    id,
    conversaId,
    nome: texto(v.nome) ?? 'Cliente sem nome',
    temperatura: texto(v.temperatura),
    codigos: textos(v.codigos),
    porque,
    contatoEm: texto(v.contato_em),
    respondeuEm: texto(v.respondeu_em),
  };
}

/** O que o banco manda; sem resposta (quem não é da gestão), nada. */
export function lerPublico(bruto: unknown): PublicoDoAnuncio | null {
  if (bruto === null || typeof bruto !== 'object') return null;
  const v = bruto as Record<string, unknown>;
  const situacao: SituacaoDoPublico =
    v.situacao === 'na_fila' || v.situacao === 'pronto' || v.situacao === 'erro'
      ? v.situacao
      : 'ainda_nao';
  return {
    situacao,
    feitoEm: texto(v.feito_em),
    quemCompra: texto(v.quem_compra),
    finalidades: textos(v.finalidades),
    pagamentos: textos(v.pagamentos),
    porQue: texto(v.por_que),
    perguntas: texto(v.perguntas),
    ondeAchar: texto(v.onde_achar),
    combina: (Array.isArray(v.combina) ? v.combina : [])
      .map(lerQuemCombina)
      .filter((x): x is QuemCombina => x !== null),
  };
}

export const chaveDoLoteDoAnuncio = (anuncioId: string) =>
  ['publico-do-anuncio', anuncioId, 'lote'] as const;

/**
 * O lote que a Prospecção deixou pronto na aba Lotes para este anúncio (09/12/2026),
 * se existe, ninguém excluiu e o anúncio está no ar. Devolve o id.
 */
export async function carregarLoteDoAnuncio(anuncioId: string): Promise<string | null> {
  // Só com o anúncio no ar: fora do ar, o lote some da aba Lotes.
  const { data, error } = await createClient()
    .from('lotes_de_clientes')
    .select('id, anuncio:anuncios!inner(situacao, excluido_em)')
    .eq('anuncio_id', anuncioId)
    .eq('feito_por', 'prospeccao')
    .eq('anuncio.situacao', 'no_ar')
    .is('anuncio.excluido_em', null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { id: string } | null)?.id ?? null;
}

export async function carregarPublico(anuncioId: string): Promise<PublicoDoAnuncio | null> {
  const { data, error } = await createClient().rpc('publico_do_anuncio', {
    p_anuncio: anuncioId,
  });
  if (error) throw new Error(error.message);
  return lerPublico(data);
}

export async function marcarNaoCombina(id: string): Promise<{ ok: boolean; frase: string | null }> {
  const { data, error } = await createClient().rpc('publico_nao_combina', { p_id: id });
  if (error) return { ok: false, frase: 'Não deu certo. Tente de novo.' };
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok === true) return { ok: true, frase: null };
  return {
    ok: false,
    frase:
      r.motivo === 'sem_permissao'
        ? 'Só a gestão mexe nesta lista.'
        : 'Essa pessoa já saiu da lista. Recarregue a página.',
  };
}

// ---------------------------------------------------------------------------
// As frases
// ---------------------------------------------------------------------------

const ROTULOS_DE_FINALIDADE: Readonly<Record<string, string>> = {
  morar: 'Morar',
  investir: 'Investir',
  construir: 'Construir',
  incorporar: 'Incorporar',
  temporada: 'Temporada',
  uso_comercial: 'Uso comercial',
  renda_aluguel: 'Renda de aluguel',
};

const ROTULOS_DE_PAGAMENTO: Readonly<Record<string, string>> = {
  a_vista: 'À vista',
  financiamento: 'Financiamento',
  fgts: 'FGTS',
  parcelado: 'Parcelado',
  permuta: 'Permuta',
};

export const rotuloDaFinalidade = (f: string): string => ROTULOS_DE_FINALIDADE[f] ?? f;
export const rotuloDoPagamento = (p: string): string => ROTULOS_DE_PAGAMENTO[p] ?? p;

const DIA_E_MES = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Fortaleza',
});

const dia = (iso: string | null): string | null => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? DIA_E_MES.format(new Date(t)) : null;
};

/** "Revisto em 03/12", ou o que está acontecendo. */
export function fraseDaSituacao(p: PublicoDoAnuncio): string {
  if (p.situacao === 'ainda_nao') {
    return 'A Prospecção ainda não olhou este anúncio. Ela olha 30 minutos depois de alguém mexer nele, e de novo quando a coleta do mercado acaba (segunda e quinta).';
  }
  if (p.quemCompra === null) {
    return p.situacao === 'erro'
      ? 'A Prospecção não conseguiu olhar este anúncio. Ela tenta de novo na próxima rodada.'
      : 'A Prospecção está olhando este anúncio.';
  }
  const quando = dia(p.feitoEm);
  return `${p.situacao === 'na_fila' ? 'Revendo agora. ' : ''}${quando ? `Revisto em ${quando}.` : ''}`.trim();
}

/** "Chamado em 03/12 · respondeu em 04/12", "Chamado em 03/12 · ainda não respondeu" ou nulo. */
export function fraseDoContato(q: QuemCombina): string | null {
  const chamado = dia(q.contatoEm);
  if (chamado === null) return null;
  const respondeu = dia(q.respondeuEm);
  return respondeu === null
    ? `Chamado em ${chamado} · ainda não respondeu`
    : `Chamado em ${chamado} · respondeu em ${respondeu}`;
}

/** "Perguntou do TE0004" ou "Perguntou do TE0004 e do TE0006". */
export function fraseDosCodigos(codigos: readonly string[]): string | null {
  if (codigos.length === 0) return null;
  if (codigos.length === 1) return `Perguntou do ${codigos[0]}`;
  return `Perguntou do ${codigos.slice(0, -1).join(', do ')} e do ${codigos[codigos.length - 1]}`;
}

/** O link da conversa do cliente, no formato que o resto do CRM usa. */
export const linkDaConversa = (conversaId: string): string =>
  `/conversas?cliente=${encodeURIComponent(conversaId)}`;
