import { describe, expect, it } from 'vitest';

import { blocosDe, trechosDe } from './texto';

const liso = (trechos: readonly { texto: string }[]) => trechos.map((t) => t.texto).join('');

describe('a fala formatada', () => {
  it('negrito vira trecho forte; asterisco solto fica como texto', () => {
    expect(trechosDe('**Denise** quer ver')).toEqual([
      { texto: 'Denise', forte: true },
      { texto: ' quer ver', forte: false },
    ]);
    expect(liso(trechosDe('2 * 3 ** 4'))).toBe('2 * 3 ** 4');
  });

  it('separa parágrafos, título e listas, na ordem', () => {
    const b = blocosDe('Tenho 2 nomes.\n\n## Quem\n- **Paulo:** manhã\n- Camila\n\nE agora?');
    expect(b.map((x) => x.tipo)).toEqual(['paragrafo', 'titulo', 'lista', 'paragrafo']);
    expect(b[2]).toMatchObject({ numerada: false, itens: [{}, [{ texto: 'Camila' }]] });
  });

  it('lista numerada guarda o número em que começa e aceita linha em branco no meio', () => {
    const [b, ...resto] = blocosDe('3. três\n\n4. quatro');
    expect(b).toMatchObject({ tipo: 'lista', numerada: true, comeca: 3 });
    expect(b?.tipo === 'lista' && b.itens).toHaveLength(2);
    expect(resto).toEqual([]);
  });

  it('linha recuada continua o item de cima', () => {
    const [b] = blocosDe('- um\n  segue\n- dois');
    expect(b?.tipo === 'lista' && b.itens.map(liso)).toEqual(['um\nsegue', 'dois']);
  });

  it('tabela precisa do risco; sem ele é texto', () => {
    const [t] = blocosDe('| Mês | Gasto |\n|---|---:|\n| Dez | US$ 0,31 |\nFim');
    expect(t).toMatchObject({ tipo: 'tabela' });
    expect(t?.tipo === 'tabela' && t.linhas.map((l) => l.map(liso))).toEqual([['Dez', 'US$ 0,31']]);
    expect(blocosDe('| só isto |').map((x) => x.tipo)).toEqual(['paragrafo']);
  });

  it('número com ponto no começo da frase não vira lista por engano', () => {
    expect(blocosDe('1.500 reais por mês').map((x) => x.tipo)).toEqual(['paragrafo']);
  });

  it('texto vazio não desenha nada', () => {
    expect(blocosDe('  \n\n')).toEqual([]);
  });
});
