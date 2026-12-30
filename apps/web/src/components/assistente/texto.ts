/**
 * O pouco de formatação que a fala do Assistente usa: parágrafo, título, lista, tabela e
 * negrito. Vira uma árvore simples que a tela desenha; nada de HTML vindo do modelo.
 */

export type Trecho = { readonly texto: string; readonly forte: boolean };
export type Bloco =
  | { readonly tipo: 'paragrafo' | 'titulo'; readonly trechos: readonly Trecho[] }
  | {
      readonly tipo: 'lista';
      readonly numerada: boolean;
      readonly comeca: number;
      readonly itens: readonly (readonly Trecho[])[];
    }
  | {
      readonly tipo: 'tabela';
      readonly cabeca: readonly (readonly Trecho[])[];
      readonly linhas: readonly (readonly (readonly Trecho[])[])[];
    };

/** "**Denise** quer ver" → [forte "Denise"] [" quer ver"]. Marca sem par fica como texto. */
export function trechosDe(linha: string): Trecho[] {
  return linha
    .replace(/`([^`\n]+)`/g, '$1')
    .split(/(\*\*[^*\n]+\*\*)/)
    .filter((t) => t !== '')
    .map((t) =>
      /^\*\*[^*]+\*\*$/.test(t)
        ? { texto: t.slice(2, -2), forte: true }
        : { texto: t, forte: false },
    );
}

const MARCADOR = /^\s*[-*•]\s+(.*)$/;
const NUMERADO = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const LINHA_DE_TABELA = /^\s*\|.*\|\s*$/;
const RISCO_DA_TABELA = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/;

const celulas = (linha: string): Trecho[][] =>
  linha
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => trechosDe(c.trim()));

export function blocosDe(texto: string): Bloco[] {
  const blocos: Bloco[] = [];
  const linhas = texto.replace(/\r/g, '').split('\n');
  let paragrafo: string[] = [];
  const fechar = () => {
    if (paragrafo.length > 0) {
      blocos.push({ tipo: 'paragrafo', trechos: trechosDe(paragrafo.join('\n')) });
    }
    paragrafo = [];
  };

  for (let n = 0; n < linhas.length; n += 1) {
    const linha = linhas[n] ?? '';
    if (linha.trim() === '') {
      fechar();
      continue;
    }
    const titulo = /^#{1,6}\s+(.*)$/.exec(linha);
    if (titulo) {
      fechar();
      blocos.push({ tipo: 'titulo', trechos: trechosDe((titulo[1] ?? '').replace(/\*\*/g, '')) });
      continue;
    }
    if (LINHA_DE_TABELA.test(linha) && RISCO_DA_TABELA.test(linhas[n + 1] ?? '')) {
      fechar();
      const corpo: Trecho[][][] = [];
      let m = n + 2;
      while (LINHA_DE_TABELA.test(linhas[m] ?? '')) corpo.push(celulas(linhas[m++] ?? ''));
      blocos.push({ tipo: 'tabela', cabeca: celulas(linha), linhas: corpo });
      n = m - 1;
      continue;
    }
    const numerada = NUMERADO.test(linha);
    const regra = numerada ? NUMERADO : MARCADOR;
    if (regra.test(linha)) {
      fechar();
      const comeca = numerada ? Number(NUMERADO.exec(linha)?.[1]) : 1;
      const itens: string[] = [];
      let m = n;
      for (; m < linhas.length; m += 1) {
        const atual = linhas[m] ?? '';
        const item = regra.exec(atual);
        if (item) itens.push(item[numerada ? 2 : 1] ?? '');
        // Linha recuada continua o item de cima.
        else if (/^\s{2,}\S/.test(atual)) itens.push(`${itens.pop() ?? ''}\n${atual.trim()}`);
        // Uma linha em branco entre dois itens não quebra a lista.
        else if (!(atual.trim() === '' && regra.test(linhas[m + 1] ?? ''))) break;
      }
      blocos.push({ tipo: 'lista', numerada, comeca, itens: itens.map(trechosDe) });
      n = m - 1;
      continue;
    }
    paragrafo.push(linha);
  }
  fechar();
  return blocos;
}
