import { generateKeyPairSync } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { corpoDoCompromisso, criarGooglePessoal, type ItemAGravar } from './google-pessoal';
import { createLogger } from '../lib/log';

/**
 * O Google Agenda de cada pessoa. O que este arquivo protege:
 *  1. a agenda é compartilhada SÓ PARA LER e só com o e-mail pedido; se o
 *     compartilhamento falha, ela não fica solta no Google;
 *  2. ninguém é convidado para evento nenhum;
 *  3. uma pessoa com problema não segura as outras, e tudo volta ao banco;
 *  4. sem a chave (o robô da KOMUNE) não vai ao banco nem ao Google, e a
 *     passada em segundo plano não anda em dobro nem lança.
 */
const logger = createLogger({ worker: 'wa', level: 'error', stdout: () => {}, stderr: () => {} });
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const credencialGoogle = JSON.stringify({
  client_email: 'robo@teste.iam.gserviceaccount.com',
  private_key: privateKey,
});

const item: ItemAGravar = {
  item_id: '502c97a1-451a-4a1d-972f-9b522224ec67',
  evento_id: '502c97a1451a4a1d972f9b522224ec67',
  marca: 'm1',
  inicio: '2026-12-30T10:00:00-03:00',
  fim: '2026-12-30T10:45:00-03:00',
  dia: null,
  ate: null,
  titulo: 'Visita: Maria',
  lugar: null,
  descricao: 'Quem atende: Ana',
};

function montar(
  pendencias: unknown,
  responder: (metodo: string, caminho: string) => { status: number; corpo?: unknown } | Error,
) {
  const pedidos: { metodo: string; caminho: string; corpo: Record<string, unknown> }[] = [];
  const rpcs: { nome: string; args: Record<string, unknown> }[] = [];
  const cliente = {
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      if (pendencias instanceof Error)
        return { data: null, error: { message: pendencias.message } };
      return { data: nome === 'google_agenda_pendencias' ? pendencias : null, error: null };
    },
  } as unknown as SupabaseClient;
  const buscar = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.pathname === '/token') {
      const jwt = new URLSearchParams(String(init.body)).get('assertion') ?? '';
      const escopo = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString()).scope;
      pedidos.push({ metodo: 'TOKEN', caminho: escopo, corpo: {} });
      return Response.json({ access_token: 't', expires_in: 3600 });
    }
    const caminho = decodeURIComponent(u.pathname.replace('/calendar/v3', ''));
    pedidos.push({
      metodo: init.method ?? 'GET',
      caminho,
      corpo: init.body ? JSON.parse(String(init.body)) : {},
    });
    const r = responder(init.method ?? 'GET', caminho);
    if (r instanceof Error) throw r;
    return new Response(r.status === 204 ? null : JSON.stringify(r.corpo ?? {}), {
      status: r.status,
    });
  }) as typeof fetch;
  const robo = criarGooglePessoal({ cliente, logger, credencialGoogle, buscar });
  return {
    robo,
    pedidos,
    rpcs,
    rpc: (nome: string) => rpcs.filter((r) => r.nome === nome).map((r) => r.args),
  };
}
const nada = { criar: [], copiar: [], apagar: [] };

describe('o Google Agenda de cada pessoa', () => {
  it('cria a agenda, compartilha só para ler com o e-mail pedido e conta ao banco', async () => {
    const t = montar({ ...nada, criar: [{ pessoa: 'p1', email: 'ana@gmail.com' }] }, (_m, c) => ({
      status: 200,
      corpo: c === '/calendars' ? { id: 'cal-1' } : {},
    }));
    expect((await t.robo.rodar()).criadas).toBe(1);
    expect(t.pedidos[0]?.caminho).toBe('https://www.googleapis.com/auth/calendar');
    expect(t.pedidos[1]?.corpo.summary).toBe('Imova');
    expect(t.pedidos[2]).toMatchObject({
      caminho: '/calendars/cal-1/acl',
      corpo: { role: 'reader', scope: { type: 'user', value: 'ana@gmail.com' } },
    });
    expect(t.rpc('google_agenda_criada')).toEqual([
      { p_pessoa: 'p1', p_email: 'ana@gmail.com', p_calendario: 'cal-1' },
    ]);
  });

  it('não conseguiu compartilhar: a agenda sai do Google e o banco sabe o motivo', async () => {
    const t = montar({ ...nada, criar: [{ pessoa: 'p1', email: 'x@y.com' }] }, (m, c) =>
      c === '/calendars'
        ? { status: 200, corpo: { id: 'cal-1' } }
        : m === 'DELETE'
          ? { status: 204 }
          : { status: 400, corpo: { error: { message: 'Invalid scope value.' } } },
    );
    expect((await t.robo.rodar()).falhas).toBe(1);
    expect(t.pedidos.at(-1)).toMatchObject({ metodo: 'DELETE', caminho: '/calendars/cal-1' });
    expect(t.rpc('google_agenda_criada')).toEqual([]);
    expect(t.rpc('google_agenda_resultado')[0]).toMatchObject({
      p_calendario: null,
      p_erro: 'Google 400: Invalid scope value.',
    });
  });

  it('a queda da rede ao criar conta como tentativa e não segura a pessoa seguinte', async () => {
    let vez = 0;
    const criar = [
      { pessoa: 'p1', email: 'a@g.com' },
      { pessoa: 'p2', email: 'b@g.com' },
    ];
    const t = montar({ ...nada, criar }, (_m, c) => {
      if (c === '/calendars' && ++vez === 1) return new Error('sem rede');
      return { status: 200, corpo: { id: 'cal-2' } };
    });
    expect(await t.robo.rodar()).toMatchObject({ criadas: 1, falhas: 1 });
    expect(t.rpc('google_agenda_resultado')[0]).toMatchObject({
      p_pessoa: 'p1',
      p_erro: 'sem rede',
    });
    expect(t.rpc('google_agenda_criada')[0]).toMatchObject({ p_pessoa: 'p2' });
  });

  it('grava, apaga e responde; o item recusado não segura os outros', async () => {
    const ruim = { ...item, item_id: 'ruim', evento_id: 'ruim' };
    const copiar = [
      {
        pessoa: 'p1',
        calendario: 'cal-1',
        gravar: [ruim, item],
        apagar: [{ item_id: 'velho', evento_id: 'velho' }],
      },
    ];
    let postos = 0;
    const t = montar({ ...nada, copiar }, (m) => {
      if (m === 'DELETE') return { status: 410 };
      postos += 1;
      return postos === 1
        ? { status: 400, corpo: { error: { message: 'Invalid time' } } }
        : { status: 200 };
    });
    expect(await t.robo.rodar()).toMatchObject({ gravados: 1, apagados: 1, falhas: 1 });
    expect(t.rpc('google_agenda_resultado')).toEqual([
      {
        p_pessoa: 'p1',
        p_calendario: 'cal-1',
        p_gravados: [{ item_id: item.item_id, marca: 'm1', fim: item.fim }],
        p_apagados: ['velho'],
        p_falhas: [{ item_id: 'ruim', fim: item.fim, erro: 'Google 400: Invalid time' }],
        p_erro: null,
        p_sumiu: false,
      },
    ]);
  });

  it('limite do Google para a passada dessa pessoa; agenda que sumiu pede outra', async () => {
    const copiar = ['cal-cheia', 'cal-sumida'].map((calendario) => ({
      pessoa: calendario,
      calendario,
      gravar: [item, { ...item, item_id: 'outro', evento_id: 'outro' }],
      apagar: [],
    }));
    const t = montar({ ...nada, copiar }, (_m, c) =>
      c.includes('cheia')
        ? { status: 403, corpo: { error: { message: 'Calendar usage limits exceeded.' } } }
        : { status: 404, corpo: { error: { message: 'Not Found' } } },
    );
    await t.robo.rodar();
    expect(t.pedidos.filter((p) => p.metodo === 'POST')).toHaveLength(2);
    const [cheia, sumida] = t.rpc('google_agenda_resultado');
    expect(cheia).toMatchObject({ p_sumiu: false, p_falhas: [] });
    expect(cheia?.p_erro).toContain('limits exceeded');
    expect(sumida).toMatchObject({ p_sumiu: true });
  });

  it('apaga a agenda sem dono; a que já não existe conta como apagada', async () => {
    const t = montar({ ...nada, apagar: ['a', 'b', 'c'] }, (_m, c) => ({
      status: c.endsWith('a') ? 204 : c.endsWith('b') ? 404 : 500,
      corpo: { error: { message: 'x' } },
    }));
    await t.robo.rodar();
    expect(t.rpc('google_agenda_apagada')).toEqual([
      { p_calendario: 'a', p_erro: null },
      { p_calendario: 'b', p_erro: null },
      { p_calendario: 'c', p_erro: 'Google 500: x' },
    ]);
  });

  it('ninguém é convidado, e a visita sem hora é o dia inteiro', () => {
    const c = corpoDoCompromisso(item);
    expect(c).not.toHaveProperty('attendees');
    expect(c.start).toEqual({ dateTime: item.inicio, timeZone: 'America/Fortaleza' });
    const dia = corpoDoCompromisso({ ...item, dia: '2026-12-30', ate: '2026-12-31' });
    expect(dia.start).toEqual({ date: '2026-12-30' });
    expect(dia.end).toEqual({ date: '2026-12-31' });
  });

  it('sem a chave do Google (a KOMUNE), ou com ela torta, não vai a lugar nenhum', async () => {
    for (const chave of [undefined, 'torta']) {
      const cliente = {
        rpc: () => {
          throw new Error('não era para chamar o banco');
        },
      } as unknown as SupabaseClient;
      const robo = criarGooglePessoal({ cliente, logger, credencialGoogle: chave });
      expect(robo.ligado).toBe(false);
      robo.talvezRodar();
      expect((await robo.rodar()).falhas).toBe(0);
    }
  });

  it('em segundo plano: uma passada por vez, e o banco sem as funções não é perguntado de novo', async () => {
    const t = montar(
      new Error('Could not find the function public.google_agenda_pendencias'),
      () => ({
        status: 200,
      }),
    );
    t.robo.talvezRodar();
    t.robo.talvezRodar();
    await new Promise((ok) => setTimeout(ok, 20));
    t.robo.talvezRodar();
    expect(t.rpcs).toHaveLength(1);
  });
});
