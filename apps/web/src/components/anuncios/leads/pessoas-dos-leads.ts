/**
 * Uma linha por pessoa na aba de Leads (08/12/2026), só na Imova.
 *
 * Pedido do dono: "sempre que algum lead entrar em contato conosco,
 * independente do canal, as informações dele ficam centralizadas no CRM, e fica
 * registrado que ele entrou em contato por outro canal (OLX, Viva Real...)".
 *
 * A prova foi a Bia (07/12/2026, 20h04 a 20h06, SA0012_IMOVA): tocou no
 * WhatsApp, escreveu no chat da OLX ("Ainda está disponível?"), viu o telefone
 * e mandou mensagem no WhatsApp. Os quatro avisos chegaram, mas a lista
 * mostrava quatro linhas soltas, todas com o nome e o número da ficha
 * ("Keliane", outro nome que o Grupo OLX mandou com o mesmo e-mail), e a do
 * chat dizia "Chegou pelo WhatsApp". Quem procurava a Bia não achava.
 *
 * Aqui os contatos da mesma pessoa viram um só: a mesma ficha, o mesmo número
 * (quando se lê o número inteiro) ou o mesmo e-mail. A linha diz todos os
 * caminhos por onde ela falou, os nomes que deu em cada um e os números; a
 * situação é a que pede mais atenção (sem resposta antes de em atendimento,
 * antes de respondido), e o "sem resposta" de antes da última resposta do time
 * já conta como respondido. A ficha do lead mostra cada contato, um por um.
 * Duas fichas diferentes nunca se juntam (10/12/2026).
 *
 * Puro: sem React, sem Supabase. Testado em `pessoas-dos-leads.test.ts`.
 */
import {
  chegouEm,
  codigoDoAnuncioDoLead,
  comoChegouOLead,
  ehLeadDoWhatsapp,
  ehPortal,
  estaNoGrupo,
  horaDoContato,
  jeitoDeChegar,
  mensagemDaLinha,
  normalizarBusca,
  tiposDoLead,
  type ChegouPor,
  type FiltrosDosLeads,
  type GrupoDoLead,
  type LeadDoPortal,
  type Portal,
  foraDeTodos,
  type SituacaoDoLead,
} from './leads-rotulos';

/** Um caminho por onde a pessoa escreveu: o chat da OLX, o WhatsApp... */
export type CanalDaPessoa = {
  /** O WhatsApp é um só, tenha vindo do texto do portal ou do clique. */
  jeito: Exclude<ChegouPor, 'whatsapp_do_portal'>;
  portal: Portal | null;
  /** "Chegou pelo chat da OLX", "Chegou pelo WhatsApp"... */
  rotulo: string;
  /** O primeiro contato por esse caminho. */
  em: string;
};

/** Outro nome que a pessoa deu, e onde: "No WhatsApp: Beatriz", "No portal: Bia". */
export type OutroNome = { nome: string; onde: string };

/** Um número da pessoa, e de qual contato ele veio (o revelar do SDR é por contato). */
export type TelefoneDaPessoa = {
  numero: string;
  mascarado: boolean;
  /** O contato de onde veio o número; null quando é o da ficha. */
  leadId: string | null;
  organizationId: string | null;
  /** "Da ficha", "No portal", "No WhatsApp". */
  onde: string;
};

export type PessoaDosLeads = {
  /** A chave da linha: o id do primeiro contato. */
  chave: string;
  /** O contato que a linha representa: o que pede mais atenção (é o que a ficha abre). */
  principal: LeadDoPortal;
  /**
   * 10/12/2026: o principal como a linha mostra, com a situação da PESSOA e a
   * resposta do time por qualquer contato (a Bia respondida no WhatsApp não fica
   * "sem resposta" pelo chat da OLX). Só para mostrar: as ações usam o contato.
   */
  linha: LeadDoPortal;
  /** Todos os contatos da pessoa, do mais antigo ao mais novo. */
  leads: LeadDoPortal[];
  /** Mandou mensagem por algum caminho, ou só clicou. */
  grupo: GrupoDoLead;
  situacao: SituacaoDoLead;
  /** O primeiro contato da pessoa (o "desde" da ficha). */
  chegouEm: string;
  /** 10/12/2026: o contato mais recente (a coluna "Chegou" e a ordem da lista): quem volta sobe. */
  ultimoEm: string;
  /** O nome da ficha (ou o do portal, sem ficha) do contato principal. */
  nome: string | null;
  outrosNomes: OutroNome[];
  telefones: TelefoneDaPessoa[];
  /** Os caminhos por onde escreveu, na ordem em que escreveu. */
  canais: CanalDaPessoa[];
  /** Os anúncios dos contatos, sem repetir, na ordem em que apareceram. */
  codigos: string[];
  /** A temperatura mais quente dos contatos. */
  temperatura: string | null;
  /** A primeira resposta do time, em qualquer contato. */
  respondidoEm: string | null;
  /** A primeira mensagem da pessoa, por qualquer caminho, e por onde veio. */
  primeiraMensagem: { texto: string; midia: boolean; canal: string | null } | null;
};

// ---------------------------------------------------------------------------
// Juntar
// ---------------------------------------------------------------------------

/** O número inteiro, só dígitos e o "+": o mascarado não serve para juntar. */
function numeroInteiro(numero: string | null | undefined, mascarado: boolean): string | null {
  if (!numero || mascarado || numero.includes('*')) return null;
  const limpo = numero.replace(/[^\d+]/g, '');
  return limpo.length >= 10 ? limpo : null;
}

/** O que identifica a pessoa num contato: a ficha, o número, o e-mail. */
function chavesDoLead(lead: LeadDoPortal): string[] {
  const chaves: string[] = [];
  if (lead.organization_id) chaves.push(`ficha:${lead.organization_id}`);
  const daFicha = numeroInteiro(lead.phone_e164, Boolean(lead.phone_is_masked));
  if (daFicha) chaves.push(`tel:${daFicha}`);
  const doPortal = numeroInteiro(lead.telefone_no_portal, Boolean(lead.phone_is_masked));
  if (doPortal) chaves.push(`tel:${doPortal}`);
  const email = (lead.email ?? '').trim().toLowerCase();
  if (email.includes('@')) chaves.push(`email:${email}`);
  return chaves;
}

/**
 * Quem pede mais atenção vem primeiro: sem resposta, em atendimento, respondido,
 * sem retorno (o antigo que ninguém vai chamar), descartado.
 */
const PESO_DA_SITUACAO: Record<SituacaoDoLead, number> = {
  novo: 0,
  em_atendimento: 1,
  respondido: 2,
  sem_retorno: 3,
  descartado: 4,
};

const PESO_DA_TEMPERATURA: Record<string, number> = { alta: 3, media: 2, média: 2, baixa: 1 };

function pesoDaTemperatura(valor: string | null): number {
  return valor ? (PESO_DA_TEMPERATURA[valor.trim().toLowerCase()] ?? 0) : -1;
}

/**
 * Junta os contatos da mesma pessoa. Dois contatos são da mesma pessoa quando
 * têm a mesma ficha, o mesmo número inteiro ou o mesmo e-mail, direto ou por
 * outro contato (o chat com o e-mail X e o clique com o e-mail X e o número Y
 * puxam a conversa do número Y). Os mais recentes primeiro, pelo primeiro
 * contato de cada pessoa.
 */
export function agruparPorPessoa(leads: readonly LeadDoPortal[]): PessoaDosLeads[] {
  const pai = leads.map((_, i) => i);
  const raiz = (i: number): number => {
    while (pai[i] !== i) {
      pai[i] = pai[pai[i]!]!;
      i = pai[i]!;
    }
    return i;
  };
  // 10/12/2026: duas fichas diferentes nunca viram uma pessoa só, nem por um
  // contato no meio (o telefone dela num, o e-mail dele no outro): descartar e
  // assumir levam todos os contatos da linha.
  const fichaDoGrupo = leads.map((l) => l.organization_id ?? null);
  const juntar = (i: number, j: number) => {
    const a = raiz(i);
    const b = raiz(j);
    if (a === b) return;
    const fa = fichaDoGrupo[a];
    const fb = fichaDoGrupo[b];
    if (fa && fb && fa !== fb) return;
    pai[a] = b;
    fichaDoGrupo[b] = fb ?? fa ?? null;
  };
  const dono = new Map<string, number>();
  leads.forEach((lead, i) => {
    for (const chave of chavesDoLead(lead)) {
      const j = dono.get(chave);
      if (j === undefined) dono.set(chave, i);
      else juntar(i, j);
    }
  });
  const grupos = new Map<number, LeadDoPortal[]>();
  leads.forEach((lead, i) => {
    const r = raiz(i);
    const lista = grupos.get(r) ?? [];
    lista.push(lead);
    grupos.set(r, lista);
  });
  return [...grupos.values()]
    .map(montarPessoa)
    .sort((a, b) => b.ultimoEm.localeCompare(a.ultimoEm) || a.chave.localeCompare(b.chave));
}

/** A hora do contato que conta para a resposta: a mensagem, quando escreveu; o toque, quando só clicou. */
function horaQueConta(lead: LeadDoPortal): string {
  return lead.grupo === 'mensagem' ? chegouEm(lead) : horaDoContato(lead);
}

/**
 * A situação de cada contato vista na pessoa (10/12/2026): o "sem resposta"
 * deixado no portal (chat, formulário: sem conversa, o CRM não vê a resposta)
 * que chegou ANTES da última resposta do time, por qualquer contato, já foi
 * respondido (escreveu no chat às 20h04 e no WhatsApp às 20h06: a resposta no
 * WhatsApp às 20h10 vale para os dois). O que chegou depois espera. O contato
 * com conversa própria espera a resposta NELA (outro número é outra conversa).
 */
function situacoesNaPessoa(leads: readonly LeadDoPortal[]): Map<string, SituacaoDoLead> {
  const ultimaResposta =
    leads
      .map((l) => l.respondido_em)
      .filter((r): r is string => Boolean(r))
      .sort()
      .at(-1) ?? null;
  return new Map(
    leads.map((l) => [
      l.id,
      l.situacao === 'novo' &&
      !l.conversation_id &&
      ultimaResposta !== null &&
      ultimaResposta >= horaQueConta(l)
        ? 'respondido'
        : l.situacao,
    ]),
  );
}

/** A primeira resposta do time, por qualquer contato, desde `desde`. */
function respostaDesde(
  leads: readonly LeadDoPortal[],
  desde: string,
): Pick<LeadDoPortal, 'respondido_em' | 'respondido_por_nome'> | null {
  const r = leads
    .filter((l) => l.respondido_em && l.respondido_em >= desde)
    .sort((a, b) => a.respondido_em!.localeCompare(b.respondido_em!))[0];
  return r ? { respondido_em: r.respondido_em, respondido_por_nome: r.respondido_por_nome } : null;
}

function montarPessoa(contatos: LeadDoPortal[]): PessoaDosLeads {
  const leads = [...contatos].sort(
    (a, b) => horaDoContato(a).localeCompare(horaDoContato(b)) || a.id.localeCompare(b.id),
  );
  const primeiro = leads[0]!;
  const sit = situacoesNaPessoa(leads);
  const situacaoDe = (l: LeadDoPortal) => sit.get(l.id) ?? l.situacao;
  // A lista em que a pessoa está e a ficha que abre: a que pede mais atenção,
  // entre os contatos ainda vivos (10/12/2026: o antigo sem retorno ou
  // descartado não esconde o clique novo). Quem mandou mensagem não fica "sem
  // resposta" por um clique.
  const vivos = leads.filter((l) => !foraDeTodos(situacaoDe(l)));
  const base = vivos.length > 0 ? vivos : leads;
  const mandou = base.some((l) => l.grupo === 'mensagem');
  const daLista = mandou ? base.filter((l) => l.grupo === 'mensagem') : base;
  const principal = [...daLista].sort(
    (a, b) =>
      PESO_DA_SITUACAO[situacaoDe(a)] - PESO_DA_SITUACAO[situacaoDe(b)] ||
      // No empate, o contato que já está nessa situação de fato, e o que tem conversa.
      Number(situacaoDe(a) !== a.situacao) - Number(situacaoDe(b) !== b.situacao) ||
      Number(!a.conversation_id) - Number(!b.conversation_id) ||
      horaDoContato(a).localeCompare(horaDoContato(b)),
  )[0]!;
  const situacao = situacaoDe(principal);
  const linha: LeadDoPortal =
    situacao === principal.situacao
      ? principal
      : {
          ...principal,
          situacao,
          ...(respostaDesde(leads, horaQueConta(principal)) ?? {
            respondido_em: null,
            respondido_por_nome: null,
          }),
        };
  const nome = (principal.ficha_nome ?? '').trim() || null;
  const respondidos = leads.map((l) => l.respondido_em).filter((r): r is string => Boolean(r));
  const temperatura = leads.reduce<string | null>(
    (melhor, l) =>
      pesoDaTemperatura(l.temperatura) > pesoDaTemperatura(melhor) ? l.temperatura : melhor,
    null,
  );
  return {
    chave: primeiro.id,
    principal,
    linha,
    leads,
    grupo: mandou ? 'mensagem' : 'clicou',
    situacao,
    chegouEm: horaDoContato(primeiro),
    ultimoEm: leads.map(horaQueConta).sort().at(-1)!,
    nome,
    outrosNomes: outrosNomesDaPessoa(leads, nome),
    telefones: telefonesDaPessoa(leads),
    canais: canaisDaPessoa(leads),
    codigos: codigosDaPessoa(leads),
    temperatura,
    respondidoEm: respondidos.sort()[0] ?? null,
    primeiraMensagem: primeiraMensagemDaPessoa(leads),
  };
}

/** Onde a pessoa deu esse nome: o WhatsApp, a OLX, o portal. */
function ondeDeuONome(lead: LeadDoPortal): string {
  if (ehLeadDoWhatsapp(lead)) return 'No WhatsApp';
  if (lead.portal === 'olx') return 'Na OLX';
  if (lead.portal === 'zap') return 'No ZAP Imóveis';
  if (lead.portal === 'vivareal') return 'No Viva Real';
  return 'No portal';
}

/**
 * Os outros nomes que a pessoa deu, menos `nome` (o do título). A ficha chama
 * com o nome do contato aberto, que nem sempre é o principal.
 */
export function outrosNomesDaPessoa(
  leads: readonly LeadDoPortal[],
  nome: string | null,
): OutroNome[] {
  const vistos = new Set([normalizarBusca(nome ?? '')]);
  const lista: OutroNome[] = [];
  for (const lead of leads) {
    for (const outro of [lead.ficha_nome, lead.nome_no_portal]) {
      const limpo = (outro ?? '').trim();
      const chave = normalizarBusca(limpo);
      if (!limpo || vistos.has(chave)) continue;
      vistos.add(chave);
      lista.push({
        nome: limpo,
        // 10/12/2026: sem ficha, o `ficha_nome` é o nome que o portal mandou.
        onde: outro === lead.ficha_nome && lead.organization_id ? 'Na ficha' : ondeDeuONome(lead),
      });
    }
  }
  return lista;
}

function telefonesDaPessoa(leads: readonly LeadDoPortal[]): TelefoneDaPessoa[] {
  const vistos = new Set<string>();
  const lista: TelefoneDaPessoa[] = [];
  const guardar = (t: TelefoneDaPessoa) => {
    // 10/12/2026: o número de fora do Brasil chega todo mascarado ("••••••"), sem
    // dígito nenhum: fica, um por ficha ou por contato, para o SDR revelar.
    const chave =
      t.numero.replace(/[^\d*+]/g, '') ||
      (t.mascarado ? `mascarado:${t.organizationId ?? t.leadId ?? ''}` : '');
    if (!chave || vistos.has(chave)) return;
    vistos.add(chave);
    lista.push(t);
  };
  // Os da ficha primeiro: é por eles que a equipe chama.
  for (const lead of leads) {
    if (lead.phone_e164) {
      guardar({
        numero: lead.phone_e164,
        mascarado: Boolean(lead.phone_is_masked),
        leadId: lead.organization_id ? null : lead.id,
        organizationId: lead.organization_id,
        onde: lead.organization_id ? 'Da ficha' : ondeDeuONome(lead).replace(/^Na |^No /, (m) => m),
      });
    }
  }
  for (const lead of leads) {
    if (lead.telefone_no_portal) {
      guardar({
        numero: lead.telefone_no_portal,
        mascarado: Boolean(lead.phone_is_masked),
        leadId: lead.id,
        organizationId: null,
        onde: ondeDeuONome(lead),
      });
    }
  }
  return lista;
}

/** O WhatsApp é um caminho só, venha do texto do portal ou do clique. */
function jeitoDoCanal(lead: LeadDoPortal): CanalDaPessoa['jeito'] | null {
  if (lead.grupo !== 'mensagem') return null;
  const jeito = jeitoDeChegar(lead);
  if (!jeito) return null;
  return jeito === 'whatsapp_do_portal' ? 'whatsapp' : jeito;
}

function canaisDaPessoa(leads: readonly LeadDoPortal[]): CanalDaPessoa[] {
  const porJeito = new Map<CanalDaPessoa['jeito'], CanalDaPessoa>();
  for (const lead of leads) {
    const jeito = jeitoDoCanal(lead);
    if (!jeito) continue;
    const ja = porJeito.get(jeito);
    const portal = ehPortal(lead.portal) ? lead.portal : null;
    if (ja) {
      // O mesmo caminho por outro contato: guarda o portal, se ainda não se sabia.
      if (!ja.portal && portal) {
        ja.portal = portal;
        ja.rotulo = rotuloDoCanal(lead, jeito, portal);
      }
      continue;
    }
    porJeito.set(jeito, {
      jeito,
      portal,
      rotulo: rotuloDoCanal(lead, jeito, portal),
      em: horaDoContato(lead),
    });
  }
  return [...porJeito.values()].sort((a, b) => a.em.localeCompare(b.em));
}

function rotuloDoCanal(
  lead: LeadDoPortal,
  jeito: CanalDaPessoa['jeito'],
  portal: Portal | null,
): string {
  if (jeito === 'whatsapp') return 'Chegou pelo WhatsApp';
  return comoChegouOLead({ ...lead, chegou_por: jeito, portal }) ?? 'Mandou mensagem';
}

function codigosDaPessoa(leads: readonly LeadDoPortal[]): string[] {
  const codigos: string[] = [];
  for (const lead of leads) {
    const c = codigoDoAnuncioDoLead(lead);
    if (c && !codigos.includes(c)) codigos.push(c);
  }
  return codigos;
}

/** A primeira coisa que a pessoa escreveu, por qualquer caminho. */
function primeiraMensagemDaPessoa(
  leads: readonly LeadDoPortal[],
): PessoaDosLeads['primeiraMensagem'] {
  const escritas = leads
    .filter((l) => l.grupo === 'mensagem')
    .map((l) => {
      const msg = mensagemDaLinha(l);
      // A hora da mensagem: no portal, a do aviso; no WhatsApp, a primeira mensagem.
      const jeito = jeitoDoCanal(l);
      const em = jeito === 'whatsapp' ? chegouEm(l) : horaDoContato(l);
      return msg ? { ...msg, em, jeito, portal: l.portal } : null;
    })
    .filter((m): m is NonNullable<typeof m> => m !== null)
    .sort((a, b) => a.em.localeCompare(b.em));
  const primeira = escritas[0];
  if (!primeira) return null;
  const canal =
    primeira.jeito === 'chat'
      ? primeira.portal === 'olx' || !primeira.portal
        ? 'no chat da OLX'
        : 'no chat do portal'
      : primeira.jeito === 'formulario'
        ? 'no formulário do portal'
        : primeira.jeito === 'visita'
          ? 'no pedido de visita'
          : primeira.jeito === 'whatsapp'
            ? 'no WhatsApp'
            : null;
  return { texto: primeira.texto, midia: primeira.midia, canal };
}

// ---------------------------------------------------------------------------
// Filtrar, contar, resumir
// ---------------------------------------------------------------------------

/** A pessoa está nesta lista? "Clicaram" deixa de fora quem pediu para não ser contatado. */
export function pessoaNoGrupo(pessoa: PessoaDosLeads, grupo: GrupoDoLead): boolean {
  if (pessoa.grupo !== grupo) return false;
  return grupo === 'clicou' ? pessoa.leads.some((l) => estaNoGrupo(l, 'clicou')) : true;
}

/**
 * As pessoas que passam nos filtros. Os filtros de contato (por onde chegou, o
 * que tocou, o anúncio, o nome) valem quando QUALQUER contato da pessoa passa:
 * filtrar "chat da OLX" mostra a Bia, que também escreveu no WhatsApp.
 */
export function filtrarPessoas(
  pessoas: readonly PessoaDosLeads[],
  filtros: FiltrosDosLeads,
  { semRecorte = false }: { semRecorte?: boolean } = {},
): PessoaDosLeads[] {
  const busca = normalizarBusca(filtros.busca);
  const anuncio = filtros.anuncio?.trim().toLowerCase() || null;
  return pessoas.filter((pessoa) => {
    if (!pessoaNoGrupo(pessoa, filtros.grupo)) return false;
    if (!semRecorte) {
      const fora =
        filtros.recorte === 'todos'
          ? foraDeTodos(pessoa.situacao)
          : pessoa.situacao !== filtros.recorte;
      if (fora) return false;
    }
    const { leads } = pessoa;
    if (filtros.tipo && !leads.some((l) => tiposDoLead(l.tipos).includes(filtros.tipo!))) {
      return false;
    }
    if (filtros.chegouPor) {
      const quer = filtros.chegouPor;
      const passa = leads.some((l) => {
        if (l.grupo !== 'mensagem') return false;
        // "Pelo WhatsApp" e "WhatsApp pelo portal" seguem separados no filtro, como antes.
        return jeitoDeChegar(l) === quer;
      });
      if (!passa) return false;
    }
    if (anuncio && !pessoa.codigos.some((c) => c.toLowerCase() === anuncio)) return false;
    if (busca) {
      const nomes = [pessoa.nome, ...pessoa.outrosNomes.map((o) => o.nome)];
      if (!nomes.some((n) => normalizarBusca(n ?? '').includes(busca))) return false;
    }
    return true;
  });
}

/** Quantas pessoas há em cada situação, para os chips. "todos" já sem os descartados e os sem retorno. */
export function contagemDePessoas(
  pessoas: readonly Pick<PessoaDosLeads, 'situacao'>[],
): Record<'todos' | SituacaoDoLead, number> {
  const c = { todos: 0, novo: 0, em_atendimento: 0, respondido: 0, sem_retorno: 0, descartado: 0 };
  for (const p of pessoas) {
    c[p.situacao] += 1;
    if (!foraDeTodos(p.situacao)) c.todos += 1;
  }
  return c;
}

/**
 * A pessoa na forma que o resumo do alto conta (`resumoDosLeads`): o grupo, a
 * situação, e a mensagem mais recente com a primeira resposta do time depois
 * dela (10/12/2026: "hoje" é quem escreveu hoje, mesmo tendo escrito antes; e o
 * tempo de resposta é da mensagem, não do clique da véspera).
 */
export function pessoaParaOResumo(pessoa: PessoaDosLeads) {
  const mensagens = pessoa.leads.filter((l) => l.grupo === 'mensagem');
  const chegou =
    mensagens
      .map((l) => chegouEm(l))
      .sort()
      .at(-1) ?? pessoa.ultimoEm;
  return {
    grupo: pessoa.grupo,
    situacao: pessoa.situacao,
    chegou_em: chegou,
    recebido_no_portal_em: null,
    recebido_em: chegou,
    respondido_em:
      pessoa.situacao === 'novo'
        ? null
        : (respostaDesde(pessoa.leads, chegou)?.respondido_em ?? null),
  };
}

/**
 * A pessoa em cada anúncio, para o "Resumo por anúncio": um contato por
 * anúncio, com a situação e o grupo da pessoa. O contato sem código (a
 * mensagem com o link da OLX, que não traz o nosso código) não abre uma linha
 * "Sem código" quando a pessoa tem anúncio.
 */
export function pessoasPorAnuncio(pessoas: readonly PessoaDosLeads[]): LeadDoPortal[] {
  const linhas: LeadDoPortal[] = [];
  for (const pessoa of pessoas) {
    const porCodigo = new Map<string, LeadDoPortal[]>();
    for (const lead of pessoa.leads) {
      const chave = codigoDoAnuncioDoLead(lead) ?? '';
      porCodigo.set(chave, [...(porCodigo.get(chave) ?? []), lead]);
    }
    if (porCodigo.size > 1) porCodigo.delete('');
    for (const contatos of porCodigo.values()) {
      const base = contatos.find((l) => ehLeadDoWhatsapp(l)) ?? contatos[0]!;
      linhas.push({
        ...base,
        grupo: pessoa.grupo,
        situacao: pessoa.situacao,
        suprimido: pessoa.grupo === 'clicou' ? contatos.every((l) => l.suprimido) : base.suprimido,
        // 10/12/2026: o contato mais recente neste anúncio (quem voltou hoje conta nos 7 dias).
        chegou_em: contatos.map(horaQueConta).sort().at(-1) ?? base.chegou_em,
      });
    }
  }
  return linhas;
}
