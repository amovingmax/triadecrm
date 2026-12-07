import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { sistemaComAFicha } from '../src/fichas-dos-agentes';
import { prepararChamada } from '../src/nucleo/chamada';
import { MODELOS } from '../src/nucleo/versionamento';
import { motivoParaNaoMostrar } from '../src/prompts/oportunidade-de-captacao/v1';
import {
  type EntradaDoRoteiro,
  numerosDoRoteiro,
  roteiroDoTerrenoV1 as rot,
} from '../src/prompts/roteiro-do-terreno/v1';

/**
 * O ROTEIRO DA LIGAÇÃO (PROSPECÇÃO, ETAPA 2, IMOVA, 02/12/2026), SEM REDE.
 *
 * O que estes casos protegem: o modelo, o propósito e a versão vigente; a mensagem com o
 * terreno, o preço por m², o mercado e o público; nenhum telefone fabricado pela montagem; a
 * saída que corta texto longo; e a rede dos números (o preço em milhão vale).
 */

const SEM_PESSOA = { leadId: 'rot-1', nome: null, empresa: null };
const base = (): EntradaDoRoteiro => structuredClone(rot.exemplos[0]!.entrada);

describe('roteiro-do-terreno@v1', () => {
  it('roda no Sonnet 5.5, na escala da conversa e no custo de vendas', () => {
    expect(rot.modelo).toBe(MODELOS.sonnet55);
    expect(rot.escala).toBe('conversa');
    expect(rot.proposito).toBe('aconselhar_vendas');
    expect(VIGENTES['roteiro-do-terreno']).toBe(2);
    // Desde o passo 2 das funções dos agentes (04/12/2026), a vigente é esta com a ficha.
    expect(promptVigente('roteiro-do-terreno').sistema).toBe(sistemaComAFicha(rot.sistema, 'prospeccao'));
  });

  it('a mensagem traz o terreno, o preço por m², o mercado e o público', () => {
    const { mensagem } = prepararChamada(rot, base(), SEM_PESSOA);
    expect(mensagem).toContain('lugar: Capim Macio, Natal');
    expect(mensagem).toContain('preço: R$ 5.500.000 · R$ 1.833 por m²');
    expect(mensagem).toContain('área 3.000 m²');
    expect(mensagem).toContain('MERCADO (Capim Macio, Natal): 9 terrenos parecidos');
    expect(mensagem).toContain('PÚBLICO: Construtora ou incorporadora');
  });

  it('sem público e sem mercado, diz isso; a montagem não fabrica telefone', () => {
    const e = base();
    e.publico = null;
    e.mercado = null;
    e.anuncio.areaTotal = 10000;
    e.anuncio.precoVenda = 4000000;
    const { mensagem } = prepararChamada(rot, e, SEM_PESSOA);
    expect(mensagem).toContain('PÚBLICO: (ainda não escrito)');
    expect(mensagem).toContain('MERCADO: sem parecidos coletados.');
  });

  it('a saída corta o texto longo em vez de recusar', () => {
    const s = rot.saida.parse({ ...rot.exemplos[0]!.saida, oQueContar: '- ponto '.repeat(200) });
    expect(s.oQueContar.length).toBeLessThanOrEqual(500);
  });

  it('a rede: o preço em milhão e o m² valem; número inventado não', () => {
    const conhecidos = numerosDoRoteiro(base());
    expect(
      motivoParaNaoMostrar('O preço é R$ 5,5 milhões, R$ 1.833 por m².', conhecidos),
    ).toBeNull();
    expect(motivoParaNaoMostrar('Dá para fazer 120 apartamentos ali.', conhecidos)).toBe(
      'numero_fora_do_contexto',
    );
  });
});
