import type { ConversaDoDirect, MensagemDoDirect } from './tipos';

/** As contas da aba Instagram, sem React nem banco: é o que o teste confere. */

/** O Instagram só deixa responder até 24 horas depois da última mensagem da pessoa. */
export const JANELA_MS = 24 * 60 * 60 * 1000;
/** O teto do Instagram é em BYTES: letra com acento conta dois. */
export const TETO_EM_BYTES = 1000;

const codificador = new TextEncoder();

export function bytesDoTexto(texto: string): number {
  return codificador.encode(texto).length;
}

export function nomeNoDirect(c: Pick<ConversaDoDirect, 'nome' | 'username'>): string {
  return c.nome?.trim() || (c.username?.trim() ? `@${c.username.trim()}` : 'Pessoa do Instagram');
}

/** A hora em que a janela fecha, ou `null` se já fechou (ou se a pessoa nunca escreveu). */
export function janelaFechaEm(
  c: Pick<ConversaDoDirect, 'ultima_recebida_em'>,
  agora: Date,
): Date | null {
  if (!c.ultima_recebida_em) return null;
  const fecha = new Date(new Date(c.ultima_recebida_em).getTime() + JANELA_MS);
  return fecha > agora ? fecha : null;
}

/**
 * A última palavra é da pessoa e ainda dá para responder daqui. É o que marca "Nova"
 * e conta no número da aba, e só sai com a resposta da equipe (pelo CRM ou pelo
 * próprio Instagram), como nas outras conversas.
 */
export function esperaResposta(c: ConversaDoDirect, agora: Date): boolean {
  return !c.resumo_nosso && c.nao_quer_em === null && janelaFechaEm(c, agora) !== null;
}

/** Ficou sem resposta e a janela fechou: só dá para responder pelo aplicativo. */
export function passouDoPrazo(c: ConversaDoDirect, agora: Date): boolean {
  return (
    !c.resumo_nosso &&
    c.nao_quer_em === null &&
    c.ultima_recebida_em !== null &&
    janelaFechaEm(c, agora) === null
  );
}

/** Quem espera resposta primeiro; dentro de cada parte, a mais recente em cima. */
export function ordenarDirect(
  conversas: readonly ConversaDoDirect[],
  agora: Date,
): ConversaDoDirect[] {
  const em = (c: ConversaDoDirect) => (c.ultima_em ? new Date(c.ultima_em).getTime() : 0);
  return [...conversas].sort(
    (a, b) => Number(esperaResposta(b, agora)) - Number(esperaResposta(a, agora)) || em(b) - em(a),
  );
}

export function buscarNoDirect(
  conversas: readonly ConversaDoDirect[],
  busca: string,
): ConversaDoDirect[] {
  const limpar = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const termo = limpar(busca.trim().replace(/^@/, ''));
  if (termo === '') return [...conversas];
  return conversas.filter((c) => limpar(`${c.nome ?? ''} ${c.username ?? ''}`).includes(termo));
}

/** O que a mensagem citada mostra em uma linha. */
export function resumoDaMensagem(
  m: Pick<MensagemDoDirect, 'tipo' | 'texto' | 'apagada_em'>,
): string {
  if (m.apagada_em) return 'Mensagem apagada';
  if (m.texto?.trim()) return m.texto.trim();
  return {
    texto: 'Mensagem',
    imagem: 'Foto',
    video: 'Vídeo',
    audio: 'Áudio',
    arquivo: 'Arquivo',
    story: 'Story',
    publicacao: 'Publicação',
    outro: 'Mensagem',
  }[m.tipo];
}

/** Por que a caixa de escrever não aparece. `null` = pode escrever. */
export function motivoParaNaoResponder(
  c: ConversaDoDirect,
  agora: Date,
): 'pediu_para_parar' | 'janela_fechada' | null {
  if (c.nao_quer_em !== null) return 'pediu_para_parar';
  return janelaFechaEm(c, agora) === null ? 'janela_fechada' : null;
}

/** Pediu para parar e depois escreveu de novo: a equipe pode voltar a responder. */
export function voltouAEscrever(c: ConversaDoDirect): boolean {
  return (
    c.nao_quer_em !== null &&
    c.ultima_recebida_em !== null &&
    new Date(c.ultima_recebida_em) > new Date(c.nao_quer_em)
  );
}

/** Só endereço https vira link na tela. */
export function linkSeguro(link: string | null): string | null {
  return link && /^https:\/\//i.test(link) ? link : null;
}
