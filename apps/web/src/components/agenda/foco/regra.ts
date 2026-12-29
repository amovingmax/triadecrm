import { EMPRESA } from '@/lib/empresa';

import { FALTA_O_IMOVEL } from '../imovel-da-visita';
import { ROTULO_DA_RESPOSTA } from '../lembrete-de-visita';
import {
  chaveDoCompromisso,
  compararCompromissos,
  diaDoInstante,
  horaEmNatal,
  inicioDaSemana,
  MINUTOS_SEM_FIM,
  somarDias,
  temHoraCombinada,
  type Compromisso,
  type Dia,
} from '../tipos';

/**
 * AS REGRAS DO "DIA EM FOCO" (29/12/2026, só na Imova), a parte pura.
 *
 * O cartão antigo mostrava até seis selos coloridos por compromisso, e o usuário achou a
 * Agenda poluída. Aqui cada compromisso diz UMA coisa: a que pede alguém, se houver, ou a
 * mais útil. Só o que pede alguém leva o laranja. O resto continua na ficha.
 */
export const DIA_EM_FOCO: boolean = EMPRESA.modulos.agendaDiaEmFoco;

export type Situacao = {
  texto: string;
  /** Falta alguém da equipe fazer alguma coisa: laranja, e entra em "precisam de você". */
  pede: boolean;
};

/** Quando o compromisso termina; sem fim guardado, pela duração padrão. */
function fimDe(c: Compromisso): number {
  return c.fim ? Date.parse(c.fim) : Date.parse(c.quando) + MINUTOS_SEM_FIM[c.tipo] * 60_000;
}

/** Já passou? O que não tem hora combinada só passa quando o dia vira. */
export function jaPassou(c: Compromisso, agora: number): boolean {
  if (temHoraCombinada(c)) return fimDe(c) <= agora;
  return diaDoInstante(c.quando) < diaDoInstante(new Date(agora).toISOString());
}

/** Tudo o que falta alguém fazer neste compromisso, o mais urgente primeiro. */
export function pendenciasDe(c: Compromisso, agora: number): string[] {
  if (c.concluido) return c.faltaDizerComoFoi ? ['Falta dizer como foi'] : [];
  if (c.natureza === 'a_marcar') {
    return diaDoInstante(c.quando) <= diaDoInstante(new Date(agora).toISOString())
      ? ['Falta combinar a data']
      : [];
  }
  // Depois da hora, o que importa é o resultado: o conflito e o imóvel já não mudam nada.
  if (jaPassou(c, agora)) return ['Falta dizer como foi'];
  return [
    c.emConflito ? 'Horário em conflito' : null,
    c.respostaDoLembrete === 'remarcar' ? ROTULO_DA_RESPOSTA.remarcar : null,
    c.faltaImovel ? FALTA_O_IMOVEL : null,
    c.estado === 'a_confirmar' ? 'Falta confirmar o horário' : null,
  ].filter((p): p is string => p !== null);
}

/** A frase única do compromisso na lista e no topo da ficha. */
export function situacaoDe(c: Compromisso, agora: number): Situacao {
  const [primeira] = pendenciasDe(c, agora);
  if (primeira) return { texto: primeira, pede: true };
  if (c.concluido) {
    const daReuniao =
      c.estado === 'realizada'
        ? 'Realizada'
        : c.estado === 'nao_compareceu'
          ? 'Não compareceu'
          : null;
    return { texto: c.resultado?.rotulo ?? daReuniao ?? 'Já registrado', pede: false };
  }
  if (c.natureza === 'a_marcar') return { texto: 'A combinar', pede: false };
  if (c.respostaDoLembrete === 'confirmou') {
    return { texto: ROTULO_DA_RESPOSTA.confirmou, pede: false };
  }
  if (c.novo) return { texto: 'Acabou de chegar', pede: false };
  if (c.reagendada) return { texto: 'Mudou de data', pede: false };
  return { texto: 'Marcada', pede: false };
}

/** O dia na ordem do relógio, com o que não tem hora combinada no fim. */
export function ordenarODia(itens: readonly Compromisso[]): Compromisso[] {
  return [...itens].sort(
    (a, b) =>
      Number(!temHoraCombinada(a)) - Number(!temHoraCombinada(b)) || compararCompromissos(a, b),
  );
}

/** O próximo do dia que ainda vai acontecer: o cartão com foto do celular. */
export function proximoDoDia(itens: readonly Compromisso[], agora: number): Compromisso | null {
  return (
    ordenarODia(itens).find(
      (c) => !c.concluido && c.natureza !== 'a_marcar' && !jaPassou(c, agora),
    ) ?? null
  );
}

/** O que o computador mostra à direita antes de alguém escolher: o próximo, ou o que falta. */
export function abertoAoChegar(itens: readonly Compromisso[], agora: number): Compromisso | null {
  const ordem = ordenarODia(itens);
  return (
    proximoDoDia(ordem, agora) ??
    ordem.find((c) => pendenciasDe(c, agora).length > 0) ??
    ordem[0] ??
    null
  );
}

/** O compromisso apontado por um aviso (reunião ou tarefa), pela escolha da pessoa, ou pelo cliente. */
export function acharNoDia(itens: readonly Compromisso[], alvo: string | null): Compromisso | null {
  if (alvo === null) return null;
  return (
    itens.find((c) => c.taskId === alvo || c.reuniaoId === alvo) ??
    itens.find((c) => c.organizationId === alvo && !c.concluido) ??
    null
  );
}

/** Os que precisam de alguém, o mais antigo primeiro. Quem só olha não tem o que resolver. */
export function filaDe(itens: readonly Compromisso[], agora: number): Compromisso[] {
  const vistos = new Set<string>();
  return [...itens].sort(compararCompromissos).filter((c) => {
    const chave = chaveDoCompromisso(c);
    if (vistos.has(chave) || pendenciasDe(c, agora).length === 0) return false;
    vistos.add(chave);
    return true;
  });
}

/** "14:30", ou "Sem hora" no que é só prazo do dia. */
export function horaNaLista(c: Compromisso): string {
  return temHoraCombinada(c) ? horaEmNatal(c.quando) : 'Sem hora';
}

/** O que a linha diz de onde ou do que se trata: o imóvel, a sala, ou o tipo. */
export function assuntoDe(c: Compromisso): string {
  if (c.imovel) return c.imovel.titulo?.trim() || c.imovel.endereco;
  if (c.tipo === 'visita') return 'Visita';
  if (c.natureza === 'a_marcar') return 'Reunião a combinar';
  return c.link ? 'Reunião on-line' : 'Reunião';
}

export function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] ?? nome;
}

/**
 * "3 precisam de você, 1 pediu visita"; nulo com tudo em dia. Quem espera o cliente
 * responder só é contado quando não há mais nada: ali a vez não é da equipe.
 */
export function fraseDaFila(pendentes: number, pedidos: number, esperando = 0): string | null {
  const partes = [
    pendentes > 0 ? `${pendentes} ${pendentes === 1 ? 'precisa' : 'precisam'} de você` : null,
    pedidos > 0 ? `${pedidos} ${pedidos === 1 ? 'pediu visita' : 'pediram visita'}` : null,
  ].filter((p): p is string => p !== null);
  if (partes.length > 0) return partes.join(', ');
  if (esperando === 0) return null;
  return esperando === 1 ? '1 visita espera o cliente' : `${esperando} visitas esperam o cliente`;
}

/** "Hoje", "Ontem", "Há 5 dias"; nulo sem contato registrado. */
export function ultimoContato(dias: number | null): string | null {
  if (dias === null) return null;
  if (dias === 0) return 'Hoje';
  return dias === 1 ? 'Ontem' : `Há ${dias} dias`;
}

const SEMANA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long' });
const DIA_E_MES = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
});
const meioDia = (dia: Dia) => new Date(`${dia}T12:00:00Z`);

/** "Terça", "Sábado": o título do dia. */
export function nomeDoDia(dia: Dia): string {
  const nome = SEMANA.format(meioDia(dia)).replace('-feira', '');
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

/** "29 de dezembro", "1º de janeiro". */
export function dataDoDia(dia: Dia): string {
  return DIA_E_MES.format(meioDia(dia)).replace(/^1 /, '1º ');
}

/** "Esta semana", "Próxima semana", "Semana passada"; mais longe que isso, só "Semana". */
export function tituloDaSemana(inicio: Dia, hoje: Dia): string {
  const esta = inicioDaSemana(hoje);
  if (inicio === esta) return 'Esta semana';
  if (inicio === somarDias(esta, 7)) return 'Próxima semana';
  if (inicio === somarDias(esta, -7)) return 'Semana passada';
  return 'Semana';
}

/** "28 de dezembro a 3 de janeiro"; no mesmo mês, "11 a 17 de janeiro". */
export function faixaDaSemana(inicio: Dia): string {
  const fim = somarDias(inicio, 6);
  const de = dataDoDia(inicio);
  return `${inicio.slice(0, 7) === fim.slice(0, 7) ? de.replace(/ de .*/, '') : de} a ${dataDoDia(fim)}`;
}
