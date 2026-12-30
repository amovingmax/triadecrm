import type { Temperature } from '@komune/schema';

import {
  comQuemPadrao,
  desfechosOferecidos,
  diaEmFortaleza,
  ehAutorizacao,
  ehInteresse,
  instanteEmFortaleza,
  SLUGS_REUNIAO_AGENDADA,
  type DesfechoCatalogo,
} from '@/components/registro/tipos';
import { EMPRESA } from '@/lib/empresa';
import { maiuscula, VOCABULARIO } from '@/lib/vocabulario';

import type { ImovelDaVisita } from './imovel-da-visita';
import type { RespostaDoLembrete } from './lembrete-de-visita';

/**
 * Contrato da Agenda (PRD §7.5, RF-AGE-01 a RF-AGE-08 e RF-ROT-03/05).
 *
 * ===========================================================================
 * O QUE A AGENDA É, DESDE 25/09/2026 (ADR-15)
 * ===========================================================================
 * Existe tabela de reuniões no banco: `public.reunioes`, com começo, FIM, formato,
 * lugar, estado e dono, e uma trava de sobreposição no índice. (A frase que estava
 * aqui — "não existe tabela de eventos no banco, e não deve existir" — passou a ser
 * falsa no dia em que o calendário saiu do Google e virou nosso.)
 *
 * A espinha, porém, continua sendo `public.tasks`: toda reunião nasce com uma
 * `tasks` `meeting` de eco, na mesma transação, porque quatro lugares do sistema já
 * contam `kind in ('meeting','visit')` — o pulso do dia, o dreno duas vezes e a tela
 * das cadências — e passariam a mentir por omissão. Reunião e eco nascem e morrem
 * juntos: quem cria escreve os dois, quem cancela cancela os dois.
 *
 * Então a Agenda LÊ as tarefas e as ENRIQUECE com a reunião, por `task_id` — que é
 * exatamente o papel que o espelho do Google tinha antes. O resto continua igual: o
 * desfecho volta pela `public.registrar_contato`, e nenhuma escrita daqui inventa
 * etapa, temperatura ou porta.
 *
 * Fora do eco sobra um caso, e ele está escrito no CHANGELOG: o desfecho
 * `lig_reuniao_marcada`, na tela de ligação, ainda cria `tasks` `meeting` sem linha
 * em `reunioes`. A grade já não oferece horário por cima dela, mas ela não ganha
 * cartão de reunião, nem trava, nem e-mail.
 *
 * ===========================================================================
 * A DISTINÇÃO QUE ESTA TELA NÃO PODE APAGAR
 * ===========================================================================
 * `meeting` não quer dizer "reunião marcada". Metade das tarefas desse tipo na base
 * real é "Marcar apresentação", criada por "Interessado" numa ligação ou visita: é
 * tarefa A FAZER, e a hora que ela carrega (09:00) é o prazo calculado pela régua do
 * RF-MET-06, não uma hora combinada com ninguém. O próprio `components/registro`
 * escreve isso em `SLUGS_REUNIAO_AGENDADA`: só `lig_reuniao_marcada` e
 * `reu_reagendada` marcam reunião de verdade.
 *
 * Pintar as nove "Marcar apresentação" de terça como nove reuniões às 09:00 seria a
 * tela mentindo com dado verdadeiro. Então a agenda separa:
 *
 *   `marcado`   reunião cujo negócio está numa etapa que EXIGE `meeting_at`
 *               (`stages.required_fields`: `reuniao_marcada` no funil fornecedor,
 *               `demonstracao_marcada` no produtor). Aí a hora é hora combinada.
 *   `visita`    tarefa `visit`: porta a bater no dia, com bairro e link do mapa.
 *   `a_marcar`  o resto das `meeting`: apresentação a combinar, sem hora.
 *
 * A regra sai de `stages.required_fields`, lido do banco, e não de uma lista de slugs
 * em código: o gestor edita etapas (RF-ADM-02).
 */

/** Um compromisso da agenda, do jeito que o cartão precisa dele. */
export type Compromisso = {
  /** `public.tasks.id`: a agenda é a lista de tarefas de campo, não uma tabela nova. */
  taskId: string;
  /** Como a tela o trata. Ver o cabeçalho deste arquivo. */
  natureza: NaturezaDoCompromisso;
  /** `tasks.kind`, traduzido para a superfície de registro correspondente. */
  tipo: 'reuniao' | 'visita';
  titulo: string;
  /** `tasks.due_at` em ISO. Nunca nulo: a agenda só lista tarefa com data. */
  quando: string;
  /** `tasks.status = 'done'`: já registrado, fica no rodapé do dia. */
  concluido: boolean;
  /**
   * `public.reunioes.id`, quando esta tarefa é o eco de uma reunião de verdade.
   * Nulo quer dizer "tarefa `meeting` antiga, sem objeto" — e é o que decide se o
   * cartão oferece as ações de reunião.
   */
  reuniaoId: string | null;
  /** `reunioes.fim` em ISO. Nulo na `meeting` antiga: fim não se inventa. */
  fim: string | null;
  /** A sala congelada na reunião, quando o formato é on-line. */
  link: string | null;
  /** O endereço combinado, quando o formato é presencial. */
  local: string | null;
  /** `reunioes.estado`. `a_confirmar` é a rampa: o fornecedor ainda não sabe. */
  estado: string | null;
  /** `reunioes.marcada_por = 'robo'`: o selo que a amostragem das primeiras semanas lê. */
  marcadaPeloRobo: boolean;
  /** `tasks.origin = 'calendly'`: o cliente marcou sozinho, pelo link do Calendly. */
  peloCalendly: boolean;
  /** Do Calendly e batendo com outro compromisso aberto (`conflitosDoCalendly`). */
  emConflito: boolean;
  /**
   * A visita tem hora combinada: veio do Calendly, ou foi marcada no CRM com hora
   * (`tasks.origin = 'manual'`) na empresa que mostra essa hora
   * (`EMPRESA.modulos.horaNaVisita`). As outras visitas são porta a bater no dia.
   */
  horaCombinada: boolean;
  /** Há aviso ainda não visto deste compromisso em `agenda_avisos`: o selo "Novo". */
  novo: boolean;
  /**
   * O que o cliente tocou no lembrete da véspera para ESTE horário (só na Imova,
   * `visita_lembretes`): "Cliente confirmou" ou "Pediu para remarcar". Nulo sem
   * lembrete, sem resposta, ou quando a visita foi remarcada depois do toque.
   */
  respostaDoLembrete: RespostaDoLembrete | null;
  /** `reunioes.aviso_enviado_em`. Nulo depois de 10 minutos quer dizer que o e-mail não saiu. */
  avisoEnviadoEm: string | null;
  /** `reunioes.criada_em`: é dela que se conta a folga antes de acusar o e-mail. */
  reuniaoCriadaEm: string | null;
  organizationId: string;
  organizacao: string;
  bairro: string | null;
  cidade: string | null;
  /** `organizations.address`. Hoje é nulo em toda a base: ver `consultaDoMapa`. */
  endereco: string | null;
  categoria: string | null;
  temperatura: Temperature;
  precisaAtencao: boolean;
  dealId: string | null;
  pipelineId: number | null;
  etapa: string | null;
  etapaId: number | null;
  diasSemContato: number | null;
  /** `organizations.do_not_contact`: a folha de desfecho corta o que criaria tarefa. */
  naoContatar: boolean;
  /**
   * O que aconteceu, quando o compromisso já foi registrado. Sai do registro que a
   * mesma pessoa fez para o mesmo parceiro no dia do compromisso (`escolherResultado`):
   * nem a `tasks` nem a `activities` guardam a que compromisso o registro pertence.
   * Nulo no que está aberto e no que foi fechado sem registro com desfecho.
   */
  resultado: ResultadoDoCompromisso | null;
  /**
   * Esta é a nova data de outra: a reunião com `reunioes.remarcada_de`, ou o que o
   * cliente remarcou pelo Calendly (`calendly_agendamentos.remarcado_de`, que é o
   * único rastro da visita remarcada, porque a visita é tarefa e não reunião).
   */
  reagendada: boolean;
  /**
   * `tasks.assignee_id`: de quem é a agenda em que o compromisso está. É a grade
   * DESSA pessoa que a folha de remarcar mostra — na visão da equipe, quem remarca
   * não é o dono.
   */
  responsavelId: string;
  /**
   * O nome de quem tem o compromisso, quando NÃO é a pessoa da agenda aberta: a
   * agenda do admin traz as reuniões e visitas de toda a equipe (09/12/2026), e o
   * cartão diz "Agenda de Janio Ramalho". Nulo (ou ausente) no que é da pessoa.
   */
  daAgendaDe?: string | null;
  /**
   * O imóvel da visita (`public.visita_imoveis`, só na Imova, módulo
   * `agendaComImovel`): o código e o título do anúncio, ou o endereço do imóvel sem
   * anúncio. Ausente fora da Imova e na reunião.
   */
  imovel?: ImovelDaVisita | null;
  /**
   * A visita da Imova que não tem linha em `visita_imoveis`: o selo "Falta o imóvel"
   * e a ação "Definir imóvel". Falso quando a leitura falhou: sem saber, a tela não
   * acusa.
   */
  faltaImovel?: boolean;
  /**
   * A visita da Imova que passou e fechou junto com a conversa, sem ninguém dizer como
   * foi (22/12/2026): o cartão está concluído e a pergunta continua valendo.
   */
  faltaDizerComoFoi?: boolean;
};

/**
 * Como a tela pinta o resultado de um compromisso. O TOM sai do catálogo, e não de
 * uma lista de slugs, pelo mesmo motivo de `recortesDoCompromisso`: o gestor edita
 * o catálogo (RF-ADM-02).
 *
 *   sucesso     o parceiro autorizou (`SLUG_AUTORIZACAO`), começou o cadastro
 *               (etapa de destino `cadastro_em_andamento`) ou saiu interessado
 *               (`SLUGS_INTERESSE`) — as duas exceções por slug; ver lá o porquê
 *   ausente     não havia ninguém do outro lado (no-show, "não estava")
 *   perda       o desfecho leva o negócio a Perdido
 *   adiado      "agora não": o desfecho leva o negócio a Nutrição
 *   reagendado  um dos `SLUGS_REUNIAO_AGENDADA` ("Reagendada")
 *   neutro      o resto: aconteceu, e o funil seguiu (com objeção, falei com funcionário…)
 *
 * O "Feito hoje" do Meu dia (`meu-dia/feito.ts`) lê os mesmos desfechos e tem de
 * concordar com estes tons; um teste de lá confere isso desfecho a desfecho.
 */
export type TomDoResultado = 'sucesso' | 'ausente' | 'perda' | 'adiado' | 'reagendado' | 'neutro';

export type ResultadoDoCompromisso = {
  tom: TomDoResultado;
  /** A frase grande do cartão: "Parceiro autorizou", "Parceiro não compareceu"… */
  rotulo: string;
  /** O nome do desfecho no catálogo, para a linha de baixo. */
  desfecho: string;
  /** O parceiro autorizou (desfecho `reu_autorizou`): o cartão ganha o troféu. */
  trofeu: boolean;
};

const ETAPAS_DE_SUCESSO = ['cadastro_em_andamento'];

export function resultadoDoDesfecho(
  desfecho: DesfechoCatalogo,
  tipo: Compromisso['tipo'],
): ResultadoDoCompromisso {
  const base = { desfecho: desfecho.name, trofeu: false };
  if ((SLUGS_REUNIAO_AGENDADA as readonly string[]).includes(desfecho.slug)) {
    return { ...base, tom: 'reagendado', rotulo: 'Reagendada' };
  }
  // "Parceiro"; na Imova, "Cliente" (`EMPRESA.vocabulario`).
  const quem = maiuscula(VOCABULARIO.parceiro);
  if (comQuemPadrao(desfecho) === 'ninguem') {
    return {
      ...base,
      tom: 'ausente',
      rotulo: tipo === 'visita' ? `${quem} não estava` : `${quem} não compareceu`,
    };
  }
  if (desfecho.target_stage_slug === 'perdido') {
    return {
      ...base,
      tom: 'perda',
      rotulo: tipo === 'visita' ? desfecho.name : `${quem} recusou`,
    };
  }
  if (desfecho.target_stage_slug === 'nutricao') {
    return { ...base, tom: 'adiado', rotulo: desfecho.name };
  }
  if (ehAutorizacao(desfecho)) {
    return { ...base, tom: 'sucesso', rotulo: `${quem} autorizou`, trofeu: true };
  }
  if (
    (desfecho.target_stage_slug && ETAPAS_DE_SUCESSO.includes(desfecho.target_stage_slug)) ||
    ehInteresse(desfecho)
  ) {
    return { ...base, tom: 'sucesso', rotulo: desfecho.name };
  }
  return { ...base, tom: 'neutro', rotulo: desfecho.name };
}

/** Um registro com desfecho, do jeito que `escolherResultado` precisa dele. */
export type RegistroComDesfecho = {
  /** `activities.created_at`: o relógio do banco na hora em que o registro entrou. */
  registradoEm: string;
  desfechoId: number;
};

/** Até quanto tempo antes de fechar a tarefa um registro ainda conta como o desfecho dela. */
const JANELA_DO_FECHAMENTO_MS = 24 * 60 * 60 * 1000;

/**
 * Qual registro é o resultado de um compromisso já fechado — sem banco novo: a
 * `activities` não guarda a que tarefa pertence (opção A do plano de 28/09).
 *
 * Entre os registros da MESMA pessoa para o MESMO parceiro:
 *
 *   1. Com `tasks.completed_at`: o último registro que entrou ATÉ o fechamento. O
 *      desfecho pela Agenda grava o registro e, logo em seguida, fecha a tarefa
 *      (`concluirCompromisso`), e os dois carimbos são do relógio do banco. Isso
 *      acerta mesmo quando o resultado é registrado antes do dia marcado, e ignora
 *      a ligação que veio depois.
 *   2. Sem ele: o mais recente feito no dia do compromisso (em Natal) e, na falta,
 *      o primeiro depois desse dia.
 *
 * Erra num caso só, e raro: dois compromissos com o mesmo parceiro fechados no mesmo
 * minuto. Se isso aparecer na prática, a saída é a opção B do plano (uma coluna que
 * liga o registro à reunião).
 */
export function escolherResultado(
  compromisso: { quando: string; fechadoEm: string | null },
  registros: readonly RegistroComDesfecho[],
): RegistroComDesfecho | null {
  // Comparação pelo instante, nunca pelo texto: o banco devolve `+00:00` e
  // `instanteEmFortaleza` escreve `-03:00`.
  const ms = (iso: string) => Date.parse(iso);
  const maisRecente = (lista: readonly RegistroComDesfecho[]) =>
    lista.length === 0
      ? null
      : lista.reduce((a, b) => (ms(b.registradoEm) > ms(a.registradoEm) ? b : a));

  if (compromisso.fechadoEm) {
    const fechou = ms(compromisso.fechadoEm);
    return maisRecente(
      registros.filter((r) => {
        const quando = ms(r.registradoEm);
        // Um minuto de folga: dois relógios do mesmo banco, em duas chamadas.
        return quando <= fechou + 60_000 && quando >= fechou - JANELA_DO_FECHAMENTO_MS;
      }),
    );
  }

  const dia = diaDoInstante(compromisso.quando);
  const noDia = maisRecente(registros.filter((r) => diaDoInstante(r.registradoEm) === dia));
  if (noDia) return noDia;
  const inicioDoDia = ms(instanteEmFortaleza(dia, 0));
  const depois = registros.filter((r) => ms(r.registradoEm) >= inicioDoDia);
  if (depois.length === 0) return null;
  return depois.reduce((a, b) => (ms(b.registradoEm) < ms(a.registradoEm) ? b : a));
}

export type NaturezaDoCompromisso = 'marcado' | 'visita' | 'a_marcar';

/** O dia em foco, sempre `YYYY-MM-DD` no fuso de Natal. */
export type Dia = string;

/**
 * As três visões da agenda. `rota` é a da tarde na rua (RF-ROT-03/05): mesma
 * semana, mesmo dia, outra pergunta — não "o que tenho hoje", e sim "em que
 * ordem eu ando".
 */
export type Visao = 'dia' | 'semana' | 'rota' | 'visitas';

// ---------------------------------------------------------------------------
// Calendário: aritmética de dias civis, sem depender do fuso do aparelho
// ---------------------------------------------------------------------------

/** `YYYY-MM-DD` → meia-noite UTC do mesmo dia civil (aritmética de calendário pura). */
function meiaNoiteUtc(dia: Dia): number {
  const [ano = 1970, mes = 1, d = 1] = dia.split('-').map(Number);
  return Date.UTC(ano, mes - 1, d);
}

export function somarDias(dia: Dia, dias: number): Dia {
  return new Date(meiaNoiteUtc(dia) + dias * 86_400_000).toISOString().slice(0, 10);
}

/** 1 = segunda … 7 = domingo (ISO 8601, como o `isodow` do Postgres). */
export function diaDaSemana(dia: Dia): number {
  const domingoZero = new Date(meiaNoiteUtc(dia)).getUTCDay();
  return domingoZero === 0 ? 7 : domingoZero;
}

/** A segunda-feira da semana que contém `dia`. */
export function inicioDaSemana(dia: Dia): Dia {
  return somarDias(dia, 1 - diaDaSemana(dia));
}

/** Os sete dias da semana que começa em `inicio`, de segunda a domingo. */
export function diasDaSemana(inicio: Dia): Dia[] {
  return Array.from({ length: 7 }, (_, i) => somarDias(inicio, i));
}

export function ehFimDeSemana(dia: Dia): boolean {
  return diaDaSemana(dia) > 5;
}

/** Hoje, em `America/Fortaleza`. Reusa a régua de `components/registro`. */
export function hojeEmNatal(agora: Date = new Date()): Dia {
  return diaEmFortaleza(agora);
}

/**
 * A janela de busca de um intervalo de dias, em instantes ISO com o deslocamento de
 * Fortaleza: `[00:00 do primeiro dia, 00:00 do dia seguinte ao último)`.
 */
export function janelaDeDias(primeiro: Dia, ultimo: Dia): { de: string; ate: string } {
  return {
    de: instanteEmFortaleza(primeiro, 0),
    ate: instanteEmFortaleza(somarDias(ultimo, 1), 0),
  };
}

const FUSO = 'America/Fortaleza';

const SEMANA_CURTA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'short' });
const DIA_POR_EXTENSO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  weekday: 'long',
  day: '2-digit',
  month: 'long',
});
const DIA_E_MES = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'UTC',
  day: '2-digit',
  month: '2-digit',
});

/** "seg", "ter"… sem o ponto que o pt-BR acrescenta. */
export function rotuloSemanaCurto(dia: Dia): string {
  return SEMANA_CURTA.format(new Date(meiaNoiteUtc(dia))).replace('.', '');
}

/** O número do dia, para a tira da semana. Vai em IBM Plex Mono. */
export function numeroDoDia(dia: Dia): string {
  return dia.slice(8, 10);
}

/** "quinta-feira, 10 de setembro". */
export function rotuloDiaPorExtenso(dia: Dia): string {
  return DIA_POR_EXTENSO.format(new Date(meiaNoiteUtc(dia)));
}

/** "10/09". */
export function rotuloDiaCurto(dia: Dia): string {
  return DIA_E_MES.format(new Date(meiaNoiteUtc(dia)));
}

/** "07/09 a 13/09" — o título da tira de navegação. */
export function rotuloDaSemana(inicio: Dia): string {
  return `${rotuloDiaCurto(inicio)} a ${rotuloDiaCurto(somarDias(inicio, 6))}`;
}

const HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  hour: '2-digit',
  minute: '2-digit',
});

/** "10:30", sempre no relógio de Natal, seja qual for o fuso do aparelho. */
export function horaEmNatal(iso: string): string {
  const quando = new Date(iso);
  return Number.isNaN(quando.getTime()) ? '--:--' : HORA.format(quando);
}

/** O dia civil (em Natal) de um instante ISO. */
export function diaDoInstante(iso: string): Dia {
  return diaEmFortaleza(new Date(iso));
}

// ---------------------------------------------------------------------------
// Recortes da lista
// ---------------------------------------------------------------------------

/**
 * Ordem estável da lista: relógio, depois nome, depois id.
 *
 * O desempate por nome não é enfeite: cinco visitas do mesmo dia nascem todas às
 * 09:00 (a régua do catálogo põe a tarefa no começo do expediente), e sem critério de
 * desempate a ordem passa a ser a que o Postgres devolveu naquela consulta — a mesma
 * tela desenhava os bairros em ordens diferentes a cada carregamento.
 */
export function compararCompromissos(a: Compromisso, b: Compromisso): number {
  return (
    a.quando.localeCompare(b.quando) ||
    a.organizacao.localeCompare(b.organizacao, 'pt-BR') ||
    chaveDoCompromisso(a).localeCompare(chaveDoCompromisso(b))
  );
}

// ---------------------------------------------------------------------------
// Reunião e eco: qual dos dois manda
// ---------------------------------------------------------------------------

/**
 * A chave de lista. Prefere a reunião ao eco, porque a reunião é a verdade e o
 * eco é o que o resto do sistema sabe ler.
 */
export function chaveDoCompromisso(c: Compromisso): string {
  return c.reuniaoId ?? c.taskId;
}

/**
 * "Marcado" passa a querer dizer "tem linha em `reunioes`".
 *
 * A régua antiga — etapa cujo `stages.required_fields` exige `meeting_at` —
 * CONTINUA, e não por nostalgia: ela é o que ainda classifica corretamente a
 * `meeting` antiga, a que o `lig_reuniao_marcada` cria sem objeto. Enquanto essa
 * segunda porta existir, apagar a régua faria reunião de verdade cair em
 * "a marcar".
 */
export function naturezaDoCompromisso(
  c: Pick<Compromisso, 'reuniaoId' | 'tipo' | 'etapaId'> & { peloCalendly?: boolean },
  etapasQueMarcamHora: ReadonlySet<number>,
): NaturezaDoCompromisso {
  if (c.tipo === 'visita') return 'visita';
  if (c.reuniaoId) return 'marcado';
  // O cliente escolheu a hora no Calendly. A reunião em conflito não tem linha em
  // `reunioes` (a trava de sobreposição a recusa), e nem por isso é "a combinar".
  if (c.peloCalendly) return 'marcado';
  return c.etapaId !== null && etapasQueMarcamHora.has(c.etapaId) ? 'marcado' : 'a_marcar';
}

/** A etapa que pede `meeting_at` em `stages.required_fields`: a que marca hora (ver o cabeçalho). */
export function etapaPedeHora(camposObrigatorios: unknown): boolean {
  return (
    Array.isArray(camposObrigatorios) &&
    camposObrigatorios.some(
      (campo) =>
        typeof campo === 'object' &&
        campo !== null &&
        (campo as { field?: unknown }).field === 'meeting_at',
    )
  );
}

/**
 * A visita tem hora combinada pela origem da tarefa: a do Calendly sempre; a
 * marcada no CRM (`tasks.origin = 'manual'`), onde a empresa mostra essa hora
 * (`EMPRESA.modulos.horaNaVisita`). As outras são porta a bater no dia.
 */
export function visitaComHoraCombinada(origem: string, horaNaVisita: boolean): boolean {
  return origem === 'calendly' || (horaNaVisita && origem === 'manual');
}

/**
 * A hora do compromisso é hora combinada com alguém, e é para ser vista: a reunião
 * marcada e a visita de hora combinada. A apresentação "a marcar" e a visita sem
 * hora carregam o prazo da régua (09:00), que não é hora de nada. É a régua do
 * cartão da Agenda (`temHora` em `cartao-compromisso.tsx`) e da "Agenda de hoje"
 * do Meu dia.
 */
export function temHoraCombinada(
  c: Pick<Compromisso, 'natureza' | 'tipo' | 'horaCombinada'>,
): boolean {
  return c.natureza === 'marcado' || (c.tipo === 'visita' && c.horaCombinada);
}

/**
 * O compromisso segura horário na agenda (a régua de `app.agenda_ocupada`): a
 * reunião marcada e toda visita aberta. A apresentação "a marcar" não segura.
 * É o que o espelho copia no Google para o Calendly esconder o horário.
 */
export function seguraHorario(c: Pick<Compromisso, 'natureza'>): boolean {
  return c.natureza !== 'a_marcar';
}

/** Quem "marcou", no aviso, o que veio pelo link: o cliente, pelo Calendly. */
export const PELO_CALENDLY = 'Calendly';

/**
 * O título do aviso de compromissos novos (`avisos-recebidos.tsx`): "Fulano marcou…",
 * "Novo agendamento pelo Calendly", ou a conta quando vêm de mais de um lugar.
 */
export function tituloDosAvisos(avisos: readonly { quemMarcou: string }[]): string {
  const quem = [...new Set(avisos.map((a) => a.quemMarcou))];
  const n = avisos.length;
  if (quem.length === 1 && quem[0] === PELO_CALENDLY) {
    return n === 1 ? 'Novo agendamento pelo Calendly' : `${n} agendamentos novos pelo Calendly`;
  }
  if (quem.length === 1) {
    return `${quem[0]} marcou ${n === 1 ? 'um compromisso' : `${n} compromissos`} na sua agenda`;
  }
  return quem.includes(PELO_CALENDLY)
    ? `${n} compromissos novos na sua agenda, da equipe e do Calendly`
    : `${n} compromissos novos na sua agenda, marcados pela equipe`;
}

/**
 * Quanto dura o que não tem fim guardado: a `tasks` só tem o começo. São os padrões
 * de `agenda.reunioes` (`duracao_min`, `duracao_visita_min`), os mesmos que o banco
 * usa em `app.calendly_conflitos`.
 */
export const MINUTOS_SEM_FIM = { reuniao: 40, visita: 45 } as const;

/**
 * Os compromissos do Calendly que batem com outro compromisso aberto da mesma lista.
 *
 * Desde 10/11/2026 duas pessoas não ficam no mesmo horário: o banco recusa o
 * agendamento do Calendly que chega em horário ocupado (`calendly_receber`), e o
 * espelho no Google esconde do Calendly o que o CRM já marcou. O selo fica como
 * rede de segurança para o que entra por outra porta depois (ex.: uma tarefa de
 * reunião criada sem conferir horário). A conta é refeita a cada leitura, e não
 * guardada: quando a pessoa resolve, o selo some sozinho. Os dois lados do choque
 * levam o selo quando os dois vieram do Calendly; o compromisso que a equipe marcou
 * não leva, porque não foi ele que chegou por cima.
 */
export function conflitosDoCalendly(
  itens: readonly (Pick<
    Compromisso,
    'taskId' | 'tipo' | 'quando' | 'fim' | 'concluido' | 'natureza' | 'peloCalendly'
  > & { responsavelId?: string })[],
): Set<string> {
  const abertos = itens
    .filter((c) => !c.concluido && c.natureza !== 'a_marcar')
    .map((c) => {
      const comeco = Date.parse(c.quando);
      const fim = c.fim ? Date.parse(c.fim) : comeco + MINUTOS_SEM_FIM[c.tipo] * 60_000;
      return { c, comeco, fim };
    })
    .filter((x) => Number.isFinite(x.comeco) && Number.isFinite(x.fim));
  const emConflito = new Set<string>();
  for (const a of abertos) {
    if (!a.c.peloCalendly) continue;
    // `[)`, como a trava do banco: encostar não é sobrepor.
    // Só choca com a agenda da MESMA pessoa: na agenda do admin, que traz a equipe
    // junto, a visita do Janio às 10h não é conflito da reunião do Rafael às 10h.
    if (
      abertos.some(
        (b) =>
          b.c.taskId !== a.c.taskId &&
          b.c.responsavelId === a.c.responsavelId &&
          a.comeco < b.fim &&
          b.comeco < a.fim,
      )
    ) {
      emConflito.add(a.c.taskId);
    }
  }
  return emConflito;
}

/**
 * "10h20–11h00" quando a reunião tem fim, "10h20" quando não tem.
 *
 * É a primeira vez que o produto tem fim para mostrar — e a `meeting` antiga não
 * ganha um fim inventado só para a linha ficar bonita.
 */
export function faixaDeHoras(c: Pick<Compromisso, 'quando' | 'fim'>): string {
  const comeco = horaEmNatal(c.quando).replace(':', 'h');
  if (!c.fim) return comeco;
  return `${comeco}–${horaEmNatal(c.fim).replace(':', 'h')}`;
}

export type BlocosDoDia = {
  marcados: Compromisso[];
  visitas: Compromisso[];
  aMarcar: Compromisso[];
  concluidos: Compromisso[];
};

/**
 * Os quatro blocos do dia. Concluído sai dos três primeiros e desce para o rodapé:
 * depois do registro o negócio já mudou de etapa, e reclassificar pela etapa NOVA
 * faria o cartão que ela acabou de registrar pular de seção na frente dela.
 */
export function blocosDoDia(itens: readonly Compromisso[]): BlocosDoDia {
  const porHora = [...itens].sort(compararCompromissos);
  return {
    marcados: porHora.filter((c) => !c.concluido && c.natureza === 'marcado'),
    visitas: porHora.filter((c) => !c.concluido && c.natureza === 'visita'),
    aMarcar: porHora.filter((c) => !c.concluido && c.natureza === 'a_marcar'),
    concluidos: porHora.filter((c) => c.concluido),
  };
}

export type GrupoDeBairro = { bairro: string; itens: Compromisso[] };

export const BAIRRO_SEM_NOME = 'Bairro não informado';

/**
 * As visitas do dia agrupadas por bairro (RF-ROT-03).
 *
 * NÃO é roteirização: não há geocodificação na base (`lat`/`lng` são nulos em 100 de
 * 100 organizações, e o RF-ROT-01 é justamente o que ainda não rodou), então ordenar
 * por "vizinho mais próximo" seria inventar distância. A ordem dentro do grupo é a do
 * relógio; os grupos vêm na ordem do primeiro horário de cada bairro. O bairro sem
 * nome fica sempre por último, porque não ajuda a decidir o caminho.
 */
export function agruparPorBairro(visitas: readonly Compromisso[]): GrupoDeBairro[] {
  const grupos = new Map<string, Compromisso[]>();
  for (const visita of [...visitas].sort(compararCompromissos)) {
    const bairro = visita.bairro?.trim() || BAIRRO_SEM_NOME;
    const atual = grupos.get(bairro);
    if (atual) atual.push(visita);
    else grupos.set(bairro, [visita]);
  }
  const lista = [...grupos].map(([bairro, itens]) => ({ bairro, itens }));
  return lista.sort((a, b) => {
    if (a.bairro === BAIRRO_SEM_NOME) return 1;
    if (b.bairro === BAIRRO_SEM_NOME) return -1;
    return (
      (a.itens[0]?.quando ?? '').localeCompare(b.itens[0]?.quando ?? '') ||
      a.bairro.localeCompare(b.bairro, 'pt-BR')
    );
  });
}

/** Quantos compromissos abertos cada dia da semana tem, para a tira de navegação. */
export function contarPorDia(itens: readonly Compromisso[]): Map<Dia, number> {
  const contagem = new Map<Dia, number>();
  for (const item of itens) {
    if (item.concluido) continue;
    const dia = diaDoInstante(item.quando);
    contagem.set(dia, (contagem.get(dia) ?? 0) + 1);
  }
  return contagem;
}

/** O primeiro compromisso aberto a partir de agora, para o estado vazio ter saída. */
export function proximoCompromisso(
  itens: readonly Compromisso[],
  agoraIso: string,
): Compromisso | null {
  return (
    [...itens].filter((c) => !c.concluido && c.quando >= agoraIso).sort(compararCompromissos)[0] ??
    null
  );
}

// ---------------------------------------------------------------------------
// O mapa
// ---------------------------------------------------------------------------

/**
 * O que vai na busca do Google Maps.
 *
 * Com endereço cadastrado, o endereço. Sem endereço — que é o caso de 100 das 100
 * organizações da base hoje —, o NOME do parceiro mais bairro e cidade, que é
 * exatamente o que a Heloísa digitaria no celular. O cartão diz qual dos dois foi
 * usado, para ninguém sair achando que tem número e rua.
 */
/**
 * O que o banco grava quando não sabe onde é: "Local a combinar (o Calendly não
 * informou)", e as variações dele ("Local a combinar (o anúncio IM0003 não tem
 * endereço)"). O texto existe porque a reunião presencial precisa de um lugar escrito
 * (`reunioes_lugar_chk`), mas não é endereço: com ele, o cartão mostrava a frase na
 * linha de onde e o Maps buscava "Local a combinar…, Natal, RN" (11/11/2026).
 */
const SEM_LUGAR = /^local a combinar\b/i;

/** O lugar escrito, quando é um lugar de verdade; o "Local a combinar…" vale como nada. */
export function lugarDeVerdade(local: string | null | undefined): string | null {
  const texto = local?.trim();
  return texto && !SEM_LUGAR.test(texto) ? texto : null;
}

/**
 * O código do anúncio que o banco cita depois do endereço da visita ("Rua X, 10,
 * Ponta Negra, Natal (anúncio IM0003)"): aparece no cartão, e sai da busca do Maps,
 * que não conhece o código.
 */
const CODIGO_DO_ANUNCIO = /\s*\(anúncio [A-Za-z0-9_-]+\)\s*$/i;

/**
 * O endereço da visita: o do imóvel dela (`visita_imoveis`, na Imova), e depois o que
 * o cliente escreveu no Calendly (`local`, só na visita; ou o endereço do anúncio
 * cujo código ele escreveu), por cima do endereço da ficha, que costuma estar vazio.
 */
function enderecoDaVisita(c: Compromisso): string | null {
  const doImovel = c.tipo === 'visita' ? lugarDeVerdade(c.imovel?.endereco) : null;
  if (doImovel) return doImovel;
  const doCalendly = c.tipo === 'visita' ? lugarDeVerdade(c.local) : null;
  return doCalendly?.replace(CODIGO_DO_ANUNCIO, '') || c.endereco?.trim() || null;
}

export function consultaDoMapa(c: Compromisso): string {
  // O imóvel da visita (Imova) já traz o bairro e a cidade DELE: somar o bairro da
  // ficha, que é onde o cliente mora, mandaria o Maps para outro lugar.
  const doImovel = c.tipo === 'visita' ? lugarDeVerdade(c.imovel?.endereco) : null;
  if (doImovel) return doImovel;
  const local = [c.bairro, c.cidade ?? 'Natal', 'RN'].filter(Boolean).join(', ');
  const endereco = enderecoDaVisita(c);
  return endereco ? `${endereco}, ${local}` : `${c.organizacao}, ${local}`;
}

export function linkDoMapa(c: Compromisso): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consultaDoMapa(c))}`;
}

/** `true` quando o link do mapa é uma busca pelo nome, e não por endereço. */
export function mapaPorNome(c: Compromisso): boolean {
  return !enderecoDaVisita(c);
}

/**
 * O botão do Maps leva a algum lugar? Na KOMUNE a busca pelo nome acha o buffet; na Imova quem
 * se visita é o imóvel, e procurar o nome do cliente no mapa abria qualquer coisa (30/12/2026).
 */
export function temMapa(c: Compromisso): boolean {
  return !EMPRESA.modulos.agendaComImovel || !mapaPorNome(c);
}

/** Onde o compromisso acontece, para a linha do cartão. */
export type OndeDoCompromisso = { formato: 'online' | 'presencial'; texto: string };

/**
 * "On-line · Google Meet" (pela sala), ou o endereço combinado. Nulo quando não há
 * nem sala nem endereço — e o "Local a combinar…" do banco conta como não haver: o
 * cartão não inventa lugar.
 */
export function ondeDoCompromisso(
  c: Pick<Compromisso, 'link' | 'local'>,
): OndeDoCompromisso | null {
  const sala = c.link?.trim();
  if (sala) {
    let host = '';
    try {
      host = new URL(sala).hostname.toLowerCase();
    } catch {
      host = '';
    }
    const plataforma = host.endsWith('meet.google.com')
      ? 'Google Meet'
      : host.endsWith('zoom.us')
        ? 'Zoom'
        : host.endsWith('teams.microsoft.com') || host.endsWith('teams.live.com')
          ? 'Microsoft Teams'
          : null;
    return { formato: 'online', texto: plataforma ? `On-line · ${plataforma}` : 'On-line' };
  }
  const endereco = lugarDeVerdade(c.local);
  return endereco ? { formato: 'presencial', texto: endereco } : null;
}

// ---------------------------------------------------------------------------
// Os três desfechos que a agenda oferece, tirados do catálogo
// ---------------------------------------------------------------------------

/**
 * "Realizada", "Não compareceu" e "Reagendar" recortados do próprio
 * `public.interaction_outcomes`, e não de uma lista de slugs em código — o gestor
 * edita o catálogo (RF-ADM-02) e a agenda tem de desenhar o que vier.
 *
 * A régua dos recortes vem de dois campos que o catálogo já declara:
 *
 * - `reagendar`: os desfechos de `SLUGS_REUNIAO_AGENDADA` (os únicos que exigem
 *   `meeting_at` e movem para a etapa de reunião marcada);
 * - `ausente`: os que afirmam `ninguem` em `COM_QUEM_AFIRMADO_PELO_DESFECHO`, isto é,
 *   os que dizem que não havia ninguém do outro lado — "No-show" na reunião,
 *   "Não estava / fechado" na visita;
 * - `realizada`: todo o resto da superfície, que é o que se registra depois de uma
 *   conversa que aconteceu.
 *
 * O filtro de `do_not_contact` é o mesmo da tela de campo (`desfechosOferecidos`):
 * para quem pediu para sair, sobra só o que não cria tarefa nova.
 */
export function recortesDoCompromisso(
  catalogo: readonly DesfechoCatalogo[],
  compromisso: Compromisso,
): { realizada: DesfechoCatalogo[]; ausente: DesfechoCatalogo[]; reagendar: DesfechoCatalogo[] } {
  const superficie = compromisso.tipo === 'visita' ? 'visita' : 'reuniao';
  const daSuperficie = desfechosOferecidos(catalogo, superficie, compromisso.naoContatar);

  // A PORTA DE REMARCAR PASSA A SER UMA SÓ. Quando o compromisso tem reunião,
  // remarcar é o botão do cartão (`public.reuniao_remarcar`), que move a linha e
  // o eco juntos. Oferecer também "Reagendada" aqui produziria DUAS linhas para a
  // mesma reunião: o desfecho cria, por `move_deal`, uma `tasks` nova, e
  // `reuniao_remarcar` cria outra pelo eco. Compromisso SEM reunião continua
  // oferecendo, porque é o único caminho que ele tem.
  const reagendar = compromisso.reuniaoId
    ? []
    : daSuperficie.filter((d) => (SLUGS_REUNIAO_AGENDADA as readonly string[]).includes(d.slug));
  const ausente = daSuperficie.filter(
    (d) => comQuemPadrao(d) === 'ninguem' && !reagendar.includes(d),
  );
  const realizada = daSuperficie.filter((d) => !reagendar.includes(d) && !ausente.includes(d));

  return { realizada, ausente, reagendar };
}

/** O que a folha de desfecho está perguntando. */
export type PedidoDeDesfecho = {
  compromisso: Compromisso;
  titulo: string;
  descricao: string;
  opcoes: DesfechoCatalogo[];
};
