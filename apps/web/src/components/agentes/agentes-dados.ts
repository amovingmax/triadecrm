/**
 * A aba Agentes, Etapa 1: o painel (Imova, 03/12/2026).
 *
 * O banco monta tudo (`public.agentes_painel`, migração 20261203100000): por agente, o que faz
 * agora, a última tarefa, as feitas e os erros de hoje e da semana, o que entregou, o que deu
 * certo e o que está esperando a equipe, com o endereço de cada item. Teste e treino não contam.
 * A lista do que cada um fez vem do diário (`public.agentes_diario_ver`, 20261130160000). Aqui
 * ficam a leitura, os nomes e as frases. Nada aqui chama a IA nem grava.
 */
import { FICHAS_DOS_AGENTES } from '@komune/prompts';

import { createClient } from '@/lib/supabase/client';

export const AGENTES = [
  'corretor',
  'funil',
  'oportunidades',
  'prospeccao',
  'avaliadora',
  'cientista',
] as const;
export type Agente = (typeof AGENTES)[number];

/** O nome e a função de cada um; a função é a da ficha aprovada pelo dono em 04/12 (`@komune/prompts`). */
export const QUEM: Readonly<Record<Agente, { nome: string; funcao: string }>> = {
  corretor: { nome: 'Corretor', funcao: FICHAS_DOS_AGENTES.corretor.funcao },
  funil: { nome: 'Funil', funcao: FICHAS_DOS_AGENTES.funil.funcao },
  oportunidades: { nome: 'Oportunidades', funcao: FICHAS_DOS_AGENTES.oportunidades.funcao },
  prospeccao: { nome: 'Prospecção', funcao: FICHAS_DOS_AGENTES.prospeccao.funcao },
  avaliadora: { nome: 'Avaliadora', funcao: FICHAS_DOS_AGENTES.avaliadora.funcao },
  cientista: { nome: 'Cientista', funcao: FICHAS_DOS_AGENTES.cientista.funcao },
};

export interface Contagem {
  readonly feitas: number;
  readonly erros: number;
}

export interface ItemEsperando {
  readonly tipo: string;
  readonly nome: string | null;
  readonly detalhe: string | null;
  readonly link: string;
}

export interface CartaoDoAgente {
  readonly agente: Agente;
  readonly agora: number;
  readonly ultima: { tarefa: string; situacao: string; em: string | null } | null;
  readonly hoje: Contagem;
  readonly semana: Contagem;
  readonly ultimoErro: string | null;
  readonly entregas: Readonly<Record<string, number>>;
  readonly acertos: Readonly<Record<string, number>>;
  readonly esperando: { n: number; itens: readonly ItemEsperando[] };
}

export interface Painel {
  readonly geradoEm: string | null;
  readonly agentes: readonly CartaoDoAgente[];
}

export const CHAVE_DO_PAINEL = ['agentes-painel'] as const;
export const chaveDoDiario = (agente: Agente) => ['agentes-diario', agente] as const;

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : 0;
};
const objeto = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const numeros = (v: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(objeto(v)).map(([k, x]) => [k, Math.round(numero(x))]));
const contagem = (v: unknown): Contagem => {
  const o = objeto(v);
  return { feitas: Math.round(numero(o.feitas)), erros: Math.round(numero(o.erros)) };
};
const ehAgente = (v: unknown): v is Agente =>
  typeof v === 'string' && (AGENTES as readonly string[]).includes(v);

/** Só endereço de dentro do CRM: o que não começa com "/" (ou começa com "//") não vira link. */
export const linkSeguro = (v: unknown): string | null => {
  const t = texto(v);
  return t !== null && t.startsWith('/') && !t.startsWith('//') ? t : null;
};

function lerCartao(bruto: unknown): CartaoDoAgente | null {
  const v = objeto(bruto);
  if (!ehAgente(v.agente)) return null;
  const u = v.ultima === null || v.ultima === undefined ? null : objeto(v.ultima);
  const e = objeto(v.esperando);
  const itens = (Array.isArray(e.itens) ? e.itens : [])
    .map((x): ItemEsperando | null => {
      const i = objeto(x);
      const tipo = texto(i.tipo);
      const link = linkSeguro(i.link);
      return tipo && link ? { tipo, nome: texto(i.nome), detalhe: texto(i.detalhe), link } : null;
    })
    .filter((x): x is ItemEsperando => x !== null);
  return {
    agente: v.agente,
    agora: Math.round(numero(v.agora)),
    ultima:
      u && texto(u.tarefa)
        ? { tarefa: texto(u.tarefa)!, situacao: texto(u.situacao) ?? 'feito', em: texto(u.em) }
        : null,
    hoje: contagem(v.hoje),
    semana: contagem(v.semana),
    ultimoErro: texto(v.ultimo_erro),
    entregas: numeros(v.entregas),
    acertos: numeros(v.acertos),
    esperando: { n: Math.max(Math.round(numero(e.n)), itens.length), itens },
  };
}

/** O que o banco manda; nulo para quem não é admin nem gestor. Ordem da tela, sem repetir. */
export function lerPainel(bruto: unknown): Painel | null {
  if (bruto === null || typeof bruto !== 'object') return null;
  const v = objeto(bruto);
  const lidos = (Array.isArray(v.agentes) ? v.agentes : [])
    .map(lerCartao)
    .filter((x): x is CartaoDoAgente => x !== null);
  const agentes = AGENTES.map((a) => lidos.find((c) => c.agente === a)).filter(
    (x): x is CartaoDoAgente => x !== undefined,
  );
  return { geradoEm: texto(v.gerado_em), agentes };
}

export async function carregarPainel(): Promise<Painel | null> {
  const { data, error } = await createClient().rpc('agentes_painel');
  if (error) throw new Error(error.message);
  return lerPainel(data);
}

// ---------------------------------------------------------------------------
// O estado de agora
// ---------------------------------------------------------------------------

export type Estado = 'trabalhando' | 'com_problema' | 'parado';

/**
 * Trabalhando, se tem tarefa aberta; com problema, se a última coisa que aconteceu foi um erro
 * (e foi nas últimas 24 horas); senão, parado (na tela, "Esperando a próxima tarefa").
 */
export function estadoDoAgente(c: CartaoDoAgente, agora: number = Date.now()): Estado {
  if (c.agora > 0) return 'trabalhando';
  const erro = c.ultimoErro ? Date.parse(c.ultimoErro) : Number.NaN;
  if (Number.isFinite(erro) && agora - erro < 24 * 3_600_000) {
    const ultima = c.ultima?.em ? Date.parse(c.ultima.em) : Number.NaN;
    if (!Number.isFinite(ultima) || erro >= ultima || c.ultima?.situacao !== 'feito') {
      return 'com_problema';
    }
  }
  return 'parado';
}

/** "agora há pouco", "há 12 min", "há 3 h", "ontem", "há 4 dias". */
export function haQuanto(iso: string | null, agora: number = Date.now()): string | null {
  const t = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) return null;
  const min = Math.max(0, Math.floor((agora - t) / 60_000));
  if (min < 2) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

export function fraseDoEstado(c: CartaoDoAgente, agora: number = Date.now()): string {
  const e = estadoDoAgente(c, agora);
  if (e === 'trabalhando') {
    return c.agora === 1 ? 'Trabalhando agora' : `Trabalhando agora em ${c.agora} tarefas`;
  }
  const quando = haQuanto(e === 'com_problema' ? c.ultimoErro : (c.ultima?.em ?? null), agora);
  if (e === 'com_problema')
    return `Com problema: a última tarefa deu erro${quando ? ` ${quando}` : ''}`;
  // Sem tarefa agora não é defeito: a Avaliadora, por exemplo, trabalha em horários fixos e
  // passa a maior parte do dia esperando. "Parado" dava a ideia de quebrado (10/12/2026).
  return quando
    ? `Esperando a próxima tarefa · última ${quando}`
    : 'Sem tarefas nos últimos 7 dias';
}

// ---------------------------------------------------------------------------
// O que entregou e o que deu certo
// ---------------------------------------------------------------------------

const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;

export interface Linha {
  readonly texto: string;
  readonly n: number;
}

/** O que entregou, em frases; linha com zero sai, menos quando é o que mais importa. */
export function linhasDaEntrega(c: CartaoDoAgente): Linha[] {
  const e = (k: string) => c.entregas[k] ?? 0;
  const l = (n: number, um: string, varios: string, sempre = false): Linha | null =>
    n > 0 || sempre ? { texto: plural(n, um, varios), n } : null;
  const linhas: (Linha | null)[] = (() => {
    switch (c.agente) {
      case 'corretor':
        // Desde 04/12 o Corretor só conversa: o resumo e a origem são do Funil, o conselho do
        // imóvel é da Prospecção e a nota da resposta dos admins é da Avaliadora.
        return [l(e('respostas'), 'resposta a cliente', 'respostas a clientes', true)];
      case 'funil':
        return [
          l(e('lidas'), 'conversa lida', 'conversas lidas', true),
          {
            texto: `${plural(e('quentes'), 'cliente quente', 'clientes quentes')}, ${plural(e('mornos'), 'morno', 'mornos')} e ${plural(e('frios'), 'frio', 'frios')} agora`,
            n: e('quentes') + e('mornos') + e('frios'),
          },
          l(e('sugestoes'), 'próximo passo sugerido', 'próximos passos sugeridos'),
          l(e('resumos'), 'conversa resumida para a equipe', 'conversas resumidas para a equipe'),
          l(e('origens'), 'origem de cliente descoberta', 'origens de clientes descobertas'),
        ];
      case 'oportunidades':
        return [
          l(e('olhadas'), 'terreno olhado', 'terrenos olhados', true),
          l(e('abertas'), 'oportunidade aberta', 'oportunidades abertas', true),
          l(e('descartadas_ia'), 'descartada por parecer erro', 'descartadas por parecerem erro'),
        ];
      case 'prospeccao':
        return [
          l(e('publicos'), 'anúncio com o público escrito', 'anúncios com o público escrito', true),
          l(e('combinam'), 'pessoa da base que combina', 'pessoas da base que combinam'),
          l(e('roteiros'), 'roteiro de ligação de terreno', 'roteiros de ligação de terreno'),
          l(e('construtoras'), 'construtora na lista', 'construtoras na lista'),
          l(e('conselhos'), 'conselho de venda de um imóvel', 'conselhos de venda dos imóveis'),
        ];
      case 'avaliadora':
        return [
          l(e('atendimentos'), 'atendimento avaliado', 'atendimentos avaliados', true),
          l(
            e('acertos_olhados'),
            'cliente que esquentou estudado',
            'clientes que esquentaram estudados',
          ),
          l(
            e('notas'),
            'nota sugerida da resposta dos admins',
            'notas sugeridas das respostas dos admins',
          ),
          l(
            e('temperaturas'),
            'temperatura do Funil conferida',
            'temperaturas do Funil conferidas',
          ),
        ];
      case 'cientista':
        return [
          l(e('coletas'), 'coleta do mercado', 'coletas do mercado', true),
          l(e('novos'), 'anúncio novo no mercado', 'anúncios novos no mercado'),
          l(e('estudos'), 'imóvel nosso estudado', 'imóveis nossos estudados'),
        ];
    }
  })();
  return linhas.filter((x): x is Linha => x !== null);
}

/** O que deu certo; vazio quando nada deu certo ainda (a tela diz isso com todas as letras). */
export function linhasDoAcerto(c: CartaoDoAgente): Linha[] {
  const a = (k: string) => c.acertos[k] ?? 0;
  const l = (n: number, um: string, varios: string): Linha | null =>
    n > 0 ? { texto: plural(n, um, varios), n } : null;
  const linhas: (Linha | null)[] = (() => {
    switch (c.agente) {
      case 'corretor':
        return [
          l(a('responderam'), 'cliente respondeu', 'clientes responderam'),
          l(a('pediram_visita'), 'cliente pediu visita', 'clientes pediram visita'),
          l(a('visitas'), 'visita marcada', 'visitas marcadas'),
          l(a('propostas'), 'proposta feita', 'propostas feitas'),
        ];
      case 'funil':
        return [
          l(a('esquentaram'), 'cliente esquentou', 'clientes esquentaram'),
          // A conferência da Avaliadora (09/12): das temperaturas conferidas em 30 dias, as certas.
          a('temperatura_conferida') > 0
            ? {
                texto: `${a('temperatura_certa').toLocaleString('pt-BR')} de ${plural(a('temperatura_conferida'), 'temperatura certa', 'temperaturas certas')} em 30 dias`,
                n: a('temperatura_certa'),
              }
            : null,
        ];
      case 'oportunidades':
        return [
          l(a('vamos_atras'), 'a equipe foi atrás', 'a equipe foi atrás'),
          l(a('captados'), 'terreno captado', 'terrenos captados'),
        ];
      case 'prospeccao':
        return [
          l(a('responderam'), 'pessoa da base respondeu', 'pessoas da base responderam'),
          l(a('fichas'), 'construtora virou ficha', 'construtoras viraram ficha'),
        ];
      case 'avaliadora':
        return [
          l(a('licoes'), 'lição do que deu certo', 'lições do que deu certo'),
          l(a('guardadas'), 'guardada no caderno', 'guardadas no caderno'),
        ];
      case 'cientista':
        return [
          l(a('vantagens'), 'vantagem achada para um imóvel', 'vantagens achadas para os imóveis'),
        ];
    }
  })();
  return linhas.filter((x): x is Linha => x !== null);
}

/** Quando nada deu certo ainda: o que conta como acerto daquele agente. */
export const O_QUE_E_ACERTO: Readonly<Record<Agente, string>> = {
  corretor: 'Conta quando o cliente responde, pede visita, marca visita ou faz proposta.',
  funil: 'Conta quando um cliente esquenta.',
  oportunidades: 'Conta quando a equipe vai atrás e quando o terreno é captado.',
  prospeccao: 'Conta quando alguém da base responde e quando uma construtora vira ficha.',
  avaliadora: 'Conta quando ela acha uma lição do que deu certo.',
  cientista: 'Conta quando ele acha uma vantagem para um imóvel nosso.',
};

// ---------------------------------------------------------------------------
// O que espera a equipe
// ---------------------------------------------------------------------------

export function fraseDoEsperando(i: ItemEsperando): string {
  const n = Number(i.detalhe ?? '0');
  switch (i.tipo) {
    case 'decisao':
      return `${i.nome ?? 'Um cliente'}: ${i.detalhe === 'proposta' ? 'proposta' : 'pergunta'} esperando a resposta dos admins`;
    case 'visita':
      return `${i.nome ?? 'Um cliente'}: pedido de visita para aceitar`;
    case 'nota_resposta':
      return n === 1 ? '1 nota sugerida para o caderno' : `${n} notas sugeridas para o caderno`;
    case 'etapa':
      return `${i.nome ?? 'Um cliente'}: sugestão de mudar a etapa`;
    case 'licao':
      return n === 1 ? '1 lição para guardar no caderno' : `${n} lições para guardar no caderno`;
    case 'melhores':
      return n === 1 ? '1 entre as melhores para decidir' : `${n} entre as melhores para decidir`;
    case 'abertas':
      return n === 1 ? '1 oportunidade aberta para decidir' : `${n} outras abertas para decidir`;
    case 'combina':
      return `${i.nome ?? 'Um anúncio'}: ${n === 1 ? '1 pessoa da base combina' : `${n} pessoas da base combinam`} e ninguém chamou`;
    case 'construtoras':
      return `${i.nome ?? 'Um terreno'}: construtoras para ligar, nenhuma ficha criada`;
    case 'regua':
      return `Ajuste da temperatura para aprovar: quente a partir de ${n.toLocaleString('pt-BR')} pontos`;
    default:
      return 'Um item esperando a equipe';
  }
}

export const totalEsperando = (p: Painel): number =>
  p.agentes.reduce((s, c) => s + c.esperando.n, 0);

// ---------------------------------------------------------------------------
// O que cada um fez (o diário)
// ---------------------------------------------------------------------------

export interface TarefaFeita {
  readonly id: string;
  readonly tarefa: string;
  readonly situacao: string;
  readonly em: string | null;
  readonly cliente: string | null;
  readonly comQuem: string | null;
  readonly imovel: string | null;
  readonly link: string | null;
  readonly numeros: Readonly<Record<string, unknown>>;
  readonly resultados: readonly string[];
}

export const TAREFAS: Readonly<Record<string, string>> = {
  responder: 'Respondeu',
  retomar: 'Retomou a conversa',
  responder_decisao: 'Respondeu com a decisão dos admins',
  concluir_conversa: 'Concluiu a conversa',
  resumir_passagem: 'Resumiu a conversa para a equipe',
  descobrir_chegada: 'Descobriu de onde o cliente veio',
  sugerir_nota: 'Sugeriu uma nota para o caderno',
  aconselhar_imovel: 'Escreveu o conselho de venda do imóvel',
  ler_conversa: 'Leu a conversa',
  sugerir_passo: 'Sugeriu o próximo passo',
  sugerir_etapa: 'Sugeriu mudar a etapa',
  mudar_etapa: 'Mudou a etapa',
  avaliar_atendimento: 'Avaliou o atendimento',
  aprender_acerto: 'Estudou o que fez o cliente esquentar',
  avaliar_oportunidade: 'Analisou uma oportunidade',
  montar_publico: 'Escreveu o público de um anúncio',
  carregar_empresas: 'Atualizou a lista de construtoras',
  montar_roteiro: 'Escreveu o roteiro de ligação de um terreno',
  coletar: 'Coletou anúncios do mercado',
  estudar_imovel: 'Estudou um imóvel nosso',
  conferir_temperatura: 'Conferiu a temperatura do Funil',
};

const RESULTADOS: Readonly<Record<string, string>> = {
  cliente_respondeu: 'cliente respondeu',
  pediu_visita: 'pediu visita',
  visita_marcada: 'visita marcada',
  fez_proposta: 'fez proposta',
};

export function lerDiario(bruto: unknown): TarefaFeita[] {
  return (Array.isArray(bruto) ? bruto : [])
    .map((x): TarefaFeita | null => {
      const v = objeto(x);
      const id = texto(v.id);
      const tarefa = texto(v.tarefa);
      if (!id || !tarefa) return null;
      const conversa = texto(v.conversation_id);
      return {
        id,
        tarefa,
        situacao: texto(v.situacao) ?? 'feito',
        em: texto(v.terminou_em) ?? texto(v.comecou_em),
        cliente: texto(v.cliente),
        comQuem: texto(v.com_quem),
        imovel: texto(v.imovel_codigo),
        link: conversa ? `/conversas?cliente=${conversa}` : null,
        numeros: objeto(v.numeros),
        resultados: (Array.isArray(v.resultados) ? v.resultados : [])
          .map((r) => RESULTADOS[texto(objeto(r).tipo) ?? ''] ?? null)
          .filter((r): r is string => r !== null),
      };
    })
    .filter((x): x is TarefaFeita => x !== null);
}

/** Com quem foi a tarefa, para a frase ao vivo: o primeiro nome do cliente ou "a equipe". */
export function quemDaTarefa(t: TarefaFeita | undefined): string | null {
  if (!t) return null;
  if (t.comQuem === 'colaborador') return 'a equipe';
  return t.cliente;
}

/** O nome de quem está na tarefa que acabou de começar (o aviso do diário só traz ids). */
export async function lerQuemNaTarefa(
  agente: Agente,
  id: number,
  comecou: number,
): Promise<string | null> {
  const { data, error } = await createClient().rpc('agentes_diario_ver', {
    p_desde: new Date(comecou - 1_000).toISOString(),
    p_agente: agente,
    p_limite: 20,
  });
  if (error) return null;
  return quemDaTarefa(lerDiario(data).find((t) => t.id === `tarefa:${id}`));
}

export async function carregarDiario(agente: Agente): Promise<TarefaFeita[]> {
  const { data, error } = await createClient().rpc('agentes_diario_ver', {
    p_agente: agente,
    p_limite: 60,
  });
  if (error) throw new Error(error.message);
  // Teste e treino ficam de fora, como nos números do cartão.
  return lerDiario(data).filter((t) => t.comQuem !== 'teste');
}

/** "Respondeu Maria", "Coletou anúncios do mercado (olx: 7 novos)", "Estudou um imóvel nosso (TE0001)". */
export function fraseDaTarefa(t: TarefaFeita): string {
  const base = TAREFAS[t.tarefa] ?? 'Fez uma tarefa';
  const quem = t.comQuem === 'colaborador' ? ' (com a equipe)' : t.cliente ? ` · ${t.cliente}` : '';
  const fonte = texto(t.numeros.fonte);
  const novos = Math.round(numero(t.numeros.novos));
  const vantagens = Math.round(numero(t.numeros.vantagens));
  const extra =
    t.tarefa === 'coletar' && fonte
      ? ` · ${fonte}${novos > 0 ? `, ${plural(novos, 'novo', 'novos')}` : ''}`
      : t.tarefa === 'estudar_imovel' && t.imovel
        ? ` · ${t.imovel}${vantagens > 0 ? `, ${plural(vantagens, 'vantagem', 'vantagens')}` : ''}`
        : t.imovel && !quem
          ? ` · ${t.imovel}`
          : '';
  return `${base}${quem}${extra}`;
}

export const SITUACAO_DA_TAREFA: Readonly<Record<string, string>> = {
  fazendo: 'fazendo agora',
  erro: 'deu erro',
  parou: 'parou no meio',
};
