/**
 * A escala do worker de IA (30/11/2026): vários clientes ao mesmo tempo, uma tarefa por
 * vez em cada conversa, e as tarefas internas sem tomar o lugar de quem espera.
 */
import { describe, expect, it, vi } from 'vitest';

import type { Logger } from '../lib/log';

import {
  ESCALA_DA_IMOVA,
  ESCALA_UMA_POR_VEZ,
  type Escala,
  escalaDaEmpresa,
  rodarEscala,
} from './escala';
import type { MensagemDaFila } from './fila';

const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Logger;

let proximo = 1;
function msg(purpose: string, conversa?: string): MensagemDaFila {
  const id = proximo++;
  return {
    msg_id: id,
    entregas: 1,
    enfileirada_em: '',
    mensagem: { purpose, chave: `k${id}`, ...(conversa === undefined ? {} : { conversation_id: conversa }) },
  };
}

/** Deixa rodar tudo o que está na vez. */
const passar = async (): Promise<void> => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

function montar(
  fila: MensagemDaFila[],
  opcoes: { escala?: Escala; umaVez?: boolean; agora?: () => number; ler?: () => Promise<MensagemDaFila[]> } = {},
) {
  const eventos: string[] = [];
  const abertas = new Map<number, { terminar: () => void; quebrar: (erro: unknown) => void }>();
  const parada = new AbortController();
  let maximo = 0;
  const fim = rodarEscala({
    escala: opcoes.escala ?? ESCALA_DA_IMOVA,
    porLeitura: 3,
    descansoMs: 5,
    umaVez: opcoes.umaVez ?? true,
    parada: parada.signal,
    ler: async (quantidade) => {
      eventos.push('ler');
      return opcoes.ler ? opcoes.ler() : fila.splice(0, quantidade);
    },
    tratar: (m) =>
      new Promise<void>((resolva, rejeite) => {
        eventos.push(`+${m.msg_id}`);
        abertas.set(m.msg_id, {
          terminar: () => {
            abertas.delete(m.msg_id);
            eventos.push(`-${m.msg_id}`);
            resolva();
          },
          quebrar: (erro) => {
            abertas.delete(m.msg_id);
            rejeite(erro);
          },
        });
        maximo = Math.max(maximo, abertas.size);
      }),
    depoisDeLer: async () => undefined,
    logger,
    ...(opcoes.agora === undefined ? {} : { agora: opcoes.agora }),
  });
  fim.catch(() => undefined);
  const terminar = (m: MensagemDaFila): void => abertas.get(m.msg_id)!.terminar();
  return {
    fim,
    parada,
    eventos,
    abertas,
    terminar,
    rodando: () => [...abertas.keys()],
    maximo: () => maximo,
    terminarTudo: async () => {
      for (let i = 0; i < 100; i += 1) {
        await passar();
        if (abertas.size === 0) return;
        for (const a of [...abertas.values()]) a.terminar();
      }
    },
  };
}

describe('a escala da Imova', () => {
  it('responde dois clientes ao mesmo tempo', async () => {
    const ana = msg('draft_reply', 'ana');
    const bia = msg('draft_reply', 'bia');
    const t = montar([ana, bia]);
    await passar();
    expect(t.rodando()).toEqual([ana.msg_id, bia.msg_id]);
    t.terminar(bia);
    t.terminar(ana);
    await t.fim;
  });

  it('pega o cliente que escreve enquanto outro é atendido', async () => {
    const fila = [msg('draft_reply', 'ana')];
    const t = montar(fila);
    await passar();
    expect(t.rodando()).toHaveLength(1);
    const bia = msg('draft_reply', 'bia');
    fila.push(bia);
    await vi.waitFor(() => expect(t.rodando()).toContain(bia.msg_id));
    expect(t.rodando()).toHaveLength(2);
    await t.terminarTudo();
    await t.fim;
  });

  it('na mesma conversa, uma por vez e na ordem, mesmo com o id escrito diferente', async () => {
    const a1 = msg('draft_reply', 'ABC');
    const a2 = msg('responder_decisao', 'abc');
    const a3 = msg('draft_reply', 'abc');
    const t = montar([a1, a2, a3]);
    await passar();
    expect(t.rodando()).toEqual([a1.msg_id]);
    t.terminar(a1);
    await passar();
    expect(t.rodando()).toEqual([a2.msg_id]);
    t.terminar(a2);
    await passar();
    expect(t.rodando()).toEqual([a3.msg_id]);
    t.terminar(a3);
    await t.fim;
    expect(t.maximo()).toBe(1);
  });

  it('a resposta espera a tarefa interna da mesma conversa que veio antes dela', async () => {
    const i1 = msg('analisar_conversa', 'x');
    const i2 = msg('analisar_conversa', 'y');
    const i3 = msg('analisar_conversa', 'ana');
    const resposta = msg('draft_reply', 'ana');
    const t = montar([i1, i2, i3, resposta]);
    await passar();
    // i3 não tem vaga interna, e a resposta da Ana não passa na frente dela.
    expect(t.rodando()).toEqual([i1.msg_id, i2.msg_id]);
    t.terminar(i1);
    await passar();
    expect(t.rodando()).toEqual([i2.msg_id, i3.msg_id]);
    t.terminar(i3);
    await passar();
    expect(t.rodando()).toEqual([i2.msg_id, resposta.msg_id]);
    await t.terminarTudo();
    await t.fim;
  });

  it('as internas usam no máximo duas vagas, e quem espera resposta passa na frente', async () => {
    const internas = Array.from({ length: 9 }, (_, i) => msg('avaliar_atendimento', `dia${i}`));
    const ana = msg('draft_reply', 'ana');
    const bia = msg('responder_decisao', 'bia');
    const t = montar([...internas, ana, bia]);
    await passar();
    expect(t.rodando()).toEqual([internas[0]!.msg_id, internas[1]!.msg_id, ana.msg_id, bia.msg_id]);
    await t.terminarTudo();
    await t.fim;
    expect(t.eventos.filter((e) => e.startsWith('-'))).toHaveLength(11);
  });

  it('nunca passa de cinco ao mesmo tempo, e faz todas', async () => {
    const t = montar(Array.from({ length: 20 }, (_, i) => msg('draft_reply', `c${i}`)));
    await passar();
    expect(t.rodando()).toHaveLength(5);
    await t.terminarTudo();
    await t.fim;
    expect(t.maximo()).toBe(5);
    expect(t.eventos.filter((e) => e.startsWith('-'))).toHaveLength(20);
  });

  it('tarefa sem conversa não espera as outras', async () => {
    const a = msg('sugerir_nota');
    const b = msg('sugerir_nota');
    const t = montar([a, b]);
    await passar();
    expect(t.rodando()).toEqual([a.msg_id, b.msg_id]);
    await t.terminarTudo();
    await t.fim;
  });

  it('a que esperou demais a vez não roda: a fila entrega de novo', async () => {
    let relogio = 0;
    const primeira = msg('draft_reply', 'ana');
    const segunda = msg('draft_reply', 'ana');
    const t = montar([primeira, segunda], { agora: () => relogio });
    await passar();
    relogio = 150_001;
    t.terminar(primeira);
    await t.fim;
    expect(t.eventos).not.toContain(`+${segunda.msg_id}`);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('esperou demais'),
      expect.objectContaining({ msg_id: segunda.msg_id }),
    );
  });

  it('lê adiante até um limite', async () => {
    const fila = Array.from({ length: 40 }, (_, i) => msg('avaliar_atendimento', `dia${i}`));
    const t = montar(fila);
    await passar();
    expect(40 - fila.length).toBe(15);
    await t.terminarTudo();
    await t.fim;
  });
});

describe('a parada e os erros', () => {
  it('na parada, termina tudo o que já leu, com todas as vagas abertas, e não lê mais', async () => {
    const internas = Array.from({ length: 6 }, (_, i) => msg('avaliar_atendimento', `dia${i}`));
    const t = montar(internas.slice(), { umaVez: false });
    await passar();
    expect(t.rodando()).toHaveLength(2);
    t.parada.abort();
    await passar();
    expect(t.rodando()).toHaveLength(5);
    const leituras = t.eventos.filter((e) => e === 'ler').length;
    await t.terminarTudo();
    await t.fim;
    expect(t.eventos.filter((e) => e.startsWith('-'))).toHaveLength(6);
    expect(t.eventos.filter((e) => e === 'ler')).toHaveLength(leituras);
  });

  it('parado sem nada para fazer, sai na hora', async () => {
    const t = montar([], { umaVez: false });
    await passar();
    t.parada.abort();
    await t.fim;
  });

  it('se nem falhar a tarefa dá certo, nada novo começa, as outras terminam e o erro sobe', async () => {
    const erro = new Error('banco fora');
    const a = msg('draft_reply', 'a');
    const b = msg('draft_reply', 'b');
    const a2 = msg('draft_reply', 'a');
    const t = montar([a, b, a2], { umaVez: false });
    await passar();
    t.abertas.get(a.msg_id)!.quebrar(erro);
    await passar();
    expect(t.rodando()).toEqual([b.msg_id]);
    let acabou = false;
    void t.fim.catch(() => undefined).then(() => (acabou = true));
    await passar();
    expect(acabou).toBe(false);
    t.terminar(b);
    await expect(t.fim).rejects.toBe(erro);
    expect(t.eventos).not.toContain(`+${a2.msg_id}`);
  });

  it('se a fila não abre, espera quem está rodando e o erro sobe', async () => {
    const erro = new Error('fila fora');
    const a = msg('draft_reply', 'a');
    let vez = 0;
    const t = montar([], {
      umaVez: false,
      ler: async () => {
        vez += 1;
        if (vez === 1) return [a];
        throw erro;
      },
    });
    await passar();
    expect(t.rodando()).toEqual([a.msg_id]);
    t.terminar(a);
    await expect(t.fim).rejects.toBe(erro);
    expect(t.eventos).toContain(`-${a.msg_id}`);
  });
});

describe('a KOMUNE continua como era', () => {
  it('lê três, faz as três na ordem, uma de cada vez, e só então lê de novo', async () => {
    const ms = [
      msg('avaliar_atendimento', 'a'),
      msg('draft_reply', 'b'),
      msg('classify_inbound', 'c'),
      msg('draft_reply', 'd'),
    ];
    const ids = ms.map((m) => m.msg_id);
    const t = montar(ms.slice(), { escala: ESCALA_UMA_POR_VEZ });
    await t.terminarTudo();
    await t.fim;
    expect(t.maximo()).toBe(1);
    expect(t.eventos).toEqual([
      'ler',
      `+${ids[0]}`, `-${ids[0]}`,
      `+${ids[1]}`, `-${ids[1]}`,
      `+${ids[2]}`, `-${ids[2]}`,
      'ler',
      `+${ids[3]}`, `-${ids[3]}`,
      'ler',
    ]);
  });

  it('só a Imova roda em paralelo', () => {
    expect(escalaDaEmpresa('imova')).toBe(ESCALA_DA_IMOVA);
    expect(escalaDaEmpresa('komune')).toBe(ESCALA_UMA_POR_VEZ);
    expect(escalaDaEmpresa(null)).toBe(ESCALA_UMA_POR_VEZ);
  });
});
