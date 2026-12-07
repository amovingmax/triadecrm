import { describe, expect, it } from 'vitest';

import { VIGENTES, promptVigente } from '../src/catalogo';
import { sistemaComAFicha } from '../src/fichas-dos-agentes';
import { prepararChamada } from '../src/nucleo/chamada';
import { MODELOS } from '../src/nucleo/versionamento';
import {
  type EntradaDaOportunidade,
  motivoParaNaoMostrar,
  numerosDaOportunidade,
  oportunidadeDeCaptacaoV1 as oport,
  quantoMenos,
} from '../src/prompts/oportunidade-de-captacao/v1';

/**
 * O AGENTE OPORTUNIDADES (IMOVA, 01/12/2026), SEM REDE.
 *
 * O que estes casos protegem: o modelo, o propósito e a versão vigente; a mensagem com o
 * anúncio, a região com a cidade, os parecidos e a conta pronta (a IA não calcula); nenhum
 * telefone fabricado pela montagem; e a rede do texto que vai à equipe (contato, link,
 * telefone e número que não está na conta).
 */

const SEM_PESSOA = { leadId: 'oport-1', nome: null, empresa: null };
const base = (i = 0): EntradaDaOportunidade => structuredClone(oport.exemplos[i]!.entrada);

describe('oportunidade-de-captacao@v1: o contrato', () => {
  it('roda no Sonnet 5.5, na escala da conversa e no custo do mercado', () => {
    expect(oport.modelo).toBe(MODELOS.sonnet55);
    expect(oport.escala).toBe('conversa');
    expect(oport.proposito).toBe('aconselhar_vendas');
    expect(VIGENTES['oportunidade-de-captacao']).toBe(2);
    // Desde o passo 2 das funções dos agentes (04/12/2026), a vigente é esta com a ficha.
    expect(promptVigente('oportunidade-de-captacao').sistema).toBe(sistemaComAFicha(oport.sistema, 'oportunidades'));
  });
});

describe('oportunidade-de-captacao@v1: a mensagem', () => {
  it('traz o anúncio, a região com a cidade, os parecidos e a conta pronta', () => {
    const { mensagem } = prepararChamada(oport, base(), SEM_PESSOA);
    expect(mensagem).toContain('título: Excelente terreno MURADO próximo à COOPHAB');
    expect(mensagem).toContain('preço pedido: R$ 130.000 · R$ 361 por m²');
    expect(mensagem).toContain('REGIÃO: Nova Parnamirim, Parnamirim (cidade: Parnamirim)');
    expect(mensagem).toContain(
      'PARECIDOS (mesma região e tipo, área entre a metade e o dobro): 13 anúncios',
    );
    expect(mensagem).toContain('- área 360 m², pedem R$ 260.000, R$ 722 por m²');
    expect(mensagem).toContain(
      'CONTA: este pede R$ 361 por m², 54% menos que a mediana dos 13 parecidos (R$ 781 por m²).',
    );
  });

  it('o lote em condomínio é dito assim, e o anúncio sem título também passa', () => {
    const e = base();
    e.anuncio.sub = 'terreno_condominio';
    e.titulo = null;
    const { mensagem } = prepararChamada(oport, e, SEM_PESSOA);
    expect(mensagem).toContain('tipo: terreno · lote em condomínio');
    expect(mensagem).toContain('título: (sem título)');
  });

  it('a montagem não fabrica telefone com área, preço, data e contagem', () => {
    const e = base();
    e.anuncio.areaRef = 14868.6;
    e.anuncio.areaTotal = 14868.6;
    e.anuncio.preco = 5203000;
    e.anuncio.m2 = 350;
    e.titulo = 'Terreno à venda, 14868 m² por R$ 5.203.000,00 - Nova Parnamirim';
    e.parecidos.exemplos = [
      { area: 11118, preco: 2225000, m2: 200 },
      { area: 10300, preco: 3000000, m2: 291 },
    ];
    expect(() => prepararChamada(oport, e, SEM_PESSOA)).not.toThrow();
  });

  it('telefone no título não chega ao modelo (a pseudonimização troca por marcador)', () => {
    const e = base();
    e.titulo = 'Terreno murado, falar com o dono no 84 99812 3456';
    const { mensagem } = prepararChamada(oport, e, SEM_PESSOA);
    expect(mensagem).not.toContain('99812');
    expect(mensagem).toContain('Terreno murado, falar com o dono no');
  });
});

describe('oportunidade-de-captacao@v1: a rede do texto', () => {
  const contexto = numerosDaOportunidade(base());

  it('os textos dos exemplos passam', () => {
    for (const exemplo of oport.exemplos) {
      const ctx = numerosDaOportunidade(exemplo.entrada);
      expect(motivoParaNaoMostrar(exemplo.saida.porque, ctx)).toBeNull();
      if (exemplo.saida.conferir !== null)
        expect(motivoParaNaoMostrar(exemplo.saida.conferir, ctx)).toBeNull();
    }
  });

  it('aceita os números da conta, inclusive em mil', () => {
    expect(quantoMenos(361, 781)).toBe(54);
    expect(
      motivoParaNaoMostrar(
        'Pede R$ 130 mil, R$ 361 por m², 54% menos que os 13 parecidos.',
        contexto,
      ),
    ).toBeNull();
  });

  it('aceita a data em que o anúncio entrou no ar (o caso da bateria de 01/12)', () => {
    expect(
      motivoParaNaoMostrar('O anúncio está no ar desde 23/11 e pede R$ 361 por m².', contexto),
    ).toBeNull();
  });

  it('segura número inventado, telefone, e-mail, link e marcador', () => {
    expect(motivoParaNaoMostrar('Pede 70% menos que os parecidos da região.', contexto)).toBe(
      'numero_fora_do_contexto',
    );
    expect(motivoParaNaoMostrar('Ligue para o dono: 84 99812 3456.', contexto)).toBe('telefone');
    expect(motivoParaNaoMostrar('Mande para dono@exemplo.com.br.', contexto)).toBe('arroba');
    expect(motivoParaNaoMostrar('Veja em https://exemplo.com.br o anúncio.', contexto)).toBe(
      'link',
    );
    expect(motivoParaNaoMostrar('O [[NOME_1]] vende barato.', contexto)).toBe('marcador');
    expect(motivoParaNaoMostrar('Vale.', contexto)).toBe('curta');
  });

  it('os exemplos passam no próprio esquema, e o descarte não tem "conferir"', () => {
    for (const exemplo of oport.exemplos) {
      expect(() => oport.entrada.parse(exemplo.entrada)).not.toThrow();
      expect(() => oport.saida.parse(exemplo.saida)).not.toThrow();
      if (!exemplo.saida.vale)
        expect([exemplo.saida.conferir, exemplo.saida.descarte === null]).toEqual([null, false]);
    }
  });
});
