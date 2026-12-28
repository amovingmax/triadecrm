import {
  CANAIS_DE_CHEGADA,
  type ActivityType,
  type CanalDeChegada,
  type Channel,
  type MsgStatus,
  type MsgType,
  type OrgKind,
  type Temperature,
} from '@komune/schema';

import { type AppRole } from '@/lib/auth/role';
import { ehCanal } from '@/lib/canais';
import { EMPRESA } from '@/lib/empresa';

import type { ConteudoLido } from './conteudo';

/**
 * Contrato da tela de Conversas (PRD §7.4, RF-CON-05/06/12; anexo R04).
 *
 * ===========================================================================
 * O QUE ESTA TELA É HOJE, E POR QUÊ
 * ===========================================================================
 * Até a migração 20260905000200 esta tela era o inbox SEM as mensagens: não havia
 * tabela onde guardá-las. O que havia, e já tinha valor sozinho, era o histórico do
 * relacionamento — 147 linhas em `activities` e 132 em `deal_stage_history` —, que é
 * a metade do RF-CON-06 que não dependia da Meta, mais um aviso dizendo o que faltava.
 *
 * Agora há tabela: `conversations`, `messages` e `message_drafts`. Então a tela é o
 * inbox inteiro — mensagem nos dois sentidos, estado de entrega, o relógio da janela
 * de 24 h e a fila de aprovação do ADR-05 —, e a promessa que este arquivo fazia foi
 * cumprida ao pé da letra: cada mensagem virou mais um evento da MESMA coluna, com o
 * mesmo separador de dia, sem tirar de lá nada do que já estava.
 *
 * O que continua não existindo é o lado de fora. O worker que fala com a Meta
 * (`apps/workers/src/workers/wa.ts`) EXISTE e envia de verdade — o que falta é a
 * credencial: o número "Heloísa · Komune" espera a verificação do CNPJ no Meta
 * Business, o token não está (nem deve estar) neste repositório e nenhum modelo
 * foi aprovado (RF-CON-02). Ou seja: o que a pessoa aprova aqui ENTRA NA FILA, e
 * a fila anda no dia em que o worker subir com o número. A tela diz isso com
 * números lidos do banco (`DependenciasDaMeta`, incluindo o ponto que o worker
 * bate em `worker_heartbeats`), e não num parágrafo fixo que continuaria escrito
 * depois de deixar de ser verdade.
 *
 * ===========================================================================
 * DONO DESTE ARQUIVO
 * ===========================================================================
 * `components/conversas/**` e `app/(app)/conversas/**`. Nada aqui é importado por
 * outro módulo; o que vem de fora (escala térmica, rótulos do catálogo de desfechos,
 * formatos de parceiros) é importado, nunca copiado.
 */

// ---------------------------------------------------------------------------
// Rótulos dos enums do banco
// ---------------------------------------------------------------------------

// Os canais moraram aqui até 28/09/2026. Saíram para `@/lib/canais` quando o
// quadro do funil ganhou o mesmo filtro (ADR-16): dois donos, um arquivo só.
// Reexportados para não quebrar quem já importava daqui.
export { CANAIS_EM_ORDEM, ROTULO_CANAL } from '@/lib/canais';

/** `app.activity_type` em pt-BR. */
export const ROTULO_TIPO: Record<ActivityType, string> = {
  call: 'Ligação',
  visit: 'Visita',
  meeting: 'Reunião',
  message: 'Mensagem',
  note: 'Nota',
  email: 'E-mail',
  stage_change: 'Mudança de etapa',
  system: 'Registro do sistema',
};

/** `activities.author_kind`: quem escreveu a linha. */
export type AutorTipo = 'human' | 'bot_fixed' | 'bot_ai' | 'system';

export const ROTULO_AUTOR: Record<AutorTipo, string> = {
  human: 'pessoa do time',
  bot_fixed: 'robô, texto fixo',
  bot_ai: 'robô, texto de IA',
  system: 'sistema',
};

/**
 * O mesmo `author_kind`, com as palavras que a pessoa lê EM CIMA DO BALÃO — e,
 * desde 28/09/2026, também na aba Automáticas. Separado do `ROTULO_AUTOR` acima
 * porque aquele completa uma frase na linha do tempo ("registrado por pessoa do
 * time") e este é um título sozinho.
 *
 * `system` ganhou nome nesta data. Ele é o que o BANCO monta — hoje, a
 * confirmação de opt-out (`GEN-SYS-OPTOUT`) — e caía em "Alguém do time", o que
 * é falso: não houve alguém. Uma pessoa que abre a aba Automáticas e depois abre
 * a conversa tem de ler a mesma palavra nos dois lugares, senão aprende duas
 * vezes a mesma coisa.
 *
 * `human` fica de fora de propósito: quem escreveu tem nome, e o nome é melhor
 * que o rótulo.
 */
export const ROTULO_DO_ROBO: Record<Exclude<AutorTipo, 'human'>, string> = {
  bot_fixed: 'Texto fixo do robô',
  bot_ai: 'Rascunho da IA',
  system: 'Confirmação automática',
};

// ---------------------------------------------------------------------------
// A conversa (uma linha da lista da esquerda)
// ---------------------------------------------------------------------------

/** A fatia da leitura da IA que a lista mostra. */
export type LeituraNaLista = {
  /** A frase de "o que fazer agora", como a IA escreveu. */
  proximaAcao: string | null;
  /** 0-100. É o quanto a IA viu de intenção de fechar, não a temperatura do CRM. */
  score: number | null;
  intencao: string | null;
  alertas: string[];
};

/**
 * A tag do Parceiro (Imova, 23/11/2026): `public.consultoria.tipo`. São três,
 * e todo Parceiro novo tem uma (migração 20261123200000). Marca de antes, sem
 * tag, chega como `null` e aparece como "Sem tag".
 */
export type TipoDeParceria = 'proprietario' | 'colaborador' | 'inquilino';

/** O perfil de Parceiro de uma ficha, como a lista e a conversa mostram. */
export type PerfilDoParceiro = {
  tipo: TipoDeParceria | null;
  anuncioId: string | null;
  /** "TE0007 · Lote em Pipa", quando a parceria tem anúncio. */
  imovel: string | null;
  /** Quando virou Parceiro (ISO). */
  desde: string;
  /** Quem mudou o perfil. */
  porId: string | null;
};

/** Uma etiqueta do parceiro, como a lista e o cabeçalho mostram. */
export type EtiquetaDoParceiro = { id: number; nome: string; cor: string | null };

export type ItemConversa = {
  /** É o id da organização: a conversa é com o parceiro, não com o negócio. */
  id: string;
  nome: string;
  categoria: string | null;
  bairro: string | null;
  cidade: string | null;
  /**
   * Deixou de ser MOSTRADA em 28/09/2026 (ADR-16): quem ocupa o lugar dela na
   * lista e no cabeçalho é a `etapa`. Continua no tipo porque `precisaAtencao`
   * depende dela e os relatórios leem a mesma origem.
   */
  temperatura: Temperature;
  /**
   * Fechou com a gente: tem negócio ganho, a etapa já o trata como cliente, ou a
   * gestão o mandou para a Consultoria pelo botão de Prospectados (14/10/2026).
   * É o que tira a conversa da lista de captação e a põe na aba "Consultoria".
   */
  fechou: boolean;
  /** `deals.needs_attention`: pesa os dias sem contato (a barra térmica saiu). */
  precisaAtencao: boolean;
  /** Já vem mascarado do banco para sdr e embaixador (RF-BAS-14). */
  telefone: string | null;
  /** Espelho de `organizations_view.phone_is_masked`: liga o botão "Revelar". */
  telefoneMascarado: boolean;
  /**
   * O e-mail da ficha (17/11/2026). O que o cliente escreve na conversa chega aqui
   * sozinho (`messages_zzz_email_na_ficha`); a equipe corrige em Editar.
   */
  email: string | null;
  naoContatar: boolean;
  etapa: string | null;
  funil: string | null;
  /** Dono do negócio em foco (`deals.owner_id`). */
  responsavelId: string | null;
  responsavel: string | null;
  /**
   * O que a IA leu desta conversa — o pedaço que cabe na LISTA.
   *
   * A ficha inteira (resumo, sinais, objeções, compromissos) continua dentro da
   * conversa. Aqui vem só o conselho e o quanto ela viu de intenção, porque a
   * pergunta que se faz olhando a lista é "com quem eu falo agora?", e essa é a
   * resposta. `null` quando a IA ainda não leu esta conversa — ou quando o
   * módulo está desligado, que é um estado legítimo e não um erro.
   */
  leituraDaIa: LeituraNaLista | null;
  /** As etiquetas do parceiro, para a lista mostrar de relance. */
  etiquetas: EtiquetaDoParceiro[];
  /**
   * O tipo da ficha (`organizations.kind`). Na Imova, `produtor` é Cliente: é ele
   * que põe a conversa na aba Clientes desde que todo cliente tem ficha
   * (03/11/2026). Ausente nas listas montadas antes disso.
   */
  tipo?: OrgKind | null;
  /**
   * O perfil de Parceiro (Imova, 23/11/2026): a marca da Consultoria com o tipo
   * da parceria e o imóvel. `null` = Cliente. Ausente onde o módulo
   * `clientesEParceiros` está desligado (a KOMUNE).
   */
  parceiro?: PerfilDoParceiro | null;
  /**
   * Tem negócio ganho (Imova, 23/11/2026). Desde Clientes e Parceiros, ganhar
   * não muda o perfil sozinho: a conversa só sugere "Mudar para Parceiro".
   */
  ganhou?: boolean;
  /** ISO da interação humana mais recente; `null` quando ninguém falou ainda. */
  ultimaEm: string | null;
  /** Dias inteiros desde `ultimaEm`; `null` quando nunca houve contato. */
  diasSemContato: number | null;
  /** Uma linha do que aconteceu por último ("Não atendeu", "Reunião marcada"). */
  resumo: string | null;
  /** Canal da última interação, para o ícone da linha. */
  ultimoCanal: Channel | null;
  /** Todos os canais já usados com este parceiro (alimenta o filtro). */
  canais: Channel[];
  /** Ids de quem já registrou alguma interação (alimenta o filtro de responsável). */
  quemFalou: string[];
  /** Quantas interações humanas existem (o import da lista-semente não conta). */
  interacoes: number;

  // -- O que o inbox acrescentou (migração 20260905000200) -------------------
  /** O fio de WhatsApp deste parceiro; `null` quando ninguém nunca escreveu. */
  fio: FioDaConversa | null;
  /** Mensagens não lidas (`conversations.unread_count`). */
  naoLidas: number;
  /** Rascunho da IA à espera de aprovação. Um por fio (índice único no banco). */
  rascunhoPendente: RascunhoDaIa | null;
};

// ---------------------------------------------------------------------------
// A linha do tempo (a coluna da direita)
// ---------------------------------------------------------------------------

/**
 * Um evento da coluna. `genero` separa as três origens porque elas pedem leituras
 * diferentes: `interacao` é alguém falando com o parceiro, `etapa` é o negócio
 * andando no funil e `origem` é de onde o parceiro veio parar na base.
 */
export type GeneroDoEvento = 'interacao' | 'etapa' | 'origem' | 'mensagem';

export type EventoDaLinha = {
  /** Único dentro da linha do tempo (prefixado pela origem, não é o id da tabela). */
  id: string;
  genero: GeneroDoEvento;
  /** ISO em UTC; a tela formata no fuso de Natal. */
  em: string;
  /** "Ligação", "Visita", "Mudou para Demonstração marcada". */
  titulo: string;
  /** Nome do desfecho do catálogo (`interaction_outcomes.name`), quando houver. */
  desfecho: string | null;
  /** Observação da atividade ou motivo da mudança de etapa. */
  detalhe: string | null;
  canal: Channel | null;
  tipo: ActivityType | null;
  autor: string | null;
  autorTipo: AutorTipo;
  /** `metadata.com_quem` já traduzido ("O dono / decisor"); `null` quando não afirma. */
  comQuem: string | null;
  duracaoMin: number | null;
  /** `metadata.door_opened` (RF-MET-01): porta aberta é diferente de porta batida. */
  portaAberta: boolean;
  /**
   * A mensagem, quando `genero` é `'mensagem'`.
   *
   * Ela entra na MESMA coluna das ligações e das mudanças de etapa porque a
   * ligação de terça e o WhatsApp que a confirmou vinte minutos depois são a
   * mesma conversa. Separar em abas apagaria a causa — que é a razão pela qual
   * esta coluna nasceu cronológica ascendente, e não como pilha de auditoria.
   */
  mensagem: MensagemDoFio | null;
};

/** Eventos de um mesmo dia, para o separador de data da coluna. */
export type DiaDaLinha = {
  /** `aaaa-mm-dd` no fuso de Natal. */
  chave: string;
  /** ISO do primeiro evento do dia, para o separador formatar a data. */
  em: string;
  eventos: EventoDaLinha[];
};

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

/**
 * Recorte por quanto tempo faz que ninguém fala com o parceiro. São faixas, e não
 * um campo de número: em campo a pergunta é "quem está esfriando?", nunca "quem
 * está com exatamente 9 dias?".
 */
export type JanelaSemContato = 'qualquer' | 'hoje' | 'ate3' | 'mais7' | 'mais14' | 'nunca';

export const JANELAS_EM_ORDEM = [
  'hoje',
  'ate3',
  'mais7',
  'mais14',
  'nunca',
] as const satisfies readonly Exclude<JanelaSemContato, 'qualquer'>[];

export const ROTULO_JANELA: Record<JanelaSemContato, string> = {
  qualquer: 'Tempo sem contato',
  hoje: 'Falei hoje',
  ate3: 'Até 3 dias',
  mais7: 'Mais de 7 dias',
  mais14: 'Mais de 14 dias',
  nunca: 'Nunca falei',
};

/**
 * As duas listas da esquerda.
 *
 * `conversas` é o inbox por parceiro; `aprovar` é a fila do ADR-05 — os rascunhos
 * que a IA escreveu e ninguém leu ainda, de todos os parceiros juntos. São duas
 * perguntas diferentes ("com quem eu falo agora?" e "o que está esperando por
 * mim?") e uma lista só não responde as duas: a fila de aprovação some no meio de
 * cem parceiros ordenados por recência, que é exatamente como um rascunho expira
 * sem ninguém ver.
 *
 * `fora` é a terceira pergunta ("quem escreveu e não é ficha?"): a conversa de um número
 * que não está na base nasce sem organização, e a lista por parceiro não tem onde pô-la.
 */
/**
 * `responderam` é o "funil de respostas" que o Rafael pediu em 28/09/2026, e
 * ele NÃO é um funil: é a lista de quem escreveu e está esperando resposta,
 * ordenada por quem espera há mais tempo. A etapa do funil continua sendo a
 * `respondeu`, que `app.wa_resposta_no_funil` já carimba sozinha na primeira
 * resposta. Uma fila e uma etapa respondem perguntas diferentes: "quem eu
 * atendo agora?" e "onde este negócio está?".
 */
/**
 * `automaticas` (28/09/2026) não é uma quinta lista de conversas: é o que o CRM
 * mandou SOZINHO, por mensagem e não por fio. Mora aqui, e não em Relatórios,
 * porque a pergunta do Rafael é diária e toda linha tem uma ação — abrir e
 * assumir. Relatórios é o grupo "Controle", de coisa semanal, e Ajustes é só de
 * admin e gestor, enquanto quem precisa flagrar "o robô falou e ninguém
 * assumiu" é quem atende, inclusive sdr.
 *
 * Fica POR ÚLTIMO na lista de propósito: a ordem das abas é memória de mão, e
 * uma aba nova no meio move as quatro que o time já sabe onde estão.
 */
/**
 * AS ABAS DEPOIS DO PIVÔ (06/10/2026).
 *
 * Saíram `responderam` e `aprovar`. A fila de aprovação era o lugar onde a IA
 * propunha o texto e uma pessoa decidia; a decisão foi "a IA não vai me dizer o
 * que escreve", e sem rascunho não há o que aprovar. A fila de quem respondeu
 * saiu junto: quem espera resposta já vem primeiro na própria lista, com a marca
 * "Nova". Endereço antigo com `?aba=responderam` ou `?aba=aprovar` cai em
 * "Conversas".
 *
 * Entrou `consultoria`: quem FECHOU com a gente. É o pós-venda — a conversa
 * deixa de ser captação e passa a ser acompanhamento —, e por isso sai da lista
 * de Conversas e mora aqui (`ItemConversa.fechou`).
 */
export type AbaDaEsquerda =
  'conversas' | 'consultoria' | 'fora' | 'automaticas' | 'grupos' | 'lotes' | 'instagram';

/**
 * `grupos` entrou em 27/10/2026: a aba dos grupos de WhatsApp (`components/grupos`).
 * `lotes` entrou em 03/12/2026, no lugar de `grupos` onde `lotesDeClientes` está
 * ligado (Imova): os lotes de clientes (`components/lotes-de-clientes/nas-conversas`).
 * `instagram` entrou em 28/12/2026, onde `directDoInstagram` está ligado (Imova): o
 * direct da empresa (`components/instagram`).
 */
const ABAS: readonly AbaDaEsquerda[] = [
  'conversas',
  'consultoria',
  'fora',
  'automaticas',
  'grupos',
  'lotes',
  'instagram',
];

export function ehAbaDaEsquerda(v: string): v is AbaDaEsquerda {
  return (ABAS as readonly string[]).includes(v);
}

export type FiltrosConversas = {
  /** Texto livre sobre o nome, a categoria e o bairro do parceiro. */
  q: string;
  /** Dono do negócio ou quem registrou alguma interação (`profiles.id`). */
  responsavelId: string | null;
  /**
   * Quem ATENDE o fio de WhatsApp (`conversations.assignee_id`), e só isso.
   *
   * Existe separado de `responsavelId` porque as duas perguntas são diferentes e
   * a mistura escondia a resposta. "Responsável" é largo de propósito — dono do
   * negócio, quem atende, quem registrou qualquer contato — e responde "o que é
   * meu?". Este responde "quem está FALANDO com este parceiro agora?", que é a
   * pergunta de quem coordena um time: ver só o que a Heloísa atende, sem as
   * fichas que ela apenas tocou uma vez em agosto.
   */
  atendenteId: string | null;
  /**
   * De quem a lista mostra as conversas (Fase 1, 21/09/2026): as que EU atendo,
   * as dos MEUS SETORES, ou todas. Fica fora do contador de "Filtros" porque é
   * a pergunta de todo começo de turno, e mora num seletor próprio, à vista.
   */
  escopo: EscopoDaLista;
  canal: Channel | null;
  janela: JanelaSemContato;
  /**
   * Mostrar as arquivadas (29/09/2026). Fora do contador de "Filtros" e falso
   * por padrão: arquivar existe para tirar da frente, e um recorte que a pessoa
   * precisa lembrar de desligar não tira nada da frente.
   */
  arquivadas: boolean;
  /**
   * SÓ AS CONCLUÍDAS (03/11/2026; nas duas empresas desde 04/11). Diferente de
   * `arquivadas`, que junta as arquivadas às abertas: aqui a lista vira a gaveta
   * das conversas encerradas, e só elas aparecem. É por onde se acha a conversa
   * de três meses atrás sem ela poluir a lista de todo dia. Só existe onde o
   * módulo `concluirConversa` está ligado; desligado, o endereço é ignorado e
   * fica o "Ver arquivadas".
   */
  concluidas: boolean;
  /**
   * A ordem da lista (29/10/2026): a de sempre (por ler, depois quem falou por
   * último) ou "Mais interessados", pela etiqueta de atitude do cliente. Não é
   * recorte: ninguém some da lista, só muda de lugar. Só aparece onde a atitude
   * está ligada (`atitude-dados.ts`).
   */
  ordem: OrdemDaLista;
  /**
   * O CANAL DE CHEGADA (06/11/2026, só Imova): por onde a pessoa ficou sabendo da
   * empresa — Placa, Anúncios, Redes sociais, Outros ou Não identificado. É
   * outra pergunta que `canal` (o meio da interação: WhatsApp, ligação), por isso
   * outro campo. Conversa sem chegada (aberta por nós) não entra em canal nenhum.
   * Só existe onde o módulo `canalDeChegada` está ligado; fora dele, o endereço é
   * ignorado.
   */
  chegada: CanalDeChegada | null;
};

export type OrdemDaLista = 'recentes' | 'interesse';

/** Minhas · Meu setor · Todas. */
export type EscopoDaLista = 'minhas' | 'setor' | 'todas';
export const ESCOPOS: readonly { id: EscopoDaLista; rotulo: string }[] = [
  { id: 'minhas', rotulo: 'Minhas' },
  { id: 'setor', rotulo: 'Meu setor' },
  { id: 'todas', rotulo: 'Todas' },
];

/**
 * Com que recorte a tela de Conversas ABRE (02/10/2026).
 *
 * Abria sempre em "Todas". Janio: "quero que quando a gente abra a aba de
 * conversa a inicialização padrão seja no campo 'Minhas' [...] toda vez que
 * alguém vai abrir a aba de conversa seja redirecionado para o campo de
 * conversas dela por padrão". Quem atende começa pelo que é seu.
 *
 * Leitura e financeiro não atendem conversa nenhuma (espelho de
 * `app.can_write()`): para eles "Minhas" seria uma lista vazia para sempre, e
 * a tela continua abrindo em "Todas".
 *
 * Isto é o padrão da ENTRADA, não um filtro que prende: o endereço guarda a
 * escolha (`?ver=todas`), e "Limpar filtros" continua levando a "Todas"
 * (`FILTROS_VAZIOS`), que é o que "sem filtro nenhum" quer dizer.
 */
const PAPEIS_QUE_ATENDEM: readonly AppRole[] = ['admin', 'gestor', 'sdr', 'embaixador'];

export function escopoInicialDe(papel: AppRole): EscopoDaLista {
  return PAPEIS_QUE_ATENDEM.includes(papel) ? 'minhas' : 'todas';
}

export const FILTROS_VAZIOS: FiltrosConversas = {
  q: '',
  responsavelId: null,
  atendenteId: null,
  escopo: 'todas',
  canal: null,
  janela: 'qualquer',
  arquivadas: false,
  concluidas: false,
  ordem: 'recentes',
  chegada: null,
};

/** Há algum recorte ligado? Separa "a base está vazia" de "o filtro não achou nada". */
export function temRecorte(f: FiltrosConversas): boolean {
  return (
    f.q.trim() !== '' ||
    f.responsavelId !== null ||
    f.atendenteId !== null ||
    f.escopo !== 'todas' ||
    f.canal !== null ||
    f.chegada !== null ||
    f.janela !== 'qualquer' ||
    // "Mostrar arquivadas" É um recorte: sem ele aqui, a tela diria "a base está
    // vazia" quando na verdade só não há nada ARQUIVADO para mostrar.
    f.arquivadas ||
    f.concluidas
  );
}

/** Quantos filtros de lista (fora a busca) estão ligados: alimenta o contador. */
export function contarFiltros(f: FiltrosConversas): number {
  return [
    f.responsavelId,
    f.atendenteId,
    f.canal,
    f.chegada,
    f.janela === 'qualquer' ? null : f.janela,
  ].filter((v) => v !== null).length;
}

// ---------------------------------------------------------------------------
// Estado na URL (`?org=…&q=…&responsavel=…&canal=…&janela=…`)
// ---------------------------------------------------------------------------

function ehJanela(v: string): v is JanelaSemContato {
  return v in ROTULO_JANELA;
}

/** `?chegada=placa`, só onde o canal de chegada existe. */
function chegadaDaUrl(v: string): CanalDeChegada | null {
  if (!EMPRESA.modulos.canalDeChegada) return null;
  return (CANAIS_DE_CHEGADA as readonly string[]).includes(v) ? (v as CanalDeChegada) : null;
}

/**
 * Lê o recorte, a aba e a conversa aberta da query string (de `searchParams`).
 * `escopoPadrao` é o recorte de quem chega sem `?ver=` (`escopoInicialDe`).
 */
export function estadoDaUrl(
  params: Record<string, string | string[] | undefined>,
  escopoPadrao: EscopoDaLista = 'todas',
): {
  filtros: FiltrosConversas;
  organizacaoId: string | null;
  aba: AbaDaEsquerda;
  /** A conversa de quem não é ficha (`?cliente=<id da conversa>`). */
  clienteId: string | null;
  /** O número da ficha em foco (`?org=…&conversa=<id da conversa>`, 15/12/2026). */
  conversaDaFichaId: string | null;
} {
  const texto = (chave: string): string => {
    const v = params[chave];
    return typeof v === 'string' ? v : '';
  };

  const canal = texto('canal');
  const janela = texto('janela');

  return {
    filtros: {
      ...FILTROS_VAZIOS,
      q: texto('q'),
      responsavelId: texto('responsavel') || null,
      atendenteId: texto('atendente') || null,
      escopo: ESCOPOS.some((e) => e.id === texto('ver'))
        ? (texto('ver') as EscopoDaLista)
        : escopoPadrao,
      canal: ehCanal(canal) ? canal : null,
      janela: ehJanela(janela) ? janela : 'qualquer',
      arquivadas: texto('arquivadas') === '1',
      concluidas: EMPRESA.modulos.concluirConversa && texto('concluidas') === '1',
      // Só a Imova tem a ordem por interesse: na KOMUNE o parâmetro é ignorado.
      ordem:
        EMPRESA.modulos.atitudeDoCliente && texto('ordem') === 'interesse'
          ? 'interesse'
          : 'recentes',
      chegada: chegadaDaUrl(texto('chegada')),
    },
    organizacaoId: texto('org') || null,
    aba: ehAbaDaEsquerda(texto('aba')) ? (texto('aba') as AbaDaEsquerda) : 'conversas',
    clienteId: texto('cliente') || null,
    conversaDaFichaId: (texto('org') && texto('conversa')) || null,
  };
}

/** Escreve o recorte, a aba e a conversa aberta na query string, omitindo o padrão. */
export function urlDoEstado(
  f: FiltrosConversas,
  organizacaoId: string | null,
  aba: AbaDaEsquerda = 'conversas',
  /** Quem não é ficha não tem `org`: o endereço carrega a conversa dele. */
  clienteId: string | null = null,
  /** O recorte que a leitura assume sem `?ver=`: é ele que o endereço omite. */
  escopoPadrao: EscopoDaLista = 'todas',
  /** O número da ficha em foco, quando foi pedido (15/12/2026): só com `org`. */
  conversaDaFichaId: string | null = null,
): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.responsavelId) p.set('responsavel', f.responsavelId);
  if (f.atendenteId) p.set('atendente', f.atendenteId);
  if (f.escopo !== escopoPadrao) p.set('ver', f.escopo);
  if (f.canal) p.set('canal', f.canal);
  if (f.chegada) p.set('chegada', f.chegada);
  if (f.janela !== 'qualquer') p.set('janela', f.janela);
  if (f.arquivadas) p.set('arquivadas', '1');
  if (f.concluidas) p.set('concluidas', '1');
  if (f.ordem === 'interesse') p.set('ordem', 'interesse');
  if (aba !== 'conversas') p.set('aba', aba);
  if (organizacaoId) {
    p.set('org', organizacaoId);
    if (conversaDaFichaId) p.set('conversa', conversaDaFichaId);
  } else if (clienteId) p.set('cliente', clienteId);
  const busca = p.toString();
  return busca ? `?${busca}` : '';
}

// ===========================================================================
// AS MENSAGENS (migração 20260905000200; RF-CON-03 a RF-CON-06, RF-CON-22)
// ===========================================================================
//
// O aviso que esta tela carregava desde o D5 — "as mensagens de WhatsApp ainda
// não chegam aqui" — vencia por uma razão simples: não existia tabela. Agora
// existe (`conversations`, `messages`, `message_drafts`), e o que continua não
// existindo é o LADO DE FORA: número aprovado na Meta, modelo aprovado, e o
// worker de envio, que existe mas está parado — sem número nem token da Meta.
//
// A diferença importa para o texto da tela. Antes era "não há onde guardar";
// agora é "há onde guardar, e o que sai daqui fica na fila". O aviso mudou de
// frase por isso, e os números dele saem do banco (ver `dependenciasDaMeta`),
// não de um parágrafo escrito à mão que envelhece calado.

/** `app.msg_status` em pt-BR — o estado de entrega, na palavra da pessoa. */
export const ROTULO_ENTREGA: Record<MsgStatus, string> = {
  queued: 'na fila',
  sent: 'enviada',
  delivered: 'entregue',
  read: 'lida',
  failed: 'não saiu',
  received: 'recebida',
};

/** `app.msg_type` em pt-BR. */
export const ROTULO_TIPO_MENSAGEM: Record<MsgType, string> = {
  text: 'Texto',
  audio: 'Áudio',
  image: 'Imagem',
  video: 'Vídeo',
  document: 'Documento',
  template: 'Modelo aprovado',
  interactive: 'Botões',
  reaction: 'Reação',
  system: 'Aviso do WhatsApp',
  location: 'Localização',
  contacts: 'Cartão de contato',
};

/**
 * O que dizer de uma mensagem que chegou sem texto e sem arquivo a mostrar.
 *
 * Até 07/10/2026 a tela escrevia "<tipo> sem arquivo guardado: o CRM não baixou
 * esta mídia da Meta" para TODO tipo que não fosse texto — e o tipo mais comum
 * nessa situação era "Aviso do WhatsApp", que não é mídia nenhuma: era a
 * figurinha (hoje baixada como foto) ou o que a Meta simplesmente não entrega
 * à API. O Rafael viu quatro seguidas e perguntou o que não estava carregando.
 *
 * A frase diz o que chegou e, quando há, o que fazer. Texto e modelo sem corpo
 * continuam sendo o caso da retenção de 12 meses (PRD §10.6).
 */
export function avisoSemConteudo(mensagem: Pick<MensagemDoFio, 'tipo' | 'tipoNaMeta'>): string {
  if (mensagem.tipo === 'text' || mensagem.tipo === 'template') {
    return 'O texto desta mensagem foi apagado pela retenção de 12 meses; a linha fica como registro.';
  }
  if (mensagem.tipo === 'reaction') return 'Reação sem emoji: a pessoa tirou a reação.';
  if (mensagem.tipo === 'interactive') return 'Resposta a botões, sem o texto da opção.';
  // Localização e cartão com tipo próprio (27/10/2026), mas de ANTES de o CRM
  // guardar o conteúdo: a migração deu o nome certo às linhas antigas, e o
  // ponto e o número delas nunca foram guardados.
  if (mensagem.tipo === 'location') {
    return 'Localização compartilhada antes de o CRM guardar o mapa. Se precisar, peça o endereço por escrito.';
  }
  if (mensagem.tipo === 'contacts') {
    return 'Cartão de contato compartilhado antes de o CRM guardar o cartão. Se precisar, peça o nome e o número por escrito.';
  }

  switch (mensagem.tipoNaMeta) {
    case 'unsupported':
      return 'Mensagem que a Meta não entrega ao CRM: ela só abre no celular (visualização única, enquete, evento ou mensagem editada). Se precisar do conteúdo, peça para a pessoa mandar de novo como foto, vídeo ou texto.';
    case 'location':
      return 'Localização compartilhada. O CRM ainda não mostra o mapa: se precisar, peça o endereço por escrito.';
    case 'contacts':
      return 'Cartão de contato compartilhado. O CRM ainda não mostra o cartão: se precisar, peça o nome e o número por escrito.';
    case 'sticker':
      return 'Figurinha.';
    case null:
    case undefined:
      return 'Mensagem sem conteúdo que o CRM saiba mostrar. O que a Meta mandou não trazia texto nem arquivo.';
    default:
      return `Mensagem do tipo "${mensagem.tipoNaMeta}", que o CRM ainda não sabe mostrar.`;
  }
}

/** `messages.origin`: quem pediu esta linha. */
export type OrigemDaMensagem = 'crm' | 'echo' | 'import';

export const ROTULO_ORIGEM: Record<OrigemDaMensagem, string> = {
  crm: 'pelo Tríade',
  echo: 'pelo celular',
  import: 'carga histórica',
};

/** `message_drafts.kind`: para que serve o rascunho (vocabulário do R08 e do R13). */
export type TipoDeRascunho =
  'followup_ligacao' | 'resposta' | 'objecao' | 'onboarding' | 'reativacao' | 'outro';

export const ROTULO_TIPO_RASCUNHO: Record<TipoDeRascunho, string> = {
  followup_ligacao: 'Follow-up de ligação',
  resposta: 'Resposta',
  objecao: 'Objeção',
  onboarding: 'Onboarding',
  reativacao: 'Reativação',
  outro: 'Outro',
};

/** `message_drafts.status`. */
export type EstadoDoRascunho = 'pendente' | 'aprovado' | 'enviado' | 'descartado' | 'expirado';

/** `conversations.status`. */
export type EstadoDoFio = 'aguardando_nos' | 'aguardando_parceiro' | 'robo' | 'resolvida';

export const ROTULO_ESTADO_DO_FIO: Record<EstadoDoFio, string> = {
  aguardando_nos: 'esperando a gente',
  aguardando_parceiro: 'esperando o parceiro',
  robo: 'com o robô',
  resolvida: 'resolvida',
};

/**
 * Uma mensagem, do jeito que a tela precisa dela.
 *
 * `entregaDetalhe` não é decoração: "na fila" sem dizer que a fila não anda
 * enquanto a Meta não aprovar o número é a mesma mentira que esta tela vinha
 * evitando desde o primeiro dia, só que mais difícil de perceber.
 */
export type MensagemDoFio = {
  id: string;
  fioId: string;
  em: string;
  entrada: boolean;
  tipo: MsgType;
  status: MsgStatus;
  texto: string | null;
  /** Caminho do arquivo no Storage privado; `null` enquanto ninguém baixou a mídia. */
  midiaCaminho: string | null;
  midiaTipo: string | null;
  /**
   * O tipo como a Meta o mandou, quando o CRM gravou outro (`messages.tipo_na_meta`,
   * 07/10/2026): "sticker" numa `image`, "unsupported" ou "location" num `system`.
   * É o que deixa a tela dizer o que chegou em vez de "mídia não baixada".
   */
  tipoNaMeta: string | null;
  /** Transcrição de máquina (faster-whisper local, RF-CON-27). Nunca conferida por gente. */
  transcricao: string | null;
  autorTipo: AutorTipo;
  autor: string | null;
  /** Quem aprovou o texto, quando foi a IA que redigiu (ADR-05). */
  aprovadoPor: string | null;
  origem: OrigemDaMensagem;
  /** Saiu com a janela de 24 h fechada: é o que a Meta cobra como modelo. */
  iniciadaPelaEmpresa: boolean;
  primeiroContato: boolean;
  confirmacaoDeOptout: boolean;
  porModelo: boolean;
  erroCodigo: string | null;
  erroDetalhe: string | null;
  enviadaEm: string | null;
  entregueEm: string | null;
  lidaEm: string | null;
  falhouEm: string | null;
  /** Quando a linha entrou no banco (a fila, para o que saiu). */
  criadaEm: string;

  // --- O WhatsApp completo (27/10/2026) -----------------------------------
  /** O id da Meta (`wamid`). Sem ele não há como reagir nem citar do lado de lá. */
  waId: string | null;
  respondeA: string | null;
  respondeAWamid: string | null;
  reageA: string | null;
  reageAWamid: string | null;
  /** Esta mensagem é a correção (o "editar" possível) de outra. */
  corrigeA: string | null;
  encaminhada: boolean;
  conteudo: ConteudoLido;
  /** O nome do documento ("cardapio.pdf"), que é o que o contato vê. */
  midiaNome: string | null;
  /** Apagada NO CRM: a linha fica, o contato continua vendo. */
  apagadaEm: string | null;
  apagadaPor: string | null;
  /** Cancelada na fila, antes de sair (`error_code = 'cancelada'`). */
  cancelada: boolean;
  apagadaPeloContatoEm: string | null;
  editadaPeloContatoEm: string | null;
  /** A mensagem de voz foi ouvida (recibo `played`). */
  ouvidaEm: string | null;

  // --- O que só o fio inteiro sabe (`completarFio`) -----------------------
  /** A última reação de cada lado; `null` quando não há (ou foi tirada). */
  reacoes: Reacoes;
  /** O trecho da mensagem que esta responde, quando responde a alguma. */
  citada: Citada | null;
  /** O id da correção que saiu para esta mensagem. */
  corrigidaPor: string | null;
};

/** Uma reação: o emoji, e se ainda está na fila (só a nossa pode estar). */
export type Reacao = { emoji: string; naFila: boolean; quem: string | null };

/** WhatsApp mostra uma reação por pessoa; aqui, uma do time e uma do contato. */
export type Reacoes = { nossa: Reacao | null; deles: Reacao | null };

/** O que o balão mostra da mensagem citada. `id` nulo: ela não está no CRM. */
export type Citada = {
  id: string | null;
  entrada: boolean;
  autor: string | null;
  resumo: string;
};

/** Um motivo do validador determinístico de promessas (RF-CON-24). */
export type MotivoDoValidador = {
  codigo: string;
  trecho: string;
  explicacao: string;
};

/** O veredito do validador, como ele saiu de `packages/prompts`. */
export type VereditoDoValidador = {
  situacao: 'aprovado' | 'substituido' | 'bloqueado' | 'sem_registro';
  motivos: MotivoDoValidador[];
  /** Para onde o texto cai quando bloqueia: texto fixo do segmento, ou uma pessoa. */
  queda: 'texto_fixo' | 'humano' | null;
};

/** O rascunho da IA à espera de uma pessoa (ADR-05, RF-CON-22). */
export type RascunhoDaIa = {
  id: string;
  organizacaoId: string;
  fioId: string | null;
  tipo: TipoDeRascunho;
  estado: EstadoDoRascunho;
  /** Imutável: é o que a IA escreveu, e é contra ele que se mede a edição. */
  proposto: string;
  final: string | null;
  foiEditado: boolean;
  /** Ids de fatos da base de conhecimento que o texto diz estar usando. */
  afirmacoes: string[];
  validador: VereditoDoValidador;
  promptVersao: string | null;
  criadoEm: string;
  expiraEm: string;
  revisadoPor: string | null;
  revisadoEm: string | null;
  motivoDoDescarte: string | null;
};

/**
 * A janela de 24 h da Meta (R04 §2.1), que é o que decide se dá para responder
 * livremente ou só por modelo aprovado.
 *
 * Três situações, e a terceira não é um detalhe: com quem nunca escreveu para a
 * gente NÃO EXISTE janela — nada de "fechada há muito tempo". Dizer "fechada"
 * ali seria sugerir que um dia ela esteve aberta.
 */
export type EstadoDaJanela =
  | { situacao: 'aberta'; expiraEm: string; restanteMin: number }
  | { situacao: 'fechada'; expirouEm: string; fechadaHaMin: number }
  | { situacao: 'nunca' };

/** O fio de conversa (uma linha de `conversations`), do jeito que a tela usa. */
export type FioDaConversa = {
  id: string;
  organizacaoId: string | null;
  canal: Channel;
  /** Número do parceiro, em E.164. Vem cru do banco: o inbox não mascara o fio. */
  telefoneParceiro: string;
  /**
   * O nome que a pessoa pôs no PRÓPRIO WhatsApp, como a Meta o manda em toda
   * mensagem recebida (`contacts[].profile.name`). Não é o nome da ficha: é como
   * ela se chama. Serve de nome de exibição quando a ficha ainda não tem um
   * (ver `nomeExibido` em `formatos.ts`).
   */
  nomeDoPerfil: string | null;
  /**
   * Quando alguém tirou esta conversa da lista (29/09/2026), ou null.
   *
   * Arquivar NÃO apaga: o fio inteiro continua, e mensagem nova do parceiro
   * desarquiva sozinha (gatilho `messages_desarquiva`). Rafael escolheu isto
   * quando pediu "apagar o chat" e eu perguntei entre sumir da lista e apagar
   * do banco.
   */
  arquivadaEm: string | null;
  /**
   * O nome de quem arquivou (concluiu, na Imova), ou null. A faixa da conversa
   * concluída diz quem foi, para quem abrir saber a quem perguntar (03/11/2026).
   */
  arquivadaPor: string | null;
  /**
   * Concluída sem pessoa: na Imova, é o Corretor (a IA) que concluiu, uma hora depois de o
   * cliente só encerrar sem nada pendente (07/12/2026, `app.corretor_concluir`). A faixa diz
   * "pelo Corretor". Toda conclusão pelo botão grava quem foi.
   */
  concluidaSemPessoa: boolean;
  /** O número da KOMUNE que fala neste fio (RF-CON-01). */
  numeroDaEmpresa: string;
  responsavelId: string;
  responsavel: string | null;
  /** O setor da conversa (Fase 1). `null` só em fio anterior à migração. */
  setorId: number | null;
  estado: EstadoDoFio;
  roboPausado: boolean;
  naoLidas: number;
  ultimaEm: string | null;
  ultimaEntradaEm: string | null;
  /** A última vez que NÓS falamos. É ela que diz se a última palavra foi do parceiro. */
  ultimaSaidaEm: string | null;
  janelaExpiraEm: string | null;
  /**
   * Bloqueada no CRM (27/10/2026): nada sai para o número. O bloqueio na Meta é
   * pedido ao worker e pode falhar — ela só bloqueia quem escreveu nas últimas
   * 24 h —, e `bloqueioErro` diz o porquê.
   */
  bloqueadaEm: string | null;
  bloqueadaPor: string | null;
  bloqueioNaMeta: 'pedido' | 'feito' | 'falhou' | null;
  bloqueioErro: string | null;
  /** O que a IA entendeu da última mensagem recebida (uma das 25 intenções do R08). */
  intencao: string | null;
  confianca: number | null;
  resumo: string | null;
};

/**
 * O que ainda depende da Meta, medido no banco em vez de escrito à mão.
 *
 * Um parágrafo fixo dizendo "faltam os modelos" continua na tela depois de os
 * modelos serem aprovados, e ninguém percebe. Estes três números mudam sozinhos
 * no dia em que a Meta responder.
 */
export type DependenciasDaMeta = {
  /** `app_settings.whatsapp.envio.numero_padrao`: sem ele, nenhum fio nasce. */
  numeroConfigurado: boolean;
  modelosAprovados: number;
  modelosAguardando: number;
  /** Mensagens paradas em `queued`, esperando o worker rodar. */
  naFila: number;
  /**
   * O ponto que o worker-wa bate em `worker_heartbeats`.
   *
   * É a única parte desta caixa que não é configuração e sim SINAL DE VIDA: um
   * worker parado explica a fila que não anda melhor do que qualquer frase, e
   * explica sem que ninguém precise manter a frase atualizada. `nunca` é o
   * estado de quem nunca subiu nesta base.
   */
  worker: { estado: 'ok' | 'degradado' | 'parado' | 'nunca'; ultimaBatidaEm: string | null };
};
