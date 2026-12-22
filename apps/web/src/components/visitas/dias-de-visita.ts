/**
 * DIAS DE VISITA (22/12/2026, só na Imova, módulo `diasDeVisita`).
 *
 * Em 30 dias chegaram 58 clientes e 1 marcou visita: quem pergunta por um terreno ouvia
 * "vou verificar a agenda", porque não existia um dia aberto para oferecer. Aqui a equipe
 * abre o dia (imóveis, horários, quem atende), vê quem chamar, com o motivo de cada um, e
 * marca no horário livre.
 *
 * O banco é quem decide tudo (migração 20261222233000): quem entra em "Quem chamar", o
 * texto do convite, se o horário está livre e quem pode. Nada daqui envia mensagem: o
 * convite cai na caixa da conversa, e a pessoa lê, muda e envia.
 */
import { createClient } from '@/lib/supabase/client';
import { EMPRESA } from '@/lib/empresa';
import { fraseDoCliente, type TemperaturaDoFunil } from '@/components/conversas/funil-regra';

import { diaEmFortaleza, horaEmFortaleza, horaTexto } from './pedidos-de-visita';

export const DIAS_DE_VISITA_NA_EMPRESA: boolean = EMPRESA.modulos.diasDeVisita;

export const CHAVE_DOS_DIAS = ['dias-de-visita'] as const;
export const chaveDeQuemChamar = (diaId: string) =>
  ['dias-de-visita', 'quem-chamar', diaId] as const;
export const chaveDosHorariosAbertos = (anuncioId: string | null) =>
  ['dias-de-visita', 'horarios-abertos', anuncioId ?? 'todos'] as const;

export interface ImovelDoDia {
  readonly id: string;
  readonly codigo: string;
  readonly titulo: string;
}

export interface HorarioDoDia {
  /** "09:00". */
  readonly hora: string;
  readonly inicio: string;
  readonly marcadas: number;
  readonly livres: number;
  /** O compromisso de quem atende que ocupa esse horário, ou null. */
  readonly ocupado: string | null;
}

export type ResultadoNoDia = 'gostou' | 'nao_gostou' | 'nao_foi' | 'remarcou';

export interface VisitaDoDia {
  readonly taskId: string;
  readonly hora: string;
  /** O horário do dia em que ela cai, ou null (marcada fora da grade). */
  readonly noHorario: string | null;
  readonly inicio: string;
  readonly cliente: string;
  readonly conversaId: string | null;
  readonly caminho: string;
  readonly janelaAberta: boolean;
  /** O texto para confirmar perto do dia; null depois da visita. */
  readonly confirmar: string | null;
  readonly resultado: ResultadoNoDia | null;
}

export interface DiaDeVisita {
  readonly id: string;
  /** "2026-12-28". */
  readonly dia: string;
  /** "segunda-feira, 28/12". */
  readonly data: string;
  readonly lugar: string;
  readonly bairros: string;
  readonly porHorario: number;
  readonly recado: string | null;
  readonly responsavelId: string | null;
  readonly responsavel: string | null;
  readonly imoveis: readonly ImovelDoDia[];
  readonly horarios: readonly HorarioDoDia[];
  readonly visitas: readonly VisitaDoDia[];
  readonly chamados: number;
}

/** 1 quer visitar, 2 quente, 3 morno, 4 parou. */
export type Grupo = 1 | 2 | 3 | 4;

export interface PessoaParaChamar {
  readonly conversaId: string;
  readonly cliente: string;
  readonly caminho: string;
  readonly grupo: Grupo;
  readonly temperatura: TemperaturaDoFunil;
  readonly motivos: readonly string[];
  /** O que ela disse sobre visitar, com as palavras dela. */
  readonly frase: string | null;
  readonly ultimaEm: string | null;
  readonly janelaAte: string | null;
  readonly pedidoPendente: boolean;
  readonly temFicha: boolean;
  readonly situacao: 'chamado' | 'nao_pode' | null;
  readonly enviado: boolean;
  readonly respondeu: boolean;
}

export const GRUPOS: readonly { grupo: Grupo; titulo: string; explica: string }[] = [
  { grupo: 1, titulo: 'Já falaram em visitar', explica: 'Comece por estes.' },
  { grupo: 2, titulo: 'Quentes', explica: 'Mostraram interesse forte.' },
  { grupo: 3, titulo: 'Mornos', explica: 'Um dia marcado ajuda a decidir.' },
  { grupo: 4, titulo: 'Pararam', explica: 'Viram o imóvel e não seguiram a conversa.' },
];

// ------------------------------------------------------------------ leitura

type Cru = Record<string, unknown>;
const objeto = (v: unknown): Cru => (v !== null && typeof v === 'object' ? (v as Cru) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const numero = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const RESULTADOS: readonly ResultadoNoDia[] = ['gostou', 'nao_gostou', 'nao_foi', 'remarcou'];
const TEMPERATURAS: readonly TemperaturaDoFunil[] = ['frio', 'morno', 'quente', 'fora'];

/** Só caminho de dentro do CRM vira link. */
const caminhoDe = (v: unknown): string => {
  const c = texto(v);
  return c !== null && c.startsWith('/') && !c.startsWith('//') ? c : '/conversas';
};

export function lerDia(valor: unknown): DiaDeVisita | null {
  const v = objeto(valor);
  const id = texto(v.id);
  const dia = texto(v.dia);
  if (id === null || dia === null || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
  return {
    id,
    dia,
    data: texto(v.data) ?? dia,
    lugar: texto(v.lugar) ?? 'os imóveis do dia',
    bairros: texto(v.bairros) ?? 'Imóveis',
    porHorario: Math.max(1, numero(v.por_horario)),
    recado: texto(v.recado),
    responsavelId: texto(v.responsavel_id),
    responsavel: texto(v.responsavel),
    imoveis: lista(v.imoveis).flatMap((x) => {
      const i = objeto(x);
      const iid = texto(i.id);
      const codigo = texto(i.codigo);
      return iid && codigo ? [{ id: iid, codigo, titulo: texto(i.titulo) ?? codigo }] : [];
    }),
    horarios: lista(v.horarios).flatMap((x) => {
      const h = objeto(x);
      const hora = texto(h.hora);
      const inicio = texto(h.inicio);
      return hora && inicio
        ? [
            {
              hora,
              inicio,
              marcadas: numero(h.marcadas),
              livres: numero(h.livres),
              ocupado: texto(h.ocupado),
            },
          ]
        : [];
    }),
    visitas: lista(v.visitas).flatMap((x) => {
      const i = objeto(x);
      const taskId = texto(i.task_id);
      const hora = texto(i.hora);
      const inicio = texto(i.inicio);
      return taskId && hora && inicio
        ? [
            {
              taskId,
              hora,
              noHorario: texto(i.no_horario),
              inicio,
              cliente: texto(i.cliente) ?? 'Cliente',
              conversaId: texto(i.conversa),
              caminho: caminhoDe(i.caminho),
              janelaAberta: i.janela_aberta === true,
              confirmar: texto(i.confirmar),
              resultado: RESULTADOS.find((r) => r === i.resultado) ?? null,
            },
          ]
        : [];
    }),
    chamados: numero(v.chamados),
  };
}

export function lerPessoa(valor: unknown): PessoaParaChamar | null {
  const v = objeto(valor);
  const conversaId = texto(v.conversa);
  if (conversaId === null) return null;
  const grupo = numero(v.grupo);
  return {
    conversaId,
    cliente: texto(v.cliente) ?? 'Cliente sem nome',
    caminho: caminhoDe(v.caminho),
    grupo: grupo === 1 || grupo === 2 || grupo === 3 ? grupo : 4,
    temperatura: TEMPERATURAS.find((t) => t === v.temperatura) ?? 'frio',
    motivos: lista(v.motivos).filter((m): m is string => typeof m === 'string'),
    frase: texto(v.frase),
    ultimaEm: texto(v.ultima_em),
    janelaAte: texto(v.janela_ate),
    pedidoPendente: v.pedido_pendente === true,
    temFicha: v.tem_ficha === true,
    situacao: v.situacao === 'chamado' || v.situacao === 'nao_pode' ? v.situacao : null,
    enviado: v.enviado === true,
    respondeu: v.respondeu === true,
  };
}

// ------------------------------------------------------------------ o que a tela diz

/** Por que o banco recusou, em palavras de quem usa. */
const RECUSAS: Readonly<Record<string, string>> = {
  sem_permissao: 'Só admin, gestor e SDR mexem nos dias de visita.',
  horario_invalido: 'Os horários vão das 6h às 20h, até 12 no dia.',
  sem_horario: 'Escolha pelo menos um horário.',
  por_horario_invalido: 'Cabem de 1 a 6 clientes por horário.',
  sem_dia: 'Escolha o dia.',
  no_passado: 'Esse horário já passou.',
  longe_demais: 'Dá para abrir dias dos próximos três meses.',
  dia_nao_util: 'Sábado, domingo e feriado não têm visita. Escolha um dia útil.',
  sem_responsavel: 'Escolha quem atende o dia: precisa ser alguém ativo da equipe.',
  sem_imovel: 'Escolha pelo menos um imóvel.',
  imovel_invalido: 'Um dos imóveis foi vendido ou excluído. Tire esse da lista.',
  imoveis_demais: 'Cabem até 10 imóveis num dia.',
  dia_fechado: 'Este dia de visita foi fechado.',
  tem_visitas:
    'Já tem visita marcada: o dia, quem atende e o horário dela não mudam por aqui. Mude a visita na Agenda.',
  ja_tem_dia: 'Essa pessoa já tem um dia de visita nessa data. Mude o que já existe.',
  sem_vaga: 'Não há mais horário livre neste dia.',
  conversa_inexistente: 'Não achei a conversa deste cliente.',
  suprimido: 'Este cliente pediu para não receber mensagens.',
  sem_ficha: 'A conversa não tem ficha de cliente. Crie a ficha e marque de novo.',
  tem_pedido:
    'Este cliente já tem um pedido de visita esperando um admin. Decida no aviso do pedido: ele também confirma com o cliente.',
  ja_marcado: 'Este cliente já tem visita neste dia.',
  horario_fora_do_dia: 'Esse horário não está aberto neste dia.',
  horario_ocupado: 'Quem atende tem outro compromisso nesse horário.',
  horario_cheio: 'Esse horário acabou de ser ocupado. Escolha outro.',
};

export function fraseDaRecusa(motivo: string | null): string {
  return (motivo !== null ? RECUSAS[motivo] : undefined) ?? 'Não deu certo agora. Tente de novo.';
}

/** Por que chamar esta pessoa: o que ela disse sobre visitar ou o que mais pesa nela. */
export function motivoDeChamar(p: PessoaParaChamar): string {
  if (p.frase !== null) return `Disse: “${p.frase}”`;
  if (p.motivos.length === 0) return 'Chegou pelo anúncio deste imóvel';
  return fraseDoCliente({ temperatura: p.temperatura, motivos: p.motivos, pontos: 0, desde: '' });
}

/** Se o convite ainda sai como mensagem comum, e até quando. */
export function janelaDaPessoa(
  ate: string | null,
  agora: Date,
): { aberta: boolean; texto: string } {
  const t = ate === null ? Number.NaN : Date.parse(ate);
  if (Number.isNaN(t) || t <= agora.getTime()) {
    return { aberta: false, texto: 'Janela de 24 h fechada: ligue ou mande modelo' };
  }
  const fim = new Date(t);
  const quando =
    diaEmFortaleza(fim) === diaEmFortaleza(agora)
      ? 'hoje'
      : diaEmFortaleza(fim) === diaEmFortaleza(agora, 1)
        ? 'amanhã'
        : `${diaEmFortaleza(fim).slice(8, 10)}/${diaEmFortaleza(fim).slice(5, 7)}`;
  return {
    aberta: true,
    texto: `Dá para escrever até ${quando}, ${horaTexto(horaEmFortaleza(fim))}`,
  };
}

/** Em que pé está o convite, ou null para quem ainda não foi chamado. */
export function situacaoDoConvite(p: PessoaParaChamar): string | null {
  if (p.situacao === 'nao_pode') return 'Não pode neste dia';
  if (p.situacao !== 'chamado') return null;
  if (p.respondeu) return 'Respondeu depois do convite';
  return p.enviado ? 'Convite enviado' : 'Convite aberto, sem envio';
}

/** Quem ainda falta chamar: sem convite, sem "não pode" e sem pedido esperando um admin. */
export function porChamar(pessoas: readonly PessoaParaChamar[]): number {
  return pessoas.filter((p) => p.situacao === null && !p.pedidoPendente && p.grupo <= 3).length;
}

export function livresDoDia(d: DiaDeVisita): number {
  return d.horarios.reduce((n, h) => n + h.livres, 0);
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "3 horários livres · 2 visitas marcadas". */
export function resumoDoDia(d: DiaDeVisita): string {
  const livres = livresDoDia(d);
  return [
    livres === 0 ? 'Sem horário livre' : plural(livres, 'horário livre', 'horários livres'),
    d.visitas.length === 0
      ? 'nenhuma visita marcada'
      : plural(d.visitas.length, 'visita marcada', 'visitas marcadas'),
  ].join(' · ');
}

/** O dia que já passou, numa linha: "3 visitas: 1 gostou, 1 não foi, 1 sem resposta". */
export function resumoDoQuePassou(d: DiaDeVisita): string {
  if (d.visitas.length === 0) return 'Nenhuma visita';
  const conta = (r: ResultadoNoDia | null) => d.visitas.filter((v) => v.resultado === r).length;
  const partes = (
    [
      ['gostou', 'gostou', 'gostaram'],
      ['nao_gostou', 'não gostou', 'não gostaram'],
      ['nao_foi', 'não foi', 'não foram'],
      ['remarcou', 'remarcou', 'remarcaram'],
      [null, 'sem resultado', 'sem resultado'],
    ] as const
  ).flatMap(([r, um, varios]) => {
    const n = conta(r);
    return n === 0 ? [] : [plural(n, um, varios)];
  });
  return `${plural(d.visitas.length, 'visita', 'visitas')}: ${partes.join(', ')}`;
}

/** Os dias pela frente (com hoje) e os que passaram, do mais recente. */
export function separarDias(
  dias: readonly DiaDeVisita[],
  hoje: string,
): { abertos: DiaDeVisita[]; passados: DiaDeVisita[] } {
  return {
    abertos: dias.filter((d) => d.dia >= hoje),
    passados: dias.filter((d) => d.dia < hoje).reverse(),
  };
}

/** Os horários da equipe: manhã e tarde, com folga para chegar ao terreno. */
export const HORARIOS_COMUNS = [
  '08:00',
  '09:00',
  '10:00',
  '10:30',
  '11:00',
  '14:00',
  '15:00',
  '15:30',
  '16:00',
  '17:00',
] as const;
export const HORARIOS_DE_PARTIDA: readonly string[] = ['09:00', '10:30', '14:00', '15:30'];

/** Os horários em ordem e sem repetir; o que não é hora fica de fora. */
export function arrumarHorarios(horas: readonly string[]): string[] {
  return [...new Set(horas.filter((h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h)))].sort();
}

/** Um horário no meio da visita anterior: quem atende não estaria livre. */
export function horariosColados(horas: readonly string[], duracaoMin = 45): boolean {
  const min = arrumarHorarios(horas).map((h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3)));
  return min.some((m, i) => i > 0 && m - (min[i - 1] ?? 0) < duracaoMin);
}

// ------------------------------------------------------------------ o banco

export type Resposta<T> = ({ ok: true } & T) | { ok: false; motivo: string | null };

/** A resposta de uma função do banco; o erro de rede vira exceção com frase de gente. */
function conferir(data: unknown, error: { message: string } | null): Cru {
  if (error) throw new Error('O CRM não respondeu. Tente de novo em instantes.');
  return objeto(data);
}

export async function lerDias(): Promise<DiaDeVisita[]> {
  const { data, error } = await createClient().rpc('visita_dias_lista');
  if (error) throw new Error('O CRM não respondeu. Tente de novo em instantes.');
  return lista(data)
    .map(lerDia)
    .filter((d): d is DiaDeVisita => d !== null);
}

export async function lerQuemChamar(diaId: string): Promise<PessoaParaChamar[]> {
  const { data, error } = await createClient().rpc('visita_dia_quem_chamar', { p_id: diaId });
  const r = conferir(data, error);
  if (r.ok !== true) throw new Error(fraseDaRecusa(texto(r.motivo)));
  return lista(r.pessoas)
    .map(lerPessoa)
    .filter((p): p is PessoaParaChamar => p !== null);
}

export interface FormularioDoDia {
  readonly id: string | null;
  readonly dia: string;
  readonly horarios: readonly string[];
  readonly porHorario: number;
  readonly responsavelId: string;
  readonly anuncios: readonly string[];
  readonly recado: string;
}

export async function salvarDia(f: FormularioDoDia): Promise<Resposta<{ id: string }>> {
  const recado = f.recado.trim();
  const { data, error } = await createClient().rpc('visita_dia_salvar', {
    p_dia: f.dia,
    p_horarios: [...f.horarios],
    p_por_horario: f.porHorario,
    p_responsavel: f.responsavelId,
    p_anuncios: [...f.anuncios],
    ...(recado === '' ? {} : { p_recado: recado }),
    ...(f.id === null ? {} : { p_id: f.id }),
  });
  const r = conferir(data, error);
  const id = texto(r.id);
  return r.ok === true && id !== null ? { ok: true, id } : { ok: false, motivo: texto(r.motivo) };
}

export async function fecharDia(id: string): Promise<Resposta<{ visitas: number }>> {
  const { data, error } = await createClient().rpc('visita_dia_cancelar', { p_id: id });
  const r = conferir(data, error);
  return r.ok === true
    ? { ok: true, visitas: numero(r.visitas) }
    : { ok: false, motivo: texto(r.motivo) };
}

/** Um texto pronto para a conversa: quem envia é a pessoa. */
export interface TextoPronto {
  readonly texto: string;
  readonly caminho: string;
  readonly janelaAberta: boolean;
}

export async function chamar(diaId: string, conversaId: string): Promise<Resposta<TextoPronto>> {
  const { data, error } = await createClient().rpc('visita_dia_chamar', {
    p_id: diaId,
    p_conversa: conversaId,
  });
  const r = conferir(data, error);
  const convite = texto(r.texto);
  return r.ok === true && convite !== null
    ? {
        ok: true,
        texto: convite,
        caminho: caminhoDe(r.caminho),
        janelaAberta: r.janela_aberta === true,
      }
    : { ok: false, motivo: texto(r.motivo) };
}

export async function marcarNoDia(
  diaId: string,
  conversaId: string,
  hora: string,
): Promise<Resposta<TextoPronto>> {
  const { data, error } = await createClient().rpc('visita_dia_marcar', {
    p_id: diaId,
    p_conversa: conversaId,
    p_hora: hora,
  });
  const r = conferir(data, error);
  return r.ok === true
    ? {
        ok: true,
        texto: texto(r.confirmacao) ?? '',
        caminho: caminhoDe(r.caminho),
        janelaAberta: r.janela_aberta === true,
      }
    : { ok: false, motivo: texto(r.motivo) };
}

export async function naoPodeNoDia(
  diaId: string,
  conversaId: string,
  desfazer: boolean,
): Promise<Resposta<object>> {
  const { data, error } = await createClient().rpc('visita_dia_nao_pode', {
    p_id: diaId,
    p_conversa: conversaId,
    p_desfazer: desfazer,
  });
  const r = conferir(data, error);
  return r.ok === true ? { ok: true } : { ok: false, motivo: texto(r.motivo) };
}

// ------------------------------------------------------------------ no aviso do pedido

/** Um horário livre de um dia aberto, como o aviso do pedido de visita oferece. */
export interface HorarioAberto {
  readonly dia: string;
  readonly data: string;
  readonly responsavel: string | null;
  readonly horas: readonly string[];
}

export function lerHorariosAbertos(valor: unknown): HorarioAberto[] {
  return lista(valor).flatMap((x) => {
    const v = objeto(x);
    const dia = texto(v.dia);
    const horas = lista(v.horas).filter((h): h is string => typeof h === 'string');
    return dia !== null && horas.length > 0
      ? [{ dia, data: texto(v.data) ?? dia, responsavel: texto(v.responsavel), horas }]
      : [];
  });
}

export async function buscarHorariosAbertos(anuncioId: string | null): Promise<HorarioAberto[]> {
  const { data, error } = await createClient().rpc(
    'visita_horarios_abertos',
    anuncioId === null ? {} : { p_anuncio: anuncioId },
  );
  if (error) throw new Error('O CRM não respondeu. Tente de novo em instantes.');
  return lerHorariosAbertos(data);
}

/** O horário escolhido está num dia aberto? Aí a visita é de quem atende o dia. */
export function diaDoHorario(
  abertos: readonly HorarioAberto[],
  dia: string,
  hora: string,
): HorarioAberto | null {
  return abertos.find((a) => a.dia === dia && a.horas.includes(hora)) ?? null;
}
