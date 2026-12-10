import { AGENTES, type Agente, QUEM } from './agentes-dados';
import { type TarefaAoVivo } from './ao-vivo';

/**
 * A aba Agentes, o fluxo (Imova, 03/12/2026).
 *
 * Pedido do dono: "uma aba que mostre de forma intuitiva o que cada agente fez e o que cada
 * agente comunicou com o outro", "algo como: Cientista enviou relatório para Oportunidades →
 * Oportunidades enviou essa oportunidade ao Corretor", e "um agente Diretor que será o
 * responsável por informar o que cada agente fará".
 *
 * Tudo aqui vem do diário (`agentes_diario_ver`): cada tarefa vira dois passos, o PEDIDO (quem
 * passou o trabalho ao agente) e a ENTREGA (para quem o agente mandou o resultado). Quem passa o
 * trabalho é o Diretor; quando o trabalho nasce do resultado de outro agente (o terreno que o
 * Cientista coletou, o atendimento do Corretor, o cliente que o Funil esquentou), o pedido vem
 * desse agente. Os passos se juntam em fluxos: um por conversa, um por dia do mercado, um por dia
 * dos imóveis da Imova. Nada é inventado: tarefa que não está no diário não aparece.
 *
 * Desde a Etapa 2 (migração 20261203150000) o Diretor anota cada passagem de verdade
 * (`diretor_passagens`, no diário como 'passagem:N'): a coleta acabou e ele passou os terrenos ao
 * Oportunidades, a conversa esfriou e ele passou o atendimento à Avaliadora. A passagem vira um
 * passo "Diretor → agente" com o porquê; onde ela existe, o pedido deduzido da tarefa sai do fluxo.
 */

export type Ponta =
  | { readonly tipo: 'agente'; readonly agente: Agente }
  | { readonly tipo: 'diretor' }
  | { readonly tipo: 'cliente'; readonly nome: string | null }
  | { readonly tipo: 'equipe' }
  | { readonly tipo: 'admins' }
  | { readonly tipo: 'mercado' }
  | { readonly tipo: 'receita' }
  /** Não foi para ninguém: ficou só anotado (terreno descartado, nada a aprender). */
  | { readonly tipo: 'diario' };

export interface TarefaDoFluxo {
  readonly id: string;
  readonly agente: Agente;
  readonly tarefa: string;
  readonly situacao: string;
  readonly comecou: number;
  readonly terminou: number | null;
  readonly conversa: string | null;
  readonly cliente: string | null;
  readonly comQuem: string | null;
  readonly imovel: string | null;
  readonly motivo: string | null;
  readonly numeros: Readonly<Record<string, unknown>>;
  readonly resultados: readonly string[];
  /** Só nas passagens do Diretor: por que passou (código) e quantos. `agente` é para quem. */
  readonly passagem?: { readonly porque: string; readonly quantos: number } | null;
}

/** Um passo do fluxo: de quem, para quem, o quê (pela `chave`), quando e quantas vezes. */
export interface Passo {
  readonly chave: string;
  readonly de: Ponta;
  readonly para: Ponta;
  readonly em: number;
  /** Quando passos iguais se juntam: a hora do último (o primeiro fica em `em`). */
  readonly ate: number;
  readonly situacao: 'fazendo' | 'feito' | 'erro';
  readonly vezes: number;
  /** Soma de um número da tarefa (anúncios novos, vantagens), quando faz sentido. */
  readonly soma: number;
  /** Nomes que entram na frase (fontes do mercado, imóveis, cliente). */
  readonly nomes: readonly string[];
  readonly resultados: readonly string[];
}

export interface Fluxo {
  readonly chave: string;
  readonly tipo: 'conversa' | 'mercado' | 'imoveis' | 'outro';
  readonly titulo: string;
  readonly teste: boolean;
  readonly link: string | null;
  readonly passos: readonly Passo[];
  readonly comeco: number;
  readonly fim: number;
  readonly aoVivo: boolean;
  /** Os agentes que trabalharam neste fluxo, na ordem em que entraram. */
  readonly agentes: readonly Agente[];
}

// ---------------------------------------------------------------------------
// Ler o diário
// ---------------------------------------------------------------------------

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const hora = (v: unknown): number | null => {
  const t = typeof v === 'string' ? Date.parse(v) : Number.NaN;
  return Number.isFinite(t) ? t : null;
};
const objeto = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const RESULTADOS: Readonly<Record<string, string>> = {
  cliente_respondeu: 'o cliente respondeu',
  pediu_visita: 'pediu visita',
  visita_marcada: 'visita marcada',
  fez_proposta: 'fez proposta',
};

/** O que `agentes_diario_ver` devolve, com o agente, o começo, o fim e o motivo. */
export function lerTarefasDoFluxo(bruto: unknown): TarefaDoFluxo[] {
  return (Array.isArray(bruto) ? bruto : [])
    .map((x): TarefaDoFluxo | null => {
      const v = objeto(x);
      const id = texto(v.id);
      const tarefa = texto(v.tarefa);
      const comecou = hora(v.comecou_em);
      if (!id || !tarefa || comecou === null) return null;
      const numeros = objeto(v.numeros);
      const diretor = v.agente === 'diretor';
      // A passagem do Diretor: o agente da linha é para quem ele passou.
      const agente = diretor ? numeros.para : v.agente;
      if (!(AGENTES as readonly unknown[]).includes(agente)) return null;
      return {
        id,
        agente: agente as Agente,
        tarefa,
        situacao: texto(v.situacao) ?? 'feito',
        comecou,
        terminou: hora(v.terminou_em),
        conversa: texto(v.conversation_id),
        cliente: texto(v.cliente),
        comQuem: texto(v.com_quem),
        imovel: texto(v.imovel_codigo),
        motivo: texto(v.motivo),
        numeros,
        resultados: (Array.isArray(v.resultados) ? v.resultados : [])
          .map((r) => RESULTADOS[texto(objeto(r).tipo) ?? ''] ?? null)
          .filter((r): r is string => r !== null),
        passagem: diretor
          ? { porque: texto(v.motivo) ?? 'demanda', quantos: Math.max(1, numero(numeros.quantos)) }
          : null,
      };
    })
    .filter((t): t is TarefaDoFluxo => t !== null);
}

/**
 * A passagem que acabou de chegar pelo Realtime (uma linha de `diretor_passagens`), antes de o
 * diário ser relido. Null quando a linha não é uma passagem.
 */
export function lerPassagemAoVivo(novo: unknown): TarefaDoFluxo | null {
  const v = objeto(novo);
  const id = typeof v.id === 'number' || typeof v.id === 'string' ? String(v.id) : null;
  const tarefa = texto(v.tarefa);
  const porque = texto(v.porque);
  const em = hora(v.em);
  if (!id || !tarefa || !porque || em === null) return null;
  if (!(AGENTES as readonly unknown[]).includes(v.para)) return null;
  return {
    id: `passagem:${id}`,
    agente: v.para as Agente,
    tarefa,
    situacao: 'feito',
    comecou: em,
    terminou: em,
    conversa: texto(v.conversation_id),
    cliente: null,
    comQuem: null,
    imovel: texto(v.imovel_codigo),
    motivo: porque,
    numeros: { para: v.para, quantos: v.quantos },
    resultados: [],
    passagem: { porque, quantos: Math.max(1, numero(v.quantos)) },
  };
}

/** A tarefa que acabou de chegar pelo Realtime, antes de o diário ser relido. */
export function daTarefaAoVivo(t: TarefaAoVivo): TarefaDoFluxo {
  return {
    id: `tarefa:${t.id}`,
    agente: t.agente,
    tarefa: t.tarefa,
    situacao: t.situacao,
    comecou: t.comecou,
    terminou: t.terminou,
    conversa: t.conversa,
    cliente: t.quem && t.quem !== 'a equipe' ? t.quem : null,
    comQuem: t.quem === 'a equipe' ? 'colaborador' : null,
    imovel: null,
    motivo: null,
    numeros: {},
    resultados: [],
  };
}

/** O diário relido manda; o que chegou ao vivo só entra enquanto o diário não tem a tarefa. */
export function juntarComAoVivo(
  doDiario: readonly TarefaDoFluxo[],
  vivo: readonly TarefaAoVivo[],
  passagens: readonly TarefaDoFluxo[] = [],
): TarefaDoFluxo[] {
  const ids = new Set(doDiario.map((t) => t.id));
  const novas = [
    ...vivo.filter((v) => !ids.has(`tarefa:${v.id}`)).map(daTarefaAoVivo),
    ...passagens.filter((p) => !ids.has(p.id)),
  ];
  const doVivo = new Map(vivo.map((v) => [`tarefa:${v.id}`, v]));
  // A tarefa que o diário ainda tem "fazendo" e o aviso já fechou: vale o aviso.
  const atualizadas = doDiario.map((t) => {
    const v = doVivo.get(t.id);
    return v && t.situacao === 'fazendo' && v.situacao !== 'fazendo'
      ? { ...t, situacao: v.situacao, terminou: v.terminou }
      : t;
  });
  return [...novas, ...atualizadas];
}

// ---------------------------------------------------------------------------
// De cada tarefa, o pedido e a entrega
// ---------------------------------------------------------------------------

const AG = (agente: Agente): Ponta => ({ tipo: 'agente', agente });
const DIRETOR: Ponta = { tipo: 'diretor' };
const EQUIPE: Ponta = { tipo: 'equipe' };
const ADMINS: Ponta = { tipo: 'admins' };
const DIARIO: Ponta = { tipo: 'diario' };

function quemDaConversa(t: TarefaDoFluxo): Ponta {
  return t.comQuem === 'colaborador' ? EQUIPE : { tipo: 'cliente', nome: t.cliente };
}

/** Quem passou o trabalho: o Diretor, ou o agente de cujo resultado o trabalho nasceu. */
function pedido(t: TarefaDoFluxo): { de: Ponta; chave: string } {
  switch (t.tarefa) {
    case 'responder_decisao':
      return { de: ADMINS, chave: 'decisao_dos_admins' };
    // O cliente só encerrou, o Corretor ficou calado, e uma hora depois nada estava pendente
    // (07/12/2026): quem "pede" é o próprio fim da conversa.
    // Desde 10/12/2026 também quando o Funil leu que o cliente não tem mais interesse e a
    // última palavra ficou com a Imova (a IA respondeu ao "obrigado").
    case 'concluir_conversa':
      return {
        de: quemDaConversa(t),
        chave: t.motivo === 'cliente_sem_interesse' ? 'cliente_sem_interesse' : 'cliente_encerrou',
      };
    case 'avaliar_oportunidade':
      return { de: AG('cientista'), chave: 'terreno_abaixo' };
    case 'avaliar_atendimento':
      return { de: AG('corretor'), chave: 'atendimento_para_avaliar' };
    case 'aprender_acerto':
      return { de: AG('funil'), chave: 'cliente_esquentou' };
    default:
      return { de: DIRETOR, chave: `pedir:${t.tarefa}` };
  }
}

/** Para quem o agente entregou, conforme a tarefa e o motivo. Null quando não entregou nada. */
function entrega(t: TarefaDoFluxo): { para: Ponta; chave: string } | null {
  if (t.situacao === 'erro' || t.situacao === 'parou') return { para: EQUIPE, chave: 'erro' };
  if (t.situacao !== 'feito') return null;
  switch (t.tarefa) {
    case 'responder':
    case 'retomar':
    case 'responder_decisao':
      if (t.motivo === 'passar_para_corretor') return { para: EQUIPE, chave: 'passou_ao_corretor' };
      // O silêncio de quando o cliente só encerra ("ok", "obrigada"): nada foi ao cliente
      // (07/12/2026; antes aparecia como "Respondeu"). Uma hora depois vem a conclusão.
      if (t.motivo === 'nao_responder' || t.motivo === 'nao_respondeu')
        return { para: DIARIO, chave: 'ficou_calado' };
      if (t.motivo === 'pediu_decisao') return { para: ADMINS, chave: 'pediu_decisao' };
      if (t.motivo === 'enviou_link') return { para: quemDaConversa(t), chave: 'mandou_link' };
      if (t.motivo === 'respondeu_com_foto')
        return { para: quemDaConversa(t), chave: 'mandou_foto' };
      return { para: quemDaConversa(t), chave: t.tarefa === 'retomar' ? 'retomou' : 'respondeu' };
    case 'concluir_conversa':
      return { para: EQUIPE, chave: 'concluiu' };
    case 'resumir_passagem':
      return { para: EQUIPE, chave: 'resumo' };
    case 'descobrir_chegada':
      return { para: EQUIPE, chave: 'chegada' };
    case 'sugerir_nota':
      return { para: ADMINS, chave: 'nota_sugerida' };
    case 'aconselhar_imovel':
      return { para: EQUIPE, chave: 'conselho' };
    case 'ler_conversa':
      return { para: EQUIPE, chave: 'temperatura' };
    case 'sugerir_passo':
      return { para: EQUIPE, chave: 'proximo_passo' };
    case 'sugerir_etapa':
      return { para: EQUIPE, chave: 'etapa' };
    // O fato está no CRM (visita na agenda, visita feita, proposta): o Funil muda a etapa
    // e a equipe pode desfazer (07/12/2026).
    case 'mudar_etapa':
      return { para: EQUIPE, chave: 'etapa_mudada' };
    case 'avaliar_atendimento':
      return { para: EQUIPE, chave: 'nota_do_atendimento' };
    case 'aprender_acerto':
      if (t.motivo === 'nao_ajudou' || t.motivo === 'sem_resposta_nossa') {
        return { para: DIARIO, chave: `acerto:${t.motivo}` };
      }
      return { para: EQUIPE, chave: 'licao' };
    case 'coletar':
      return { para: AG('oportunidades'), chave: 'anuncios_novos' };
    case 'estudar_imovel':
      return { para: EQUIPE, chave: 'vantagens' };
    case 'avaliar_oportunidade':
      if (t.motivo === 'descartada_ia') return { para: DIARIO, chave: 'descartou' };
      return { para: EQUIPE, chave: 'oportunidade' };
    case 'montar_publico':
      return { para: EQUIPE, chave: 'publico' };
    case 'carregar_empresas':
      return { para: EQUIPE, chave: 'construtoras' };
    case 'montar_roteiro':
      return { para: EQUIPE, chave: 'roteiro' };
    default:
      return { para: EQUIPE, chave: 'entregou' };
  }
}

const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Os dois passos de uma tarefa (o pedido e, se houve, a entrega). A passagem é um passo só. */
export function passosDaTarefa(t: TarefaDoFluxo): Passo[] {
  const nomes = [t.cliente, t.imovel, texto(t.numeros.fonte)].filter(
    (n): n is string => n !== null,
  );
  if (t.passagem) {
    return [
      {
        chave: `passou:${t.passagem.porque}:${t.tarefa}`,
        de: DIRETOR,
        para: AG(t.agente),
        em: t.comecou,
        ate: t.comecou,
        situacao: 'feito',
        vezes: 1,
        soma: t.passagem.quantos,
        nomes,
        resultados: [],
      },
    ];
  }
  const p = pedido(t);
  const fazendo = t.situacao === 'fazendo';
  const passos: Passo[] = [
    {
      chave: p.chave,
      de: p.de,
      para: AG(t.agente),
      em: t.comecou,
      ate: t.comecou,
      situacao: fazendo ? 'fazendo' : 'feito',
      vezes: 1,
      soma: 0,
      nomes,
      resultados: [],
    },
  ];
  const e = entrega(t);
  if (e) {
    passos.push({
      chave: e.chave,
      de: AG(t.agente),
      para: e.para,
      em: t.terminou ?? t.comecou,
      ate: t.terminou ?? t.comecou,
      situacao: e.chave === 'erro' ? 'erro' : 'feito',
      vezes: 1,
      soma:
        t.tarefa === 'coletar'
          ? numero(t.numeros.novos)
          : t.tarefa === 'estudar_imovel'
            ? numero(t.numeros.vantagens)
            : 0,
      nomes,
      resultados: t.resultados,
    });
  }
  return passos;
}

// ---------------------------------------------------------------------------
// Os fluxos
// ---------------------------------------------------------------------------

const DO_MERCADO = new Set([
  'coletar',
  'avaliar_oportunidade',
  'montar_publico',
  'carregar_empresas',
  'montar_roteiro',
]);
const DOS_IMOVEIS = new Set(['estudar_imovel', 'aconselhar_imovel']);
/** Uma conversa parada por mais que isto começa um fluxo novo. */
const PAUSA_DA_CONVERSA_MS = 3 * 3_600_000;

/** O dia em Natal (UTC-3, sem horário de verão), para juntar o mercado de um dia. */
const diaEmNatal = (t: number) => new Date(t - 3 * 3_600_000).toISOString().slice(0, 10);

const mesmaPonta = (a: Ponta, b: Ponta): boolean =>
  a.tipo === b.tipo &&
  (a.tipo !== 'agente' || (b.tipo === 'agente' && a.agente === b.agente)) &&
  (a.tipo !== 'cliente' || (b.tipo === 'cliente' && a.nome === b.nome));

/** Passos iguais em sequência viram um só, com "vezes" (o mercado tem dezenas de tarefas iguais). */
function juntarIguais(passos: readonly Passo[], tudo: boolean): Passo[] {
  const saida: Passo[] = [];
  for (const p of passos) {
    const alvo = tudo
      ? saida.find(
          (q) =>
            q.chave === p.chave &&
            q.situacao === p.situacao &&
            mesmaPonta(q.de, p.de) &&
            mesmaPonta(q.para, p.para),
        )
      : saida.at(-1);
    if (
      alvo &&
      alvo.chave === p.chave &&
      alvo.situacao === p.situacao &&
      mesmaPonta(alvo.de, p.de) &&
      mesmaPonta(alvo.para, p.para)
    ) {
      const i = saida.indexOf(alvo);
      saida[i] = {
        ...alvo,
        em: Math.min(alvo.em, p.em),
        ate: Math.max(alvo.ate, p.ate),
        vezes: alvo.vezes + p.vezes,
        soma: alvo.soma + p.soma,
        nomes: [...new Set([...alvo.nomes, ...p.nomes])],
        resultados: [...new Set([...alvo.resultados, ...p.resultados])],
      };
    } else saida.push(p);
  }
  return saida;
}

export function montarFluxos(tarefas: readonly TarefaDoFluxo[]): Fluxo[] {
  const ordenadas = [...tarefas].sort((a, b) => a.comecou - b.comecou);
  const grupos = new Map<string, TarefaDoFluxo[]>();
  const ultimaDaConversa = new Map<string, { chave: string; fim: number }>();

  for (const t of ordenadas) {
    let chave: string;
    if (t.conversa) {
      const antes = ultimaDaConversa.get(t.conversa);
      chave =
        antes && t.comecou - antes.fim < PAUSA_DA_CONVERSA_MS
          ? antes.chave
          : `conversa:${t.conversa}:${t.comecou}`;
      ultimaDaConversa.set(t.conversa, {
        chave,
        fim: Math.max(antes?.chave === chave ? antes.fim : 0, t.terminou ?? t.comecou),
      });
    } else if (DO_MERCADO.has(t.tarefa)) chave = `mercado:${diaEmNatal(t.comecou)}`;
    else if (DOS_IMOVEIS.has(t.tarefa)) chave = `imoveis:${diaEmNatal(t.comecou)}`;
    else chave = `outro:${t.agente}:${diaEmNatal(t.comecou)}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), t]);
  }

  const fluxos: Fluxo[] = [];
  for (const [chave, lista] of grupos) {
    const tipo: Fluxo['tipo'] = chave.startsWith('conversa:')
      ? 'conversa'
      : chave.startsWith('mercado:')
        ? 'mercado'
        : chave.startsWith('imoveis:')
          ? 'imoveis'
          : 'outro';
    // Onde o Diretor anotou a passagem, o pedido deduzido da tarefa sai (senão aparece duas vezes);
    // fica só o da tarefa que ainda está andando, que mostra o "trabalhando agora".
    const passadas = new Set(lista.filter((t) => t.passagem).map((t) => `${t.agente}:${t.tarefa}`));
    const passos = lista
      .flatMap((t) => {
        const ps = passosDaTarefa(t);
        return !t.passagem &&
          t.situacao !== 'fazendo' &&
          passadas.has(`${t.agente}:${t.tarefa}`) &&
          ps[0]?.de.tipo === 'diretor'
          ? ps.slice(1)
          : ps;
      })
      .sort((a, b) => a.em - b.em);
    const primeira = lista[0]!;
    const nome = lista.map((t) => t.cliente).find((n) => n !== null) ?? null;
    const daEquipe = lista.some((t) => t.comQuem === 'colaborador');
    const titulo =
      tipo === 'conversa'
        ? daEquipe
          ? `${nome ?? 'Alguém da equipe'} (equipe)`
          : (nome ?? 'Um cliente')
        : tipo === 'mercado'
          ? 'O mercado'
          : tipo === 'imoveis'
            ? 'Os imóveis da Imova'
            : QUEM[primeira.agente].nome;
    const agentes: Agente[] = [];
    for (const t of lista) if (!agentes.includes(t.agente)) agentes.push(t.agente);
    fluxos.push({
      chave,
      tipo,
      titulo,
      teste: lista.some((t) => t.comQuem === 'teste'),
      link: primeira.conversa ? `/conversas?cliente=${primeira.conversa}` : null,
      passos: juntarIguais(passos, tipo !== 'conversa'),
      comeco: primeira.comecou,
      fim: Math.max(...lista.map((t) => t.terminou ?? t.comecou)),
      aoVivo: lista.some((t) => t.situacao === 'fazendo'),
      agentes,
    });
  }
  // O que está acontecendo primeiro; depois, o mais recente.
  return fluxos.sort((a, b) => Number(b.aoVivo) - Number(a.aoVivo) || b.fim - a.fim);
}

// ---------------------------------------------------------------------------
// As frases
// ---------------------------------------------------------------------------

export function nomeDaPonta(p: Ponta): string {
  switch (p.tipo) {
    case 'agente':
      return QUEM[p.agente].nome;
    case 'diretor':
      return 'Diretor';
    case 'cliente':
      return p.nome ?? 'Cliente';
    case 'equipe':
      return 'Equipe';
    case 'admins':
      return 'Admins';
    case 'mercado':
      return 'Sites do mercado';
    case 'receita':
      return 'Receita';
    case 'diario':
      return 'Diário';
  }
}

const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const vezes = (p: Passo, um: string, varios: string) =>
  p.vezes === 1 ? um : `${plural(p.vezes, '', '').trim()} ${varios}`;
const lista = (nomes: readonly string[], max = 3) =>
  nomes.length <= max
    ? nomes.join(', ')
    : `${nomes.slice(0, max).join(', ')} e mais ${nomes.length - max}`;

/** O que foi passado, em português: "terreno abaixo do preço do mercado para analisar". */
export function fraseDoPasso(p: Passo): string {
  const quem = p.nomes[0] ?? 'o cliente';
  const andando = p.situacao === 'fazendo';
  switch (p.chave) {
    // ---- pedidos
    case 'pedir:responder':
      return andando ? `Responder ${quem}: mensagem nova` : `Responder ${quem}`;
    case 'pedir:retomar':
      return `Retomar a conversa com ${quem}, que parou de responder`;
    case 'decisao_dos_admins':
      return `A decisão sobre ${quem}, para responder`;
    case 'cliente_encerrou':
      return `${quem.charAt(0).toUpperCase()}${quem.slice(1)} só encerrou, e nada ficou pendente`;
    case 'cliente_sem_interesse':
      return `${quem.charAt(0).toUpperCase()}${quem.slice(1)} não tem mais interesse, e nada ficou pendente`;
    case 'pedir:resumir_passagem':
      return `Resumir a conversa com ${quem} para a equipe`;
    case 'pedir:descobrir_chegada':
      return `Descobrir de onde ${quem} veio`;
    case 'pedir:sugerir_nota':
      return 'Transformar a resposta dos admins numa nota para o caderno';
    case 'pedir:aconselhar_imovel':
      return `Escrever o conselho de venda de ${vezes(p, 'um imóvel', 'imóveis')}${p.nomes.length ? ` (${lista(p.nomes)})` : ''}`;
    case 'pedir:ler_conversa':
      return `Ler a conversa com ${quem}`;
    case 'pedir:sugerir_passo':
      return `Pensar no próximo passo com ${quem}`;
    case 'pedir:sugerir_etapa':
    case 'pedir:mudar_etapa':
      return `Ver se a etapa de ${quem} muda`;
    case 'atendimento_para_avaliar':
      return `O atendimento de ${quem}, para avaliar`;
    case 'cliente_esquentou':
      return `${p.vezes === 1 ? `${quem} esquentou` : `${p.vezes} clientes esquentaram`}: o que deu certo?`;
    case 'pedir:coletar':
      return `Coletar o mercado${p.nomes.length ? ` (${lista(p.nomes)})` : ''}`;
    case 'pedir:estudar_imovel':
      return `Estudar ${vezes(p, 'um imóvel nosso', 'imóveis nossos')} contra o mercado`;
    case 'terreno_abaixo':
      return `${vezes(p, 'Um terreno', 'terrenos')} pedindo bem menos que os parecidos, para analisar`;
    case 'pedir:montar_publico':
      return `Escrever o público de ${vezes(p, 'um anúncio', 'anúncios')}`;
    case 'pedir:carregar_empresas':
      return 'Atualizar a lista de construtoras (Receita)';
    case 'pedir:montar_roteiro':
      return `Escrever o roteiro de ligação de ${vezes(p, 'um terreno', 'terrenos')}`;
    // ---- as passagens anotadas pelo Diretor
    case 'passou:coleta_acabou:avaliar_oportunidade':
      return `A coleta acabou: analisar ${plural(p.soma, 'terreno novo', 'terrenos novos')}`;
    case 'passou:coleta_acabou:montar_publico':
      return `A coleta acabou: refazer o público de ${plural(p.soma, 'anúncio', 'anúncios')}`;
    case 'passou:anuncio_mudou:montar_publico':
      return p.vezes === 1
        ? `O anúncio ${p.nomes[0] ?? ''} mudou: refazer o público dele`.replace('  ', ' ')
        : `${p.vezes} anúncios mudaram: refazer o público${p.nomes.length ? ` (${lista(p.nomes)})` : ''}`;
    case 'passou:publico_pronto:montar_roteiro':
      return `O público ficou pronto: o roteiro de ${plural(p.soma, 'terreno', 'terrenos')}`;
    case 'passou:carga_vencida:carregar_empresas':
      return 'A lista de construtoras venceu: carregar de novo';
    case 'passou:conversa_esfriou:avaliar_atendimento':
      return p.vezes === 1
        ? `A conversa com ${quem} esfriou: avaliar o atendimento`
        : `${p.vezes} conversas esfriaram: avaliar o atendimento`;
    case 'passou:esquentou_ha_12h:aprender_acerto':
      return `${p.vezes === 1 ? `${quem} esquentou` : `${p.vezes} clientes esquentaram`} há 12 horas: o que deu certo?`;
    case 'passou:acerto_parado:aprender_acerto':
      return `Tentar de novo: o que deu certo com ${quem}?`;
    case 'passou:vantagens_para_aprovar:avisar_vantagens':
      return `${plural(p.soma, 'vantagem', 'vantagens')} para aprovar: avisar no celular`;
    case 'passou:temperaturas_para_conferir:conferir_temperatura':
      return `${plural(p.soma, 'temperatura do Funil', 'temperaturas do Funil')} de 7 dias atrás: conferir se acertou`;
    // ---- entregas
    case 'respondeu':
      return p.vezes === 1 ? 'Respondeu' : `Respondeu ${p.vezes} vezes`;
    case 'retomou':
      return 'Retomou a conversa';
    case 'mandou_link':
      return 'Mandou o link da agenda';
    case 'mandou_foto':
      return 'Respondeu com foto do imóvel';
    case 'passou_ao_corretor':
      return `Passou ${quem} para um corretor de vocês`;
    case 'pediu_decisao':
      return `Pediu uma decisão sobre ${quem}`;
    case 'ficou_calado':
      return p.vezes === 1
        ? `Não respondeu: ${quem} só encerrou`
        : `Não respondeu ${p.vezes} vezes: o cliente só encerrou`;
    case 'concluiu':
      return p.vezes === 1
        ? `Concluiu a conversa com ${quem}: saiu do Meu dia`
        : `Concluiu ${p.vezes} conversas: saíram do Meu dia`;
    case 'resumo':
      return `Resumo da conversa com ${quem}`;
    case 'chegada':
      return `De onde ${quem} veio`;
    case 'nota_sugerida':
      return 'Uma nota sugerida para o caderno';
    case 'conselho':
      return `Conselho de venda de ${vezes(p, 'um imóvel', 'imóveis')}`;
    case 'temperatura':
      return `Temperatura e perfil de ${quem} atualizados`;
    case 'proximo_passo':
      return `O próximo passo com ${quem}`;
    case 'etapa':
      return `Sugestão de mudar a etapa de ${quem}`;
    case 'etapa_mudada':
      return `Etapa de ${quem} mudada (a equipe pode desfazer)`;
    case 'nota_do_atendimento':
      return `A nota do atendimento de ${quem}`;
    case 'acerto:nao_ajudou':
      return `${vezes(p, 'Não foi a nossa mensagem', 'casos em que não foi a nossa mensagem')}: nada para aprender`;
    case 'acerto:sem_resposta_nossa':
      return `${vezes(p, 'Esquentou sozinho', 'esquentaram sozinhos')}: nada para aprender`;
    case 'licao':
      return `${vezes(p, 'Uma lição', 'lições')} para o caderno do Corretor`;
    case 'anuncios_novos':
      return `${plural(p.soma, 'anúncio novo', 'anúncios novos')} do mercado${p.nomes.length ? ` (${lista(p.nomes)})` : ''}`;
    case 'vantagens':
      return `${plural(p.soma, 'vantagem', 'vantagens')} de ${vezes(p, 'um imóvel nosso', 'imóveis nossos')}, para aprovar`;
    case 'oportunidade':
      return `${vezes(p, 'Uma oportunidade', 'oportunidades')} boa${p.vezes === 1 ? '' : 's'} para captar`;
    case 'descartou':
      return `${vezes(p, 'Um terreno descartado', 'terrenos descartados')} (parecia erro do anúncio)`;
    case 'publico':
      return `O público de ${vezes(p, 'um anúncio', 'anúncios')}`;
    case 'construtoras':
      return 'A lista de construtoras atualizada';
    case 'roteiro':
      return `${vezes(p, 'Um roteiro', 'roteiros')} de ligação`;
    case 'erro':
      return p.vezes === 1 ? 'Deu erro' : `${p.vezes} deram erro`;
    default:
      return p.chave.startsWith('pedir:') || p.chave.startsWith('passou:')
        ? 'Uma tarefa'
        : 'Entregou';
  }
}

// ---------------------------------------------------------------------------
// O caminho (10/12/2026)
// ---------------------------------------------------------------------------

/**
 * Pedido do dono (10/12/2026, "Caminho de cada cliente"): em vez da lista "Diretor → Agente X"
 * linha por linha, cada fluxo vira uma corrente — quem começou, o que cada agente fez, o que
 * espera vocês e o que aconteceu depois. O passo a passo continua, por baixo, para quem quiser.
 */
export interface EtapaDoCaminho {
  readonly ponta: Ponta;
  /** O que fez, em frases curtas, sem repetir. */
  readonly linhas: readonly string[];
  readonly situacao: 'fazendo' | 'feito' | 'erro';
  readonly em: number;
}

export interface Caminho {
  /** Quem começou (o cliente, alguém da equipe) e cada agente, na ordem do trabalho. */
  readonly etapas: readonly EtapaDoCaminho[];
  /** O que foi para uma pessoa da Imova olhar (decisão, atendimento, etapa, nota). */
  readonly paraVoces: readonly string[];
  /** O que o cliente fez depois (respondeu, pediu visita, visita marcada, fez proposta). */
  readonly depois: readonly string[];
}

/** A ordem dos agentes na corrente: a conversa primeiro, depois o mercado. */
const ORDEM_DO_CAMINHO: readonly Agente[] = [
  'corretor',
  'funil',
  'avaliadora',
  'cientista',
  'oportunidades',
  'prospeccao',
];

/**
 * O que foi para uma pessoa da Imova olhar (decisão, atendimento, etapa, nota, vantagem,
 * oportunidade): sai da caixa do agente e vai para a caixa "Para vocês", no fim da
 * corrente. O diário não sabe se alguém já resolveu, então a frase conta o que foi, sem dizer
 * que está pendente.
 */
const PARA_VOCES = new Set([
  'pediu_decisao',
  'passou_ao_corretor',
  'etapa',
  'etapa_mudada',
  'nota_sugerida',
  'vantagens',
  'oportunidade',
]);

export function caminhoDoFluxo(f: Fluxo): Caminho {
  const etapas: EtapaDoCaminho[] = [];
  // Quem escreveu: só quando a conversa teve mensagem nova (o Corretor foi chamado a responder).
  // Sem isso (a Avaliadora avaliando uma conversa que esfriou), o nome já está no título.
  const chegou = f.passos.find((p) => p.chave === 'pedir:responder');
  if (f.tipo === 'conversa' && chegou) {
    const daEquipe = f.titulo.endsWith('(equipe)');
    const ponta: Ponta = daEquipe
      ? EQUIPE
      : { tipo: 'cliente', nome: chegou.nomes[0] ?? (f.titulo === 'Um cliente' ? null : f.titulo) };
    etapas.push({ ponta, linhas: ['Escreveu'], situacao: 'feito', em: chegou.em });
  }
  for (const agente of ORDEM_DO_CAMINHO) {
    const doAgente = f.passos.filter(
      (p) =>
        (p.de.tipo === 'agente' && p.de.agente === agente) ||
        (p.para.tipo === 'agente' && p.para.agente === agente),
    );
    if (doAgente.length === 0) continue;
    const entregas = doAgente.filter((p) => p.de.tipo === 'agente' && p.de.agente === agente);
    const soDele = entregas.filter((p) => !PARA_VOCES.has(p.chave));
    const andando = doAgente.filter(
      (p) => p.para.tipo === 'agente' && p.para.agente === agente && p.situacao === 'fazendo',
    );
    // Sem entrega (a tarefa ainda anda, ou só a passagem do Diretor está no diário): o que recebeu.
    const linhas = [
      ...juntarIguais(soDele, true).map(fraseDoPasso),
      ...andando.map((p) => `Trabalhando agora: ${fraseDoPasso(p)}`),
    ];
    if (linhas.length === 0 && entregas.length > 0) linhas.push('Mandou para vocês');
    if (linhas.length === 0) {
      for (const p of doAgente) linhas.push(`Recebeu: ${fraseDoPasso(p)}`);
    }
    etapas.push({
      ponta: AG(agente),
      linhas: [...new Set(linhas)],
      situacao: entregas.some((p) => p.situacao === 'erro')
        ? 'erro'
        : andando.length > 0
          ? 'fazendo'
          : 'feito',
      em: Math.min(...doAgente.map((p) => p.em)),
    });
  }
  const paraVoces = [
    ...new Set(
      juntarIguais(
        f.passos.filter((p) => PARA_VOCES.has(p.chave)),
        true,
      ).map(fraseDoPasso),
    ),
  ];
  const depois = [...new Set(f.passos.flatMap((p) => p.resultados))];
  return { etapas, paraVoces, depois };
}

// ---------------------------------------------------------------------------
// A comunicação de cada agente (a ficha)
// ---------------------------------------------------------------------------

export interface Conversa {
  /** Com quem: "Diretor", "Cientista", "Clientes", "Equipe"... */
  readonly com: string;
  readonly n: number;
}

const nomeNaFicha = (p: Ponta): string => (p.tipo === 'cliente' ? 'Clientes' : nomeDaPonta(p));

/**
 * O que o agente recebeu (e de quem) e o que enviou (e para quem), contando as tarefas do
 * diário. Teste e treino ficam de fora, como nos números do cartão.
 */
export function comunicacaoDoAgente(
  agente: Agente,
  tarefas: readonly TarefaDoFluxo[],
): { recebeu: Conversa[]; enviou: Conversa[] } {
  const recebeu = new Map<string, number>();
  const enviou = new Map<string, number>();
  for (const t of tarefas) {
    // A passagem é do Diretor: aparece na ficha dele, não na conversa entre os agentes.
    if (t.comQuem === 'teste' || t.situacao === 'fazendo' || t.passagem) continue;
    for (const p of passosDaTarefa(t)) {
      if (p.chave === 'erro') continue;
      if (p.para.tipo === 'agente' && p.para.agente === agente && t.agente === agente) {
        const k = nomeNaFicha(p.de);
        recebeu.set(k, (recebeu.get(k) ?? 0) + 1);
      }
      if (p.de.tipo === 'agente' && p.de.agente === agente) {
        const k = nomeNaFicha(p.para);
        enviou.set(k, (enviou.get(k) ?? 0) + 1);
      }
    }
  }
  const lista = (m: Map<string, number>) =>
    [...m].map(([com, n]) => ({ com, n })).sort((a, b) => b.n - a.n);
  return { recebeu: lista(recebeu), enviou: lista(enviou) };
}

/**
 * O que o Diretor passou a cada agente: as passagens anotadas (com quantos) e, antes da primeira
 * passagem de cada tipo de tarefa, as tarefas que a regra dele pediu (o que veio antes da Etapa 2).
 */
export function passadasPeloDiretor(tarefas: readonly TarefaDoFluxo[]): Conversa[] {
  const m = new Map<string, number>();
  const primeira = new Map<string, number>();
  for (const t of tarefas) {
    if (!t.passagem) continue;
    const k = `${t.agente}:${t.tarefa}`;
    primeira.set(k, Math.min(primeira.get(k) ?? Infinity, t.comecou));
  }
  for (const t of tarefas) {
    if (t.comQuem === 'teste') continue;
    let n = 0;
    if (t.passagem) n = t.passagem.quantos;
    else if (
      pedido(t).de.tipo === 'diretor' &&
      t.comecou < (primeira.get(`${t.agente}:${t.tarefa}`) ?? Infinity)
    )
      n = 1;
    if (n === 0) continue;
    const k = QUEM[t.agente].nome;
    m.set(k, (m.get(k) ?? 0) + n);
  }
  return [...m].map(([com, n]) => ({ com, n })).sort((a, b) => b.n - a.n);
}

/** "o Corretor", "a Avaliadora": o artigo de cada agente, para as frases do Diretor. */
export const ARTIGO: Readonly<Record<Agente, 'o' | 'a'>> = {
  corretor: 'o',
  funil: 'o',
  cientista: 'o',
  oportunidades: 'o',
  prospeccao: 'a',
  avaliadora: 'a',
};
/** "ao Corretor", "à Avaliadora". */
export const aoAgente = (a: Agente): string => `${ARTIGO[a] === 'a' ? 'à' : 'ao'} ${QUEM[a].nome}`;

/** As últimas passagens anotadas pelo Diretor, da mais nova para a mais velha. */
export function ultimasPassagens(
  tarefas: readonly TarefaDoFluxo[],
  max = 5,
): { id: string; em: number; para: Agente; frase: string }[] {
  return tarefas
    .filter((t) => t.passagem && t.comQuem !== 'teste')
    .sort((a, b) => b.comecou - a.comecou)
    .slice(0, max)
    .map((t) => ({
      id: t.id,
      em: t.comecou,
      para: t.agente,
      frase: fraseDoPasso(passosDaTarefa(t)[0]!),
    }));
}

/**
 * Como o Diretor passa o trabalho: o que dispara cada agente e em quanto tempo. São as regras de
 * `app.diretor_rodar` (a cada minuto, migração 20261203150000) e os relógios que ficaram: o do
 * Corretor (10 s), o do Funil (1 min) e a coleta do Cientista.
 */
export const COMO_O_DIRETOR_PASSA: readonly {
  readonly agente: Agente;
  readonly quando: string;
  readonly naHora: boolean;
}[] = [
  { agente: 'corretor', quando: 'Mensagem nova de cliente: em até 10 segundos', naHora: true },
  { agente: 'funil', quando: 'Conversa com mensagem nova: em até 1 minuto', naHora: true },
  { agente: 'cientista', quando: 'Coleta do mercado: segunda e quinta às 6h', naHora: false },
  {
    agente: 'oportunidades',
    quando: 'Terrenos novos: assim que a coleta acaba e os anúncios são conferidos',
    naHora: true,
  },
  {
    agente: 'prospeccao',
    quando:
      'Público: quando a coleta acaba, ou 30 minutos depois de alguém mexer num anúncio. Roteiro: quando o público fica pronto',
    naHora: true,
  },
  {
    agente: 'avaliadora',
    quando:
      'Atendimento: quando o dia da conversa acaba e ela fica 3 horas parada. Acerto: 12 horas depois de o cliente esquentar',
    naHora: true,
  },
];
