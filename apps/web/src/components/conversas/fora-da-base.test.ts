import { describe, expect, it } from 'vitest';

import {
  conversasForaDaBase,
  fichaDaConversa,
  fraseDoResultado,
  MOTIVOS_DA_FICHA,
  nomeDoCliente,
  pareceFornecedor,
} from './fora-da-base-dados';
import type { FioCru } from './mensagens';
import { escopoInicialDe, estadoDaUrl, urlDoEstado, FILTROS_VAZIOS } from './tipos';

/**
 * A aba "Fora da base" (migração 20260915130000): quem escreveu e não é ficha.
 *
 *  1. Só a conversa SEM ficha entra, a mais recente em cima.
 *  2. Aparece o nome do perfil do WhatsApp; sem ele, o número inteiro.
 *  3. Toda recusa do banco tem frase, e a aba sobrevive ao link.
 */

function fio(parcial: Partial<FioCru>): FioCru {
  return {
    id: 'f',
    organization_id: null,
    contact_id: null,
    channel: 'whatsapp',
    peer_phone_e164: '+5584999994698',
    peer_nome: null,
    arquivada_em: null,
    arquivada_por: null,
    business_number: '+5584999318888',
    assignee_id: 'u',
    setor_id: null,
    status: 'aguardando_nos',
    bot_paused: false,
    last_message_at: null,
    last_inbound_at: null,
    last_outbound_at: null,
    window_expires_at: null,
    unread_count: 0,
    ai_summary: null,
    ai_intent: null,
    ai_confidence: null,
    ...parcial,
  };
}

describe('fichaDaConversa: o link `?cliente=` de quem já tem ficha', () => {
  const fios = [fio({ id: 'sem' }), fio({ id: 'com', organization_id: 'org' })];

  it('devolve a ficha, para a tela abrir a conversa dela', () => {
    expect(fichaDaConversa(fios, 'com')).toBe('org');
  });

  it('sem ficha, sem pedido ou fora da lista: nada muda', () => {
    expect(fichaDaConversa(fios, 'sem')).toBeNull();
    expect(fichaDaConversa(fios, null)).toBeNull();
    expect(fichaDaConversa(fios, 'outra')).toBeNull();
  });
});

describe('conversasForaDaBase', () => {
  it('só as sem ficha, a mais recente primeiro', () => {
    const lista = conversasForaDaBase([
      fio({ id: 'a', last_message_at: '2026-09-15T10:00:00Z' }),
      fio({ id: 'b', organization_id: 'org', last_message_at: '2026-09-15T12:00:00Z' }),
      fio({ id: 'c', last_message_at: '2026-09-15T11:00:00Z' }),
      fio({ id: 'd' }),
    ]);
    expect(lista.map((f) => f.id)).toEqual(['c', 'a', 'd']);
  });

  it('a concluída sai da aba Clientes, e só volta quando se pede com as concluídas', () => {
    const fios = [
      fio({ id: 'a', last_message_at: '2026-11-03T10:00:00Z' }),
      fio({
        id: 'b',
        last_message_at: '2026-11-03T11:00:00Z',
        arquivada_em: '2026-11-03T12:00:00Z',
      }),
    ];
    expect(conversasForaDaBase(fios).map((f) => f.id)).toEqual(['a']);
    expect(conversasForaDaBase(fios, true).map((f) => f.id)).toEqual(['b', 'a']);
  });
});

describe('nomeDoCliente', () => {
  it('o nome do perfil, quando a pessoa deixou um', () => {
    expect(nomeDoCliente(fio({ peer_nome: ' Maria Souza ' }))).toBe('Maria Souza');
  });

  it('sem nome, o número inteiro — não "terminado em 4698"', () => {
    expect(nomeDoCliente(fio({}))).toBe('+55 84 99999-4698');
    expect(nomeDoCliente(fio({ peer_nome: '   ' }))).toBe('+55 84 99999-4698');
  });

  it('número de fora do Brasil aparece com o código do país separado', () => {
    expect(nomeDoCliente(fio({ peer_phone_e164: '+351912345678' }))).toBe('+351 912 345 678');
  });
});

describe('as recusas', () => {
  it('cada motivo que o banco devolve tem frase', () => {
    for (const motivo of [
      'conversa_inexistente',
      'ja_vinculada',
      'ficha_inexistente',
      'telefone_suprimido',
      'telefone_ja_cadastrado',
      'telefone_de_contato_existente',
      'categoria_invalida',
      'nome_obrigatorio',
    ]) {
      expect(MOTIVOS_DA_FICHA[motivo], motivo).toBeTruthy();
    }
    expect(fraseDoResultado({ ok: false, motivo: 'algo_novo' })).toBe(
      'Não deu para concluir. Tente de novo.',
    );
  });
});

describe('a aba na URL', () => {
  it('?aba=fora abre na aba e volta para a URL', () => {
    expect(estadoDaUrl({ aba: 'fora' }).aba).toBe('fora');
    expect(urlDoEstado(FILTROS_VAZIOS, null, 'fora')).toBe('?aba=fora');
  });

  it('?aba=consultoria abre na aba de quem fechou, e volta para a URL', () => {
    expect(estadoDaUrl({ aba: 'consultoria' }).aba).toBe('consultoria');
    expect(urlDoEstado(FILTROS_VAZIOS, null, 'consultoria')).toBe('?aba=consultoria');
  });

  it('?concluidas=1 abre a gaveta das concluídas, nas duas empresas desde 04/11/2026', () => {
    expect(urlDoEstado({ ...FILTROS_VAZIOS, concluidas: true }, null)).toBe('?concluidas=1');
    expect(estadoDaUrl({ concluidas: '1' }).filtros.concluidas).toBe(true);
  });

  it('endereço antigo das abas que saíram cai em Conversas (pivô de 06/10/2026)', () => {
    expect(estadoDaUrl({ aba: 'responderam' }).aba).toBe('conversas');
    expect(estadoDaUrl({ aba: 'aprovar' }).aba).toBe('conversas');
  });

  it('?cliente=<conversa> abre a conversa de quem não é ficha, e volta para a URL', () => {
    expect(estadoDaUrl({ cliente: 'fio-9' }).clienteId).toBe('fio-9');
    expect(estadoDaUrl({}).clienteId).toBeNull();
    expect(urlDoEstado(FILTROS_VAZIOS, null, 'conversas', 'fio-9')).toBe('?cliente=fio-9');
    // Com uma ficha aberta, quem vale é ela: as duas não ficam abertas juntas.
    expect(urlDoEstado(FILTROS_VAZIOS, 'org-1', 'conversas', 'fio-9')).toBe('?org=org-1');
  });

  it('?org=…&conversa= abre a ficha num número dela, e volta para a URL (15/12/2026)', () => {
    expect(estadoDaUrl({ org: 'org-1', conversa: 'fio-2' }).conversaDaFichaId).toBe('fio-2');
    // Sem ficha, o número sozinho não vale.
    expect(estadoDaUrl({ conversa: 'fio-2' }).conversaDaFichaId).toBeNull();
    expect(urlDoEstado(FILTROS_VAZIOS, 'org-1', 'conversas', null, 'todas', 'fio-2')).toBe(
      '?org=org-1&conversa=fio-2',
    );
    expect(urlDoEstado(FILTROS_VAZIOS, null, 'conversas', null, 'todas', 'fio-2')).toBe('');
  });
});

describe('com que recorte a tela de Conversas abre', () => {
  it('quem atende abre em "Minhas"', () => {
    expect(escopoInicialDe('admin')).toBe('minhas');
    expect(escopoInicialDe('gestor')).toBe('minhas');
    expect(escopoInicialDe('sdr')).toBe('minhas');
    expect(escopoInicialDe('embaixador')).toBe('minhas');
  });

  it('leitura e financeiro não atendem ninguém: abrem em "Todas"', () => {
    expect(escopoInicialDe('leitura')).toBe('todas');
    expect(escopoInicialDe('financeiro')).toBe('todas');
  });

  it('sem `?ver=`, vale o padrão de quem abriu', () => {
    expect(estadoDaUrl({}, 'minhas').filtros.escopo).toBe('minhas');
    expect(estadoDaUrl({}, 'todas').filtros.escopo).toBe('todas');
    // Um link direto para uma conversa também não traz `ver`.
    expect(estadoDaUrl({ org: 'org-1' }, 'minhas').filtros.escopo).toBe('minhas');
  });

  it('a escolha da pessoa vence o padrão, e valor estranho cai nele', () => {
    expect(estadoDaUrl({ ver: 'todas' }, 'minhas').filtros.escopo).toBe('todas');
    expect(estadoDaUrl({ ver: 'setor' }, 'minhas').filtros.escopo).toBe('setor');
    expect(estadoDaUrl({ ver: 'qualquer-coisa' }, 'minhas').filtros.escopo).toBe('minhas');
  });

  it('o endereço omite o padrão e guarda só a escolha diferente', () => {
    const minhas = { ...FILTROS_VAZIOS, escopo: 'minhas' as const };
    const todas = { ...FILTROS_VAZIOS, escopo: 'todas' as const };
    expect(urlDoEstado(minhas, null, 'conversas', null, 'minhas')).toBe('');
    expect(urlDoEstado(todas, null, 'conversas', null, 'minhas')).toBe('?ver=todas');
    // Para quem abre em "Todas" (leitura), nada muda em relação a antes.
    expect(urlDoEstado(todas, null, 'conversas', null, 'todas')).toBe('');
    expect(urlDoEstado(minhas, null, 'conversas', null, 'todas')).toBe('?ver=minhas');
  });

  it('ida e volta: o que o endereço guarda é o que a leitura devolve', () => {
    for (const escopo of ['minhas', 'setor', 'todas'] as const) {
      const url = urlDoEstado({ ...FILTROS_VAZIOS, escopo }, null, 'conversas', null, 'minhas');
      const params = Object.fromEntries(new URLSearchParams(url));
      expect(estadoDaUrl(params, 'minhas').filtros.escopo).toBe(escopo);
    }
  });

  it('"Limpar filtros" continua levando a "Todas"', () => {
    expect(FILTROS_VAZIOS.escopo).toBe('todas');
  });
});

describe('pareceFornecedor (as caixas de Conversas, 13/11/2026)', () => {
  it('quem escolheu "Quero ser fornecedor" ou "Já sou parceiro" no robô parece fornecedor', () => {
    expect(pareceFornecedor({ organization_id: null, ai_intent: 'parceria' })).toBe(true);
    expect(pareceFornecedor({ organization_id: null, ai_intent: 'suporte' })).toBe(true);
  });

  it('cliente, financeiro ou sem escolha continua cliente', () => {
    expect(pareceFornecedor({ organization_id: null, ai_intent: 'cliente' })).toBe(false);
    expect(pareceFornecedor({ organization_id: null, ai_intent: 'financeiro' })).toBe(false);
    expect(pareceFornecedor({ organization_id: null, ai_intent: null })).toBe(false);
  });

  it('quem já tem ficha não é avisado: já está em Fornecedores', () => {
    expect(pareceFornecedor({ organization_id: 'org-1', ai_intent: 'parceria' })).toBe(false);
  });
});
