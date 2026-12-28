// =============================================================================
// TRIADE — a conversa com a Meta sobre o direct do Instagram.
//
// "Instagram API with Instagram Login" (graph.instagram.com), a conta da própria
// empresa. É outro endereço, outra chave e outro app: nada aqui usa segredo ou
// número do WhatsApp.
//
// Segredos (ambiente ou Vault): `meta_ig_access_token` (vale 60 dias e se renova
// sozinha pela rotina), `meta_ig_app_secret` e `meta_ig_verify_token`.
// =============================================================================

import { registrar } from './http.ts';
import { rpcServico } from './postgrest.ts';
import { segredo } from './segredos.ts';

const URL_DA_META = (Deno.env.get('META_IG_GRAPH_URL') ?? 'https://graph.instagram.com').replace(/\/+$/, '');
const VERSAO = Deno.env.get('META_IG_API_VERSION') ?? 'v27.0';
const URL_BASE = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
const CHAVE_SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const TEMPO_MS = 15_000;
const BALDE = 'mensagens';
/** O teto da Meta para arquivo no direct é 25 MB. */
const TAMANHO_MAXIMO = 26 * 1024 * 1024;

export type RespostaDaMeta = { ok: boolean; status: number; corpo: Record<string, unknown> };

export async function pedirAoInstagram(
  caminho: string,
  opcoes: { metodo?: 'GET' | 'POST'; corpo?: unknown; semVersao?: boolean; token?: string } = {},
): Promise<RespostaDaMeta> {
  const token = (opcoes.token ?? (await segredo('meta_ig_access_token'))).trim();
  const base = opcoes.semVersao ? URL_DA_META : `${URL_DA_META}/${VERSAO}`;
  const r = await fetch(`${base}/${caminho}`, {
    method: opcoes.metodo ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opcoes.corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    signal: AbortSignal.timeout(TEMPO_MS),
  });
  let corpo: Record<string, unknown> = {};
  try {
    corpo = (await r.json()) as Record<string, unknown>;
  } catch {
    corpo = {};
  }
  return { ok: r.ok && corpo.error === undefined, status: r.status, corpo };
}

/** O código e a frase do erro da Meta, sem o token e sem o endereço. */
export function erroDaMeta(r: RespostaDaMeta): { codigo: number | null; frase: string } {
  const e = (r.corpo.error ?? {}) as { code?: unknown; message?: unknown };
  return {
    codigo: typeof e.code === 'number' ? e.code : null,
    frase: typeof e.message === 'string' ? e.message.slice(0, 300) : `HTTP ${r.status}`,
  };
}

/** Só busca arquivo em servidor da Meta, por https. */
export function eDaMeta(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.port !== '' || u.username !== '') return false;
    return ['fbcdn.net', 'cdninstagram.com', 'fbsbx.com'].some(
      (d) => u.hostname === d || u.hostname.endsWith(`.${d}`),
    );
  } catch {
    return false;
  }
}

/** Os tipos que o balde `mensagens` aceita, com a extensão. O resto vai como binário. */
const EXTENSOES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'application/pdf': 'pdf',
};
const APELIDOS: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
};

export function tipoDoArquivo(cabecalho: string | null, tipo: string): { mime: string; extensao: string } {
  let mime = (cabecalho ?? '').split(';')[0].trim().toLowerCase();
  mime = APELIDOS[mime] ?? mime;
  // O áudio do Instagram é um mp4 sem imagem, e o servidor às vezes o chama de vídeo.
  if (tipo === 'audio' && mime === 'video/mp4') mime = 'audio/mp4';
  const extensao = EXTENSOES[mime];
  return extensao ? { mime, extensao } : { mime: 'application/octet-stream', extensao: 'bin' };
}

type Pendencias = {
  conferir_conta: boolean;
  renovar_token: boolean;
  perfis: { conversa_id: string; igsid: string }[];
  midias: { mensagem_id: string; conversa_id: string; url: string; tipo: string }[];
  apagar: { mensagem_id: string; caminho: string }[];
};

/**
 * `messages` é o que importa; os outros, a documentação cita com nomes diferentes em
 * páginas diferentes. Cada um é tentado sozinho: o que a Meta recusar fica de fora.
 */
const CAMPOS_OPCIONAIS = [
  'message_echoes',
  'message_reactions',
  'messaging_reactions',
  'messaging_seen',
  'messaging_postbacks',
  'messaging_referral',
  'message_edit',
];

async function assinarCampos(conta: string): Promise<{ campos: string[]; erro: string | null }> {
  const pedir = (campos: string[]) =>
    pedirAoInstagram(`${conta}/subscribed_apps?subscribed_fields=${campos.join(',')}`, { metodo: 'POST' });
  const primeiro = await pedir(['messages']);
  if (!primeiro.ok) return { campos: [], erro: erroDaMeta(primeiro).frase };
  let aceitos = ['messages'];
  for (const campo of CAMPOS_OPCIONAIS) {
    const r = await pedir([...aceitos, campo]);
    if (r.ok) aceitos = [...aceitos, campo];
  }
  // A última tentativa pode ter sido recusada: deixa valendo a lista que passou.
  const fim = await pedir(aceitos);
  return { campos: aceitos, erro: fim.ok ? null : erroDaMeta(fim).frase };
}

async function conferirConta(): Promise<void> {
  const r = await pedirAoInstagram('me?fields=user_id,username,name');
  const id = r.ok ? String(r.corpo.user_id ?? r.corpo.id ?? '') : '';
  if (id === '') {
    await rpcServico('ig_conta_gravar', {
      p_id: null,
      p_username: null,
      p_nome: null,
      p_campos: null,
      p_erro: erroDaMeta(r).frase,
    });
    return;
  }
  const { campos, erro } = await assinarCampos(id);
  await rpcServico('ig_conta_gravar', {
    p_id: id,
    p_username: typeof r.corpo.username === 'string' ? r.corpo.username : null,
    p_nome: typeof r.corpo.name === 'string' ? r.corpo.name : null,
    p_campos: campos,
    p_erro: erro,
  });
}

async function renovarToken(): Promise<void> {
  const token = (await segredo('meta_ig_access_token')).trim();
  const r = await pedirAoInstagram(
    `refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`,
    { semVersao: true, token },
  );
  const novo = r.corpo.access_token;
  const vale = Number(r.corpo.expires_in);
  if (!r.ok || typeof novo !== 'string' || !(vale > 0)) {
    await rpcServico('ig_conta_gravar', {
      p_id: null,
      p_username: null,
      p_nome: null,
      p_campos: null,
      p_erro: `A chave não renovou: ${erroDaMeta(r).frase}`,
    });
    return;
  }
  await rpcServico('ig_token_gravar', { p_token: novo, p_vale_segundos: Math.floor(vale) });
}

async function lerPerfil(p: { conversa_id: string; igsid: string }): Promise<void> {
  const r = await pedirAoInstagram(`${encodeURIComponent(p.igsid)}?fields=name,username`);
  if (!r.ok) registrar('aviso', { ig: 'perfil', conversa: p.conversa_id, codigo: erroDaMeta(r).codigo });
  await rpcServico('ig_perfil_gravar', {
    p_conversa: p.conversa_id,
    p_nome: r.ok && typeof r.corpo.name === 'string' ? r.corpo.name : null,
    p_username: r.ok && typeof r.corpo.username === 'string' ? r.corpo.username : null,
  });
}

function noBalde(caminho: string): string {
  return `${URL_BASE}/storage/v1/object/${BALDE}/${caminho}`;
}

async function copiarMidia(m: Pendencias['midias'][number]): Promise<void> {
  let caminho = '';
  let mime = '';
  try {
    if (!eDaMeta(m.url)) throw new Error('endereco_fora_da_meta');
    // Sem a nossa chave: o endereço já vem assinado, e chave não viaja para CDN.
    const r = await fetch(m.url, { signal: AbortSignal.timeout(TEMPO_MS) });
    if (!r.ok || !eDaMeta(r.url || m.url)) throw new Error(`http_${r.status}`);
    if (Number(r.headers.get('content-length') ?? '0') > TAMANHO_MAXIMO) throw new Error('grande_demais');
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > TAMANHO_MAXIMO) throw new Error('tamanho');
    const tipo = tipoDoArquivo(r.headers.get('content-type'), m.tipo);
    const destino = `instagram/${m.conversa_id}/${m.mensagem_id}.${tipo.extensao}`;
    const subida = await fetch(noBalde(destino), {
      method: 'POST',
      headers: {
        apikey: CHAVE_SERVICO,
        Authorization: `Bearer ${CHAVE_SERVICO}`,
        'Content-Type': tipo.mime,
        'x-upsert': 'true',
      },
      body: bytes,
      signal: AbortSignal.timeout(TEMPO_MS),
    });
    if (!subida.ok) throw new Error(`balde_${subida.status}`);
    await subida.body?.cancel();
    caminho = destino;
    mime = tipo.mime;
  } catch (e) {
    registrar('aviso', { ig: 'midia', mensagem: m.mensagem_id, motivo: e instanceof Error ? e.message : 'erro' });
  }
  await rpcServico('ig_midia_gravar', { p_mensagem: m.mensagem_id, p_caminho: caminho, p_mime: mime });
}

async function apagarArquivo(a: { mensagem_id: string; caminho: string }): Promise<void> {
  const r = await fetch(noBalde(a.caminho), {
    method: 'DELETE',
    headers: { apikey: CHAVE_SERVICO, Authorization: `Bearer ${CHAVE_SERVICO}` },
    signal: AbortSignal.timeout(TEMPO_MS),
  });
  await r.body?.cancel();
  // 400/404: já não estava lá.
  if (r.ok || r.status === 404 || r.status === 400) {
    await rpcServico('ig_midia_apagada', { p_mensagem: a.mensagem_id });
  }
}

/**
 * Faz o que estiver pendente. O banco diz o quê; repetir não faz nada de novo, por
 * isso a função que chama não precisa de segredo de quem cutuca.
 */
export async function resolverPendencias(): Promise<Record<string, number>> {
  const p = await rpcServico<Pendencias>('ig_pendencias');
  const tarefas: [string, () => Promise<void>][] = [];
  if (p.conferir_conta) tarefas.push(['conta', conferirConta]);
  if (p.renovar_token) tarefas.push(['token', renovarToken]);
  for (const x of p.perfis) tarefas.push(['perfis', () => lerPerfil(x)]);
  for (const x of p.midias) tarefas.push(['midias', () => copiarMidia(x)]);
  for (const x of p.apagar) tarefas.push(['apagadas', () => apagarArquivo(x)]);

  const feitas: Record<string, number> = {};
  // Uma por vez: são poucas, e a memória da função não segura cinco vídeos juntos.
  for (const [nome, fazer] of tarefas) {
    try {
      await fazer();
      feitas[nome] = (feitas[nome] ?? 0) + 1;
    } catch (e) {
      registrar('erro', { ig: nome, motivo: e instanceof Error ? e.message.slice(0, 200) : 'erro' });
    }
  }
  return feitas;
}
