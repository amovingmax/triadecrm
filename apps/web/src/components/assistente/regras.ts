import type { ConversaNaTela } from './loja';

/** O que a tela do Assistente Imova decide sem falar com o banco (testado em `regras.test.ts`). */

export type LeadDoCartao = {
  readonly id: string;
  readonly nome: string;
  readonly telefone: string | null;
  readonly temperatura: 'quente' | 'morno' | 'frio' | null;
  readonly imovel: string | null;
  /** Até quando dá para mandar texto livre. Nulo = janela de 24 h fechada. */
  readonly janela_ate: string | null;
  readonly ultima_do_cliente: string | null;
  readonly ultima_nossa: string | null;
  readonly ia_atende: boolean;
  /** Pediu para sair, bloqueado: por que não recebe mensagem. */
  readonly nao_pode: string | null;
  /** Já mandamos nas últimas 72 h e ele não respondeu. */
  readonly ja_chamado: boolean;
  readonly porque?: string | null;
};

export type SituacaoDaMensagem =
  | 'rascunho'
  | 'enviada'
  | 'guardada'
  | 'cancelada'
  | 'substituida'
  | 'pediu_para_sair'
  | 'time_ja_respondeu'
  | 'venceu';

export type MensagemDoCartao = {
  readonly id: string;
  readonly texto: string;
  readonly situacao: SituacaoDaMensagem;
  /** Quem segue a conversa depois do envio. */
  readonly como: 'ia' | 'admin' | null;
  readonly decidida_em: string | null;
  readonly modelo_em: string | null;
  readonly lead: LeadDoCartao;
  /** O que o cliente escreveu depois que a IA leu a conversa. */
  readonly nova: string | null;
};

type Base = { readonly id: number; readonly criado_em: string; readonly texto: string | null };
export type ItemPedido = Base & {
  readonly tipo: 'pedido';
  readonly situacao: 'na_fila' | 'pensando' | 'pronto' | 'falhou';
  readonly motivo: string | null;
  /** O que a IA foi fazendo, na ordem: "Leu a conversa com Marina Costa". */
  readonly passos: readonly string[];
};
export type ItemFala = Base & { readonly tipo: 'fala' };
export type ItemLeads = Base & {
  readonly tipo: 'escolha' | 'lista';
  readonly leads: readonly LeadDoCartao[];
};
export type ItemMensagem = Base & {
  readonly tipo: 'mensagem';
  readonly avisos: readonly string[];
  readonly mensagem: MensagemDoCartao;
};
/** O que a IA preparou e só o admin executa: visita, etapa, caderno, preço, lote. */
export type AcaoDoCartao = {
  readonly id: string;
  readonly acao: 'visita' | 'etapa' | 'nota' | 'preco' | 'lote';
  readonly situacao: 'proposta' | 'feita' | 'cancelada' | 'substituida';
  readonly decidida_em: string | null;
  /** O que aconteceu, escrito pelo banco ("Visita marcada na Agenda."). */
  readonly feito: string | null;
  /** O cartão inteiro, montado pelo banco com os mesmos dados que ele vai usar. */
  readonly resumo: {
    readonly titulo: string;
    readonly botao: string;
    readonly linhas: readonly { readonly r: string; readonly v: string }[];
    readonly texto?: string | null;
    /** O texto que `texto` substitui. */
    readonly antes?: string | null;
    readonly obs?: string | null;
    /** O texto vai para o cliente: aparece como balão do WhatsApp. */
    readonly balao?: boolean;
  };
};
export type ItemAcao = Base & { readonly tipo: 'acao'; readonly acao: AcaoDoCartao };
export type ItemDoChat = ItemPedido | ItemFala | ItemLeads | ItemMensagem | ItemAcao;

export type ChatAberto = {
  readonly id: string;
  readonly titulo: string;
  readonly itens: readonly ItemDoChat[];
  /** O cumprimento aprovado na Meta para esta hora, ou nulo. */
  readonly cumprimento: string | null;
};
export type ChatNaLista = {
  readonly id: string;
  readonly titulo: string;
  readonly mexida_em: string;
};

export type JeitoDeEnviar = 'agora' | 'guardar' | 'modelo';

/** O mesmo limite do banco (`assistente_mensagem_enviar`). */
export const TETO_DA_MENSAGEM = 1000;
/** O mesmo limite do banco (`assistente_pedir`). */
export const TETO_DO_PEDIDO = 2000;

const FUSO = 'America/Fortaleza';
const DIA = 24 * 60 * 60 * 1000;

const diaDe = (quando: number): string =>
  new Date(quando).toLocaleDateString('en-CA', { timeZone: FUSO });

/** "Hoje", "Ontem", "28 de dezembro". */
export function nomeDoDia(iso: string, agora = Date.now()): string {
  const dia = diaDe(Date.parse(iso));
  if (dia === diaDe(agora)) return 'Hoje';
  if (dia === diaDe(agora - DIA)) return 'Ontem';
  return new Date(iso).toLocaleDateString('pt-BR', {
    timeZone: FUSO,
    day: 'numeric',
    month: 'long',
  });
}

/** As conversas anteriores, em grupos por dia, na ordem em que vieram. */
export function porDia(
  chats: readonly ChatNaLista[],
  agora = Date.now(),
): { dia: string; chats: ChatNaLista[] }[] {
  const grupos: { dia: string; chats: ChatNaLista[] }[] = [];
  for (const chat of chats) {
    const dia = nomeDoDia(chat.mexida_em, agora);
    const ultimo = grupos.at(-1);
    if (ultimo?.dia === dia) ultimo.chats.push(chat);
    else grupos.push({ dia, chats: [chat] });
  }
  return grupos;
}

/** "às 11h44" hoje; "ontem às 11h44"; "em 28 de dezembro às 11h44". */
export function quandoFoi(iso: string, agora = Date.now()): string {
  const hora = new Date(iso)
    .toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })
    .replace(':', 'h');
  const dia = nomeDoDia(iso, agora);
  if (dia === 'Hoje') return `às ${hora}`;
  return dia === 'Ontem' ? `ontem às ${hora}` : `em ${dia} às ${hora}`;
}

export const primeiroNome = (nome: string): string => nome.trim().split(/\s+/)[0] ?? nome;

/** O pedido que ainda espera a resposta, se houver. */
export function pedidoEmCurso(itens: readonly ItemDoChat[]): ItemPedido | null {
  const ultimo = itens.findLast((i): i is ItemPedido => i.tipo === 'pedido');
  return ultimo && (ultimo.situacao === 'na_fila' || ultimo.situacao === 'pensando')
    ? ultimo
    : null;
}

/** O cartão que ainda espera o toque da pessoa. */
const semDecisao = (i: ItemDoChat): boolean =>
  (i.tipo === 'mensagem' && i.mensagem.situacao === 'rascunho') ||
  (i.tipo === 'acao' && i.acao.situacao === 'proposta');

/** O chat espera a pessoa decidir alguma coisa: não é hora de sugerir o próximo passo. */
export function esperaDecisao(itens: readonly ItemDoChat[]): boolean {
  const n = itens.findLastIndex((i) => i.tipo === 'pedido');
  const pedido = itens[n];
  if (pedido?.tipo === 'pedido' && pedido.situacao !== 'pronto') return true;
  return itens.slice(n + 1).some((i) => i.tipo === 'escolha' || semDecisao(i));
}

/** Quantos cartões a pessoa já decidiu: mudou, a tela mostra o que aconteceu. */
export const quantasDecididas = (itens: readonly ItemDoChat[]): number =>
  itens.filter((i) => (i.tipo === 'mensagem' || i.tipo === 'acao') && !semDecisao(i)).length;

/** Lista maior que isto começa cortada, com "Ver todos". */
export const LEADS_A_VISTA = 8;

/** De quanto em quanto tempo reler o chat aberto, em ms. `false` = não reler. */
export function relerEm(itens: readonly ItemDoChat[]): number | false {
  if (pedidoEmCurso(itens)) return 1000;
  // O cliente pode escrever enquanto o rascunho espera, e a guardada sai sozinha.
  const viva = itens.some(
    (i) =>
      i.tipo === 'mensagem' &&
      (i.mensagem.situacao === 'rascunho' || i.mensagem.situacao === 'guardada'),
  );
  return viva ? 15_000 : false;
}

export function janelaAberta(lead: LeadDoCartao, agora = Date.now()): boolean {
  return lead.janela_ate !== null && Date.parse(lead.janela_ate) > agora;
}

/** O que falta para poder chamar com o modelo. Nulo = pode. */
export function porqueNaoChamar(lead: LeadDoCartao, cumprimento: string | null): string | null {
  if (lead.ja_chamado) {
    return `Já mandamos mensagem nos últimos 3 dias e ${primeiroNome(lead.nome)} não respondeu.`;
  }
  return cumprimento === null ? 'Nenhum cumprimento aprovado pela Meta para esta hora.' : null;
}

/** A palavra ao lado do cartão resolvido. */
export const SELO: Record<Exclude<SituacaoDaMensagem, 'rascunho'>, string> = {
  enviada: 'Enviada',
  guardada: 'Guardada',
  cancelada: 'Cancelada',
  substituida: 'Refeita',
  pediu_para_sair: 'Não saiu',
  time_ja_respondeu: 'Não saiu',
  venceu: 'Não saiu',
};

/** O que aconteceu com a mensagem e o que vem agora. */
export function oQueAconteceu(m: MensagemDoCartao, agora = Date.now()): string | null {
  const nome = primeiroNome(m.lead.nome);
  const quando = m.decidida_em === null ? '' : ` ${quandoFoi(m.decidida_em, agora)}`;
  switch (m.situacao) {
    case 'rascunho':
    case 'substituida':
      return null;
    case 'enviada':
      return m.como === 'ia'
        ? `Enviada${quando}. Quando ${nome} responder, a IA continua.`
        : `Enviada${quando}. A IA está parada nesta conversa, então a resposta fica com você.`;
    case 'guardada':
      return m.modelo_em === null
        ? `Guardada. Sai assim que ${nome} escrever, em até 7 dias.`
        : `Chamei ${nome} ${quandoFoi(m.modelo_em, agora)}. O texto sai quando vier a resposta.`;
    case 'cancelada':
      return 'Cancelada. Nada foi enviado.';
    case 'pediu_para_sair':
      return `${nome} pediu para não receber mensagem, então o texto não saiu.`;
    case 'time_ja_respondeu':
      return `Alguém respondeu ${nome} antes, então o texto não saiu.`;
    case 'venceu':
      return `${nome} não escreveu em 7 dias, então o texto não saiu.`;
  }
}

const AVISOS: Record<string, string> = {
  numero_sem_origem: 'Confira os números: um deles não está nos dados que eu li.',
  cita_codigo: 'O texto cita o código do imóvel, que o cliente não conhece.',
  disse_corretor: 'O texto fala em corretor. A IA evita essa palavra com clientes.',
  disse_equipe: 'O texto fala em equipe. A IA evita essa palavra com clientes.',
  disse_venda_direta: 'O texto fala em venda direta, e a Imova não diz isso.',
};
export const fraseDoAviso = (aviso: string): string | null => AVISOS[aviso] ?? null;

/** A palavra ao lado da ação resolvida. */
export const SELO_DA_ACAO: Record<Exclude<AcaoDoCartao['situacao'], 'proposta'>, string> = {
  feita: 'Feito',
  cancelada: 'Cancelado',
  substituida: 'Refeito',
};

/** "Visita marcada na Agenda às 11h44." */
export function oQueFoiFeito(a: AcaoDoCartao, agora = Date.now()): string | null {
  if (a.situacao === 'cancelada') return 'Cancelado. Nada mudou.';
  if (a.situacao !== 'feita') return null;
  return a.feito ?? `Feito ${a.decidida_em === null ? '' : quandoFoi(a.decidida_em, agora)}`.trim();
}

const PEDIDO_FALHOU: Record<string, string> = {
  parado: 'Parei. O que já estava pronto continua aqui.',
  interrompido: 'Parei no meio deste pedido. Tente de novo.',
  orcamento: 'Parei por este mês: o resto do limite de IA fica para o atendimento aos clientes.',
  dado_pessoal: 'Este pedido levaria dado pessoal para fora do CRM, então parei.',
  demorou: 'Demorei demais neste pedido. Tente dividir em partes.',
  recusou: 'Não consigo fazer este pedido. Tente escrever de outro jeito.',
  ilegivel: 'Não consegui montar a resposta. Tente de novo.',
  fora_do_ar: 'Estou sem conexão com a IA agora. Tente de novo em alguns minutos.',
  sem_permissao: 'Só admin pode pedir ao Assistente.',
};
export const fraseDaFalha = (motivo: string | null): string =>
  PEDIDO_FALHOU[motivo ?? ''] ?? 'Algo deu errado neste pedido. Tente de novo.';

const MOTIVOS: Record<string, string> = {
  sem_conexao: 'Sem conexão com o CRM. Confira a internet e tente de novo.',
  sem_permissao: 'Só admin pode usar o Assistente.',
  texto_vazio: 'Escreva o texto antes de enviar.',
  texto_longo_demais: 'Texto longo demais. Encurte e tente de novo.',
  conversa_nao_existe: 'Este chat não existe mais. Comece um novo.',
  ainda_pensando: 'Ainda estou no pedido anterior. Espere eu terminar.',
  muitos_pedidos: 'Foram 60 pedidos em uma hora. Espere um pouco.',
  orcamento: 'Parei por este mês: o resto do limite de IA fica para o atendimento aos clientes.',
  nao_existe: 'Este cartão não existe mais.',
  ja_decidida: 'Este cartão já foi decidido.',
  nao_pode_receber: 'Este contato não pode receber mensagem.',
  chegou_mensagem_nova: 'Chegou mensagem nova deste cliente. Leia antes de enviar.',
  janela_fechada: 'Passaram as 24 h desde a última mensagem do cliente. Escolha como enviar.',
  janela_aberta: 'O cliente acabou de escrever. Já dá para enviar agora.',
  ja_tem_guardada: 'Já existe uma mensagem guardada para este cliente. Cancele a outra antes.',
  ja_chamado: 'Este cliente já foi chamado nos últimos 3 dias e não respondeu.',
  sem_cumprimento: 'Nenhum cumprimento aprovado pela Meta para esta hora. Use Guardar.',
  porteira: 'O CRM barrou o envio para este cliente agora.',
  teto_por_hora: 'O limite de mensagens por hora foi atingido. Tente mais tarde.',
};
export const fraseDoMotivo = (motivo: string): string =>
  MOTIVOS[motivo] ?? 'Não deu certo. Tente de novo.';

/** Uma sugestão pronta. `completar` escreve o começo no campo, para a pessoa terminar. */
export type Sugestao = {
  readonly rotulo: string;
  readonly pedido: string;
  readonly completar?: boolean;
};

const ESPERANDO: Sugestao = {
  rotulo: 'Quem está esperando resposta?',
  pedido: 'Quem está esperando a nossa resposta?',
};
const QUENTES: Sugestao = {
  rotulo: 'Quais são os leads quentes?',
  pedido: 'Quais são os leads quentes?',
};
const PARADOS: Sugestao = {
  rotulo: 'Quem não responde há 5 dias?',
  pedido: 'Quem não responde há 5 dias?',
};
const NOVOS: Sugestao = {
  rotulo: 'Quem chegou esta semana?',
  pedido: 'Quem chegou esta semana?',
};

/** As sugestões do começo, nos quatro grupos que o dono escolheu. */
export function gruposDeSugestoes(
  naTela: ConversaNaTela | null,
): { titulo: string; sugestoes: Sugestao[] }[] {
  const nome = naTela === null ? null : primeiroNome(naTela.nome);
  return [
    {
      titulo: 'Leads',
      sugestoes: [
        ESPERANDO,
        nome === null
          ? QUENTES
          : { rotulo: `Resumir a conversa com ${nome}`, pedido: `Resume a conversa com ${nome}` },
      ],
    },
    {
      titulo: 'Mensagens e lotes',
      sugestoes: [
        nome === null
          ? {
              rotulo: 'Escrever para um lead',
              pedido: 'Manda uma mensagem para ',
              completar: true,
            }
          : {
              rotulo: `Retomar a conversa com ${nome}`,
              pedido: `Manda uma mensagem para ${nome} retomando a conversa`,
            },
        {
          rotulo: 'Criar um lote e mandar mensagem',
          pedido: 'Cria um lote com quem ',
          completar: true,
        },
      ],
    },
    {
      titulo: 'Visitas e Funil',
      sugestoes: [
        {
          rotulo: 'Quem quer visitar e não tem dia marcado?',
          pedido: 'Quem quer visitar um imóvel e ainda não tem dia marcado?',
        },
        {
          rotulo: nome === null ? 'Marcar uma visita' : `Marcar uma visita com ${nome}`,
          pedido: nome === null ? 'Marca a visita de ' : `Marca a visita de ${nome} para `,
          completar: true,
        },
      ],
    },
    {
      titulo: 'Ensinar a IA e preços',
      sugestoes: [
        {
          rotulo: 'Ensinar algo à IA que atende',
          pedido: 'Ensina a IA que atende que ',
          completar: true,
        },
        { rotulo: 'Mudar o preço de um imóvel', pedido: 'Muda o preço ', completar: true },
      ],
    },
  ];
}

/** Os próximos passos, sem repetir o que já foi pedido neste chat. */
export function proximosPassos(itens: readonly ItemDoChat[]): Sugestao[] {
  const pedidos = new Set(
    itens.filter((i) => i.tipo === 'pedido').map((i) => (i.texto ?? '').trim().toLowerCase()),
  );
  const outra: Sugestao = {
    rotulo: 'Escrever para um lead',
    pedido: 'Manda uma mensagem para ',
    completar: true,
  };
  return [ESPERANDO, QUENTES, PARADOS, NOVOS]
    .filter((s) => !pedidos.has(s.pedido.toLowerCase()))
    .slice(0, 2)
    .concat(outra);
}
