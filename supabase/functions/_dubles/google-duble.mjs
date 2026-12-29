#!/usr/bin/env node
// =============================================================================
// DUBLÊ DO GOOGLE AGENDA — não vai para produção, não é deploy.
//
// O outro lado do fio de `apps/workers/src/agenda/google-pessoal.ts`, com as recusas de verdade:
// agenda que não existe (404), id repetido (409), evento apagado (410), e-mail recusado (400).
//
//   node supabase/functions/_dubles/google-duble.mjs 8790
//
//   POST /token                           troca o JWT da conta de serviço por um acesso
//   *    /api/calendars[/<id>[/acl|/events[/<id>]]]
//   GET  /_tudo                           agendas, com quem foram compartilhadas, e eventos
//   POST /_cenario                        {fora, apagarAgenda: <id>}
// =============================================================================
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const acessos = new Set();
const agendas = new Map(); // id → {summary, leitores: [], eventos: Map}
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
        nome: a.summary,
        leitores: a.leitores,
        eventos: [...a.eventos.values()],
      })),
    );
  }
  if (url.pathname === '/_cenario') {
    const c = JSON.parse(corpo || '{}');
    if (c.fora !== undefined) fora = c.fora;
    if (c.apagarAgenda) agendas.delete(c.apagarAgenda);
    return dizer(200, { ok: true });
  }

  if (fora) return recusar(503, 'backendError', 'O Google está fora do ar.');

  if (url.pathname === '/token') {
    if (new URLSearchParams(corpo).get('assertion')?.split('.').length !== 3)
      return dizer(400, { error: 'invalid_grant', error_description: 'Invalid JWT' });
    const acesso = randomUUID();
    acessos.add(acesso);
    return dizer(200, { access_token: acesso, expires_in: 3599 });
  }

  if (!acessos.has((req.headers.authorization ?? '').replace('Bearer ', '')))
    return recusar(401, 'authError', 'Invalid Credentials');
  const m = url.pathname.match(/^\/api\/calendars(?:\/([^/]+)(?:\/(acl|events)(?:\/([^/]+))?)?)?$/);
  if (!m) return recusar(404, 'notFound', 'Not Found');
  const dados = corpo ? JSON.parse(corpo) : {};
  if (!m[1]) {
    const id = `${randomUUID()}@group.calendar.google.com`;
    agendas.set(id, { summary: dados.summary, leitores: [], eventos: new Map() });
    return dizer(200, { id, summary: dados.summary });
  }
  const id = decodeURIComponent(m[1]);
  const agenda = agendas.get(id);
  if (!agenda) return recusar(404, 'notFound', 'Not Found');
  if (!m[2]) {
    if (req.method === 'DELETE') agendas.delete(id);
    return req.method === 'DELETE' ? dizer(204) : dizer(200, { id, summary: agenda.summary });
  }
  if (m[2] === 'acl') {
    if (dados.scope?.value?.endsWith('.invalid'))
      return recusar(400, 'invalid', 'Invalid scope value.');
    agenda.leitores.push(`${dados.role}:${dados.scope?.value}`);
    return dizer(200, dados);
  }
  if (req.method === 'POST') {
    if (!/^[a-v0-9]{5,1024}$/.test(dados.id))
      return recusar(400, 'invalid', 'Invalid resource id value.');
    if (agenda.eventos.has(dados.id))
      return recusar(409, 'duplicate', 'The requested identifier already exists.');
    agenda.eventos.set(dados.id, dados);
    return dizer(200, dados);
  }
  const evento = agenda.eventos.get(m[3]);
  if (!evento) return recusar(404, 'notFound', 'Not Found');
  if (req.method === 'DELETE') {
    // O Google guarda o apagado: o id continua tomado.
    if (evento.status === 'cancelled') return recusar(410, 'deleted', 'Resource has been deleted');
    evento.status = 'cancelled';
    return dizer(204);
  }
  agenda.eventos.set(m[3], { ...dados, id: m[3] });
  return dizer(200, dados);
}).listen(Number(process.argv[2] ?? 8790), '0.0.0.0', () => console.log('dublê do Google no ar'));
