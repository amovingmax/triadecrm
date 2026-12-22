'use client';

import { createClient } from '@/lib/supabase/client';
import { EMPRESA } from '@/lib/empresa';
import { prepararConsulta } from '@/components/parceiros/busca';
import { hidratarAlvos } from '@/components/registro/alvos';
import { COMO_FOI_NA_EMPRESA, resultadoNaAgenda } from '@/components/visitas/como-foi';
import {
  COLUNAS_DESFECHO,
  type DesfechoCatalogo,
  type SugestaoDeAlvo,
} from '@/components/registro/tipos';

import { escaparCuringas, normalizarBusca, ordenarCandidatos } from './autocompletar';
import { buscarImoveisDasVisitas } from './imovel-da-visita-dados';
import { lembretesPorTarefa, respostaDoLembrete } from './lembrete-de-visita';
import { buscarRespostasDosLembretes } from './lembrete-de-visita-dados';
import {
  conflitosDoCalendly,
  escolherResultado,
  janelaDeDias,
  MINUTOS_SEM_FIM,
  naturezaDoCompromisso,
  resultadoDoDesfecho,
  visitaComHoraCombinada,
  type Compromisso,
  type Dia,
  type RegistroComDesfecho,
} from './tipos';

/**
 * De onde a Agenda tira os compromissos.
 *
 * A consulta das `tasks` vem primeiro, sozinha; depois três em paralelo, todas sob a
 * RLS de quem entrou, sem RPC nova:
 *
 * 1. `tasks` de tipo `meeting` e `visit` com prazo dentro da semana, da pessoa cuja
 *    agenda está aberta (`assignee_id`). É a própria pessoa, ou — na visão da equipe,
 *    só para admin e gestor — quem ela escolheu; a política `tasks_select`
 *    (`sees_all()`) é que deixa ler a agenda de outra pessoa.
 * 2. `organizations_view`, e não `organizations`: a política `organizations_select` é
 *    `is_manager() or reads_base_pii()`, e a Heloísa é `sdr`, que não é nenhum dos
 *    dois. A view aplica `app.org_is_visible` e mascara o telefone (RF-BAS-14).
 * 3. `deals` do compromisso, com o nome da etapa embutido pela chave estrangeira. É o
 *    `stage_id` que diz se a reunião tem hora combinada, e é o `deal_id` +
 *    `stage_id` que viajam como `p_deal_id` e `p_expected_stage_id` no registro,
 *    pegando duas pessoas mexendo no mesmo negócio.
 * 4. `reunioes` das MESMAS tarefas, por `task_id` (ADR-15). Ela substituiu o espelho
 *    do Google, e no mesmo papel: a `tasks` é a espinha, a reunião é a carne. Não é
 *    segunda fonte de linhas — reunião e eco nascem e morrem juntos, e `Compromisso`
 *    tem `taskId` obrigatório porque `concluirCompromisso` e o registro de desfecho
 *    dependem dele.
 *
 *    A DIFERENÇA EM RELAÇÃO AO ESPELHO: falha aqui DERRUBA a semana. O espelho do
 *    Google era enfeite, e o erro dele era engolido de propósito. Sem `reunioes` a
 *    lista fica ERRADA, não incompleta: reunião de verdade apareceria como
 *    apresentação a combinar, sem sala, sem fim e sem as ações do cartão.
 * 5. Depois, e só para o que já foi fechado: os registros com desfecho que a MESMA
 *    pessoa fez para os MESMOS parceiros perto de quando cada tarefa foi fechada. É
 *    deles que sai o resultado pintado no cartão (`escolherResultado`). Falha aqui é
 *    engolida: o cartão fica sem a cor, e a semana continua certa.
 * 6. Na Imova, o imóvel de cada visita (`visita_imoveis`, com o título e a situação
 *    do anúncio), na mesma leva. Falha também é engolida, e sem acusar ninguém: com a
 *    leitura falhando, nenhuma visita ganha "Falta o imóvel".
 *
 * Nenhum texto do Postgres chega à tela: falha vira `ErroDaAgenda` com frase em
 * português, pela mesma tradução que a tela de registro usa.
 */

export class ErroDaAgenda extends Error {
  readonly podeTentarDeNovo: boolean;

  constructor(mensagem: string, podeTentarDeNovo: boolean, causa?: unknown) {
    super(mensagem, { cause: causa });
    this.name = 'ErroDaAgenda';
    this.podeTentarDeNovo = podeTentarDeNovo;
  }
}

/** Espelha a tradução de `components/registro/gravar`, com as frases desta tela. */
function erroDe(codigo: string | null | undefined, causa: unknown): ErroDaAgenda {
  switch (codigo) {
    case '42501':
      return new ErroDaAgenda('Seu perfil não pode ver esta agenda.', false, causa);
    case 'PGRST301':
    case '401':
      return new ErroDaAgenda('Sua sessão expirou. Entre de novo para ver a agenda.', false, causa);
    default:
      return new ErroDaAgenda('Não deu para falar com o servidor.', true, causa);
  }
}

const COLUNAS_TAREFA =
  'id, title, kind, status, due_at, organization_id, deal_id, completed_at, origin, assignee_id' as const;
const COLUNAS_ORG =
  'id, name, neighborhood, city_name, address, primary_category_name, temperature, do_not_contact' as const;
const COLUNAS_NEGOCIO =
  'id, pipeline_id, stage_id, temperature, needs_attention, last_activity_at, stages(name)' as const;

type LinhaTarefa = {
  id: string;
  title: string;
  kind: string;
  status: string;
  due_at: string | null;
  organization_id: string | null;
  deal_id: string | null;
  completed_at: string | null;
  /** `manual`, `ai`, `system`… e `calendly`, quando o cliente marcou pelo link. */
  origin: string;
  /** De quem é o compromisso. Nunca nulo aqui: a consulta só traz tarefa com dono. */
  assignee_id: string;
};

const COLUNAS_REUNIAO =
  'id, task_id, dono_id, inicio, fim, formato, link, local, estado, marcada_por, aviso_enviado_em, criada_em, remarcada_de' as const;

type LinhaReuniao = {
  id: string;
  task_id: string | null;
  dono_id: string;
  inicio: string;
  fim: string | null;
  formato: string;
  link: string | null;
  local: string | null;
  estado: string;
  marcada_por: string;
  aviso_enviado_em: string | null;
  criada_em: string;
  remarcada_de: string | null;
};

/**
 * O que só o agendamento do Calendly sabe da visita: o endereço que o cliente
 * escreveu e o fim. A visita é uma `tasks`, que não tem nem um nem outro.
 */
type LinhaDoCalendly = {
  task_id: string | null;
  local: string | null;
  fim: string | null;
  link: string | null;
  /** O agendamento que este substituiu: o cliente remarcou pelo Calendly. */
  remarcado_de: string | null;
};

/**
 * Os agendamentos do Calendly das tarefas da janela. Só a Imova tem a tabela, e só
 * quando há tarefa do Calendly: lista vazia não vai ao servidor. É enfeite do
 * cartão (endereço e fim), então o erro é engolido: sem ele a visita aparece como
 * antes, na hora certa.
 */
async function buscarDoCalendly(
  supabase: ReturnType<typeof createClient>,
  taskIds: readonly string[],
): Promise<Map<string, LinhaDoCalendly>> {
  if (taskIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from('calendly_agendamentos')
    .select('task_id, local, fim, link, remarcado_de')
    .in('task_id', [...taskIds]);
  if (error || !data) return new Map();
  return new Map(
    (data as LinhaDoCalendly[]).flatMap((l) => (l.task_id ? [[l.task_id, l] as const] : [])),
  );
}

/**
 * As tarefas e reuniões com aviso ainda não visto (`agenda_avisos`): o selo "Novo"
 * do cartão. Some quando a pessoa toca em "Ok, vi". Erro engolido pelo mesmo motivo
 * do Calendly: o selo é enfeite.
 */
async function buscarNovos(
  supabase: ReturnType<typeof createClient>,
  usuarioId: string,
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('agenda_avisos')
    .select('task_id, reuniao_id')
    .eq('dono_id', usuarioId)
    .is('visto_em', null);
  if (error || !data) return new Set();
  return new Set(
    (data as { task_id: string | null; reuniao_id: string | null }[]).flatMap((a) =>
      [a.task_id, a.reuniao_id].filter((id): id is string => id !== null),
    ),
  );
}

type LinhaNegocio = {
  id: string;
  pipeline_id: number;
  stage_id: number;
  temperature: Compromisso['temperatura'];
  needs_attention: boolean;
  last_activity_at: string | null;
  stages: { name: string } | null;
};

/**
 * Chave de cache do TanStack Query: muda com a pessoa, com a semana em foco e com
 * a equipe junto (a agenda do admin), que é outra lista para a mesma pessoa.
 */
export function chaveDaAgenda(
  usuarioId: string,
  primeiroDia: Dia,
  ultimoDia: Dia,
  comAEquipe = false,
) {
  return ['agenda', usuarioId, primeiroDia, ultimoDia, comAEquipe ? 'equipe' : 'sua'] as const;
}

/**
 * Os nomes de quem tem compromisso na semana, para o "Agenda de Janio" do cartão.
 * `team_directory` é a view sem PII do time (a mesma do seletor de pessoa). Falha
 * é engolida: o cartão sai sem o nome, com "outra pessoa", e a semana continua certa.
 */
async function buscarNomes(
  supabase: ReturnType<typeof createClient>,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from('team_directory')
    .select('id, full_name')
    .in('id', [...ids]);
  if (error || !data) return new Map();
  return new Map(data.flatMap((l) => (l.id && l.full_name ? [[l.id, l.full_name] as const] : [])));
}

function diasDesde(iso: string | null, agora: number): number | null {
  if (!iso) return null;
  const quando = Date.parse(iso);
  if (Number.isNaN(quando)) return null;
  return Math.max(0, Math.floor((agora - quando) / 86_400_000));
}

/** Os negócios dos compromissos. Lista vazia não vai ao servidor. */
async function buscarNegocios(
  supabase: ReturnType<typeof createClient>,
  ids: readonly string[],
): Promise<LinhaNegocio[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('deals')
    .select(COLUNAS_NEGOCIO)
    .in('id', [...ids]);
  if (error) throw erroDe(error.code, error);
  return (data ?? []) as unknown as LinhaNegocio[];
}

export async function buscarCompromissos(params: {
  /** De quem é a agenda aberta: quem entrou, ou a pessoa escolhida na visão da equipe. */
  usuarioId: string;
  /**
   * A agenda do admin (09/12/2026): as reuniões e visitas de TODA a equipe entram
   * junto com as dele, e o cartão diz de quem é cada uma. Pedido do dono: "se o
   * Janio agendar uma reunião, o Rafael também deve ver". A RLS já deixa o admin
   * ler tudo (`tasks_select` por `sees_all()`, `reunioes_select` por
   * `org_is_visible`); é só a consulta que deixa de filtrar pela pessoa.
   */
  comAEquipe?: boolean;
  primeiroDia: Dia;
  ultimoDia: Dia;
  etapasComHoraMarcada: readonly number[];
  /** O catálogo de desfechos: é dele que sai o resultado de cada compromisso fechado. */
  catalogo: readonly DesfechoCatalogo[];
}): Promise<Compromisso[]> {
  const supabase = createClient();
  const { de, ate } = janelaDeDias(params.primeiroDia, params.ultimoDia);

  const deQuem = supabase.from('tasks').select(COLUNAS_TAREFA);
  const tarefas = await (
    params.comAEquipe
      ? deQuem.not('assignee_id', 'is', null)
      : deQuem.eq('assignee_id', params.usuarioId)
  )
    .in('kind', ['meeting', 'visit'])
    .in('status', ['todo', 'doing', 'done'])
    .not('due_at', 'is', null)
    .not('organization_id', 'is', null)
    .gte('due_at', de)
    .lt('due_at', ate)
    .order('due_at');

  if (tarefas.error) throw erroDe(tarefas.error.code, tarefas.error);

  const linhas = (tarefas.data ?? []) as unknown as LinhaTarefa[];
  if (linhas.length === 0) return [];

  const orgIds = [...new Set(linhas.map((t) => t.organization_id).filter((id) => id !== null))];
  const dealIds = [...new Set(linhas.map((t) => t.deal_id).filter((id) => id !== null))];

  const fechadas = linhas.filter((t) => t.status === 'done');

  // O imóvel de cada visita (só na Imova): o código, o título e o endereço no cartão,
  // e o "Falta o imóvel" da que não tem. Sai junto com a leva abaixo; nulo quando a
  // leitura falhou.
  const imoveisDasVisitas = buscarImoveisDasVisitas(
    supabase,
    linhas.filter((t) => t.kind === 'visit').map((t) => t.id),
  ).catch(() => null);

  // Como foi cada visita já fechada (só na Imova, 22/12/2026).
  const comoForam = buscarComoForam(
    supabase,
    fechadas.filter((t) => t.kind === 'visit').map((t) => t.id),
  );

  // Na agenda com a equipe, o nome de quem tem cada compromisso que não é da pessoa.
  const outrasPessoas = [
    ...new Set(linhas.map((t) => t.assignee_id).filter((id) => id !== params.usuarioId)),
  ];
  const nomesDaEquipe = buscarNomes(supabase, outrasPessoas).catch(() => new Map<string, string>());

  const [orgs, negocios, reuniao, registros, doCalendly, novos, lembretes] = await Promise.all([
    supabase.from('organizations_view').select(COLUNAS_ORG).in('id', orgIds),
    buscarNegocios(supabase, dealIds),
    // As reuniões das tarefas desta janela. Uma ida só, e não uma por cartão:
    // numa semana cheia isso seriam trinta requisições para desenhar uma lista.
    // Sem `dono_id` no filtro, para a agenda com a equipe ler as reuniões dos
    // outros; a régua de antes (a reunião é do dono da tarefa) volta no `porTarefa`.
    supabase
      .from('reunioes')
      .select(COLUNAS_REUNIAO)
      .in('estado', ['a_confirmar', 'marcada', 'confirmada', 'realizada', 'nao_compareceu'])
      .in(
        'task_id',
        linhas.map((t) => t.id),
      ),
    // Os registros que dão a cor aos cartões já fechados: só dependem das
    // tarefas, então vão na mesma leva.
    buscarRegistrosDasFechadas(supabase, {
      orgIds: [...new Set(fechadas.flatMap((t) => t.organization_id ?? []))],
      // Um dia antes do fechamento mais antigo (ou do começo da semana): é a
      // janela de `escolherResultado`.
      desde: new Date(
        Math.min(Date.parse(de), ...fechadas.map((t) => Date.parse(t.completed_at ?? de))) -
          86_400_000,
      ).toISOString(),
      catalogo: params.catalogo,
    }),
    buscarDoCalendly(
      supabase,
      linhas.filter((t) => t.origin === 'calendly').map((t) => t.id),
    ),
    buscarNovos(supabase, params.usuarioId),
    // O toque do cliente no lembrete da véspera (só na Imova): o selo do cartão.
    buscarRespostasDosLembretes(
      supabase,
      linhas.map((t) => t.id),
    ),
  ]);
  const imoveis = await imoveisDasVisitas;
  const nomes = await nomesDaEquipe;

  if (orgs.error) throw erroDe(orgs.error.code, orgs.error);
  // Ao contrário do espelho do Google, este erro NÃO é engolido: sem a reunião a
  // lista fica errada, não incompleta.
  if (reuniao.error) throw erroDe(reuniao.error.code, reuniao.error);

  const porOrg = new Map((orgs.data ?? []).map((o) => [o.id, o] as const));
  const donoDaTarefa = new Map(linhas.map((t) => [t.id, t.assignee_id] as const));
  const porTarefa = new Map(
    ((reuniao.data ?? []) as unknown as LinhaReuniao[])
      .filter((r) => r.task_id !== null && donoDaTarefa.get(r.task_id) === r.dono_id)
      .map((r) => [r.task_id as string, r] as const),
  );
  const porNegocio = new Map(negocios.map((d) => [d.id, d] as const));
  const lembretesDaTarefa = lembretesPorTarefa(lembretes);
  const agora = Date.now();
  const marcamHora = new Set(params.etapasComHoraMarcada);

  const { respostas, semResposta } = await comoForam;

  const compromissos = linhas.flatMap((tarefa) => {
    const org = tarefa.organization_id ? porOrg.get(tarefa.organization_id) : undefined;
    // Organização apagada ou fora da carteira: a tarefa existe e o parceiro não é
    // legível. Sem nome não há cartão honesto para desenhar.
    if (!org || !tarefa.due_at || !tarefa.organization_id) return [];

    const negocio = tarefa.deal_id ? porNegocio.get(tarefa.deal_id) : undefined;
    const ehVisita = tarefa.kind === 'visit';
    const reuniaoDaTarefa = porTarefa.get(tarefa.id) ?? null;
    const tipo = ehVisita ? ('visita' as const) : ('reuniao' as const);
    const peloCalendly = tarefa.origin === 'calendly';
    const agendamento = peloCalendly ? (doCalendly.get(tarefa.id) ?? null) : null;
    // A hora da visita: a do Calendly sempre; a marcada no CRM, onde a empresa a
    // mostra. O fim é o do Calendly, ou a duração padrão da visita.
    const horaCombinada =
      ehVisita && visitaComHoraCombinada(tarefa.origin, EMPRESA.modulos.horaNaVisita);
    const fimDaVisita = !ehVisita
      ? null
      : (agendamento?.fim ??
        (horaCombinada
          ? new Date(Date.parse(tarefa.due_at) + MINUTOS_SEM_FIM.visita * 60_000).toISOString()
          : null));
    const natureza = naturezaDoCompromisso(
      {
        reuniaoId: reuniaoDaTarefa?.id ?? null,
        tipo,
        etapaId: negocio?.stage_id ?? null,
        peloCalendly,
      },
      marcamHora,
    );

    return [
      {
        taskId: tarefa.id,
        natureza,
        tipo,
        titulo: tarefa.title,
        quando: tarefa.due_at,
        concluido: tarefa.status === 'done',
        reuniaoId: reuniaoDaTarefa?.id ?? null,
        fim: reuniaoDaTarefa?.fim ?? fimDaVisita,
        link: reuniaoDaTarefa?.link ?? agendamento?.link ?? null,
        local: reuniaoDaTarefa?.local ?? agendamento?.local ?? null,
        estado: reuniaoDaTarefa?.estado ?? null,
        marcadaPeloRobo: reuniaoDaTarefa?.marcada_por === 'robo',
        peloCalendly,
        emConflito: false,
        horaCombinada,
        novo: novos.has(tarefa.id) || (reuniaoDaTarefa !== null && novos.has(reuniaoDaTarefa.id)),
        respostaDoLembrete: respostaDoLembrete(
          tarefa.due_at,
          lembretesDaTarefa.get(tarefa.id) ?? [],
        ),
        avisoEnviadoEm: reuniaoDaTarefa?.aviso_enviado_em ?? null,
        reuniaoCriadaEm: reuniaoDaTarefa?.criada_em ?? null,
        organizationId: tarefa.organization_id,
        organizacao: org.name,
        bairro: org.neighborhood,
        cidade: org.city_name,
        endereco: org.address,
        categoria: org.primary_category_name,
        temperatura: negocio?.temperature ?? org.temperature,
        precisaAtencao: negocio?.needs_attention ?? false,
        dealId: negocio?.id ?? null,
        pipelineId: negocio?.pipeline_id ?? null,
        etapa: negocio?.stages?.name ?? null,
        etapaId: negocio?.stage_id ?? null,
        diasSemContato: diasDesde(negocio?.last_activity_at ?? null, agora),
        naoContatar: org.do_not_contact,
        // A resposta de "Como foi a visita?" vale mais que o último registro da ficha (que
        // pode ser a ligação de antes); sem resposta, a visita não ganha a cor de outro.
        resultado: respostas.has(tarefa.id)
          ? (respostas.get(tarefa.id) ?? null)
          : semResposta.has(tarefa.id)
            ? null
            : resultadoDaTarefa(tarefa, tipo, registros, tarefa.assignee_id),
        faltaDizerComoFoi: semResposta.has(tarefa.id),
        // A reunião remarcada (`reunioes.remarcada_de`) e a visita que o cliente
        // remarcou pelo Calendly: a visita é tarefa, e só o agendamento sabe.
        reagendada: reuniaoDaTarefa?.remarcada_de != null || agendamento?.remarcado_de != null,
        responsavelId: tarefa.assignee_id,
        daAgendaDe:
          tarefa.assignee_id === params.usuarioId
            ? null
            : (nomes.get(tarefa.assignee_id) ?? 'outra pessoa'),
        imovel: ehVisita ? (imoveis?.get(tarefa.id) ?? null) : null,
        faltaImovel: ehVisita && imoveis !== null && !imoveis.has(tarefa.id),
      } satisfies Compromisso,
    ];
  });

  // O choque de horário é da agenda inteira da pessoa, não de um cartão: só dá
  // para contar depois de a lista estar montada. Na agenda com a equipe, cada
  // pessoa com a sua: a visita do Janio às 10h não choca com a reunião do Rafael.
  const emConflito = conflitosDoCalendly(compromissos);
  return emConflito.size === 0
    ? compromissos
    : compromissos.map((c) => (emConflito.has(c.taskId) ? { ...c, emConflito: true } : c));
}

/**
 * As visitas fechadas da Imova: a resposta de "Como foi a visita?" e as que fecharam
 * junto com a conversa sem resposta. Se a leitura falhar (ou o banco for o antigo), a
 * Agenda segue como era.
 */
async function buscarComoForam(
  supabase: ReturnType<typeof createClient>,
  visitas: readonly string[],
): Promise<{ respostas: Map<string, Compromisso['resultado']>; semResposta: Set<string> }> {
  const respostas = new Map<string, Compromisso['resultado']>();
  const semResposta = new Set<string>();
  if (!COMO_FOI_NA_EMPRESA || visitas.length === 0) return { respostas, semResposta };

  const [ditas, comConversa] = await Promise.all([
    supabase
      .from('visita_resultados')
      .select('task_id, resultado, observacao')
      .in('task_id', [...visitas]),
    supabase
      .from('tasks')
      .select('id')
      .in('id', [...visitas])
      .not('concluida_com_conversa', 'is', null),
  ]);
  if (ditas.error) return { respostas, semResposta };
  for (const d of (ditas.data ?? []) as {
    task_id: string;
    resultado: string;
    observacao: string | null;
  }[]) {
    respostas.set(d.task_id, resultadoNaAgenda(d.resultado, d.observacao));
  }
  for (const t of (comConversa.data ?? []) as { id: string }[]) {
    if (!respostas.has(t.id)) semResposta.add(t.id);
  }
  return { respostas, semResposta };
}

type RegistroDeQuem = RegistroComDesfecho & { autorId: string | null };

type RegistrosDasFechadas = {
  porOrg: Map<string, RegistroDeQuem[]>;
  desfechos: Map<number, DesfechoCatalogo>;
};

/**
 * Os registros com desfecho para os parceiros dos compromissos fechados — de
 * QUALQUER pessoa, porque o gestor também registra o resultado da visita da SDR —,
 * e os desfechos que eles citam. O catálogo da tela só traz desfecho ativo: um
 * registro com desfecho que o gestor desativou depois (RF-ADM-02) perderia a cor,
 * então esses vêm pelo id.
 */
async function buscarRegistrosDasFechadas(
  supabase: ReturnType<typeof createClient>,
  p: {
    orgIds: readonly string[];
    desde: string;
    catalogo: readonly DesfechoCatalogo[];
  },
): Promise<RegistrosDasFechadas> {
  const desfechos = new Map(p.catalogo.map((d) => [d.id, d] as const));
  const vazio = { porOrg: new Map<string, RegistroDeQuem[]>(), desfechos };
  if (p.orgIds.length === 0) return vazio;

  const { data, error } = await supabase
    .from('activities')
    .select('organization_id, created_at, outcome_id, user_id')
    .in('organization_id', [...p.orgIds])
    .not('outcome_id', 'is', null)
    .gte('created_at', p.desde);
  if (error || !data) return vazio;

  const porOrg = new Map<string, RegistroDeQuem[]>();
  for (const linha of data) {
    if (!linha.organization_id || linha.outcome_id === null) continue;
    const lista = porOrg.get(linha.organization_id) ?? [];
    lista.push({
      registradoEm: linha.created_at,
      desfechoId: linha.outcome_id,
      autorId: linha.user_id,
    });
    porOrg.set(linha.organization_id, lista);
  }

  const faltando = [
    ...new Set(
      data.flatMap((l) =>
        l.outcome_id !== null && !desfechos.has(l.outcome_id) ? [l.outcome_id] : [],
      ),
    ),
  ];
  if (faltando.length > 0) {
    const antigos = await supabase
      .from('interaction_outcomes')
      .select(COLUNAS_DESFECHO)
      .in('id', faltando);
    for (const d of (antigos.data ?? []) as DesfechoCatalogo[]) desfechos.set(d.id, d);
  }
  return { porOrg, desfechos };
}

function resultadoDaTarefa(
  tarefa: LinhaTarefa,
  tipo: Compromisso['tipo'],
  registros: RegistrosDasFechadas,
  pessoaId: string,
): Compromisso['resultado'] {
  if (tarefa.status !== 'done' || !tarefa.organization_id || !tarefa.due_at) return null;
  const doParceiro = registros.porOrg.get(tarefa.organization_id) ?? [];
  // Com o carimbo de fechamento, o registro de quem fechou — seja quem for. Sem
  // ele, a regra do dia é frouxa demais para aceitar o registro de outra pessoa
  // (a ligação do gestor no mesmo dia pintaria a visita da SDR), e só vale o dela.
  const escolhido = escolherResultado(
    { quando: tarefa.due_at, fechadoEm: tarefa.completed_at },
    tarefa.completed_at ? doParceiro : doParceiro.filter((r) => r.autorId === pessoaId),
  );
  const desfecho = escolhido ? registros.desfechos.get(escolhido.desfechoId) : undefined;
  return desfecho ? resultadoDoDesfecho(desfecho, tipo) : null;
}

/** Quantos parceiros o autocompletar da folha de novo compromisso mostra. */
export const MAX_NO_AUTOCOMPLETAR = 8;

/**
 * O autocompletar de parceiro da folha de novo compromisso.
 *
 * Duas buscas em paralelo, sob a RLS de quem entrou: a `search_organizations` (que
 * acha por telefone, @, CNPJ e bairro) e um `ilike` no `search_name` da
 * `organizations_view` (que acha o trecho no meio do nome: "buf" em "Anne Vieira
 * Buffet"). `ordenarCandidatos` junta as duas sem repetir, e `hidratarAlvos` — a
 * mesma do Registrar contato — devolve cada parceiro com negócio, etapa e opt-out.
 */
export async function buscarParceirosParaAgenda(texto: string): Promise<SugestaoDeAlvo[]> {
  const termo = normalizarBusca(texto);
  if (!termo) return [];
  const supabase = createClient();
  const consultaDaRpc = prepararConsulta(texto);

  const [daRpc, doTrecho] = await Promise.all([
    consultaDaRpc
      ? supabase.rpc('search_organizations', { q: consultaDaRpc, p_limit: MAX_NO_AUTOCOMPLETAR })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('organizations_view')
      .select('id, name')
      .ilike('search_name', `%${escaparCuringas(termo)}%`)
      .order('name')
      .limit(30),
  ]);
  if (daRpc.error && doTrecho.error) throw erroDe(doTrecho.error.code, doTrecho.error);

  const nomes = (linhas: unknown) =>
    ((linhas ?? []) as { id: string; name: string | null }[]).map((l) => ({
      id: l.id,
      nome: l.name ?? '',
    }));
  const ids = ordenarCandidatos(
    termo,
    daRpc.error ? [] : nomes(daRpc.data),
    doTrecho.error ? [] : nomes(doTrecho.data),
    MAX_NO_AUTOCOMPLETAR,
  );
  const alvos = await hidratarAlvos(ids);
  return alvos.map((alvo) => ({ ...alvo, origem: 'busca' as const, motivo: null }));
}

/**
 * Fecha a tarefa do compromisso depois que o desfecho foi gravado.
 *
 * Não é caminho paralelo nenhum: quem move etapa, temperatura e porta é a
 * `public.registrar_contato`, que já rodou. Isto é higiene da agenda — sem fechar, a
 * reunião de quinta continuaria pedindo desfecho na quinta seguinte. A política
 * `tasks_update` deixa o responsável fechar a própria tarefa, e o gatilho
 * `app.tasks_before_write` carimba `completed_at`.
 *
 * Falhar aqui NÃO é falhar o registro: o registro está gravado. Devolve `false` e a
 * tela avisa que o compromisso continua aberto na lista.
 */
export async function concluirCompromisso(taskId: string): Promise<boolean> {
  const supabase = createClient();
  const { error } = await supabase.from('tasks').update({ status: 'done' }).eq('id', taskId);
  return !error;
}

/**
 * Fecha a REUNIÃO depois que o desfecho foi gravado.
 *
 * Irmã de `concluirCompromisso`, e não substituta dela: a tarefa é o eco que o
 * pulso do dia e o dreno leem, e a reunião é a verdade. Fechar só a tarefa deixa
 * a linha em `reunioes` viva para sempre — segurando o horário na trava de
 * colisão e contando no teto de 4 do dia.
 *
 * Falhar aqui NÃO é falhar o registro: o registro está gravado. Devolve `false`
 * e a tela avisa.
 */
export async function fecharReuniao(
  reuniaoId: string,
  estado: 'realizada' | 'nao_compareceu',
): Promise<boolean> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('reuniao_desfecho', {
    p_id: reuniaoId,
    p_estado: estado,
  });
  if (error) return false;
  return (data as { ok?: boolean } | null)?.ok === true;
}
