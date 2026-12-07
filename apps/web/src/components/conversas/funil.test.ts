import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { valoresIniciais } from '@/components/funis/acoes/formulario-mover';
import type { CartaoQuadro } from '@/components/funis/tipos';

import {
  CODIGOS_COM_TEXTO,
  avisoDaRecusa,
  avisoDoDesfazer,
  clienteDaLinha,
  etapaMudadaDaLinha,
  fraseDoCliente,
  fraseDosMotivos,
  motivoDaMudanca,
  motivoDoCodigo,
  motivosDoTipo,
  mudancasDasLinhas,
  pontosPorExtenso,
  porQueMudou,
  quandoMudou,
  sugestaoDaLinha,
  textoDosPontos,
  type ClienteNoFunil,
  type MudancaNoFunil,
} from './funil-regra';

const cliente = (mudanca: Partial<ClienteNoFunil> = {}): ClienteNoFunil => ({
  temperatura: 'morno',
  pontos: 3,
  motivos: ['orcamento', 'bairro'],
  desde: '2026-11-30T12:00:00Z',
  ...mudanca,
});

const mudanca = (m: Partial<MudancaNoFunil>): MudancaNoFunil => ({
  id: 1,
  de: 'frio',
  para: 'morno',
  motivos: [],
  em: '2026-11-30T12:00:00Z',
  ...m,
});

describe('a frase do Funil', () => {
  it('o exemplo combinado com o dono: "Morno: 3 pontos. Informou o orçamento e o bairro"', () => {
    const c = cliente();
    expect(textoDosPontos(c)).toBe('3 pontos');
    expect(fraseDoCliente(c)).toBe('Informou o orçamento e o bairro');
  });

  it('o que ele informou fica junto, e os outros motivos vêm na ordem da tela', () => {
    expect(fraseDosMotivos(['preco', 'bairro', 'prazo', 'quer_comprar_alugar_ou_negociar', 'orcamento'])).toBe(
      'Quer comprar, alugar ou negociar, informou o orçamento, o prazo e o bairro e perguntou o preço',
    );
    expect(fraseDosMotivos([])).toBe('');
  });

  it('mostra até três que esquentam e um que esfria', () => {
    expect(
      fraseDoCliente(
        cliente({ motivos: ['mandou_5_mensagens', 'preco', 'pressa', 'pagamento', 'quem_decide', 'vou_pensar', 'achou_caro'] }),
      ),
    ).toBe('Falou de financiamento, entrada ou crédito, tem pressa, chamou quem decide e achou caro');
  });

  it('sem motivo nenhum, diz que ainda não há sinais', () => {
    expect(fraseDoCliente(cliente({ temperatura: 'frio', pontos: 0, motivos: [] }))).toBe(
      'Ainda não há sinais de interesse',
    );
  });

  it('quente na hora mostra o motivo, e não os pontos', () => {
    const c = cliente({ temperatura: 'quente', pontos: 1, motivos: ['preco', 'pediu_visita'] });
    expect(textoDosPontos(c)).toBe('');
    expect(fraseDoCliente(c)).toBe('Pediu visita');
  });

  it('o tempo parado, o assunto e a marca da equipe explicam a temperatura, e não os pontos', () => {
    for (const [codigo, frase] of [
      ['mais_de_14_dias_sem_escrever', 'Mais de 14 dias sem escrever'],
      ['fora_do_assunto', 'A conversa saiu do assunto'],
      ['marcado_pela_equipe', 'Temperatura marcada pela equipe'],
      ['sem_interesse', 'Sem interesse por enquanto'],
    ] as const) {
      const c = cliente({ pontos: 6, motivos: ['orcamento', codigo, 'pediu_visita'] });
      expect(fraseDoCliente(c)).toBe(frase);
      expect(textoDosPontos(c)).toBe('');
    }
    const fora = cliente({ temperatura: 'fora', pontos: 0, motivos: ['proprietario'] });
    expect(textoDosPontos(fora)).toBe('');
    expect(fraseDoCliente(fora)).toBe('Quer vender ou alugar o próprio imóvel');
  });

  it('os pontos em português', () => {
    expect([0, 1, 1.5, 2, 3.5, -1, -2.5].map(pontosPorExtenso)).toEqual([
      '0 pontos', '1 ponto', '1,5 ponto', '2 pontos', '3,5 pontos', '−1 ponto', '−2,5 pontos',
    ]);
  });

  it('código novo no banco aparece legível, por último', () => {
    expect(motivoDoCodigo('mandou_foto_da_casa').texto).toBe('mandou foto da casa');
    expect(motivosDoTipo(['mandou_foto_da_casa', 'preco'], 'esquenta')).toEqual(['preco', 'mandou_foto_da_casa']);
  });
});

describe('os códigos do banco', () => {
  const sql = readFileSync(
    join(process.cwd(), '../../supabase/migrations/20261130180000_o_funil_guarda_os_sinais.sql'),
    'utf8',
  );
  const daRegra = sql.slice(sql.indexOf('function app.funil_pesos()'), sql.indexOf('-- 5. O que já está no banco'));

  it('todo motivo que a regra devolve tem texto em português na tela', () => {
    const codigos = new Set([
      // As famílias dos pesos: ('informou_orcamento', 'orcamento', 2)
      ...[...daRegra.matchAll(/\('[a-z_]+',\s+'([a-z_]+)',\s+-?\d/g)].map((m) => m[1]!),
      // Os fatos do CRM: select 'pediu_visita', v.criado_em
      ...[...daRegra.matchAll(/select '([a-z_]+)', [a-z]\.[a-z_]+/g)].map((m) => m[1]!),
      // Os motivos postos direto: 'fora_do_assunto'::text || v_m
      ...[...daRegra.matchAll(/'([a-z0-9_]+)'::text \|\| v_m|v_m \|\| '([a-z0-9_]+)'::text/g)].map((m) => (m[1] ?? m[2])!),
      ...[...daRegra.matchAll(/s\.tipo in \(([^)]*visita[^)]*)\)/g)].flatMap((m) => m[1]!.match(/[a-z_]+/g) ?? []),
      'pronto_para_fechar',
      'proprietario',
    ]);
    expect([...codigos].sort()).toEqual([...CODIGOS_COM_TEXTO].sort());
  });
});

describe('o aviso no celular', () => {
  it('usa os motivos que esquentam com as palavras e na ordem da tela', () => {
    const sql = readFileSync(
      join(process.cwd(), '../../supabase/migrations/20261130200000_o_funil_avisa_no_celular.sql'),
      'utf8',
    );
    const lista = sql.slice(
      sql.indexOf('function app.funil_aviso_motivos()'),
      sql.indexOf('function app.funil_aviso_texto('),
    );
    // ('pediu_visita', 6, true, 'pediu visita')
    const doAviso = [...lista.matchAll(/\('([a-z0-9_]+)',\s+(\d+),\s+(true|false),\s+'([^']+)'\)/g)].map((m) => ({
      codigo: m[1],
      ordem: Number(m[2]),
      tipo: m[3] === 'true' ? 'na_hora' : 'esquenta',
      texto: m[4],
    }));
    const daTela = [...CODIGOS_COM_TEXTO]
      .map((codigo) => ({ codigo, ...motivoDoCodigo(codigo) }))
      .filter((m) => m.tipo === 'na_hora' || m.tipo === 'esquenta')
      .map((m, i) => ({ codigo: m.codigo, ordem: i + 1, tipo: m.tipo, texto: m.texto }));
    expect(doAviso).toEqual(daTela);
  });
});

describe('por que a temperatura mudou', () => {
  it('só o que é novo e aponta para o mesmo lado', () => {
    const antes = mudanca({ de: null, para: 'frio', motivos: ['preco'] });
    expect(
      porQueMudou(mudanca({ motivos: ['preco', 'orcamento', 'bairro', 'achou_caro'] }), antes),
    ).toBe('Informou o orçamento e o bairro');
    expect(
      porQueMudou(
        mudanca({ de: 'quente', para: 'morno', motivos: ['orcamento', 'bairro', 'prazo', 'achou_caro'] }),
        mudanca({ para: 'quente', motivos: ['orcamento', 'bairro'] }),
      ),
    ).toBe('Achou caro');
  });

  it('o que deixa quente na hora aparece sozinho', () => {
    expect(
      porQueMudou(
        mudanca({ de: 'morno', para: 'quente', motivos: ['pediu_visita', 'orcamento', 'bairro'] }),
        mudanca({ motivos: ['orcamento'] }),
      ),
    ).toBe('Pediu visita');
  });

  it('esfriou por tempo, voltou a escrever', () => {
    const quente = mudanca({ para: 'quente', motivos: ['pediu_visita'] });
    const parado = mudanca({ de: 'quente', para: 'morno', motivos: ['mais_de_14_dias_sem_escrever', 'pediu_visita'] });
    expect(porQueMudou(parado, quente)).toBe('Mais de 14 dias sem escrever');
    expect(porQueMudou(mudanca({ de: 'morno', para: 'quente', motivos: ['pediu_visita'] }), parado)).toBe('Voltou a escrever');
  });

  it('não inventa: a primeira e a que nada explica ficam sem motivo', () => {
    expect(porQueMudou(mudanca({ de: null, para: 'morno', motivos: ['preco'] }), null)).toBe('');
    expect(
      porQueMudou(mudanca({ de: 'morno', para: 'frio', motivos: ['preco'] }), mudanca({ motivos: ['preco', 'orcamento'] })),
    ).toBe('');
  });

  it('a marca da equipe e a saída do Funil', () => {
    expect(
      porQueMudou(mudanca({ de: 'frio', para: 'quente', motivos: ['marcado_pela_equipe', 'preco'] }), mudanca({ para: 'frio' })),
    ).toBe('Temperatura marcada pela equipe');
    expect(porQueMudou(mudanca({ de: 'morno', para: 'fora', motivos: ['proprietario'] }), null)).toBe(
      'Quer vender ou alugar o próprio imóvel',
    );
  });
});

describe('o que vem do banco', () => {
  const linha = { temperatura: 'morno', pontos: 3.5, motivos: ['preco'], desde: '2026-11-30T12:00:00Z' };

  it('lê a linha, com os pontos em número ou em texto', () => {
    expect(clienteDaLinha(linha)).toEqual(linha);
    expect(clienteDaLinha({ ...linha, pontos: '3.5' })).toEqual(linha);
  });

  it('sem linha, incompleta ou de quem não é cliente, não mostra nada', () => {
    expect(clienteDaLinha(null)).toBeNull();
    expect(clienteDaLinha({ ...linha, temperatura: 'fervendo' })).toBeNull();
    expect(clienteDaLinha({ ...linha, desde: null })).toBeNull();
    expect(clienteDaLinha({ ...linha, temperatura: 'fora', motivos: ['nao_e_cliente'] })).toBeNull();
  });

  it('descarta mudança torta e mantém a ordem', () => {
    const boa = { id: 2, de: null, para: 'frio', motivos: null, em: '2026-11-30T12:00:00Z' };
    expect(mudancasDasLinhas([{ ...boa, id: 3, de: 'frio', para: 'morno' }, boa, { id: 1 }, null])).toEqual([
      { ...boa, id: 3, de: 'frio', para: 'morno', motivos: [] },
      { ...boa, motivos: [] },
    ]);
    expect(mudancasDasLinhas(undefined)).toEqual([]);
  });
});

describe('a etapa sugerida', () => {
  const migracao = readFileSync(
    join(process.cwd(), '../../supabase/migrations/20261130233000_o_funil_sugere_a_etapa.sql'),
    'utf8',
  );
  const linha = {
    id: 7,
    deal_id: 'd1',
    de_etapa: 13,
    para_etapa: 14,
    texto: 'A visita está na agenda para 02/12, às 10h.',
    de: { name: 'Respondeu' },
    para: { name: 'Visita marcada' },
    negocio: { stage_id: 13 },
  };
  const sugestao = {
    id: 7,
    negocioId: 'd1',
    deId: 13,
    de: 'Respondeu',
    paraId: 14,
    para: 'Visita marcada',
    texto: 'A visita está na agenda para 02/12, às 10h.',
  };

  it('lê a linha, com os nomes das etapas', () => {
    expect(sugestaoDaLinha(linha)).toEqual(sugestao);
  });

  it('some assim que a etapa muda, sem esperar o banco encerrar', () => {
    expect(sugestaoDaLinha({ ...linha, negocio: { stage_id: 14 } })).toBeNull();
    expect(sugestaoDaLinha({ ...linha, negocio: null })).toBeNull();
  });

  it('sem linha ou incompleta, não mostra nada', () => {
    expect(sugestaoDaLinha(null)).toBeNull();
    expect(sugestaoDaLinha({ ...linha, para: null })).toBeNull();
    expect(sugestaoDaLinha({ ...linha, texto: null })).toBeNull();
    expect(sugestaoDaLinha({ ...linha, id: 'x' })).toBeNull();
  });

  it('a folha abre com a etapa e o mesmo motivo que o banco escreve no histórico', () => {
    const motivo = motivoDaMudanca(sugestao);
    expect(motivo).toBe('Sugestão do Funil: A visita está na agenda para 02/12, às 10h.');
    expect(migracao).toContain("'Sugestão do Funil: ' || app.funil_sugestao_texto(");
    const cartao = { next_action: 'Retomar a conversa' } as CartaoQuadro;
    expect(valoresIniciais(cartao, 14, '2026-12-01T09:00', motivo)).toMatchObject({ etapaDestinoId: '14', motivo });
    expect(valoresIniciais(cartao, null, '2026-12-01T09:00').motivo).toBe('');
  });

  it('cada recusa do banco tem o seu aviso, e só a que pede um dado abre a folha', () => {
    const doBanco = new Set(
      [...migracao.matchAll(/'ok', false, 'motivo', '([a-z_]+)'/g)].flatMap((m) => (m[1] ? [m[1]] : [])),
    );
    expect([...doBanco].sort()).toEqual([
      'etapa_mudou',
      'ja_decidida',
      'nao_existe',
      'nao_vale_mais',
      'precisa_da_folha',
      'sem_permissao',
    ]);
    expect([...doBanco].filter((motivo) => avisoDaRecusa(motivo) === null)).toEqual(['precisa_da_folha']);
    expect(avisoDaRecusa('outra_coisa')).toBe('Não deu para salvar. Tente de novo.');
  });

  it('todo motivo da tabela tem frase no banco', () => {
    const lista = /check \(motivo in \(([^)]*)\)\)/.exec(migracao)?.[1] ?? '';
    const motivos = [...lista.matchAll(/'([a-z_]+)'/g)].flatMap((m) => (m[1] ? [m[1]] : []));
    expect(motivos).toHaveLength(9);
    for (const motivo of motivos) expect(migracao).toMatch(new RegExp(`when '${motivo}'\\s+then '`));
  });
});

describe('a etapa que o Funil mudou (07/12/2026)', () => {
  const migracao = readFileSync(
    join(process.cwd(), '../../supabase/migrations/20261207210000_o_funil_muda_a_etapa.sql'),
    'utf8',
  );
  const linha = {
    id: 9,
    para_etapa: 14,
    texto: 'A visita está na agenda para 09/12, às 15h.',
    decidida_em: '2026-12-07T17:40:00Z',
    de: { name: 'Respondeu' },
    para: { name: 'Visita marcada' },
    negocio: { stage_id: 14 },
  };

  it('lê a linha, com os nomes das etapas e a hora da mudança', () => {
    expect(etapaMudadaDaLinha(linha)).toEqual({
      id: 9,
      de: 'Respondeu',
      para: 'Visita marcada',
      texto: 'A visita está na agenda para 09/12, às 15h.',
      em: '2026-12-07T17:40:00Z',
    });
  });

  it('some quando o negócio já saiu da etapa que o Funil pôs: não há o que desfazer', () => {
    expect(etapaMudadaDaLinha({ ...linha, negocio: { stage_id: 13 } })).toBeNull();
    expect(etapaMudadaDaLinha({ ...linha, negocio: null })).toBeNull();
  });

  it('sem linha ou incompleta, não mostra nada', () => {
    expect(etapaMudadaDaLinha(null)).toBeNull();
    expect(etapaMudadaDaLinha({ ...linha, de: null })).toBeNull();
    expect(etapaMudadaDaLinha({ ...linha, decidida_em: 'ontem' })).toBeNull();
    expect(etapaMudadaDaLinha({ ...linha, id: 0 })).toBeNull();
  });

  it('diz quando mudou, no fuso de Natal', () => {
    const agora = new Date('2026-12-07T20:00:00Z');
    expect(quandoMudou('2026-12-07T17:40:00Z', agora)).toBe('hoje às 14:40');
    expect(quandoMudou('2026-12-06T12:05:00Z', agora)).toBe('ontem às 09:05');
    expect(quandoMudou('2026-12-04T19:00:00Z', agora)).toBe('sexta-feira, 04/12 às 16:00');
  });

  it('cada recusa do desfazer tem o seu aviso', () => {
    const corpo = migracao.slice(migracao.indexOf('function public.funil_mudanca_desfazer'));
    const doBanco = new Set(
      [...corpo.slice(0, corpo.indexOf('$$;')).matchAll(/'ok', false, 'motivo', '([a-z_]+)'/g)].flatMap(
        (m) => (m[1] ? [m[1]] : []),
      ),
    );
    expect([...doBanco].sort()).toEqual([
      'etapa_mudou',
      'ja_desfeita',
      'nao_existe',
      'nao_foi_o_funil',
      'sem_permissao',
    ]);
    expect(avisoDoDesfazer('sem_permissao')).toBe('Só a equipe da Imova pode desfazer.');
    expect(avisoDoDesfazer('ja_desfeita')).toBe('Alguém da equipe já desfez esta mudança.');
    expect(avisoDoDesfazer('etapa_mudou')).toBe('A etapa deste cliente já mudou de novo.');
    expect(avisoDoDesfazer('outra_coisa')).toBe('Não deu para desfazer. Tente de novo.');
  });

  it('o "Mudar etapa" da equipe continua escrevendo "Sugestão do Funil", e o Funil, "Mudado pelo Funil"', () => {
    expect(migracao).toContain(
      "case when p_quem is null then 'Mudado pelo Funil: ' else 'Sugestão do Funil: ' end",
    );
  });
});
