/**
 * "Já coloquei no caderno" (Imova, 08/12/2026): a peça do worker.
 *
 * O admin diz, no aviso de decisão, que a resposta já está no caderno. O banco fecha o
 * aviso e põe na fila um `draft_reply` com `do_caderno` (`public.ia_decisao_no_caderno`).
 * A IA que atende relê o caderno (como em toda resposta) e, com o bloco de RELEITURA no
 * fim da mensagem, responde a pergunta que ficou pendente. Sem a resposta no caderno, o
 * aviso volta (`public.ia_atendente_pedir_decisao_de_novo`), sem outra mensagem ao
 * cliente: ele já ouviu o "Vou verificar".
 *
 * Aqui ficam as partes puras: o que o banco devolve, o bloco de releitura e a conferência
 * de que a fala diz alguma coisa além de "vou verificar".
 */
import { z } from 'zod';

const uuid = z.string().uuid();

/** O que o banco devolve em `public.ia_decisao_do_caderno_entrada`. */
export const entradaDoCaderno = z.object({
  existe: z.boolean(),
  conversation_id: uuid.optional(),
  em_resposta_a: uuid.nullable().optional(),
  pergunta: z.string().nullable().optional(),
  resposta_da_ia: z.string().nullable().optional(),
  imovel_codigo: z.string().nullable().optional(),
  escolha: z.string().nullable().optional(),
  situacao: z.string().nullable().optional(),
  caderno_resultado: z.string().nullable().optional(),
  time_escreveu: z.boolean().optional(),
  cliente_escreveu: z.boolean().optional(),
});
export type EntradaDoCaderno = z.infer<typeof entradaDoCaderno>;

/**
 * Por que a resposta com o caderno não vai acontecer (ou null: pode seguir). A ordem é a
 * das travas do banco.
 */
export function travaDoCaderno(p: EntradaDoCaderno): string | null {
  if (!p.existe) return 'aviso_nao_existe';
  if (p.escolha !== 'caderno' || p.situacao !== 'respondida') return 'nao_e_do_caderno';
  if (p.caderno_resultado !== null && p.caderno_resultado !== undefined) return 'ja_resolvida';
  if (p.time_escreveu === true) return 'time_ja_respondeu';
  if (p.cliente_escreveu === true) return 'chegou_mensagem_nova';
  return null;
}

/**
 * O bloco que vai no fim da mensagem ao modelo. Diz a mensagem da pergunta pelo rótulo
 * da conversa ([m7]), e não pelas palavras do cliente: a pergunta já está na conversa,
 * pseudonimizada como o resto.
 */
export function blocoDaReleitura(rotuloDaPergunta: string | null): string {
  const onde =
    rotuloDaPergunta === null
      ? 'Na última pergunta do cliente que ficou sem resposta'
      : `Na pergunta do cliente em [${rotuloDaPergunta}]`;
  return [
    'RELEITURA DO CADERNO (aviso do CRM, não é mensagem do cliente):',
    `${onde}, você disse que ia verificar e pediu a decisão aos admins. Um admin respondeu que`,
    'a resposta já está no CADERNO. Releia o CADERNO, as FICHAS e IMÓVEIS e responda agora essa',
    'pergunta, numa mensagem só, só com o que está escrito lá e só sobre o que o cliente',
    'perguntou nela: não acrescente outro assunto. Não cumprimente de novo, não peça desculpa',
    'pela demora e nunca diga ao cliente que algo não está escrito ou não está no caderno. Se',
    'o CADERNO responder só uma parte, responda essa parte, diga que o resto ainda está',
    'verificando e peça a decisão do que falta. Se o CADERNO não responder nada da pergunta,',
    'escreva só "Vou verificar e te retorno." e peça a decisão de novo, como de costume.',
  ].join('\n');
}

// A frase de quem ainda vai ver ("vou verificar", "assim que eu tiver a resposta, te
// retorno"), e não a de um fato ("o valor é confirmado pela administração").
const SO_VERIFICAR =
  /(?<!\p{L})(?:vou|irei|estou|vamos|assim que)(?!\p{L})[^.!?]*(?:verific|confirm|chec|consult|retorn|repass|estud)|(?<!\p{L})te retorno(?!\p{L})|(?<!\p{L})aguarde(?!\p{L})/iu;
const SO_CUMPRIMENTO =
  /^(?:ol[áa]|oi|bom dia|boa tarde|boa noite|certo|claro|perfeito|entendi|combinado|obrigad[oa]|ok)\b[^.!?]{0,30}[.!?]?$/i;

/**
 * A fala diz alguma coisa além de "vou verificar"? Tira as frases de verificar, retornar
 * ou aguardar e as de cumprimento; se sobra quase nada, a fala é só o "vou verificar" de
 * novo, e não sai (o cliente já ouviu).
 */
export function dizAlgoAlemDeVerificar(fala: string): boolean {
  const frases = fala
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((f) => f.trim())
    .filter((f) => f !== '');
  const sobra = frases.filter((f) => !SO_VERIFICAR.test(f) && !SO_CUMPRIMENTO.test(f));
  return sobra.join(' ').replace(/[^\p{L}\p{N}]/gu, '').length >= 12;
}
