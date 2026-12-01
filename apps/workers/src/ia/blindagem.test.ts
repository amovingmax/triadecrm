import { describe, expect, it } from 'vitest';

import { conselheiroDoImovelV1, leituraDoClienteV2, varrerMontagem } from '@komune/prompts';

import {
  CONTATO_TIRADO,
  NUMERO_TIRADO,
  blindarBase,
  blindarEntrada,
  blindarTexto,
  problemasDaChamada,
  mapearTextos,
  notasCortadas,
  perfilSemNumeros,
  semNumerosLongos,
} from './blindagem';

/**
 * A blindagem da IA que atende (27/11/2026): o que a conferência de dado pessoal acusaria
 * sai do texto, o resto fica como está, e identificador nunca muda.
 */
describe('blindarTexto: a mesma régua da montagem', () => {
  it('tira o "1.338,99, 2.021" de 19/11 e deixa o resto', () => {
    const r = blindarTexto('Os lotes têm 1.338,99, 2.021 m² e ficam ao lado do parque.');
    expect(r.texto).toContain(NUMERO_TIRADO);
    expect(r.texto).toContain('m² e ficam ao lado do parque.');
    expect(varrerMontagem(r.texto)).toEqual([]);
    expect(r.tipos).toContain('TELEFONE');
  });

  it('não mexe em valor, data e medida com letra no meio', () => {
    const texto = 'O valor é R$ 520.000 (equipe, 23/11). Medidas: 12 m por 68 m.';
    expect(blindarTexto(texto)).toEqual({ texto, tipos: [] });
  });
});

describe('semNumerosLongos: o corte forte', () => {
  it('tira número comprido, e-mail e @', () => {
    const r = semNumerosLongos('Ligue 84 98820-9001, mande para contato@imova.com.br ou @imova.', 10);
    expect(r).toBe(`Ligue ${NUMERO_TIRADO}, mande para ${CONTATO_TIRADO} ou ${CONTATO_TIRADO}.`);
  });

  it('com 4 algarismos, pega o telefone repartido; abaixo disso, nada', () => {
    expect(semNumerosLongos('é 84 99988', 4)).toBe(`é ${NUMERO_TIRADO}`);
    expect(semNumerosLongos('quero 3 quartos', 4)).toBe('quero 3 quartos');
  });
});

describe('mapearTextos e blindarBase', () => {
  it('não muda identificador: uuid, id, codigo e endereço', () => {
    const base = {
      caderno: [{ id: 54, texto: 'tem 1.338,99, 2.021 m²', origem: 'tela' }],
      imoveis: [{ codigo: 'TE0007', anuncio_id: '12345678-1234-4123-8123-123456789012', descricao: 'ok' }],
    };
    const r = blindarBase(base);
    expect(r.base.imoveis[0]).toEqual(base.imoveis[0]);
    expect(r.base.caderno[0]?.id).toBe(54);
    expect(r.base.caderno[0]?.texto).toContain(NUMERO_TIRADO);
    expect(r.cortes).toEqual([{ onde: 'caderno[0].texto', tipos: ['TELEFONE'] }]);
    expect(notasCortadas(base, r.cortes)).toEqual([54]);
  });

  it('a versão e as datas da base ficam como estão (a base de produção de 27/11)', () => {
    const base = {
      versao: { caderno_mudou_em: '2026-11-27 16:36:00.249556-03', caderno_ate: 77 },
      imoveis: [{ codigo: 'TE0004', publicado_em: '2026-11-19T12:00:00Z', quando: '2026-11-27 16:36:00-03' }],
    };
    expect(blindarBase(base)).toEqual({ base, cortes: [] });
  });

  it('sem nada a tirar, a base volta igual', () => {
    const base = { caderno: [{ id: 1, texto: 'A Imova atende de segunda a sexta.' }] };
    expect(blindarBase(base)).toEqual({ base, cortes: [] });
    expect(mapearTextos({ uuid: '12345678-1234-4123-8123-123456789012' }, () => 'x')).toEqual({
      uuid: '12345678-1234-4123-8123-123456789012',
    });
  });
});

describe('blindarEntrada: a leitura interna (30/11/2026)', () => {
  const CONTATO = { leadId: 'imovel', nome: null, empresa: null };
  const entrada = (situacao: string, outra: string | null = null) =>
    ({
      agora: '2026-11-30 06:40',
      imovel: {
        codigo: 'CA0001', titulo: 'Casa', tipo: 'casa', negocio: 'venda', bairro: 'Ponta Negra',
        quartos: 3, area: 450, precoVenda: 1_700_000, precoAluguel: null, condominio: null,
        iptu: null, diasNoAr: 10, descricao: null,
      },
      numeros: {
        visualizacoes: null, contatos: null, interessados: 1, muito: 0, visitas: 0, propostas: 0,
      },
      leads: [
        {
          nivel: 'interessado', situacao, perguntas: outra === null ? [] : [outra],
          objecoes: [], valorMax: 1_700_000, pagamento: null,
        },
      ],
      perguntasTop: [],
      objecoesTop: [],
    }) as Parameters<typeof blindarEntrada<Parameters<typeof conselheiroDoImovelV1.montarMensagem>[0], unknown>>[1];

  it('sem nada a tirar, devolve a mesma entrada', () => {
    const e = entrada('quer visitar no sábado');
    expect(blindarEntrada(conselheiroDoImovelV1, e, CONTATO)).toEqual({ entrada: e, tipos: [] });
  });

  it('tira só o trecho acusado: depois a chamada passa, e os valores e a data ficam', () => {
    const e = entrada('gostou da casa de 1.700.000, 450 m²');
    expect(problemasDaChamada(conselheiroDoImovelV1, e, CONTATO).length).toBeGreaterThan(0);
    const r = blindarEntrada(conselheiroDoImovelV1, e, CONTATO);
    expect(r.tipos).toEqual(['TELEFONE']);
    expect(r.entrada.leads[0]?.situacao).toBe(`gostou da casa de ${NUMERO_TIRADO} m²`);
    expect(r.entrada.agora).toBe('2026-11-30 06:40');
    expect(r.entrada.imovel).toEqual(e.imovel);
    expect(problemasDaChamada(conselheiroDoImovelV1, r.entrada, CONTATO)).toEqual([]);
  });

  it('entrada fora do contrato volta como veio: quem recusa é a execução', () => {
    const torta = { agora: 'ontem' } as unknown as ReturnType<typeof entrada>;
    expect(blindarEntrada(conselheiroDoImovelV1, torta, CONTATO).entrada).toBe(torta);
  });
});

describe('perfilSemNumeros: a leitura do cliente (01/12/2026)', () => {
  const CONTATO = { leadId: 'lead-1', nome: null, empresa: null };
  const exemplo = leituraDoClienteV2.exemplos[0]!.entrada;
  type Perfil = typeof exemplo.perfilAnterior;
  const entrada = (perfilAnterior: Perfil, fichaAnterior: string | null = null) => ({
    ...exemplo,
    fichaAnterior,
    perfilAnterior,
  });
  // O caso do ensaio em produção de 01/12: preço e área colados no imóvel de interesse
  // parecem telefone, e a leitura daquele cliente estava parada.
  const COM_NUMERO: Perfil = [
    { campo: 'bairros', valor: 'Ponta Negra' },
    { campo: 'imovel_de_interesse', valor: 'Casa de R$ 1.700.000, 450 m²' },
    { campo: 'quartos', valor: '3' },
  ];

  it('sem nada acusado, devolve a mesma entrada', () => {
    const e = entrada([
      { campo: 'bairros', valor: 'Ponta Negra' },
      { campo: 'quartos', valor: '3' },
    ]);
    expect(perfilSemNumeros(leituraDoClienteV2, e, CONTATO)).toEqual({
      entrada: e,
      tirados: 0,
      tipos: [],
    });
  });

  it('o perfil parece ter telefone: a leitura vai sem os itens com número, sem marca nenhuma', () => {
    const e = entrada(COM_NUMERO);
    expect(problemasDaChamada(leituraDoClienteV2, e, CONTATO).length).toBeGreaterThan(0);
    const r = perfilSemNumeros(leituraDoClienteV2, e, CONTATO);
    expect(r.tirados).toBe(2);
    expect(r.tipos).toEqual(['TELEFONE']);
    expect(r.entrada.perfilAnterior).toEqual([{ campo: 'bairros', valor: 'Ponta Negra' }]);
    expect(r.entrada.mensagens).toEqual(e.mensagens);
    expect(JSON.stringify(r.entrada)).not.toContain(NUMERO_TIRADO);
    expect(problemasDaChamada(leituraDoClienteV2, r.entrada, CONTATO)).toEqual([]);
  });

  it('se o problema está no resumo, a entrada volta como veio e a execução bloqueia como sempre', () => {
    const e = entrada(COM_NUMERO, 'Gostou da casa de 1.700.000, 450 m².');
    const r = perfilSemNumeros(leituraDoClienteV2, e, CONTATO);
    expect(r.entrada).toBe(e);
    expect(r.tirados).toBe(0);
    expect(r.tipos).toContain('TELEFONE');
  });

  it('entrada fora do contrato volta como veio: quem recusa é a execução', () => {
    const torta = { agora: 'ontem', perfilAnterior: [] } as unknown as ReturnType<typeof entrada>;
    expect(perfilSemNumeros(leituraDoClienteV2, torta, CONTATO).entrada).toBe(torta);
  });
});

describe('a tarefa da nota cortada', () => {
  it('uma por nota por dia, para o admin, dizendo o que corrigir', async () => {
    const { bancoFalso } = await import('./banco-de-teste');
    const { avisarNotasCortadas } = await import('./blindagem');
    const banco = bancoFalso({
      tasks: [],
      profiles: [{ id: 'p1', is_active: true, role: 'admin', created_at: '2026-01-01' }],
    });
    const nada = (): void => {};
    const contexto = {
      cliente: banco.cliente,
      logger: { debug: nada, info: nada, warn: nada, error: nada },
      empresa: 'imova',
    } as unknown as Parameters<typeof avisarNotasCortadas>[0];
    await avisarNotasCortadas(contexto, [9054]);
    await avisarNotasCortadas(contexto, [9054]);
    const tarefas = banco.tabelas.tasks as { title: string; assignee_id: string }[];
    expect(tarefas).toHaveLength(1);
    expect(tarefas[0]?.title).toMatch(/\[9054\].*A IA continua respondendo.*corrija a nota/);
    expect(tarefas[0]?.assignee_id).toBe('p1');
  });
});
