// =============================================================================
// TRIADE — o que a Meta manda do direct, traduzido para o que o banco entende.
//
// Função pura, sem rede e sem banco: entra o JSON do webhook (`object: instagram`),
// sai a lista que `public.ig_webhook_receber` aplica. O direct NÃO vem no formato do
// WhatsApp (`changes[].value.messages[]`): vem em `entry[].messaging[]`, com
// `sender` e `recipient`.
//
// QUEM É A PESSOA. `entry.id` é a nossa conta. Na mensagem do cliente ele é o
// `sender`; no eco (a equipe respondeu pelo Instagram, ou o CRM mandou) ele é o
// `recipient`. A pessoa é sempre o lado que não é a nossa conta.
//
// NADA SE PERDE EM SILÊNCIO. Tipo de anexo que não conhecemos vira `outro`, com o
// aviso cru junto, e a tela diz "abra no Instagram". A documentação da Meta não
// mostra exemplo de todos os tipos (28/12/2026).
// =============================================================================

export type Parte = {
  tipo: 'texto' | 'imagem' | 'video' | 'audio' | 'arquivo' | 'story' | 'publicacao' | 'outro';
  /** O arquivo a copiar para o nosso balde. Vence em poucos dias. */
  url?: string;
  /** O endereço para abrir no Instagram. */
  link?: string;
};

export type ItemDoDirect = {
  tipo: 'mensagem' | 'reacao' | 'edicao' | 'apagada' | 'leitura';
  conta: string;
  pessoa: string;
  /** Milissegundos de época. */
  em: number;
  mid?: string;
  /** Saiu da nossa conta (eco). */
  nosso?: boolean;
  texto?: string;
  emoji?: string;
  partes?: Parte[];
  responde_a_mid?: string;
  resposta_a_story?: boolean;
  anuncio?: Record<string, unknown>;
  bruto?: unknown;
};

export type Extracao = { itens: ItemDoDirect[]; ignorados: string[] };

type Objeto = Record<string, unknown>;

function objeto(v: unknown): Objeto | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Objeto) : null;
}
function lista(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function texto(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' && v !== '' ? v : null;
}
function endereco(v: unknown): string | undefined {
  const t = texto(v);
  return t !== null && /^https:\/\//i.test(t) ? t : undefined;
}

/** A Meta manda em milissegundos; se vier em segundos, converte. */
export function emMilissegundos(...valores: unknown[]): number {
  for (const v of valores) {
    const n = typeof v === 'string' ? Number(v) : v;
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) {
      return n < 100_000_000_000 ? Math.floor(n * 1000) : Math.floor(n);
    }
  }
  return Date.now();
}

const ARQUIVOS: Record<string, Parte['tipo']> = {
  image: 'imagem',
  media: 'imagem',
  video: 'video',
  audio: 'audio',
  file: 'arquivo',
};
const STORIES = new Set(['story_mention', 'story', 'ig_story']);
const PUBLICACOES = new Set(['share', 'ig_post', 'ig_reel', 'reel', 'post', 'media_share']);

function parteDoAnexo(bruto: unknown): Parte {
  const anexo = objeto(bruto);
  const tipo = texto(anexo?.type) ?? '';
  const url = endereco(objeto(anexo?.payload)?.url);
  if (tipo in ARQUIVOS) return { tipo: ARQUIVOS[tipo], ...(url ? { url } : {}) };
  // Story some em 24 h: guarda o endereço, sem copiar o arquivo de outra pessoa.
  if (STORIES.has(tipo)) return { tipo: 'story', ...(url ? { link: url } : {}) };
  if (PUBLICACOES.has(tipo)) return { tipo: 'publicacao', ...(url ? { link: url } : {}) };
  return { tipo: 'outro', ...(url ? { link: url } : {}) };
}

function itemDaMensagem(
  base: { conta: string; pessoa: string; em: number },
  mensagem: Objeto,
  evento: Objeto,
  nosso: boolean,
): ItemDoDirect | null {
  const mid = texto(mensagem.mid);
  if (mid === null) return null;
  if (mensagem.is_deleted === true) return { tipo: 'apagada', ...base, mid };

  const corpo = texto(mensagem.text);
  const anexos = lista(mensagem.attachments).map(parteDoAnexo);
  const resposta = objeto(mensagem.reply_to);
  const story = objeto(resposta?.story);
  const referral = objeto(mensagem.referral) ?? objeto(evento.referral);
  const semNada = corpo === null && anexos.length === 0;

  const partes: Parte[] = anexos.length > 0 ? anexos : [{ tipo: semNada ? 'outro' : 'texto' }];
  const linkDoStory = endereco(story?.url);
  if (story && linkDoStory && partes[0].link === undefined) {
    partes[0] = { ...partes[0], link: linkDoStory };
  }
  return {
    tipo: 'mensagem',
    ...base,
    mid,
    nosso,
    ...(corpo !== null ? { texto: corpo } : {}),
    partes,
    ...(texto(resposta?.mid) ? { responde_a_mid: texto(resposta?.mid) as string } : {}),
    ...(story ? { resposta_a_story: true } : {}),
    ...(referral ? { anuncio: referral } : {}),
    ...(partes.some((p) => p.tipo === 'outro') ? { bruto: mensagem } : {}),
  };
}

export function extrairDoDirect(payload: unknown): Extracao {
  const itens: ItemDoDirect[] = [];
  const ignorados: string[] = [];
  const raiz = objeto(payload);
  if (!raiz) return { itens, ignorados: ['corpo_nao_e_objeto'] };
  if (texto(raiz.object) !== 'instagram') {
    return { itens, ignorados: [`object:${texto(raiz.object) ?? 'ausente'}`] };
  }

  for (const entradaBruta of lista(raiz.entry)) {
    const entrada = objeto(entradaBruta);
    const conta = texto(entrada?.id);
    if (!entrada || conta === null) {
      ignorados.push('entrada_sem_conta');
      continue;
    }
    // Comentário e menção chegam em `changes`: não são direct.
    for (const mudanca of lista(entrada.changes)) {
      ignorados.push(`changes:${texto(objeto(mudanca)?.field) ?? 'sem_campo'}`);
    }
    for (const eventoBruto of lista(entrada.messaging)) {
      const evento = objeto(eventoBruto);
      if (!evento) continue;
      const de = texto(objeto(evento.sender)?.id);
      const para = texto(objeto(evento.recipient)?.id);
      const mensagem = objeto(evento.message);
      const nosso: boolean = mensagem?.is_echo === true || de === conta;
      const pessoa: string | null = nosso ? para : de;
      if (pessoa === null || pessoa === conta) {
        // `is_self`: a conta escrevendo para ela mesma, no teste do painel da Meta.
        ignorados.push('sem_pessoa');
        continue;
      }
      const base = { conta, pessoa, em: emMilissegundos(evento.timestamp, entrada.time) };

      if (mensagem) {
        const item = itemDaMensagem(base, mensagem, evento, nosso);
        if (item) itens.push(item);
        else ignorados.push('mensagem_sem_mid');
        continue;
      }
      const reacao = objeto(evento.reaction);
      if (reacao && texto(reacao.mid)) {
        const tirou = texto(reacao.action) === 'unreact';
        itens.push({
          tipo: 'reacao',
          ...base,
          mid: texto(reacao.mid) as string,
          emoji: tirou ? '' : (texto(reacao.emoji) ?? '❤️'),
        });
        continue;
      }
      const edicao = objeto(evento.message_edit);
      if (edicao && texto(edicao.mid) && texto(edicao.text)) {
        itens.push({
          tipo: 'edicao',
          ...base,
          mid: texto(edicao.mid) as string,
          texto: texto(edicao.text) as string,
        });
        continue;
      }
      if (objeto(evento.read)) {
        itens.push({ tipo: 'leitura', ...base });
        continue;
      }
      // O toque num botão (pergunta frequente do Instagram) é uma mensagem da pessoa.
      const toque = objeto(evento.postback);
      if (toque && texto(toque.mid)) {
        itens.push({
          tipo: 'mensagem',
          ...base,
          mid: texto(toque.mid) as string,
          nosso: false,
          texto: texto(toque.title) ?? texto(toque.payload) ?? 'Tocou num botão',
          partes: [{ tipo: 'texto' }],
        });
        continue;
      }
      ignorados.push(
        `evento:${Object.keys(evento)
          .filter((k) => !['sender', 'recipient', 'timestamp'].includes(k))
          .join('+')}`,
      );
    }
  }
  return { itens, ignorados };
}
