/**
 * Oportunidades de captação (Imova, 01/12/2026): terrenos de outros anúncios que pedem por m²
 * bem menos que os parecidos da mesma região, já olhados pela IA (o agente Oportunidades).
 *
 * O banco decide tudo (migração 20261201230000): quem vê e quem decide (`app.is_manager()`), o
 * que entra na lista (`public.oportunidades_lista`) e o que cada decisão faz
 * (`public.oportunidade_decidir`: "Vamos atrás" vira tarefa no Meu dia de quem clicou; "Não
 * serve" pede o motivo; "Captado" e "Não deu" fecham a tarefa). Aqui ficam a leitura, as
 * chamadas e as frases.
 *
 * "As melhores" (01/12/2026, migração 20261201233000): a aba com as que são boas de fato. O banco
 * manda em cada cartão a conta contra os de TAMANHO QUASE IGUAL (`perto`) e se ela entra
 * (`melhor`): pelo menos 4 desse tamanho para comparar, pede pelo menos 35% menos que eles, e no
 * máximo um outro desse tamanho pede tão pouco (vários pedindo o mesmo é o preço do lugar).
 *
 * "Direto com o dono" (23/12/2026, migração 20261223150000): os terrenos anunciados pelo próprio
 * dono e sem imobiliária. Entram baratos ou não, sem IA, e podem não ter com quem comparar. O
 * CRM não fala com o dono: a tela dá a mensagem pronta, e quem abre o anúncio e fala é a equipe.
 *
 * "Parecem ser do dono" (23/12/2026, migração 20261223200000): o anunciante só tem aquele anúncio no
 * portal e ninguém mais anuncia o terreno. É suspeita: ficam num grupo à parte da mesma aba, sem
 * mensagem pronta, e o cartão pede para conferir quem anuncia.
 */
import { createClient } from '@/lib/supabase/client';

export type SituacaoDaOportunidade = 'aberta' | 'vamos_atras';

/** A conta contra os de tamanho quase igual (área de 0,8x a 1,25x). */
export interface ContaDoMesmoTamanho {
  readonly n: number;
  readonly mediana: number;
  readonly razao: number;
  /** Quantos outros desse tamanho pedem tão pouco (até 20% acima do m² deste). */
  readonly iguais: number;
}

/** O dono achado ("Achei o dono", 10/12/2026) e onde o negócio dele está no funil de Captação. */
export interface DonoDaOportunidade {
  readonly nome: string;
  readonly etapa: string | null;
  /** A ficha dele, só caminho interno. */
  readonly link: string | null;
}

/** O que há em anúncio de imobiliária parecido com o terreno do dono: é para comparar, não é prova. */
export interface NaImobiliaria {
  readonly parecidos: number;
  /** O anúncio mais próximo, só se for http(s). */
  readonly url: string | null;
}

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
  /** Nula só no terreno do dono sem parecidos na região. */
  readonly mediana: number | null;
  readonly parecidos: number;
  readonly razao: number | null;
  /** A conta do mesmo tamanho; null quando não há nenhum desse tamanho para comparar. */
  readonly perto: ContaDoMesmoTamanho | null;
  /** Entre as melhores (a regra é do banco). */
  readonly melhor: boolean;
  readonly porque: string | null;
  readonly conferir: string | null;
  readonly conferido: boolean;
  readonly noArDesde: string | null;
  readonly achadaEm: string;
  readonly decididoPor: string | null;
  readonly decididoEm: string | null;
  /** Com o dono achado, Captado e Não deu passam a ser do funil de Captação. */
  readonly dono: DonoDaOportunidade | null;
  /** Anunciado pelo próprio dono, sem imobiliária (confirmado pelo portal, ou só parece). */
  readonly doDono: boolean;
  /** Só parece ser do dono: o anunciante tem um anúncio só. Nunca verdadeiro sem `doDono`. */
  readonly donoProvavel: boolean;
  /** Só no terreno do dono, e só quando há algo parecido. */
  readonly naImobiliaria: NaImobiliaria | null;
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

/** Só caminho de dentro do CRM vira link: "/parceiros/…", nunca "//outro-site" nem "/\\outro-site". */
export function caminhoInterno(valor: unknown): string | null {
  const v = texto(valor);
  return v !== null && /^\/(?![/\\])[^\s\\]*$/.test(v) ? v : null;
}

function lerDono(bruto: unknown): DonoDaOportunidade | null {
  const v = (bruto ?? {}) as Record<string, unknown>;
  const nome = texto(v.nome);
  if (nome === null) return null;
  return { nome, etapa: texto(v.etapa), link: caminhoInterno(v.link) };
}

function lerNaImobiliaria(bruto: unknown): NaImobiliaria | null {
  const v = (bruto ?? {}) as Record<string, unknown>;
  const parecidos = numero(v.parecidos);
  if (parecidos === null || parecidos < 1) return null;
  return { parecidos: Math.round(parecidos), url: urlSegura(v.url) };
}

function lerPerto(bruto: unknown): ContaDoMesmoTamanho | null {
  const v = (bruto ?? {}) as Record<string, unknown>;
  const n = numero(v.n);
  const mediana = numero(v.mediana);
  const razao = numero(v.razao);
  const iguais = numero(v.iguais);
  if (n === null || n < 1 || mediana === null || razao === null || iguais === null) return null;
  return { n: Math.round(n), mediana, razao, iguais: Math.round(iguais) };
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
  const doDono = v.do_dono === true;
  if (id === null || situacao === null) return null;
  if (area === null || preco === null || m2 === null || parecidos === null) return null;
  // Sem a conta não há cartão, menos no terreno do dono: ali o que importa é não ter imobiliária.
  if (!doDono && (mediana === null || razao === null)) return null;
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
    perto: lerPerto(v.perto),
    melhor: v.melhor === true,
    porque: texto(v.porque),
    conferir: texto(v.conferir),
    conferido: v.conferido === true,
    noArDesde: texto(v.no_ar_desde),
    achadaEm: texto(v.achada_em) ?? new Date(0).toISOString(),
    decididoPor: texto(v.decidido_por),
    decididoEm: texto(v.decidido_em),
    dono: lerDono(v.dono),
    doDono,
    donoProvavel: doDono && v.dono_provavel === true,
    naImobiliaria: doDono ? lerNaImobiliaria(v.na_imobiliaria) : null,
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

/** As da aba "As melhores": só as marcadas pelo banco, as mais abaixo dos do mesmo tamanho primeiro. */
export function asMelhores(lista: readonly Oportunidade[]): Oportunidade[] {
  return lista
    .filter((o) => o.melhor)
    .sort((a, b) => (a.perto?.razao ?? 1) - (b.perto?.razao ?? 1));
}

/** As da aba "Direto com o dono": as mais baratas para a região primeiro; sem conta, no fim. */
export function asDoDono(lista: readonly Oportunidade[]): Oportunidade[] {
  return lista
    .filter((o) => o.doDono)
    .sort((a, b) => (a.razao ?? Infinity) - (b.razao ?? Infinity) || 0);
}

/** Os dois grupos da aba: o que o portal confirma e o que só parece ser do dono. */
export function separarDoDono(lista: readonly Oportunidade[]): {
  confirmados: Oportunidade[];
  provaveis: Oportunidade[];
} {
  const todos = asDoDono(lista);
  return {
    confirmados: todos.filter((o) => !o.donoProvavel),
    provaveis: todos.filter((o) => o.donoProvavel),
  };
}

export type AbaDasOportunidades = 'todas' | 'dono' | 'melhores';

/** `?aba=melhores` e `?aba=dono` abrem as abas delas (são o caminho do aviso no celular). */
export function abaDaUrl(valor: unknown): AbaDasOportunidades {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return v === 'melhores' || v === 'dono' ? v : 'todas';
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
  return o.razao === null ? 0 : Math.max(0, Math.round((1 - o.razao) * 100));
}

/** "56% menos", "na média" (até 3% de diferença) ou "20% a mais": o terreno do dono pode ser caro. */
export function comparado(o: Oportunidade): string | null {
  if (o.razao === null) return null;
  const pct = Math.round((1 - o.razao) * 100);
  if (Math.abs(pct) <= 3) return 'na média';
  return pct > 0 ? `${pct}% menos` : `${-pct}% a mais`;
}

/** Pede menos que os parecidos, fora da faixa do "na média": é o que o selo destaca. */
export function pedeMenos(o: Oportunidade): boolean {
  return o.razao !== null && Math.round((1 - o.razao) * 100) > 3;
}

/** "2 anúncios de imobiliária se parecem com este." */
export function fraseDaImobiliaria(x: NaImobiliaria): string {
  return x.parecidos === 1
    ? 'Um anúncio de imobiliária se parece com este terreno. Compare as fotos antes de falar com o dono.'
    : `${x.parecidos} anúncios de imobiliária se parecem com este terreno. Compare as fotos antes de falar com o dono.`;
}

/**
 * A primeira mensagem ao dono, para copiar e mandar pelo anúncio. Texto fixo, sem IA: se apresenta,
 * diz de onde veio e pergunta logo se já há corretor. Não promete nada nem fala de preço.
 */
export function mensagemParaODono(o: Oportunidade): string {
  return (
    `Olá! Vi o seu anúncio do ${o.loteEmCondominio ? 'lote' : 'terreno'} de ${metros(o.area)} em ${ondeFica(o)}. ` +
    'Aqui é da Imova, imobiliária de Natal. Ele ainda está à venda? ' +
    'E algum corretor ou imobiliária já está vendendo para você?'
  );
}

/**
 * "Os 13 de tamanho quase igual pedem R$ 660/m²: este pede 58% menos." O porquê de estar entre
 * as melhores, dito com a conta do mesmo tamanho.
 */
export function fraseDoMesmoTamanho(o: Oportunidade): string | null {
  if (!o.perto) return null;
  const menos = Math.max(0, Math.round((1 - o.perto.razao) * 100));
  const quem = o.perto.n === 1 ? 'O único' : `Os ${o.perto.n}`;
  const pede = o.perto.n === 1 ? 'pede' : 'pedem';
  return `${quem} de tamanho quase igual ${pede} ${reais(o.perto.mediana)}/m²: este pede ${menos}% menos.`;
}

/** "Nenhum outro desse tamanho pede tão pouco." */
export function fraseDosIguais(o: Oportunidade): string | null {
  if (!o.perto) return null;
  if (o.perto.iguais === 0) return 'Nenhum outro desse tamanho pede tão pouco.';
  if (o.perto.iguais === 1) return 'Só um outro desse tamanho pede tão pouco.';
  return `Outros ${o.perto.iguais} desse tamanho pedem tão pouco.`;
}

/** A largura da barra do m² deste anúncio, relativa à mediana dos parecidos (0 a 100). */
export function larguraDaBarra(o: Oportunidade): number {
  return Math.min(100, Math.max(4, Math.round((o.razao ?? 0) * 100)));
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
  segue_no_funil: 'O dono já está no funil de Captação: a oportunidade fecha por lá.',
  ja_tem_dono: 'Alguém já informou o dono desta oportunidade.',
  nome_obrigatorio: 'Escreva o nome do dono.',
  telefone_invalido: 'Esse WhatsApp não parece certo. Confira o DDD e os números.',
  telefone_suprimido: 'Esse número pediu para não receber contato da Imova.',
  ficha_de_parceiro:
    'Esse número é de um Inquilino ou Colaborador. Se ele for mesmo o dono, troque a etiqueta para Proprietário na ficha e tente de novo.',
  dono_ja_captado:
    'Esse dono já tem um imóvel captado com a Imova. Siga com ele pela ficha e use "Captado" ou "Não deu" aqui.',
  tente_de_novo: 'Alguém cadastrou esse número agora mesmo. Tente de novo.',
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

// ---------------------------------------------------------------------------
// "Achei o dono" (10/12/2026)
// ---------------------------------------------------------------------------

export type ResultadoDoDono =
  { ok: true; link: string | null; fichaNova: boolean } | { ok: false; motivo: string };

/**
 * O nome e o WhatsApp do dono viram ficha de Proprietário (ou a ficha que já tem esse número) e
 * cartão no funil de Captação, em Contatado. A regra é do banco (`oportunidade_achei_o_dono`).
 */
export async function acharODono(
  id: string,
  nome: string,
  whatsapp: string,
  nota: string | null = null,
): Promise<ResultadoDoDono> {
  const { data, error } = await createClient().rpc('oportunidade_achei_o_dono', {
    p_id: id,
    p_nome: nome.trim(),
    p_whatsapp: whatsapp.trim(),
    p_nota: nota && nota.trim() !== '' ? nota.trim().slice(0, 300) : null,
  });
  if (error) return { ok: false, motivo: error.message };
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok !== true) return { ok: false, motivo: String(r.motivo ?? 'falhou') };
  return { ok: true, link: caminhoInterno(r.link), fichaNova: r.ficha_nova === true };
}

/** "Contatado no funil de Captação": a frase de onde o dono está. */
export function ondeEstaODono(dono: DonoDaOportunidade): string {
  return dono.etapa ? `${dono.etapa} no funil de Captação` : 'No funil de Captação';
}
