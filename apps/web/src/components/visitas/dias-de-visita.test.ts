import { describe, expect, it } from 'vitest';

import {
  arrumarHorarios,
  diaDoHorario,
  fraseDaRecusa,
  horariosColados,
  janelaDaPessoa,
  lerDia,
  lerHorariosAbertos,
  lerPessoa,
  livresDoDia,
  motivoDeChamar,
  porChamar,
  resumoDoDia,
  resumoDoQuePassou,
  separarDias,
  situacaoDoConvite,
  type DiaDeVisita,
  type PessoaParaChamar,
} from './dias-de-visita';
import { sugestaoDeDia } from './tela-dias-de-visita';

/** Os dias de visita da Agenda (22/12/2026, só na Imova). */

const DO_BANCO = {
  id: 'd1',
  dia: '2026-12-28',
  data: 'segunda-feira, 28/12',
  por_horario: 1,
  recado: null,
  lugar: 'os terrenos em Pipa',
  bairros: 'Pipa',
  responsavel_id: 'u1',
  responsavel: 'Ari Lima',
  imoveis: [{ id: 'a1', codigo: 'TE0001', titulo: 'Terreno' }, { codigo: 'sem id' }],
  horarios: [
    { hora: '09:00', inicio: '2026-12-28T12:00:00Z', marcadas: 1, livres: 0, ocupado: null },
    { hora: '10:30', inicio: '2026-12-28T13:30:00Z', marcadas: 0, livres: 1, ocupado: null },
  ],
  visitas: [
    {
      task_id: 't1',
      hora: '09:00',
      no_horario: '09:00',
      inicio: '2026-12-28T12:00:00Z',
      cliente: 'Caio',
      conversa: 'c1',
      caminho: '/conversas?cliente=c1',
      janela_aberta: true,
      confirmar: 'Oi, Caio!',
      resultado: null,
    },
  ],
  chamados: 2,
};

function dia(mudanca: Partial<DiaDeVisita> = {}): DiaDeVisita {
  const d = lerDia(DO_BANCO);
  if (d === null) throw new Error('o dia do banco devia ler');
  return { ...d, ...mudanca };
}

function pessoa(mudanca: Partial<PessoaParaChamar> = {}): PessoaParaChamar {
  const p = lerPessoa({
    conversa: 'c1',
    cliente: 'Dora',
    grupo: 2,
    temperatura: 'quente',
    motivos: ['preco'],
  });
  if (p === null) throw new Error('a pessoa do banco devia ler');
  return { ...p, ...mudanca };
}

describe('o dia como o banco devolve', () => {
  it('lê os horários, as visitas e só o imóvel inteiro', () => {
    const d = dia();
    expect(d.imoveis).toHaveLength(1);
    expect(d.horarios.map((h) => h.hora)).toEqual(['09:00', '10:30']);
    expect(d.visitas[0]?.cliente).toBe('Caio');
    expect(livresDoDia(d)).toBe(1);
    expect(resumoDoDia(d)).toBe('1 horário livre · 1 visita marcada');
  });

  it('não lê o que não é dia, e não aceita link de fora', () => {
    expect(lerDia(null)).toBeNull();
    expect(lerDia({ id: 'd1', dia: 'amanhã' })).toBeNull();
    expect(lerPessoa({ conversa: 'c1', caminho: 'https://fora.com' })?.caminho).toBe('/conversas');
    expect(lerPessoa({ conversa: 'c1', caminho: '//fora.com' })?.caminho).toBe('/conversas');
  });

  it('separa os dias pela frente dos que passaram, com o resultado de cada um', () => {
    const v = dia().visitas[0]!;
    const antes = dia({
      id: 'd0',
      dia: '2026-12-21',
      visitas: [
        { ...v, taskId: 't2', resultado: 'gostou' },
        { ...v, taskId: 't3', resultado: 'nao_foi' },
        v,
      ],
    });
    const { abertos, passados } = separarDias([antes, dia()], '2026-12-22');
    expect(abertos.map((d) => d.id)).toEqual(['d1']);
    expect(passados.map((d) => d.id)).toEqual(['d0']);
    expect(resumoDoQuePassou(antes)).toBe('3 visitas: 1 gostou, 1 não foi, 1 sem resultado');
    expect(resumoDoQuePassou(dia({ visitas: [] }))).toBe('Nenhuma visita');
  });
});

describe('quem chamar', () => {
  it('diz o motivo: a fala, os sinais ou o anúncio', () => {
    expect(motivoDeChamar(pessoa({ frase: 'Dá pra ver sábado?' }))).toBe(
      'Disse: “Dá pra ver sábado?”',
    );
    expect(motivoDeChamar(pessoa())).toBe('Perguntou o preço');
    expect(motivoDeChamar(pessoa({ motivos: [] }))).toBe('Chegou pelo anúncio deste imóvel');
  });

  it('diz se ainda dá para escrever', () => {
    const agora = new Date('2026-12-22T17:00:00Z'); // 14h em Natal
    expect(janelaDaPessoa('2026-12-22T21:20:00Z', agora)).toEqual({
      aberta: true,
      texto: 'Dá para escrever até hoje, 18h20',
    });
    expect(janelaDaPessoa('2026-12-23T12:00:00Z', agora).texto).toBe(
      'Dá para escrever até amanhã, 9h',
    );
    expect(janelaDaPessoa('2026-12-22T16:59:00Z', agora).aberta).toBe(false);
    expect(janelaDaPessoa(null, agora).aberta).toBe(false);
  });

  it('abrir o convite não é enviar', () => {
    expect(situacaoDoConvite(pessoa())).toBeNull();
    expect(situacaoDoConvite(pessoa({ situacao: 'chamado' }))).toBe('Convite aberto, sem envio');
    expect(situacaoDoConvite(pessoa({ situacao: 'chamado', enviado: true }))).toBe(
      'Convite enviado',
    );
    expect(situacaoDoConvite(pessoa({ situacao: 'chamado', enviado: true, respondeu: true }))).toBe(
      'Respondeu depois do convite',
    );
    expect(situacaoDoConvite(pessoa({ situacao: 'nao_pode' }))).toBe('Não pode neste dia');
  });

  it('conta quem falta: fora quem já foi chamado, tem pedido ou parou', () => {
    expect(
      porChamar([
        pessoa(),
        pessoa({ situacao: 'chamado' }),
        pessoa({ situacao: 'nao_pode' }),
        pessoa({ pedidoPendente: true }),
        pessoa({ grupo: 4 }),
      ]),
    ).toBe(1);
  });
});

describe('abrir um dia', () => {
  it('arruma os horários e avisa quando estão colados', () => {
    expect(arrumarHorarios(['14:00', '09:00', '09:00', '25:00', ''])).toEqual(['09:00', '14:00']);
    expect(horariosColados(['09:00', '09:30'])).toBe(true);
    expect(horariosColados(['09:00', '09:45', '14:00'])).toBe(false);
  });

  it('começa num dia útil daqui a uns dias, pulando feriado e fim de semana', () => {
    // Terça, 22/12: sexta é Natal; sábado e domingo não têm visita.
    expect(sugestaoDeDia('2026-12-22', ['2026-12-25'])).toBe('2026-12-28');
    expect(sugestaoDeDia('2026-12-14', [])).toBe('2026-12-17');
  });

  it('a recusa que a tela não conhece não vira código', () => {
    expect(fraseDaRecusa('dia_nao_util')).toMatch(/Sábado, domingo e feriado/);
    expect(fraseDaRecusa('algo_novo')).toBe('Não deu certo agora. Tente de novo.');
    expect(fraseDaRecusa(null)).toBe('Não deu certo agora. Tente de novo.');
  });
});

describe('os horários livres no aviso do pedido', () => {
  it('lê os dias com horário e acha o dono do horário escolhido', () => {
    const abertos = lerHorariosAbertos([
      {
        dia: '2026-12-28',
        data: 'segunda-feira, 28/12',
        responsavel: 'Ari Lima',
        horas: ['10:30'],
      },
      { dia: '2026-12-29', horas: [] },
    ]);
    expect(abertos).toHaveLength(1);
    expect(diaDoHorario(abertos, '2026-12-28', '10:30')?.responsavel).toBe('Ari Lima');
    expect(diaDoHorario(abertos, '2026-12-28', '11:00')).toBeNull();
    expect(lerHorariosAbertos(null)).toEqual([]);
  });
});
