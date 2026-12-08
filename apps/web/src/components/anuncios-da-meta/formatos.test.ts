import { describe, expect, it } from 'vitest';

import type { AnuncioDaMetaComPessoas, PessoaDoAnuncioDaMeta } from '@/components/relatorios/dados-vende';
import {
  avisoDaCampanha,
  cidadeDaRegiao,
  codigoDoAnuncio,
  codigosNaCampanha,
  etiquetaDoAnuncio,
  etiquetaDoVideo,
  imoveisParaEscolher,
  legendaDasTemperaturas,
  motivoDaTemperatura,
  nomeDoAnuncio,
  numerosParaCopiar,
  porqueDecidir,
  quantosNumeros,
  quemAtende,
  quemTrouxe,
  separarAnuncios,
  situacaoDaPessoa,
  situacaoNaMeta,
  telefoneDaPessoa,
  temperaturasDoAnuncio,
  textoDaEscolha,
  todosOsNumeros,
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

describe('escolher os anúncios (proposta D)', () => {
  const gente = (nome: string | null, telefone: string | null) =>
    ({ nome, telefone }) as unknown as PessoaDoAnuncioDaMeta;
  const anuncio = (parte: Partial<AnuncioDaMetaComPessoas>): AnuncioDaMetaComPessoas =>
    ({
      id: '1',
      nome: null,
      imoveis: [],
      video: null,
      titulo: null,
      corpo: null,
      link: null,
      tipo: 'ad',
      da_imova: null,
      primeira_em: null,
      ultima_em: null,
      pessoas: [],
      ...parte,
    }) as AnuncioDaMetaComPessoas;

  it('separa nesta aba, para decidir, fora e parados', () => {
    const r = separarAnuncios([
      anuncio({ id: 'a', da_imova: true }),
      anuncio({ id: 'b', da_imova: false }),
      anuncio({ id: 'c', da_imova: null, na_meta: 'ativo' }),
      anuncio({ id: 'd', da_imova: null, na_meta: 'desativado' }),
      anuncio({ id: 'e', da_imova: null, na_meta: 'rascunho' }),
      // Desativado na Meta, mas já trouxe gente: pede decisão.
      anuncio({ id: 'f', da_imova: null, na_meta: 'desativado', pessoas: [gente('Ana', '+5584')] }),
      // Sem a leitura da Meta (só pelo WhatsApp): pede decisão.
      anuncio({ id: 'g', da_imova: null }),
      // A chave da aba vale mais que a marca "é da Imova".
      anuncio({ id: 'h', da_imova: true, na_aba: false }),
      anuncio({ id: 'i', da_imova: false, na_aba: true }),
    ]);
    expect(r.naAba.map((a) => a.id)).toEqual(['a', 'i']);
    expect(r.fora.map((a) => a.id)).toEqual(['b', 'h']);
    expect(r.paraDecidir.map((a) => a.id)).toEqual(['c', 'f', 'g']);
    expect(r.parados.map((a) => a.id)).toEqual(['d', 'e']);
  });

  it('dá nome pelo que a equipe deu, pela campanha com o público, ou pelo título', () => {
    expect(nomeDoAnuncio({ nome: 'Terreno Pipa · público de Natal', titulo: 'x', campanha: 'y', regiao: null, conjunto: null })).toBe(
      'Terreno Pipa · público de Natal',
    );
    expect(nomeDoAnuncio({ nome: null, titulo: 'x', campanha: 'Terreno PIPA', regiao: 'João Pessoa (PB) + 17 km', conjunto: null })).toBe(
      'Terreno PIPA · público de João Pessoa',
    );
    expect(nomeDoAnuncio({ nome: null, titulo: 'Um cantinho', campanha: null, regiao: null, conjunto: null })).toBe('Um cantinho');
    expect(nomeDoAnuncio({ nome: ' ', titulo: null, campanha: null, regiao: null, conjunto: null })).toBe('Anúncio sem título');
    expect(cidadeDaRegiao('Pipa (RN)')).toBe('Pipa');
    expect(cidadeDaRegiao(null)).toBeNull();
  });

  it('lê o código do imóvel no nome da campanha, ou sugere o nome', () => {
    expect(codigosNaCampanha('Terreno PIPA · te0007 TE0008 TE0007')).toEqual(['TE0007', 'TE0008']);
    expect(avisoDaCampanha({ campanha: 'Casa · IM0001', imoveis: [] })).toEqual({ tipo: 'lido', codigos: ['IM0001'] });
    expect(
      avisoDaCampanha({
        campanha: 'Terreno PIPA',
        imoveis: [
          { codigo: 'TE0007', titulo: null, id: null },
          { codigo: 'TE0008', titulo: null, id: null },
        ],
      }),
    ).toEqual({ tipo: 'sem_codigo', sugestao: 'Terreno PIPA · TE0007 TE0008' });
    expect(avisoDaCampanha({ campanha: 'Sala Brisa Mall', imoveis: [] })).toEqual({ tipo: 'sem_codigo', sugestao: null });
    expect(avisoDaCampanha({ campanha: null, imoveis: [] })).toBeNull();
  });

  it('diz por que decidir e quem o anúncio trouxe', () => {
    expect(porqueDecidir({ pessoas: [gente('Carla', '+1')], lido_da_meta_em: null })).toBe(
      '1 pessoa já chegou por ele, e ninguém escolheu se ele fica nesta aba.',
    );
    expect(porqueDecidir({ pessoas: [], lido_da_meta_em: '2026-12-08T20:00:00Z' })).toBe('Novo na conta da Imova na Meta.');
    expect(quemTrouxe([])).toBe('Ninguém ainda');
    expect(quemTrouxe([gente('Carla', null)])).toBe('1 pessoa: Carla');
    expect(quemTrouxe([gente('Ana', null), gente(null, null), gente('Caio', null)])).toBe('3 pessoas: Ana, sem nome e Caio');
    expect(situacaoNaMeta('ativo')).toBe('Ativo na Meta');
    expect(situacaoNaMeta(null)).toBeNull();
  });

  it('copia todos os números dos anúncios e do vídeo, sem repetir', () => {
    const t = todosOsNumeros(
      [{ pessoas: [gente('A', '+5583999909092'), gente('B', '+5584994644864')] }, { pessoas: [gente('C', '+5583991258108')] }],
      [{ pessoas: [gente('A de novo', '+5583999909092'), gente('D', null)] }],
    );
    expect(t).toBe('+5583999909092\n+5584994644864\n+5583991258108');
  });

  it('diz o que a escolha mudou', () => {
    expect(textoDaEscolha('Natal', false, true)).toBe(
      '“Natal” saiu desta aba. As conversas e os leads continuam no CRM.',
    );
    expect(textoDaEscolha('Natal', true, false)).toBe('“Natal” voltou para esta aba.');
    expect(textoDaEscolha('Sala', true, null)).toBe('“Sala” fica nesta aba.');
    expect(textoDaEscolha('Sala', false, null)).toBe(
      '“Sala” ficou fora desta aba. As conversas e os leads continuam no CRM.',
    );
    expect(textoDaEscolha('Sala', null, true)).toBe('“Sala” voltou para “Para decidir”.');
  });
});
