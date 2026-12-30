import { describe, expect, it } from 'vitest';

import {
  FERRAMENTAS_DO_ASSISTENTE,
  assistenteImovaV1,
  avisosDaMensagem,
  prepararChamada,
} from '../src';

/**
 * O Assistente Imova (30/12/2026), sem rede: o que a instrução promete ao dono e o que a rede
 * do código garante mesmo que o modelo erre.
 */
const p = assistenteImovaV1;

describe('assistente-imova@v1: a instrução', () => {
  it('não envia nada, e só lê', () => {
    expect(p.sistema).toContain('VOCÊ NÃO ENVIA NADA');
    expect(FERRAMENTAS_DO_ASSISTENTE.map((f) => f.nome)).toEqual([
      'buscar_leads',
      'ler_conversa',
      'procurar_imovel',
      'ler_caderno',
    ]);
  });

  it('leva as regras da casa para a mensagem do cliente', () => {
    for (const regra of ['Sem emoji', 'código do imóvel', 'direta com o proprietário', '"corretor" nem "equipe"', 'Não rebata']) {
      expect(p.sistema).toContain(regra);
    }
  });

  it('diz onde fazer o que ainda não faz', () => {
    for (const tela of ['Lotes', 'Caderno', 'Anúncios', 'Agenda', 'Funil']) expect(p.sistema).toContain(tela);
  });

  it('o gasto é do assistente, que para antes da IA que atende', () => {
    expect(p.proposito).toBe('assistant');
  });

  it('telefone escrito no pedido não vai ao modelo', () => {
    const c = prepararChamada(
      p,
      { ...p.exemplos[0]!.entrada, pedido: 'manda oi para o (84) 99988-0011' },
      { leadId: 'chat-1' },
    );
    expect(c.mensagem).not.toContain('99988');
    expect(c.mensagem).toContain('[[TELEFONE_1]]');
  });

  it('nenhum exemplo de mensagem acende aviso', () => {
    for (const e of p.exemplos) {
      if (e.saida.mensagem !== null) expect(avisosDaMensagem(e.saida.mensagem, [])).toEqual([]);
    }
  });
});

describe('os avisos do cartão', () => {
  const lido = ['{"preco_venda_reais":90000,"area_total_m2":300}', 'a entrada é de 20%'];

  it('número que a IA não leu em lugar nenhum', () => {
    expect(avisosDaMensagem('Sai por R$ 85 mil.', lido)).toEqual(['numero_sem_origem']);
    expect(avisosDaMensagem('Sai por R$ 90 mil, com 20% de entrada.', lido)).toEqual([]);
    expect(avisosDaMensagem('Sai por R$ 90.000, são 300 m².', lido)).toEqual([]);
  });

  it('o que a casa não diz ao cliente', () => {
    expect(avisosDaMensagem('O TE0007 ainda está livre.', ['TE0007'])).toEqual(['cita_codigo']);
    expect(avisosDaMensagem('Um corretor da equipe te liga.', [])).toEqual(['disse_corretor', 'disse_equipe']);
    expect(avisosDaMensagem('É venda direta.', [])).toEqual(['disse_venda_direta']);
  });
});
