import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type {
  AnuncioDaMetaComPessoas,
  PessoaDoAnuncioDaMeta,
  PessoaTalvezDoAnuncio,
  VersaoDoAnuncioDaMeta,
} from '@/components/relatorios/dados-vende';

import {
  avisoDeParado,
  avisoDeTextoAntigo,
  chegadasDos,
  contaComoCliente,
  contasDe,
  DIAS_NO_QUADRO,
  DIAS_PARADO_CAMPANHA,
  DIAS_PARADO_UM_ANUNCIO,
  diasDoQuadro,
  emOrdemDeLista,
  grupoNaTela,
  gruposDaAba,
  haQuanto,
  leituraDaComparacao,
  linhasDaComparacao,
  lugarDaPessoa,
  nivelDaPessoa,
  nomeDaPessoa,
  nomeNoCartao,
  porqueDaTemperatura,
  porquePodeTerVindo,
  publicoCurto,
  recortesDaTela,
  resumoDasContas,
  talvezDoGrupo,
  temperaturaNoCartao,
  textosDosAnuncios,
  textosNoCartao,
  type Chegada,
} from './painel-regras';

const AGORA = '2026-12-24T15:00:00Z';
const HORA = 3_600_000;
const ha = (horas: number) => new Date(new Date(AGORA).getTime() - horas * HORA).toISOString();

let seq = 0;
function pessoa(parte: Partial<PessoaDoAnuncioDaMeta> = {}): PessoaDoAnuncioDaMeta {
  seq += 1;
  return {
    conversation_id: `c${seq}`,
    organization_id: null,
    nome: `Pessoa ${seq}`,
    telefone: '+5584999990000',
    chegou_em: ha(24),
    voltou_em: null,
    cliques: 1,
    temperatura: null,
    motivos: [],
    concluida: false,
    esperando: null,
    responsavel: null,
    ...parte,
  };
}
function anuncio(parte: Partial<AnuncioDaMetaComPessoas> = {}): AnuncioDaMetaComPessoas {
  seq += 1;
  return {
    id: `52600000${1000 + seq}`,
    nome: null,
    imoveis: [],
    video: null,
    titulo: 'Lotes novos',
    corpo: null,
    link: null,
    tipo: 'ad',
    da_imova: true,
    na_aba: true,
    primeira_em: null,
    ultima_em: null,
    pessoas: [],
    ...parte,
  };
}
const texto = (parte: Partial<VersaoDoAnuncioDaMeta>): VersaoDoAnuncioDaMeta => ({
  chave: 'a',
  titulo: 'Lotes novos',
  corpo: null,
  videos: [],
  primeira_em: ha(240),
  ultima_em: ha(120),
  ...parte,
});
const varias = (n: number, parte: Partial<PessoaDoAnuncioDaMeta>) => Array.from({ length: n }, () => pessoa(parte));
const talvez = (parte: Partial<PessoaTalvezDoAnuncio>): PessoaTalvezDoAnuncio => ({
  ...pessoa(),
  grupo: 'Terreno',
  pista: 'rua',
  trecho: 'Rua dos Ipês',
  nos_portais: false,
  horas_antes: null,
  veio: null,
  ...parte,
});

describe('até onde a conversa foi', () => {
  it('vale o ponto mais alto, mesmo que a pessoa tenha esfriado', () => {
    expect(nivelDaPessoa({ pico: 'quente', continuou: true })).toBe(3);
    expect(nivelDaPessoa({ pico: 'morno', continuou: false })).toBe(2);
    expect(nivelDaPessoa({ pico: 'frio', continuou: true })).toBe(1);
    expect(nivelDaPessoa({ pico: null, continuou: false })).toBe(0);
    expect(temperaturaNoCartao(pessoa({ pico: 'morno', temperatura: 'frio' }))).toBe('Morno, hoje frio');
    expect(temperaturaNoCartao(pessoa({ pico: 'quente', temperatura: 'quente' }))).toBe('Quente');
    expect(temperaturaNoCartao(pessoa({}))).toBe('Sem temperatura');
  });

  it('conta gente, nunca porcentagem', () => {
    const ps = [
      pessoa({ pico: 'quente', continuou: true }),
      pessoa({ pico: 'morno', continuou: true, visita: true }),
      pessoa({ continuou: true }),
      pessoa({}),
    ];
    expect(contasDe(ps)).toEqual({ chegaram: 4, continuaram: 3, interesse: 2, quentes: 1, visitas: 1 });
    expect(resumoDasContas(contasDe(ps))).toBe('4 chegaram, 3 continuaram, 2 com interesse, 1 quente');
    expect(resumoDasContas(contasDe([pessoa({})]))).toBe('1 chegou, ninguém continuou, ninguém com interesse');
  });

  it('proprietário e parceiro ficam na lista, no fim, e fora da conta', () => {
    const dono = pessoa({ fora_da_conta: 'proprietario', pico: 'quente' });
    const cliente = pessoa({});
    expect(contaComoCliente(dono)).toBe(false);
    expect(emOrdemDeLista([dono, cliente])).toEqual([cliente, dono]);
    expect(temperaturaNoCartao(dono)).toBe('Proprietário');
    expect(porqueDaTemperatura(dono)).toBe('Fora da conta: não é cliente');
  });

  it('quem não respondeu não ganha motivo', () => {
    expect(porqueDaTemperatura(pessoa({ continuou: false }))).toBe('Não respondeu mais');
    expect(porqueDaTemperatura(pessoa({ continuou: true }))).toBe('Continuou a conversa');
  });
});

describe('quem chegou', () => {
  it('a mesma pessoa em dois anúncios conta uma vez, pela primeira chegada', () => {
    const a = anuncio({ pessoas: [pessoa({ conversation_id: 'x', chegou_em: ha(10) })] });
    const b = anuncio({ pessoas: [pessoa({ conversation_id: 'x', chegou_em: ha(50) }), pessoa({ chegou_em: ha(30) })] });
    const r = chegadasDos([a, b]);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ conversation_id: 'x', anuncio: b.id });
  });

  it('nome que é só um ponto ou um desenho não é nome', () => {
    expect(nomeDaPessoa({ nome: '.' })).toBe('Sem nome');
    expect(nomeDaPessoa({ nome: '🌵' })).toBe('Sem nome');
    expect(nomeDaPessoa({ nome: null })).toBe('Sem nome');
    expect(nomeDaPessoa({ nome: ' Ana ' })).toBe('Ana');
  });

  it('diz o DDD e o estado; fora do Brasil, só isso', () => {
    expect(lugarDaPessoa('+5584999990000')).toBe('DDD 84 · RN');
    expect(lugarDaPessoa('+558333330000')).toBe('DDD 83 · PB');
    expect(lugarDaPessoa('+351912345678')).toBe('Fora do Brasil');
    expect(lugarDaPessoa(null)).toBe('Sem número');
  });
});

describe('os anúncios por grupo', () => {
  it('só os desta aba, juntos pelo grupo', () => {
    const [n, p, fora, sala] = [
      anuncio({ grupo: 'Terreno', publico: 'Natal' }),
      anuncio({ grupo: 'Terreno', publico: 'Pipa' }),
      anuncio({ grupo: 'Terreno', publico: 'João Pessoa', na_aba: false }),
      anuncio({ grupo: 'Sala' }),
    ];
    expect(gruposDaAba([n, p, fora, sala]).map((g) => [g.nome, g.anuncios.length])).toEqual([
      ['Terreno', 2],
      ['Sala', 1],
    ]);
  });

  it('trocar o nome do anúncio não tira a página dele da tela', () => {
    const [a, b] = [anuncio({ grupo: 'Terreno' }), anuncio({ grupo: 'Sala' })];
    const depois = gruposDaAba([a, { ...b, grupo: 'Sala no prédio novo' }]);
    expect(grupoNaTela(depois, [b.id])!.nome).toBe('Sala no prédio novo');
    expect(grupoNaTela(depois, [])!.nome).toBe('Terreno');
    // O escolhido saiu da aba: volta para o primeiro.
    expect(grupoNaTela(gruposDaAba([a]), [b.id])!.nome).toBe('Terreno');
  });

  it('o cartão leva o público; sem público, o nome ou o fim do código', () => {
    expect(nomeNoCartao(anuncio({ nome: 'Terreno · público de Natal', publico: 'Natal' }), false)).toBe('Público de Natal');
    expect(nomeNoCartao(anuncio({ nome: 'Sala comercial' }), true)).toBe('Sala comercial');
    expect(publicoCurto(anuncio({ id: '52601390294491' }))).toBe('Código 4491');
  });

  it('com um anúncio só, não compara público', () => {
    expect(recortesDaTela(1)).not.toContain('publico');
    expect(recortesDaTela(3)[0]).toBe('publico');
  });
});

describe('o aviso de parado', () => {
  const par = (horasA: number, horasB: number, parte: Partial<AnuncioDaMetaComPessoas> = {}) => [
    anuncio({ publico: 'Natal', pessoas: [pessoa({ chegou_em: ha(horasA) })], ...parte }),
    anuncio({ publico: 'Pipa', pessoas: [pessoa({ chegou_em: ha(horasB) })], ...parte }),
  ];
  const aviso = (as: AnuncioDaMetaComPessoas[]) => avisoDeParado(as, chegadasDos(as), AGORA);

  it('os prazos são os mesmos do banco', () => {
    const sql = readFileSync(
      join(__dirname, '../../../../../supabase/migrations/20261224200000_cada_anuncio_da_meta_com_a_sua_pagina.sql'),
      'utf8',
    );
    expect(sql).toContain(
      `case when g.n >= 2 then interval '${DIAS_PARADO_CAMPANHA} days' else interval '${DIAS_PARADO_UM_ANUNCIO} days' end as prazo`,
    );
  });

  it('a campanha avisa com 2 dias; o anúncio sozinho, só com 5', () => {
    expect(aviso(par(47, 60)).tom).toBe('calmo');
    expect(aviso(par(49, 60)).tom).toBe('alerta');
    const um = [anuncio({ pessoas: [pessoa({ chegou_em: ha(4 * 24) })] })];
    expect(aviso(um).tom).toBe('calmo');
    um[0]!.pessoas = [pessoa({ chegou_em: ha(5 * 24 + 1) })];
    expect(aviso(um)).toMatchObject({ tom: 'alerta', titulo: 'Ninguém chega por este anúncio há 5 dias' });
  });

  it('aponta o público que parou antes dos outros', () => {
    expect(aviso(par(60, 8 * 24)).texto).toContain('Pelo anúncio de Pipa, ninguém desde 16/12.');
  });

  it('"Já vi" silencia até chegar gente e parar de novo', () => {
    expect(aviso(par(60, 70, { parada_vista_ate: ha(60) })).tom).toBe('visto');
    expect(aviso(par(60, 70, { parada_vista_ate: ha(65) })).tom).toBe('alerta');
  });

  it('pausado na Meta de propósito não é alerta', () => {
    expect(aviso(par(300, 300, { na_meta: 'pausado' }))).toMatchObject({ tom: 'calmo', titulo: 'Pausado na Meta' });
  });

  it('sem ninguém, conta desde o dia em que entrou no CRM', () => {
    expect(aviso([anuncio({ cadastrado_em: ha(24) })]).titulo).toBe('Esperando a primeira pessoa');
    expect(aviso([anuncio({ cadastrado_em: ha(6 * 24) })])).toMatchObject({
      tom: 'alerta',
      titulo: 'Ninguém chegou por este anúncio em 6 dias',
    });
  });

  it('o tempo em palavras', () => {
    expect(haQuanto(30 * 60_000)).toBe('menos de 1 hora');
    expect(haQuanto(5 * HORA)).toBe('5 horas');
    expect(haQuanto(71 * HORA)).toBe('quase 3 dias');
    expect(haQuanto(8 * 24 * HORA)).toBe('8 dias');
  });
});

describe('o quadro dos dias', () => {
  const chegadas = (...horas: number[]): Chegada[] => horas.map((h) => ({ ...pessoa({ chegou_em: ha(h) }), anuncio: 'x' }));

  it('são 17 dias até hoje, no fuso de Natal', () => {
    // 24/12 às 02:30 UTC ainda é dia 23 em Natal.
    const r = diasDoQuadro([{ ...pessoa({ chegou_em: '2026-12-24T02:30:00Z' }), anuncio: 'x' }], AGORA);
    expect(r).toHaveLength(DIAS_NO_QUADRO);
    expect(r.at(-1)!.chave).toBe('2026-12-24');
    expect(r.find((d) => d.pessoas.length)!.chave).toBe('2026-12-23');
  });

  it('gente demais num dia vira "+N"', () => {
    const r = diasDoQuadro(chegadas(1, 1, 1, 1, 1, 1, 1, 1, 1), AGORA);
    expect(r.at(-1)).toMatchObject({ resto: 2 });
    expect(r.at(-1)!.pessoas).toHaveLength(7);
  });

  it('parado há muito tempo, mostra os dias em que alguém chegou', () => {
    const r = diasDoQuadro(chegadas(40 * 24, 42 * 24), AGORA);
    expect(r.reduce((n, d) => n + d.pessoas.length, 0)).toBe(2);
  });
});

describe('a comparação', () => {
  const ler = (r: Parameters<typeof linhasDaComparacao>[0], as: AnuncioDaMetaComPessoas[], extra: Chegada[] = []) => {
    const ps = [...chegadasDos(as), ...extra];
    const linhas = linhasDaComparacao(r, as, ps);
    return { linhas, frase: leituraDaComparacao(r, linhas, ps.length) };
  };

  it('com pouca gente, diz que ainda não dá para comparar', () => {
    const { frase } = ler('app', [anuncio({ pessoas: [pessoa({ onde: 'instagram' }), pessoa({ onde: 'facebook' })] })]);
    expect(frase).toBe('Só 2 pessoas até agora. Ainda não dá para comparar.');
  });

  it('o público que trouxe gente quente', () => {
    const { frase } = ler('publico', [
      anuncio({ publico: 'Pipa', pessoas: [...varias(2, { pico: 'quente', continuou: true }), ...varias(5, {})] }),
      anuncio({ publico: 'Natal', pessoas: [...varias(3, { pico: 'morno' }), ...varias(9, {})] }),
    ]);
    expect(frase).toBe(
      'Só o público de Pipa trouxe gente quente: 2 de 7 pessoas. De Natal vieram 12, e ninguém passou de morno.',
    );
  });

  it('quem a equipe confirmou aparece à parte, e as linhas somam todo mundo', () => {
    const as = [anuncio({ publico: 'Pipa', pessoas: varias(6, { onde: 'instagram' }) }), anuncio({ publico: 'Natal', pessoas: varias(4, { onde: null }) })];
    const { linhas } = ler('app', as, [{ ...pessoa({}), anuncio: null }]);
    expect(linhas.map((l) => [l.nome, l.contas.chegaram])).toEqual([
      ['Instagram', 6],
      ['Não deu para saber', 4],
      ['Sem o código', 1],
    ]);
  });

  it('só diz que quem escreve continua mais quando a diferença é grande e há gente', () => {
    const gente = (botaoSim: number) => [
      anuncio({
        pessoas: [
          ...varias(botaoSim, { como_chamou: 'botao', continuou: true, frase: 'Quero ver' }),
          ...varias(10 - botaoSim, { como_chamou: 'botao', frase: 'Quero ver' }),
          ...varias(8, { como_chamou: 'propria', continuou: true }),
          ...varias(2, { como_chamou: 'propria' }),
        ],
      }),
    ];
    expect(ler('mensagem', gente(4)).frase).toContain('Quem escreve continua mais: 8 de 10, contra 4 de 10');
    expect(ler('mensagem', gente(7)).frase).toContain('As duas formas estão parecidas');
    expect(ler('mensagem', gente(4)).linhas[0]!.sub).toBe('“Quero ver”');
  });

  it('DDD: o que não é RN nem Paraíba vai junto', () => {
    const { linhas, frase } = ler('ddd', [
      anuncio({
        pessoas: [
          ...varias(6, {}),
          pessoa({ telefone: '+5511999990000' }),
          pessoa({ telefone: '+351912345678' }),
        ],
      }),
    ]);
    expect(linhas.at(-1)).toMatchObject({ nome: 'Outros lugares', sub: 'SP, fora do Brasil' });
    expect(frase).toContain('2 de 8 têm telefone de fora do RN e da Paraíba.');
  });
});

describe('os textos do anúncio', () => {
  const antigo = texto({ chave: 'a', titulo: 'Lotes novos', videos: ['v1'] });
  const novo = texto({ chave: 'b', titulo: 'Lotes com vista', videos: ['v2'], primeira_em: ha(100), ultima_em: ha(20) });

  it('o de agora vem primeiro, e diz se o vídeo mudou', () => {
    const r = textosNoCartao(anuncio({ versoes: [antigo, novo], pessoas: [pessoa({ versao: 'b', pico: 'morno' }), pessoa({ versao: 'a' })] }));
    expect(r.map((t) => t.chave)).toEqual(['b', 'a']);
    expect(r[0]).toMatchObject({ quando: 'Visto desde 20/12, com vídeo novo', resumo: '1 pessoa, 1 com interesse' });
    expect(r[1]!.quando).toBe('Antes, de 14/12 a 19/12');
  });

  it('dois textos com o mesmo título ganham a data, para não confundir', () => {
    const outro = texto({ chave: 'c', titulo: 'Lotes novos', primeira_em: ha(100) });
    expect(textosDosAnuncios([anuncio({ versoes: [antigo, outro] })]).map((t) => t.nome)).toEqual([
      'Lotes novos (desde 14/12)',
      'Lotes novos (desde 20/12)',
    ]);
  });

  it('avisa o anúncio que ficou com o texto antigo, e só ele', () => {
    const atras = anuncio({ publico: 'Pipa', versoes: [antigo] });
    const naFrente = anuncio({ publico: 'Natal', versoes: [antigo, novo] });
    expect(avisoDeTextoAntigo(atras, [atras, naFrente])).toBe(
      'Pode estar com o texto antigo: na última pessoa que chegou, em 19/12, ainda aparecia “Lotes novos”. O anúncio de Natal já mostra “Lotes com vista”.',
    );
    expect(avisoDeTextoAntigo(naFrente, [atras, naFrente])).toBeNull();
  });
});

describe('quem pode ter vindo do anúncio', () => {
  it('diz o que bate e o que pesa contra', () => {
    expect(porquePodeTerVindo(talvez({ nos_portais: true, horas_antes: 1 }))).toBe(
      'A conversa fala da Rua dos Ipês, a rua que está no texto do anúncio. O mesmo imóvel também está nos portais. Chegou 1 hora antes da primeira pessoa com o código.',
    );
    expect(porquePodeTerVindo(talvez({ horas_antes: 72 }))).toContain('Chegou 3 dias antes');
  });

  it('quem falta responder vem primeiro, e só o grupo da tela', () => {
    const [sim, falta, outro] = [talvez({ veio: true, pico: 'quente' }), talvez({}), talvez({ grupo: 'Sala' })];
    expect(talvezDoGrupo([sim, falta, outro], 'Terreno')).toEqual([falta, sim]);
  });
});
