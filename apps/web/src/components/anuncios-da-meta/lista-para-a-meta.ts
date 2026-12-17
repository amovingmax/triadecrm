/**
 * O arquivo da "Lista para a Meta" (17/12/2026): os leads no formato da lista de
 * clientes do Gerenciador de Anúncios (Públicos → Público personalizado → Lista de
 * clientes), para a Meta mostrar o anúncio a eles e criar o público semelhante.
 *
 * Quem entra é o banco (`lista_para_a_meta`); aqui só se monta o CSV com as colunas
 * que a Meta reconhece sozinha: phone (com o código do país, só dígitos), fn, ln e
 * country. A Meta embaralha os dados no navegador antes de subir.
 */

export type PessoaParaAMeta = { telefone: string; nome: string | null };
export type QuaisParaAMeta = 'melhores' | 'todos';

/** A Meta pede pelo menos 100 pessoas encontradas para criar o público semelhante. */
export const MINIMO_DO_SEMELHANTE = 100;

/**
 * O nome do perfil do WhatsApp em nome e sobrenome: sem o que vem depois de "|"
 * ("Robson Souto | Maps Drones"), sem emoji e sem pontuação. Sem letra nenhuma
 * (".", "🇨🇱"), fica vazio: a Meta acha a pessoa pelo telefone.
 */
export function nomeParaAMeta(nome: string | null | undefined): { fn: string; ln: string } {
  const limpo = ((nome ?? '').split('|')[0] ?? '')
    .replace(/[^\p{L}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const [primeiro, ...resto] = limpo.split(' ').filter((p) => /\p{L}/u.test(p));
  if (!primeiro) return { fn: '', ln: '' };
  return { fn: primeiro, ln: resto.join(' ') };
}

/** "+55 84 99999-0000" → "5584999990000" (a Meta quer o código do país, só dígitos). */
export function telefoneParaAMeta(e164: string): string {
  return e164.replace(/\D/g, '');
}

function campo(valor: string): string {
  return /[",\n\r]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor;
}

/** O CSV: uma linha por número, sem repetir, com o cabeçalho que a Meta reconhece. */
export function csvParaAMeta(pessoas: readonly PessoaParaAMeta[]): string {
  const vistos = new Set<string>();
  const linhas = ['phone,fn,ln,country'];
  for (const p of pessoas) {
    const phone = telefoneParaAMeta(p.telefone ?? '');
    if (phone.length < 8 || vistos.has(phone)) continue;
    vistos.add(phone);
    const { fn, ln } = nomeParaAMeta(p.nome);
    const country = phone.startsWith('55') ? 'BR' : '';
    linhas.push([phone, fn, ln, country].map(campo).join(','));
  }
  return `${linhas.join('\n')}\n`;
}

/** "imova-lista-meta-melhores-2026-12-17.csv", no dia de Natal. */
export function nomeDoArquivoParaAMeta(quais: QuaisParaAMeta, agora: Date = new Date()): string {
  const dia = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora);
  return `imova-lista-meta-${quais}-${dia}.csv`;
}

/** O que dá para fazer na Meta com uma lista deste tamanho. */
export function avisoDoTamanho(n: number): string | null {
  if (n === 0) return 'Ninguém nesta lista ainda.';
  if (n < MINIMO_DO_SEMELHANTE) {
    return `Com ${n} ${n === 1 ? 'pessoa' : 'pessoas'}, a lista ainda é pequena: a Meta pede pelo menos ${MINIMO_DO_SEMELHANTE} pessoas encontradas para criar o público semelhante (e costuma não entregar anúncio para público menor que isso). Dá para subir agora e atualizar a lista quando ela crescer.`;
  }
  return null;
}
