/**
 * O Google Agenda de cada pessoa da equipe (30/12/2026, só na Imova).
 *
 * A pessoa diz o e-mail na Agenda do CRM. Este robô cria no Google uma agenda
 * "Imova", compartilha SÓ PARA LER com esse e-mail e mantém nela as visitas e
 * reuniões. É cópia de ida: nada do Google volta para o CRM (ADR-15).
 *
 * POR QUE A CONTA DE SERVIÇO, E NÃO O LOGIN DE CADA UM: autorizar conta por
 * conta exige um acesso criado no Google Cloud, que só abre com verificação em
 * duas etapas (recusada pelo dono em 29/12). A conta de serviço já existe, por
 * causa do espelho "Ocupado" (`sincronizar.ts`), e não vence.
 *
 * O banco decide (ADR-03); aqui só se executa e se responde. Nenhum evento tem
 * convidado: o cliente nunca recebe nada.
 *
 * RODA AO LADO DO WHATSAPP, NUNCA NA FRENTE: `talvezRodar` não é esperada pelo
 * laço, só uma passada anda por vez, cada pedido tem prazo e nada lança.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  ClienteDoGoogleAgenda,
  ESCOPO_DE_AGENDAS,
  lerCredencial,
  type ResultadoNoGoogle,
} from './google-agenda';
import type { Logger } from '../lib/log';

export const NOME_DA_AGENDA = 'Imova';
const FUSO = 'America/Fortaleza';
const LOTE = 20;
const INTERVALO_MS = 15_000;
/** Banco sem as funções (migração ainda não publicada): espera antes de perguntar de novo. */
const ESPERA_SEM_FUNCOES_MS = 30 * 60_000;
const PRAZO_DO_PEDIDO_MS = 10_000;

export interface ItemAGravar {
  item_id: string;
  evento_id: string;
  marca: string;
  inicio: string;
  fim: string;
  /** Dia inteiro (a visita sem hora combinada): AAAA-MM-DD, com `ate` no dia seguinte. */
  dia: string | null;
  ate: string | null;
  titulo: string;
  lugar: string | null;
  descricao: string;
}

interface Pendencias {
  criar: { pessoa: string; email: string }[];
  copiar: {
    pessoa: string;
    calendario: string;
    gravar: ItemAGravar[];
    apagar: { item_id: string; evento_id: string }[];
  }[];
  apagar: string[];
}

export function corpoDoCompromisso(i: ItemAGravar): Record<string, unknown> {
  const diaInteiro = i.dia !== null && i.ate !== null;
  return {
    summary: i.titulo,
    description: i.descricao,
    location: i.lugar ?? '',
    start: diaInteiro ? { date: i.dia } : { dateTime: i.inicio, timeZone: FUSO },
    end: diaInteiro ? { date: i.ate } : { dateTime: i.fim, timeZone: FUSO },
    status: 'confirmed',
    transparency: diaInteiro ? 'transparent' : 'opaque',
    reminders: { useDefault: false, overrides: [] },
  };
}

const foi = (status: number): boolean => status >= 200 && status < 300;
const naoExiste = (status: number): boolean => status === 404 || status === 410;
/** Limite, queda ou token do minuto: insistir nos outros itens agora só repete a recusa. */
const passageira = (r: ResultadoNoGoogle): boolean =>
  !r.ok && (r.transitorio || r.erro.startsWith('Google 403'));

export interface GooglePessoal {
  readonly ligado: boolean;
  /** Começa uma passada, se for hora e não houver outra andando. Não espera. */
  talvezRodar(): void;
  /** Uma passada inteira. Nunca lança. */
  rodar(): Promise<{ criadas: number; gravados: number; apagados: number; falhas: number }>;
}

export function criarGooglePessoal(opcoes: {
  cliente: SupabaseClient;
  logger: Logger;
  credencialGoogle?: string;
  buscar?: typeof fetch;
  apiDoGoogle?: string;
}): GooglePessoal {
  const { cliente, logger } = opcoes;
  const buscar = opcoes.buscar ?? fetch;

  let google: ClienteDoGoogleAgenda | null = null;
  if (opcoes.credencialGoogle) {
    try {
      google = new ClienteDoGoogleAgenda({
        credencial: lerCredencial(opcoes.credencialGoogle),
        escopo: ESCOPO_DE_AGENDAS,
        buscar: (url, init) =>
          buscar(url, { ...init, signal: AbortSignal.timeout(PRAZO_DO_PEDIDO_MS) }),
        api: opcoes.apiDoGoogle,
      });
    } catch {
      // `sincronizar.ts` já disse no log que a chave está torta.
    }
  }

  let esperarAte = 0;
  let andando = false;

  async function rpc<T>(nome: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await cliente.rpc(nome, args);
    if (error) throw new Error(`${nome}: ${error.message}`);
    return data as T;
  }

  /** Cria a agenda e compartilha. Sem o compartilhamento ela não serve: sai de novo. */
  async function criar(g: ClienteDoGoogleAgenda, pessoa: string, email: string): Promise<boolean> {
    const nova = await g.chamar('POST', '/calendars', {
      summary: NOME_DA_AGENDA,
      description: 'Visitas e reuniões da Imova, copiadas do CRM.',
      timeZone: FUSO,
    });
    const id = typeof nova.dados.id === 'string' ? nova.dados.id : '';
    let erro = foi(nova.status) && id ? null : `Google ${nova.status}: ${nova.erro}`;
    if (!erro) {
      // O Google manda à pessoa o e-mail com o link de "Adicionar".
      const regra = await g
        .chamar('POST', `/calendars/${encodeURIComponent(id)}/acl?sendNotifications=true`, {
          role: 'reader',
          scope: { type: 'user', value: email },
        })
        .catch((e: Error) => ({ status: 0, erro: e.message }));
      if (!foi(regra.status)) {
        erro = `Google ${regra.status}: ${regra.erro}`;
        await apagarAgenda(g, id).catch(() => undefined);
      }
    }
    if (erro) {
      logger.warn('não deu para criar a agenda no Google', { pessoa, erro });
      await rpc('google_agenda_resultado', {
        p_pessoa: pessoa,
        p_calendario: null,
        p_erro: erro,
      });
      return false;
    }
    await rpc('google_agenda_criada', { p_pessoa: pessoa, p_email: email, p_calendario: id });
    logger.info('agenda criada e compartilhada no Google', { pessoa });
    return true;
  }

  async function apagarAgenda(g: ClienteDoGoogleAgenda, id: string): Promise<string | null> {
    const r = await g.chamar('DELETE', `/calendars/${encodeURIComponent(id)}`);
    return foi(r.status) || naoExiste(r.status) ? null : `Google ${r.status}: ${r.erro}`;
  }

  async function copiar(
    g: ClienteDoGoogleAgenda,
    t: Pendencias['copiar'][number],
  ): Promise<{ gravados: number; apagados: number; falhas: number }> {
    const gravados: { item_id: string; marca: string; fim: string }[] = [];
    const apagados: string[] = [];
    const falhas: { item_id: string; fim?: string; erro: string }[] = [];
    let erro: string | null = null;
    let sumiu = false;

    for (const i of t.gravar) {
      const r = await g.gravarCorpo(t.calendario, i.evento_id, corpoDoCompromisso(i), 'PUT');
      if (r.ok) {
        gravados.push({ item_id: i.item_id, marca: i.marca, fim: i.fim });
      } else if (r.erro.startsWith('Google 404')) {
        // Gravar só dá 404 quando a agenda inteira sumiu: a próxima passada cria outra.
        sumiu = true;
        erro = r.erro;
        break;
      } else if (passageira(r)) {
        erro = r.erro;
        break;
      } else {
        falhas.push({ item_id: i.item_id, fim: i.fim, erro: r.erro });
      }
    }
    if (!erro) {
      for (const a of t.apagar) {
        const r = await g.apagar(t.calendario, a.evento_id);
        if (r.ok) apagados.push(a.item_id);
        else if (passageira(r)) {
          erro = r.erro;
          break;
        } else falhas.push({ item_id: a.item_id, erro: r.erro });
      }
    }

    await rpc('google_agenda_resultado', {
      p_pessoa: t.pessoa,
      p_calendario: t.calendario,
      p_gravados: gravados,
      p_apagados: apagados,
      p_falhas: falhas,
      p_erro: erro,
      p_sumiu: sumiu,
    });
    if (erro || falhas.length > 0) {
      logger.warn('o Google recusou parte da cópia da agenda', {
        pessoa: t.pessoa,
        erro: erro ?? falhas[0]?.erro,
        falhas: falhas.length,
      });
    }
    return {
      gravados: gravados.length,
      apagados: apagados.length,
      falhas: falhas.length + (erro ? 1 : 0),
    };
  }

  async function rodar(): ReturnType<GooglePessoal['rodar']> {
    const soma = { criadas: 0, gravados: 0, apagados: 0, falhas: 0 };
    if (!google) return soma;
    /** Uma pessoa com problema não segura as outras. */
    const tentar = async (oQue: string, fazer: () => Promise<void>): Promise<void> => {
      try {
        await fazer();
      } catch (e) {
        soma.falhas += 1;
        logger.error(`a passada do Google de cada um falhou (${oQue})`, {
          erro: (e as Error).message,
        });
      }
    };
    const g = google;
    try {
      const p = await rpc<Pendencias | null>('google_agenda_pendencias', { p_limite: LOTE });
      for (const c of p?.criar ?? []) {
        await tentar('criar', async () => {
          // Queda no meio (rede, prazo) também conta como tentativa, para o banco espaçar.
          const criou = await criar(g, c.pessoa, c.email).catch(async (e: Error) => {
            await rpc('google_agenda_resultado', {
              p_pessoa: c.pessoa,
              p_calendario: null,
              p_erro: e.message,
            });
            return false;
          });
          if (criou) soma.criadas += 1;
          else soma.falhas += 1;
        });
      }
      for (const t of p?.copiar ?? []) {
        await tentar('copiar', async () => {
          const r = await copiar(g, t);
          soma.gravados += r.gravados;
          soma.apagados += r.apagados;
          soma.falhas += r.falhas;
        });
      }
      for (const id of p?.apagar ?? []) {
        await tentar('apagar a agenda', async () => {
          const erro = await apagarAgenda(g, id).catch((e: Error) => e.message);
          await rpc('google_agenda_apagada', { p_calendario: id, p_erro: erro });
          if (erro) soma.falhas += 1;
          else soma.apagados += 1;
        });
      }
    } catch (e) {
      const mensagem = (e as Error).message;
      if (/could not find the function|function .* does not exist|PGRST202/i.test(mensagem)) {
        esperarAte = Date.now() + ESPERA_SEM_FUNCOES_MS;
        logger.info('o banco não tem o Google de cada um; pergunto de novo em 30 min');
      } else {
        soma.falhas += 1;
        logger.error('a passada do Google de cada um falhou', { erro: mensagem });
      }
    }
    return soma;
  }

  return {
    ligado: google !== null,
    rodar,
    talvezRodar() {
      if (!google || andando || Date.now() < esperarAte) return;
      andando = true;
      esperarAte = Date.now() + INTERVALO_MS;
      void rodar().finally(() => {
        andando = false;
      });
    },
  };
}
