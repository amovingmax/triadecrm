/**
 * A fala que vai ao cliente sem dizer de onde a IA tirou o fato (Imova, 29/12/2026).
 *
 * As regras do atendente chamam o que ele sabe de "fato escrito", e às vezes essa palavra
 * escapa para a conversa: "Pelo que está escrito, o aluguel é só da sala.", "não tenho essa
 * informação escrita". O cliente lê uma máquina consultando uma ficha. As regras (v21) e o
 * caderno (notas 22 e 26) proíbem; isto é a rede, para quando escapar.
 *
 * Só sai a menção à fonte. O fato, os números e a promessa de retorno ficam como vieram. O que
 * é dúvida de verdade ("até onde sei", "acho que") não é tocado: tirar mudaria o sentido.
 */

/** Onde a IA leu: palavras que só existem do lado de dentro. */
const LUGAR =
  '(?:(?:n?[ao]s?|d[ao]s?|em|noss[ao]s?)\\s+)*(?:an[úu]ncio|ficha|cadastro|sistema|descri[çc][ãa]o|registros?|caderno|lista|informa[çc][õo]es)(?:\\s+d[aeo]\\s+(?:sala|casa|terreno|lote|apartamento|im[óo]vel|an[úu]ncio))?';
const ANOTADO = '(?:escrit|anotad|registrad|descrit|cadastrad|informad)[ao]s?';
const ONDE = `(?:${ANOTADO}(?:\\s+aqui)?(?:\\s+${LUGAR})?|aqui(?:\\s+${LUGAR})?|${LUGAR})`;

/** "pelo que está escrito aqui", "pelo que consta", "segundo o anúncio", "de acordo com a ficha". */
const FONTE = [
  `pelo\\s+que\\s+(?:est[áa]|tenho|temos|tem|vejo|vi|li|diz|aparece)\\s+${ONDE}`,
  `pelo\\s+que\\s+consta(?:\\s+${ONDE})?`,
  `(?:segundo|conforme|de\\s+acordo\\s+com|com\\s+base\\s+em)\\s+(?:(?:[ao]s?|noss[ao]s?)\\s+)*${LUGAR}`,
  `(?:conforme|como)\\s+(?:est[áa]\\s+${ONDE}|consta(?:\\s+${ONDE})?)`,
].join('|');

const NO_COMECO = new RegExp(`(^|[.!?…]\\s+|\\n\\s*)(?:${FONTE})\\s*[,:]\\s*(\\p{L}?)`, 'giu');
const NO_MEIO = new RegExp(`\\s*,\\s*(?:${FONTE})\\s*,\\s*`, 'giu');
const NO_FIM = new RegExp(`\\s*,?\\s+(?:${FONTE})\\s*(?=[.!?;]|$)`, 'giu');

/** "Sobre o muro, não tenho essa informação escrita aqui. Vou verificar" → "Sobre o muro, vou verificar". */
const NAO_TENHO_ESCRITO =
  /,\s*(?:eu\s+)?(?:ainda\s+)?n[ãa]o\s+tenho\s+(?:ess[ae]|est[ae]|isso)(?:\s+(?:informa[çc][ãa]o|dado|detalhe))?(?:\s+escrit[ao])?(?:\s+aqui)?\s*[.;,]\s*(?:(?:mas|ent[ãa]o|e)\s+)?(vou|estou)(?=\s+(?:verific|confirm|confer|consult|pergunt))/giu;

/** O texto sem a menção à fonte. Sem menção nenhuma, devolve o mesmo texto. */
export function semAFonte(texto: string): string {
  const limpo = texto
    .replace(NAO_TENHO_ESCRITO, (_tudo, verbo: string) => `, ${verbo.toLowerCase()}`)
    .replace(NO_COMECO, (_tudo, antes: string, letra: string) => `${antes}${letra.toUpperCase()}`)
    .replace(NO_MEIO, ' ')
    .replace(NO_FIM, '')
    .trim();
  return /\p{L}/u.test(limpo) ? limpo : texto;
}
