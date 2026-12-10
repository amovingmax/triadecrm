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
  item_desconhecido: 'Este anúncio não está mais na amostra. Recarregue a página.',
  ja_conferido: 'Alguém já conferiu este anúncio. Recarregue a página.',
  amostra_vencida: 'A amostra desta semana já venceu. Na segunda sai a nova.',
  resposta_invalida: 'Escolha uma das respostas.',
  codigo_do_imovel_obrigatorio: 'Diga o código do nosso imóvel (por exemplo, TE0007).',
  preco_visto_obrigatorio: 'Diga o preço que aparece no anúncio.',
  area_vista_obrigatoria: 'Diga a área que aparece no anúncio.',
};

export async function responder(
  item: number,
  resposta: Resposta,
  valor?: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; frase: string }> {
  const { data, error } = await createClient().rpc('mercado_conferir', {
    p_item: item,
    p_resposta: resposta,
    p_valor: valor ?? null,
  });
  if (error) return { ok: false, frase: error.message };
  const r = data as { ok: boolean; motivo?: string };
  if (!r?.ok)
    return { ok: false, frase: MOTIVOS[r?.motivo ?? ''] ?? 'Não deu certo. Tente de novo.' };
  return { ok: true };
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

/** "até 13/12" (o dia antes do vencimento, que é a segunda seguinte). */
export function prazo(venceEm: string | null): string | null {
  if (!venceEm) return null;
  const d = new Date(`${venceEm}T12:00:00-03:00`);
  if (Number.isNaN(d.getTime())) return null;
  d.setDate(d.getDate() - 1);
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Fortaleza',
  });
}

/** A frase do topo, que diz o que acontece com as vantagens. */
export function fraseDaSituacao(
  a: Pick<AmostraDaSemana, 'conferidos_na_semana' | 'aprovadas' | 'vence_em'>,
): string {
  const um = a.aprovadas === 1;
  const quem = um
    ? 'a vantagem aprovada'
    : a.aprovadas > 1
      ? `as ${a.aprovadas} vantagens aprovadas`
      : 'as vantagens que vocês aprovarem';
  if (a.conferidos_na_semana > 0) {
    const Quem = quem.charAt(0).toUpperCase() + quem.slice(1);
    return `Conferido nesta semana. ${Quem} ${um ? 'continua' : 'continuam'} valendo na próxima coleta.`;
  }
  const ate = prazo(a.vence_em);
  return `Confira pelo menos 1 anúncio${ate ? ` até ${ate}` : ' nesta semana'}. Sem isso, ${quem} ${um ? 'volta' : 'voltam'} para aprovação na próxima coleta.`;
}
