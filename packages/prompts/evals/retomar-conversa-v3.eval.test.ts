import { describe, expect, it } from 'vitest';

import { VIGENTES, obterPrompt } from '../src/catalogo';
import { esquemaDeSaida, prepararChamada } from '../src/nucleo/chamada';
import {
  type EntradaDaRetomadaV2,
  motivoParaNaoMandarV2,
  retomarConversaV2,
} from '../src/prompts/retomar-conversa/v2';
import { motivoParaNaoMandarV3, retomarConversaV3 } from '../src/prompts/retomar-conversa/v3';

/**
 * A RETOMADA DO CLIENTE QUENTE, 4 H DEPOIS (Imova, 30/11/2026), SEM REDE.
 *
 * A v3 vale só para a antecipada. O que estes casos protegem: a v2 continua vigente, e
 * nenhuma regra aprovada da v2 se perde na v3. A decisão de retomar ou não se mede no
 * ensaio contra o modelo (`workers ai --ensaio=retomada --horas=4`).
 */

const ENTRADA: EntradaDaRetomadaV2 = {
  leadId: 'lead-1',
  agora: '2026-12-02 14:10',
  agoraPorExtenso: 'quarta-feira, 2 de dezembro, às 14h10',
  horasSemResposta: 4,
  cliente: { nome: 'Ana Souza' },
  imovel: {
    codigo: 'TE0004_IMOVA',
    descricao: 'terreno em Praia de Tabatinga',
    anuncio: 'Terreno frente para o mar. Escriturado. Área total: 810 m².',
    disponivel: true,
  },
  mensagens: [
    { messageId: 'm1', de: 'cliente', quem: null, quando: '02/12 10:05', texto: 'Quero visitar.' },
    { messageId: 'm2', de: 'ia', quem: null, quando: '02/12 10:06', texto: 'Qual dia prefere?' },
  ],
};

describe('retomar-conversa@v3: só a do cliente quente', () => {
  it('não substitui a v2, que continua vigente', () => {
    expect(VIGENTES['retomar-conversa']).toBe(2);
    expect(obterPrompt('retomar-conversa', 3)).toBe(retomarConversaV3);
    expect(retomarConversaV3.versao).toBe(3);
  });

  it('usa o mesmo modelo, a mesma entrada e a mesma saída da v2', () => {
    expect(retomarConversaV3.id).toBe(retomarConversaV2.id);
    expect(retomarConversaV3.modelo).toBe(retomarConversaV2.modelo);
    expect(retomarConversaV3.proposito).toBe(retomarConversaV2.proposito);
    expect(retomarConversaV3.camposDeTexto).toEqual(retomarConversaV2.camposDeTexto);
    expect(retomarConversaV3.montarMensagem(ENTRADA)).toBe(
      retomarConversaV2.montarMensagem(ENTRADA),
    );
    expect(esquemaDeSaida(retomarConversaV3)).toEqual(esquemaDeSaida(retomarConversaV2));
  });

  it('mantém todas as linhas da v2, menos a do "cerca de um dia"', () => {
    const daV3 = retomarConversaV3.sistema;
    const perdidas = retomarConversaV2.sistema
      .split('\n')
      .filter((linha) => linha.trim() !== '' && !daV3.includes(linha));
    expect(perdidas).toEqual([
      'conversa com um cliente que parou de responder há cerca de um dia. Quem escreve é a',
    ]);
    expect(daV3).not.toContain('cerca de um dia');
  });

  it('diz quando ainda é cedo e o que não impede a retomada', () => {
    for (const trecho of [
      'hoje à noite te falo',
      'vou pensar e\n  te falo',
      'A proposta dele foi aceita, ou ELE já disse o dia da visita',
      'Ele pediu para visitar e não disse o dia que a IMOVA perguntou',
      'Uma proposta recusada, sem pergunta dele em aberto',
    ]) {
      expect(retomarConversaV3.sistema).toContain(trecho);
    }
  });

  it('o nome e o telefone do cliente não vão ao modelo', () => {
    const chamada = prepararChamada(retomarConversaV3, ENTRADA, {
      leadId: 'lead-1',
      nome: 'Ana Souza',
      empresa: null,
      telefones: ['+5584988776655'],
    });
    expect(JSON.stringify(chamada)).not.toContain('Ana Souza');
    expect(JSON.stringify(chamada)).not.toContain('988776655');
  });
});

describe('a rede de segurança da v3', () => {
  const BOA =
    'Oi, Ana! O terreno em Tabatinga continua disponível para a sua visita, e já está escriturado. Quando quiser combinar, é só me chamar.';

  it('deixa passar o texto certo e barra tudo o que a v2 barra', () => {
    expect(motivoParaNaoMandarV3(BOA)).toBeNull();
    for (const ruim of [
      '',
      `${BOA} Pode ser?`,
      `${BOA} 😀`,
      `${BOA} Fale com o corretor.`,
      'TE0004',
    ]) {
      expect(motivoParaNaoMandarV3(ruim)).toBe(motivoParaNaoMandarV2(ruim));
      expect(motivoParaNaoMandarV3(ruim)).not.toBeNull();
    }
  });

  it('barra o texto que fala do tempo que passou', () => {
    for (const trecho of [
      'que você viu ontem',
      'que você viu hoje cedo',
      'de que falamos mais cedo',
      'que vimos outro dia',
      'de que falamos há algumas horas',
      'de que falamos faz poucas horas',
      'de que falamos há um dia',
    ]) {
      const texto = `Oi, Ana! O terreno em Tabatinga ${trecho} continua disponível. Fico à disposição.`;
      expect(motivoParaNaoMandarV2(texto)).toBeNull();
      expect(motivoParaNaoMandarV3(texto)).toBe('fala_do_tempo');
    }
  });

  it('os exemplos seguem as próprias regras', () => {
    for (const { saida } of retomarConversaV3.exemplos) {
      if (saida.retomar) expect(motivoParaNaoMandarV3(saida.mensagem)).toBeNull();
      else expect(saida.mensagem).toBe('');
    }
  });
});
