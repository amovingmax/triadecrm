import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc }) }));

import {
  abaDaUrl,
  acharODono,
  asDoDono,
  asMelhores,
  caminhoInterno,
  comparado,
  fraseDaImobiliaria,
  fraseDaRecusa,
  fraseDoMesmoTamanho,
  fraseDosIguais,
  larguraDaBarra,
  lerLista,
  lerOportunidade,
  mensagemParaODono,
  ondeEstaODono,
  ondeFica,
  pedeMenos,
  quantoMenos,
  quemFoiAtras,
  reais,
  separarDoDono,
  tituloDoCartao,
  urlSegura,
} from './oportunidades-dados';

/**
 * As oportunidades de captação (01/12/2026): a tela lê o que o banco manda, mostra a conta
 * (quanto menos que os parecidos), só abre link de verdade e diz quem já foi atrás.
 */
const BRUTA = {
  id: 'o1',
  situacao: 'aberta',
  titulo: 'Terreno à venda, 360 m² por R$ 110.000,00 - Parque das Nações',
  fonte: 'Chaves na Mão, servidor MCP oficial',
  url: 'https://www.exemplo.com.br/imovel/1',
  sub: 'terreno',
  regiao: 'Parque das Nações, Parnamirim',
  bairro: 'Parque das Nações',
  cidade: 'Parnamirim',
  area: 360,
  preco: 110000,
  m2: 306,
  mediana: 692,
  parecidos: 27,
  razao: 0.44,
  perto: { n: 13, mediana: 660, razao: 0.46, iguais: 0 },
  melhor: true,
  porque: 'Pede menos da metade dos parecidos.',
  conferir: 'Conferir a escritura.',
  conferido: true,
  no_ar_desde: '2026-11-23T09:00:00-03:00',
  achada_em: '2026-12-02T10:00:00-03:00',
  decidido_por: null,
  decidido_em: null,
};

describe('a leitura', () => {
  it('lê a oportunidade com a conta e o que a IA disse', () => {
    const o = lerOportunidade(BRUTA)!;
    expect(o).toMatchObject({
      id: 'o1',
      situacao: 'aberta',
      parecidos: 27,
      conferido: true,
      loteEmCondominio: false,
    });
    expect(tituloDoCartao(o)).toBe('Terreno de 360 m²');
    expect(ondeFica(o)).toBe('Parque das Nações, Parnamirim');
    expect(quantoMenos(o)).toBe(56);
    expect(larguraDaBarra(o)).toBe(44);
    expect(reais(o.preco)).toBe('R$ 110.000');
  });

  it('o lote em condomínio é dito assim; sem bairro e cidade, vale a região', () => {
    const o = lerOportunidade({
      ...BRUTA,
      sub: 'terreno_condominio',
      area: 421.5,
      bairro: null,
      cidade: null,
    })!;
    expect(tituloDoCartao(o)).toBe('Lote em condomínio de 421,5 m²');
    expect(ondeFica(o)).toBe('Parque das Nações, Parnamirim');
  });

  it('sem a conta ou com situação desconhecida, não há cartão', () => {
    expect(lerOportunidade({ ...BRUTA, mediana: null })).toBeNull();
    expect(lerOportunidade({ ...BRUTA, situacao: 'nao_serve' })).toBeNull();
    expect(lerLista({ abertas: [BRUTA, { id: 'x' }], em_andamento: 'nada' })).toMatchObject({
      abertas: [{ id: 'o1' }],
      emAndamento: [],
    });
  });

  it('só link http(s) vira "Ver o anúncio"', () => {
    expect(urlSegura('https://www.exemplo.com.br/a')).toBe('https://www.exemplo.com.br/a');
    expect(urlSegura('javascript:alert(1)')).toBeNull();
    expect(urlSegura('/caminho')).toBeNull();
    expect(lerOportunidade({ ...BRUTA, url: 'javascript:alert(1)' })!.url).toBeNull();
  });
});

describe('quem decidiu', () => {
  it('diz quem foi atrás e quando, pelo primeiro nome', () => {
    const o = lerOportunidade({
      ...BRUTA,
      situacao: 'vamos_atras',
      decidido_por: 'Gil Gestor',
      decidido_em: '2026-12-02T13:30:00Z',
    })!;
    expect(quemFoiAtras(o)).toBe('Gil foi atrás em 02/12');
    expect(quemFoiAtras(lerOportunidade(BRUTA)!)).toBeNull();
  });

  it('as recusas do banco viram frases', () => {
    expect(fraseDaRecusa('ja_decidida', 'Gil Gestor')).toBe(
      'Gil Gestor já decidiu essa oportunidade.',
    );
    expect(fraseDaRecusa('motivo_invalido')).toBe('Escolha o motivo.');
    expect(fraseDaRecusa('qualquer')).toBe('Não deu certo. Tente de novo.');
  });
});

describe('as melhores', () => {
  it('lê a conta do mesmo tamanho e a marca do banco', () => {
    const o = lerOportunidade(BRUTA)!;
    expect(o.melhor).toBe(true);
    expect(o.perto).toEqual({ n: 13, mediana: 660, razao: 0.46, iguais: 0 });
    expect(fraseDoMesmoTamanho(o)).toBe(
      'Os 13 de tamanho quase igual pedem R$ 660/m²: este pede 54% menos.',
    );
    expect(fraseDosIguais(o)).toBe('Nenhum outro desse tamanho pede tão pouco.');
  });

  it('sem ninguém do mesmo tamanho, não há conta; sem a marca, não é das melhores', () => {
    const sem = lerOportunidade({
      ...BRUTA,
      perto: { n: 0, mediana: null, razao: null, iguais: 0 },
    })!;
    expect(sem.perto).toBeNull();
    expect(fraseDoMesmoTamanho(sem)).toBeNull();
    expect(lerOportunidade({ ...BRUTA, melhor: 'sim' })!.melhor).toBe(false);
    const um = lerOportunidade({
      ...BRUTA,
      perto: { n: 1, mediana: 700, razao: 0.44, iguais: 1 },
    })!;
    expect(fraseDoMesmoTamanho(um)).toBe(
      'O único de tamanho quase igual pede R$ 700/m²: este pede 56% menos.',
    );
    expect(fraseDosIguais(um)).toBe('Só um outro desse tamanho pede tão pouco.');
  });

  it('a aba das melhores: só as marcadas, as mais abaixo dos do mesmo tamanho primeiro', () => {
    const lista = [
      lerOportunidade({ ...BRUTA, id: 'a', perto: { ...BRUTA.perto, razao: 0.6 } })!,
      lerOportunidade({ ...BRUTA, id: 'b', melhor: false })!,
      lerOportunidade({ ...BRUTA, id: 'c', perto: { ...BRUTA.perto, razao: 0.4 } })!,
    ];
    expect(asMelhores(lista).map((o) => o.id)).toEqual(['c', 'a']);
  });

  it('?aba=melhores abre a aba das melhores; o resto, todas', () => {
    expect(abaDaUrl('melhores')).toBe('melhores');
    expect(abaDaUrl(['melhores'])).toBe('melhores');
    expect(abaDaUrl(undefined)).toBe('todas');
    expect(abaDaUrl('qualquer')).toBe('todas');
  });
});

describe('Direto com o dono (23/12/2026)', () => {
  const DO_DONO = {
    ...BRUTA,
    do_dono: true,
    melhor: false,
    na_imobiliaria: { mesmo: 0, parecidos: 2, url: 'https://www.exemplo.com.br/imovel/2' },
  };

  it('entra mesmo sem parecidos para comparar, sem inventar conta', () => {
    const o = lerOportunidade({ ...DO_DONO, mediana: null, razao: null, parecidos: 0 })!;
    expect(o.doDono).toBe(true);
    expect(o.mediana).toBeNull();
    expect(comparado(o)).toBeNull();
    expect(quantoMenos(o)).toBe(0);
  });

  it('diz se está barato, na média ou caro', () => {
    const com = (razao: number) => comparado(lerOportunidade({ ...DO_DONO, razao })!);
    expect(com(0.44)).toBe('56% menos');
    expect(com(1.02)).toBe('na média');
    expect(com(1.2)).toBe('20% a mais');
  });

  it('só destaca quem pede menos que a região', () => {
    const com = (razao: number | null) => pedeMenos(lerOportunidade({ ...DO_DONO, razao })!);
    expect(com(0.44)).toBe(true);
    expect(com(0.98)).toBe(false);
    expect(com(1.47)).toBe(false);
  });

  it('avisa quando imobiliária tem algo parecido, só com link de verdade', () => {
    const o = lerOportunidade(DO_DONO)!;
    expect(o.naImobiliaria).toEqual({
      parecidos: 2,
      url: 'https://www.exemplo.com.br/imovel/2',
    });
    expect(fraseDaImobiliaria(o.naImobiliaria!)).toContain('2 anúncios de imobiliária');
    expect(fraseDaImobiliaria({ parecidos: 1, url: null })).toMatch(/^Um anúncio/);
    expect(
      lerOportunidade({ ...DO_DONO, na_imobiliaria: { mesmo: 0, parecidos: 0, url: null } })!
        .naImobiliaria,
    ).toBeNull();
    expect(
      lerOportunidade({
        ...DO_DONO,
        na_imobiliaria: { parecidos: 1, url: 'javascript:alert(1)' },
      })!.naImobiliaria!.url,
    ).toBeNull();
    // Fora do dono, o campo não vale.
    expect(lerOportunidade({ ...DO_DONO, do_dono: false })!.naImobiliaria).toBeNull();
  });

  it('a mensagem se apresenta, diz de onde veio e pergunta se já há corretor', () => {
    expect(mensagemParaODono(lerOportunidade(DO_DONO)!)).toBe(
      'Olá! Vi o seu anúncio do terreno de 360 m² em Parque das Nações, Parnamirim. ' +
        'Aqui é da Imova, imobiliária de Natal. Ele ainda está à venda? ' +
        'E algum corretor ou imobiliária já está vendendo para você?',
    );
  });

  it('a aba só tem os do dono, os mais baratos primeiro e os sem conta no fim', () => {
    const lista = [
      lerOportunidade({ ...DO_DONO, id: 'sem', mediana: null, razao: null, parecidos: 0 })!,
      lerOportunidade({ ...DO_DONO, id: 'sem2', mediana: null, razao: null, parecidos: 0 })!,
      lerOportunidade({ ...DO_DONO, id: 'caro', razao: 1.3 })!,
      lerOportunidade(BRUTA)!,
      lerOportunidade({ ...DO_DONO, id: 'barato', razao: 0.6 })!,
    ];
    expect(asDoDono(lista).map((o) => o.id)).toEqual(['barato', 'caro', 'sem', 'sem2']);
    expect(abaDaUrl('dono')).toBe('dono');
  });
});

describe('Parece ser do dono (23/12/2026)', () => {
  const parece = { ...BRUTA, do_dono: true, dono_provavel: true, razao: null, mediana: null };

  it('lê a suspeita, que só existe na via do dono', () => {
    expect(lerOportunidade(parece)).toMatchObject({ doDono: true, donoProvavel: true });
    expect(lerOportunidade({ ...BRUTA, do_dono: true })).toMatchObject({ donoProvavel: false });
    expect(lerOportunidade({ ...BRUTA, dono_provavel: true })).toMatchObject({
      doDono: false,
      donoProvavel: false,
    });
  });

  it('fica num grupo à parte dos confirmados, e fora da via do dono em nenhum dos dois', () => {
    const lista = lerLista({
      abertas: [
        { ...parece, id: 'p1' },
        { ...BRUTA, id: 'c1', do_dono: true },
        { ...BRUTA, id: 'x1' },
        { ...parece, id: 'p2', razao: 0.8, mediana: 500 },
      ],
      em_andamento: [],
    }).abertas;
    const { confirmados, provaveis } = separarDoDono(lista);
    expect(confirmados.map((o) => o.id)).toEqual(['c1']);
    expect(provaveis.map((o) => o.id)).toEqual(['p2', 'p1']);
  });
});

describe('Achei o dono (10/12/2026)', () => {
  it('sem dono, o cartão segue como antes', () => {
    expect(lerOportunidade(BRUTA)?.dono).toBeNull();
  });

  it('lê o dono, a etapa e o link da ficha', () => {
    const o = lerOportunidade({
      ...BRUTA,
      situacao: 'vamos_atras',
      dono: { nome: 'José Dono', etapa: 'Contatado', link: '/parceiros/abc' },
    });
    expect(o?.dono).toEqual({ nome: 'José Dono', etapa: 'Contatado', link: '/parceiros/abc' });
    expect(o?.dono && ondeEstaODono(o.dono)).toBe('Contatado no funil de Captação');
  });

  it('dono sem nome não conta; sem etapa, a frase fica genérica', () => {
    expect(
      lerOportunidade({ ...BRUTA, dono: { nome: '  ', etapa: 'Contatado' } })?.dono,
    ).toBeNull();
    expect(ondeEstaODono({ nome: 'Ana', etapa: null, link: null })).toBe('No funil de Captação');
  });

  it('só caminho de dentro do CRM vira link', () => {
    expect(caminhoInterno('/parceiros/abc')).toBe('/parceiros/abc');
    expect(caminhoInterno('//outro-site.com')).toBeNull();
    expect(caminhoInterno('/\\outro-site.com')).toBeNull();
    expect(caminhoInterno('/\\/outro-site.com')).toBeNull();
    expect(caminhoInterno('/parceiros/a\\b')).toBeNull();
    expect(caminhoInterno('https://outro-site.com')).toBeNull();
    expect(caminhoInterno('javascript:alert(1)')).toBeNull();
    expect(caminhoInterno(null)).toBeNull();
  });

  it('as recusas novas falam a língua da equipe', () => {
    expect(fraseDaRecusa('segue_no_funil')).toMatch(/funil de Captação/);
    expect(fraseDaRecusa('telefone_invalido')).toMatch(/DDD/);
    expect(fraseDaRecusa('telefone_suprimido')).toMatch(/não receber contato/);
    expect(fraseDaRecusa('ja_tem_dono')).toMatch(/já informou o dono/);
    expect(fraseDaRecusa('ficha_de_parceiro')).toMatch(/Proprietário/);
    expect(fraseDaRecusa('dono_ja_captado')).toMatch(/já tem um imóvel captado/);
    expect(fraseDaRecusa('tente_de_novo')).toMatch(/Tente de novo/);
  });
});

describe('achei o dono', () => {
  beforeEach(() => rpc.mockReset());

  it('manda o que foi digitado, sem espaços sobrando, e lê a ficha', async () => {
    rpc.mockResolvedValue({
      data: { ok: true, ficha_nova: true, link: '/parceiros/abc', deal_id: 'd1' },
      error: null,
    });
    const r = await acharODono('o1', '  Maria  ', ' 84 99999-0000 ', '   ');
    expect(rpc).toHaveBeenCalledWith('oportunidade_achei_o_dono', {
      p_id: 'o1',
      p_nome: 'Maria',
      p_whatsapp: '84 99999-0000',
      p_nota: null,
    });
    expect(r).toEqual({ ok: true, link: '/parceiros/abc', fichaNova: true });
  });

  it('link estranho vindo do banco não vira link', async () => {
    rpc.mockResolvedValue({
      data: { ok: true, ficha_nova: false, link: '//fora.com' },
      error: null,
    });
    expect(await acharODono('o1', 'Maria', '84999990000')).toEqual({
      ok: true,
      link: null,
      fichaNova: false,
    });
  });

  it('a recusa do banco volta com o motivo', async () => {
    rpc.mockResolvedValue({ data: { ok: false, motivo: 'telefone_invalido' }, error: null });
    expect(await acharODono('o1', 'Maria', '123')).toEqual({
      ok: false,
      motivo: 'telefone_invalido',
    });
  });

  it('se a chamada falha, diz que falhou', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'sem conexão' } });
    expect(await acharODono('o1', 'Maria', '84999990000')).toEqual({
      ok: false,
      motivo: 'sem conexão',
    });
  });
});
