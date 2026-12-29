/**
 * O aviso de decisão (25/11/2026), só na Imova e só para admin.
 *
 * Pedido do dono: "ao invés de passar a conversa para o corretor, a IA poderia somente
 * perguntar para os admins e os admins escolheriam a opção que a IA deve responder." Na
 * proposta de valor e na pergunta que só a Imova responde, a IA diz ao cliente que vai
 * verificar ("Vou repassar sua proposta ao diretor e te retorno"), NÃO passa a conversa e
 * pede a decisão. O cartão (`vigia-de-decisoes.tsx`) mostra o que o cliente escreveu e os
 * botões do protótipo aprovado:
 * - Proposta: Aceitar (a resposta leva o link da reunião online), Recusar, Negociar outro
 *   valor e Vou consultar o proprietário (o cliente é avisado, e o cartão continua aberto).
 * - Pergunta: as respostas que a IA sugeriu e Escrever outra resposta (a IA só ajusta o tom).
 *   Desde 08/12/2026, também "Já coloquei no caderno": o aviso fecha e a IA relê o caderno
 *   e responde; sem a resposta no caderno, o aviso volta (`public.ia_decisao_no_caderno`).
 *
 * COM A JANELA DE 24 H FECHADA (28/12/2026) a Meta não aceita texto livre: a resposta fica
 * GUARDADA e sai sozinha quando o cliente escrever. O cartão diz isso antes do clique, os
 * botões viram "Guardar a resposta" e o aviso depois não diz que saiu. A que espera
 * aparece na conversa (`resposta-guardada.tsx`).
 *
 * O banco é quem decide quem vê e quem pode, e é quem escreve a mensagem
 * (`public.ia_decisao_decidir`, migração 20261125200000). Os textos daqui são a prévia:
 * escritos igual aos do banco (`app.ia_decisao_texto`).
 */
import { createClient } from '@/lib/supabase/client';

export type TipoDeDecisao = 'proposta' | 'pergunta';
export type SituacaoDaDecisao = 'aberta' | 'consultando';
export type Escolha =
  'aceitar' | 'recusar' | 'contraproposta' | 'consultar' | 'sugestao' | 'escrita';

export interface Sugestao {
  readonly rotulo: string;
  readonly resposta: string;
}

export interface DecisaoDaIa {
  readonly id: string;
  readonly conversaId: string;
  readonly cliente: string;
  /** "Paula", quando o nome parece de gente: é como a mensagem chama o cliente. */
  readonly primeiroNome: string | null;
  /** Para onde vai "Ver conversa". */
  readonly caminho: string;
  readonly tipo: TipoDeDecisao;
  readonly situacao: SituacaoDaDecisao;
  /** As palavras do cliente. */
  readonly pergunta: string;
  /** O que a IA já respondeu ("Vou verificar e te retorno."). */
  readonly respostaDaIa: string | null;
  readonly sugestoes: readonly Sugestao[];
  readonly codigo: string | null;
  /** Como o cliente reconhece: "o terreno em Capim Macio". */
  readonly imovel: string | null;
  /** O título: "Terreno em Capim Macio". */
  readonly titulo: string | null;
  readonly area: number | null;
  readonly valorAnunciado: number | null;
  readonly valorProposto: number | null;
  readonly consultandoPor: string | null;
  readonly consultandoEm: string | null;
  readonly criadoEm: string;
  /** Quantos lembretes já valem (30/11/2026); 0 = só o primeiro aviso. */
  readonly lembrete: number;
  /** Voltou depois do "Já coloquei no caderno": o caderno não tinha a resposta (08/12/2026). */
  readonly voltouDoCaderno: boolean;
  /** E a IA já tinha respondido uma parte com o caderno. */
  readonly voltouComParte: boolean;
  /**
   * Até quando a resposta sai na hora (28/12/2026). `null` = o cliente nunca escreveu, e a
   * janela não existe. `undefined` = o banco não disse: a tela não afirma nada.
   */
  readonly janelaAte: string | null | undefined;
  /** O cliente recebeu a mensagem de que a proposta está com o proprietário. */
  readonly clienteAvisado: boolean;
}

export const CHAVE_DAS_DECISOES = ['ia-decisoes'] as const;

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

const inteiro = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0
    ? Math.round(v)
    : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v)
      ? Math.round(Number(v))
      : null;

function lerSugestoes(v: unknown): Sugestao[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((s) => {
      const o = (s ?? {}) as Record<string, unknown>;
      const rotulo = texto(o.rotulo);
      const resposta = texto(o.resposta);
      return rotulo === null || resposta === null ? null : { rotulo, resposta };
    })
    .filter((s): s is Sugestao => s !== null)
    .slice(0, 3);
}

/** Uma decisão como o banco devolve; null quando falta o que o cartão precisa. */
export function lerDecisao(valor: unknown): DecisaoDaIa | null {
  if (valor === null || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  const id = texto(v.id);
  const conversaId = texto(v.conversa_id);
  const criadoEm = texto(v.criado_em);
  const pergunta = texto(v.pergunta);
  if (id === null || conversaId === null || criadoEm === null || pergunta === null) return null;
  const valorProposto = inteiro(v.valor_proposto);
  // Proposta sem valor não tem o que aceitar: o cartão a mostra como pergunta.
  const tipo: TipoDeDecisao =
    v.tipo === 'proposta' && valorProposto !== null ? 'proposta' : 'pergunta';
  return {
    id,
    conversaId,
    cliente: texto(v.cliente) ?? 'Um cliente',
    primeiroNome: texto(v.primeiro_nome),
    caminho: texto(v.caminho) ?? '/conversas',
    tipo,
    situacao: v.situacao === 'consultando' ? 'consultando' : 'aberta',
    pergunta,
    respostaDaIa: texto(v.resposta_da_ia),
    sugestoes: tipo === 'pergunta' ? lerSugestoes(v.sugestoes) : [],
    codigo: texto(v.imovel_codigo),
    imovel: texto(v.imovel),
    titulo: texto(v.titulo),
    area: inteiro(v.area),
    valorAnunciado: inteiro(v.valor_anunciado),
    valorProposto,
    consultandoPor: texto(v.consultando_por),
    consultandoEm: texto(v.consultando_em),
    criadoEm,
    lembrete: inteiro(v.lembrete) ?? 0,
    voltouDoCaderno: v.voltou_do_caderno === true,
    voltouComParte: v.voltou_do_caderno === true && v.voltou_com_parte === true,
    janelaAte: 'janela_ate' in v ? texto(v.janela_ate) : undefined,
    clienteAvisado: v.cliente_avisado !== false,
  };
}

/** As decisões abertas, da mais antiga à mais nova. Quem não é admin recebe lista vazia. */
export async function lerDecisoesAbertas(): Promise<DecisaoDaIa[]> {
  const { data, error } = await createClient().rpc('ia_decisoes_abertas');
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : [])
    .map(lerDecisao)
    .filter((d): d is DecisaoDaIa => d !== null);
}

// ------------------------------------------------------------------ a janela de 24 h

/** Por quantos dias a resposta guardada espera o cliente (o banco é quem conta). */
export const DIAS_DA_GUARDADA = 7;

const NATAL = 'America/Fortaleza';
const DIA = new Intl.DateTimeFormat('en-CA', { timeZone: NATAL });
const HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: NATAL,
  hour: '2-digit',
  minute: '2-digit',
});
const DIA_E_MES = new Intl.DateTimeFormat('pt-BR', {
  timeZone: NATAL,
  day: '2-digit',
  month: '2-digit',
});

/** "hoje às 21:17", "ontem às 12:26", "amanhã às 08:10", "em 26/12 às 12:48", no fuso de Natal. */
export function diaEHora(iso: string, agora: number): string {
  const quando = new Date(iso);
  const dia = DIA.format(quando);
  const hora = HORA.format(quando);
  if (dia === DIA.format(agora)) return `hoje às ${hora}`;
  if (dia === DIA.format(agora - 86_400_000)) return `ontem às ${hora}`;
  if (dia === DIA.format(agora + 86_400_000)) return `amanhã às ${hora}`;
  return `em ${DIA_E_MES.format(quando)} às ${hora}`;
}

export interface JanelaDaDecisao {
  /** Fechada: a resposta fica guardada em vez de sair. */
  readonly fechada: boolean;
  /** O que o cartão diz da janela; null quando o banco não disse. */
  readonly frase: string | null;
}

export function janelaDaDecisao(d: Pick<DecisaoDaIa, 'janelaAte'>, agora: number): JanelaDaDecisao {
  if (d.janelaAte === undefined) return { fechada: false, frase: null };
  if (d.janelaAte === null) {
    return { fechada: true, frase: 'O cliente ainda não escreveu pelo WhatsApp.' };
  }
  const quando = diaEHora(d.janelaAte, agora);
  return Date.parse(d.janelaAte) > agora
    ? { fechada: false, frase: `Dá para responder até ${quando}.` }
    : { fechada: true, frase: `A janela de 24 h fechou ${quando}.` };
}

// ------------------------------------------------------------------ os valores

/** R$ 4.000.000 (como o banco escreve). */
export function reais(valor: number): string {
  return `R$ ${Math.round(valor)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** O valor curto do botão: "R$ 4 milhões", "R$ 4,3 milhões", "R$ 450 mil"; senão, inteiro. */
export function valorCurto(valor: number): string {
  if (valor >= 1_000_000 && valor % 100_000 === 0) {
    const milhoes = valor / 1_000_000;
    return `R$ ${String(milhoes).replace('.', ',')} ${milhoes === 1 ? 'milhão' : 'milhões'}`;
  }
  if (valor < 1_000_000 && valor >= 1_000 && valor % 1_000 === 0) return `R$ ${valor / 1_000} mil`;
  return reais(valor);
}

/** "11% abaixo do anunciado" (ou acima); null sem os dois valores. */
export function diferencaDoAnunciado(d: DecisaoDaIa): string | null {
  if (d.valorProposto === null || d.valorAnunciado === null) return null;
  const pct = Math.round((1 - d.valorProposto / d.valorAnunciado) * 100);
  if (pct === 0) return 'igual ao anunciado';
  return pct > 0 ? `${pct}% abaixo do anunciado` : `${-pct}% acima do anunciado`;
}

/** O valor que o admin digitou ("4.300.000", "4300000"), ou null. */
export function lerValorDigitado(digitado: string): number | null {
  const digitos = digitado.replace(/,\d{1,2}$/, '').replace(/\D/g, '');
  if (digitos === '' || digitos.length > 12) return null;
  const n = Number(digitos);
  return n > 0 ? n : null;
}

// ------------------------------------------------------------------ as prévias

function pelo(imovel: string | null): string {
  if (imovel?.startsWith('o ')) return `pelo ${imovel.slice(2)}`;
  if (imovel?.startsWith('a ')) return `pela ${imovel.slice(2)}`;
  return 'pelo imóvel';
}

function sujeito(imovel: string | null): string {
  return imovel !== null && /^(o|a) /.test(imovel)
    ? imovel.charAt(0).toUpperCase() + imovel.slice(1)
    : 'O imóvel';
}

/**
 * O que o cliente vai receber em cada botão da proposta. Escrito igual a
 * `app.ia_decisao_texto` (o banco é quem manda; isto é a prévia). No aceitar, o link da
 * reunião vai embaixo.
 */
export function textoDaProposta(
  qual: 'aceitar' | 'recusar' | 'contraproposta' | 'consultar',
  d: DecisaoDaIa,
  valor: number | null = null,
): string {
  const nome = d.primeiroNome;
  const prop = d.valorProposto === null ? 'o valor proposto' : reais(d.valorProposto);
  switch (qual) {
    case 'consultar':
      return `${nome === null ? 'Sua' : `${nome}, sua`} proposta de ${prop} já está com o proprietário. Assim que ele responder, te aviso por aqui.`;
    case 'aceitar':
      return `Boa notícia${nome === null ? '' : `, ${nome}`}: o proprietário aceitou sua proposta de ${prop} ${pelo(d.imovel)}. Para seguirmos, é só escolher o melhor dia e horário para conversarmos pelo link abaixo.`;
    case 'recusar':
      return `${nome === null ? 'O' : `${nome}, o`} proprietário não aceitou a proposta de ${prop}.${
        d.valorAnunciado === null
          ? ''
          : ` ${sujeito(d.imovel)} segue por ${reais(d.valorAnunciado)}.`
      } Se quiser fazer outra proposta, é só me dizer.`;
    case 'contraproposta':
      return `${nome === null ? 'O' : `${nome}, o`} proprietário não chegou aos ${prop}, mas aceita ${
        valor === null ? 'outro valor' : reais(valor)
      } ${pelo(d.imovel)}. Se fizer sentido para você, é só me dizer.`;
  }
}

// ------------------------------------------------------------------ a decisão

export interface ResultadoDaDecisao {
  readonly ok: boolean;
  readonly motivo: string | null;
  readonly mensagemSaiu: boolean;
  /** "ia" (a IA continua na conversa) ou "admin" (alguém tinha assumido a conversa). */
  readonly como: string | null;
  /** "Escrever outra resposta": a IA escreve a mensagem em seguida. */
  readonly iaEscreve: boolean;
  /** A janela fechou: a resposta espera o cliente escrever (28/12/2026). */
  readonly guardada: boolean;
  readonly janelaFechada: boolean;
  /** Quem decidiu antes (no `ja_decidido`). */
  readonly por: string | null;
}

export function lerResultado(valor: unknown): ResultadoDaDecisao {
  const v = (valor ?? {}) as Record<string, unknown>;
  return {
    ok: v.ok === true,
    motivo: texto(v.motivo),
    mensagemSaiu: v.mensagem_saiu === true,
    como: texto(v.como),
    iaEscreve: v.ia_escreve === true,
    guardada: v.guardada === true,
    janelaFechada: v.janela_fechada === true,
    por: texto(v.por),
  };
}

export async function decidir(
  id: string,
  escolha: Escolha,
  extras: { valor?: number | null; texto?: string | null; sugestao?: number | null } = {},
): Promise<ResultadoDaDecisao> {
  const { data, error } = await createClient().rpc('ia_decisao_decidir', {
    p_id: id,
    p_escolha: escolha,
    ...(extras.valor == null ? {} : { p_valor: extras.valor }),
    ...(extras.texto == null || extras.texto.trim() === '' ? {} : { p_texto: extras.texto.trim() }),
    ...(extras.sugestao == null ? {} : { p_sugestao: extras.sugestao }),
  });
  if (error) throw new Error(error.message);
  return lerResultado(data);
}

// ------------------------------------------------------------------ ignorar

export interface ResultadoDoIgnorar {
  readonly ok: boolean;
  /** Por que não ignorou (ja_decidido, nao_existe, sem_permissao). */
  readonly motivo: string | null;
  /** Quem decidiu antes (no `ja_decidido`). */
  readonly por: string | null;
}

export function lerResultadoDoIgnorar(valor: unknown): ResultadoDoIgnorar {
  const v = (valor ?? {}) as Record<string, unknown>;
  return { ok: v.ok === true, motivo: texto(v.motivo), por: texto(v.por) };
}

/**
 * "Já respondi" (o "Ignorar" de 21/12/2026): o aviso some para todos os admins e nada mais
 * acontece: nenhuma mensagem ao cliente, a IA fica como estava.
 */
export async function ignorar(id: string): Promise<ResultadoDoIgnorar> {
  const { data, error } = await createClient().rpc('ia_decisao_ignorar', { p_id: id });
  if (error) throw new Error(error.message);
  return lerResultadoDoIgnorar(data);
}

/** O aviso depois do "Já respondi", em palavras de quem usa. */
export function avisoDoIgnorar(r: ResultadoDoIgnorar): Aviso {
  if (r.ok)
    return { titulo: 'Aviso fechado', descricao: 'Nada foi mandado ao cliente.', tom: 'sucesso' };
  switch (r.motivo) {
    case 'ja_decidido':
      return {
        titulo: 'Outro admin já respondeu',
        descricao: r.por === null ? null : `Quem respondeu: ${r.por}.`,
        tom: 'aviso',
      };
    case 'nao_existe':
      return { titulo: 'Este aviso não existe mais', descricao: null, tom: 'aviso' };
    case 'sem_permissao':
      return { titulo: 'Só admin responde a IA', descricao: null, tom: 'erro' };
    default:
      return { titulo: 'Não deu para fechar o aviso', descricao: 'Tente de novo.', tom: 'erro' };
  }
}

// ------------------------------------------------------------------ a IA encerra

export interface ResultadoDoEncerrar extends ResultadoDoIgnorar {
  readonly mensagemSaiu: boolean;
  /** "ia" (a IA segue na conversa) ou "admin" (alguém tinha assumido a conversa). */
  readonly como: string | null;
}

export function lerResultadoDoEncerrar(valor: unknown): ResultadoDoEncerrar {
  const v = (valor ?? {}) as Record<string, unknown>;
  return {
    ...lerResultadoDoIgnorar(valor),
    mensagemSaiu: v.mensagem_saiu === true,
    como: texto(v.como),
  };
}

/**
 * O texto exato que o cliente vai receber no "A IA encerra". Quem escreve é o banco (o assunto
 * sai por palavra-chave, sem IA): a tela só mostra.
 */
export async function previaDeEncerrar(id: string): Promise<string | null> {
  const { data, error } = await createClient().rpc('ia_decisao_encerrar_previa', { p_id: id });
  if (error) throw new Error(error.message);
  return texto(data);
}

/**
 * "A IA encerra" (29/12/2026): a pergunta que ninguém vai responder. O cliente recebe uma frase
 * gentil dizendo que não deu para confirmar, e a IA segue a conversa. Só com a janela aberta.
 */
export async function encerrar(id: string): Promise<ResultadoDoEncerrar> {
  const { data, error } = await createClient().rpc('ia_decisao_encerrar', { p_id: id });
  if (error) throw new Error(error.message);
  return lerResultadoDoEncerrar(data);
}

/** O aviso depois do "A IA encerra", em palavras de quem usa. */
export function avisoDoEncerrar(r: ResultadoDoEncerrar, primeiroNome: string | null): Aviso {
  const cliente = primeiroNome ?? 'o cliente';
  if (r.ok && r.mensagemSaiu)
    return {
      titulo: r.como === 'admin' ? 'Mensagem enviada' : `A IA avisou ${cliente}`,
      descricao:
        r.como === 'admin'
          ? 'Ela saiu no seu nome, porque a IA está parada nesta conversa.'
          : 'Ela segue atendendo a conversa.',
      tom: 'sucesso',
    };
  if (r.ok)
    return {
      titulo: 'Aviso fechado',
      descricao: `A equipe já tinha respondido ${cliente}, então nada foi mandado.`,
      tom: 'sucesso',
    };
  switch (r.motivo) {
    case 'janela_fechada':
      return {
        titulo: 'A janela de 24 h fechou',
        descricao: `Nada foi mandado, e o aviso continua aqui até ${cliente} escrever.`,
        tom: 'aviso',
      };
    case 'nao_saiu':
      return {
        titulo: 'A mensagem não saiu',
        descricao: 'O aviso continua aqui. Veja a conversa antes de fechar.',
        tom: 'erro',
      };
    default:
      return avisoDoIgnorar(r);
  }
}

// ------------------------------------------------------------------ já coloquei no caderno

export interface ResultadoDoCaderno {
  readonly ok: boolean;
  /** A IA vai reler o caderno e responder o cliente. */
  readonly iaResponde: boolean;
  /** Por que só fechou (time_ja_respondeu, ia_parada, sem_orcamento) ou não fechou. */
  readonly motivo: string | null;
  readonly por: string | null;
}

export function lerResultadoDoCaderno(valor: unknown): ResultadoDoCaderno {
  const v = (valor ?? {}) as Record<string, unknown>;
  return {
    ok: v.ok === true,
    iaResponde: v.ia_responde === true,
    motivo: texto(v.motivo),
    por: texto(v.por),
  };
}

/** "Já coloquei no caderno" (08/12/2026): fecha o aviso e manda a IA reler o caderno. */
export async function jaNoCaderno(id: string): Promise<ResultadoDoCaderno> {
  const { data, error } = await createClient().rpc('ia_decisao_no_caderno', { p_id: id });
  if (error) throw new Error(error.message);
  return lerResultadoDoCaderno(data);
}

/** O aviso depois do "Já coloquei no caderno", em palavras de quem usa. */
export function avisoDoCaderno(r: ResultadoDoCaderno, nome: string | null): Aviso {
  const cliente = nome ?? 'o cliente';
  if (!r.ok) {
    switch (r.motivo) {
      case 'ja_decidido':
        return {
          titulo: 'Outro admin já respondeu',
          descricao: r.por === null ? null : `Quem respondeu: ${r.por}.`,
          tom: 'aviso',
        };
      case 'nao_existe':
        return { titulo: 'Este aviso não existe mais', descricao: null, tom: 'aviso' };
      case 'sem_permissao':
        return { titulo: 'Só admin responde a IA', descricao: null, tom: 'erro' };
      case 'janela_fechada':
        return {
          titulo: 'A IA não consegue responder agora',
          descricao: `A janela de 24 h fechou. Escreva a resposta no aviso: ela fica guardada e sai quando ${cliente} escrever.`,
          tom: 'aviso',
        };
      default:
        return { titulo: 'Não deu para fechar o aviso', descricao: 'Tente de novo.', tom: 'erro' };
    }
  }
  if (r.iaResponde) {
    return {
      titulo: `A IA vai reler o caderno e responder ${cliente}`,
      descricao: 'Se a resposta não estiver no caderno, o aviso volta para vocês.',
      tom: 'sucesso',
    };
  }
  switch (r.motivo) {
    case 'time_ja_respondeu':
      return {
        titulo: 'Aviso fechado',
        descricao: `Alguém da equipe já respondeu ${cliente}, então a IA não manda nada de novo.`,
        tom: 'sucesso',
      };
    case 'ia_parada':
      return {
        titulo: 'Aviso fechado, mas a IA está parada nessa conversa',
        descricao: `Ninguém respondeu ${cliente} ainda. Responda pela conversa.`,
        tom: 'aviso',
      };
    case 'sem_orcamento':
      return {
        titulo: 'Aviso fechado, mas a IA chegou ao limite de gasto do mês',
        descricao: `Ninguém respondeu ${cliente} ainda. Responda pela conversa.`,
        tom: 'aviso',
      };
    default:
      return {
        titulo: 'Aviso fechado',
        descricao: `A IA não vai responder ${cliente}. Responda pela conversa.`,
        tom: 'aviso',
      };
  }
}

export interface Aviso {
  readonly titulo: string;
  readonly descricao: string | null;
  readonly tom: 'sucesso' | 'aviso' | 'erro';
}

const NAO_SAIU =
  'A decisão ficou registrada, mas a mensagem não saiu. Fale com o cliente pela conversa.';

/** O aviso depois da decisão, em palavras de quem usa. */
export function avisoDoResultado(
  escolha: Escolha,
  r: ResultadoDaDecisao,
  nome: string | null = null,
): Aviso {
  if (!r.ok) {
    switch (r.motivo) {
      case 'ja_decidido':
        return {
          titulo: 'Outro admin já respondeu',
          descricao: r.por === null ? null : `Quem respondeu: ${r.por}.`,
          tom: 'aviso',
        };
      case 'nao_existe':
        return { titulo: 'Este aviso não existe mais', descricao: null, tom: 'aviso' };
      case 'sem_permissao':
        return { titulo: 'Só admin responde a IA', descricao: null, tom: 'erro' };
      case 'valor_invalido':
        return { titulo: 'Digite o valor que vocês aceitam', descricao: null, tom: 'erro' };
      case 'texto_vazio':
        return { titulo: 'Escreva o que a IA deve dizer', descricao: null, tom: 'erro' };
      default:
        return { titulo: 'Não deu para responder', descricao: 'Tente de novo.', tom: 'erro' };
    }
  }
  if (r.guardada) {
    return {
      titulo: 'Resposta guardada, ainda não enviada',
      descricao: `A janela de 24 h fechou. Ela sai sozinha quando ${nome ?? 'o cliente'} escrever, em até ${DIAS_DA_GUARDADA} dias. Para puxar a conversa, mande o cumprimento.`,
      tom: 'aviso',
    };
  }
  if (r.iaEscreve) {
    return {
      titulo: 'A IA vai responder o cliente',
      descricao: 'Ela escreve a sua resposta com o tom certo, sem acrescentar nada.',
      tom: 'sucesso',
    };
  }
  if (escolha === 'consultar' && r.janelaFechada) {
    return {
      titulo: 'Consulta ao proprietário registrada',
      descricao:
        'O cliente não foi avisado, porque a janela de 24 h fechou. O aviso continua aberto até vocês responderem.',
      tom: 'aviso',
    };
  }
  if (!r.mensagemSaiu) return { titulo: 'Decisão registrada', descricao: NAO_SAIU, tom: 'aviso' };
  const quem = r.como === 'admin' ? 'A mensagem saiu em seu nome' : 'A IA respondeu o cliente';
  if (escolha === 'consultar') {
    return {
      titulo: 'O cliente sabe que a proposta está com o proprietário',
      descricao: 'O aviso continua aberto até vocês responderem.',
      tom: 'sucesso',
    };
  }
  return { titulo: quem, descricao: 'A conversa continua com a IA.', tom: 'sucesso' };
}

/**
 * O que esta pessoa já viu: a decisão e, depois, cada lembrete dela (30/11/2026). O
 * primeiro aviso continua sendo o id puro, para não tocar de novo o que já foi visto.
 */
export function chaveDoAviso(d: Pick<DecisaoDaIa, 'id' | 'lembrete'>): string {
  return d.lembrete > 0 ? `${d.id}:${d.lembrete}` : d.id;
}

/** As decisões (e os lembretes) que esta pessoa ainda não viu, para tocar só no que é novo. */
export function decisoesNaoVistas(
  decisoes: readonly DecisaoDaIa[],
  vistas: ReadonlySet<string>,
): DecisaoDaIa[] {
  return decisoes.filter((d) => !vistas.has(chaveDoAviso(d)));
}

/** A linha da notificação do sistema. */
export function linhaDaDecisao(d: DecisaoDaIa): string {
  return d.tipo === 'proposta' && d.valorProposto !== null
    ? `${d.cliente} oferece ${reais(d.valorProposto)}${d.imovel === null ? '' : ` ${pelo(d.imovel)}`}`
    : `${d.cliente} perguntou: “${d.pergunta}”`;
}

/**
 * A conversa do aviso, para a tela de Conversas abrir sem navegar (28/12/2026): com ela já
 * aberta, trocar só o endereço não troca a conversa, e "Ver conversa" não fazia nada.
 * Endereço que não é de conversa (o reserva `/conversas`) devolve `null`.
 */
export function alvoDoCaminho(
  caminho: string,
): { conversaId: string; organizacaoId: string | null } | null {
  const [rota, busca = ''] = caminho.split('?');
  if (rota !== '/conversas') return null;
  const params = new URLSearchParams(busca);
  const conversaId = params.get('conversa') ?? params.get('cliente');
  return conversaId === null || conversaId === ''
    ? null
    : { conversaId, organizacaoId: params.get('org') };
}
