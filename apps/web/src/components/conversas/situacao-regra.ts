import { EMPRESA } from '@/lib/empresa';
import { definicaoTemperatura } from '@/components/temperatura/escala-termica';
import {
  camposDoResumo,
  fraseDoMotivo,
  linhaDoOrcamento,
  linhaDosImoveis,
  type ResumoDaPassagem,
} from '@/components/ia-que-atende/resumo-da-passagem-formatos';
import { esperaDesde } from '@/components/meu-dia/painel/formatos';

import { dataHoraCompleta, hora, rotuloDoDia } from './formatos';
import { JANELA_APERTADA_MIN, tempoCurto } from './mensagens';
import type { EstadoDaJanela } from './tipos';

/**
 * A SITUAÇÃO DA CONVERSA NUMA LINHA (29/12/2026, protótipo A): só as contas, sem React.
 *
 * Pedido do usuário: a tela da conversa estava "extremamente poluída, principalmente
 * quando há avisos da IA", e ele quer "continuar sabendo de todas as informações". Cada
 * aviso tinha a sua faixa (janela, ligação perdida, passagem da IA, perfil) ou o seu
 * cartão em cima da caixa de escrever (janela apertada, quem atende, resposta guardada,
 * espera). Aqui se decide:
 *
 *   * o que a linha DIZ (`oQueFazer`): uma coisa só, a que muda o que a pessoa faz agora;
 *   * o que é AVISO (`avisosDaConversa`): o que pede alguém, e sai quando é resolvido;
 *   * o resto é FATO (janela, quem atende, IA, como chegou, perfil), que a ficha lista.
 *
 * Nada some da tela: o que saiu da faixa está na ficha, e o número de avisos fica à vista.
 */
export const SITUACAO_NUMA_LINHA: boolean = EMPRESA.modulos.situacaoNumaLinha;

/** A partir de quanto tempo de espera ela vira aviso (a mesma hora do "Já resolvi"). */
export const ESPERA_VIRA_AVISO_MIN = 60;

export type TomDoAviso = 'urgente' | 'ia' | 'calmo';

export type Aviso = {
  id: 'resposta' | 'ligacao' | 'transferida' | 'ganho' | 'retorno' | `guardada:${string}`;
  tom: TomDoAviso;
  titulo: string;
  detalhe: string | null;
  /** O prazo para responder de graça, quando a janela está para fechar. */
  prazo: string | null;
};

/** O que a tela já sabe da conversa, em valores simples. */
export type EntradaDaSituacao = {
  agora: number;
  nome: string;
  janela: EstadoDaJanela;
  /** A frase da ligação perdida (`fraseDaFaixa`), quando há uma. */
  ligacaoPerdida: string | null;
  /** A IA passou a conversa e ninguém da equipe respondeu depois. */
  passagem: { para: string | null; em: string } | null;
  /** Depois de passar, a IA continua respondendo o resto (a dúvida é da equipe). */
  iaSegue: boolean;
  esperandoDesde: string | null;
  guardadas: readonly { id: string; texto: string }[];
  /** O dia em que a IA vai chamar, porque o cliente pediu (30/12/2026). */
  retorno?: { frase: string; detalhe: string } | null;
  /** A última transferência com nota, enquanto ninguém respondeu depois dela. */
  transferencia: { por: string; nota: string } | null;
  /** Negócio ganho e a ficha ainda em Clientes. */
  ganhou: boolean;
};

/** "às 12:27", "ontem às 13:14", "em 22/12 às 09:20": o dia só quando não é hoje. */
export function quando(iso: string, agora: Date = new Date()): string {
  const dia = rotuloDoDia(iso, agora);
  if (dia.palavra === 'hoje') return `às ${hora(iso)}`;
  if (dia.palavra === 'ontem') return `ontem às ${hora(iso)}`;
  return `em ${dia.numero ?? dia.completo} às ${hora(iso)}`;
}

/** O que pede alguém agora, do mais urgente para o menos. */
export function avisosDaConversa(e: EntradaDaSituacao): Aviso[] {
  const avisos: Aviso[] = [];
  const resposta = avisoDeResposta(e);
  if (resposta) avisos.push(resposta);
  if (e.ligacaoPerdida) {
    avisos.push({
      id: 'ligacao',
      tom: 'urgente',
      titulo: 'Ligação perdida',
      detalhe: e.ligacaoPerdida,
      prazo: null,
    });
  }
  for (const g of e.guardadas) {
    avisos.push({
      id: `guardada:${g.id}`,
      tom: 'calmo',
      titulo: `Resposta guardada: sai sozinha quando ${e.nome} escrever`,
      detalhe: `“${g.texto}”`,
      prazo: null,
    });
  }
  if (e.retorno) {
    avisos.push({
      id: 'retorno',
      tom: 'calmo',
      titulo: e.retorno.frase,
      detalhe: e.retorno.detalhe,
      prazo: null,
    });
  }
  if (e.transferencia) {
    avisos.push({
      id: 'transferida',
      tom: 'calmo',
      titulo: `Transferida por ${e.transferencia.por}`,
      detalhe: `“${e.transferencia.nota}”`,
      prazo: null,
    });
  }
  if (e.ganhou) {
    avisos.push({
      id: 'ganho',
      tom: 'calmo',
      titulo: 'Negócio ganho',
      detalhe: 'Mudar o perfil para Parceiro?',
      prazo: null,
    });
  }
  return avisos;
}

/**
 * A espera, a passagem da IA e a janela para fechar contam a mesma história ("o cliente
 * está sem resposta") e são UM aviso só (29/12/2026, a ficha em abas): há quanto tempo, por
 * quê, e até quando dá para responder de graça. Eram três, com a hora repetida.
 */
function avisoDeResposta(e: EntradaDaSituacao): Aviso | null {
  const espera = esperaHaMuito(e.esperandoDesde, e.agora);
  const fecha =
    e.janela.situacao === 'aberta' && e.janela.restanteMin <= JANELA_APERTADA_MIN
      ? hora(e.janela.expiraEm)
      : null;
  if (!espera && !e.passagem && !fecha) return null;

  const passou = e.passagem ? `A IA passou para ${e.passagem.para ?? 'a equipe'}` : null;
  const segue = e.passagem && e.iaSegue ? ' A IA segue respondendo o resto.' : '';
  if (espera) {
    return {
      id: 'resposta',
      tom: 'urgente',
      titulo: esperaDesde(e.esperandoDesde, e.agora),
      detalhe: passou ? `${passou} e ninguém respondeu.${segue}` : null,
      prazo: fecha ? `Responda até as ${fecha}. Depois, só modelo aprovado.` : null,
    };
  }
  if (e.passagem) {
    return {
      id: 'resposta',
      tom: fecha ? 'urgente' : 'ia',
      titulo: `${passou} ${quando(e.passagem.em, new Date(e.agora))}`,
      detalhe: `Ninguém da equipe respondeu ainda.${segue}`,
      prazo: fecha ? `Responda até as ${fecha}. Depois, só modelo aprovado.` : null,
    };
  }
  return {
    id: 'resposta',
    tom: 'urgente',
    titulo: `A janela fecha às ${fecha}`,
    detalhe: null,
    prazo: 'Depois, só modelo aprovado.',
  };
}

function esperaHaMuito(desde: string | null, agora: number): boolean {
  if (!desde) return false;
  const t = Date.parse(desde);
  return !Number.isNaN(t) && agora - t >= ESPERA_VIRA_AVISO_MIN * 60_000;
}

/** "1 aviso", "4 avisos"; sem nenhum, o botão continua lá e diz "Detalhes". */
export function rotuloDosAvisos(quantos: number): string {
  if (quantos === 0) return 'Detalhes';
  return quantos === 1 ? '1 aviso' : `${quantos} avisos`;
}

export type OQueFazer = {
  icone:
    | 'concluida'
    | 'parou'
    | 'guardada'
    | 'retorno'
    | 'passo'
    | 'aviso'
    | 'ia'
    | 'em_dia'
    | 'sem_leitura';
  /** "Próximo passo", na frente do texto; o resto fala sozinho. */
  rotulo: string | null;
  texto: string;
};

/**
 * A frase da linha: uma só, na ordem do que manda no que a pessoa faz. Conversa
 * concluída e quem pediu para sair vêm antes do próximo passo, que ali não vale; a
 * resposta guardada também, para ninguém escrever a mesma coisa.
 */
export function oQueFazer(e: {
  concluida: string | null;
  naoContatar: boolean;
  nome: string;
  guardadas: number;
  proximoPasso: string | null;
  avisos: readonly Aviso[];
  iaAtende: boolean;
  /** Alguma leitura falhou: a linha não pode dizer "nada pendente" sem saber. */
  semLeitura: boolean;
}): OQueFazer {
  if (e.concluida) return { icone: 'concluida', rotulo: null, texto: e.concluida };
  if (e.naoContatar) {
    return { icone: 'parou', rotulo: null, texto: 'Pediu para não ser contatado: nada sai daqui.' };
  }
  if (e.guardadas > 0) {
    return {
      icone: 'guardada',
      rotulo: null,
      texto: `Resposta guardada: sai sozinha quando ${e.nome} escrever.`,
    };
  }
  // O dia combinado já tem quem chame: só um aviso urgente (outra dúvida esperando) vem antes.
  const combinado = e.avisos.find((a) => a.id === 'retorno');
  if (combinado && !e.avisos.some((a) => a.tom === 'urgente')) {
    return { icone: 'retorno', rotulo: null, texto: `${combinado.titulo}, como combinado.` };
  }
  const passo = e.proximoPasso?.trim();
  if (passo) return { icone: 'passo', rotulo: 'Próximo passo', texto: passo };
  const primeiro = e.avisos[0];
  if (primeiro) return { icone: 'aviso', rotulo: null, texto: fraseDoAviso(primeiro) };
  if (e.semLeitura) {
    return { icone: 'sem_leitura', rotulo: null, texto: 'Não deu para ler os avisos agora.' };
  }
  if (e.iaAtende) {
    return {
      icone: 'ia',
      rotulo: null,
      texto: 'IA atendendo. Nada para a equipe fazer agora.',
    };
  }
  return { icone: 'em_dia', rotulo: null, texto: 'Em dia. Nada pendente.' };
}

/** O aviso na linha: a nota de quem transferiu e a pergunta do ganho dizem o que fazer. */
function fraseDoAviso(a: Aviso): string {
  if (a.id === 'transferida' && a.detalhe) return `${a.titulo}: ${a.detalhe}`;
  if (a.id === 'ganho' && a.detalhe) return `${a.titulo}. ${a.detalhe}`;
  return `${a.titulo}.`;
}

export type JanelaNaLinha = {
  /** "23 h", "40 min", "fechada", "sem janela". */
  curto: string;
  /** "Aberta até amanhã, 12:28". */
  longo: string;
  tom: 'calmo' | 'apertada' | 'fechada';
};

export function janelaNaLinha(janela: EstadoDaJanela, agora: Date = new Date()): JanelaNaLinha {
  if (janela.situacao === 'aberta') {
    const resta = tempoCurto(janela.restanteMin);
    const dia = rotuloDoDia(janela.expiraEm, agora);
    const quandoFecha =
      dia.palavra === 'hoje'
        ? `hoje, ${hora(janela.expiraEm)}`
        : fechaAmanha(janela.expiraEm, agora)
          ? `amanhã, ${hora(janela.expiraEm)}`
          : dataHoraCompleta(janela.expiraEm);
    return {
      curto: `${resta.numero}${resta.unidade}`,
      longo: `Aberta até ${quandoFecha}`,
      tom: janela.restanteMin <= JANELA_APERTADA_MIN ? 'apertada' : 'calmo',
    };
  }
  if (janela.situacao === 'fechada') {
    return {
      curto: 'fechada',
      longo: 'Fechada: só sai modelo aprovado, até o cliente escrever',
      tom: 'fechada',
    };
  }
  return {
    curto: 'sem janela',
    longo: 'O cliente ainda não escreveu: começa por modelo aprovado',
    tom: 'fechada',
  };
}

const DIA_LOCAL = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' });
function fechaAmanha(iso: string, agora: Date): boolean {
  return (
    DIA_LOCAL.format(new Date(iso)) === DIA_LOCAL.format(new Date(agora.getTime() + 86_400_000))
  );
}

/** "Rafael atende", "Você atende", "IA atende": quem responde esta conversa agora. */
export function quemAtende(e: { iaAtende: boolean; responsavel: string | null; souEu: boolean }): {
  nome: string;
  frase: string;
} {
  if (e.iaAtende) return { nome: 'IA', frase: 'IA atende' };
  if (e.souEu) return { nome: 'Você', frase: 'Você atende' };
  const nome = e.responsavel?.trim().split(/\s+/)[0];
  return nome
    ? { nome, frase: `${nome} atende` }
    : { nome: 'Outra pessoa', frase: 'Outra pessoa atende' };
}

/** "a", "a e b", "a, b e c". */
function emLista(itens: readonly string[]): string {
  if (itens.length < 2) return itens.join('');
  return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

export type DitoPeloCliente = {
  id: 'procura' | 'orcamento' | 'imoveis' | 'objecao';
  rotulo: string;
  texto: string;
};
export type OQueAIaEntendeu = {
  ditos: DitoPeloCliente[];
  porquePassou: string | null;
  /** A que a IA leu, o porquê e, quando o funil está em outra, a do funil. */
  temperatura: {
    valor: NonNullable<ResumoDaPassagem['temperatura']>;
    porque: string | null;
  } | null;
  /** "Ainda não disse: orçamento e objeção." */
  falta: string | null;
};

/**
 * O resumo da passagem, para a aba Cliente da ficha: só o que o cliente DISSE vira linha, e
 * o que ele não disse vira uma frase no fim, em vez de quatro linhas de "não disse".
 */
export function oQueAIaEntendeu(
  r: ResumoDaPassagem,
  motivo: string | null,
  temperaturaDoFunil: Parameters<typeof definicaoTemperatura>[0] | null,
): OQueAIaEntendeu {
  const orcamento = linhaDoOrcamento(r);
  const imoveis = linhaDosImoveis(r);
  const objecao = r.objecaoComoDisse ?? r.objecaoNome ?? r.objecao?.replace(/_/g, ' ') ?? null;
  const procura = fraseDaProcura(r);
  const ditos: DitoPeloCliente[] = [];
  if (procura) ditos.push({ id: 'procura', rotulo: 'Procura', texto: procura });
  if (orcamento) ditos.push({ id: 'orcamento', rotulo: 'Orçamento', texto: maiuscula(orcamento) });
  if (imoveis) ditos.push({ id: 'imoveis', rotulo: 'Imóvel', texto: maiuscula(imoveis) });
  if (objecao) {
    ditos.push({
      id: 'objecao',
      rotulo:
        r.objecaoNome && r.objecaoComoDisse ? `Objeção: ${r.objecaoNome.toLowerCase()}` : 'Objeção',
      texto: maiuscula(objecao),
    });
  }
  const naoDisse = camposDoResumo(r)
    .filter((c) => !c.disse)
    .map((c) => FALTA[c.rotulo] ?? c.rotulo.toLowerCase());
  const falta = [
    naoDisse.length > 0 ? `Ainda não disse: ${emLista(naoDisse)}.` : null,
    r.temperatura ? null : 'Não deu para saber a temperatura.',
  ].filter((p): p is string => p !== null);
  return {
    ditos,
    porquePassou: r.porquePassou ?? fraseDoMotivo(motivo),
    temperatura: r.temperatura
      ? {
          valor: r.temperatura,
          porque: porqueDaTemperatura(r.temperatura, r.temperaturaPorque, temperaturaDoFunil),
        }
      : null,
    falta: falta.length > 0 ? falta.join(' ') : null,
  };
}

/** "Alugar casa de 3 quartos em Capim Macio"; `null` quando ele não disse nada disso. */
function fraseDaProcura(r: ResumoDaPassagem): string | null {
  const partes = [
    r.negocio === 'compra' ? 'comprar' : r.negocio === 'locacao' ? 'alugar' : null,
    r.tipo,
    r.regiao ? `em ${r.regiao}` : null,
  ].filter((p): p is string => p !== null);
  return partes.length > 0 ? maiuscula(partes.join(' ')) : null;
}

function porqueDaTemperatura(
  daIa: NonNullable<ResumoDaPassagem['temperatura']>,
  porque: string | null,
  doFunil: Parameters<typeof definicaoTemperatura>[0] | null,
): string | null {
  const funil = doFunil ? definicaoTemperatura(doFunil).rotulo : null;
  const partes = [
    porque ? comPonto(maiuscula(porque)) : null,
    funil && funil !== definicaoTemperatura(daIa).rotulo
      ? `No funil está ${funil.toLowerCase()}.`
      : null,
  ].filter((p): p is string => p !== null);
  return partes.length > 0 ? partes.join(' ') : null;
}

function maiuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

const FALTA: Readonly<Record<string, string>> = {
  Procura: 'o que procura',
  Imóveis: 'qual imóvel',
  Orçamento: 'orçamento',
  Objeção: 'objeção',
};

function comPonto(texto: string): string {
  return /[.!?…]$/.test(texto) ? texto : `${texto}.`;
}

/** A linha que fica no ponto da conversa em que a IA passou o cliente. */
export function marcaDaPassagem(p: {
  criadaEm: string;
  para: string | null;
  simulada: boolean;
  avisoSaiu: boolean;
}): string {
  const as = hora(p.criadaEm);
  if (p.simulada) return `Simulação: a IA passaria para a equipe às ${as}.`;
  const frase = `A IA passou para ${p.para ?? 'a equipe'} às ${as}.`;
  return p.avisoSaiu ? frase : `${frase} O cliente não foi avisado.`;
}
