import { describe, expect, it } from 'vitest';

import { CATALOGO, VIGENTES } from '../src/catalogo';
import { verificarSemPii, verificarSemPiiNaConversa } from '../src/nucleo/auditoria-pii';
import { prepararChamada } from '../src/nucleo/chamada';
import type { PromptVersionado } from '../src/nucleo/versionamento';

/**
 * A VIRADA DO ANO (31/12/2026), SEM REDE.
 *
 * O relógio do CRM em 2027 (`2027-01-05 10:10`) passava por telefone do Espírito Santo (DDD 27),
 * e a auditoria barraria toda chamada de IA que leva a hora. O que se prova: nenhum prompt
 * vigente é barrado pela data, em nenhum mês de 2026 a 2031, e telefone continua sendo telefone.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Qualquer = PromptVersionado<any, any>;

const ANOS = ['2026', '2027', '2028', '2029', '2030', '2031'];
const MOMENTOS = [
  '01-01 00:01', '01-05 10:10', '02-23 16:05', '03-30 11:59', '04-04 09:00', '05-15 14:40',
  '06-30 20:20', '07-07 07:07', '08-31 23:59', '09-09 09:09', '10-05 19:20', '11-29 08:00', '12-31 12:31',
];

/** A mesma entrada, com toda data ISO de outro ano. */
function noAno(valor: unknown, ano: string): unknown {
  if (typeof valor === 'string') return valor.replace(/20\d\d(?=-\d\d-\d\d)/g, ano);
  if (Array.isArray(valor)) return valor.map((v) => noAno(v, ano));
  if (typeof valor === 'object' && valor !== null) {
    return Object.fromEntries(Object.entries(valor).map(([c, v]) => [c, noAno(v, ano)]));
  }
  return valor;
}

describe('a virada do ano não barra a IA', () => {
  const vigentes = Object.entries(VIGENTES).map(
    ([id, v]) => [`${id}@v${v}`, (CATALOGO as Record<string, Record<number, Qualquer>>)[id]![v]!] as const,
  );

  it.each(vigentes)('%s, de 2026 a 2031', (_nome, prompt) => {
    for (const ano of ANOS) {
      for (const exemplo of prompt.exemplos.slice(0, 2)) {
        const entrada = noAno(exemplo.entrada, ano) as Record<string, unknown>;
        const horas = typeof entrada.agora === 'string' && entrada.agora.length > 10 ? MOMENTOS : [null];
        for (const hora of horas) {
          expect(() =>
            prepararChamada(prompt, hora === null ? entrada : { ...entrada, agora: `${ano}-${hora}` }, {
              leadId: 'lead-1',
              nome: null,
              empresa: null,
            }),
          ).not.toThrow();
        }
      }
    }
  });

  it('data e hora, em qualquer grafia com o ano inteiro, não é telefone', () => {
    for (const ano of ANOS) {
      for (const texto of [
        `${ano}-01-05 10:10`,
        `${ano}-01-05T10:10:00`,
        `05/01/${ano} 10:10`,
        `05/01/${ano}, 20:15`,
        `de 05/01/${ano} a 10/01/${ano}`,
      ]) {
        expect(verificarSemPiiNaConversa(texto), texto).toEqual([]);
      }
    }
  });

  it('telefone continua sendo telefone, inclusive com 2027 dentro e ao lado de uma data', () => {
    for (const texto of [
      '27 99988-0011',
      '(27) 3322-1100',
      '+55 27 99988-0011',
      '84 2027-3322',
      '(84) 2027-3322',
      '2027-3322',
      '5584 2027 3322',
      '27999880011',
      '2027-01-05 10:10 84 99988-0011',
      '05/01/2027 27 99988-0011',
      '2027 27 99988 0011',
      '202784999880011',
    ]) {
      expect(verificarSemPii(texto).length, texto).toBeGreaterThan(0);
      expect(verificarSemPiiNaConversa(texto).length, texto).toBeGreaterThan(0);
    }
  });
});
