/**
 * A aba Agentes, versão 3 (Imova, 14/12/2026): cada processo passo a passo.
 *
 * Pedido do dono: "quero ver exatamente o que cada agente fez naquele processo, de forma clara e
 * explícita". Processo é uma conversa com cliente ou parceiro, ou um dia de mercado e anúncios.
 * O banco manda o bruto (`public.agentes_processo`, `agentes_mercado_do_dia` e
 * `agentes_do_agente`, migração 20261214160000): as mensagens, as tarefas com o conteúdo que a IA
 * devolveu (`ai_runs.output`), as passagens do Diretor, as decisões dos admins, a temperatura, as
 * etapas e as notas. Aqui tudo vira passos com frases: quem fez, o que escreveu ou concluiu e para
 * quem entregou. Nada aqui chama a IA nem grava.
 *
 * As regras de texto vieram das três conferências do protótipo (14/12): nada de código cru
 * ("PEDIU_VISITA", "FICHA 9"), o Corretor nunca é "a IA", a linha do Diretor é uma frase inteira,
 * a nota da madrugada diz de que dia é, e o cartão "Quem fez o quê" conta o mesmo que o filtro.
 */

export const AGENTES_DO_PROCESSO = [
  'diretor',
  'corretor',
  'funil',
  'avaliadora',
  'cientista',
  'oportunidades',
  'prospeccao',
] as const;
export type AgenteDoProcesso = (typeof AGENTES_DO_PROCESSO)[number];

export const NOME_DO_AGENTE: Readonly<Record<AgenteDoProcesso, string>> = {
  diretor: 'Diretor',
  corretor: 'Corretor',
  funil: 'Funil',
  avaliadora: 'Avaliadora',
  cientista: 'Cientista',
  oportunidades: 'Oportunidades',
  prospeccao: 'Prospecção',
};

export type Jeito = 'fala' | 'destaque' | 'temp' | 'nota' | 'erro' | 'ok';
export interface Bloco {
  readonly rotulo: string;
  readonly texto: string;
  readonly jeito?: Jeito;
}

/** Para quem o agente entregou o resultado. */
export type Destino =
  'cliente' | 'equipe' | 'admins' | 'time' | 'caderno' | 'ficha' | 'historico' | 'diretor';

interface Base {
  /** Único no processo: a tela usa para a chave e para "Ver no processo". */
  readonly id: string;
  readonly em: string;
}
export interface PassoDoCliente extends Base {
  readonly tipo: 'cliente';
  readonly falas: readonly string[];
}
export interface PassoDaEquipe extends Base {
  readonly tipo: 'equipe';
  readonly quem: string;
  readonly texto: string | null;
  readonly fotos: number;
}
export interface PassoAutomatico extends Base {
  readonly tipo: 'auto';
  readonly texto: string;
}
export interface PassoDosAdmins extends Base {
  readonly tipo: 'admins';
  readonly quem: string;
  readonly como: string;
  readonly pergunta: string | null;
  readonly texto: string | null;
  readonly enviada: boolean;
}
export interface PassoDoDiretor extends Base {
  readonly tipo: 'diretor';
  readonly para: AgenteDoProcesso | null;
  /** Curto, para contar e para a lista do agente: "Pediu à Avaliadora a nota do atendimento". */
  readonly titulo: string;
  /** A frase inteira: "pediu a nota do atendimento de 13/12, porque ninguém escreveu…". */
  readonly texto: string;
}
export interface PassoDoAgente extends Base {
  readonly tipo: 'agente';
  readonly agente: Exclude<AgenteDoProcesso, 'diretor'>;
  readonly titulo: string;
  /** Como o cartão "Quem fez o quê" junta: "Leu a conversa" (sem o que entendeu). */
  readonly grupo: string;
  readonly blocos: readonly Bloco[];
  readonly para: Destino | null;
  /** Linha pequena: o agente olhou e não havia nada a fazer, ou repetiu o que já tinha feito. */
  readonly leve: boolean;
  readonly erro: boolean;
}
export type Passo =
  | PassoDoCliente
  | PassoDaEquipe
  | PassoAutomatico
  | PassoDosAdmins
  | PassoDoDiretor
  | PassoDoAgente;

export interface Processo {
  readonly id: string;
  readonly tipo: 'cliente' | 'mercado';
  readonly nome: string;
  readonly assunto: string;
  /** "Como está agora". */
  readonly agora: string;
  readonly temperatura: Temperatura | null;
  readonly conversa: string | null;
  readonly passos: readonly Passo[];
}

export type Temperatura = 'frio' | 'morno' | 'quente';

// ---------------------------------------------------------------------------
// Leitura segura do bruto
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const objeto = (v: unknown): Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const numero = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};
const ms = (iso: string): number => Date.parse(iso);
const ehAgente = (v: unknown): v is AgenteDoProcesso =>
  typeof v === 'string' && (AGENTES_DO_PROCESSO as readonly string[]).includes(v);
const ehTemperatura = (v: unknown): v is Temperatura =>
  v === 'frio' || v === 'morno' || v === 'quente';

// ---------------------------------------------------------------------------
// Datas, no fuso de Natal (America/Fortaleza)
// ---------------------------------------------------------------------------

const FMT_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const FMT_DIA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Fortaleza',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** "14:10", na hora de Natal. */
export const horaDe = (iso: string): string => FMT_HORA.format(new Date(iso));
/** "2026-12-14", na data de Natal. */
export const diaDe = (iso: string): string => FMT_DIA.format(new Date(iso));
const ddmm = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
/** O dia anterior a uma data "AAAA-MM-DD", em "dd/mm". */
const diaAntes = (dia: string): string =>
  ddmm(new Date(Date.parse(`${dia}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaDaSemana = (dia: string): string => SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()]!;

/** "Hoje, 14/12", "Ontem, 13/12", "quarta, 09/12". */
export function nomeDoDia(dia: string, agora: number = Date.now()): string {
  const hoje = diaDe(new Date(agora).toISOString());
  const ontem = diaDe(new Date(agora - 86_400_000).toISOString());
  if (dia === hoje) return `Hoje, ${ddmm(dia)}`;
  if (dia === ontem) return `Ontem, ${ddmm(dia)}`;
  return `${diaDaSemana(dia)}, ${ddmm(dia)}`;
}

/** "hoje", "ontem", "09/12". */
export function diaCurto(dia: string, agora: number = Date.now()): string {
  const hoje = diaDe(new Date(agora).toISOString());
  const ontem = diaDe(new Date(agora - 86_400_000).toISOString());
  return dia === hoje ? 'hoje' : dia === ontem ? 'ontem' : ddmm(dia);
}

/** "hoje às 14:10", "ontem às 09:30", "em 09/12 às 16:02". */
export function quando(iso: string, agora: number = Date.now()): string {
  const d = diaCurto(diaDe(iso), agora);
  return `${d === 'hoje' || d === 'ontem' ? d : `em ${d}`} às ${horaDe(iso)}`;
}

// ---------------------------------------------------------------------------
// Limpeza do que a IA escreveu
// ---------------------------------------------------------------------------

const FICHA: Readonly<Record<string, string>> = { 'a ': 'o', 'na ': 'no', 'da ': 'do', '': 'o' };

/**
 * Tira o que é de bastidor e não diz nada ao dono: a assinatura "*Janio:*", os marcadores
 * "[[NOME_1]]" e "(m3)", o "_IMOVA" dos códigos e o "FICHA 9 (a)" do caderno. "A IA" vira o
 * Corretor, que é o nome que a aba usa para quem conversa.
 */
export function limpar(s: unknown, nome: string): string {
  return String(s ?? '')
    .replace(/^\*[^*\n]{1,40}:\*\s*/u, '')
    .replace(/\[\[NOME_\d+\]\]/g, nome)
    .replace(/\s*\((?:m\d+(?:\s*[,e]\s*)?)+\)/gu, '')
    .replace(/\s+(?:em|na|da) m\d+\b/g, ' antes')
    .replace(/_IMOVA\b/g, '')
    .replace(/\s*\(ficha \d+\)/gi, '')
    .replace(/\s*\((?:lead-[0-9a-f]{4,}|sem messageId)\)/gi, '')
    .replace(/\bLead\b/g, 'Contato')
    .replace(/\blead\b/g, 'contato')
    .replace(
      /\b(a |na |da |)FICHA \d+(?: \([a-z]\)| [a-z]\b(?=\)))?/g,
      (_, p: string) => `${FICHA[p] ?? 'o'} cadastro do imóvel`,
    )
    .replace(/\bda IA\b/g, 'do Corretor')
    .replace(/\bpela IA\b/g, 'pelo Corretor')
    .replace(/\bna IA\b/g, 'no Corretor')
    .replace(/(^|[\s(])à IA\b/g, '$1ao Corretor')
    .replace(/\bA IA\b/g, 'O Corretor')
    .replace(/\ba IA\b/g, 'o Corretor')
    .trim();
}
const chave = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').slice(0, 60);
const minuscula = (s: string) => (s ? s[0]!.toLowerCase() + s.slice(1) : s);
const maiuscula = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** "TE0001_IMOVA" → "TE0001"; "SANTA CATARINA" → "Santa Catarina". */
export function nomeDoImovel(codigo: string): string {
  const t = codigo.replace(/_IMOVA$/, '');
  return /\d/.test(t) || t !== t.toUpperCase()
    ? t
    : t.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase());
}
/** O começo do título do anúncio, até o primeiro " - " ou " | ". */
export function tituloCurto(titulo: string | null | undefined): string | null {
  const t = texto(titulo);
  if (!t) return null;
  return t.split(/\s[-|–]\s/)[0]!.trim();
}

// ---------------------------------------------------------------------------
// Os dicionários
// ---------------------------------------------------------------------------

const INTENCAO: Readonly<Record<string, string>> = {
  QUER_ALUGAR: 'quer alugar',
  QUER_COMPRAR: 'quer comprar',
  PERGUNTOU_PRECO: 'perguntou o preço',
  PEDIU_INFORMACAO: 'pediu informação',
  FORA_ESCOPO: 'assunto fora de imóveis',
  QUER_VISITAR: 'quer visitar',
  PEDIU_VISITA: 'pediu visita',
  SEM_INTERESSE: 'sem interesse',
};
const intencao = (k: unknown): string | null => {
  const t = texto(k);
  return t ? (INTENCAO[t] ?? t.toLowerCase().replaceAll('_', ' ')) : null;
};
const ALERTA: Readonly<Record<string, string>> = {
  pronto_para_fechar: 'pronto para avançar',
  risco_perda: 'risco de perder o cliente',
  pediu_visita: 'pediu visita',
};
const LACUNA: Readonly<Record<string, string | null>> = {
  nenhuma: null,
  nao_sabia_do_imovel: 'informação do imóvel que não estava no cadastro',
  tom: 'o jeito de falar',
};
const MOTIVO_DA_TEMPERATURA: Readonly<Record<string, string>> = {
  preco: 'perguntou preço',
  voltou_em_outro_dia: 'voltou em outro dia',
  mandou_5_mensagens: 'mandou 5 mensagens',
  tipo_e_tamanho: 'disse tipo e tamanho',
  quer_comprar_alugar_ou_negociar: 'disse que quer comprar ou alugar',
  sem_interesse: 'disse que não tem interesse',
};
const FONTE: Readonly<Record<string, string>> = {
  'catalogue-imoveis': 'Catalogue Imóveis',
  'chavesnamao-mcp': 'Chaves na Mão',
  'dom-natal': 'Dom Natal',
  'feeds-imobiliarias': 'feeds das imobiliárias',
  ibeda: 'Ibeda',
  'imobinova-pipa': 'Imobinova Pipa',
  lopes: 'Lopes',
  'marta-de-graglia-imoveis': 'Marta de Graglia Imóveis',
  obrasgov: 'Obrasgov',
  'primore-imoveis': 'Primore Imóveis',
  'zil-monteiro': 'Zil Monteiro',
  bcb: 'Banco Central (juros)',
};
const nomeDaFonte = (f: string) => FONTE[f] ?? f.replaceAll('-', ' ');

const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const dinheiro = (n: number) => `R$ ${Math.round(n).toLocaleString('pt-BR')}`;

/** O que o Diretor pediu, e por quê. */
export function pedidoDoDiretor(
  p: { tarefa: string; porque: string | null; quantos: number; em: string },
  nome: string | null,
): { titulo: string; texto: string } {
  const q = p.quantos;
  const quem = nome ?? 'o cliente';
  switch (p.tarefa) {
    case 'avaliar_atendimento':
      return {
        titulo: 'Pediu à Avaliadora a nota do atendimento',
        texto: `pediu a nota do atendimento de ${diaAntes(diaDe(p.em))}, porque ninguém escreveu nas últimas horas`,
      };
    case 'aprender_acerto':
      return {
        titulo: 'Pediu à Avaliadora para conferir uma mensagem nossa',
        texto:
          p.porque === 'acerto_parado'
            ? 'pediu de novo a conferência, porque a anterior não terminou'
            : `${maiuscula(quem)} esquentou há 12 h: pediu para conferir se foi por causa de uma mensagem nossa`,
      };
    case 'conferir_temperatura':
      return {
        titulo: 'Pediu à Avaliadora para conferir temperaturas do Funil',
        texto: `pediu para conferir ${plural(q, 'temperatura', 'temperaturas')} do Funil`,
      };
    case 'avaliar_oportunidade':
      return {
        titulo: 'Passou terrenos para a Oportunidades avaliar',
        texto: `passou ${plural(q, 'terreno', 'terrenos')} para avaliar, porque ${p.porque === 'coleta_acabou' ? 'a coleta do mercado acabou' : 'apareceu terreno novo'}`,
      };
    case 'montar_publico':
      return {
        titulo: 'Passou anúncios para a Prospecção montar o público',
        texto:
          p.porque === 'anuncio_mudou'
            ? 'passou 1 anúncio que mudou, para montar o público de novo'
            : `passou ${plural(q, 'anúncio', 'anúncios')} para montar o público de cada um, porque a coleta do mercado acabou`,
      };
    case 'montar_roteiro':
      return {
        titulo: 'Passou terrenos para a Prospecção escrever roteiros',
        texto: `passou ${plural(q, 'terreno grande', 'terrenos grandes')} para escrever roteiros de ligação às construtoras, porque o público ficou pronto`,
      };
    case 'avisar_vantagens':
      return {
        titulo: 'Pediu à Cientista o aviso das vantagens',
        texto: 'pediu para avisar os admins: há vantagens novas esperando aprovação',
      };
    default:
      return {
        titulo: 'Passou uma tarefa',
        texto: `passou a tarefa "${p.tarefa.replaceAll('_', ' ')}"`,
      };
  }
}

// ---------------------------------------------------------------------------
// Uma tarefa vira um passo
// ---------------------------------------------------------------------------

export interface TarefaBruta {
  readonly id: string;
  readonly agente: Exclude<AgenteDoProcesso, 'diretor'>;
  readonly tarefa: string;
  readonly situacao: string;
  readonly em: string;
  readonly motivo: string | null;
  readonly imovel: string | null;
  readonly titulo: string | null;
  readonly saida: Obj;
  readonly oportunidade: Obj | null;
  /** Em "Por agente": de qual conversa é (para o nome e o link). */
  readonly conversa: string | null;
  readonly nome: string | null;
}

function lerTarefa(bruto: unknown): TarefaBruta | null {
  const v = objeto(bruto);
  const agente = v.agente;
  const em = texto(v.comecou_em);
  const tarefa = texto(v.tarefa);
  if (!ehAgente(agente) || agente === 'diretor' || !em || !tarefa) return null;
  return {
    id: `t${String(v.id ?? em)}`,
    agente,
    tarefa,
    situacao: texto(v.situacao) ?? 'feito',
    em,
    motivo: texto(v.motivo),
    imovel: texto(v.imovel_codigo),
    titulo: texto(v.titulo),
    saida: objeto(v.saida),
    oportunidade: v.oportunidade ? objeto(v.oportunidade) : null,
    conversa: texto(v.conversation_id),
    nome: texto(v.nome),
  };
}

interface Contexto {
  /** O primeiro nome do cliente (ou "o cliente"). */
  readonly nome: string;
  /** As notas da Avaliadora, para dizer se foram aprovadas e por quem. */
  readonly notas: readonly {
    em: string;
    situacao: string;
    quem: string | null;
    decididoEm: string | null;
  }[];
  /** Mensagens do Corretor que saíram assinadas por alguém da equipe. */
  readonly assinadas: ReadonlyMap<string, string>;
  /** Os títulos dos anúncios, pelo código. */
  readonly titulos: Readonly<Record<string, string>>;
  /** As tarefas já viradas em passo (para não repetir o que já foi dito). */
  readonly antes: readonly PassoDoAgente[];
}

const CONTEXTO_VAZIO = (nome: string): Contexto => ({
  nome,
  notas: [],
  assinadas: new Map(),
  titulos: {},
  antes: [],
});

/** Transforma uma tarefa do diário no passo do agente. */
export function passoDaTarefa(t: TarefaBruta, ctx: Contexto): PassoDoAgente {
  const o = t.saida;
  const nome = ctx.nome;
  const blocos: Bloco[] = [];
  const B = (rotulo: string, valor: unknown, jeito?: Jeito) => {
    const tx = typeof valor === 'string' ? limpar(valor, nome) : null;
    if (tx) blocos.push(jeito ? { rotulo, texto: tx, jeito } : { rotulo, texto: tx });
  };
  const passo = (
    titulo: string,
    para: Destino | null,
    extra: Partial<Pick<PassoDoAgente, 'grupo' | 'leve' | 'erro'>> = {},
  ): PassoDoAgente => ({
    id: t.id,
    tipo: 'agente',
    agente: t.agente,
    em: t.em,
    titulo,
    grupo: extra.grupo ?? titulo,
    blocos,
    para,
    leve: extra.leve ?? false,
    erro: extra.erro ?? false,
  });

  if (t.situacao === 'erro') {
    return passo(
      `Não conseguiu terminar: ${(TITULO_DA_TAREFA[t.tarefa] ?? t.tarefa).toLowerCase()}`,
      null,
      {
        grupo: 'Deu erro',
        erro: true,
      },
    );
  }
  if (t.situacao === 'fazendo') {
    return passo(
      `Trabalhando agora: ${(TITULO_DA_TAREFA[t.tarefa] ?? t.tarefa).toLowerCase()}`,
      null,
      {
        grupo: 'Trabalhando agora',
        leve: true,
      },
    );
  }
  if (t.situacao === 'nada_a_fazer') {
    const titulo =
      t.motivo === 'chegou_mensagem_nova'
        ? `Descartou o rascunho: ${nome} escreveu de novo e o Corretor recomeçou`
        : t.motivo === 'sem_mensagem_nova'
          ? 'Abriu a conversa e não havia nada novo para ler'
          : t.motivo === 'nao_vira_nota'
            ? 'Conferiu a resposta e decidiu que não vira nota do caderno'
            : t.motivo === 'resposta_ilegivel'
              ? 'Não conseguiu terminar a conferência; o Diretor pede de novo mais tarde'
              : 'Olhou e não havia nada a fazer';
    if (t.motivo === 'nao_vira_nota') B('Por quê', o.porque);
    return passo(titulo, null, {
      leve: true,
      grupo:
        t.motivo === 'chegou_mensagem_nova'
          ? 'Descartou um rascunho (chegou mensagem nova)'
          : titulo,
    });
  }

  switch (`${t.agente}/${t.tarefa}`) {
    case 'corretor/responder': {
      const decisao = objeto(o.decisao);
      if (texto(decisao.pergunta)) {
        B('Pergunta aos admins', decisao.pergunta, 'destaque');
        const sugestoes = lista(decisao.sugestoes)
          .map((s) => limpar(objeto(s).rotulo, nome))
          .filter(Boolean)
          .join(' · ');
        B('Sugeriu respostas', sugestoes);
        B(`Disse para ${nome} enquanto isso`, o.mensagem, 'fala');
        return passo('Não sabia responder: perguntou aos admins', 'admins');
      }
      if (o.acao === 'passar_para_corretor') {
        B(`Disse para ${nome}`, o.mensagem, 'fala');
        B('Por que passou', o.motivo);
        return passo(
          t.motivo === 'pediu_a_visita'
            ? `${maiuscula(nome)} pediu visita: passou para a equipe marcar`
            : `Passou o atendimento de ${nome} para a equipe`,
          'equipe',
          { grupo: 'Passou para a equipe' },
        );
      }
      const fotos = texto(o.fotosDoImovel);
      B(`Escreveu para ${nome}`, o.mensagem, 'fala');
      B('Por que respondeu assim', o.motivo);
      return passo(
        fotos
          ? `Respondeu e mandou as fotos do ${nomeDoImovel(fotos)}`
          : `Respondeu a mensagem de ${nome}`,
        'cliente',
        { grupo: fotos ? 'Respondeu e mandou fotos' : 'Respondeu' },
      );
    }
    case 'corretor/responder_decisao': {
      const msg = limpar(o.mensagem, nome);
      B(`Escreveu para ${nome}`, msg, 'fala');
      const quem = ctx.assinadas.get(chave(msg));
      if (quem) B('Como saiu', `No WhatsApp, com a assinatura de ${quem}`);
      return passo(`Escreveu para ${nome} a resposta dos admins`, 'cliente', {
        grupo: 'Escreveu a resposta dos admins',
      });
    }
    case 'corretor/retomar':
      B(`Escreveu para ${nome}`, o.mensagem, 'fala');
      B('Gancho que usou', o.motivo);
      return passo(`${maiuscula(nome)} parou de responder: chamou de novo`, 'cliente', {
        grupo: 'Chamou de novo quem parou de responder',
      });
    case 'corretor/concluir_conversa':
      blocos.push({
        rotulo: 'Como terminou',
        texto:
          t.motivo === 'cliente_sem_interesse'
            ? 'Não tem mais interesse, e nada ficou pendente.'
            : t.motivo === 'cliente_sumiu'
              ? 'Parou de responder há 2 dias, e nada ficou pendente.'
              : t.motivo === 'cliente_se_despediu'
                ? 'Se despediu, e nada ficou pendente.'
                : 'A conversa tinha terminado e nada ficou pendente.',
      });
      return passo('Concluiu a conversa', 'equipe');
    case 'corretor/ver_se_encerrou':
      B('Por quê', o.porque);
      return passo(
        o.pedeResposta === false
          ? `${maiuscula(nome)} só encerrou a conversa: sem aviso de "espera resposta"`
          : `${maiuscula(nome)} ainda espera resposta`,
        null,
        { leve: true, grupo: TITULO_DA_TAREFA.ver_se_encerrou },
      );
    case 'funil/ler_conversa': {
      const it = intencao(o.intencao);
      B('Entendeu', o.motivo);
      const alertas = lista(o.alertas)
        .map((a) => (typeof a === 'string' ? (ALERTA[a] ?? a.replaceAll('_', ' ')) : null))
        .filter(Boolean)
        .join(', ');
      B('Sinal que viu', alertas);
      const promessas = lista(o.compromissosNovos)
        .map((x) => {
          const c = objeto(x);
          const oQue = limpar(c.oQue, nome);
          return oQue
            ? `${c.quem === 'equipe' ? 'A equipe' : maiuscula(nome)} prometeu ${minuscula(oQue)}`
            : null;
        })
        .filter(Boolean)
        .join(' · ');
      B('Promessa anotada', promessas);
      B('Próximo passo', objeto(o.proximaAcao).descricao, 'destaque');
      return passo(it ? `Leu a conversa: ${it}` : 'Leu a conversa', 'equipe', {
        grupo: 'Leu a conversa',
      });
    }
    case 'funil/sugerir_passo': {
      B('Situação', o.situacao);
      B('Próximo passo', o.falar, 'destaque');
      const pf = objeto(o.perfil);
      const perfil = [
        pf.finalidade === 'locacao' ? 'aluguel' : pf.finalidade === 'venda' ? 'compra' : null,
        ...lista(pf.tipos).map((x) => (x === 'comercial' ? 'imóvel comercial' : texto(x))),
        ...lista(pf.bairros).map(texto),
        numero(pf.valor_max) ? `até ${dinheiro(numero(pf.valor_max)!)}` : null,
      ].filter(Boolean);
      if (perfil.length) blocos.push({ rotulo: 'Perfil anotado', texto: perfil.join(' · ') });
      return passo('Disse à equipe o próximo passo', 'equipe');
    }
    case 'funil/resumir_passagem': {
      // O "por que passou" repete o que o Corretor acabou de escrever: só entra se ele não escreveu.
      const corretorAntes = ctx.antes.some(
        (x) =>
          x.agente === 'corretor' && x.para === 'equipe' && Math.abs(ms(x.em) - ms(t.em)) < 600_000,
      );
      if (!corretorAntes) B('Por que passou', o.porquePassou);
      B('Próximo passo', o.proximoPasso, 'destaque');
      B('Temperatura', o.temperatura, 'temp');
      return passo('Resumiu o caso para a equipe', 'equipe');
    }
    case 'funil/descobrir_chegada': {
      const canal = texto(o.canal);
      const res =
        !canal || canal === 'nao_identificado' ? 'Não deu para saber' : canal.replaceAll('_', ' ');
      const titulo = `Tentou descobrir por onde ${nome} chegou`;
      const ant = [...ctx.antes].reverse().find((x) => x.agente === 'funil' && x.grupo === titulo);
      if (ant && ms(t.em) - ms(ant.em) < 3_600_000 && ant.blocos[0]?.texto === res) {
        return passo(`Tentou de novo descobrir por onde ${nome} chegou: ${minuscula(res)}`, null, {
          leve: true,
          grupo: titulo,
        });
      }
      blocos.push({ rotulo: 'Resultado', texto: res });
      B('Por quê', o.motivo);
      return passo(titulo, 'ficha');
    }
    case 'avaliadora/avaliar_atendimento': {
      const dia = diaDe(t.em);
      const madrugada = horaDe(t.em) < '06:00';
      const interesse =
        o.interesse === 'caiu' ? 'caiu' : o.interesse === 'subiu' ? 'subiu' : 'ficou igual';
      if (numero(o.duvida) !== null || numero(o.informacao) !== null) {
        blocos.push({
          rotulo: 'Notas',
          texto: `Tirou a dúvida ${numero(o.duvida) ?? '–'}/5 · Informação ${numero(o.informacao) ?? '–'}/5 · Interesse ${interesse}`,
          jeito: 'nota',
        });
      }
      B('O que viu', o.porque);
      B('O que melhorar', o.melhorar, 'destaque');
      const lacuna = typeof o.lacuna === 'string' ? LACUNA[o.lacuna] : null;
      if (lacuna) blocos.push({ rotulo: 'Onde faltou', texto: lacuna });
      return passo(
        madrugada
          ? `Deu nota ao atendimento de ${diaAntes(dia)}`
          : 'Deu nota ao atendimento do dia',
        'time',
        { grupo: 'Deu nota ao atendimento' },
      );
    }
    case 'avaliadora/aprender_acerto':
      blocos.push({
        rotulo: 'Resposta',
        texto: o.ajudou === 'sim' ? 'Sim: virou lição' : `Não: o interesse veio de ${nome}`,
        jeito: 'nota',
      });
      B('Lição', o.licao, 'destaque');
      B('Por quê', o.porque);
      return passo(`Conferiu se uma mensagem nossa fez ${nome} esquentar`, 'historico', {
        grupo: 'Conferiu se uma mensagem nossa fez o cliente esquentar',
      });
    case 'avaliadora/sugerir_nota': {
      B('Nota', o.textoDoImovel ?? o.textoGeral, 'destaque');
      B('Por quê', o.porque);
      const n = ctx.notas.find((x) => Math.abs(ms(x.em) - ms(t.em)) < 300_000);
      blocos.push({
        rotulo: 'Ficou',
        texto:
          n?.situacao === 'guardada'
            ? `Aprovada${n.quem ? ` por ${n.quem}` : ''}${n.decididoEm ? ` às ${horaDe(n.decididoEm)}` : ''}: o Corretor já usa com os próximos clientes`
            : n?.situacao === 'descartada' || n?.situacao === 'recusada'
              ? `Recusada${n.quem ? ` por ${n.quem}` : ''}`
              : 'Esperando um admin aprovar',
        jeito: 'ok',
      });
      return passo('Transformou a resposta dos admins em nota do caderno', 'caderno');
    }
    // --- sem conversa: mercado e anúncios ---
    case 'oportunidades/avaliar_oportunidade': {
      const op = objeto(t.oportunidade);
      const onde = [texto(op.bairro), texto(op.cidade)].filter(Boolean).join(', ');
      const area = numero(op.area);
      const preco = numero(op.preco);
      const resumo = [
        onde || null,
        area ? `${Math.round(area).toLocaleString('pt-BR')} m²` : null,
        preco ? dinheiro(preco) : null,
      ]
        .filter(Boolean)
        .join(' · ');
      if (resumo) blocos.push({ rotulo: 'Terreno', texto: resumo, jeito: 'destaque' });
      const vale = o.vale === true;
      B(vale ? 'Por que vale' : 'Por que não vale', o.porque);
      B('A equipe confere', o.conferir);
      if (!vale) B('Descartou', o.descarte);
      return passo(
        vale ? 'Achou um terreno barato para a Imova captar' : 'Olhou um terreno e descartou',
        vale ? 'equipe' : null,
        { grupo: vale ? 'Achou terreno para captar' : 'Descartou terreno' },
      );
    }
    case 'prospeccao/aconselhar_imovel': {
      const sugestoes = lista(o.sugestoes)
        .map((s) => limpar(objeto(s).acao, nome))
        .filter(Boolean);
      if (o.dadosInsuficientes === true || sugestoes.length === 0) {
        return passo(`${rotuloDoImovel(t, ctx)}: sem dados suficientes para aconselhar`, null, {
          leve: true,
          grupo: 'Deu conselhos de venda',
        });
      }
      const porque = lista(o.sugestoes)
        .map((s) => limpar(objeto(s).porque, nome))
        .filter(Boolean);
      blocos.push({ rotulo: 'Conselhos', texto: sugestoes.join(' · '), jeito: 'destaque' });
      if (porque.length) blocos.push({ rotulo: 'Por quê', texto: porque.join(' · ') });
      return passo(`Deu conselhos de venda: ${rotuloDoImovel(t, ctx)}`, 'equipe', {
        grupo: 'Deu conselhos de venda',
      });
    }
    case 'prospeccao/montar_publico': {
      B('Quem compra', o.quemCompra, 'destaque');
      B('Por quê', o.porQue);
      B('O que perguntam', o.perguntas);
      B('Onde achar', o.ondeAchar);
      const combina = lista(o.combina).length;
      blocos.push({
        rotulo: 'Da base',
        texto: combina
          ? `${plural(combina, 'pessoa combina', 'pessoas combinam')}: ${lista(o.combina)
              .map((c) => limpar(objeto(c).porque, nome))
              .filter(Boolean)
              .join(' · ')}`
          : 'Ninguém da base combina por enquanto',
      });
      return passo(`Montou o público: ${rotuloDoImovel(t, ctx)}`, 'equipe', {
        grupo: 'Montou o público de um anúncio',
      });
    }
    case 'prospeccao/montar_roteiro':
      B('Como se apresentar', o.apresentacao, 'fala');
      B('O que contar', o.oQueContar);
      B('O que perguntar', o.perguntas);
      B('Se disserem não', o.seDisserNao);
      return passo(
        `Escreveu o roteiro de ligação às construtoras: ${rotuloDoImovel(t, ctx)}`,
        'equipe',
        {
          grupo: 'Escreveu roteiro de ligação',
        },
      );
    default:
      return passo(TITULO_DA_TAREFA[t.tarefa] ?? maiuscula(t.tarefa.replaceAll('_', ' ')), null);
  }
}

function rotuloDoImovel(t: TarefaBruta, ctx: Contexto): string {
  const codigo = t.imovel;
  const titulo = tituloCurto(t.titulo ?? (codigo ? ctx.titulos[codigo] : null));
  if (codigo && titulo) return `${nomeDoImovel(codigo)} (${titulo})`;
  return codigo ? nomeDoImovel(codigo) : (titulo ?? 'um anúncio');
}

const TITULO_DA_TAREFA: Readonly<Record<string, string>> = {
  responder: 'Respondeu',
  retomar: 'Chamou de novo',
  responder_decisao: 'Escreveu a resposta dos admins',
  concluir_conversa: 'Concluiu a conversa',
  ver_se_encerrou: 'Viu se o cliente encerrou a conversa',
  resumir_passagem: 'Resumiu o caso para a equipe',
  descobrir_chegada: 'Tentou descobrir por onde o cliente chegou',
  sugerir_nota: 'Transformou a resposta dos admins em nota',
  aconselhar_imovel: 'Deu conselhos de venda',
  ler_conversa: 'Leu a conversa',
  sugerir_passo: 'Disse à equipe o próximo passo',
  avaliar_atendimento: 'Deu nota ao atendimento',
  aprender_acerto: 'Conferiu se uma mensagem nossa fez o cliente esquentar',
  avaliar_oportunidade: 'Avaliou um terreno',
  montar_publico: 'Montou o público de um anúncio',
  montar_roteiro: 'Escreveu roteiro de ligação',
  conferir_temperatura: 'Conferiu temperaturas do Funil',
};

// ---------------------------------------------------------------------------
// Uma conversa
// ---------------------------------------------------------------------------

const lerPassagem = (bruto: unknown) => {
  const v = objeto(bruto);
  const em = texto(v.em);
  const tarefa = texto(v.tarefa);
  if (!em || !tarefa) return null;
  return {
    id: `d${String(v.id ?? em)}`,
    em,
    para: ehAgente(v.para) ? v.para : null,
    tarefa,
    porque: texto(v.porque),
    quantos: Math.max(1, Math.round(numero(v.quantos) ?? 1)),
    conversa: texto(v.conversation_id),
    nome: texto(v.nome),
  };
};

function passoDaMudanca(bruto: unknown): PassoDoAgente | null {
  const m = objeto(bruto);
  const em = texto(m.em);
  const para = texto(m.para);
  if (!em || !para) return null;
  const motivos = lista(m.motivos)
    .map((x) =>
      typeof x === 'string' ? (MOTIVO_DA_TEMPERATURA[x] ?? x.replaceAll('_', ' ')) : null,
    )
    .filter(Boolean)
    .join(' · ');
  const pontos = numero(m.pontos);
  return {
    id: `m${String(m.id ?? em)}`,
    tipo: 'agente',
    agente: 'funil',
    em,
    titulo: `Mudou a temperatura: ${texto(m.de) ?? '—'} → ${para}`,
    grupo: 'Mudou a temperatura',
    blocos:
      motivos || pontos !== null
        ? [
            {
              rotulo: pontos === null ? 'Por quê' : plural(pontos, 'ponto', 'pontos'),
              texto: motivos || '—',
              jeito: 'temp',
            },
          ]
        : [],
    para: 'equipe',
    leve: false,
    erro: false,
  };
}

function passoDaEtapa(bruto: unknown, nome: string): PassoDoAgente | null {
  const s = objeto(bruto);
  const em = texto(s.criada_em);
  if (!em) return null;
  const de = texto(s.de) ?? '—';
  const para = texto(s.para) ?? '—';
  const situacao = texto(s.situacao);
  const quem = texto(s.quem);
  const mudou = situacao === 'mudada' || situacao === 'desfeita';
  const blocos: Bloco[] = [];
  const porque = limpar(s.texto, nome);
  if (porque) blocos.push({ rotulo: 'Por quê', texto: porque });
  blocos.push({
    rotulo: 'Ficou',
    texto:
      situacao === 'aberta'
        ? `Esperando a equipe aceitar (o negócio continua em ${de})`
        : situacao === 'aceita'
          ? `A equipe aceitou${quem ? ` (${quem})` : ''}`
          : situacao === 'recusada'
            ? `A equipe recusou${quem ? ` (${quem})` : ''}`
            : situacao === 'mudada'
              ? 'O Funil mudou a etapa'
              : situacao === 'desfeita'
                ? `A mudança foi desfeita${quem ? ` por ${quem}` : ''}`
                : (situacao ?? '—'),
    jeito: 'ok',
  });
  return {
    id: `e${String(s.id ?? em)}`,
    tipo: 'agente',
    agente: 'funil',
    em,
    titulo: `${mudou ? 'Mudou a etapa' : 'Sugeriu mudar a etapa'}: ${de} → ${para}`,
    grupo: mudou ? 'Mudou a etapa' : 'Sugeriu mudar a etapa',
    blocos,
    para: 'equipe',
    leve: false,
    erro: false,
  };
}

const ordenar = (a: Passo, b: Passo) =>
  ms(a.em) - ms(b.em) || (a.tipo === 'diretor' ? -1 : b.tipo === 'diretor' ? 1 : 0);

/** A conversa inteira do período, passo a passo. Nulo quando o banco não mandou nada. */
export function montarProcessoDaConversa(
  bruto: unknown,
  agora: number = Date.now(),
): Processo | null {
  const c = objeto(bruto);
  const conversa = texto(c.conversation_id);
  if (!conversa) return null;
  const nome = texto(c.nome) ?? 'o cliente';
  const titulos = Object.fromEntries(
    Object.entries(objeto(c.titulos)).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  );
  const tarefas = lista(c.tarefas)
    .map(lerTarefa)
    .filter((t): t is TarefaBruta => t !== null);
  const passos: Passo[] = [];

  // 1. Mensagens: o cliente (juntas quando vêm em menos de 10 min), a equipe e o que saiu sem
  //    tarefa do Corretor (a resposta que um admin escolheu).
  const doCorretor = new Set(
    tarefas
      .map((t) => texto(t.saida.mensagem))
      .filter((x): x is string => x !== null)
      .map((m) => chave(limpar(m, nome))),
  );
  const assinadas = new Map<string, string>();
  let bloco: { passo: PassoDoCliente; falas: string[]; ultima: string } | null = null;
  let n = 0;
  for (const x of lista(c.mensagens)) {
    const m = objeto(x);
    const em = texto(m.em);
    if (!em) continue;
    n++;
    const tx = limpar(m.texto, nome);
    if (m.direcao === 'in') {
      const fala =
        tx ||
        (m.tipo === 'image'
          ? '[foto]'
          : m.tipo === 'audio'
            ? '[áudio]'
            : m.tipo === 'video'
              ? '[vídeo]'
              : '[mensagem]');
      if (bloco && ms(em) - ms(bloco.ultima) < 600_000) {
        bloco.falas.push(fala);
        bloco.ultima = em;
      } else {
        const falas = [fala];
        const p: PassoDoCliente = { id: `c${n}`, tipo: 'cliente', em, falas };
        bloco = { passo: p, falas, ultima: em };
        passos.push(p);
      }
      continue;
    }
    bloco = null;
    const autor = texto(m.autor);
    if (autor === 'human') {
      const quem = texto(m.quem) ?? 'Alguém da equipe';
      if (tx && doCorretor.has(chave(tx))) {
        assinadas.set(chave(tx), quem);
        continue;
      }
      const ult = passos.at(-1);
      if (m.tipo === 'image' && ult?.tipo === 'equipe' && ult.fotos > 0 && ult.quem === quem) {
        passos[passos.length - 1] = { ...ult, fotos: ult.fotos + 1 };
        continue;
      }
      passos.push(
        m.tipo === 'image'
          ? { id: `h${n}`, tipo: 'equipe', em, quem, texto: null, fotos: 1 }
          : { id: `h${n}`, tipo: 'equipe', em, quem, texto: tx || null, fotos: 0 },
      );
      continue;
    }
    if (autor === 'bot_fixed') {
      if (tx) passos.push({ id: `a${n}`, tipo: 'auto', em, texto: tx });
      continue;
    }
    if (autor === 'bot_ai' && m.tipo === 'text' && tx && !doCorretor.has(chave(tx))) {
      passos.push({ id: `s${n}`, tipo: 'auto', em, texto: tx });
    }
  }

  // 2. As perguntas aos admins e o que eles responderam.
  for (const x of lista(c.decisoes)) {
    const d = objeto(x);
    const em = texto(d.decidido_em);
    if (!em) continue;
    const escolha = texto(d.escolha);
    const resposta = limpar(d.texto_decidido, nome) || null;
    // A resposta que saiu na voz da Imova, igual ao que o admin escolheu, não aparece duas vezes.
    const i = resposta
      ? passos.findIndex((p) => p.tipo === 'auto' && chave(p.texto) === chave(resposta))
      : -1;
    if (i >= 0) passos.splice(i, 1);
    passos.push({
      id: `q${String(d.id ?? em)}`,
      tipo: 'admins',
      em,
      quem: texto(d.quem) ?? 'Um admin',
      como:
        escolha === 'sugestao'
          ? 'escolheu uma das respostas sugeridas'
          : escolha === 'escrita'
            ? 'escreveu a resposta'
            : escolha === 'caderno'
              ? 'avisou que a resposta já estava no caderno'
              : escolha === 'encerrar'
                ? 'pediu para a IA encerrar a pergunta'
                : 'respondeu',
      pergunta: limpar(d.pergunta, nome) || null,
      texto: resposta,
      enviada: i >= 0,
    });
  }

  // 3. O Funil: temperatura e etapa.
  for (const x of lista(c.mudancas)) {
    const p = passoDaMudanca(x);
    if (p) passos.push(p);
  }
  for (const x of lista(c.etapas)) {
    const p = passoDaEtapa(x, nome);
    if (p) passos.push(p);
  }

  // 4. O Diretor.
  for (const x of lista(c.passagens)) {
    const p = lerPassagem(x);
    if (p)
      passos.push({
        id: p.id,
        tipo: 'diretor',
        em: p.em,
        para: p.para,
        ...pedidoDoDiretor(p, nome),
      });
  }

  // 5. As tarefas dos agentes, em ordem (cada uma pode olhar as de antes).
  const notas = lista(c.notas).map((x) => {
    const v = objeto(x);
    return {
      em: texto(v.criado_em) ?? '',
      situacao: texto(v.situacao) ?? '',
      quem: texto(v.quem),
      decididoEm: texto(v.decidido_em),
    };
  });
  const feitos: PassoDoAgente[] = [];
  for (const t of [...tarefas].sort((a, b) => ms(a.em) - ms(b.em))) {
    const p = passoDaTarefa(t, { nome, notas, assinadas, titulos, antes: feitos });
    feitos.push(p);
  }
  passos.push(...feitos);
  passos.sort(ordenar);

  const temperatura = ehTemperatura(c.temperatura) ? c.temperatura : null;
  return {
    id: `c:${conversa}`,
    tipo: 'cliente',
    nome: texto(c.nome) ?? 'Cliente sem nome',
    assunto:
      assuntoDaConversa(tarefas, titulos) ??
      (c.com_quem === 'parceiro' ? 'Conversa com parceiro' : 'Conversa com cliente'),
    agora: comoEstaAgora(tarefas, texto(c.concluida), nome, agora),
    temperatura,
    conversa,
    passos,
  };
}

/** O imóvel e o que procura, do último "próximo passo" do Funil: "Sala comercial … (SA0012), aluguel". */
export function assuntoDaConversa(
  tarefas: readonly Pick<TarefaBruta, 'tarefa' | 'saida' | 'situacao'>[],
  titulos: Readonly<Record<string, string>>,
): string | null {
  const ultimo = [...tarefas]
    .reverse()
    .find((t) => t.tarefa === 'sugerir_passo' && t.situacao === 'feito');
  if (!ultimo) return null;
  return assuntoDoFunil(objeto(ultimo.saida), titulos);
}

export function assuntoDoFunil(
  saida: Obj,
  titulos: Readonly<Record<string, string>>,
): string | null {
  const pf = objeto(saida.perfil);
  const finalidade =
    pf.finalidade === 'locacao' ? 'aluguel' : pf.finalidade === 'venda' ? 'compra' : null;
  const imoveis = lista(saida.imoveis)
    .map((x) => texto(objeto(x).codigo))
    .filter((x): x is string => x !== null);
  if (imoveis.length) {
    const nomes = imoveis.slice(0, 2).map((cod) => {
      const t = tituloCurto(titulos[cod]);
      return t ? `${t} (${nomeDoImovel(cod)})` : nomeDoImovel(cod);
    });
    const mais = imoveis.length > 2 ? ` e mais ${imoveis.length - 2}` : '';
    return `${nomes.join(' · ')}${mais}${finalidade ? `, ${finalidade}` : ''}`;
  }
  const partes = [
    ...lista(pf.tipos).map((x) => (x === 'comercial' ? 'imóvel comercial' : texto(x))),
    ...lista(pf.bairros).map(texto),
    finalidade,
  ].filter(Boolean);
  return partes.length ? maiuscula(partes.join(' · ')) : null;
}

/** O que o Funil disse por último, e se o Corretor concluiu. */
function comoEstaAgora(
  tarefas: readonly TarefaBruta[],
  concluida: string | null,
  nome: string,
  agora: number,
): string {
  const funil = [...tarefas]
    .reverse()
    .find(
      (t) =>
        t.agente === 'funil' &&
        t.situacao === 'feito' &&
        (t.tarefa === 'sugerir_passo' || t.tarefa === 'ler_conversa'),
    );
  const o = funil?.saida ?? {};
  const situacao =
    funil?.tarefa === 'sugerir_passo'
      ? limpar(o.situacao, nome)
      : limpar(o.resumo ?? o.motivo, nome);
  const proximo =
    funil?.tarefa === 'sugerir_passo'
      ? limpar(o.falar, nome)
      : limpar(objeto(o.proximaAcao).descricao, nome);
  const partes: string[] = [];
  if (concluida) {
    partes.push(
      concluida === 'sem_interesse'
        ? 'O Corretor concluiu a conversa: não tem mais interesse.'
        : concluida === 'sumiu'
          ? 'O Corretor concluiu a conversa: parou de responder.'
          : concluida === 'despediu'
            ? 'O Corretor concluiu a conversa: se despediu.'
            : 'O Corretor concluiu a conversa: tinha terminado.',
    );
  }
  if (situacao) partes.push(situacao.endsWith('.') ? situacao : `${situacao}.`);
  if (proximo && !concluida)
    partes.push(`Próximo passo, segundo o Funil (${quando(funil!.em, agora)}): ${proximo}`);
  return partes.join(' ') || 'O Funil ainda não leu esta conversa.';
}

// ---------------------------------------------------------------------------
// Um dia de mercado e anúncios
// ---------------------------------------------------------------------------

/** O mesmo assunto na lista e no processo aberto. */
const assuntoDoMercado = (dia: string, coleta: boolean): string =>
  coleta
    ? `Coleta de ${diaDaSemana(dia)}, terrenos para captar e o público de cada anúncio`
    : 'Conselhos de venda e o público de cada anúncio';

export function montarProcessoDoMercado(
  bruto: unknown,
  agora: number = Date.now(),
): Processo | null {
  const v = objeto(bruto);
  const dia = texto(v.dia);
  if (!dia) return null;
  const titulos = Object.fromEntries(
    Object.entries(objeto(v.titulos)).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  );
  const passos: Passo[] = [];

  // A coleta: um passo só, com as fontes.
  const coletas = lista(v.coletas).map(objeto);
  if (coletas.length) {
    const ok = coletas.filter((x) => x.situacao === 'ok');
    const com = ok
      .filter((x) => (numero(x.quantos) ?? 0) > 0)
      .sort((a, b) => (numero(b.quantos) ?? 0) - (numero(a.quantos) ?? 0));
    const sem = ok.filter((x) => (numero(x.quantos) ?? 0) === 0);
    const erro = coletas.filter((x) => x.situacao === 'erro');
    const rodando = coletas.filter((x) => x.situacao !== 'ok' && x.situacao !== 'erro');
    const soma = (k: string) => ok.reduce((s, x) => s + (numero(x[k]) ?? 0), 0);
    const blocos: Bloco[] = [
      {
        rotulo: 'Anúncios lidos',
        texto: `${plural(soma('quantos'), 'anúncio', 'anúncios')}, ${plural(soma('novos'), 'novo', 'novos')}`,
        jeito: 'nota',
      },
    ];
    if (com.length)
      blocos.push({
        rotulo: `Com anúncios (${com.length})`,
        texto: com
          .map((x) => {
            const novos = numero(x.novos) ?? 0;
            return `${nomeDaFonte(String(x.fonte))} ${(numero(x.quantos) ?? 0).toLocaleString('pt-BR')}${novos ? ` (${plural(novos, 'novo', 'novos')})` : ''}`;
          })
          .join(' · '),
      });
    if (sem.length)
      blocos.push({
        rotulo: `Sem nada (${sem.length})`,
        texto: sem.map((x) => nomeDaFonte(String(x.fonte))).join(' · '),
      });
    if (erro.length)
      blocos.push({
        rotulo: `Com erro (${erro.length})`,
        texto: `${erro.map((x) => nomeDaFonte(String(x.fonte))).join(' · ')}: o site respondeu com erro. Tenta de novo na próxima coleta.`,
        jeito: 'erro',
      });
    if (rodando.length)
      blocos.push({
        rotulo: 'Ainda coletando',
        texto: rodando.map((x) => nomeDaFonte(String(x.fonte))).join(' · '),
      });
    passos.push({
      id: 'coleta',
      tipo: 'agente',
      agente: 'cientista',
      em: String(coletas[0]!.inicio),
      titulo: `Coletou o mercado em ${plural(coletas.length, 'fonte', 'fontes')}`,
      grupo: 'Coletou o mercado',
      blocos,
      para: 'diretor',
      leve: false,
      erro: false,
    });
  }

  // Os estudos dos imóveis: um passo só.
  const estudos = lista(v.estudos)
    .map(objeto)
    .filter((x) => texto(x.imovel_codigo));
  if (estudos.length) {
    const com = estudos.filter((x) => (numero(x.vantagens) ?? 0) > 0);
    const sem = estudos.filter((x) => !(numero(x.vantagens) ?? 0));
    const esp = objeto(v.esperando);
    const nEsp = numero(esp.vantagens) ?? 0;
    const blocos: Bloco[] = [];
    if (com.length)
      blocos.push({
        rotulo: `Achou vantagem em ${com.length}`,
        texto: com
          .map(
            (x) =>
              `${nomeDoImovel(String(x.imovel_codigo))}: ${plural(numero(x.vantagens) ?? 0, 'vantagem', 'vantagens')}`,
          )
          .join(' · '),
      });
    if (sem.length)
      blocos.push({
        rotulo: `Sem vantagem (${sem.length})`,
        texto: sem.map((x) => nomeDoImovel(String(x.imovel_codigo))).join(' · '),
      });
    if (nEsp > 0) {
      const desde = texto(esp.desde);
      blocos.push({
        rotulo: 'Esperando aprovação agora',
        texto: `${plural(nEsp, 'vantagem', 'vantagens')} de ${plural(numero(esp.imoveis) ?? 0, 'imóvel', 'imóveis')}${desde && diaDe(desde) !== dia ? `, algumas desde ${ddmm(diaDe(desde))}` : ''}`,
        jeito: 'destaque',
      });
    }
    blocos.push({
      rotulo: 'O que é',
      texto:
        'Compara o preço de cada imóvel nosso com os parecidos do mercado e escreve a vantagem que o Corretor pode falar ao cliente. Só vale depois que um admin aprova.',
    });
    passos.push({
      id: 'estudos',
      tipo: 'agente',
      agente: 'cientista',
      em: String(estudos[0]!.em),
      titulo: `Comparou ${plural(estudos.length, 'imóvel', 'imóveis')} da Imova com o mercado`,
      grupo: 'Comparou os imóveis com o mercado',
      blocos,
      para: 'admins',
      leve: false,
      erro: false,
    });
  }

  for (const x of lista(v.passagens)) {
    const p = lerPassagem(x);
    if (p)
      passos.push({
        id: p.id,
        tipo: 'diretor',
        em: p.em,
        para: p.para,
        ...pedidoDoDiretor(p, null),
      });
  }
  const feitos: PassoDoAgente[] = [];
  for (const t of lista(v.tarefas)
    .map(lerTarefa)
    .filter((t): t is TarefaBruta => t !== null)
    .sort((a, b) => ms(a.em) - ms(b.em))) {
    feitos.push(passoDaTarefa(t, { ...CONTEXTO_VAZIO('o cliente'), titulos, antes: feitos }));
  }
  passos.push(...feitos);
  passos.sort(ordenar);

  const conta = (f: (p: PassoDoAgente) => boolean) =>
    passos.filter((p): p is PassoDoAgente => p.tipo === 'agente' && !p.leve && f(p)).length;
  const terrenos = conta((p) => p.grupo === 'Achou terreno para captar');
  const publicos = conta((p) => p.grupo === 'Montou o público de um anúncio');
  const roteiros = conta((p) => p.grupo === 'Escreveu roteiro de ligação');
  const conselhos = conta((p) => p.grupo === 'Deu conselhos de venda');
  const esp = numero(objeto(v.esperando).vantagens) ?? 0;
  const feito = [
    terrenos
      ? plural(terrenos, 'terreno para a equipe conferir', 'terrenos para a equipe conferir')
      : null,
    conselhos
      ? plural(conselhos, 'anúncio com conselhos de venda', 'anúncios com conselhos de venda')
      : null,
    publicos ? plural(publicos, 'público pronto', 'públicos prontos') : null,
    roteiros ? plural(roteiros, 'roteiro de ligação', 'roteiros de ligação') : null,
  ].filter(Boolean);
  const agoraTexto = [
    feito.length ? `${maiuscula(feito.join(', '))}.` : null,
    estudos.length && esp > 0
      ? `${plural(esp, 'vantagem espera', 'vantagens esperam')} a aprovação de um admin.`
      : null,
  ]
    .filter(Boolean)
    .join(' ');
  return {
    id: `m:${dia}`,
    tipo: 'mercado',
    nome: 'Mercado e anúncios',
    assunto: assuntoDoMercado(dia, coletas.length > 0),
    agora:
      agoraTexto ||
      (diaCurto(dia, agora) === 'hoje'
        ? 'Nada pronto ainda hoje.'
        : 'Nada ficou pronto neste dia.'),
    temperatura: null,
    conversa: null,
    passos,
  };
}

// ---------------------------------------------------------------------------
// A lista dos processos
// ---------------------------------------------------------------------------

export interface ItemDaLista {
  readonly id: string;
  readonly tipo: 'cliente' | 'mercado';
  readonly nome: string;
  readonly assunto: string;
  readonly estado: string;
  readonly temperatura: Temperatura | null;
  readonly comeco: string;
  readonly fim: string;
  readonly agentes: readonly AgenteDoProcesso[];
  readonly conversa: string | null;
  readonly dia: string | null;
}

export interface ListaDosProcessos {
  readonly itens: readonly ItemDaLista[];
  readonly diretor: { hoje: number; ultima: { em: string; texto: string } | null };
}

const agentesDe = (v: unknown): AgenteDoProcesso[] => lista(v).filter(ehAgente);

/** O que o banco manda em `agentes_processos`; nulo para quem não é admin nem gestor. */
export function lerListaDosProcessos(
  bruto: unknown,
  agora: number = Date.now(),
): ListaDosProcessos | null {
  if (bruto === null || typeof bruto !== 'object') return null;
  const v = objeto(bruto);
  const titulos = Object.fromEntries(
    Object.entries(objeto(v.titulos)).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  );
  const clientes = lista(v.clientes)
    .map((x): ItemDaLista | null => {
      const c = objeto(x);
      const conversa = texto(c.conversation_id);
      const comeco = texto(c.comeco);
      const fim = texto(c.fim);
      if (!conversa || !comeco || !fim) return null;
      const nome = texto(c.nome) ?? 'Cliente sem nome';
      return {
        id: `c:${conversa}`,
        tipo: 'cliente',
        nome,
        assunto:
          assuntoDoFunil(objeto(c.funil), titulos) ??
          (c.com_quem === 'parceiro' ? 'Conversa com parceiro' : 'Conversa com cliente'),
        estado: estadoDaConversa(
          texto(c.concluida),
          texto(c.ultima_entrada),
          texto(c.ultima_saida),
          texto(c.nome),
          agora,
        ),
        temperatura: ehTemperatura(c.temperatura) ? c.temperatura : null,
        comeco,
        fim,
        agentes: agentesDe(c.agentes),
        conversa,
        dia: null,
      };
    })
    .filter((x): x is ItemDaLista => x !== null);
  const mercado = lista(v.mercado)
    .map((x): ItemDaLista | null => {
      const m = objeto(x);
      const dia = texto(m.dia);
      const comeco = texto(m.comeco);
      const fim = texto(m.fim);
      if (!dia || !comeco || !fim) return null;
      return {
        id: `m:${dia}`,
        tipo: 'mercado',
        nome: 'Mercado e anúncios',
        assunto: assuntoDoMercado(dia, m.coleta === true),
        estado: `${maiuscula(diaCurto(dia, agora))} · ${horaDe(comeco)} às ${horaDe(fim)}`,
        temperatura: null,
        comeco,
        fim,
        agentes: agentesDe(m.agentes),
        conversa: null,
        dia,
      };
    })
    .filter((x): x is ItemDaLista => x !== null);
  const d = objeto(v.diretor);
  const u = objeto(d.ultima);
  const uEm = texto(u.em);
  const uTarefa = texto(u.tarefa);
  return {
    itens: [...clientes, ...mercado].sort((a, b) => ms(b.fim) - ms(a.fim)),
    diretor: {
      hoje: Math.round(numero(d.hoje) ?? 0),
      ultima:
        uEm && uTarefa
          ? {
              em: uEm,
              texto: pedidoDoDiretor(
                {
                  tarefa: uTarefa,
                  porque: null,
                  quantos: Math.round(numero(u.quantos) ?? 1),
                  em: uEm,
                },
                null,
              ).titulo,
            }
          : null,
    },
  };
}

/** "Concluída · sem interesse", "Raissa escreveu hoje às 14:10", "Esperando resposta desde ontem às 09:30". */
export function estadoDaConversa(
  concluida: string | null,
  entrada: string | null,
  saida: string | null,
  nome: string | null,
  agora: number = Date.now(),
): string {
  if (concluida)
    return concluida === 'sem_interesse'
      ? 'Concluída · sem interesse'
      : concluida === 'sumiu'
        ? 'Concluída · parou de responder'
        : concluida === 'despediu'
          ? 'Concluída · se despediu'
          : 'Concluída';
  const e = entrada ? ms(entrada) : Number.NaN;
  const s = saida ? ms(saida) : Number.NaN;
  if (Number.isFinite(e) && (!Number.isFinite(s) || e > s)) {
    return `${nome ?? 'O cliente'} escreveu ${quando(entrada!, agora)}`;
  }
  if (Number.isFinite(s))
    return `Esperando resposta desde ${quando(saida!, agora).replace(/^em /, '')}`;
  return 'Sem mensagens no período';
}

// ---------------------------------------------------------------------------
// Quem fez o quê
// ---------------------------------------------------------------------------

export const doAgente = (p: Passo, a: AgenteDoProcesso): boolean =>
  (p.tipo === 'agente' && p.agente === a) || (a === 'diretor' && p.tipo === 'diretor');

export interface Resumo {
  readonly agente: AgenteDoProcesso;
  readonly total: number;
  readonly itens: readonly { texto: string; n: number }[];
}

/** Por agente, o que fez no processo, juntando o igual. Conta exatamente o que o filtro mostra. */
export function quemFezOQue(passos: readonly Passo[]): Resumo[] {
  return AGENTES_DO_PROCESSO.map((a): Resumo | null => {
    const l = passos.filter((p) => doAgente(p, a));
    if (!l.length) return null;
    const m = new Map<string, number>();
    for (const p of l) {
      const k = p.tipo === 'agente' ? p.grupo : p.tipo === 'diretor' ? p.titulo : '';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return { agente: a, total: l.length, itens: [...m].map(([t, n]) => ({ texto: t, n })) };
  }).filter((x): x is Resumo => x !== null);
}

// ---------------------------------------------------------------------------
// Por agente
// ---------------------------------------------------------------------------

export interface AcaoDoAgente {
  readonly passo: PassoDoAgente | PassoDoDiretor;
  /** O processo onde aconteceu ("c:<conversa>" ou "m:<dia>"). */
  readonly processo: string;
  readonly nomeDoProcesso: string;
}

/** O que o banco manda em `agentes_do_agente`, do mais novo para o mais antigo. */
export function lerAcoesDoAgente(bruto: unknown): AcaoDoAgente[] {
  if (bruto === null || typeof bruto !== 'object') return [];
  const v = objeto(bruto);
  const acoes: AcaoDoAgente[] = [];
  const onde = (conversa: string | null, em: string, nome: string | null) =>
    conversa
      ? { processo: `c:${conversa}`, nomeDoProcesso: nome ?? 'Cliente sem nome' }
      : { processo: `m:${diaDe(em)}`, nomeDoProcesso: 'Mercado e anúncios' };
  for (const x of lista(v.tarefas)) {
    const t = lerTarefa(x);
    if (!t) continue;
    const nome = t.nome ?? 'o cliente';
    acoes.push({
      passo: passoDaTarefa(t, CONTEXTO_VAZIO(nome)),
      ...onde(t.conversa, t.em, t.nome),
    });
  }
  for (const x of lista(v.passagens)) {
    const p = lerPassagem(x);
    if (!p) continue;
    acoes.push({
      passo: { id: p.id, tipo: 'diretor', em: p.em, para: p.para, ...pedidoDoDiretor(p, p.nome) },
      ...onde(p.conversa, p.em, p.nome),
    });
  }
  for (const x of lista(v.mudancas)) {
    const p = passoDaMudanca(x);
    const m = objeto(x);
    if (p) acoes.push({ passo: p, ...onde(texto(m.conversation_id), p.em, texto(m.nome)) });
  }
  for (const x of lista(v.etapas)) {
    const m = objeto(x);
    const p = passoDaEtapa(x, texto(m.nome) ?? 'o cliente');
    if (p) acoes.push({ passo: p, ...onde(texto(m.conversation_id), p.em, texto(m.nome)) });
  }
  return acoes
    .filter((a) => !(a.passo.tipo === 'agente' && a.passo.leve))
    .sort((a, b) => ms(b.passo.em) - ms(a.passo.em));
}

/**
 * O que um agente fez nos dias do mercado. A Cientista não trabalha em conversa e a coleta e os
 * estudos dela não passam pelo diário: "Por agente" dela vem dos dias do mercado já montados,
 * com os mesmos ids de passo (o "Ver no processo" acha o passo).
 */
export function acoesNoMercado(
  dias: readonly (Processo | null)[],
  agente: AgenteDoProcesso,
): AcaoDoAgente[] {
  const acoes: AcaoDoAgente[] = [];
  for (const d of dias) {
    if (!d) continue;
    for (const p of d.passos) {
      if (
        (p.tipo === 'agente' && p.agente === agente && !p.leve) ||
        (p.tipo === 'diretor' && agente === 'diretor')
      ) {
        acoes.push({ passo: p, processo: d.id, nomeDoProcesso: d.nome });
      }
    }
  }
  return acoes.sort((a, b) => ms(b.passo.em) - ms(a.passo.em));
}

/** A linha de baixo de cada ação em "Por agente": a fala, o destaque ou o primeiro bloco. */
export function principalDaAcao(p: PassoDoAgente | PassoDoDiretor): string {
  if (p.tipo === 'diretor') return maiuscula(p.texto);
  const b = p.blocos.find((x) => x.jeito === 'fala' || x.jeito === 'destaque') ?? p.blocos[0];
  return b ? b.texto : '';
}

/** "o cliente", "a equipe"... para "→ Entregou para". */
export function paraQuem(d: Destino, nome: string): string {
  switch (d) {
    case 'cliente':
      return nome;
    case 'equipe':
      return 'a equipe';
    case 'admins':
      return 'os admins';
    case 'time':
      return 'o Corretor e o Funil';
    case 'caderno':
      return 'o caderno (o que o Corretor sabe)';
    case 'ficha':
      return `a ficha de ${nome}`;
    case 'historico':
      return 'o histórico (só fica anotado, não muda o atendimento)';
    case 'diretor':
      return 'o Diretor';
  }
}
