import { describe, expect, it } from 'vitest';

import type { AnuncioDaMetaComPessoas, PessoaDoAnuncioDaMeta } from '@/components/relatorios/dados-vende';
import {
  codigoDoAnuncio,
  etiquetaDoAnuncio,
  etiquetaDoVideo,
  imoveisParaEscolher,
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
      nome: null,
      imoveis: [],
      video: null,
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

describe('a etiqueta da conversa (igual à do banco)', () => {
  it('o nome que a equipe deu; sem nome, o título', () => {
    expect(etiquetaDoAnuncio({ nome: 'Pipa · Natal', titulo: 'Um cantinho da Mata da Pipa' })).toBe(
      'Anúncio Meta · Pipa · Natal',
    );
    expect(etiquetaDoAnuncio({ nome: null, titulo: 'Um cantinho da Mata da Pipa' })).toBe(
      'Anúncio Meta · Um cantinho da Mata da Pipa',
    );
    expect(etiquetaDoAnuncio({ nome: '  ', titulo: null })).toBe('Anúncio Meta · sem título');
  });
  it('pelo vídeo: a parte comum dos nomes, ou o título', () => {
    expect(etiquetaDoVideo({ nome: 'Pipa', titulo: 'Um cantinho da Mata da Pipa' })).toBe('Vídeo do anúncio · Pipa');
    expect(etiquetaDoVideo({ nome: null, titulo: 'Um cantinho da Mata da Pipa' })).toBe(
      'Vídeo do anúncio · Um cantinho da Mata da Pipa',
    );
  });
});

describe('o código do anúncio posto à mão', () => {
  it('é o "ID do anúncio" do Gerenciador: só números, sem os espaços de quem colou', () => {
    expect(codigoDoAnuncio('52601390294491')).toBe('52601390294491');
    expect(codigoDoAnuncio(' 120251 297618 790739 ')).toBe('120251297618790739');
  });
  it('letra, traço, curto demais ou vazio: não é código', () => {
    expect(codigoDoAnuncio('ID 52601390294491')).toBeNull();
    expect(codigoDoAnuncio('5260-1390294491')).toBeNull();
    expect(codigoDoAnuncio('1234')).toBeNull();
    expect(codigoDoAnuncio('')).toBeNull();
    expect(codigoDoAnuncio('1'.repeat(31))).toBeNull();
  });
});

describe('a lista para escolher o imóvel do anúncio', () => {
  const todos = [
    { codigo: 'TE0005_IMOVA', titulo: '4 terrenos em Pipa', no_ar: false },
    { codigo: 'IM0001', titulo: 'Casa na Av. Estrela do Mar', no_ar: true },
    { codigo: 'TE0007', titulo: 'Terreno à venda com 1.338 m² em Pipa', no_ar: true },
    { codigo: 'TE0008', titulo: '3 terrenos à venda com 2.000 m² em Pipa', no_ar: true },
  ];
  it('os escolhidos primeiro, depois os do ar, depois os de fora', () => {
    expect(imoveisParaEscolher(todos, ['TE0008'], '').map((i) => i.codigo)).toEqual([
      'TE0008',
      'IM0001',
      'TE0007',
      'TE0005_IMOVA',
    ]);
  });
  it('a busca acha por código e por título, sem acento, e não esconde o escolhido', () => {
    expect(imoveisParaEscolher(todos, ['IM0001'], 'PIPA').map((i) => i.codigo)).toEqual([
      'IM0001',
      'TE0007',
      'TE0008',
      'TE0005_IMOVA',
    ]);
    expect(imoveisParaEscolher(todos, [], 'te0007').map((i) => i.codigo)).toEqual(['TE0007']);
    expect(imoveisParaEscolher(todos, [], 'estrelá').map((i) => i.codigo)).toEqual(['IM0001']);
  });
});
