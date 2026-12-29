#!/usr/bin/env node
// =============================================================================
// DUBLÊ DO GOOGLE (entrada + Google Agenda) — não vai para produção, não é deploy.
//
// O outro lado do fio da função `google-agenda`, com as recusas de verdade: chave revogada
// (invalid_grant), agenda apagada (404), id repetido (409), permissão desmarcada na tela.
//
//   node supabase/functions/_dubles/google-duble.mjs 8790
//
//   GET    /entrada                       a tela "Permitir" (?conta= escolhe o e-mail)
//   POST   /token · /revogar              troca do código, chave de longa duração, revogação
//   *      /api/calendars[/<id>[/events[/<id>]]]
//   GET    /_tudo                         agendas e eventos que o dublê guarda (só teste)
//   POST   /_cenario                      {conta, revogar, apagarAgenda, fora} (só teste)
// =============================================================================
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const ESCOPO = 'https://www.googleapis.com/auth/calendar.app.created';
const codigos = new Map(); // codigo → {conta, escopo}
const chaves = new Map(); // refresh → {conta, valida}
const acessos = new Map(); // access → conta
const agendas = new Map(); // id → {conta, summary, eventos: Map}
let fora = false;

const ler = (req) =>
  new Promise((ok) => {
    let t = '';
    req.on('data', (d) => (t += d));
    req.on('end', () => ok(t));
  });

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://duble');
  const corpo = await ler(req);
  const dizer = (status, json) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(json === undefined ? '' : JSON.stringify(json));
  };
  const recusar = (status, reason, message) =>
    dizer(status, { error: { code: status, message, errors: [{ reason, message }] } });

  if (url.pathname === '/_tudo') {
    return dizer(
      200,
      [...agendas].map(([id, a]) => ({
        id,
        conta: a.conta,
        nome: a.summary,
        eventos: [...a.eventos.values()],
      })),
    );
  }
  if (url.pathname === '/_cenario') {
    const c = JSON.parse(corpo || '{}');
    if (c.fora !== undefined) fora = c.fora;
    for (const k of chaves.values()) if (c.revogar && k.conta === c.conta) k.valida = false;
    for (const [id, a] of agendas) if (c.apagarAgenda && a.conta === c.conta) agendas.delete(id);
    return dizer(200, { ok: true });
  }

  if (url.pathname === '/entrada') {
    const q = url.searchParams;
    const volta = (campos) => {
      const v = new URL(q.get('redirect_uri'));
      for (const [k, x] of Object.entries({ state: q.get('state') ?? '', ...campos }))
        v.searchParams.set(k, x);
      return v.toString();
    };
    const link = (conta, escopo) => {
      const codigo = randomUUID();
      codigos.set(codigo, { conta, escopo });
      return volta({ code: codigo });
    };
    const conta = q.get('conta') ?? 'pessoal@gmail.com';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font:18px system-ui;padding:40px">
      <h1>Google de mentira</h1><p>Imova CRM quer criar uma agenda na conta <b>${conta}</b>.</p>
      <p><a id="permitir" href="${link(conta, `openid email ${ESCOPO}`)}">Permitir</a></p>
      <p><a id="desmarcar" href="${link(conta, 'openid email')}">Seguir sem marcar a permissão</a></p>
      <p><a id="cancelar" href="${volta({ error: 'access_denied' })}">Cancelar</a></p>`);
  }

  if (fora) return recusar(503, 'backendError', 'O Google está fora do ar.');

  if (url.pathname === '/token') {
    const q = new URLSearchParams(corpo);
    const novo = (conta) => {
      const acesso = randomUUID();
      acessos.set(acesso, conta);
      return acesso;
    };
    if (q.get('grant_type') === 'authorization_code') {
      const c = codigos.get(q.get('code'));
      codigos.delete(q.get('code'));
      if (!c) return dizer(400, { error: 'invalid_grant', error_description: 'Bad Request' });
      const chave = randomUUID();
      chaves.set(chave, { conta: c.conta, valida: true });
      const meio = Buffer.from(JSON.stringify({ email: c.conta })).toString('base64url');
      return dizer(200, {
        access_token: novo(c.conta),
        refresh_token: chave,
        scope: c.escopo,
        id_token: `x.${meio}.x`,
        expires_in: 3599,
      });
    }
    const k = chaves.get(q.get('refresh_token'));
    if (!k?.valida) {
      return dizer(400, {
        error: 'invalid_grant',
        error_description: 'Token has been expired or revoked.',
      });
    }
    return dizer(200, { access_token: novo(k.conta), expires_in: 3599, scope: ESCOPO });
  }
  if (url.pathname === '/revogar') {
    const k = chaves.get(new URLSearchParams(corpo).get('token'));
    if (k) k.valida = false;
    return dizer(200, {});
  }

  const conta = acessos.get((req.headers.authorization ?? '').replace('Bearer ', ''));
  if (!conta) return recusar(401, 'authError', 'Invalid Credentials');
  const m = url.pathname.match(/^\/api\/calendars(?:\/([^/]+)(?:\/events(?:\/([^/]+))?)?)?$/);
  if (!m) return recusar(404, 'notFound', 'Not Found');
  const dados = corpo ? JSON.parse(corpo) : {};
  if (!m[1]) {
    const id = `${randomUUID()}@group.calendar.google.com`;
    agendas.set(id, { conta, summary: dados.summary, eventos: new Map() });
    return dizer(200, { id, summary: dados.summary });
  }
  const id = decodeURIComponent(m[1]);
  const agenda = agendas.get(id);
  if (!agenda || agenda.conta !== conta) return recusar(404, 'notFound', 'Not Found');
  if (!url.pathname.includes('/events')) {
    if (req.method === 'DELETE') agendas.delete(id);
    return req.method === 'DELETE' ? dizer(204) : dizer(200, { id, summary: agenda.summary });
  }
  if (req.method === 'POST') {
    if (!/^[a-v0-9]{5,1024}$/.test(dados.id))
      return recusar(400, 'invalid', 'Invalid resource id value.');
    if (agenda.eventos.has(dados.id))
      return recusar(409, 'duplicate', 'The requested identifier already exists.');
    agenda.eventos.set(dados.id, dados);
    return dizer(200, dados);
  }
  const evento = agenda.eventos.get(m[2]);
  if (!evento) return recusar(404, 'notFound', 'Not Found');
  if (req.method === 'DELETE') {
    // O Google guarda o apagado: o id continua tomado.
    if (evento.status === 'cancelled') return recusar(410, 'deleted', 'Resource has been deleted');
    evento.status = 'cancelled';
    return dizer(204);
  }
  agenda.eventos.set(m[2], { ...dados, id: m[2] });
  return dizer(200, dados);
}).listen(Number(process.argv[2] ?? 8790), '0.0.0.0', () => console.log('dublê do Google no ar'));
