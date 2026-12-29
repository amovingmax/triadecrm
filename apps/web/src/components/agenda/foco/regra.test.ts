import { describe, expect, it } from 'vitest';

import { type Compromisso } from '../tipos';
import { valorDoAnuncio } from './dados';
import {
  abertoAoChegar,
  acharNoDia,
  assuntoDe,
  dataDoDia,
  faixaDaSemana,
  filaDe,
  fraseDaFila,
  horaNaLista,
  jaPassou,
  nomeDoDia,
  ordenarODia,
  pendenciasDe,
  proximoDoDia,
  situacaoDe,
  tituloDaSemana,
  ultimoContato,
} from './regra';

/** Terça, 29/12/2026, 13h40 em Natal. */
const AGORA = Date.parse('2026-12-29T16:40:00.000Z');

function visita(hora: string, parcial: Partial<Compromisso> = {}): Compromisso {
  return {
    taskId: crypto.randomUUID(),
    natureza: 'visita',
    tipo: 'visita',
    titulo: 'Visita',
    quando: new Date(`2026-12-29T${hora}:00-03:00`).toISOString(),
    concluido: false,
    reuniaoId: null,
    fim: null,
    link: null,
    local: null,
    estado: null,
    marcadaPeloRobo: false,
    peloCalendly: false,
    emConflito: false,
    horaCombinada: true,
    respostaDoLembrete: null,
    novo: false,
    avisoEnviadoEm: null,
    reuniaoCriadaEm: null,
    organizationId: 'org-1',
    organizacao: 'Renata Azevedo',
    bairro: null,
    cidade: 'Natal',
    endereco: null,
    categoria: null,
    temperatura: 'quente',
    precisaAtencao: false,
    dealId: 'deal-1',
    pipelineId: 2,
    etapa: 'Visita marcada',
    etapaId: 17,
    diasSemContato: 0,
    naoContatar: false,
    resultado: null,
    reagendada: false,
    responsavelId: 'pessoa-1',
    ...parcial,
  };
}

describe('a frase única do compromisso', () => {
  it('depois da hora só importa o resultado, mesmo sem o imóvel', () => {
    const c = visita('09:00', { faltaImovel: true, emConflito: true });
    expect(jaPassou(c, AGORA)).toBe(true);
    expect(pendenciasDe(c, AGORA)).toEqual(['Falta dizer como foi']);
  });

  it('antes da hora, o mais urgente vem primeiro e nada se perde', () => {
    const c = visita('16:00', { faltaImovel: true, respostaDoLembrete: 'remarcar' });
    expect(pendenciasDe(c, AGORA)).toHaveLength(2);
    expect(situacaoDe(c, AGORA)).toEqual({ texto: pendenciasDe(c, AGORA)[0], pede: true });
  });

  it('confirmada, marcada e já registrada não pedem ninguém', () => {
    expect(situacaoDe(visita('16:00', { respostaDoLembrete: 'confirmou' }), AGORA).pede).toBe(
      false,
    );
    expect(situacaoDe(visita('16:00'), AGORA)).toEqual({ texto: 'Marcada', pede: false });
    expect(situacaoDe(visita('09:00', { concluido: true }), AGORA)).toEqual({
      texto: 'Já registrado',
      pede: false,
    });
  });

  it('a visita que fechou com a conversa ainda pede o resultado', () => {
    const c = visita('09:00', { concluido: true, faltaDizerComoFoi: true });
    expect(pendenciasDe(c, AGORA)).toEqual(['Falta dizer como foi']);
  });

  it('sem hora combinada só passa quando o dia vira', () => {
    const c = visita('09:00', { horaCombinada: false });
    expect(jaPassou(c, AGORA)).toBe(false);
    expect(horaNaLista(c)).toBe('Sem hora');
    expect(jaPassou(c, AGORA + 24 * 3_600_000)).toBe(true);
  });
});

describe('o dia', () => {
  const cedo = visita('09:00');
  const tarde = visita('16:00');
  const semHora = visita('08:00', { horaCombinada: false });

  it('segue o relógio, com o que não tem hora no fim', () => {
    expect(ordenarODia([semHora, tarde, cedo])).toEqual([cedo, tarde, semHora]);
  });

  it('abre no próximo; sem próximo, no que falta resolver; vazio, em nada', () => {
    expect(proximoDoDia([tarde, cedo], AGORA)).toBe(tarde);
    expect(abertoAoChegar([tarde, cedo], AGORA)).toBe(tarde);
    const feita = visita('08:00', { concluido: true });
    expect(abertoAoChegar([feita, cedo], AGORA)).toBe(cedo);
    expect(abertoAoChegar([feita], AGORA)).toBe(feita);
    expect(abertoAoChegar([], AGORA)).toBeNull();
  });

  it('acha pela tarefa, pela reunião ou pelo cliente', () => {
    const r = visita('10:00', { reuniaoId: 'reuniao-1' });
    expect(acharNoDia([cedo, r], 'reuniao-1')).toBe(r);
    expect(acharNoDia([cedo, r], cedo.taskId)).toBe(cedo);
    const feita = visita('08:00', { organizationId: 'org-2', concluido: true });
    const nova = visita('11:00', { organizationId: 'org-2' });
    expect(acharNoDia([feita, nova], 'org-2')).toBe(nova);
    expect(acharNoDia([cedo], 'outro')).toBeNull();
    expect(acharNoDia([cedo], null)).toBeNull();
  });
});

describe('precisam de você', () => {
  it('traz o mais antigo primeiro e não repete quem veio das duas leituras', () => {
    const cedo = visita('09:00');
    const antiga = visita('09:00', { quando: '2026-12-09T18:00:00.000Z' });
    expect(filaDe([cedo, visita('16:00'), antiga, cedo], AGORA)).toEqual([antiga, cedo]);
  });

  it('conta no singular, no plural e some com tudo em dia', () => {
    expect(fraseDaFila(1, 0)).toBe('1 precisa de você');
    expect(fraseDaFila(3, 1)).toBe('3 precisam de você, 1 pediu visita');
    expect(fraseDaFila(0, 2)).toBe('2 pediram visita');
    expect(fraseDaFila(0, 0)).toBeNull();
    expect(fraseDaFila(0, 0, 2)).toBe('2 visitas esperam o cliente');
    expect(fraseDaFila(1, 0, 2)).toBe('1 precisa de você');
  });
});

describe('os textos', () => {
  it('nome e data do dia', () => {
    expect(nomeDoDia('2026-12-29')).toBe('Terça');
    expect(nomeDoDia('2027-01-02')).toBe('Sábado');
    expect(dataDoDia('2026-12-29')).toBe('29 de dezembro');
    expect(dataDoDia('2027-01-01')).toBe('1º de janeiro');
  });

  it('nome e faixa da semana', () => {
    expect(tituloDaSemana('2026-12-28', '2026-12-29')).toBe('Esta semana');
    expect(tituloDaSemana('2027-01-04', '2026-12-29')).toBe('Próxima semana');
    expect(tituloDaSemana('2026-12-21', '2026-12-29')).toBe('Semana passada');
    expect(tituloDaSemana('2027-01-11', '2026-12-29')).toBe('Semana');
    expect(faixaDaSemana('2026-12-28')).toBe('28 de dezembro a 3 de janeiro');
    expect(faixaDaSemana('2027-01-11')).toBe('11 a 17 de janeiro');
    expect(faixaDaSemana('2027-03-01')).toBe('1º a 7 de março');
  });

  it('assunto e último contato', () => {
    expect(assuntoDe(visita('09:00'))).toBe('Visita');
    expect(ultimoContato(null)).toBeNull();
    expect([0, 1, 5].map(ultimoContato)).toEqual(['Hoje', 'Ontem', 'Há 5 dias']);
  });

  it('valor, área e quartos do anúncio', () => {
    const vazio = {
      negocio: 'venda' as const,
      preco_venda: null,
      preco_aluguel: null,
      periodo_aluguel: 'mensal' as const,
      area_util: null,
      area_total: null,
      quartos: null,
    };
    expect(valorDoAnuncio(vazio)).toBeNull();
    expect(valorDoAnuncio({ ...vazio, area_total: 1500, quartos: 1 })).toBe('1.500 m² · 1 quarto');
    expect(valorDoAnuncio({ ...vazio, preco_venda: 650000 })?.replace(/\s/g, ' ')).toBe(
      'R$ 650.000',
    );
  });
});
