/**
 * Os pedidos de visita presencial que a IA combinou (24/11/2026), só na Imova.
 *
 * Pedido do dono: "A visita presencial não deve ser apresentada como link ou como algo
 * certo. Deve ser enviado uma solicitação se dá certo e deve aparecer um aviso para
 * todos os admins." Em 25/11/2026, depois do protótipo, o aviso mostra o nome do
 * cliente, o local da visita e o dia e o horário que o cliente pediu, com três botões
 * (`vigia-de-visitas.tsx`):
 * - Aceitar: no dia e no horário pedidos (se ele disse só o período, o admin escolhe a
 *   hora dentro dele). A visita entra na Agenda e o cliente recebe a confirmação.
 * - Agendar: o admin escolhe o dia e o horário. Dentro do que o cliente pediu, vale
 *   como aceitar; fora, o cliente recebe a proposta e o horário fica reservado na Agenda
 *   até ele responder ("Cliente confirmou" ou "Cliente não pode").
 * - Não é possível: o motivo fica só para a equipe; nada sai ao cliente.
 * - Ignorar (30/12/2026): o aviso some para todos, num toque; nada sai ao cliente.
 *
 * O banco é quem decide quem vê e quem pode, e é quem escreve a mensagem
 * (`public.visita_pedido_decidir`, migrações 20261124190000 e 20261125180000). Os textos
 * daqui são a prévia: escritos igual aos do banco (`app.visita_pedido_texto`).
 */
import { createClient } from '@/lib/supabase/client';

export type Periodo = 'manha' | 'tarde' | 'noite';
export type Decisao = 'aprovada' | 'outro_dia' | 'recusada';

export interface PedidoDeVisita {
  readonly id: string;
  readonly conversaId: string;
  readonly cliente: string;
  /** Para onde vai "Ver conversa". */
  readonly caminho: string;
  /** Como o cliente reconhece: "o terreno em Tabatinga". */
  readonly imovel: string;
  /** O título do cartão: "Terreno em Tabatinga". */
  readonly titulo: string;
  /** "Nísia Floresta/RN", quando o anúncio tem a cidade. */
  readonly lugar: string | null;
  /** O código do anúncio, para o admin. */
  readonly codigo: string | null;
  /** O anúncio do pedido (para os horários dos dias de visita), ou null. */
  readonly anuncioId: string | null;
  /** O dia que a IA entendeu (AAAA-MM-DD), ou null. */
  readonly data: string | null;
  readonly periodo: Periodo | null;
  /** A hora exata que o cliente pediu (HH:MM), ou null. */
  readonly hora: string | null;
  /** O dia pedido por extenso, do banco: "quinta-feira, 26/11, de manhã". */
  readonly diaPedido: string;
  /** As palavras do cliente: "quinta de manhã". */
  readonly comoDisse: string | null;
  readonly criadoEm: string;
  /** Até quando a janela de 24 h está aberta (desde 22/12/2026), ou null se não se sabe. */
  readonly janelaAte: string | null;
  /** Até 3 horários livres na agenda de quem está vendo (29/12/2026), o melhor primeiro. */
  readonly sugestoes: readonly HorarioSugerido[];
}

/** Um horário livre que o banco sugere para a visita. */
export interface HorarioSugerido {
  /** AAAA-MM-DD. */
  readonly dia: string;
  /** HH:MM. */
  readonly hora: string;
  /** Já há visita a este imóvel nesse dia: uma viagem só. */
  readonly junto: boolean;
}

export const CHAVE_DOS_PEDIDOS_DE_VISITA = ['visita-pedidos'] as const;
export const CHAVE_DOS_AGUARDANDO = ['visita-pedidos-aguardando'] as const;

export const PERIODOS: Readonly<
  Record<Periodo, { rotulo: string; padrao: string; de: number; ate: number }>
> = {
  manha: { rotulo: 'de manhã', padrao: '09:00', de: 8, ate: 12 },
  tarde: { rotulo: 'à tarde', padrao: '14:00', de: 13, ate: 18 },
  noite: { rotulo: 'à noite', padrao: '18:00', de: 18, ate: 21 },
};

/** Os motivos de "Não é possível" (só a equipe vê). */
export const MOTIVOS_DE_NAO = [
  'Ninguém disponível nesse dia',
  'Imóvel indisponível para visita',
  'Outro motivo',
] as const;

const DIAS = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

const PERIODOS_VALIDOS: readonly Periodo[] = ['manha', 'tarde', 'noite'];
const DIA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const HORA_HHMM = /^\d{2}:\d{2}$/;

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A janela de 24 h do pedido: até quando dá para responder, ou que já fechou. Com ela
 * fechada, nem a confirmação nem a proposta chegam ao cliente (22/12/2026: a tela não dizia,
 * e o pedido sumia da lista sem ninguém ter falado com ele).
 */
export function janelaDoPedido(
  p: Pick<PedidoDeVisita, 'janelaAte'>,
  agora: Date,
): { fechada: boolean; texto: string } | null {
  if (p.janelaAte === null) return null;
  const ate = new Date(p.janelaAte);
  if (Number.isNaN(ate.getTime())) return null;
  if (ate.getTime() <= agora.getTime()) {
    return {
      fechada: true,
      texto: 'A janela de 24 h fechou: o cliente só recebe modelo aprovado, pela conversa.',
    };
  }
  const dia = diaEmFortaleza(ate);
  const quando = dia === diaEmFortaleza(agora) ? 'hoje' : diaExtenso(dia);
  return {
    fechada: false,
    texto: `Dá para responder até ${quando}, ${horaTexto(horaEmFortaleza(ate))}.`,
  };
}

function lerSugestoes(valor: unknown): HorarioSugerido[] {
  return (Array.isArray(valor) ? valor : []).flatMap((bruta) => {
    const s = (bruta ?? {}) as Record<string, unknown>;
    const dia = texto(s.dia);
    const hora = texto(s.hora);
    return dia !== null && DIA_ISO.test(dia) && hora !== null && HORA_HHMM.test(hora)
      ? [{ dia, hora, junto: s.junto === true }]
      : [];
  });
}

/**
 * Quem ainda dá para responder vem primeiro (a janela que fecha antes, na frente); quem já
 * passou das 24 h fica no fim, porque depende de modelo. Dentro de cada grupo, a ordem do banco.
 */
export function naOrdemDeResponder(
  lista: readonly PedidoDeVisita[],
  agora: Date,
): PedidoDeVisita[] {
  const peso = (p: PedidoDeVisita): number => {
    const ate = p.janelaAte === null ? Number.NaN : new Date(p.janelaAte).getTime();
    if (Number.isNaN(ate)) return Number.MAX_SAFE_INTEGER - 1;
    return ate > agora.getTime() ? ate : Number.MAX_SAFE_INTEGER;
  };
  return [...lista].sort((a, b) => peso(a) - peso(b));
}

/** Um pedido como o banco devolve; null quando falta o que o cartão precisa. */
export function lerPedido(valor: unknown): PedidoDeVisita | null {
  if (valor === null || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  const id = texto(v.id);
  const conversaId = texto(v.conversa_id);
  const criadoEm = texto(v.criado_em);
  if (id === null || conversaId === null || criadoEm === null) return null;
  const data = texto(v.data);
  const hora = texto(v.hora);
  const imovel = texto(v.imovel) ?? 'o imóvel';
  return {
    id,
    conversaId,
    cliente: texto(v.cliente) ?? 'Um cliente',
    caminho: texto(v.caminho) ?? '/conversas',
    imovel,
    titulo: texto(v.titulo) ?? maiuscula(imovel.replace(/^(o|a) /, '')),
    lugar: texto(v.lugar),
    codigo: texto(v.imovel_codigo),
    anuncioId: texto(v.anuncio_id),
    data: data !== null && DIA_ISO.test(data) ? data : null,
    periodo: PERIODOS_VALIDOS.find((p) => p === v.periodo) ?? null,
    hora: hora !== null && HORA_HHMM.test(hora) ? hora : null,
    diaPedido: texto(v.dia_pedido) ?? 'dia a combinar',
    comoDisse: texto(v.como_disse),
    criadoEm,
    janelaAte: texto(v.janela_ate),
    sugestoes: lerSugestoes(v.sugestoes),
  };
}

/** Os pedidos abertos, do mais antigo ao mais novo. Quem não é admin recebe lista vazia. */
export async function lerPedidosDeVisita(): Promise<PedidoDeVisita[]> {
  const { data, error } = await createClient().rpc('visita_pedidos_abertos');
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : [])
    .map(lerPedido)
    .filter((p): p is PedidoDeVisita => p !== null);
}

/** A linha da notificação do sistema: quem, o quê e quando, como o cliente disse. */
export function linhaDoPedido(p: PedidoDeVisita): string {
  return `${p.cliente} quer ver ${p.imovel} · ${p.comoDisse ?? p.diaPedido}`;
}

// ------------------------------------------------------------------ dias e horas

/** "quinta-feira, 26/11". */
export function diaExtenso(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()] ?? ''}, ${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

/** "qui, 26/11", para caber no botão. */
export function diaCurto(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  return `${(DIAS[d.getUTCDay()] ?? '').slice(0, 3)}, ${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

/** "10h", "10h30". */
export function horaTexto(hora: string): string {
  const [h = '0', m = '00'] = hora.split(':');
  return `${Number(h)}h${m === '00' ? '' : m}`;
}

/** O dia e o horário pedidos, como o cartão mostra: "Quinta-feira, 26/11 · de manhã". */
export function quandoPedido(p: PedidoDeVisita): string {
  if (p.data === null) return 'Dia a combinar';
  const quando =
    p.hora !== null ? horaTexto(p.hora) : p.periodo !== null ? PERIODOS[p.periodo].rotulo : null;
  return quando === null
    ? maiuscula(diaExtenso(p.data))
    : `${maiuscula(diaExtenso(p.data))} · ${quando}`;
}

/** Os horários de meia em meia hora dentro do período (ou do dia comercial, sem período). */
export function horariosDoPeriodo(periodo: Periodo | null): string[] {
  const de = periodo === null ? 8 : PERIODOS[periodo].de;
  const ate = periodo === null ? 18 : PERIODOS[periodo].ate;
  const lista: string[] = [];
  for (let h = de; h < ate; h += 1) {
    const hh = String(h).padStart(2, '0');
    lista.push(`${hh}:00`, `${hh}:30`);
  }
  return lista;
}

/** "AAAA-MM-DD" de hoje (ou daqui a `maisDias`) em Fortaleza. */
export function diaEmFortaleza(agora: Date, maisDias = 0): string {
  const local = new Date(agora.getTime() - 3 * 60 * 60 * 1000 + maisDias * 24 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

/** "HH:MM" de um instante em Fortaleza. */
export function horaEmFortaleza(instante: Date): string {
  return new Date(instante.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(11, 16);
}

/** Sábado ou domingo (o feriado o banco confere). */
export function fimDeSemana(dia: string): boolean {
  const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return semana === 0 || semana === 6;
}

/** O dia útil (segunda a sexta) seguinte. */
export function diaUtilSeguinte(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  do {
    d.setUTCDate(d.getUTCDate() + 1);
  } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/** O instante em Fortaleza (UTC−3, sem horário de verão) que vai ao banco. */
export function quandoEmFortaleza(dia: string, hora: string): string | null {
  if (!DIA_ISO.test(dia) || !HORA_HHMM.test(hora)) return null;
  return `${dia}T${hora}:00-03:00`;
}

/** A hora que o formulário traz: a pedida, a do período ou 9h. */
export function horaSugerida(p: PedidoDeVisita): string {
  return p.hora ?? (p.periodo !== null ? PERIODOS[p.periodo].padrao : '09:00');
}

/**
 * O dia e a hora com que "Agendar" abre: o dia útil seguinte ao pedido (ou a amanhã, se
 * o cliente não disse o dia ou o dia já passou), na hora pedida.
 */
export function sugestaoParaAgendar(p: PedidoDeVisita, agora: Date): { dia: string; hora: string } {
  const hoje = diaEmFortaleza(agora);
  const base = p.data !== null && p.data >= hoje ? p.data : hoje;
  return { dia: diaUtilSeguinte(base), hora: horaSugerida(p) };
}

/** Por que o dia e a hora não servem, ou null quando servem. */
export function problemaDoQuando(dia: string, hora: string, agora: Date): string | null {
  const quando = quandoEmFortaleza(dia, hora);
  if (quando === null) return 'Escolha o dia e o horário.';
  if (new Date(quando).getTime() < agora.getTime()) {
    return 'Escolha um dia e um horário que ainda não passaram.';
  }
  if (fimDeSemana(dia)) return 'A Agenda não aceita sábado nem domingo. Escolha um dia útil.';
  return null;
}

// ------------------------------------------------------------------ o que o cliente recebe

function aoImovel(imovel: string): string {
  if (imovel.startsWith('o ')) return `ao ${imovel.slice(2)}`;
  if (imovel.startsWith('a ')) return `à ${imovel.slice(2)}`;
  return 'ao imóvel';
}

/** A confirmação, igual à do banco. */
export function textoDaConfirmacao(imovel: string, dia: string, hora: string): string {
  return `Combinado! Sua visita ${aoImovel(imovel)} ficou para ${diaExtenso(dia)}, às ${horaTexto(hora)}. Qualquer coisa, é só me chamar por aqui.`;
}

/** A proposta de outro horário, igual à do banco. */
export function textoDaProposta(p: PedidoDeVisita, dia: string, hora: string): string {
  const abertura =
    p.data === null
      ? ''
      : dia === p.data
        ? 'Nesse horário não vamos conseguir. '
        : 'Nesse dia não vamos conseguir. ';
  return `${abertura}Pode ser ${diaExtenso(dia)}, às ${horaTexto(hora)}?`;
}

/** O dia e a hora cabem no que o cliente pediu (o dia e a hora, ou o dia e o período). */
export function dentroDoPedido(p: PedidoDeVisita, dia: string, hora: string): boolean {
  if (p.data === null || dia !== p.data) return false;
  if (p.hora !== null) return hora === p.hora;
  if (p.periodo === null) return true;
  const [h = '0', m = '0'] = hora.split(':');
  const horas = Number(h) + Number(m) / 60;
  return horas >= PERIODOS[p.periodo].de && horas < PERIODOS[p.periodo].ate;
}

/** O que "Agendar" faz com o dia e a hora escolhidos: confirma ou propõe. */
export function oQueSai(
  p: PedidoDeVisita,
  dia: string,
  hora: string,
): { decisao: 'aprovada' | 'outro_dia'; texto: string } {
  return dentroDoPedido(p, dia, hora)
    ? { decisao: 'aprovada', texto: textoDaConfirmacao(p.imovel, dia, hora) }
    : { decisao: 'outro_dia', texto: textoDaProposta(p, dia, hora) };
}

/**
 * Por que os horários sugeridos não são o que o cliente pediu, ou null quando o primeiro é
 * (ou quando ele não disse o dia).
 */
export function porQueOutroHorario(p: PedidoDeVisita, agora: Date): string | null {
  if (p.data === null || p.sugestoes.length === 0) return null;
  if (p.sugestoes.some((s) => dentroDoPedido(p, s.dia, s.hora))) return null;
  if (p.data < diaEmFortaleza(agora)) return 'O dia que o cliente pediu já passou.';
  if (fimDeSemana(p.data)) return 'O cliente pediu fim de semana, e a Agenda só aceita dia útil.';
  return 'O que o cliente pediu não está livre na sua Agenda.';
}

// ------------------------------------------------------------------ a decisão

export interface ResultadoDaDecisao {
  readonly ok: boolean;
  readonly motivo: string | null;
  readonly mensagemSaiu: boolean;
  readonly naAgenda: boolean;
  /** Quem decidiu antes (no `ja_decidido`). */
  readonly por: string | null;
  /** Por que a Agenda recusou (`horario_ocupado`, `dia_nao_util`...). */
  readonly agendaMotivo: string | null;
  /** O que já ocupa o horário. */
  readonly conflitos: readonly string[];
  /** Quantas visitas antigas deste cliente ao mesmo imóvel saíram da Agenda (29/12/2026). */
  readonly tirouAnteriores: number;
}

export function lerResultado(valor: unknown): ResultadoDaDecisao {
  const v = (valor ?? {}) as Record<string, unknown>;
  const agenda = (v.agenda ?? {}) as Record<string, unknown>;
  const conflitos = Array.isArray(agenda.conflitos) ? agenda.conflitos : [];
  return {
    ok: v.ok === true,
    motivo: texto(v.motivo),
    mensagemSaiu: v.mensagem_saiu === true,
    naAgenda: v.na_agenda === true,
    por: texto(v.por),
    agendaMotivo: texto(agenda.motivo),
    conflitos: conflitos
      .map((c) => texto((c as Record<string, unknown> | null)?.titulo))
      .filter((t): t is string => t !== null),
    tirouAnteriores: typeof v.tirou_anteriores === 'number' ? v.tirou_anteriores : 0,
  };
}

export async function decidirPedidoDeVisita(
  id: string,
  decisao: Decisao,
  quando: string | null,
  motivo: string | null,
): Promise<ResultadoDaDecisao> {
  const { data, error } = await createClient().rpc('visita_pedido_decidir', {
    p_id: id,
    p_decisao: decisao,
    ...(quando === null ? {} : { p_quando: quando }),
    ...(motivo === null || motivo.trim() === '' ? {} : { p_motivo: motivo.trim() }),
  });
  if (error) throw new Error(error.message);
  return lerResultado(data);
}

/**
 * "Ignorar" (30/12/2026): o aviso some para todos os admins e nada mais acontece: nenhuma
 * mensagem ao cliente, nada na Agenda. Se ele falar em visita de novo, o banco abre outro.
 */
export async function ignorarPedidoDeVisita(id: string): Promise<ResultadoDaDecisao> {
  const { data, error } = await createClient().rpc('visita_pedido_ignorar', { p_id: id });
  if (error) throw new Error(error.message);
  return lerResultado(data);
}

export interface Aviso {
  readonly titulo: string;
  readonly descricao: string | null;
  readonly tom: 'sucesso' | 'aviso' | 'erro';
}

/** Por que a Agenda recusou, em palavras de quem usa. */
function porQueAAgendaRecusou(r: ResultadoDaDecisao): Aviso {
  if (r.agendaMotivo === 'horario_ocupado') {
    return {
      titulo: 'Esse horário já está ocupado na Agenda',
      descricao:
        r.conflitos.length > 0
          ? `Já tem: ${r.conflitos.join(', ')}. Escolha outro horário.`
          : 'Escolha outro horário.',
      tom: 'erro',
    };
  }
  // 22/12/2026: o horário é de um dia de visita aberto, e quem atende é outra pessoa.
  if (r.agendaMotivo === 'horario_cheio') {
    return {
      titulo: 'Esse horário do dia de visita já está ocupado',
      descricao: 'Outro cliente ficou com ele. Escolha outro horário livre.',
      tom: 'erro',
    };
  }
  if (r.agendaMotivo === 'ja_marcado') {
    return {
      titulo: 'Esse cliente já tem visita nesse dia',
      descricao: 'Veja na Agenda, em Dias de visita.',
      tom: 'erro',
    };
  }
  if (r.agendaMotivo === 'sem_responsavel') {
    return {
      titulo: 'O dia de visita está sem quem atenda',
      descricao: 'Escolha a pessoa em Agenda, Dias de visita, e aprove de novo.',
      tom: 'erro',
    };
  }
  if (r.agendaMotivo === 'dia_nao_util') {
    return {
      titulo: 'A Agenda não aceita esse dia',
      descricao: 'Sábado, domingo e feriado não entram na Agenda. Escolha um dia útil.',
      tom: 'erro',
    };
  }
  if (r.agendaMotivo === 'no_passado') {
    return { titulo: 'Esse horário já passou', descricao: 'Escolha outro horário.', tom: 'erro' };
  }
  if (r.agendaMotivo === 'suprimido') {
    return {
      titulo: 'Esse cliente pediu para não receber mensagens',
      descricao: 'A visita não foi marcada. Fale com a gestão.',
      tom: 'erro',
    };
  }
  return {
    titulo: 'A Agenda não aceitou a visita',
    descricao: r.agendaMotivo === null ? 'Tente outro horário.' : `Motivo: ${r.agendaMotivo}.`,
    tom: 'erro',
  };
}

const SEM_MENSAGEM =
  'A mensagem não saiu (a janela de 24 h pode ter fechado): fale com o cliente pela conversa.';

/** O que o aviso diz depois da decisão, com a visita antiga que saiu da Agenda, se saiu. */
export function textoDaDecisao(decisao: Decisao, r: ResultadoDaDecisao): Aviso {
  const aviso = oQueAconteceu(decisao, r);
  if (!r.ok || r.tirouAnteriores === 0) return aviso;
  const antigas =
    r.tirouAnteriores === 1
      ? 'A visita antiga deste cliente a este imóvel saiu da Agenda.'
      : `As ${r.tirouAnteriores} visitas antigas deste cliente a este imóvel saíram da Agenda.`;
  return { ...aviso, descricao: [aviso.descricao, antigas].filter(Boolean).join(' ') };
}

function jaDecidido(r: ResultadoDaDecisao): Aviso {
  return {
    titulo: 'Esse pedido já foi decidido',
    descricao: r.por === null ? null : `Quem decidiu foi ${r.por}.`,
    tom: 'aviso',
  };
}

/** O que o aviso diz depois do "Ignorar". */
export function textoDoIgnorar(r: ResultadoDaDecisao): Aviso {
  if (r.ok) {
    return {
      titulo: 'Pedido ignorado',
      descricao: 'Nada foi mandado ao cliente.',
      tom: 'sucesso',
    };
  }
  switch (r.motivo) {
    case 'ja_decidido':
      return jaDecidido(r);
    case 'nao_existe':
      return { titulo: 'Esse pedido não existe mais', descricao: null, tom: 'aviso' };
    case 'sem_permissao':
      return { titulo: 'Só admin decide pedido de visita', descricao: null, tom: 'erro' };
    default:
      return { titulo: 'Não deu para ignorar', descricao: 'Tente de novo.', tom: 'erro' };
  }
}

function oQueAconteceu(decisao: Decisao, r: ResultadoDaDecisao): Aviso {
  if (!r.ok) {
    if (r.motivo === 'ja_decidido') return jaDecidido(r);
    if (r.motivo === 'agenda_recusou') return porQueAAgendaRecusou(r);
    const porque: Record<string, string> = {
      sem_permissao: 'Só admin decide pedido de visita.',
      quando_invalido: 'Escolha um dia e um horário que ainda não passaram.',
      nao_existe: 'O pedido não existe mais.',
      janela_fechada:
        'A janela de 24 h fechou, e a proposta não chegaria ao cliente. Mande um modelo pela conversa; o pedido continua aqui.',
    };
    return {
      titulo: 'Não deu para decidir',
      descricao: porque[r.motivo ?? ''] ?? r.motivo,
      tom: 'erro',
    };
  }
  if (decisao === 'aprovada') {
    return {
      titulo: 'Visita aceita',
      descricao: !r.mensagemSaiu
        ? SEM_MENSAGEM
        : r.naAgenda
          ? 'O cliente recebeu a confirmação e a visita está na Agenda.'
          : 'O cliente recebeu a confirmação. Marque a visita na Agenda: a conversa não tem ficha.',
      tom: r.mensagemSaiu && r.naAgenda ? 'sucesso' : 'aviso',
    };
  }
  if (decisao === 'outro_dia') {
    return {
      titulo: 'Novo horário enviado',
      descricao: !r.mensagemSaiu
        ? SEM_MENSAGEM
        : r.naAgenda
          ? 'O cliente recebeu a proposta, e o horário ficou reservado na Agenda até ele responder.'
          : 'O cliente recebeu a proposta; a resposta dele chega na conversa.',
      tom: r.mensagemSaiu ? 'sucesso' : 'aviso',
    };
  }
  return {
    titulo: 'Marcado como não é possível',
    descricao: 'Nada foi enviado ao cliente. Fale com ele pela conversa.',
    tom: 'sucesso',
  };
}

/** Os pedidos que esta pessoa ainda não viu (para o toque e a notificação). */
export function pedidosNaoVistos(
  lista: readonly PedidoDeVisita[],
  vistos: ReadonlySet<string>,
): PedidoDeVisita[] {
  return lista.filter((p) => !vistos.has(p.id));
}

// ------------------------------------------------------------------ esperando o cliente

/** Uma proposta de outro horário que espera a resposta do cliente. */
export interface PedidoAguardando {
  readonly id: string;
  readonly cliente: string;
  readonly caminho: string;
  readonly imovel: string;
  /** "sexta-feira, 27/11, às 9h". */
  readonly quando: string;
  readonly marcadaPara: string;
  readonly propostoPor: string | null;
  readonly naAgenda: boolean;
}

export function lerAguardando(valor: unknown): PedidoAguardando | null {
  if (valor === null || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  const id = texto(v.id);
  const marcadaPara = texto(v.marcada_para);
  if (id === null || marcadaPara === null) return null;
  return {
    id,
    cliente: texto(v.cliente) ?? 'Um cliente',
    caminho: texto(v.caminho) ?? '/conversas',
    imovel: texto(v.imovel) ?? 'o imóvel',
    quando: texto(v.quando) ?? '',
    marcadaPara,
    propostoPor: texto(v.proposto_por),
    naAgenda: v.na_agenda === true,
  };
}

export async function lerPedidosAguardando(): Promise<PedidoAguardando[]> {
  const { data, error } = await createClient().rpc('visita_pedidos_aguardando');
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : [])
    .map(lerAguardando)
    .filter((p): p is PedidoAguardando => p !== null);
}

/** A confirmação que sai quando o cliente aceita a proposta. */
export function confirmacaoDaProposta(a: PedidoAguardando): string {
  const instante = new Date(a.marcadaPara);
  return textoDaConfirmacao(a.imovel, diaEmFortaleza(instante), horaEmFortaleza(instante));
}

export async function responderPeloCliente(
  id: string,
  confirmou: boolean,
): Promise<ResultadoDaDecisao> {
  const { data, error } = await createClient().rpc('visita_pedido_cliente_respondeu', {
    p_id: id,
    p_confirmou: confirmou,
  });
  if (error) throw new Error(error.message);
  return lerResultado(data);
}

/** O que o aviso diz depois de marcar a resposta do cliente. */
export function textoDaResposta(confirmou: boolean, r: ResultadoDaDecisao): Aviso {
  if (!r.ok) {
    if (r.motivo === 'ja_respondido') {
      return {
        titulo: 'A resposta já foi marcada',
        descricao: r.por === null ? null : `Quem marcou foi ${r.por}.`,
        tom: 'aviso',
      };
    }
    if (r.motivo === 'agenda_recusou') return porQueAAgendaRecusou(r);
    if (r.motivo === 'horario_passou') {
      return {
        titulo: 'O horário proposto já passou',
        descricao: 'Combine outro horário com o cliente pela conversa.',
        tom: 'erro',
      };
    }
    return { titulo: 'Não deu para marcar', descricao: r.motivo, tom: 'erro' };
  }
  if (!confirmou) {
    return {
      titulo: 'Reserva tirada da Agenda',
      descricao: 'Nada foi enviado ao cliente. Combine outro horário pela conversa.',
      tom: 'sucesso',
    };
  }
  return {
    titulo: 'Visita confirmada',
    descricao: r.mensagemSaiu
      ? 'O cliente recebeu a confirmação e a visita está na Agenda.'
      : SEM_MENSAGEM,
    tom: r.mensagemSaiu ? 'sucesso' : 'aviso',
  };
}
