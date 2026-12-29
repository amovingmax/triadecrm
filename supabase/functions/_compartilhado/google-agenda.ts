// =============================================================================
// TRIADE — o Google Agenda de cada pessoa da equipe (30/12/2026, só na Imova).
//
// O CRM cria na conta da pessoa uma agenda separada, "Imova", e só enxerga essa: a
// permissão pedida é `calendar.app.created`, que não alcança os compromissos pessoais.
// É uma cópia de ida: nada do que acontece no Google volta para o CRM.
//
// O QUE gravar e apagar sai do Postgres (`google_agenda_pendencias`); aqui só se fala com
// o Google e se conta o que aconteceu (`google_agenda_resultado`).
//
// GRAVAR DUAS VEZES NÃO DUPLICA: o id do evento é o da tarefa sem hífens. Se já existe, o
// Google responde 409 e o evento é substituído no lugar, inclusive o que a pessoa apagou.
//
// Nenhum evento tem convidado: o cliente nunca recebe nada por aqui.
// =============================================================================

import { registrar } from './http.ts';
import { rpcServico } from './postgrest.ts';
import { segredo } from './segredos.ts';

export const ESCOPO_DA_AGENDA = 'https://www.googleapis.com/auth/calendar.app.created';
const ESCOPOS = `openid email ${ESCOPO_DA_AGENDA}`;
export const NOME_DA_AGENDA = 'Imova';
const FUSO = 'America/Fortaleza';

/** Trocados por um dublê nos testes locais (`_dubles/google-duble.mjs`). */
const enderecos = () => ({
  entrada: Deno.env.get('GOOGLE_AGENDA_ENTRADA_URL') ?? 'https://accounts.google.com/o/oauth2/v2/auth',
  token: Deno.env.get('GOOGLE_AGENDA_TOKEN_URL') ?? 'https://oauth2.googleapis.com/token',
  revogar: Deno.env.get('GOOGLE_AGENDA_REVOGAR_URL') ?? 'https://oauth2.googleapis.com/revoke',
  api: Deno.env.get('GOOGLE_AGENDA_API_URL') ?? 'https://www.googleapis.com/calendar/v3',
});

const LIMITE_MS = 10_000;

export class RecusaDoGoogle extends Error {
  constructor(
    readonly status: number,
    /** `invalid_grant`, `accessNotConfigured`, `rateLimitExceeded`… */
    readonly motivo: string,
    detalhe: string,
  ) {
    super(`Google ${status} ${motivo}: ${detalhe}`.slice(0, 400));
    this.name = 'RecusaDoGoogle';
  }
  /** A pessoa tirou o acesso, ou a chave venceu: só ligando de novo. */
  get semAcesso(): boolean {
    return this.motivo === 'invalid_grant';
  }
  /** Limite, queda ou token do minuto: tentar o resto agora só repete a recusa. */
  get passageira(): boolean {
    return this.status === 0 || this.status === 401 || this.status === 403 || this.status === 429 || this.status >= 500;
  }
}

async function pedir(url: string, opcoes: RequestInit): Promise<Record<string, unknown>> {
  let r: Response;
  try {
    r = await fetch(url, { ...opcoes, signal: AbortSignal.timeout(LIMITE_MS) });
  } catch (e) {
    throw new RecusaDoGoogle(0, 'sem_resposta', e instanceof Error ? e.message : String(e));
  }
  const texto = await r.text();
  let corpo: Record<string, unknown> = {};
  try {
    corpo = texto ? JSON.parse(texto) : {};
  } catch {
    // Página de erro do Google em HTML: o status basta.
  }
  if (r.ok) return corpo;
  // O OAuth responde {error: "invalid_grant"}; a agenda, {error: {message, errors: [{reason}]}}.
  const e = corpo.error as string | { message?: string; errors?: { reason?: string }[] } | undefined;
  const motivo = typeof e === 'string' ? e : (e?.errors?.[0]?.reason ?? 'recusado');
  const detalhe = typeof e === 'string' ? String(corpo.error_description ?? '') : (e?.message ?? '');
  throw new RecusaDoGoogle(r.status, motivo, detalhe);
}

// ---------------------------------------------------------------------------------------
// Ligar
// ---------------------------------------------------------------------------------------

const base64url = (b: Uint8Array): string =>
  btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function assinar(texto: string, chave: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(chave),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto))));
}

const VALIDADE_DO_PEDIDO_S = 15 * 60;

/**
 * Quem começou, assinado. A volta do Google pode chegar num navegador sem a sessão do CRM
 * (o app do iPhone abre o Google no Safari), então é este bilhete que diz de quem é. Só sai
 * para a própria pessoa logada, e vale 15 minutos.
 */
export async function criarEstado(pessoa: string, chave: string, agoraS: number): Promise<string> {
  const corpo = `${pessoa}.${agoraS + VALIDADE_DO_PEDIDO_S}`;
  return `${corpo}.${await assinar(corpo, chave)}`;
}

export async function lerEstado(estado: string | null, chave: string, agoraS: number): Promise<string | null> {
  const partes = (estado ?? '').split('.');
  if (partes.length !== 3) return null;
  const [pessoa, vence, assinatura] = partes;
  const certa = await assinar(`${pessoa}.${vence}`, chave);
  let difere = certa.length ^ assinatura.length;
  for (let i = 0; i < certa.length; i += 1) difere |= certa.charCodeAt(i) ^ (assinatura.charCodeAt(i) || 0);
  if (difere !== 0 || !(Number(vence) >= agoraS)) return null;
  return pessoa;
}

export async function enderecoDoConsentimento(pessoa: string, volta: string): Promise<string> {
  const [id, chave] = await Promise.all([
    segredo('google_agenda_client_id'),
    segredo('google_agenda_client_secret'),
  ]);
  const url = new URL(enderecos().entrada);
  url.search = new URLSearchParams({
    client_id: id,
    redirect_uri: volta,
    response_type: 'code',
    scope: ESCOPOS,
    access_type: 'offline',
    // `consent` é o que faz o Google mandar a chave de longa duração toda vez;
    // `select_account` deixa escolher a conta pessoal em vez da do trabalho.
    prompt: 'select_account consent',
    state: await criarEstado(pessoa, chave, Math.floor(Date.now() / 1000)),
  }).toString();
  return url.toString();
}

export async function pessoaDoEstado(estado: string | null): Promise<string | null> {
  return lerEstado(estado, await segredo('google_agenda_client_secret'), Math.floor(Date.now() / 1000));
}

/** O e-mail da conta escolhida. O id_token veio direto do Google por TLS: não se confere assinatura. */
export function emailDoIdToken(idToken: unknown): string | null {
  try {
    const meio = String(idToken).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { email } = JSON.parse(atob(meio)) as { email?: unknown };
    return typeof email === 'string' && email.includes('@') ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function pedirToken(campos: Record<string, string>): Promise<Record<string, unknown>> {
  const [id, chave] = await Promise.all([
    segredo('google_agenda_client_id'),
    segredo('google_agenda_client_secret'),
  ]);
  return pedir(enderecos().token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: chave, ...campos }).toString(),
  });
}

export type Ligacao = 'ligada' | 'sem_permissao' | 'falhou';

type Credencial = { chave: string; email: string; calendario: string };

/** A pessoa disse sim no Google: guarda a chave e deixa a agenda "Imova" pronta na conta dela. */
export async function ligar(pessoa: string, codigo: string, volta: string): Promise<Ligacao> {
  const t = await pedirToken({ grant_type: 'authorization_code', code: codigo, redirect_uri: volta });
  const acesso = String(t.access_token ?? '');
  const chave = String(t.refresh_token ?? '');
  const email = emailDoIdToken(t.id_token);
  // Na tela do Google dá para desmarcar a permissão e seguir assim mesmo.
  if (!String(t.scope ?? '').split(' ').includes(ESCOPO_DA_AGENDA)) return 'sem_permissao';
  if (!acesso || !chave || !email) {
    registrar('erro', { funcao: 'google-agenda', pessoa, faltou: { acesso: !acesso, chave: !chave, email: !email } });
    return 'falhou';
  }

  const antes = await rpcServico<Credencial | null>('google_agenda_credencial', { p_pessoa: pessoa });
  let calendario: string | null = null;
  if (antes?.email === email && (await agendaExiste(acesso, antes.calendario))) {
    calendario = antes.calendario;
  } else if (antes && antes.email !== email) {
    // Trocou de conta: a agenda antiga sai da outra. Se não der, ela só para de ser atualizada.
    await desfazerNoGoogle(antes).catch(() => undefined);
  }
  if (!calendario) {
    const nova = await naAgenda(acesso, 'POST', '/calendars', {
      summary: NOME_DA_AGENDA,
      description: 'Visitas e reuniões da Imova, copiadas do CRM.',
      timeZone: FUSO,
    });
    calendario = String(nova.id ?? '');
    if (!calendario) return 'falhou';
  }
  await rpcServico('google_agenda_guardar', {
    p_pessoa: pessoa,
    p_chave: chave,
    p_email: email,
    p_calendario: calendario,
  });
  return 'ligada';
}

// ---------------------------------------------------------------------------------------
// Desligar
// ---------------------------------------------------------------------------------------

/** Apaga a agenda "Imova" da conta e devolve a permissão. */
async function desfazerNoGoogle(c: Credencial): Promise<void> {
  const acesso = await acessoDe(c.chave);
  try {
    await naAgenda(acesso, 'DELETE', `/calendars/${encodeURIComponent(c.calendario)}`);
  } catch (e) {
    if (!naoExiste(e)) throw e;
  }
  await pedir(enderecos().revogar, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: c.chave }).toString(),
  }).catch((e) => registrar('aviso', { funcao: 'google-agenda', revogar: String(e) }));
}

/** `apagou` falso: a pessoa já tinha tirado o acesso, e a agenda "Imova" ficou lá. */
export async function desligar(pessoa: string): Promise<{ apagou: boolean }> {
  const c = await rpcServico<Credencial | null>('google_agenda_credencial', { p_pessoa: pessoa });
  let apagou = true;
  if (c) {
    try {
      await desfazerNoGoogle(c);
    } catch (e) {
      if (!(e instanceof RecusaDoGoogle) || !e.semAcesso) throw e;
      apagou = false;
    }
  }
  await rpcServico('google_agenda_esquecer', { p_pessoa: pessoa });
  return { apagou };
}

// ---------------------------------------------------------------------------------------
// Copiar
// ---------------------------------------------------------------------------------------

async function acessoDe(chave: string): Promise<string> {
  return String((await pedirToken({ grant_type: 'refresh_token', refresh_token: chave })).access_token ?? '');
}

function naAgenda(
  acesso: string,
  metodo: string,
  caminho: string,
  corpo?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return pedir(`${enderecos().api}${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${acesso}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
}

const naoExiste = (e: unknown): boolean =>
  e instanceof RecusaDoGoogle && (e.status === 404 || e.status === 410);

async function agendaExiste(acesso: string, calendario: string): Promise<boolean> {
  try {
    await naAgenda(acesso, 'GET', `/calendars/${encodeURIComponent(calendario)}`);
    return true;
  } catch (e) {
    if (naoExiste(e)) return false;
    throw e;
  }
}

export type ItemAGravar = {
  item_id: string;
  evento_id: string;
  marca: string;
  inicio: string;
  fim: string;
  da_pessoa: boolean;
  dia: string | null;
  ate: string | null;
  titulo: string;
  lugar: string | null;
  descricao: string;
};

/** O compromisso como evento do Google. O que é da própria pessoa ocupa a agenda e avisa 1 h antes. */
export function corpoDoEvento(i: ItemAGravar): Record<string, unknown> {
  const doDia = i.dia !== null && i.ate !== null;
  return {
    summary: i.titulo,
    description: i.descricao,
    location: i.lugar ?? '',
    start: doDia ? { date: i.dia } : { dateTime: i.inicio, timeZone: FUSO },
    end: doDia ? { date: i.ate } : { dateTime: i.fim, timeZone: FUSO },
    status: 'confirmed',
    transparency: i.da_pessoa && !doDia ? 'opaque' : 'transparent',
    reminders: {
      useDefault: false,
      overrides: i.da_pessoa && !doDia ? [{ method: 'popup', minutes: 60 }] : [],
    },
  };
}

type Trabalho = {
  pessoa: string;
  chave: string;
  calendario: string;
  gravar: ItemAGravar[];
  apagar: { item_id: string; evento_id: string }[];
};

async function gravar(acesso: string, eventos: string, i: ItemAGravar): Promise<void> {
  const corpo = corpoDoEvento(i);
  try {
    await naAgenda(acesso, 'POST', `${eventos}?sendUpdates=none`, { id: i.evento_id, ...corpo });
  } catch (e) {
    if (!(e instanceof RecusaDoGoogle) || e.status !== 409) throw e;
    await naAgenda(acesso, 'PUT', `${eventos}/${i.evento_id}?sendUpdates=none`, corpo);
  }
}

async function copiarPara(t: Trabalho): Promise<{ gravados: number; apagados: number; falhas: number }> {
  const gravados: { item_id: string; marca: string; fim: string }[] = [];
  const apagados: string[] = [];
  const falhas: { item_id: string; fim?: string; erro: string }[] = [];
  let erroGeral: string | null = null;
  let parada: string | null = null;

  /** Devolve falso quando não adianta seguir com esta pessoa agora. */
  const anotar = (e: unknown, item: { item_id: string; fim?: string }): boolean => {
    if (!(e instanceof RecusaDoGoogle)) throw e;
    if (e.passageira) {
      erroGeral = e.message;
      return false;
    }
    falhas.push({ item_id: item.item_id, fim: item.fim, erro: e.message });
    return true;
  };

  try {
    const acesso = await acessoDe(t.chave);
    const eventos = `/calendars/${encodeURIComponent(t.calendario)}/events`;
    for (const i of t.gravar) {
      try {
        await gravar(acesso, eventos, i);
        gravados.push({ item_id: i.item_id, marca: i.marca, fim: i.fim });
      } catch (e) {
        if (naoExiste(e)) {
          // Gravar só dá 404 quando a agenda inteira sumiu: a pessoa a apagou no Google.
          parada = 'agenda_apagada';
          break;
        }
        if (!anotar(e, i)) break;
      }
    }
    if (!erroGeral && !parada) {
      for (const a of t.apagar) {
        try {
          await naAgenda(acesso, 'DELETE', `${eventos}/${a.evento_id}?sendUpdates=none`);
          apagados.push(a.item_id);
        } catch (e) {
          if (naoExiste(e)) apagados.push(a.item_id);
          else if (!anotar(e, a)) break;
        }
      }
    }
  } catch (e) {
    if (!(e instanceof RecusaDoGoogle)) throw e;
    if (e.semAcesso) parada = 'acesso_revogado';
    erroGeral = e.message;
  }

  await rpcServico('google_agenda_resultado', {
    p_pessoa: t.pessoa,
    p_calendario: t.calendario,
    p_gravados: gravados,
    p_apagados: apagados,
    p_falhas: falhas,
    p_erro: erroGeral,
    p_parada: parada,
  });
  if (erroGeral || parada || falhas.length > 0) {
    registrar('aviso', {
      funcao: 'google-agenda-rotina',
      pessoa: t.pessoa,
      parada,
      erro: erroGeral ?? falhas[0]?.erro,
      falhas: falhas.length,
    });
  }
  return { gravados: gravados.length, apagados: apagados.length, falhas: falhas.length + (erroGeral ? 1 : 0) };
}

/** Uma passada: a de todo mundo, ou só a de quem acabou de ligar. */
export async function copiar(pessoa: string | null = null): Promise<{ gravados: number; apagados: number; falhas: number }> {
  const trabalhos = await rpcServico<Trabalho[]>('google_agenda_pendencias', { p_pessoa: pessoa });
  const feitos = await Promise.allSettled(trabalhos.map(copiarPara));
  const soma = { gravados: 0, apagados: 0, falhas: 0 };
  for (const f of feitos) {
    if (f.status === 'fulfilled') {
      soma.gravados += f.value.gravados;
      soma.apagados += f.value.apagados;
      soma.falhas += f.value.falhas;
    } else {
      soma.falhas += 1;
      registrar('erro', { funcao: 'google-agenda-rotina', interno: String(f.reason) });
    }
  }
  return soma;
}
