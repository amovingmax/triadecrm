import { describe, expect, it } from 'vitest';

import type { AnuncioDaMetaComPessoas, PessoaDoAnuncioDaMeta } from '@/components/relatorios/dados-vende';
import {
  legendaDasTemperaturas,
  motivoDaTemperatura,
  numerosParaCopiar,
  quantosNumeros,
  quemAtende,
  situacaoDaPessoa,
  telefoneDaPessoa,
  temperaturasDoAnuncio,
} from './formatos';

function pessoa(parcial: Partial<PessoaDoAnuncioDaMeta>): PessoaDoAnuncioDaMeta {
  return {
    conversation_id: 'c1',
    organization_id: null,
    nome: 'Guilherme',
    telefone: '+5584999290074',
    chegou_em: '2026-11-11T09:00:15Z',
    voltou_em: null,
    cliques: 1,
    temperatura: null,
    motivos: [],
    concluida: false,
    esperando: null,
    responsavel: null,
    ...parcial,
  };
}

describe('o número de quem veio', () => {
  it('aparece inteiro, no formato do resto do CRM', () => {
    expect(telefoneDaPessoa('+5584999290074')).toBe('+55 84 99929-0074');
  });
  it('sem número, diz que não tem', () => {
    expect(telefoneDaPessoa(null)).toBe('sem número');
  });
  it('vai para a outra campanha um por linha, com o +55, sem repetir', () => {
    const lista = [
      pessoa({ telefone: '+5584999290074' }),
      pessoa({ telefone: '+5584996696351' }),
      pessoa({ telefone: '+5584999290074' }),
      pessoa({ telefone: null }),
    ];
    expect(numerosParaCopiar(lista)).toBe('+5584999290074\n+5584996696351');
    expect(quantosNumeros(lista)).toBe(2);
  });
  it('sem nenhum número, não copia nada', () => {
    expect(numerosParaCopiar([pessoa({ telefone: null })])).toBe('');
    expect(quantosNumeros([])).toBe(0);
  });
});

describe('a situação e quem atende', () => {
  it('concluída vence a vez de alguém', () => {
    expect(situacaoDaPessoa(pessoa({ concluida: true, esperando: 'gente' }))).toBe('Concluída');
  });
  it('diz de quem é a vez', () => {
    expect(situacaoDaPessoa(pessoa({ esperando: 'gente' }))).toBe('Esperando a gente');
    expect(situacaoDaPessoa(pessoa({ esperando: 'cliente' }))).toBe('Esperando o cliente');
    expect(situacaoDaPessoa(pessoa({}))).toBe('Aberta');
  });
  it('quem atende pelo primeiro nome', () => {
    expect(quemAtende('Rafael Abreu')).toBe('Rafael');
    expect(quemAtende(null)).toBe('Ninguém');
    expect(quemAtende('  ')).toBe('Ninguém');
  });
});

describe('a temperatura', () => {
  it('o motivo que vem primeiro no Funil', () => {
    expect(motivoDaTemperatura(['preco', 'pediu_visita'])).toBe('pediu visita');
    expect(motivoDaTemperatura([])).toBeNull();
  });
  it('o resumo do anúncio, do quente ao frio', () => {
    const a: AnuncioDaMetaComPessoas = {
      id: '1',
      titulo: 'Terrenos',
      corpo: null,
      link: null,
      tipo: 'ad',
      da_imova: true,
      primeira_em: '2026-12-08T12:00:00Z',
      ultima_em: '2026-12-09T12:00:00Z',
      pessoas: [
        pessoa({ temperatura: 'frio' }),
        pessoa({ temperatura: 'morno' }),
        pessoa({ temperatura: 'quente' }),
        pessoa({ temperatura: 'morno' }),
        pessoa({ temperatura: 'fora' }),
        pessoa({ temperatura: null }),
      ],
    };
    const fatias = temperaturasDoAnuncio(a);
    expect(fatias).toEqual([
      { temperatura: 'quente', n: 1 },
      { temperatura: 'morno', n: 2 },
      { temperatura: 'frio', n: 1 },
    ]);
    expect(legendaDasTemperaturas(fatias)).toBe('1 quente · 2 mornos · 1 frio');
    expect(legendaDasTemperaturas([])).toBe('ninguém com temperatura');
  });
});
