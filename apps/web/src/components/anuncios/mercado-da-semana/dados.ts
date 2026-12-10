import { createClient } from '@/lib/supabase/client';

/**
 * Conferir o mercado da semana (Imova, 10/12/2026): a leitura de
 * `public.mercado_amostra_da_semana`, a resposta por `public.mercado_conferir` e as
 * frases da tela. Basta conferir 1 anúncio por semana para as vantagens aprovadas
 * continuarem aprovadas (`app.mercado_amostra_em_dia`).
 */

export const CHAVE_DO_MERCADO_DA_SEMANA = ['anuncios', 'mercado-da-semana'] as const;

export type Resposta =
  | 'confere'
  | 'preco_diferente'
  | 'area_diferente'
  | 'tipo_ou_lugar_errado'
  | 'saiu_do_ar'
  | 'repetido'
  | 'e_imovel_nosso'
  | 'nao_consegui'
  | 'errado';

export interface ItemDaAmostra {
  readonly id: number;
  readonly estrato: 'A' | 'B' | 'C';
  readonly tipo: 'anuncio' | 'proximidade' | 'obra' | 'indice';
  readonly fonte: string;
  readonly link: string;
  readonly resumo: Readonly<Record<string, unknown>>;
  readonly resposta: Resposta | null;
  readonly valor_visto: Readonly<Record<string, unknown>> | null;
  readonly conferido_por: string | null;
  readonly conferido_em: string | null;
}

export interface AmostraDaSemana {
  readonly semana: string | null;
  readonly em_dia: boolean;
  /**
   * Falta conferir para as vantagens aprovadas continuarem valendo na próxima coleta
   * (`app.mercado_conferencia_pendente`, desde os consertos de 10/12). Ausente no banco
   * de antes dos consertos: aí vale a conta antiga (nada conferido nesta semana).
   */
  readonly pendente?: boolean;
  /** O último dia para conferir (o dia antes da próxima coleta), "AAAA-MM-DD". */
  readonly prazo?: string | null;
  /** A próxima coleta (segunda ou quinta), "AAAA-MM-DD". */
  readonly proxima_coleta?: string | null;
  readonly vence_em: string | null;
  readonly conferidos_na_semana: number;
  readonly aprovadas: number;
  readonly itens: readonly ItemDaAmostra[];
}

export async function carregarAmostra(): Promise<AmostraDaSemana | null> {
  const { data, error } = await createClient().rpc('mercado_amostra_da_semana');
  if (error) throw new Error(error.message);
  return (data as AmostraDaSemana | null) ?? null;
}

const MOTIVOS: Readonly<Record<string, string>> = {
  item_desconhecido: 'Este anúncio não está mais na amostra. A lista foi atualizada.',
  ja_conferido: 'Alguém já conferiu este anúncio. A lista foi atualizada.',
  amostra_vencida: 'A amostra desta semana já venceu. Na segunda sai a nova.',
  resposta_invalida: 'Escolha uma das respostas.',
  codigo_do_imovel_obrigatorio:
    'Não achei esse código entre os nossos imóveis. Confira e digite de novo (por exemplo, TE0007).',
  preco_visto_obrigatorio: 'Diga o preço que aparece no anúncio.',
  area_vista_obrigatoria: 'Diga a área que aparece no anúncio.',
};

export async function responder(
  item: number,
  resposta: Resposta,
  valor?: Record<string, unknown>,
): Promise<{ ok: true; vantagensSuspensas: number } | { ok: false; frase: string }> {
  let data: unknown;
  try {
    const r = await createClient().rpc('mercado_conferir', {
      p_item: item,
      p_resposta: resposta,
      p_valor: valor ?? null,
    });
    if (r.error) return { ok: false, frase: 'Não deu certo. Confira a internet e tente de novo.' };
    data = r.data;
  } catch {
    return { ok: false, frase: 'Não deu certo. Confira a internet e tente de novo.' };
  }
  const r = data as { ok: boolean; motivo?: string; vantagens_suspensas?: number } | null;
  if (!r?.ok)
    return { ok: false, frase: MOTIVOS[r?.motivo ?? ''] ?? 'Não deu certo. Tente de novo.' };
  return { ok: true, vantagensSuspensas: Math.max(0, Number(r.vantagens_suspensas) || 0) };
}

/**
 * As respostas que tiram da IA as vantagens que usam o anúncio (`public.mercado_conferir`
 * chama `app.mercado_argumentos_suspender`): elas voltam para aprovação.
 */
export const RESPOSTAS_QUE_SUSPENDEM: ReadonlySet<Resposta> = new Set<Resposta>([
  'preco_diferente',
  'area_diferente',
  'tipo_ou_lugar_errado',
  'repetido',
  'e_imovel_nosso',
  'errado',
]);

/** O aviso depois de responder: o que aconteceu com as vantagens. */
export function fraseDepoisDeResponder(resposta: Resposta, vantagensSuspensas: number): string {
  if (resposta === 'nao_consegui')
    return 'Anotado. Tente outro anúncio da lista: "não consegui" não conta como conferido.';
  if (vantagensSuspensas <= 0) return 'Conferido. Obrigado!';
  return vantagensSuspensas === 1
    ? 'Conferido. Por causa dessa resposta, 1 vantagem que usava este anúncio saiu da IA e voltou para aprovação.'
    : `Conferido. Por causa dessa resposta, ${vantagensSuspensas} vantagens que usavam este anúncio saíram da IA e voltaram para aprovação.`;
}

/**
 * O número digitado como a pessoa fala: "850 mil", "1,2 milhão", "R$ 2.500.000,00",
 * "2500000.00", "600 m²". Nulo quando não dá para entender.
 */
export function lerNumero(digitado: string): number | null {
  let t = digitado
    .toLowerCase()
    .replace(/r\$|m²|m2|reais/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  let vezes = 1;
  const mult = /\s*(milh(?:ão|ao|ões|oes)|mi|mil|k)\s*$/.exec(t);
  if (mult) {
    vezes = mult[1] === 'mil' || mult[1] === 'k' ? 1_000 : 1_000_000;
    t = t.slice(0, mult.index).trim();
  }
  t = t.replace(/\s/g, '');
  if (!/^\d[\d.,]*$/.test(t) || /[.,]$/.test(t)) return null;
  const pontos = (t.match(/\./g) ?? []).length;
  const virgulas = (t.match(/,/g) ?? []).length;
  let n: number;
  if (pontos > 0 && virgulas > 0) {
    // Os dois: o último é o decimal.
    const dec = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
    const mil = dec === ',' ? '.' : ',';
    if ((t.match(new RegExp(`\\${dec}`, 'g')) ?? []).length > 1) return null;
    n = Number(t.split(mil).join('').replace(dec, '.'));
  } else if (virgulas > 0) {
    n = virgulas === 1 ? Number(t.replace(',', '.')) : Number(t.split(',').join(''));
  } else if (pontos > 1) {
    n = Number(t.split('.').join(''));
  } else if (pontos === 1) {
    // "2.500" é milhar; "2500000.00" e "1.5" são decimais.
    n = /\.\d{3}$/.test(t) && !mult ? Number(t.replace('.', '')) : Number(t);
  } else {
    n = Number(t);
  }
  n *= vezes;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// ---------------------------------------------------------------------------
// Frases
// ---------------------------------------------------------------------------

/** As respostas de um anúncio, na ordem da tela. As que pedem um número dizem qual. */
export const RESPOSTAS_DO_ANUNCIO: readonly {
  resposta: Resposta;
  rotulo: string;
  pede?: 'preco' | 'area' | 'codigo';
}[] = [
  { resposta: 'confere', rotulo: 'Confere' },
  { resposta: 'preco_diferente', rotulo: 'Preço diferente', pede: 'preco' },
  { resposta: 'area_diferente', rotulo: 'Área diferente', pede: 'area' },
  { resposta: 'tipo_ou_lugar_errado', rotulo: 'Lugar ou tipo errado' },
  { resposta: 'saiu_do_ar', rotulo: 'Saiu do ar' },
  { resposta: 'repetido', rotulo: 'Repetido' },
  { resposta: 'e_imovel_nosso', rotulo: 'É imóvel nosso', pede: 'codigo' },
  { resposta: 'nao_consegui', rotulo: 'Não consegui abrir' },
];

export const RESPOSTAS_DE_OUTRO: readonly { resposta: Resposta; rotulo: string }[] = [
  { resposta: 'confere', rotulo: 'Confere' },
  { resposta: 'errado', rotulo: 'Está errado' },
  { resposta: 'nao_consegui', rotulo: 'Não consegui abrir' },
];

export function rotuloDaResposta(r: Resposta): string {
  if (r === 'errado') return 'Está errado';
  return RESPOSTAS_DO_ANUNCIO.find((x) => x.resposta === r)?.rotulo ?? r;
}

const numero = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

export function reais(v: number): string {
  return v.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

const TIPOS: Readonly<Record<string, string>> = {
  terreno: 'Terreno',
  casa: 'Casa',
  apartamento: 'Apartamento',
  cobertura: 'Cobertura',
  sala_comercial: 'Sala comercial',
  loja: 'Loja',
  galpao: 'Galpão',
};

/** "Terreno em Pipa, Tibau do Sul" — o que o CRM guardou, numa linha. */
export function tituloDoItem(i: Pick<ItemDaAmostra, 'tipo' | 'resumo'>): string {
  if (i.tipo === 'obra') return texto(i.resumo.nome) ?? 'Obra pública';
  if (i.tipo === 'proximidade') return texto(i.resumo.nome) ?? 'Lugar próximo';
  if (i.tipo === 'indice') return texto(i.resumo.serie) ?? 'Índice de preço';
  const tipo = TIPOS[texto(i.resumo.sub) ?? texto(i.resumo.tipo) ?? ''] ?? 'Imóvel';
  const lugar = [texto(i.resumo.bairro), texto(i.resumo.cidade)].filter(Boolean).join(', ');
  return lugar ? `${tipo} em ${lugar}` : tipo;
}

/** Os números que a pessoa compara com a página: preço, área e quartos. */
export function numerosDoItem(
  i: Pick<ItemDaAmostra, 'resumo'>,
): { rotulo: string; valor: string }[] {
  const preco = numero(i.resumo.preco);
  const area = numero(i.resumo.area);
  const quartos = numero(i.resumo.quartos);
  return [
    preco ? { rotulo: 'Preço', valor: reais(preco) } : null,
    area ? { rotulo: 'Área', valor: `${area.toLocaleString('pt-BR')} m²` } : null,
    quartos ? { rotulo: 'Quartos', valor: String(quartos) } : null,
  ].filter((x): x is { rotulo: string; valor: string } => x !== null);
}

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const;

/** "domingo, 13/12", de uma data "AAAA-MM-DD". */
export function diaEData(iso: string | null | undefined): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const data = new Date(Date.UTC(a, m - 1, d));
  if (Number.isNaN(data.getTime())) return null;
  return `${DIAS[data.getUTCDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

/** "domingo, 13/12": o dia antes do vencimento da amostra (para o banco de antes dos consertos). */
export function prazo(venceEm: string | null): string | null {
  if (!venceEm || !/^\d{4}-\d{2}-\d{2}$/.test(venceEm)) return null;
  const [a, m, d] = venceEm.split('-').map(Number) as [number, number, number];
  const antes = new Date(Date.UTC(a, m - 1, d - 1));
  return diaEData(antes.toISOString().slice(0, 10));
}

/** Falta conferir para a próxima coleta? Sem o campo novo do banco, a conta antiga. */
export function falta(a: Pick<AmostraDaSemana, 'pendente' | 'conferidos_na_semana'>): boolean {
  return a.pendente ?? a.conferidos_na_semana === 0;
}

/** A frase do topo, que diz o que acontece com as vantagens. */
export function fraseDaSituacao(
  a: Pick<
    AmostraDaSemana,
    'pendente' | 'prazo' | 'proxima_coleta' | 'conferidos_na_semana' | 'aprovadas' | 'vence_em'
  > & { readonly itens?: readonly unknown[] },
): string {
  if (a.itens && a.itens.length === 0)
    return 'A amostra desta semana ainda não foi sorteada. Ela sai na segunda, depois da coleta.';
  const um = a.aprovadas === 1;
  const quem = um
    ? 'a vantagem aprovada'
    : a.aprovadas > 1
      ? `as ${a.aprovadas} vantagens aprovadas`
      : 'as vantagens que vocês aprovarem';
  const coleta = diaEData(a.proxima_coleta);
  const naColeta = coleta ? `na coleta de ${coleta.split(',')[0]}` : 'na próxima coleta';
  if (!falta(a)) {
    const Quem = quem.charAt(0).toUpperCase() + quem.slice(1);
    return `Em dia. ${Quem} ${um ? 'continua' : 'continuam'} valendo ${coleta ? `na coleta de ${coleta}` : 'na próxima coleta'}.`;
  }
  const ate = diaEData(a.prazo) ?? prazo(a.vence_em);
  return `Confira pelo menos 1 anúncio${ate ? ` até ${ate}` : ' nesta semana'}. Sem isso, ${quem} ${um ? 'volta' : 'voltam'} para aprovação ${naColeta}.`;
}

/**
 * Responder só depois de abrir (10/12/2026): sem isso, dava para tocar "Confere" sem olhar,
 * só para o aviso parar. A marca fica guardada nesta aba do navegador, por item, para valer
 * também quando a pessoa volta da outra aba ou recarrega a página.
 */
const CHAVE_DO_ABERTO = (id: string | number) => `mercado-da-semana:abriu:${id}`;

export function jaAbriu(
  id: string | number,
  guarda: Pick<Storage, 'getItem'> | null = sessaoDoNavegador(),
): boolean {
  try {
    return guarda?.getItem(CHAVE_DO_ABERTO(id)) === '1';
  } catch {
    return false;
  }
}

export function marcarAberto(
  id: string | number,
  guarda: Pick<Storage, 'setItem'> | null = sessaoDoNavegador(),
): void {
  try {
    guarda?.setItem(CHAVE_DO_ABERTO(id), '1');
  } catch {
    // Sem sessionStorage (modo privado antigo): vale só enquanto a tela estiver aberta.
  }
}

function sessaoDoNavegador(): Storage | null {
  return typeof window === 'undefined' ? null : window.sessionStorage;
}
