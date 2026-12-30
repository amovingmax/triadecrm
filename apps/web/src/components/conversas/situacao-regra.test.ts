import { describe, expect, it } from 'vitest';

import type { ResumoDaPassagem } from '@/components/ia-que-atende/resumo-da-passagem-formatos';

import {
  avisosDaConversa,
  janelaNaLinha,
  marcaDaPassagem,
  oQueAIaEntendeu,
  oQueFazer,
  quando,
  quemAtende,
  rotuloDosAvisos,
  type EntradaDaSituacao,
} from './situacao-regra';

// 29/12/2026, 15h em Fortaleza.
const AGORA = new Date('2026-12-29T18:00:00Z');
const daqui = (min: number) => new Date(AGORA.getTime() + min * 60_000).toISOString();
const aberta = (min: number) =>
  ({ situacao: 'aberta', expiraEm: daqui(min), restanteMin: min }) as EntradaDaSituacao['janela'];

const EM_DIA: EntradaDaSituacao = {
  agora: AGORA.getTime(),
  nome: 'Marcos',
  janela: aberta(23 * 60),
  ligacaoPerdida: null,
  passagem: null,
  iaSegue: false,
  esperandoDesde: null,
  guardadas: [],
  transferencia: null,
  ganhou: false,
};
const linha = (e: Partial<Parameters<typeof oQueFazer>[0]> = {}) =>
  oQueFazer({
    concluida: null,
    naoContatar: false,
    nome: 'Marcos',
    guardadas: 0,
    proximoPasso: null,
    avisos: [],
    iaAtende: false,
    semLeitura: false,
    ...e,
  });

describe('o que é aviso', () => {
  it('conversa em dia não tem nenhum, e o botão continua lá', () => {
    expect(avisosDaConversa(EM_DIA)).toEqual([]);
    expect(rotuloDosAvisos(0)).toBe('Detalhes');
    expect(rotuloDosAvisos(1)).toBe('1 aviso');
    expect(rotuloDosAvisos(4)).toBe('4 avisos');
  });

  it('tudo junto: a resposta primeiro, e nada se perde', () => {
    const avisos = avisosDaConversa({
      ...EM_DIA,
      janela: aberta(40),
      ligacaoPerdida: 'Marcos ligou às 14:20 e ninguém atendeu.',
      passagem: { para: 'Rafael', em: daqui(-153) },
      esperandoDesde: daqui(-90),
      guardadas: [{ id: 'g1', texto: 'A visita pode ser sábado.' }],
      transferencia: { por: 'Bárbara', nota: 'quer visitar sábado' },
      ganhou: true,
    });
    expect(avisos.map((a) => a.id)).toEqual([
      'resposta',
      'ligacao',
      'guardada:g1',
      'transferida',
      'ganho',
    ]);
  });

  it('espera, passagem e janela são um aviso só, sem repetir a história', () => {
    const [aviso, ...outros] = avisosDaConversa({
      ...EM_DIA,
      janela: aberta(40),
      passagem: { para: 'Rafael', em: daqui(-153) },
      esperandoDesde: daqui(-90),
    });
    expect(outros).toEqual([]);
    expect(aviso).toEqual({
      id: 'resposta',
      tom: 'urgente',
      titulo: 'Espera resposta há 1 h',
      detalhe: 'A IA passou para Rafael e ninguém respondeu.',
      prazo: 'Responda até as 15:40. Depois, só modelo aprovado.',
    });
  });

  it('cada parte sozinha também vira aviso', () => {
    const so = (e: Partial<EntradaDaSituacao>) => avisosDaConversa({ ...EM_DIA, ...e })[0];
    expect(so({ passagem: { para: null, em: daqui(-20) } })).toMatchObject({
      tom: 'ia',
      titulo: 'A IA passou para a equipe às 14:40',
      detalhe: 'Ninguém da equipe respondeu ainda.',
      prazo: null,
    });
    expect(so({ janela: aberta(40) })).toMatchObject({
      titulo: 'A janela fecha às 15:40',
      prazo: 'Depois, só modelo aprovado.',
    });
    expect(so({ esperandoDesde: daqui(-90) })).toMatchObject({ detalhe: null, prazo: null });
  });

  it('o dia que o cliente pediu: a IA chama, e a linha diz quando', () => {
    const retorno = {
      frase: 'A IA chama Marcos na segunda, 04/01, às 09:00',
      detalhe: 'Ela manda “Bom dia!” e continua o atendimento.',
    };
    const calmos = avisosDaConversa({ ...EM_DIA, retorno });
    expect(calmos).toEqual([
      { id: 'retorno', tom: 'calmo', titulo: retorno.frase, detalhe: retorno.detalhe, prazo: null },
    ]);
    expect(linha({ avisos: calmos, proximoPasso: 'Retomar o contato' })).toEqual({
      icone: 'retorno',
      rotulo: null,
      texto: 'A IA chama Marcos na segunda, 04/01, às 09:00, como combinado.',
    });
    // Outra dúvida dele esperando vem antes do combinado.
    const urgentes = avisosDaConversa({ ...EM_DIA, retorno, esperandoDesde: daqui(-90) });
    expect(urgentes.map((a) => a.id)).toEqual(['resposta', 'retorno']);
    expect(linha({ avisos: urgentes }).icone).toBe('aviso');
  });

  it('diz quando a IA continua respondendo depois de passar a dúvida', () => {
    const passagem = { para: 'Rafael', em: daqui(-153) };
    const detalhe = (e: Partial<EntradaDaSituacao>) =>
      avisosDaConversa({ ...EM_DIA, iaSegue: true, ...e })[0]?.detalhe;
    expect(detalhe({ passagem })).toContain('A IA segue respondendo o resto.');
    expect(detalhe({ passagem, esperandoDesde: daqui(-90) })).toContain(
      'A IA segue respondendo o resto.',
    );
    // Sem passagem, ela só está atendendo: não há "resto".
    expect(detalhe({ esperandoDesde: daqui(-90) })).toBeNull();
  });

  it('espera só vira aviso depois de uma hora, como o "Já resolvi"', () => {
    const com = (min: number) => avisosDaConversa({ ...EM_DIA, esperandoDesde: daqui(-min) });
    expect(com(59)).toEqual([]);
    expect(com(60).map((a) => a.id)).toEqual(['resposta']);
  });

  it('janela fechada não é aviso: a linha já diz, e o que fazer é o modelo', () => {
    const fechada = {
      situacao: 'fechada',
      expirouHaMin: 300,
    } as unknown as EntradaDaSituacao['janela'];
    expect(avisosDaConversa({ ...EM_DIA, janela: fechada })).toEqual([]);
    expect(janelaNaLinha(fechada, AGORA)).toMatchObject({ curto: 'fechada', tom: 'fechada' });
  });
});

describe('a frase da linha', () => {
  const avisos = avisosDaConversa({ ...EM_DIA, esperandoDesde: daqui(-90) });

  it('segue a ordem do que manda no que fazer', () => {
    const tudo = { proximoPasso: 'Confirmar o valor', avisos, iaAtende: true, semLeitura: true };
    expect(linha({ ...tudo, concluida: 'Concluída hoje.', naoContatar: true }).icone).toBe(
      'concluida',
    );
    expect(linha({ ...tudo, naoContatar: true, guardadas: 1 }).icone).toBe('parou');
    expect(linha({ ...tudo, guardadas: 1 }).texto).toContain('quando Marcos escrever');
    expect(linha(tudo)).toEqual({
      icone: 'passo',
      rotulo: 'Próximo passo',
      texto: 'Confirmar o valor',
    });
    expect(linha({ avisos, iaAtende: true }).icone).toBe('aviso');
    expect(linha({ iaAtende: true }).texto).toBe('IA atendendo. Nada para a equipe fazer agora.');
    expect(linha().texto).toBe('Em dia. Nada pendente.');
  });

  it('sem conseguir ler, não diz que está em dia', () => {
    expect(linha({ semLeitura: true, iaAtende: true }).texto).toBe(
      'Não deu para ler os avisos agora.',
    );
  });

  it('próximo passo em branco não vira linha vazia', () => {
    expect(linha({ proximoPasso: '   ' }).icone).toBe('em_dia');
  });
});

describe('a janela, a hora e quem atende', () => {
  it('diz quando fecha', () => {
    expect(janelaNaLinha(aberta(40), AGORA)).toEqual({
      curto: '40 min',
      longo: 'Aberta até hoje, 15:40',
      tom: 'apertada',
    });
    expect(janelaNaLinha(aberta(23 * 60), AGORA)).toEqual({
      curto: '23 h',
      longo: 'Aberta até amanhã, 14:00',
      tom: 'calmo',
    });
  });

  it('o dia só aparece quando não é hoje', () => {
    expect(quando(daqui(-153), AGORA)).toBe('às 12:27');
    expect(quando(daqui(-24 * 60), AGORA)).toBe('ontem às 15:00');
  });

  it('IA, você, o nome ou outra pessoa', () => {
    expect(quemAtende({ iaAtende: true, responsavel: 'Rafael Abreu', souEu: true }).frase).toBe(
      'IA atende',
    );
    expect(quemAtende({ iaAtende: false, responsavel: 'Rafael Abreu', souEu: true }).frase).toBe(
      'Você atende',
    );
    expect(quemAtende({ iaAtende: false, responsavel: 'Rafael Abreu', souEu: false }).frase).toBe(
      'Rafael atende',
    );
    expect(quemAtende({ iaAtende: false, responsavel: null, souEu: false }).frase).toBe(
      'Outra pessoa atende',
    );
  });
});

describe('o resumo da IA em frases', () => {
  const RESUMO: ResumoDaPassagem = {
    negocio: 'compra',
    tipo: 'terreno',
    regiao: 'Pipa',
    imoveis: [],
    interesse: ['terreno em Pipa'],
    orcamento: null,
    pagamento: null,
    objecao: null,
    objecaoNome: null,
    objecaoComoDisse: null,
    temperatura: 'morno',
    temperaturaPorque: 'perguntou o preço e o tamanho',
    porquePassou: 'Pediu para falar com uma pessoa.',
    proximoPasso: 'Confirmar o valor',
    dadosInsuficientes: false,
    motivoSemResumo: null,
    escritoEm: null,
  };

  it('o que ele disse vira frase, cada uma com o seu nome', () => {
    const r = oQueAIaEntendeu(
      {
        ...RESUMO,
        negocio: 'locacao',
        tipo: 'casa de 3 quartos',
        regiao: 'Capim Macio',
        interesse: [],
        orcamento: 'até R$ 2.800',
        objecao: 'preco',
        objecaoNome: 'Preço',
        objecaoComoDisse: 'achou o aluguel puxado',
      },
      null,
      null,
    );
    expect(r.ditos.map((d) => [d.rotulo, d.texto])).toEqual([
      ['Procura', 'Alugar casa de 3 quartos em Capim Macio'],
      ['Orçamento', 'Até R$ 2.800'],
      ['Objeção: preço', 'Achou o aluguel puxado'],
    ]);
    expect(r.falta).toBe('Ainda não disse: qual imóvel.');
  });

  it('diz a temperatura da IA, e a do funil só quando diferem', () => {
    const porque = (funil: 'frio' | 'morno') =>
      oQueAIaEntendeu(RESUMO, null, funil).temperatura?.porque;
    expect(porque('frio')).toBe('Perguntou o preço e o tamanho. No funil está frio.');
    expect(porque('morno')).toBe('Perguntou o preço e o tamanho.');
  });

  it('sem temperatura e sem nada dito, diz o que falta em vez de linhas vazias', () => {
    const r = oQueAIaEntendeu(
      {
        ...RESUMO,
        negocio: null,
        tipo: null,
        regiao: null,
        interesse: [],
        temperatura: null,
        porquePassou: null,
      },
      'pediu uma pessoa',
      'frio',
    );
    expect(r.ditos).toEqual([]);
    expect(r.temperatura).toBeNull();
    expect(r.porquePassou).toBe('Pediu uma pessoa.');
    expect(r.falta).toContain('Não deu para saber a temperatura.');
  });

  it('o que ele não disse vira uma frase só', () => {
    expect(oQueAIaEntendeu(RESUMO, null, null).falta).toBe('Ainda não disse: orçamento e objeção.');
  });
});

describe('a marca no meio da conversa', () => {
  const base = { criadaEm: daqui(-153), para: 'Rafael', simulada: false, avisoSaiu: true };
  it('diz para quem, a hora e se o cliente não foi avisado', () => {
    expect(marcaDaPassagem(base)).toBe('A IA passou para Rafael às 12:27.');
    expect(marcaDaPassagem({ ...base, avisoSaiu: false })).toContain('O cliente não foi avisado.');
    expect(marcaDaPassagem({ ...base, simulada: true })).toContain('Simulação');
  });
});
